export interface KeyframeAnchor {
  id: string;
  time: number; // in seconds
  x: number; // center relative x (0 to 100)
  y: number; // center relative y (0 to 100)
  scaleX: number; // scaling factor
  scaleY: number; // scaling factor
  rotation: number; // in degrees (-180 to 180)
  opacity: number; // 0 to 1
}

export type BlendMode = 'normal' | 'soft-light' | 'overlay' | 'multiply' | 'screen';

export type AIModelType = 'seedance2';
export type AspectRatioType = '16:9' | '9:16' | '1:1' | '4:3';
export type ResolutionType = '720p' | '1080p' | '2k' | '4k';

export interface SwapConfig {
  feather: number; // 边缘模糊 radius
  colorWeight: number; // 肤色色彩融合度
  brightness: number;
  contrast: number;
  saturation: number;
  faceExtend: number;
  blendMode: BlendMode;
  smoothingKernel: boolean;
  
  // New user-selected model & format inputs
  model: AIModelType;
  scaleRatio: AspectRatioType;
  resolution: ResolutionType;
}

export interface FaceAsset {
  imageUrl: string;
  type: 'upload' | 'prompt';
  prompt?: string;
}

export interface VideoData {
  file: File;
  url: string;
  name: string;
  duration: number;
  width: number;
  height: number;
}

