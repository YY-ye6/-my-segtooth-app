'use client';

/**
 * AI Segmentation Panel 组件
 * 功能：提供文本提示输入框，让用户可以输入分割提示（如"segment the teeth"），
 * 然后调用分割模型进行推理并显示结果
 */

import { useState, useCallback, useEffect } from 'react';
import { useSegmentationStore } from '../../stores/segmentation-store';
import { useMedicalStore } from '../../stores/medical-store';

export function SegmentationPanel() {
  // 文本提示输入状态
  const [textPrompt, setTextPrompt] = useState('segment the teeth');
  const [targetMode, setTargetMode] = useState<'single' | 'multi'>('single');

  // 从 segmentation store 获取状态和方法
  const {
    results,
    isSegmenting,
    error,
    availableModels,
    selectedModelId,
    showSegmentation,
    segmentationOpacity,
    segment,
    selectModel,
    toggleSegmentation,
    setOpacity,
    clearSegmentation,
    loadModels,
  } = useSegmentationStore();

  // 从 medical store 获取当前数据信息
  const { currentDataId, images, volumes } = useMedicalStore();

  // 首次加载时获取可用模型列表
  useEffect(() => {
    loadModels();
  }, [loadModels]);

  // 处理执行分割
  const handleSegment = useCallback(async () => {
    if (!currentDataId || !selectedModelId) return;

    // 构建分割请求
    const request = {
      imageId: currentDataId,
      textPrompt: textPrompt.trim(),
      modelId: selectedModelId,
      targetMode,
    };

    await segment(request);
  }, [currentDataId, selectedModelId, textPrompt, targetMode, segment]);

  // 清除当前图像的分割结果
  const handleClearSegmentation = useCallback(() => {
    if (!currentDataId) return;
    const confirmed = window.confirm('确定要清除当前分割结果吗？此操作不可撤销。');
    if (!confirmed) return;
    clearSegmentation(currentDataId);
  }, [currentDataId, clearSegmentation]);

  // 检查当前数据类型
  const currentData = currentDataId
    ? images.get(currentDataId) || volumes.get(currentDataId)
    : null;
  const isVolume = currentDataId ? volumes.has(currentDataId) : false;
  const hasSegmentationResult = currentDataId ? results.has(currentDataId) : false;

  return (
    <div className="space-y-4">
      {/* 模型选择部分 */}
      <div className="space-y-2">
        <label className="text-sm font-medium">Model</label>
        {availableModels.length === 0 ? (
          <p className="text-xs text-muted-foreground">Loading models...</p>
        ) : (
          <select
            value={selectedModelId || ''}
            onChange={(e) => selectModel(e.target.value)}
            className="w-full px-3 py-2 border rounded-md text-sm bg-background"
          >
            <option value="">Select a model</option>
            {availableModels.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* 文本提示输入部分 */}
      <div className="space-y-2">
        <label className="text-sm font-medium">Text Prompt</label>
        <textarea
          value={textPrompt}
          onChange={(e) => setTextPrompt(e.target.value)}
          placeholder="Enter your segmentation prompt (e.g., '请输入想要分割的牙齿')"
          className="w-full px-3 py-2 border rounded-md text-sm bg-background resize-none"
          rows={3}
          disabled={isSegmenting}
        />
        <p className="text-xs text-muted-foreground">
          Describe what you want to segment in the image
        </p>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium">Target Mode</label>
        <select
          value={targetMode}
          onChange={(e) => setTargetMode(e.target.value as 'single' | 'multi')}
          className="w-full px-3 py-2 border rounded-md text-sm bg-background"
          disabled={isSegmenting}
        >
          <option value="single">Single Target（单目标）</option>
          <option value="multi">Multiple Targets（多目标）</option>
        </select>
      </div>

      {/* 执行分割按钮 */}
      <button
        onClick={handleSegment}
        disabled={!currentDataId || !selectedModelId || isSegmenting || !textPrompt.trim()}
        className="w-full px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isSegmenting ? 'Segmenting...' : 'Run Segmentation'}
      </button>

      <button
        onClick={handleClearSegmentation}
        disabled={!currentDataId || isSegmenting || !hasSegmentationResult}
        className="w-full px-4 py-2 border border-input bg-background rounded-md hover:bg-muted transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Clear
      </button>

      {/* 错误提示 */}
      {error && (
        <div className="p-3 bg-destructive/10 border border-destructive rounded-md">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      {/* 分割结果显示控制 */}
      {currentDataId && (
        <div className="border-t pt-4 space-y-3">
          <h3 className="text-sm font-medium">Visualization</h3>

          {/* 显示/隐藏分割结果开关 */}
          <div className="flex items-center justify-between">
            <span className="text-sm">Show Segmentation</span>
            <button
              onClick={toggleSegmentation}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                showSegmentation ? 'bg-primary' : 'bg-muted'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                  showSegmentation ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* 透明度调节 */}
          <div className="space-y-2">
            <div className="flex justify-between">
              <span className="text-sm">Opacity</span>
              <span className="text-sm text-muted-foreground">
                {Math.round(segmentationOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.1"
              value={segmentationOpacity}
              onChange={(e) => setOpacity(parseFloat(e.target.value))}
              className="w-full"
            />
          </div>
        </div>
      )}

      {/* 当前数据信息 */}
      {currentData && (
        <div className="border-t pt-4">
          <h3 className="text-sm font-medium mb-2">Current Data</h3>
          <div className="text-xs text-muted-foreground space-y-1">
            <p>Type: {isVolume ? '3D Volume' : '2D Image'}</p>
            {currentData.filename && <p>File: {currentData.filename}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
