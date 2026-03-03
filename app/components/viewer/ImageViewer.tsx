'use client';

/**
 * 医学影像单张图片查看器组件（增强版）
 * 作用：显示用户上传的 2D 医学图片（如 PNG/JPG），并支持叠加显示 AI 分割结果
 */

import { useEffect, useMemo, useRef } from 'react';
import { useMedicalStore } from '../../stores/medical-store';
import { useSegmentationStore } from '../../stores/segmentation-store';

export function ImageViewer() {
  // canvasRef 用于引用 canvas DOM 元素
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // 从 medical store 获取当前已加载的所有图片和当前被选中的数据 ID
  const { images, currentDataId } = useMedicalStore();

  // 从 segmentation store 获取分割结果和显示设置
  const { results, showSegmentation, segmentationOpacity } = useSegmentationStore();
  const segmentationResult = useMemo(
    () => (currentDataId ? results.get(currentDataId) : undefined),
    [currentDataId, results]
  );

  useEffect(() => {
    // 若当前没有选中的数据或 canvas 未挂载，则不处理
    if (!canvasRef.current || !currentDataId) return;

    // 根据当前 ID 获取图片对象（Image2D 类型，包含像素数据）
    const image = images.get(currentDataId);
    if (!image) return;

    const canvas = canvasRef.current;
    // 获取 canvas 2d 渲染上下文
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 设置 canvas 尺寸为图片宽高
    canvas.width = image.width;
    canvas.height = image.height;

    // 绘制原始图片
    ctx.putImageData(image.data, 0, 0);

    // 如果需要显示分割结果且存在分割数据，则叠加绘制
    if (showSegmentation && segmentationResult) {
      const masks = segmentationResult.masks;
      const [maskWidth, maskHeight] = segmentationResult.maskShape;

      // 缩放掩码以匹配当前图片尺寸
      const scaleX = image.width / maskWidth;
      const scaleY = image.height / maskHeight;

      // 为多个掩码使用不同颜色（绿色、红色、蓝色、黄色、青色、品红）
      const colors = [
        `rgba(0, 255, 0, ${segmentationOpacity * 0.5})`,   // 绿色
        `rgba(255, 0, 0, ${segmentationOpacity * 0.5})`,   // 红色
        `rgba(0, 0, 255, ${segmentationOpacity * 0.5})`,   // 蓝色
        `rgba(255, 255, 0, ${segmentationOpacity * 0.5})`, // 黄色
        `rgba(0, 255, 255, ${segmentationOpacity * 0.5})`, // 青色
        `rgba(255, 0, 255, ${segmentationOpacity * 0.5})`, // 品红
      ];

      // 绘制所有掩码
      masks.forEach((maskData, maskIndex) => {
        const mask = maskData.mask;
        const color = colors[maskIndex % colors.length];

        // 遍历掩码，绘制非零区域
        for (let maskY = 0; maskY < maskHeight; maskY++) {
          for (let maskX = 0; maskX < maskWidth; maskX++) {
            const maskIndex = maskY * maskWidth + maskX;
            if (mask[maskIndex] > 0) {
              // 将掩码坐标映射到图像坐标
              const x = Math.floor(maskX * scaleX);
              const y = Math.floor(maskY * scaleY);
              const w = Math.ceil(scaleX);
              const h = Math.ceil(scaleY);
              ctx.fillStyle = color;
              ctx.fillRect(x, y, w, h);
            }
          }
        }
      });

    }
  }, [images, currentDataId, results, showSegmentation, segmentationOpacity]);

  const colorNames = ['Green', 'Red', 'Blue', 'Yellow', 'Cyan', 'Magenta'];
  const colorHexes = ['#22c55e', '#f43f5e', '#3b82f6', '#eab308', '#06b6d4', '#d946ef'];

  return (
    <div className="flex flex-col items-center justify-center w-full h-full bg-muted/20 p-2">
      {currentDataId ? (
        <>
          {/* 有已加载图片时，显示 canvas，内容由 useEffect 渲染 */}
          <canvas
            ref={canvasRef}
            className="max-w-full max-h-full object-contain"
          />

          {showSegmentation && segmentationResult && segmentationResult.masks.length > 0 ? (
            <div className="mt-3 w-full rounded-2xl border border-border/80 bg-background p-4">
              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <h3 className="text-xl font-semibold tracking-tight text-foreground">
                  分割结果 ({segmentationResult.masks.length} 个对象)
                </h3>
                <p className="text-sm text-muted-foreground">
                  提示词: &quot;{segmentationResult.metadata.prompt}&quot;
                </p>
              </div>

              <div className="mt-3 flex flex-wrap gap-3">
                {segmentationResult.masks.map((maskData, index) => (
                  <div
                    key={`${index}-${maskData.confidence}`}
                    className="flex min-w-[260px] items-center gap-3 rounded-xl border border-border bg-card px-4 py-3"
                  >
                    <span
                      className="inline-block h-5 w-5 rounded-full"
                      style={{ backgroundColor: colorHexes[index % colorHexes.length] }}
                    />
                    <span className="text-base font-medium text-foreground">{colorNames[index % colorNames.length]}</span>
                    <span className="text-sm text-muted-foreground">
                      置信度: {(maskData.confidence * 100).toFixed(1)}%
                    </span>
                    <span className="text-sm text-muted-foreground">
                      像素: {maskData.maskPixels.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : (
        // 未加载图片时，提示用户
        <div className="text-muted-foreground text-center">
          <p>尚未加载图片</p>
          <p className="text-sm mt-2">请上传图片以查看</p>
        </div>
      )}
    </div>
  );
}
