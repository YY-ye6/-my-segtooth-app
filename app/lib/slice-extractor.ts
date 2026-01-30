import { VolumeData, ViewPlane } from '../types/medical';

/**
 * 从三维医学影像体数据中提取某一方向（轴向/矢状/冠状）的二维切片，
 * 并返回可直接用于 Canvas 渲染的 ImageData 像素数据。
 *
 * @param volume     三维体数据（VolumeData 类型）
 * @param plane      切片方向（'axial' 轴向, 'sagittal' 矢状, 'coronal' 冠状）
 * @param sliceIndex 切片序号（从 0 开始）
 * @returns          对应方向该序号切片的 ImageData 对象
 */
export function extractSlice(
  volume: VolumeData,
  plane: ViewPlane,
  sliceIndex: number
): ImageData {
  // 体数据维度：[宽, 高, 深]，分别对应 X, Y, Z
  const [width, height, depth] = volume.dimensions;
  let sliceWidth: number;
  let sliceHeight: number;
  let sliceData: Uint8ClampedArray;

  // 获取窗宽窗位设置
  const windowWidth = volume.windowWidth ?? 255;
  const windowLevel = volume.windowLevel ?? 127.5;

  switch (plane) {
    case 'axial': {
      // 轴向: 横断面 (XY平面，沿Z轴切)
      sliceWidth = width;
      sliceHeight = height;
      sliceData = new Uint8ClampedArray(sliceWidth * sliceHeight * 4);

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          // 体素在 volume.data 数组中的一维索引
          const volumeIndex = x + y * width + sliceIndex * width * height;
          // 应用窗宽窗位进行灰度归一化到 0-255
          const value = applyWindowing(volume.data[volumeIndex], windowWidth, windowLevel);
          // 在切片二维数组中的一维 RGBA 偏移量
          const pixelIndex = (y * sliceWidth + x) * 4;
          // 灰度赋值到 R,G,B 通道，A=255
          sliceData[pixelIndex] = value;     // R
          sliceData[pixelIndex + 1] = value; // G
          sliceData[pixelIndex + 2] = value; // B
          sliceData[pixelIndex + 3] = 255;   // A
        }
      }
      break;
    }

    case 'sagittal': {
      // 矢状位: 体侧面 (YZ平面，沿X轴切)
      sliceWidth = height;
      sliceHeight = depth;
      sliceData = new Uint8ClampedArray(sliceWidth * sliceHeight * 4);

      for (let z = 0; z < depth; z++) {
        for (let y = 0; y < height; y++) {
          // 在体数据中的一维索引
          const volumeIndex = sliceIndex + y * width + z * width * height;
          const value = applyWindowing(volume.data[volumeIndex], windowWidth, windowLevel);
          // 切片中 (z, y) → 一维 RGBA 偏移量
          const pixelIndex = (z * sliceWidth + y) * 4;
          sliceData[pixelIndex] = value;
          sliceData[pixelIndex + 1] = value;
          sliceData[pixelIndex + 2] = value;
          sliceData[pixelIndex + 3] = 255;
        }
      }
      break;
    }

    case 'coronal': {
      // 冠状位: 前额面 (XZ平面，沿Y轴切)
      sliceWidth = width;
      sliceHeight = depth;
      sliceData = new Uint8ClampedArray(sliceWidth * sliceHeight * 4);

      for (let z = 0; z < depth; z++) {
        for (let x = 0; x < width; x++) {
          // 一维 volume 索引
          const volumeIndex = x + sliceIndex * width + z * width * height;
          const value = applyWindowing(volume.data[volumeIndex], windowWidth, windowLevel);
          // (z, x) 在切片像素数组中的 RGBA 偏移
          const pixelIndex = (z * sliceWidth + x) * 4;
          sliceData[pixelIndex] = value;
          sliceData[pixelIndex + 1] = value;
          sliceData[pixelIndex + 2] = value;
          sliceData[pixelIndex + 3] = 255;
        }
      }
      break;
    }
  }

  // 优先使用浏览器 canvas API 创建 ImageData，兼容更多浏览器
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const imageData = ctx.createImageData(sliceWidth, sliceHeight);
      imageData.data.set(sliceData);
      return imageData;
    }
  }

  // Node 环境或部分 SSR 情况 fallback 用原生 ImageData 构造
  return new ImageData(new Uint8ClampedArray(sliceData), sliceWidth, sliceHeight);
}

/**
 * 应用窗宽窗位（Window/Level）进行医学影像灰度映射
 * 这是医学影像显示的标准方法，用于将原始像素值映射到可视化的 0-255 范围
 *
 * @param value 原始体素值
 * @param windowWidth 窗宽（显示的灰度范围）
 * @param windowLevel 窗位（显示范围的中心值）
 * @returns 映射后的 0-255 像素值
 */
function applyWindowing(value: number, windowWidth: number, windowLevel: number): number {
  const minValue = windowLevel - windowWidth / 2;
  const maxValue = windowLevel + windowWidth / 2;

  if (value <= minValue) return 0;
  if (value >= maxValue) return 255;

  return Math.round(((value - minValue) / windowWidth) * 255);
}

/**
 * 获取三维体数据在指定方向上的中间切片序号 (用于初始展示)
 * 
 * @param volume 三维体数据
 * @param plane  切片方向
 * @returns      中间切片的索引号
 */
export function getMiddleSliceIndex(volume: VolumeData, plane: ViewPlane): number {
  const [width, height, depth] = volume.dimensions;

  switch (plane) {
    case 'axial':
      return Math.floor(depth / 2);
    case 'sagittal':
      return Math.floor(width / 2);
    case 'coronal':
      return Math.floor(height / 2);
  }
}
