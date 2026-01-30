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


class TeethSegmentor:
    """牙齿分割器类"""

    def __init__(self, args):
        """初始化分割器并加载模型"""
        self.args = args

        print("⏳ 正在加载模型...", file=sys.stderr)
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
        print("✅ 模型加载完成！\n", file=sys.stderr)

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

    def run_segmentation(self, image_path: str, text_prompt: str, output_dir: str = ""):
        """
        执行分割推理

        Args:
            image_path: 输入图像路径
            text_prompt: 文本提示（如 "tooth11"）
            output_dir: 输出目录（用于保存调试信息）

        Returns:
            dict: 包含分割结果的字典
        """
        print(
            f'🎯 执行分割: image={image_path}, prompt="{text_prompt}"', file=sys.stderr
        )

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

        print(f"📊 输入尺寸: {pil_image.size}", file=sys.stderr)
        print(f"📊 处理后的图像尺寸: {batch['images'].shape}", file=sys.stderr)

        # 模型推理
        print("🔄 开始模型推理...", file=sys.stderr)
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

        print(f"✅ 推理完成: 检测到 {len(scores)} 个候选区域", file=sys.stderr)
        if len(scores) > 0:
            print(
                f"📊 置信度分布: min={scores.min():.3f}, max={scores.max():.3f}, mean={scores.mean():.3f}",
                file=sys.stderr,
            )

        # 处理结果
        if len(scores) == 0:
            # 没有检测到，返回空掩码
            best_mask = np.zeros((h, w), dtype=np.uint8)
            confidence = 0.0
            print("⚠️  警告: 未检测到分割区域", file=sys.stderr)
        else:
            # 调整所有候选mask到原图尺寸
            resized_masks = []
            for i, m in enumerate(pred_masks):
                resized = cv2.resize(
                    m.astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST
                )
                resized_masks.append(resized)
                print(
                    f"   候选 {i}: score={scores[i]:.3f}, mask_pixels={resized.sum()}",
                    file=sys.stderr,
                )
            resized_masks = np.array(resized_masks)

            # 选择置信度最高的结果
            best_idx = np.argmax(scores)
            best_mask = resized_masks[best_idx]
            # 将概率图转换为二值掩码（阈值 0.5）
            best_mask = (best_mask > 0.5).astype(np.uint8)
            confidence = float(scores[best_idx])

            print(
                f"✅ 最佳候选: index={best_idx}, confidence={confidence:.3f}, mask_pixels={best_mask.sum()}",
                file=sys.stderr,
            )

            # 如果最佳候选的掩码为空，尝试其他候选
            if best_mask.sum() == 0 and len(scores) > 1:
                # 按像素数量排序
                pixel_counts = [m.sum() for m in resized_masks]
                non_empty_idx = np.argmax(pixel_counts)
                if pixel_counts[non_empty_idx] > 0:
                    best_mask = resized_masks[non_empty_idx]
                    confidence = float(scores[non_empty_idx])
                    print(
                        f"⚠️  切换到非空候选: index={non_empty_idx}, pixels={pixel_counts[non_empty_idx]}",
                        file=sys.stderr,
                    )

        # 保存调试可视化（已禁用）
        # if output_dir:
        #     self._save_debug_visualization(
        #         image_path, best_mask, output_dir, text_prompt, confidence
        #     )

        # 将掩码转换为 base64 编码
        mask_bytes = best_mask.astype(np.uint8).tobytes()
        mask_b64 = base64.b64encode(mask_bytes).decode("utf-8")

        result = {
            "mask": mask_b64,
            "mask_shape": [h, w],
            "confidence": confidence,
            "prompt": text_prompt,
            "model_id": "teeth_multi_lr1e4_v2",
            "num_candidates": len(scores),
            "mask_pixels": int(best_mask.sum()),  # 调试信息
        }

        return result


def main():
    if len(sys.argv) != 4:
        print(
            "Usage: python run_segmentation.py <image_path> <text_prompt> <output_dir>",
            file=sys.stderr,
        )
        print(
            'Example: python run_segmentation.py /path/to/image.jpg "tooth11" ./output',
            file=sys.stderr,
        )
        sys.exit(1)

    image_path = sys.argv[1]
    text_prompt = sys.argv[2]
    output_dir = sys.argv[3]

    # 确保输出目录存在
    os.makedirs(output_dir, exist_ok=True)

    try:
        # 创建配置
        args = SegmentationArgs()

        # 创建分割器（这会加载模型）
        segmentor = TeethSegmentor(args)

        # 执行分割
        result = segmentor.run_segmentation(image_path, text_prompt, output_dir)

        # 保存结果为 JSON
        output_path = os.path.join(output_dir, "segmentation_result.json")
        with open(output_path, "w") as f:
            json.dump(result, f)

        # 同时输出到 stdout（供 Next.js API 捕获）
        print(json.dumps(result))

    except Exception as e:
        import traceback

        error_result = {"error": str(e), "traceback": traceback.format_exc()}
        print(json.dumps(error_result), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
