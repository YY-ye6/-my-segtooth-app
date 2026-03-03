#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
PSALM 牙齿分割推理脚本
在 conda psalm 环境中运行，加载 checkpoint/teeth_multi_lr1e4_v2/checkpoint-8000 模型

用法：
    python scripts/run_segmentation.py <image_path> <text_prompt> <output_dir>

示例：
    python scripts/run_segmentation.py /path/to/image.jpg "tooth11" ./output
"""

import sys
import os
import json
import base64
import re
import numpy as np
from PIL import Image
import torch
import cv2
from pathlib import Path
from dataclasses import dataclass, field

# 添加 PSALM 项目路径（根据你的实际路径修改）
PSALM_PATH = os.path.expanduser("/data/liuziye/PSALM")  # 请修改为你的 PSALM 项目路径
sys.path.insert(0, PSALM_PATH)

try:
    from psalm.model.builder import load_pretrained_model
    from psalm.mm_utils import get_model_name_from_path
    from psalm.utils import disable_torch_init
    from psalm import conversation as conversation_lib
    from psalm.constants import (
        IGNORE_INDEX,
        IMAGE_TOKEN_INDEX,
        SEG_TOKEN_INDEX,
        CLS_TOKEN_INDEX,
        REGION_TOKEN_INDEX,
        REFER_TOKEN_INDEX,
    )
except ImportError as e:
    print(f"Error importing PSALM modules: {e}", file=sys.stderr)
    print(f"Make sure PSALM_PATH is correct: {PSALM_PATH}", file=sys.stderr)
    sys.exit(1)


@dataclass
class SegmentationArgs:
    """分割脚本配置参数类"""

    checkpoint: str = field(
        default="/data/liuziye/PSALM/checkpoint/teeth_multi_lr1e4_v2/checkpoint-8000",
        metadata={"help": "模型checkpoint路径"},
    )
    mask_config: str = field(
        default="/data/liuziye/PSALM/psalm/mask_config/maskformer2_swin_base_384_bs16_50ep.yaml",
        metadata={"help": "掩码解码器配置"},
    )
    version: str = field(default="llava_phi")
    seg_task: str = field(default="referring")
    model_map_name: str = field(default="psalm")
    confidence_threshold: float = field(
        default=0.5,
        metadata={"help": "置信度阈值，低于此值的候选将被过滤"},
    )
    max_candidates: int = field(
        default=32,
        metadata={"help": "多目标去重聚类后最多返回的候选数量"},
    )
    dedup_iou_threshold: float = field(
        default=0.6,
        metadata={"help": "多目标掩码去重的 IoU 阈值"},
    )
    dedup_overlap_threshold: float = field(
        default=0.85,
        metadata={"help": "多目标掩码去重的重叠率阈值（处理包含关系）"},
    )
    multi_relative_conf_threshold: float = field(
        default=0.78,
        metadata={"help": "多目标模式下，相对最高分的置信度保留比例"},
    )
    multi_conf_gap_threshold: float = field(
        default=0.18,
        metadata={"help": "多目标模式下，置信度断崖阈值（用于截断尾部）"},
    )
    target_mode: str = field(
        default="single",
        metadata={"help": "分割模式：single 或 multi"},
    )


class TeethSegmentor:
    """牙齿分割器类"""

    def __init__(self, args):
        """初始化分割器并加载模型"""
        self.args = args

        disable_torch_init()
        self.tokenizer, self.model, self.image_processor, _ = load_pretrained_model(
            args.checkpoint,
            None,
            "psalm",
            model_args=args,
            mask_config=args.mask_config,
            device="cuda",
        )
        self.model.to(device="cuda", dtype=torch.float).eval()

        # 设置对话模板
        conversation_lib.default_conversation = conversation_lib.conv_templates[
            args.version
        ]

    def _tokenizer_special_tokens(
        self,
        prompt,
        tokenizer,
        image_token_index=IMAGE_TOKEN_INDEX,
        seg_token_index=SEG_TOKEN_INDEX,
        cls_token_index=CLS_TOKEN_INDEX,
        region_token_index=REGION_TOKEN_INDEX,
        refer_token_index=REFER_TOKEN_INDEX,
        return_tensors=None,
    ):
        """处理特殊 token"""
        import re

        input_ids = []
        special_token_map = {
            "<image>": image_token_index,
            "<seg>": seg_token_index,
            "<cls>": cls_token_index,
            "<region>": region_token_index,
            "<refer>": refer_token_index,
        }
        prompt_chunks = re.split("(<image>|<seg>|<cls>|<region>|<refer>)", prompt)

        for chunk in prompt_chunks:
            if chunk in special_token_map:
                input_ids.append(special_token_map[chunk])
            else:
                input_ids.extend(tokenizer.encode(chunk, add_special_tokens=False))

        if return_tensors is not None:
            if return_tensors == "pt":
                return torch.tensor(input_ids, dtype=torch.long).squeeze()
            raise ValueError(f"Unsupported tensor type: {return_tensors}")
        else:
            return input_ids

    def _preprocess_llama2(self, sources, tokenizer):
        """使用 LLaMA2 格式预处理对话"""
        conv = conversation_lib.default_conversation.copy()
        roles = {"human": conv.roles[0], "gpt": conv.roles[1]}

        conversations = []
        for i, source in enumerate(sources):
            if roles[source[0]["from"]] != conv.roles[0]:
                source = source[1:]

            conv.messages = []
            for j, sentence in enumerate(source):
                role = roles[sentence["from"]]
                assert role == conv.roles[j % 2], f"{i}"
                conv.append_message(role, sentence["value"])
            conversations.append(conv.get_prompt())

        input_ids = torch.stack(
            [
                self._tokenizer_special_tokens(prompt, tokenizer, return_tensors="pt")
                for prompt in conversations
            ],
            dim=0,
        )

        targets = input_ids.clone()

        # Mask 标签
        sep = "[/INST] "
        for conversation, target in zip(conversations, targets):
            total_len = int(target.ne(tokenizer.pad_token_id).sum())

            rounds = conversation.split(conv.sep2)

            if conv.version == "phi":
                cur_len = 0
                target[:cur_len] = IGNORE_INDEX
                idx = 0
                for i, rou in enumerate(rounds):
                    if rou == "":
                        continue

                    parts = rou.split(sep)
                    if len(parts) != 2:
                        break
                    parts[0] += sep

                    if idx > 0:
                        round_len = (
                            len(self._tokenizer_special_tokens(rou, tokenizer)) + 2
                        )
                    else:
                        round_len = (
                            len(self._tokenizer_special_tokens(rou, tokenizer)) + 1
                        )
                    if idx > 0:
                        instruction_len = len(
                            self._tokenizer_special_tokens(parts[0], tokenizer)
                        )
                    else:
                        instruction_len = (
                            len(self._tokenizer_special_tokens(parts[0], tokenizer)) - 1
                        )

                    target[cur_len : cur_len + instruction_len] = IGNORE_INDEX

                    cur_len += round_len
                    idx += 1
                target[cur_len:] = IGNORE_INDEX
            else:
                cur_len = 1
                target[:cur_len] = IGNORE_INDEX
                for i, rou in enumerate(rounds):
                    if rou == "":
                        continue

                    parts = rou.split(sep)
                    if len(parts) != 2:
                        break
                    parts[0] += sep
                    round_len = len(self._tokenizer_special_tokens(rou, tokenizer))
                    instruction_len = (
                        len(self._tokenizer_special_tokens(parts[0], tokenizer)) - 2
                    )

                    target[cur_len : cur_len + instruction_len] = IGNORE_INDEX

                    cur_len += round_len
                target[cur_len:] = IGNORE_INDEX

        return dict(
            input_ids=input_ids,
            labels=targets,
        )

    def _preprocess_referring_instruction(self, instruction, REFER_token="[SEG]"):
        """预处理引用指令"""
        tokenized = self.tokenizer.encode(instruction, add_special_tokens=False)
        tokenized = tokenized + [
            self.tokenizer.encode(REFER_token, add_special_tokens=False)[0]
        ]
        return torch.tensor(tokenized)

    def _prepare_input(self, image_path: str, text_prompt: str):
        """准备模型输入"""
        # 加载图像
        image = Image.open(image_path).convert("RGB")
        original_height = image.height
        original_width = image.width

        # 构建 data_dict
        data_dict = {
            "file_name": image_path,
            "height": original_height,
            "width": original_width,
            "image_id": 0,
        }

        # 使用图像处理器
        if isinstance(self.image_processor, dict):
            processor = self.image_processor["instance"]
        else:
            processor = self.image_processor

        data_dict = processor.preprocess(data_dict, mask_format="bitmask")

        # 构建对话
        conv = conversation_lib.default_conversation.copy()
        conv.messages = []

        prefix_inst = "This is an image <image>, Please doing Referring Segmentation according to the following instruction:"
        sources = [
            [
                {"from": "human", "value": prefix_inst + "\n<refer>"},
                {"from": "gpt", "value": "\nSure, the segmentation result is <seg>"},
            ]
        ]

        # 预处理对话文本
        text_dict = self._preprocess_llama2(sources, self.tokenizer)
        input_ids = text_dict["input_ids"][0]
        labels = text_dict["labels"][0]

        # 预处理引用指令
        token_refer_id = self._preprocess_referring_instruction(text_prompt)

        # 标记引用 embedding 位置
        refer_embedding_indices = torch.zeros_like(input_ids)
        refer_embedding_indices[input_ids == REFER_TOKEN_INDEX] = 1

        # 准备 padding_mask
        padding_mask = data_dict.get("padding_mask")
        if padding_mask is None:
            if "image" in data_dict and hasattr(data_dict["image"], "shape"):
                _, proc_h, proc_w = data_dict["image"].shape
                padding_mask = np.zeros((proc_h, proc_w), dtype=bool)
            else:
                padding_mask = np.zeros((original_height, original_width), dtype=bool)

        batch = {
            "input_ids": input_ids.unsqueeze(0).cuda(),
            "attention_mask": (input_ids != self.tokenizer.pad_token_id)
            .long()
            .unsqueeze(0)
            .cuda(),
            "images": data_dict["image"].unsqueeze(0).cuda(),
            "seg_info": [
                {
                    "file_name": image_path,
                    "height": data_dict.get("height", original_height),
                    "width": data_dict.get("width", original_width),
                    "padding_mask": padding_mask,
                    "image_id": data_dict.get("image_id", 0),
                }
            ],
            "token_refer_id": [token_refer_id.cuda()],
            "refer_embedding_indices": [refer_embedding_indices.cuda()],
            "labels": labels.unsqueeze(0).cuda(),
        }

        return batch, image

    def _save_debug_visualization(
        self,
        image_path: str,
        mask: np.ndarray,
        output_dir: str,
        prompt: str,
        confidence: float,
    ):
        """保存调试可视化结果"""
        try:
            # 读取原始图像
            image = cv2.imread(image_path)
            if image is None:
                print(f"⚠️  无法读取图像: {image_path}", file=sys.stderr)
                return

            # 创建可视化图像
            vis_image = image.copy()

            # 如果有掩码，叠加显示
            if mask is not None and mask.sum() > 0:
                # 创建红色半透明遮罩
                overlay = np.zeros_like(vis_image, dtype=np.uint8)
                overlay[mask > 0] = [0, 0, 255]  # 红色 (BGR)

                # 叠加
                alpha = 0.5
                vis_image = cv2.addWeighted(vis_image, 1.0, overlay, alpha, 0)

                # 绘制轮廓
                contours, _ = cv2.findContours(
                    mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
                )
                if contours:
                    cv2.drawContours(vis_image, contours, -1, (0, 255, 0), 2)

            # 添加文字信息
            text = f'Prompt: "{prompt}" | Conf: {confidence:.3f}'
            if mask is None or mask.sum() == 0:
                text += " | NO MASK!"
            cv2.putText(
                vis_image,
                text,
                (10, 30),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.7,
                (255, 255, 255),
                2,
            )

            # 保存
            vis_path = os.path.join(output_dir, "debug_visualization.png")
            cv2.imwrite(vis_path, vis_image)
            print(f"💾 调试可视化已保存: {vis_path}", file=sys.stderr)

        except Exception as e:
            print(f"⚠️  保存可视化失败: {e}", file=sys.stderr)

    def _mask_overlap_metrics(self, mask_a: np.ndarray, mask_b: np.ndarray):
        """计算两个二值掩码的 IoU 与最大覆盖率"""
        inter = np.logical_and(mask_a > 0, mask_b > 0).sum()
        if inter == 0:
            return 0.0, 0.0

        area_a = (mask_a > 0).sum()
        area_b = (mask_b > 0).sum()
        union = area_a + area_b - inter

        iou = float(inter / union) if union > 0 else 0.0
        overlap = float(max(inter / area_a, inter / area_b))
        return iou, overlap

    def _select_cluster_representatives(self, masks, confidences):
        """
        对掩码按重叠关系进行聚类，每个簇保留一个最高质量代表掩码。
        这里的“簇”可以近似理解为同一颗牙齿的重复候选。
        """
        count = len(masks)
        if count <= 1:
            return masks, confidences

        # 构建邻接表：重叠显著的两个掩码视为同一簇
        neighbors = [[] for _ in range(count)]
        for i in range(count):
            for j in range(i + 1, count):
                iou, overlap = self._mask_overlap_metrics(masks[i], masks[j])
                if (
                    iou >= self.args.dedup_iou_threshold
                    or overlap >= self.args.dedup_overlap_threshold
                ):
                    neighbors[i].append(j)
                    neighbors[j].append(i)

        # 连通分量聚类
        visited = [False] * count
        clusters = []
        for start in range(count):
            if visited[start]:
                continue
            stack = [start]
            visited[start] = True
            cluster = []
            while stack:
                cur = stack.pop()
                cluster.append(cur)
                for nxt in neighbors[cur]:
                    if not visited[nxt]:
                        visited[nxt] = True
                        stack.append(nxt)
            clusters.append(cluster)

        # 每个簇选择代表：优先置信度，其次面积
        areas = [int((mask > 0).sum()) for mask in masks]
        representative_indices = []
        for cluster in clusters:
            best_idx = max(
                cluster,
                key=lambda idx: (confidences[idx], areas[idx]),
            )
            representative_indices.append(best_idx)

        # 全局按置信度降序返回
        representative_indices.sort(key=lambda idx: confidences[idx], reverse=True)
        selected_masks = [masks[idx] for idx in representative_indices]
        selected_confidences = [confidences[idx] for idx in representative_indices]
        return selected_masks, selected_confidences

    def _extract_tooth_numbers(self, text_prompt: str):
        """从提示词提取 Universal 牙号（1-32）"""
        normalized = text_prompt.lower()
        nums = []
        nums.extend(re.findall(r"tooth\s*([0-9]{1,2})", normalized))
        nums.extend(re.findall(r"\b([0-9]{1,2})\b", normalized))
        valid = sorted({int(n) for n in nums if 1 <= int(n) <= 32})
        return valid

    def _detect_group_key(self, text_prompt: str):
        """识别 group 类提示词对应区域"""
        normalized = text_prompt.lower()

        group_aliases = {
            "upper_right": [
                "upper right",
                "ur teeth",
                "ur",
                "右上牙",
                "右上",
            ],
            "upper_left": [
                "upper left",
                "ul teeth",
                "ul",
                "左上牙",
                "左上",
            ],
            "lower_left": [
                "lower left",
                "ll teeth",
                "ll",
                "左下牙",
                "左下",
            ],
            "lower_right": [
                "lower right",
                "lr teeth",
                "lr",
                "右下牙",
                "右下",
            ],
            "upper": ["upper teeth", "upper jaw", "上牙", "上颌"],
            "lower": ["lower teeth", "lower jaw", "下牙", "下颌"],
        }

        for group_key, aliases in group_aliases.items():
            for alias in aliases:
                if alias in normalized:
                    return group_key
        return None

    def _classify_prompt_type(self, text_prompt: str):
        """将提示词粗分为 single/combo/group/unknown"""
        group_key = self._detect_group_key(text_prompt)
        if group_key is not None:
            return "group", group_key

        tooth_nums = self._extract_tooth_numbers(text_prompt)
        normalized = text_prompt.lower()
        combo_markers = [" and ", "&", "和", "与", "、", ","]
        has_combo_marker = any(marker in normalized for marker in combo_markers)

        if len(tooth_nums) >= 2 or (len(tooth_nums) >= 1 and has_combo_marker):
            return "combo", None
        if len(tooth_nums) == 1:
            return "single", None
        return "unknown", None

    def _mask_centroid(self, mask: np.ndarray):
        ys, xs = np.where(mask > 0)
        if len(xs) == 0:
            return None
        return float(xs.mean()), float(ys.mean())

    def _filter_masks_by_group_region(self, group_key: str, masks, confidences, width, height):
        """根据 group 区域语义过滤掩码"""
        if len(masks) == 0:
            return masks, confidences

        cx_mid = width / 2.0
        cy_mid = height / 2.0
        kept_masks = []
        kept_confidences = []

        for mask, conf in zip(masks, confidences):
            center = self._mask_centroid(mask)
            if center is None:
                continue
            cx, cy = center

            # 适度留边，避免边界牙被误删
            is_upper = cy <= cy_mid * 1.08
            is_lower = cy >= cy_mid * 0.92
            is_left = cx <= cx_mid * 1.08
            is_right = cx >= cx_mid * 0.92

            keep = False
            if group_key == "upper":
                keep = is_upper
            elif group_key == "lower":
                keep = is_lower
            elif group_key == "upper_left":
                keep = is_upper and is_left
            elif group_key == "upper_right":
                keep = is_upper and is_right
            elif group_key == "lower_left":
                keep = is_lower and is_left
            elif group_key == "lower_right":
                keep = is_lower and is_right

            if keep:
                kept_masks.append(mask)
                kept_confidences.append(conf)

        # 若过滤后为空，回退原结果避免过度误删
        if len(kept_masks) == 0:
            return masks, confidences
        return kept_masks, kept_confidences

    def _prune_low_quality_multi_candidates(self, masks, confidences):
        """
        在 multi 模式中裁掉低质量尾部候选：
        1) 先找置信度序列的最大断崖点进行截断；
        2) 再使用相对最高分阈值过滤。
        """
        if len(confidences) <= 1:
            return masks, confidences

        cut_idx = len(confidences)
        for i in range(len(confidences) - 1):
            gap = confidences[i] - confidences[i + 1]
            if gap >= self.args.multi_conf_gap_threshold:
                cut_idx = i + 1
                break

        pruned_masks = masks[:cut_idx]
        pruned_confidences = confidences[:cut_idx]

        top_conf = pruned_confidences[0]
        relative_threshold = max(
            self.args.confidence_threshold,
            top_conf * self.args.multi_relative_conf_threshold,
        )

        final_masks = []
        final_confidences = []
        for mask, conf in zip(pruned_masks, pruned_confidences):
            if conf >= relative_threshold:
                final_masks.append(mask)
                final_confidences.append(conf)

        if len(final_masks) == 0:
            return [masks[0]], [confidences[0]]

        return final_masks, final_confidences

    def run_segmentation(
        self,
        image_path: str,
        text_prompt: str,
        output_dir: str = "",
        target_mode: str = "single",
    ):
        """
        执行分割推理

        Args:
            image_path: 输入图像路径
            text_prompt: 文本提示（如 "tooth11"）
            output_dir: 输出目录（用于保存调试信息）

        Returns:
            dict: 包含分割结果的字典
        """
        # 调试：复制输入图像（已禁用）
        # if output_dir:
        #     debug_image_path = os.path.join(output_dir, "debug_input.png")
        #     try:
        #         import shutil
        #
        #         shutil.copy(image_path, debug_image_path)
        #         print(f"💾 调试：输入图像已复制到 {debug_image_path}", file=sys.stderr)
        #     except Exception as e:
        #         print(f"⚠️  复制输入图像失败: {e}", file=sys.stderr)

        # 准备输入
        batch, pil_image = self._prepare_input(image_path, text_prompt)

        # 模型推理
        with torch.no_grad():
            outputs = self.model.eval_seg(
                input_ids=batch["input_ids"],
                attention_mask=batch["attention_mask"],
                images=batch["images"].float(),
                seg_info=batch["seg_info"],
                token_refer_id=batch["token_refer_id"],
                refer_embedding_indices=batch["refer_embedding_indices"],
                labels=batch["labels"],
            )

        # 提取预测掩码
        instances = outputs[0]["instances"]
        pred_masks = instances.pred_masks.cpu().numpy()  # (N, H, W)
        scores = instances.scores.cpu().numpy()  # (N,)

        # 获取原始图像尺寸
        image = cv2.imread(image_path)
        h, w = image.shape[:2]

        if len(scores) > 0:
            print(
                f"Candidates: {len(scores)}, Conf: {scores.max():.2f}-{scores.min():.2f}",
                file=sys.stderr,
            )

        # 处理结果
        if len(scores) == 0:
            # 没有检测到，返回空结果列表
            valid_masks = []
            valid_confidences = []
        else:
            # 调整所有候选mask到原图尺寸
            resized_masks = []
            for i, m in enumerate(pred_masks):
                resized = cv2.resize(
                    m.astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST
                )
                resized_masks.append(resized)
            resized_masks = np.array(resized_masks)

            # 将概率图转换为二值掩码（阈值 0.5）
            binary_masks = (resized_masks > 0.5).astype(np.uint8)

            # 过滤：保留置信度高于阈值的候选
            threshold = self.args.confidence_threshold
            valid_indices = np.where(scores >= threshold)[0]

            if len(valid_indices) == 0:
                # 没有候选超过阈值，返回最高置信度的结果作为fallback
                best_idx = np.argmax(scores)
                valid_indices = [best_idx]

            # 收集所有有效的掩码
            valid_masks = []
            valid_confidences = []
            valid_areas = []
            for idx in valid_indices:
                mask = binary_masks[idx]
                area = int(mask.sum())
                # 跳过空掩码
                if area == 0:
                    continue
                valid_masks.append(mask)
                valid_confidences.append(float(scores[idx]))
                valid_areas.append(area)

            # 按置信度降序排序（多目标模式会保留多个候选）
            if len(valid_masks) > 1:
                sort_indices = np.argsort(valid_confidences)[::-1]
                valid_masks = [valid_masks[i] for i in sort_indices]
                valid_confidences = [valid_confidences[i] for i in sort_indices]
                valid_areas = [valid_areas[i] for i in sort_indices]

            # single: 仅保留最佳一个；multi: 保留多个候选（限制上限）
            if target_mode == "single" and len(valid_masks) > 1:
                # 先按置信度，再按面积，优先保留更可靠且更完整的掩码
                best_idx = max(
                    range(len(valid_masks)),
                    key=lambda i: (valid_confidences[i], valid_areas[i]),
                )
                valid_masks = [valid_masks[best_idx]]
                valid_confidences = [valid_confidences[best_idx]]

            if target_mode == "multi":
                # 先按重叠聚类，每簇只保留一个代表掩码（避免同牙重复）
                valid_masks, valid_confidences = self._select_cluster_representatives(
                    valid_masks, valid_confidences
                )

                prompt_type, group_key = self._classify_prompt_type(text_prompt)

                if prompt_type == "combo":
                    tooth_nums = self._extract_tooth_numbers(text_prompt)
                    expected_count = len(tooth_nums)
                    if expected_count > 0 and len(valid_masks) > expected_count:
                        valid_masks = valid_masks[:expected_count]
                        valid_confidences = valid_confidences[:expected_count]
                elif prompt_type == "group" and group_key is not None:
                    valid_masks, valid_confidences = self._filter_masks_by_group_region(
                        group_key, valid_masks, valid_confidences, w, h
                    )
                else:
                    # 对未知类型保守降噪
                    valid_masks, valid_confidences = (
                        self._prune_low_quality_multi_candidates(
                            valid_masks, valid_confidences
                        )
                    )

                if len(valid_masks) > self.args.max_candidates:
                    valid_masks = valid_masks[: self.args.max_candidates]
                    valid_confidences = valid_confidences[: self.args.max_candidates]

            # 极端情况下（阈值过滤后为空），退化到全局最高分候选
            if len(valid_masks) == 0 and len(scores) > 0:
                best_idx = int(np.argmax(scores))
                fallback_mask = binary_masks[best_idx]
                if fallback_mask.sum() > 0:
                    valid_masks = [fallback_mask]
                    valid_confidences = [float(scores[best_idx])]

        # 保存调试可视化（已禁用）
        # if output_dir:
        #     for i, (mask, conf) in enumerate(zip(valid_masks, valid_confidences)):
        #         self._save_debug_visualization(
        #             image_path, mask, output_dir, f"{text_prompt}_{i}", conf
        #         )

        # 将所有掩码转换为 base64 编码
        masks_data = []
        for mask, conf in zip(valid_masks, valid_confidences):
            mask_bytes = mask.astype(np.uint8).tobytes()
            mask_b64 = base64.b64encode(mask_bytes).decode("utf-8")
            masks_data.append(
                {
                    "mask": mask_b64,
                    "confidence": conf,
                    "mask_pixels": int(mask.sum()),
                }
            )

        result = {
            "masks": masks_data,
            "mask_shape": [h, w],
            "num_masks": len(valid_masks),
            "prompt": text_prompt,
            "model_id": "teeth_multi_lr1e4_v2",
            "target_mode": target_mode,
            "total_candidates": len(scores),
            "confidence_threshold": self.args.confidence_threshold,
        }

        return result


def main():
    if len(sys.argv) not in (4, 5):
        print(
            "Usage: python run_segmentation.py <image_path> <text_prompt> <output_dir> [target_mode]",
            file=sys.stderr,
        )
        print(
            'Example: python run_segmentation.py /path/to/image.jpg "tooth11" ./output multi',
            file=sys.stderr,
        )
        sys.exit(1)

    image_path = sys.argv[1]
    text_prompt = sys.argv[2]
    output_dir = sys.argv[3]
    target_mode = sys.argv[4] if len(sys.argv) == 5 else "single"
    if target_mode not in ("single", "multi"):
        print(f"Invalid target_mode: {target_mode}, fallback to single", file=sys.stderr)
        target_mode = "single"

    # 确保输出目录存在
    os.makedirs(output_dir, exist_ok=True)

    try:
        # 创建配置
        args = SegmentationArgs(target_mode=target_mode)

        # 创建分割器（这会加载模型）
        segmentor = TeethSegmentor(args)

        # 执行分割
        result = segmentor.run_segmentation(
            image_path, text_prompt, output_dir, target_mode=target_mode
        )

        # 保存结果为 JSON
        output_path = os.path.join(output_dir, "segmentation_result.json")
        with open(output_path, "w") as f:
            json.dump(result, f)

        # stdout 只输出轻量信息，避免 Node.js exec maxBuffer 溢出
        # Next.js API 会直接从 output_dir 读取 segmentation_result.json
        print(json.dumps({"success": True, "result_path": output_path}))

    except Exception as e:
        import traceback

        error_result = {"error": str(e), "traceback": traceback.format_exc()}
        print(json.dumps(error_result), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
