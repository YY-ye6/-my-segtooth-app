'use client';

import { FileUploader } from './components/controls/FileUploader';
import { ImageViewer } from './components/viewer/ImageViewer';
import { MultiPlaneViewer } from './components/viewer/MultiPlaneViewer';
import { useMedicalStore } from './stores/medical-store';

export default function MedicalViewerPage() {
  const { currentDataId, volumes, images } = useMedicalStore();

  // Check if current data is a volume (3D) or image (2D)
  const isVolume = currentDataId ? volumes.has(currentDataId) : false;
  const isImage = currentDataId ? images.has(currentDataId) : false;

  // Get current data filename
  const currentData = currentDataId
    ? volumes.get(currentDataId) || images.get(currentDataId)
    : null;
  const filename = currentData?.filename;

  return (
    <div className="h-screen w-full flex flex-col">
      <header className="border-b p-4">
        <h1 className="text-2xl font-bold">Medical Image Viewer</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Upload and visualize medical images with AI-powered segmentation
        </p>
      </header>
      <main className="flex-1 flex gap-4 p-4 overflow-hidden">
        {/* Left Panel - File Upload and Controls */}
        <aside className="w-80 flex flex-col gap-4">
          <div className="border rounded-lg p-4">
            <h2 className="text-lg font-semibold mb-4">File Upload</h2>
            <FileUploader />
          </div>

          {currentDataId && (
            <div className="border rounded-lg p-4">
              <h2 className="text-lg font-semibold mb-4">File Info</h2>
              {filename && (
                <div className="space-y-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Filename</p>
                    <p className="text-sm font-medium break-all">{filename}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Type</p>
                    <p className="text-sm">{isVolume ? '3D Volume (NIfTI)' : '2D Image'}</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Main Viewer Area */}
        <div className="flex-1 border rounded-lg overflow-hidden">
          {isVolume && <MultiPlaneViewer />}
          {isImage && <ImageViewer />}
          {!currentDataId && (
            <div className="flex items-center justify-center h-full text-muted-foreground">
              <div className="text-center">
                <p>No data loaded</p>
                <p className="text-sm mt-2">Upload a file to begin</p>
              </div>
            </div>
          )}
        </div>

        {/* Right Panel - AI Segmentation (when implemented) */}
        {currentDataId && (
          <aside className="w-80 border rounded-lg p-4">
            <h2 className="text-lg font-semibold mb-4">AI Segmentation</h2>
            <div className="text-sm text-muted-foreground">
              Segmentation panel will be added here
            </div>
          </aside>
        )}
      </main>
    </div>
  );
}
