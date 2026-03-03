import { ImageFormat, ViewPlane } from './medical';

export interface SegmentationRequest {
  imageId: string;
  textPrompt: string;
  modelId: string;
  targetMode?: 'single' | 'multi';
  sliceIndex?: number;
  plane?: ViewPlane;
}

export interface SegmentationResult {
  id: string;
  masks: Array<{
    mask: Uint8Array;
    confidence: number;
    maskPixels: number;
  }>;
  maskShape: [number, number];  // [width, height]
  metadata: {
    modelId: string;
    prompt: string;
    timestamp: string;
    numMasks: number;
  };
}

export interface ModelInfo {
  id: string;
  name: string;
  description: string;
  inputFormats: ImageFormat[];
  version: string;
}
