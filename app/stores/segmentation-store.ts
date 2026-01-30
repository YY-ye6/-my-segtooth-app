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
   * 执行医学影像分割任务
   * @param request SegmentationRequest 类型，包含待分割的数据和参数
   */
  segment: async (request: SegmentationRequest) => {
    set({ isSegmenting: true, error: null });
    try {
      // TODO: 这里应调用后端分割 API，并将结果写入 results
      console.log('Segmenting with request:', request);
      // [占位] 分割结束，恢复状态
      set({ isSegmenting: false });
    } catch (error) {
      set({
        isSegmenting: false,
        error: error instanceof Error ? error.message : '分割失败',
      });
    }
  },

  /**
   * 加载可用医学分割模型列表
   * 实际应从后端接口获取, 这里为演示用 mock
   */
  loadModels: async () => {
    try {
      // TODO: 发起实际 API 请求加载可用模型
      console.log('Loading models');
      // 示例模型占位
      set({
        availableModels: [
          {
            id: 'model_v1',
            name: 'Medical Segmentation Model V1',
            description: 'Custom trained model for medical image segmentation',
            inputFormats: ['png', 'jpg', 'nifti'],
            version: '1.0.0',
          },
        ],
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
}));
