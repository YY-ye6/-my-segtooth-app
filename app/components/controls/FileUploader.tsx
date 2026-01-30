'use client';

// 文件上传组件：支持拖拽或点击选择医学影像文件（NIfTI 或图片），上传后调用 zustand store 的加载方法
import { useCallback } from 'react';
import { useMedicalStore } from '../../stores/medical-store';

export function FileUploader() {
  // 从 store 获取加载 3D 数据（NIfTI）和 2D 图片的方法
  const { loadVolume, loadImage } = useMedicalStore();

  // 处理本地文件选择事件
  const handleFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;

      // 获取文件扩展名，统一小写
      const extension = file.name.split('.').pop()?.toLowerCase();

      // 判断文件类型，是 NIfTI 文件则用 loadVolume，否则是常规图片则用 loadImage
      if (extension === 'nii' || file.name.endsWith('.nii.gz')) {
        // 加载 NIfTI 体数据
        await loadVolume(file);
      } else if (extension === 'png' || extension === 'jpg' || extension === 'jpeg') {
        // 加载 2D 图片
        await loadImage(file);
      } else {
        // 不支持的文件类型，弹窗提示
        alert('Unsupported file format. Please upload NIfTI (.nii, .nii.gz) or image files (PNG, JPG).');
      }
    },
    [loadVolume, loadImage]
  );

  // 处理拖拽上传事件
  const handleDrop = useCallback(
    async (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const file = event.dataTransfer.files[0];
      if (!file) return;

      // 获取扩展名
      const extension = file.name.split('.').pop()?.toLowerCase();

      // 文件类型判断和处理
      if (extension === 'nii' || file.name.endsWith('.nii.gz')) {
        await loadVolume(file);
      } else if (extension === 'png' || extension === 'jpg' || extension === 'jpeg') {
        await loadImage(file);
      } else {
        alert('Unsupported file format. Please upload NIfTI (.nii, .nii.gz) or image files (PNG, JPG).');
      }
    },
    [loadVolume, loadImage]
  );

  // 阻止拖拽默认行为（需要，否则 drop 事件不会触发）
  const handleDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
  }, []);

  // 渲染上传区域
  return (
    <div
      onDrop={handleDrop}              // 拖拽上传
      onDragOver={handleDragOver}      // 防止默认效果
      className="border-2 border-dashed border-border rounded-lg p-8 text-center hover:border-primary transition-colors"
    >
      <div className="space-y-4">
        {/* 说明文字 */}
        <div className="text-muted-foreground">
          <p className="text-lg font-medium">Upload Medical Image</p>
          <p className="text-sm">Drag and drop or click to browse</p>
        </div>
        {/* 支持格式说明 */}
        <div className="text-xs text-muted-foreground">
          Supported formats: NIfTI (.nii, .nii.gz), PNG, JPG
        </div>
        {/* 文件选择按钮（隐藏原生 input，使用 label 触发） */}
        <input
          type="file"
          accept=".nii,.gz,.png,.jpg,.jpeg,image/png,image/jpeg"
          onChange={handleFileChange}
          className="hidden"
          id="file-upload"
        />
        <label
          htmlFor="file-upload"
          className="inline-block px-4 py-2 bg-primary text-primary-foreground rounded-md cursor-pointer hover:bg-primary/90 transition-colors"
        >
          Choose File
        </label>
      </div>
    </div>
  );
}
