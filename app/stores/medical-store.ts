/**
 * 医学影像全局状态管理（基于 zustand）
 * 作用：用于管理三维医学体数据（NIfTI）、2D医学图片、当前选中数据、切片浏览状态等。
 * 支持医学影像的上传、加载、查看、切片定位等核心逻辑。
 */

import { create } from 'zustand';
import { VolumeData, Image2D, ViewPlane } from '../types/medical';
import { loadNiftiFile } from '../lib/nifti-loader';
import { getMiddleSliceIndex } from '../lib/slice-extractor';

/**
 * MedicalStore
 * - volumes: 存储所有已加载的三维体数据（NIfTI），以 Map 形式保存，key 为各自唯一ID
 * - images: 存储所有已加载的2D医学图片
 * - currentDataId: 当前选中的数据（volume 或 image）的唯一ID
 * - currentPlane: 当前多平面查看的方向（axial/sagittal/coronal）
 * - sliceIndices: 每个方向下当前处于第几张切片（适用于体数据）
 * 
 * actions:
 * - loadVolume：加载 NIfTI 体数据文件
 * - loadImage：加载 2D 图片文件
 * - setCurrentPlane：切换浏览方向
 * - setSliceIndex：设置指定方向的切片序号
 * - reset：重置所有影像数据及状态
 */
interface MedicalStore {
  // 数据状态
  volumes: Map<string, VolumeData>;           // 三维体数据集合（NIfTI）
  images: Map<string, Image2D>;               // 2D 图片集合
  currentDataId: string | null;               // 当前选中数据ID

  // 浏览状态
  currentPlane: ViewPlane;                    // 当前观察方向
  sliceIndices: Record<ViewPlane, number>;    // 各方向当前切片 index

  // 操作方法
  loadVolume: (file: File) => Promise<void>;                          // 加载三维体数据（NIfTI）
  loadImage: (file: File) => Promise<void>;                           // 加载 2D 图片
  setCurrentPlane: (plane: ViewPlane) => void;                        // 切换观察方向
  setSliceIndex: (plane: ViewPlane, index: number) => void;           // 设置某方向切片序号
  reset: () => void;                                                  // 重置所有状态
}

// 创建全局医学影像 store（基于 zustand）
export const useMedicalStore = create<MedicalStore>((set) => ({
  // 初始状态
  volumes: new Map(),
  images: new Map(),
  currentDataId: null,
  currentPlane: 'axial',
  sliceIndices: {
    axial: 0,
    sagittal: 0,
    coronal: 0,
  },

  /**
   * 加载并存储 NIfTI 三维体数据
   * - 调用 loadNiftiFile 实际解析 NIfTI 文件并标准化为 VolumeData
   * - 计算三大方向的中间切片 index 作为初始状态，方便浏览
   * - 新 volume 添加入全局 volumes，置为当前数据
   */
  loadVolume: async (file: File) => {
    try {
      const volumeData = await loadNiftiFile(file);

      // 计算三大方向的中间切片序号
      const axialIndex = getMiddleSliceIndex(volumeData, 'axial');
      const sagittalIndex = getMiddleSliceIndex(volumeData, 'sagittal');
      const coronalIndex = getMiddleSliceIndex(volumeData, 'coronal');

      // 更新 store，插入新的体数据 volume，当前选中数据ID以及各方向初始切片 index
      set((state) => {
        const newVolumes = new Map(state.volumes);
        newVolumes.set(volumeData.id, volumeData);
        return {
          volumes: newVolumes,
          currentDataId: volumeData.id,
          sliceIndices: {
            axial: axialIndex,
            sagittal: sagittalIndex,
            coronal: coronalIndex,
          },
        };
      });
    } catch (error) {
      console.error('Error loading volume:', error);
      alert(`Failed to load NIfTI file: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  },

  /**
   * 加载 2D 医学图片（支持 PNG/JPG）
   * - 内部会创建 <img> 元素加载文件，然后读取像素数据为 ImageData，规范化为 Image2D
   * - 成功后加入 images 集合，设为当前选中数据
   */
  loadImage: async (file: File) => {
    try {
      const imageId = crypto.randomUUID();

      // 创建 <img> 标签并异步读取文件对象地址
      const img = new Image();
      const url = URL.createObjectURL(file);

      await new Promise<void>((resolve, reject) => {
        img.onload = () => {
          // 利用 canvas 获取图片像素数据
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');

          if (!ctx) {
            reject(new Error('Failed to get canvas context'));
            return;
          }

          ctx.drawImage(img, 0, 0);
          const imageData = ctx.getImageData(0, 0, img.width, img.height);

          // 组装 Image2D 对象
          const image2D: Image2D = {
            id: imageId,
            format: file.name.endsWith('.png') ? 'png' : 'jpg',
            width: img.width,
            height: img.height,
            data: imageData,
            filename: file.name,
          };

          // 更新 store，插入新图片并标记当前选中ID
          set((state) => {
            const newImages = new Map(state.images);
            newImages.set(imageId, image2D);
            return {
              images: newImages,
              currentDataId: imageId,
            };
          });

          URL.revokeObjectURL(url);
          resolve();
        };

        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('Failed to load image'));
        };

        img.src = url;
      });
    } catch (error) {
      console.error('Error loading image:', error);
      alert('Failed to load image. Please try again.');
    }
  },

  /**
   * 切换当前多平面浏览方向（仅用于 MPR 视图）
   */
  setCurrentPlane: (plane: ViewPlane) => {
    set({ currentPlane: plane });
  },

  /**
   * 设置某个方向的切片显示索引
   * plane: 指定方向；index: 切片序号
   */
  setSliceIndex: (plane: ViewPlane, index: number) => {
    set((state) => ({
      sliceIndices: {
        ...state.sliceIndices,
        [plane]: index,
      },
    }));
  },

  /**
   * 重置所有医学影像数据和浏览状态（清空 volumes/images 等）
   */
  reset: () => {
    set({
      volumes: new Map(),
      images: new Map(),
      currentDataId: null,
      currentPlane: 'axial',
      sliceIndices: {
        axial: 0,
        sagittal: 0,
        coronal: 0,
      },
    });
  },
}));
