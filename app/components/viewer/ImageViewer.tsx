'use client';

// 医学影像单张图片查看器组件
// 作用：显示用户上传的 2D 医学图片（如 PNG/JPG），通过 canvas 渲染像素数据

import { useEffect, useRef } from 'react';
import { useMedicalStore } from '../../stores/medical-store';

export function ImageViewer() {
  // canvasRef 用于引用 canvas DOM 元素
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // 从 zustand 获取当前已加载的所有图片和当前被选中的数据 ID
  const { images, currentDataId } = useMedicalStore();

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

    // 设置 canvas 尺寸为图片宽高，并填充图片像素数据
    canvas.width = image.width;
    canvas.height = image.height;
    ctx.putImageData(image.data, 0, 0);
  }, [images, currentDataId]);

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
