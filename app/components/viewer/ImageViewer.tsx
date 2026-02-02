'use client';

/**
 * 医学影像单张图片查看器组件（增强版）
 * 作用：显示用户上传的 2D 医学图片（如 PNG/JPG），并支持叠加显示 AI 分割结果
 */

import { useEffect, useRef } from 'react';
import { useMedicalStore } from '../../stores/medical-store';
import { useSegmentationStore } from '../../stores/segmentation-store';

export function ImageViewer() {
  // canvasRef 用于引用 canvas DOM 元素
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // 从 medical store 获取当前已加载的所有图片和当前被选中的数据 ID
  const { images, currentDataId } = useMedicalStore();

  // 从 segmentation store 获取分割结果和显示设置
  const { results, showSegmentation, segmentationOpacity } = useSegmentationStore();

  useEffect(() => {
    // 若当前没有选中的数据或 canvas 未挂载，则不处理
    if (!canvasRef.current || !currentDataId) return;

    // 根据当前 ID 获取图片对象（Image2D 类型，包含像素数据）
    const image = images.get(currentDataId);
    if (!image) return;

    // 获取分割结果（如果存在）
    const segmentationResult = results.get(currentDataId);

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

      // 在角落显示分割信息
      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      const infoHeight = 45 + masks.length * 15;
      ctx.fillRect(10, 10, 250, infoHeight);

      ctx.fillStyle = 'white';
      ctx.font = '14px sans-serif';
      ctx.fillText(`AI Segmentation (${masks.length} object${masks.length > 1 ? 's' : ''})`, 20, 30);

      ctx.font = '12px sans-serif';
      ctx.fillText(`Prompt: "${segmentationResult.metadata.prompt}"`, 20, 50);

      // 显示每个掩码的置信度
      masks.forEach((maskData, index) => {
        const colorNames = ['Green', 'Red', 'Blue', 'Yellow', 'Cyan', 'Magenta'];
        const colorName = colorNames[index % colorNames.length];
        ctx.fillStyle = colorName === 'Green' ? '#90EE90' :
                       colorName === 'Red' ? '#FF6B6B' :
                       colorName === 'Blue' ? '#6B6BFF' :
                       colorName === 'Yellow' ? '#FFFF90' :
                       colorName === 'Cyan' ? '#90FFFF' : '#FF90FF';
        ctx.fillText(`${colorName}: ${(maskData.confidence * 100).toFixed(1)}% (${maskData.mask_pixels} px)`,
                     20, 65 + index * 15);
      });
    }
  }, [images, currentDataId, results, showSegmentation, segmentationOpacity]);

  return (
    <div className="flex items-center justify-center w-full h-full bg-muted/20">
      {currentDataId ? (
        // 有已加载图片时，显示 canvas，内容由 useEffect 渲染
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-full object-contain"
        />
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
