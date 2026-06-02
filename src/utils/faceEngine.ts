import { KeyframeAnchor, SwapConfig } from '../types';

/**
 * Interpolates between keyframe anchors for a given time
 */
export function interpolateAnchors(
  anchors: KeyframeAnchor[],
  time: number
): {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  isExact: boolean;
  leftAnchorId?: string;
} {
  if (anchors.length === 0) {
    return { x: 50, y: 50, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, isExact: false };
  }

  // Sort anchors by time
  const sorted = [...anchors].sort((a, b) => a.time - b.time);

  // Exact match
  const exact = sorted.find(a => Math.abs(a.time - time) < 0.05);
  if (exact) {
    return { ...exact, isExact: true, leftAnchorId: exact.id };
  }

  // If time is before first anchor
  if (time <= sorted[0].time) {
    return { ...sorted[0], isExact: false, leftAnchorId: sorted[0].id };
  }

  // If time is after last anchor
  if (time >= sorted[sorted.length - 1].time) {
    return { ...sorted[sorted.length - 1], isExact: false, leftAnchorId: sorted[sorted.length - 1].id };
  }

  // Find surrounding anchors
  let left = sorted[0];
  let right = sorted[sorted.length - 1];

  for (let i = 0; i < sorted.length - 1; i++) {
    if (time >= sorted[i].time && time <= sorted[i + 1].time) {
      left = sorted[i];
      right = sorted[i + 1];
      break;
    }
  }

  const range = right.time - left.time;
  if (range === 0) {
    return { ...left, isExact: false, leftAnchorId: left.id };
  }

  const t = (time - left.time) / range;

  // Linear interpolation
  const x = left.x + (right.x - left.x) * t;
  const y = left.y + (right.y - left.y) * t;
  const scaleX = left.scaleX + (right.scaleX - left.scaleX) * t;
  const scaleY = left.scaleY + (right.scaleY - left.scaleY) * t;
  const rotation = left.rotation + (right.rotation - left.rotation) * t;
  const opacity = left.opacity + (right.opacity - left.opacity) * t;

  return { x, y, scaleX, scaleY, rotation, opacity, isExact: false, leftAnchorId: left.id };
}

/**
 * Samples average colors of a bounding box region in a canvas or image
 */
export function sampleAverageColor(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radiusW: number,
  radiusH: number
): { r: number; g: number; b: number } {
  try {
    const startX = Math.max(0, Math.floor(cx - radiusW));
    const startY = Math.max(0, Math.floor(cy - radiusH));
    const width = Math.max(1, Math.floor(radiusW * 2));
    const height = Math.max(1, Math.floor(radiusH * 2));

    // Clamp coordinates to canvas bounds to prevent errors
    if (startX + width > ctx.canvas.width || startY + height > ctx.canvas.height) {
      return { r: 128, g: 128, b: 128 };
    }

    const imgData = ctx.getImageData(startX, startY, width, height);
    const data = imgData.data;

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;

    for (let i = 0; i < data.length; i += 4) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      count++;
    }

    if (count === 0) return { r: 128, g: 128, b: 128 };

    return {
      r: Math.round(rSum / count),
      g: Math.round(gSum / count),
      b: Math.round(bSum / count),
    };
  } catch (e) {
    // Canvas security/integrity fallback
    return { r: 128, g: 128, b: 128 };
  }
}

/**
 * Adjusts image colors & exposure to match target video lighting
 */
export function matchSkinTone(
  imageData: ImageData,
  targetColor: { r: number; g: number; b: number },
  sourceColor: { r: number; g: number; b: number },
  weight: number, // 0 to 100
  config: SwapConfig
) {
  const data = imageData.data;
  const w = weight / 100;

  // Calculate delta channels
  const rDiff = (targetColor.r - sourceColor.r) * w;
  const gDiff = (targetColor.g - sourceColor.g) * w;
  const bDiff = (targetColor.b - sourceColor.b) * w;

  // Extra slider exposure values
  const brightnessOffset = config.brightness * 2.5; // range: -125 to 125
  const contrastFactor = (config.contrast + 50) / 50; // range: 0 to 2
  const saturationWeight = (config.saturation + 50) / 50; // range: 0 to 2

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue; // Skip transparency

    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // 1. Core skin-tone light shift
    r += rDiff;
    g += gDiff;
    b += bDiff;

    // 2. Brightness offset
    r += brightnessOffset;
    g += brightnessOffset;
    b += brightnessOffset;

    // 3. Contrast adjustment
    r = (r - 128) * contrastFactor + 128;
    g = (g - 128) * contrastFactor + 128;
    b = (b - 128) * contrastFactor + 128;

    // 4. Saturation adjust (convert to HSL-like saturation scale)
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * saturationWeight;
    g = gray + (g - gray) * saturationWeight;
    b = gray + (b - gray) * saturationWeight;

    // Bound values
    data[i] = Math.min(255, Math.max(0, r));
    data[i + 1] = Math.min(255, Math.max(0, g));
    data[i + 2] = Math.min(255, Math.max(0, b));
  }
}
