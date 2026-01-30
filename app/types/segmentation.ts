import { ImageFormat, ViewPlane } from './medical';

export interface SegmentationRequest {
  imageId: string;
  textPrompt: string;
  modelId: string;
  sliceIndex?: number;
  plane?: ViewPlane;
}

export interface SegmentationResult {
  id: string;
  mask: Uint8Array;
  confidence: number;
  dimensions: [number, number];
  metadata: {
    modelId: string;
    prompt: string;
    timestamp: string;
  };
}

export interface ModelInfo {
  id: string;
  name: string;
  description: string;
  inputFormats: ImageFormat[];
  version: string;
}
