import {
  Point,
  Rect,
  RGBA,
} from '../models/project.models';
import {
  blendPixelOver,
  createEmptyPixels,
  cropPixels,
  getOpaqueBounds,
  hexToRgba,
  setPixel,
} from './pixel-algorithms';

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'add'
  | 'darken'
  | 'lighten';

export type TiledMode = 'none' | 'x' | 'y' | 'both';

export type DitherPattern = 'bayer2' | 'bayer4' | 'checker';

export interface SelectionMaskResult {
  rect: Rect;
  mask: Uint8Array;
}

export interface RotatedPixelsResult {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}

/**
 * Structurally compatible shapes matching project models so this module compiles
 * cleanly with both base and extended project model definitions.
 */
export interface AdvancedLayer {
  id: string;
  name?: string;
  visible: boolean;
  locked?: boolean;
  alphaLock?: boolean;
  opacity: number;
  type?: 'pixel' | 'group' | 'metadata' | string;
  parentId?: string | null;
  blendMode?: BlendMode;
  clippingMask?: boolean;
}

export interface AdvancedComponentMaster {
  id: string;
  name?: string;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  createdAt?: number;
  frames?: ReadonlyArray<Uint8ClampedArray | { pixels: Uint8ClampedArray }>;
}

export interface AdvancedComponentInstance {
  id?: string;
  componentId: string;
  layerId: string;
  x: number;
  y: number;
  flipX: boolean;
  flipY: boolean;
  opacity: number;
  frameOffset?: number;
  animated?: boolean;
}

export interface AdvancedFrame {
  id: string;
  durationMs?: number;
  cels: Record<string, Uint8ClampedArray>;
  instances: ReadonlyArray<AdvancedComponentInstance>;
}

export interface CompositeFrameAdvancedOptions {
  onlyLayerId?: string;
  frameIndex?: number;
}

// ============================================================================
// 1. Global Bucket Fill
// ============================================================================

/**
 * Replaces ALL pixels matching the RGBA color at (startX, startY) across the
 * entire buffer, regardless of contiguity.
 */
export function globalColorFill(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillColor: RGBA,
  alphaLock = false
): boolean {
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (width <= 0 || height <= 0 || sx < 0 || sy < 0 || sx >= width || sy >= height) {
    return false;
  }

  const startIdx = (sy * width + sx) * 4;
  const sr = buf[startIdx];
  const sg = buf[startIdx + 1];
  const sb = buf[startIdx + 2];
  const sa = buf[startIdx + 3];

  if (alphaLock && sa === 0) return false;

  const targetA = alphaLock ? sa : fillColor.a;
  if (sr === fillColor.r && sg === fillColor.g && sb === fillColor.b && sa === targetA) {
    return false;
  }

  const limit = Math.min(buf.length, width * height * 4);
  let changed = false;

  for (let i = 0; i < limit; i += 4) {
    if (buf[i] === sr && buf[i + 1] === sg && buf[i + 2] === sb && buf[i + 3] === sa) {
      buf[i] = fillColor.r;
      buf[i + 1] = fillColor.g;
      buf[i + 2] = fillColor.b;
      buf[i + 3] = targetA;
      changed = true;
    }
  }

  return changed;
}

// ============================================================================
// 2. Magic Wand Selection
// ============================================================================

/**
 * Selects pixels matching the color at (startX, startY) within the given
 * per-channel tolerance, either 4-connected (contiguous) or across the whole
 * canvas (non-contiguous).
 */
export function magicWandSelect(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  contiguous = true,
  tolerance = 0
): SelectionMaskResult | null {
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (width <= 0 || height <= 0 || sx < 0 || sy < 0 || sx >= width || sy >= height) {
    return null;
  }

  const total = width * height;
  const startP = sy * width + sx;
  const startIdx = startP * 4;
  const sr = buf[startIdx];
  const sg = buf[startIdx + 1];
  const sb = buf[startIdx + 2];
  const sa = buf[startIdx + 3];
  const tol = Math.max(0, tolerance);

  const matches = (pIdx: number): boolean => {
    const idx = pIdx * 4;
    if (tol === 0) {
      return (
        buf[idx] === sr &&
        buf[idx + 1] === sg &&
        buf[idx + 2] === sb &&
        buf[idx + 3] === sa
      );
    }
    return (
      Math.abs(buf[idx] - sr) <= tol &&
      Math.abs(buf[idx + 1] - sg) <= tol &&
      Math.abs(buf[idx + 2] - sb) <= tol &&
      Math.abs(buf[idx + 3] - sa) <= tol
    );
  };

  const mask = new Uint8Array(total);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  if (contiguous) {
    const visited = new Uint8Array(total);
    const stack = new Int32Array(total);
    let sp = 0;

    visited[startP] = 1;
    stack[sp++] = startP;

    while (sp > 0) {
      const p = stack[--sp];
      const x = p % width;
      const y = (p - x) / width;

      mask[p] = 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;

      if (x > 0) {
        const np = p - 1;
        if (!visited[np] && matches(np)) {
          visited[np] = 1;
          stack[sp++] = np;
        }
      }
      if (x < width - 1) {
        const np = p + 1;
        if (!visited[np] && matches(np)) {
          visited[np] = 1;
          stack[sp++] = np;
        }
      }
      if (y > 0) {
        const np = p - width;
        if (!visited[np] && matches(np)) {
          visited[np] = 1;
          stack[sp++] = np;
        }
      }
      if (y < height - 1) {
        const np = p + width;
        if (!visited[np] && matches(np)) {
          visited[np] = 1;
          stack[sp++] = np;
        }
      }
    }
  } else {
    for (let y = 0; y < height; y++) {
      const rowOffset = y * width;
      for (let x = 0; x < width; x++) {
        const p = rowOffset + x;
        if (matches(p)) {
          mask[p] = 1;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  return {
    rect: {
      x: minX,
      y: minY,
      w: maxX - minX + 1,
      h: maxY - minY + 1,
    },
    mask,
  };
}

// ============================================================================
// 3. Polygon Lasso Selection & Mask Helpers
// ============================================================================

/**
 * Rasterizes a closed polygon using the scanline even-odd fill rule sampled at
 * pixel centers (x + 0.5, y + 0.5), returning a tight bounding Rect and mask.
 */
export function polygonLassoMask(
  points: Point[],
  width: number,
  height: number
): SelectionMaskResult | null {
  if (width <= 0 || height <= 0 || points.length < 3) {
    return null;
  }

  let polyMinY = Infinity;
  let polyMaxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const py = points[i].y;
    if (py < polyMinY) polyMinY = py;
    if (py > polyMaxY) polyMaxY = py;
  }

  const startY = Math.max(0, Math.floor(polyMinY));
  const endY = Math.min(height - 1, Math.ceil(polyMaxY));
  if (startY > endY) {
    return null;
  }

  const mask = new Uint8Array(width * height);
  const intersections: number[] = [];
  const n = points.length;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = startY; y <= endY; y++) {
    const sampleY = y + 0.5;
    intersections.length = 0;

    for (let i = 0, j = n - 1; i < n; j = i++) {
      const p1 = points[j];
      const p2 = points[i];
      const y1 = p1.y;
      const y2 = p2.y;

      if ((y1 <= sampleY && y2 > sampleY) || (y2 <= sampleY && y1 > sampleY)) {
        const t = (sampleY - y1) / (y2 - y1);
        intersections.push(p1.x + t * (p2.x - p1.x));
      }
    }

    if (intersections.length < 2) continue;
    intersections.sort((a, b) => a - b);

    const rowOffset = y * width;
    for (let k = 0; k + 1 < intersections.length; k += 2) {
      const xStart = intersections[k];
      const xEnd = intersections[k + 1];

      // Half-open pixel-center membership: xStart <= x + 0.5 < xEnd
      const colStart = Math.max(0, Math.ceil(xStart - 0.5));
      const colEnd = Math.min(width - 1, Math.ceil(xEnd - 0.5) - 1);

      if (colStart > colEnd) continue;

      if (colStart < minX) minX = colStart;
      if (colEnd > maxX) maxX = colEnd;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      for (let x = colStart; x <= colEnd; x++) {
        mask[rowOffset + x] = 1;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  return {
    rect: {
      x: minX,
      y: minY,
      w: maxX - minX + 1,
      h: maxY - minY + 1,
    },
    mask,
  };
}

/**
 * Converts a rectangular selection into a full-canvas Uint8Array mask (1 = selected).
 */
export function rectToMask(rect: Rect, width: number, height: number): Uint8Array {
  if (width <= 0 || height <= 0) {
    return new Uint8Array(0);
  }
  const mask = new Uint8Array(width * height);
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(width, Math.floor(rect.x + rect.w));
  const y1 = Math.min(height, Math.floor(rect.y + rect.h));

  for (let y = y0; y < y1; y++) {
    const rowOffset = y * width;
    for (let x = x0; x < x1; x++) {
      mask[rowOffset + x] = 1;
    }
  }
  return mask;
}

/**
 * Crops pixels inside `rect` from `src`, zeroing any pixel where `mask` is 0.
 */
export function cropPixelsWithMask(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  rect: Rect,
  mask: Uint8Array
): Uint8ClampedArray {
  if (rect.w <= 0 || rect.h <= 0) {
    return new Uint8ClampedArray(0);
  }
  const out = createEmptyPixels(rect.w, rect.h);
  for (let y = 0; y < rect.h; y++) {
    const sy = rect.y + y;
    if (sy < 0 || sy >= height) continue;
    const srcRow = sy * width;
    const dstRow = y * rect.w;
    for (let x = 0; x < rect.w; x++) {
      const sx = rect.x + x;
      if (sx < 0 || sx >= width) continue;
      const pIdx = srcRow + sx;
      if (!mask[pIdx]) continue;
      const sIdx = pIdx * 4;
      const dIdx = (dstRow + x) * 4;
      out[dIdx] = src[sIdx];
      out[dIdx + 1] = src[sIdx + 1];
      out[dIdx + 2] = src[sIdx + 2];
      out[dIdx + 3] = src[sIdx + 3];
    }
  }
  return out;
}

/**
 * Clears (zeros RGBA) every pixel in `buf` where `mask` is non-zero.
 */
export function clearPixelsWithMask(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array
): void {
  const count = Math.min(width * height, mask.length, Math.floor(buf.length / 4));
  for (let i = 0; i < count; i++) {
    if (mask[i]) {
      const idx = i * 4;
      buf[idx] = 0;
      buf[idx + 1] = 0;
      buf[idx + 2] = 0;
      buf[idx + 3] = 0;
    }
  }
}

/**
 * Blits a masked pixel patch (`src`, whose transparent pixels are skipped)
 * onto `dst` at `(destX, destY)` with optional opacity and optional mask.
 */
export function blitPixelsWithMask(
  dst: Uint8ClampedArray,
  dstW: number,
  dstH: number,
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  destX: number,
  destY: number,
  opacity = 1,
  mask?: Uint8Array
): void {
  if (opacity <= 0 || dstW <= 0 || dstH <= 0 || srcW <= 0 || srcH <= 0) return;

  const maskIsSrc = mask !== undefined && mask.length === srcW * srcH;
  const maskIsDst = !maskIsSrc && mask !== undefined && mask.length === dstW * dstH;

  for (let sy = 0; sy < srcH; sy++) {
    const ty = destY + sy;
    if (ty < 0 || ty >= dstH) continue;
    for (let sx = 0; sx < srcW; sx++) {
      const tx = destX + sx;
      if (tx < 0 || tx >= dstW) continue;
      if (maskIsSrc && !mask[sy * srcW + sx]) continue;
      if (maskIsDst && !mask[ty * dstW + tx]) continue;

      const sIdx = (sy * srcW + sx) * 4;
      const a = Math.round(src[sIdx + 3] * opacity);
      if (a <= 0) continue;

      const dIdx = (ty * dstW + tx) * 4;
      blendPixelOver(dst, dIdx, src[sIdx], src[sIdx + 1], src[sIdx + 2], a);
    }
  }
}

// ============================================================================
// 4. Advanced Layer Composition (Blend Modes, Groups, Clipping, Animated Comps)
// ============================================================================

function blendChannel(cb: number, cs: number, mode: BlendMode): number {
  switch (mode) {
    case 'multiply':
      return cb * cs;
    case 'screen':
      return 1 - (1 - cb) * (1 - cs);
    case 'overlay':
      return cb < 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'add':
      return Math.min(1, cb + cs);
    case 'darken':
      return Math.min(cb, cs);
    case 'lighten':
      return Math.max(cb, cs);
    case 'normal':
    default:
      return cs;
  }
}

/**
 * Composites a single source RGBA pixel onto `dst` at `dstIdx` using W3C
 * separable blend modes + Porter-Duff source-over alpha compositing.
 */
export function blendPixelWithMode(
  dst: Uint8ClampedArray,
  dstIdx: number,
  sr: number,
  sg: number,
  sb: number,
  sa: number,
  mode: BlendMode
): void {
  if (sa <= 0) return;

  if (mode === 'normal') {
    blendPixelOver(dst, dstIdx, sr, sg, sb, sa);
    return;
  }

  const clampedSa = Math.min(255, sa);
  const dstAlphaByte = dst[dstIdx + 3];
  if (dstAlphaByte <= 0) {
    dst[dstIdx] = sr;
    dst[dstIdx + 1] = sg;
    dst[dstIdx + 2] = sb;
    dst[dstIdx + 3] = Math.round(clampedSa);
    return;
  }

  const srcA = clampedSa / 255;
  const dstA = dstAlphaByte / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;

  const csR = sr / 255;
  const csG = sg / 255;
  const csB = sb / 255;
  const cbR = dst[dstIdx] / 255;
  const cbG = dst[dstIdx + 1] / 255;
  const cbB = dst[dstIdx + 2] / 255;

  const br = blendChannel(cbR, csR, mode);
  const bg = blendChannel(cbG, csG, mode);
  const bb = blendChannel(cbB, csB, mode);

  // W3C Compositing & Blending Level 1:
  // Cr = (1 - dstA) * Cs + dstA * B(Cb, Cs)
  // Co = (srcA * Cr + dstA * (1 - srcA) * Cb) / outA
  const invDstA = 1 - dstA;
  const invSrcA = 1 - srcA;
  const crR = invDstA * csR + dstA * br;
  const crG = invDstA * csG + dstA * bg;
  const crB = invDstA * csB + dstA * bb;

  const outR = (srcA * crR + dstA * invSrcA * cbR) / outA;
  const outG = (srcA * crG + dstA * invSrcA * cbG) / outA;
  const outB = (srcA * crB + dstA * invSrcA * cbB) / outA;

  dst[dstIdx] = Math.round(Math.max(0, Math.min(1, outR)) * 255);
  dst[dstIdx + 1] = Math.round(Math.max(0, Math.min(1, outG)) * 255);
  dst[dstIdx + 2] = Math.round(Math.max(0, Math.min(1, outB)) * 255);
  dst[dstIdx + 3] = Math.round(Math.max(0, Math.min(1, outA)) * 255);
}

/**
 * Blits a pixel buffer onto a target buffer with opacity, flipping, blend mode,
 * and optional clipping mask buffer (destination pixel alpha scales drawn alpha).
 */
export function blitPixelsWithMode(
  dst: Uint8ClampedArray,
  dstW: number,
  dstH: number,
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  destX: number,
  destY: number,
  opacity = 1,
  flipX = false,
  flipY = false,
  mode: BlendMode = 'normal',
  clipMaskBuf?: Uint8ClampedArray
): void {
  if (opacity <= 0 || dstW <= 0 || dstH <= 0 || srcW <= 0 || srcH <= 0) return;

  for (let sy = 0; sy < srcH; sy++) {
    const ty = destY + sy;
    if (ty < 0 || ty >= dstH) continue;
    const readY = flipY ? srcH - 1 - sy : sy;
    for (let sx = 0; sx < srcW; sx++) {
      const tx = destX + sx;
      if (tx < 0 || tx >= dstW) continue;
      const readX = flipX ? srcW - 1 - sx : sx;
      const sIdx = (readY * srcW + readX) * 4;
      const srcAlpha = src[sIdx + 3];
      if (srcAlpha <= 0) continue;

      const dIdx = (ty * dstW + tx) * 4;
      let effOpacity = opacity;
      if (clipMaskBuf) {
        const clipA = clipMaskBuf[dIdx + 3];
        if (clipA <= 0) continue;
        effOpacity *= clipA / 255;
      }

      const a = Math.round(srcAlpha * effOpacity);
      if (a <= 0) continue;

      blendPixelWithMode(dst, dIdx, src[sIdx], src[sIdx + 1], src[sIdx + 2], a, mode);
    }
  }
}

function scaleBufferAlpha(src: Uint8ClampedArray, opacity: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = Math.round(src[i + 3] * opacity);
    if (a <= 0) continue;
    out[i] = src[i];
    out[i + 1] = src[i + 1];
    out[i + 2] = src[i + 2];
    out[i + 3] = a;
  }
  return out;
}

function resolveComponentFramePixels(
  master: AdvancedComponentMaster,
  inst: AdvancedComponentInstance,
  frameIndex: number
): Uint8ClampedArray {
  if (inst.animated !== false && master.frames && master.frames.length > 0) {
    const len = master.frames.length;
    const idx = (((frameIndex + (inst.frameOffset ?? 0)) % len) + len) % len;
    const frameEntry = master.frames[idx];
    if (frameEntry) {
      return frameEntry instanceof Uint8ClampedArray ? frameEntry : frameEntry.pixels;
    }
  }
  return master.pixels;
}

/**
 * Advanced frame compositor supporting layer groups (visibility & opacity
 * inheritance), blend modes, clipping masks, animated component instances,
 * and skipping metadata layers.
 * Layer order: layers[0] is bottom, layers[length - 1] is top.
 */
export function compositeFrameAdvanced(
  frame: AdvancedFrame,
  layers: ReadonlyArray<AdvancedLayer>,
  components: ReadonlyArray<AdvancedComponentMaster>,
  width: number,
  height: number,
  options?: CompositeFrameAdvancedOptions
): Uint8ClampedArray {
  const out = createEmptyPixels(width, height);
  if (width <= 0 || height <= 0) return out;

  const onlyLayerId = options?.onlyLayerId;
  const frameIndex = options?.frameIndex ?? 0;

  const layerMap = new Map<string, AdvancedLayer>();
  for (const l of layers) {
    layerMap.set(l.id, l);
  }

  const compMap = new Map<string, AdvancedComponentMaster>();
  for (const c of components) {
    compMap.set(c.id, c);
  }

  // Group instances by layerId for O(1) lookup per layer
  const instancesByLayer = new Map<string, AdvancedComponentInstance[]>();
  for (const inst of frame.instances) {
    let list = instancesByLayer.get(inst.layerId);
    if (!list) {
      list = [];
      instancesByLayer.set(inst.layerId, list);
    }
    list.push(inst);
  }

  const resolveEffectiveState = (layer: AdvancedLayer): { visible: boolean; opacity: number } => {
    let visible = layer.visible;
    let opacity = layer.opacity;
    const seen = new Set<string>([layer.id]);
    let parentId = layer.parentId;

    while (parentId) {
      if (seen.has(parentId)) break;
      seen.add(parentId);
      const parent = layerMap.get(parentId);
      if (!parent) break;
      if (!parent.visible) {
        visible = false;
        break;
      }
      opacity *= parent.opacity;
      parentId = parent.parentId;
    }

    return { visible, opacity };
  };

  const matchesOnlyLayer = (layer: AdvancedLayer): boolean => {
    if (!onlyLayerId) return true;
    if (layer.id === onlyLayerId) return true;
    // If onlyLayerId refers to a group, include its descendants
    const target = layerMap.get(onlyLayerId);
    if (!target || target.type !== 'group') return false;
    const seen = new Set<string>([layer.id]);
    let parentId = layer.parentId;
    while (parentId) {
      if (parentId === onlyLayerId) return true;
      if (seen.has(parentId)) break;
      seen.add(parentId);
      parentId = layerMap.get(parentId)?.parentId;
    }
    return false;
  };

  // Tracks the nearest non-clipping pixel layer's rendered mask per parent scope
  // `null` means the nearest base layer in this scope is hidden/empty.
  const baseMaskByScope = new Map<string, Uint8ClampedArray | null>();

  for (const layer of layers) {
    if (layer.type === 'group' || layer.type === 'metadata') {
      continue;
    }

    const scopeKey = layer.parentId ?? '';
    const { visible, opacity } = resolveEffectiveState(layer);
    const cel = frame.cels[layer.id];
    const layerInstances = instancesByLayer.get(layer.id);

    // Build this layer's combined unscaled pixel buffer (cel + instances)
    const buildLayerPixels = (): Uint8ClampedArray | null => {
      if (!layerInstances || layerInstances.length === 0) {
        return cel ?? null;
      }
      const buf = createEmptyPixels(width, height);
      if (cel) {
        buf.set(cel.length === buf.length ? cel : cel.subarray(0, buf.length));
      }
      for (const inst of layerInstances) {
        const master = compMap.get(inst.componentId);
        if (!master) continue;
        const srcPixels = resolveComponentFramePixels(master, inst, frameIndex);
        blitPixelsWithMode(
          buf,
          width,
          height,
          srcPixels,
          master.width,
          master.height,
          inst.x,
          inst.y,
          inst.opacity,
          inst.flipX,
          inst.flipY,
          'normal'
        );
      }
      return buf;
    };

    if (!visible || opacity <= 0) {
      if (!layer.clippingMask) {
        baseMaskByScope.set(scopeKey, null);
      }
      continue;
    }

    const shouldDraw = matchesOnlyLayer(layer);
    const isClipping = layer.clippingMask === true;

    // Even if `shouldDraw` is false (due to onlyLayerId), we still track non-clipping
    // base masks so a targeted clipping mask layer can clip accurately.
    if (!shouldDraw && isClipping) {
      continue;
    }

    const layerPixels = buildLayerPixels();

    if (!isClipping) {
      if (!layerPixels) {
        baseMaskByScope.set(scopeKey, null);
      } else if (opacity >= 1) {
        baseMaskByScope.set(scopeKey, layerPixels);
      } else {
        baseMaskByScope.set(scopeKey, scaleBufferAlpha(layerPixels, opacity));
      }
    }

    if (!shouldDraw || !layerPixels) {
      continue;
    }

    let clipMaskBuf: Uint8ClampedArray | undefined;
    if (isClipping) {
      const baseMask = baseMaskByScope.get(scopeKey);
      if (!baseMask) {
        // No visible non-clipping base layer below in the same parent scope
        continue;
      }
      clipMaskBuf = baseMask;
    }

    const mode: BlendMode = layer.blendMode ?? 'normal';
    blitPixelsWithMode(
      out,
      width,
      height,
      layerPixels,
      width,
      height,
      0,
      0,
      opacity,
      false,
      false,
      mode,
      clipMaskBuf
    );
  }

  return out;
}

// ============================================================================
// 5. Artistic Brushes & Tiled Wrap
// ============================================================================

const BAYER_2: ReadonlyArray<ReadonlyArray<number>> = [
  [0, 2],
  [3, 1],
];

const BAYER_4: ReadonlyArray<ReadonlyArray<number>> = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/**
 * Wraps an integer coordinate into `[0, max)`.
 */
export function wrapCoord(v: number, max: number): number {
  if (max <= 0) return 0;
  return ((v % max) + max) % max;
}

function resolveTiledCoords(
  x: number,
  y: number,
  w: number,
  h: number,
  tiledMode: TiledMode
): { tx: number; ty: number } | null {
  if (w <= 0 || h <= 0) return null;
  let tx = x;
  let ty = y;

  if (tiledMode === 'x' || tiledMode === 'both') {
    tx = wrapCoord(tx, w);
  } else if (tx < 0 || tx >= w) {
    return null;
  }

  if (tiledMode === 'y' || tiledMode === 'both') {
    ty = wrapCoord(ty, h);
  } else if (ty < 0 || ty >= h) {
    return null;
  }

  return { tx, ty };
}

/**
 * Sets a single pixel with optional tiled wrapping and alpha lock.
 */
export function setPixelTiled(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  color: RGBA,
  alphaLock = false,
  tiledMode: TiledMode = 'none'
): boolean {
  const pos = resolveTiledCoords(x, y, w, h, tiledMode);
  if (!pos) return false;
  return setPixel(buf, w, h, pos.tx, pos.ty, color, alphaLock);
}

/**
 * Stamps a solid round/square brush with optional tiled wrapping and alpha lock.
 */
export function stampBrushTiled(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  size: number,
  color: RGBA,
  alphaLock = false,
  tiledMode: TiledMode = 'none'
): boolean {
  if (size <= 1) {
    return setPixelTiled(buf, w, h, cx, cy, color, alphaLock, tiledMode);
  }
  let changed = false;
  const offset = Math.floor(size / 2);
  const rSq = (size / 2) * (size / 2);

  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      if (size >= 3) {
        const rx = dx + 0.5 - size / 2;
        const ry = dy + 0.5 - size / 2;
        if (rx * rx + ry * ry > rSq + 0.25) continue;
      }
      if (
        setPixelTiled(
          buf,
          w,
          h,
          cx + dx - offset,
          cy + dy - offset,
          color,
          alphaLock,
          tiledMode
        )
      ) {
        changed = true;
      }
    }
  }
  return changed;
}

function selectDitherPrimary(x: number, y: number, pattern: DitherPattern): boolean {
  const mx2 = x & 1;
  const my2 = y & 1;
  switch (pattern) {
    case 'checker':
      return ((x + y) & 1) === 0;
    case 'bayer2':
      return BAYER_2[my2][mx2] < 3;
    case 'bayer4':
      return BAYER_4[y & 3][x & 3] < 10;
  }
}

/**
 * Stamps a canvas-aligned ordered dither brush alternating between primary and
 * secondary colors using 'checker', 'bayer2', or 'bayer4' patterns.
 */
export function stampDitherBrush(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  size: number,
  primary: RGBA,
  secondary: RGBA,
  pattern: DitherPattern,
  alphaLock = false,
  tiledMode: TiledMode = 'none'
): boolean {
  const applyAt = (x: number, y: number): boolean => {
    const pos = resolveTiledCoords(x, y, w, h, tiledMode);
    if (!pos) return false;
    const color = selectDitherPrimary(pos.tx, pos.ty, pattern) ? primary : secondary;
    return setPixel(buf, w, h, pos.tx, pos.ty, color, alphaLock);
  };

  if (size <= 1) {
    return applyAt(cx, cy);
  }

  let changed = false;
  const offset = Math.floor(size / 2);
  const rSq = (size / 2) * (size / 2);

  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      if (size >= 3) {
        const rx = dx + 0.5 - size / 2;
        const ry = dy + 0.5 - size / 2;
        if (rx * rx + ry * ry > rSq + 0.25) continue;
      }
      if (applyAt(cx + dx - offset, cy + dy - offset)) {
        changed = true;
      }
    }
  }
  return changed;
}

interface RampEntry {
  r: number;
  g: number;
  b: number;
  lum: number;
}

function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function buildLuminanceRamp(palette: ReadonlyArray<string>): RampEntry[] {
  const seen = new Set<number>();
  const entries: RampEntry[] = [];

  for (const hex of palette) {
    const rgba = hexToRgba(hex, 255);
    const key = (rgba.r << 16) | (rgba.g << 8) | rgba.b;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      r: rgba.r,
      g: rgba.g,
      b: rgba.b,
      lum: relativeLuminance(rgba.r, rgba.g, rgba.b),
    });
  }

  entries.sort((a, b) => a.lum - b.lum);
  return entries;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return [0, 0, l];
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / d + 2) * 60;
  } else {
    h = ((rn - gn) / d + 4) * 60;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360;
  if (s <= 0) {
    const v = Math.round(Math.max(0, Math.min(1, l)) * 255);
    return [v, v, v];
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const hUnit = hn / 360;
  return [
    Math.round(Math.max(0, Math.min(1, hue2rgb(hUnit + 1 / 3))) * 255),
    Math.round(Math.max(0, Math.min(1, hue2rgb(hUnit))) * 255),
    Math.round(Math.max(0, Math.min(1, hue2rgb(hUnit - 1 / 3))) * 255),
  ];
}

function shiftHueToward(h: number, targetHue: number, maxStepDeg: number): number {
  let diff = ((targetHue - h + 540) % 360) - 180;
  if (Math.abs(diff) <= maxStepDeg) {
    return targetHue;
  }
  return ((h + Math.sign(diff) * maxStepDeg) % 360 + 360) % 360;
}

function shadeColorFallback(
  r: number,
  g: number,
  b: number,
  mode: 'lighten' | 'darken'
): [number, number, number] {
  const [h, s, l] = rgbToHsl(r, g, b);
  const deltaL = mode === 'lighten' ? 0.1 : -0.1;
  const nextL = Math.max(0, Math.min(1, l + deltaL));
  // Classic pixel-art hue shift: warm yellow (60deg) for highlights, cool blue (240deg) for shadows
  const nextH =
    s > 0.05 ? shiftHueToward(h, mode === 'lighten' ? 60 : 240, 6) : h;
  return hslToRgb(nextH, s, nextL);
}

/**
 * Stamps a shading brush that lightens or darkens non-transparent pixels along
 * the palette's luminance ramp when matched, or applies subtle hue-shifted
 * shading otherwise. Tracks shaded pixels in `visited` to prevent double-shading
 * within a single stroke.
 */
export function stampShadingBrush(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  size: number,
  mode: 'lighten' | 'darken',
  palette: string[],
  alphaLock = false,
  tiledMode: TiledMode = 'none',
  visited?: Uint8Array
): boolean {
  const ramp = buildLuminanceRamp(palette);

  const shadeAt = (x: number, y: number): boolean => {
    const pos = resolveTiledCoords(x, y, w, h, tiledMode);
    if (!pos) return false;

    const pIdx = pos.ty * w + pos.tx;
    if (visited && visited[pIdx]) return false;

    const idx = pIdx * 4;
    const a = buf[idx + 3];
    if (a === 0) return false;

    const r = buf[idx];
    const g = buf[idx + 1];
    const b = buf[idx + 2];

    let nr = r;
    let ng = g;
    let nb = b;

    const matchIdx = ramp.findIndex((c) => c.r === r && c.g === g && c.b === b);
    if (matchIdx !== -1) {
      if (mode === 'lighten' && matchIdx < ramp.length - 1) {
        const next = ramp[matchIdx + 1];
        nr = next.r;
        ng = next.g;
        nb = next.b;
      } else if (mode === 'darken' && matchIdx > 0) {
        const prev = ramp[matchIdx - 1];
        nr = prev.r;
        ng = prev.g;
        nb = prev.b;
      }
    } else {
      [nr, ng, nb] = shadeColorFallback(r, g, b, mode);
    }

    if (visited) {
      visited[pIdx] = 1;
    }

    if (nr === r && ng === g && nb === b) {
      return false;
    }

    buf[idx] = nr;
    buf[idx + 1] = ng;
    buf[idx + 2] = nb;
    return true;
  };

  if (size <= 1) {
    return shadeAt(cx, cy);
  }

  let changed = false;
  const offset = Math.floor(size / 2);
  const rSq = (size / 2) * (size / 2);

  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      if (size >= 3) {
        const rx = dx + 0.5 - size / 2;
        const ry = dy + 0.5 - size / 2;
        if (rx * rx + ry * ry > rSq + 0.25) continue;
      }
      if (shadeAt(cx + dx - offset, cy + dy - offset)) {
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Stamps a custom RGBA pixel brush centered at `(cx, cy)` with optional
 * alphaLock and tiled wrapping.
 */
export function stampCustomBrush(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  brushPixels: Uint8ClampedArray,
  bw: number,
  bh: number,
  alphaLock = false,
  tiledMode: TiledMode = 'none'
): boolean {
  if (w <= 0 || h <= 0 || bw <= 0 || bh <= 0) return false;

  const ox = cx - Math.floor(bw / 2);
  const oy = cy - Math.floor(bh / 2);
  let changed = false;

  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const sIdx = (by * bw + bx) * 4;
      const sa = brushPixels[sIdx + 3];
      if (sa === 0) continue;

      const pos = resolveTiledCoords(ox + bx, oy + by, w, h, tiledMode);
      if (!pos) continue;

      const dIdx = (pos.ty * w + pos.tx) * 4;
      const oldA = buf[dIdx + 3];
      if (alphaLock && oldA === 0) continue;

      const oldR = buf[dIdx];
      const oldG = buf[dIdx + 1];
      const oldB = buf[dIdx + 2];

      const sr = brushPixels[sIdx];
      const sg = brushPixels[sIdx + 1];
      const sb = brushPixels[sIdx + 2];

      if (sa >= 255) {
        buf[dIdx] = sr;
        buf[dIdx + 1] = sg;
        buf[dIdx + 2] = sb;
        buf[dIdx + 3] = alphaLock ? oldA : 255;
      } else {
        blendPixelOver(buf, dIdx, sr, sg, sb, sa);
        if (alphaLock) {
          buf[dIdx + 3] = oldA;
        }
      }

      if (
        buf[dIdx] !== oldR ||
        buf[dIdx + 1] !== oldG ||
        buf[dIdx + 2] !== oldB ||
        buf[dIdx + 3] !== oldA
      ) {
        changed = true;
      }
    }
  }

  return changed;
}

// ============================================================================
// 6. RotSprite Rotation
// ============================================================================

function scale2xEpx(
  src: Uint8ClampedArray,
  width: number,
  height: number
): { width: number; height: number; pixels: Uint8ClampedArray } {
  const outW = width * 2;
  const outH = height * 2;
  const out = new Uint8ClampedArray(outW * outH * 4);

  // Pack RGBA into unsigned 32-bit integers for fast equality comparisons
  const packed = new Uint32Array(width * height);
  for (let i = 0, p = 0; p < packed.length; p++, i += 4) {
    packed[p] =
      (src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24)) >>> 0;
  }

  const getPacked = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    return packed[y * width + x];
  };

  const writePacked = (ox: number, oy: number, val: number): void => {
    const idx = (oy * outW + ox) * 4;
    out[idx] = val & 0xff;
    out[idx + 1] = (val >>> 8) & 0xff;
    out[idx + 2] = (val >>> 16) & 0xff;
    out[idx + 3] = (val >>> 24) & 0xff;
  };

  for (let y = 0; y < height; y++) {
    const oy = y * 2;
    for (let x = 0; x < width; x++) {
      const p = packed[y * width + x];
      const a = getPacked(x, y - 1);
      const b = getPacked(x + 1, y);
      const c = getPacked(x - 1, y);
      const d = getPacked(x, y + 1);

      let p1 = p;
      let p2 = p;
      let p3 = p;
      let p4 = p;

      if (a !== d && c !== b) {
        if (c === a) p1 = a;
        if (a === b) p2 = b;
        if (c === d) p3 = c;
        if (b === d) p4 = d;
      }

      const ox = x * 2;
      writePacked(ox, oy, p1);
      writePacked(ox + 1, oy, p2);
      writePacked(ox, oy + 1, p3);
      writePacked(ox + 1, oy + 1, p4);
    }
  }

  return { width: outW, height: outH, pixels: out };
}

function rotateExact90CW(
  src: Uint8ClampedArray,
  width: number,
  height: number
): RotatedPixelsResult {
  const outW = height;
  const outH = width;
  const out = createEmptyPixels(outW, outH);
  for (let y = 0; y < height; y++) {
    const dx = height - 1 - y;
    for (let x = 0; x < width; x++) {
      const sIdx = (y * width + x) * 4;
      const dIdx = (x * outW + dx) * 4;
      out[dIdx] = src[sIdx];
      out[dIdx + 1] = src[sIdx + 1];
      out[dIdx + 2] = src[sIdx + 2];
      out[dIdx + 3] = src[sIdx + 3];
    }
  }
  return { width: outW, height: outH, pixels: out };
}

function rotateExact180(
  src: Uint8ClampedArray,
  width: number,
  height: number
): RotatedPixelsResult {
  const out = createEmptyPixels(width, height);
  for (let y = 0; y < height; y++) {
    const dy = height - 1 - y;
    for (let x = 0; x < width; x++) {
      const dx = width - 1 - x;
      const sIdx = (y * width + x) * 4;
      const dIdx = (dy * width + dx) * 4;
      out[dIdx] = src[sIdx];
      out[dIdx + 1] = src[sIdx + 1];
      out[dIdx + 2] = src[sIdx + 2];
      out[dIdx + 3] = src[sIdx + 3];
    }
  }
  return { width, height, pixels: out };
}

function rotateExact270CW(
  src: Uint8ClampedArray,
  width: number,
  height: number
): RotatedPixelsResult {
  const outW = height;
  const outH = width;
  const out = createEmptyPixels(outW, outH);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dy = width - 1 - x;
      const sIdx = (y * width + x) * 4;
      const dIdx = (dy * outW + y) * 4;
      out[dIdx] = src[sIdx];
      out[dIdx + 1] = src[sIdx + 1];
      out[dIdx + 2] = src[sIdx + 2];
      out[dIdx + 3] = src[sIdx + 3];
    }
  }
  return { width: outW, height: outH, pixels: out };
}

/**
 * Clean pixel-art rotation using Xenowhirl's RotSprite pipeline:
 * EPX/Scale2x upscale -> nearest-neighbor inverse rotation -> downsample,
 * with exact lossless fast paths for 0/90/180/270 degrees and tight cropping
 * for arbitrary angles.
 */
export function rotSpriteRotate(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  angleDeg: number
): RotatedPixelsResult {
  if (width <= 0 || height <= 0) {
    return { width: 0, height: 0, pixels: new Uint8ClampedArray(0) };
  }

  const normAngle = ((angleDeg % 360) + 360) % 360;
  const eps = 1e-6;

  if (normAngle < eps || Math.abs(normAngle - 360) < eps) {
    return { width, height, pixels: new Uint8ClampedArray(src) };
  }
  if (Math.abs(normAngle - 90) < eps) {
    return rotateExact90CW(src, width, height);
  }
  if (Math.abs(normAngle - 180) < eps) {
    return rotateExact180(src, width, height);
  }
  if (Math.abs(normAngle - 270) < eps) {
    return rotateExact270CW(src, width, height);
  }

  // Adaptive Scale2x upscale passes (8x for <=64px, 4x for <=128px, 2x for larger)
  const maxDim = Math.max(width, height);
  const passes = maxDim <= 64 ? 3 : maxDim <= 128 ? 2 : 1;
  const scale = 1 << passes;

  let upPixels = src;
  let upW = width;
  let upH = height;
  for (let p = 0; p < passes; p++) {
    const next = scale2xEpx(upPixels, upW, upH);
    upPixels = next.pixels;
    upW = next.width;
    upH = next.height;
  }

  const rad = (normAngle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // Add 2px margin prior to tight cropping so edge pixels are never clipped
  const rawW = Math.ceil(Math.abs(width * cos) + Math.abs(height * sin)) + 2;
  const rawH = Math.ceil(Math.abs(width * sin) + Math.abs(height * cos)) + 2;
  const rawPixels = createEmptyPixels(rawW, rawH);

  const dstCx = rawW / 2;
  const dstCy = rawH / 2;
  const upCx = upW / 2;
  const upCy = upH / 2;

  for (let dy = 0; dy < rawH; dy++) {
    const ry = dy + 0.5 - dstCy;
    for (let dx = 0; dx < rawW; dx++) {
      const rx = dx + 0.5 - dstCx;
      // Inverse clockwise rotation mapped directly into upscaled source space
      const sx = (rx * cos + ry * sin) * scale + upCx;
      const sy = (-rx * sin + ry * cos) * scale + upCy;

      const ux = Math.floor(sx);
      const uy = Math.floor(sy);
      if (ux < 0 || uy < 0 || ux >= upW || uy >= upH) continue;

      const sIdx = (uy * upW + ux) * 4;
      if (upPixels[sIdx + 3] === 0) continue;

      const dIdx = (dy * rawW + dx) * 4;
      rawPixels[dIdx] = upPixels[sIdx];
      rawPixels[dIdx + 1] = upPixels[sIdx + 1];
      rawPixels[dIdx + 2] = upPixels[sIdx + 2];
      rawPixels[dIdx + 3] = upPixels[sIdx + 3];
    }
  }

  const bounds = getOpaqueBounds(rawPixels, rawW, rawH);
  if (!bounds) {
    return { width, height, pixels: createEmptyPixels(width, height) };
  }

  const cropped = cropPixels(rawPixels, rawW, rawH, bounds);
  return {
    width: bounds.w,
    height: bounds.h,
    pixels: cropped,
  };
}

// ============================================================================
// 7. Indexed Color Recolor
// ============================================================================

/**
 * Replaces all non-transparent pixels matching `oldColor` RGB with `newColor`.
 * Preserves transparent pixels (alpha === 0) and returns the count of modified pixels.
 */
export function replaceColorInBuffer(
  buf: Uint8ClampedArray,
  oldColor: RGBA,
  newColor: RGBA
): number {
  if (oldColor.a === 0) return 0;
  const changeAlpha = oldColor.a !== newColor.a;
  if (
    oldColor.r === newColor.r &&
    oldColor.g === newColor.g &&
    oldColor.b === newColor.b &&
    !changeAlpha
  ) {
    return 0;
  }

  let modified = 0;
  for (let i = 0; i < buf.length; i += 4) {
    const curA = buf[i + 3];
    if (curA === 0) continue;

    if (buf[i] === oldColor.r && buf[i + 1] === oldColor.g && buf[i + 2] === oldColor.b) {
      const nextA = changeAlpha ? newColor.a : curA;
      if (
        buf[i] !== newColor.r ||
        buf[i + 1] !== newColor.g ||
        buf[i + 2] !== newColor.b ||
        curA !== nextA
      ) {
        buf[i] = newColor.r;
        buf[i + 1] = newColor.g;
        buf[i + 2] = newColor.b;
        buf[i + 3] = nextA;
        modified++;
      }
    }
  }

  return modified;
}
