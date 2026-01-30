'use client';

// 切片查看器（SliceViewer）组件
// 用途：用于显示三维医学影像体数据（如 NIfTI）的某个方向（轴向/矢状/冠状）二维切片
// 承担在 canvas 上渲染 slice 图像的功能，给多平面（MPR）展示提供子组件支持
// 支持滑块和鼠标滚轮切换切片

import { useEffect, useRef } from 'react';
import { useMedicalStore } from '../../stores/medical-store';
import { extractSlice } from '../../lib/slice-extractor';
import { ViewPlane } from '../../types/medical';
import { Slider } from '@/components/ui/slider';

interface SliceViewerProps {
  // 指定切片方向：axial（轴位）、sagittal（矢状位）、coronal（冠状位）
  plane: ViewPlane;
}

// 不同方向对应的中文/英文标签
const planeLabels: Record<ViewPlane, string> = {
  axial: '轴位 (Axial)',
  sagittal: '矢状位 (Sagittal)',
  coronal: '冠状位 (Coronal)',
};

export function SliceViewer({ plane }: SliceViewerProps) {
  // canvasRef 用于获取 canvas DOM 元素
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // 从 zustand store 获取体数据 volume 集合、当前选中数据 ID、各方向当前切片索引
  const { volumes, currentDataId, sliceIndices, setSliceIndex } = useMedicalStore();

  // 计算当前体数据与最大切片序号
  const volume = currentDataId ? volumes.get(currentDataId) : null;
  // maxSlice：当前方向下的切片最大序号（从 0 开始）
  const maxSlice = volume
    ? plane === 'axial'
      ? volume.dimensions[2] - 1
      : plane === 'sagittal'
      ? volume.dimensions[0] - 1
      : volume.dimensions[1] - 1
    : 0;

  // 每当关联数据变化时，渲染当前体数据对应方向的切片到 canvas
  useEffect(() => {
    // 若 canvas 未挂载或无选中数据，直接返回
    if (!canvasRef.current || !currentDataId) return;

    // 获取当前 volume 数据
    const volume = volumes.get(currentDataId);
    if (!volume) return;

    // 获取当前方向的切片索引
    const sliceIndex = sliceIndices[plane];
    // 提取对应的二维切片像素数据
    const imageData = extractSlice(volume, plane, sliceIndex);

    // 获取 canvas 渲染上下文
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 根据切片尺寸缩放 canvas 并渲染像素数据
    canvas.width = imageData.width;
    canvas.height = imageData.height;
    ctx.putImageData(imageData, 0, 0);
  }, [volumes, currentDataId, sliceIndices, plane]);

  // 鼠标滚轮事件处理
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 1 : -1;
      const currentIndex = sliceIndices[plane];
      const newIndex = Math.max(0, Math.min(maxSlice, currentIndex + delta));
      if (newIndex !== currentIndex) {
        setSliceIndex(plane, newIndex);
      }
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [plane, sliceIndices, setSliceIndex, maxSlice]);

  // 滑块值变化处理
  const handleSliderChange = (value: number[]) => {
    setSliceIndex(plane, value[0]);
  };

  // 组件渲染逻辑
  return (
    <div className="flex flex-col h-full">
      {/* 顶部栏：显示当前方向和切片序号 */}
      <div className="flex items-center justify-between p-2 border-b bg-muted/30">
        <span className="text-sm font-medium">{planeLabels[plane]}</span>
        <span className="text-xs text-muted-foreground">
          {/* 切片序号显示为 1-based */}
          {sliceIndices[plane] + 1} / {maxSlice + 1}
        </span>
      </div>
      {/* 主体区域：canvas 渲染医学切片 */}
      <div className="flex-1 flex items-center justify-center bg-muted/10 overflow-hidden">
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-full object-contain cursor-crosshair"
        />
      </div>
      {/* 底部滑块控制 */}
      {volume && (
        <div className="p-3 border-t bg-muted/20">
          <Slider
            value={[sliceIndices[plane]]}
            onValueChange={handleSliderChange}
            max={maxSlice}
            min={0}
            step={1}
            className="cursor-pointer"
          />
        </div>
      )}
    </div>
  );
}
