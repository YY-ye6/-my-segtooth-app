/**
 * 医学影像分割相关全局状态管理（基于 zustand）
 * 
 * 功能说明：
 * - 管理分割推理结果（results），是否正在进行分割（isSegmenting），错误信息（error）
 * - 管理可用分割模型（availableModels）、当前选中模型（selectedModelId）
 * - 控制分割结果展示和透明度（showSegmentation, segmentationOpacity）
 * - 提供执行分割、加载模型列表、切换模型、切换显示与调整透明度的方法
 */

import { create } from 'zustand'
import { useMedicalStore } from './medical-store'
import { SegmentationResult, SegmentationRequest, ModelInfo } from '../types/segmentation'

// 分割 store 的类型定义
interface SegmentationStore {
  // 分割相关状态
  results: Map<string, SegmentationResult>;    // 存储所有分割结果，key 一般为数据 ID
  isSegmenting: boolean;                       // 是否正在执行分割
  error: string | null;                        // 分割出错时的信息

  // 分割模型相关状态
  availableModels: ModelInfo[];                // 当前可选的分割模型列表
  selectedModelId: string | null;              // 当前已选中的分割模型 ID

  // 分割可视化相关状态
  showSegmentation: boolean;                   // 是否在界面显示分割遮罩
  segmentationOpacity: number;                 // 分割遮罩的透明度（0~1）

  // 操作方法
  segment: (request: SegmentationRequest) => Promise<void>;  // 执行分割主流程（一般后台推理）
  loadModels: () => Promise<void>;                           // 加载分割模型列表
  selectModel: (modelId: string) => void;                    // 选择分割模型
  toggleSegmentation: () => void;                            // 显示/隐藏分割
  setOpacity: (opacity: number) => void;                     // 设置分割透明度
  clearSegmentation: (imageId: string) => void;              // 清除指定图像的分割结果
}

// 创建分割相关 store
export const useSegmentationStore = create<SegmentationStore>((set, get) => ({
  // --- 初始状态 ---
  results: new Map(),             // 分割结果集合
  isSegmenting: false,            // 非分割状态
  error: null,                    // 没有错误
  availableModels: [],            // 初始无模型
  selectedModelId: null,          // 未选择模型
  showSegmentation: true,         // 默认显示分割遮罩
  segmentationOpacity: 0.5,       // 默认透明度 0.5

  // --- 操作方法实现 ---

  /**
   * 执行医学影像分割任务 - 调用本地 PSALM 模型
   * @param request SegmentationRequest 类型，包含待分割的数据、文本提示和模型参数
   *
   * 功能说明：
   * - 获取当前图像数据（从 medical-store）
   * - 调用 /api/segment API 路由
   * - API 路由会调用 Python 脚本在 conda psalm 环境中执行推理
   * - 将分割结果（掩码、置信度等）存储到 results 中
   */
  segment: async (request: SegmentationRequest) => {
    set({ isSegmenting: true, error: null });
    try {
      console.log('Starting segmentation with prompt:', request.textPrompt);

      // 获取当前图像数据
      const medicalState = useMedicalStore.getState();
      const imageData = medicalState.images.get(request.imageId);

      if (!imageData) {
        throw new Error('Image not found in store');
      }

      // 将 ImageData 转换为 Blob
      const canvas = document.createElement('canvas');
      canvas.width = imageData.width;
      canvas.height = imageData.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Failed to get canvas context');
      }
      ctx.putImageData(imageData.data, 0, 0);

      // 转换为 Blob
      const blob = await new Promise<Blob>((resolve) => {
        canvas.toBlob((b) => {
          if (b) resolve(b);
          else throw new Error('Failed to convert canvas to blob');
        }, 'image/png');
      });

      // 构建 FormData
      const formData = new FormData();
      formData.append('image', blob, 'input.png');
      formData.append('textPrompt', request.textPrompt);
      formData.append('modelId', request.modelId);
      formData.append('targetMode', request.targetMode || 'single');

      console.log('Sending request to /api/segment...');

      // 调用 API
      const response = await fetch('/api/segment', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
      }

      const apiResult = await response.json();

      if (!apiResult.success) {
        throw new Error(apiResult.error || 'Segmentation failed');
      }

      // 解码 base64 掩码（支持多目标）
      const maskData = apiResult.result;
      const [height, width] = maskData.maskShape;  // API 返回 [height, width]

      // 解码所有掩码
      const decodedMasks = maskData.masks.map((m: { mask: string; confidence: number; mask_pixels: number }) => {
        const maskBytes = Uint8Array.from(atob(m.mask), c => c.charCodeAt(0));
        return {
          mask: maskBytes,
          confidence: m.confidence,
          maskPixels: m.mask_pixels,
        };
      });

      // 调试：检查解码后的数据
      console.log('Mask debug:', {
        numMasks: decodedMasks.length,
        maskShape: [height, width],
        totalPixels: decodedMasks.reduce((sum: number, m: { maskPixels: number }) => sum + m.maskPixels, 0),
      });

      // 构建分割结果对象
      const result: SegmentationResult = {
        id: crypto.randomUUID(),
        masks: decodedMasks,  // 多个掩码数组
        maskShape: [width, height],  // 转换为 [width, height] 以便图像渲染使用
        metadata: {
          modelId: maskData.metadata.modelId,
          prompt: maskData.metadata.prompt,
          timestamp: maskData.metadata.timestamp,
          numMasks: maskData.numMasks,
        },
      };

      // 将结果存入 store
      set((state) => {
        const newResults = new Map(state.results);
        newResults.set(request.imageId, result);
        return {
          results: newResults,
          isSegmenting: false,
        };
      });

      console.log('Segmentation completed:', {
        id: result.id,
        numMasks: result.masks.length,
        maskShape: result.maskShape,
        metadata: result.metadata,
      });
    } catch (error) {
      console.error('Segmentation failed:', error);
      set({
        isSegmenting: false,
        error: error instanceof Error ? error.message : '分割失败',
      });
    }
  },

  /**
   * 加载可用医学分割模型列表
   * 使用本地 PSALM 模型配置
   */
  loadModels: async () => {
    try {
      console.log('Loading models');
      // PSALM 牙齿分割模型（从 run_segmentation.py 配置）
      set({
        availableModels: [
          {
            id: 'teeth_multi_lr1e4_v2',
            name: 'PSALM Teeth Segmentation',
            description: 'PSALM model trained on teeth X-ray images with multi-prompt robustness',
            inputFormats: ['png', 'jpg'],
            version: 'teeth_multi_lr1e4_v2',
          },
        ],
        selectedModelId: 'teeth_multi_lr1e4_v2', // 默认选中
      });
    } catch (error) {
      console.error('Failed to load models:', error);
    }
  },

  /**
   * 切换选中的分割模型
   * @param modelId 模型唯一 ID
   */
  selectModel: (modelId: string) => {
    set({ selectedModelId: modelId });
  },

  /**
   * 显示/隐藏分割遮罩层
   */
  toggleSegmentation: () => {
    set((state) => ({ showSegmentation: !state.showSegmentation }));
  },

  /**
   * 设置分割遮罩的透明度
   * @param opacity 新透明度（0~1）
   */
  setOpacity: (opacity: number) => {
    set({ segmentationOpacity: opacity });
  },

  /**
   * 清除指定图像的分割结果
   * @param imageId 图像唯一 ID
   */
  clearSegmentation: (imageId: string) => {
    set((state) => {
      const newResults = new Map(state.results);
      newResults.delete(imageId);
      return {
        results: newResults,
        error: null,
      };
    });
  },
}));
