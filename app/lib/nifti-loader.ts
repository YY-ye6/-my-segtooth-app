/**
 * NIfTI 文件加载工具
 * 
 * 功能：
 * - 支持加载原始 NIfTI（.nii）以及 gzip 压缩（.nii.gz）医学影像文件
 * - 解压（如需）、解析头信息和图像数据
 * - 统一转为 VolumeData 类型，便于医学影像三维可视化
 */

import * as nifti from 'nifti-reader-js';
import pako from 'pako';
import { VolumeData, NiftiHeader } from '../types/medical';

/**
 * 加载 NIfTI 文件（支持 .nii/.nii.gz），解析并返回体数据对象 VolumeData
 * @param file 用户上传的 NIfTI 文件（File 实例，支持.gz 压缩）
 * @returns VolumeData 三维体数据对象
 * @throws 解析失败时抛出异常
 */
export async function loadNiftiFile(file: File): Promise<VolumeData> {
  // 读取文件原始二进制数据
  const arrayBuffer = await file.arrayBuffer();
  let data = new Uint8Array(arrayBuffer);

  // 如果是 .gz 压缩文件，则进行解压
  if (file.name.endsWith('.gz')) {
    data = pako.inflate(data);
  }

  // 检查是不是有效的 NIfTI 文件
  if (!nifti.isNIFTI(data.buffer)) {
    throw new Error('不是有效的 NIfTI 文件');
  }

  // 解析 NIfTI 文件头信息
  const header = nifti.readHeader(data.buffer);
  if (!header) {
    throw new Error('无法读取 NIfTI 文件头');
  }

  // 读取图像体素数据
  const image = nifti.readImage(header, data.buffer);
  if (!image) {
    throw new Error('无法读取 NIfTI 图像数据');
  }

  // 根据头信息的数据类型，转换为合适的 typed array
  let typedData: Float32Array | Uint8Array;
  if (header.datatypeCode === nifti.NIFTI1.TYPE_UINT8) {
    // 无符号 8 位整数
    typedData = new Uint8Array(image);
  } else if (header.datatypeCode === nifti.NIFTI1.TYPE_INT16) {
    // 16 位有符号整数，转换为 float32 便于渲染和处理
    typedData = new Float32Array(new Int16Array(image));
  } else if (header.datatypeCode === nifti.NIFTI1.TYPE_FLOAT32) {
    // 32 位浮点型
    typedData = new Float32Array(image);
  } else {
    // 其他类型，默认转为 float32
    typedData = new Float32Array(image);
  }

  // 组装 NIfTI 文件头部关键信息，便于后续 reference
  const niftiHeader: NiftiHeader = {
    dims: Array.from(header.dims),
    pixDims: Array.from(header.pixDims),
    qform_code: header.qform_code,
    sform_code: header.sform_code,
    vox_offset: header.vox_offset,
    scl_slope: header.scl_slope,
    scl_inter: header.scl_inter,
    xyzt_units: header.xyzt_units,
    cal_max: header.cal_max,
    cal_min: header.cal_min,
    slice_duration: header.slice_duration,
    toffset: header.toffset,
    description: header.description,
  };

  // 组装 VolumeData 对象（基础三维体数据结构）
  // 计算数据的最小值、最大值和统计信息用于窗宽窗位
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;

  for (let i = 0; i < typedData.length; i++) {
    const val = typedData[i];
    if (val < min) min = val;
    if (val > max) max = val;
    sum += val;
  }

  const mean = sum / typedData.length;
  const dataRange = max - min;

  // 使用更窄的窗宽以提高对比度（使用数据范围的60%）
  // 并将窗位设置为平均值，这样可以更好地显示组织结构
  const windowWidth = dataRange * 0.6;
  const windowLevel = mean;

  const volumeData: VolumeData = {
    id: crypto.randomUUID(), // 分配唯一ID
    format: 'nifti',
    // 体素维度，[width, height, depth]
    dimensions: [header.dims[1], header.dims[2], header.dims[3]],
    // 体素实际空间大小（mm）
    spacing: [header.pixDims[1], header.pixDims[2], header.pixDims[3]],
    data: typedData, // 图像体素数值数据
    header: niftiHeader, // 头信息
    filename: file.name, // 文件名
    windowWidth, // 窗宽
    windowLevel, // 窗位
  };

  return volumeData;
}
