/**
 * 医学影像常用类型定义
 *
 * 提供多模态医学影像文件格式、三维体数据结构、NIfTI 文件头信息、切片数据结构、2D 图片对象等类型。
 */

// 影像文件格式类型，目前支持 NIfTI、PNG、JPG
export type ImageFormat = 'nifti' | 'png' | 'jpg';

// 切片显示的解剖平面类型：轴向、矢状位、冠状位
export type ViewPlane = 'axial' | 'sagittal' | 'coronal';

/**
 * 三维体数据对象
 * 主要用于存储医学影像的 3D 体素及元数据，来源如 NIfTI 文件
 */
export interface VolumeData {
  id: string;                               // 数据唯一标识
  format: ImageFormat;                      // 文件格式类型
  dimensions: [number, number, number];     // 体素维度 [宽, 高, 深]
  spacing: [number, number, number];        // 体素物理间距（单位 mm），用于三维重建
  data: Float32Array | Uint8Array;          // 体素原始数值（浮点型或无符号整型）
  header?: NiftiHeader;                     // 可选：NIfTI 文件头，便于后续引用
  filename?: string;                        // 可选：原始文件名
  windowWidth?: number;                     // 可选：默认窗宽（用于影像窗宽窗位调整）
  windowLevel?: number;                     // 可选：默认窗位
}

/**
 * NIfTI 文件头主要信息（取自 nifti-reader）
 * 仅包含渲染/定位等常用关键字段
 */
export interface NiftiHeader {
  dims: number[];           // 维度数组（原始 header.dims）
  pixDims: number[];        // 各维体素物理大小（mm）（header.pixDims）
  qform_code: number;       // qform 坐标系代码
  sform_code: number;       // sform 坐标系代码
  vox_offset: number;       // 数据区起始偏移（字节）
  scl_slope: number;        // 强度缩放因子
  scl_inter: number;        // 强度偏移量
  xyzt_units: number;       // 单位（空间/时间 mm/ms 等）
  cal_max: number;          // 数据归一化最大值
  cal_min: number;          // 数据归一化最小值
  slice_duration: number;   // 切片采集时间
  toffset: number;          // 时间偏移
  description: string;      // 描述字段
}

/**
 * 单个切片数据对象
 * 用于存储沿指定方向（平面）提取的二维切片信息与像素数据
 */
export interface SliceData {
  plane: ViewPlane;                   // 切片解剖平面（轴向/矢状/冠状）
  index: number;                      // 当前切片在该方向的序号（0 开始）
  imageData: ImageData;               // 可用于 Canvas 渲染的像素数据
  dimensions: [number, number];       // 切片宽高
}

/**
 * 二维医学图片类型（如 PNG/JPG ）
 */
export interface Image2D {
  id: string;               // 唯一标识
  format: 'png' | 'jpg';    // 图片格式
  width: number;            // 宽度（像素）
  height: number;           // 高度（像素）
  data: ImageData;          // 图片像素数据（RGBA 形式）
  filename?: string;        // 可选：文件名
}
