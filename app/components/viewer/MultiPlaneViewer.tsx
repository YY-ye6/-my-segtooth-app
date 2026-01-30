'use client';

// 多平面医学影像查看组件
// 作用：同时展示体数据的三大正交方向切片（轴向、矢状、冠状）
// 每个方向由 SliceViewer 子组件渲染，方便对三维医学影像数据进行综合观察和分析

import { SliceViewer } from './SliceViewer';

export function MultiPlaneViewer() {
  return (
    // 2x2 网格布局：矢状位（左上）、轴位（右上）、冠状位（左下）、3D视图（右下）
    <div className="grid grid-cols-1 md:grid-cols-2 grid-rows-2 gap-2 h-full">
      {/* 矢状切片（体侧面）- 左上 */}
      <SliceViewer plane="sagittal" />
      {/* 轴向切片（横断面）- 右上 */}
      <SliceViewer plane="axial" />
      {/* 冠状切片（前额面）- 左下 */}
      <SliceViewer plane="coronal" />
      {/* 空白区域 - 右下 */}
      <div className="border border-dashed border-muted-foreground/20 rounded flex items-center justify-center">
        <span className="text-sm text-muted-foreground">3D View (Coming Soon)</span>
      </div>
    </div>
  );
}
