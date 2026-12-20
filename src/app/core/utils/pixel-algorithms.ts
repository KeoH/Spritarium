import {
  ComponentMaster,
  Frame,
  Layer,
  Point,
  Rect,
  RGBA,
} from '../models/project.models';

export function createEmptyPixels(width: number, height: number): Uint8ClampedArray {
  return new Uint8ClampedArray(width * height * 4);
}

export function clonePixels(src: Uint8ClampedArray): Uint8ClampedArray {
  return new Uint8ClampedArray(src);
}

export function hexToRgba(hex: string, alpha = 255): RGBA {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return { r, g, b, a: alpha };
  }
  if (clean.length === 6 || clean.length === 8) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const a = clean.length === 8 ? parseInt(clean.slice(6, 8), 16) : alpha;
    return { r, g, b, a };
  }
  return { r: 255, g: 255, b: 255, a: alpha };
}

export function rgbaToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toLowerCase();
}

export function getPixel(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number
): RGBA | null {
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const idx = (y * width + x) * 4;
  return {
    r: buf[idx],
    g: buf[idx + 1],
    b: buf[idx + 2],
    a: buf[idx + 3],
  };
}

export function setPixel(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  color: RGBA,
  alphaLock = false
): boolean {
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  const idx = (y * width + x) * 4;
  if (alphaLock && buf[idx + 3] === 0) return false;
  if (
    buf[idx] === color.r &&
    buf[idx + 1] === color.g &&
    buf[idx + 2] === color.b &&
    buf[idx + 3] === color.a
  ) {
    return false;
  }
  buf[idx] = color.r;
  buf[idx + 1] = color.g;
  buf[idx + 2] = color.b;
  buf[idx + 3] = alphaLock && color.a > 0 ? buf[idx + 3] : color.a;
  return true;
}

export function stampBrush(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  size: number,
  color: RGBA,
  alphaLock = false
): boolean {
  let changed = false;
  if (size <= 1) {
    return setPixel(buf, width, height, cx, cy, color, alphaLock);
  }
  const offset = Math.floor(size / 2);
  const rSq = (size / 2) * (size / 2);
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      // Round brush for size >= 3, square for size 2
      if (size >= 3) {
        const rx = dx + 0.5 - size / 2;
        const ry = dy + 0.5 - size / 2;
        if (rx * rx + ry * ry > rSq + 0.25) continue;
      }
      if (setPixel(buf, width, height, cx + dx - offset, cy + dy - offset, color, alphaLock)) {
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Bresenham's integer line algorithm (pixel-perfect).
 */
export function bresenhamLine(x0: number, y0: number, x1: number, y1: number): Point[] {
  const points: Point[] = [];
  let dx = Math.abs(x1 - x0);
  let dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  let x = x0;
  let y = y0;
  while (true) {
    points.push({ x, y });
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
  return points;
}

/**
 * Removes L-shaped double corners from a 1px freehand stroke for clean pixel-perfect linework.
 */
export function pixelPerfectFilter(points: Point[]): Point[] {
  if (points.length <= 2) return points;
  const filtered: Point[] = [points[0]];
  let i = 1;
  while (i < points.length - 1) {
    const prev = filtered[filtered.length - 1];
    const curr = points[i];
    const next = points[i + 1];

    const isCorner =
      (prev.x === curr.x || prev.y === curr.y) &&
      (next.x === curr.x || next.y === curr.y) &&
      prev.x !== next.x &&
      prev.y !== next.y &&
      Math.abs(prev.x - next.x) === 1 &&
      Math.abs(prev.y - next.y) === 1;

    if (isCorner) {
      i++; // Skip the extra corner pixel
    } else {
      filtered.push(curr);
      i++;
    }
  }
  filtered.push(points[points.length - 1]);
  return filtered;
}

export function rasterizeRect(x0: number, y0: number, x1: number, y1: number, filled: boolean): Point[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const pts: Point[] = [];

  if (filled) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        pts.push({ x, y });
      }
    }
    return pts;
  }

  for (let x = minX; x <= maxX; x++) {
    pts.push({ x, y: minY });
    if (maxY !== minY) pts.push({ x, y: maxY });
  }
  for (let y = minY + 1; y < maxY; y++) {
    pts.push({ x: minX, y });
    if (maxX !== minX) pts.push({ x: maxX, y });
  }
  return pts;
}

export function rasterizeEllipse(x0: number, y0: number, x1: number, y1: number, filled: boolean): Point[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);

  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  if (w === 1 || h === 1) {
    return rasterizeRect(minX, minY, maxX, maxY, true);
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = w / 2;
  const ry = h / 2;
  const pts: Point[] = [];
  const seen = new Set<string>();
  const add = (x: number, y: number) => {
    const key = `${x},${y}`;
    if (!seen.has(key)) {
      seen.add(key);
      pts.push({ x, y });
    }
  };

  if (filled) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) {
          add(x, y);
        }
      }
    }
    return pts;
  }

  // Pixel-art friendly outline from interior membership boundary
  const inside = (x: number, y: number) => {
    if (x < minX || x > maxX || y < minY || y > maxY) return false;
    const nx = (x - cx) / rx;
    const ny = (y - cy) / ry;
    return nx * nx + ny * ny <= 1.0;
  };
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (
        inside(x, y) &&
        (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1))
      ) {
        add(x, y);
      }
    }
  }
  return pts;
}

export function floodFill(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillColor: RGBA,
  alphaLock = false
): boolean {
  if (startX < 0 || startY < 0 || startX >= width || startY >= height) return false;
  const startIdx = (startY * width + startX) * 4;
  const sr = buf[startIdx];
  const sg = buf[startIdx + 1];
  const sb = buf[startIdx + 2];
  const sa = buf[startIdx + 3];

  if (alphaLock && sa === 0) return false;
  if (sr === fillColor.r && sg === fillColor.g && sb === fillColor.b && sa === fillColor.a) {
    return false;
  }

  const stack: number[] = [startX, startY];
  const visited = new Uint8Array(width * height);
  let changed = false;

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    const pIdx = y * width + x;
    if (visited[pIdx]) continue;
    visited[pIdx] = 1;

    const idx = pIdx * 4;
    if (buf[idx] !== sr || buf[idx + 1] !== sg || buf[idx + 2] !== sb || buf[idx + 3] !== sa) {
      continue;
    }

    buf[idx] = fillColor.r;
    buf[idx + 1] = fillColor.g;
    buf[idx + 2] = fillColor.b;
    buf[idx + 3] = alphaLock ? sa : fillColor.a;
    changed = true;

    if (x > 0) stack.push(x - 1, y);
    if (x < width - 1) stack.push(x + 1, y);
    if (y > 0) stack.push(x, y - 1);
    if (y < height - 1) stack.push(x, y + 1);
  }

  return changed;
}

/**
 * Alpha-over blend of src RGBA onto dst buffer at dstIdx.
 */
export function blendPixelOver(
  dst: Uint8ClampedArray,
  dstIdx: number,
  sr: number,
  sg: number,
  sb: number,
  sa: number
): void {
  if (sa <= 0) return;
  if (sa >= 255) {
    dst[dstIdx] = sr;
    dst[dstIdx + 1] = sg;
    dst[dstIdx + 2] = sb;
    dst[dstIdx + 3] = 255;
    return;
  }
  const srcA = sa / 255;
  const dstA = dst[dstIdx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;

  dst[dstIdx] = Math.round((sr * srcA + dst[dstIdx] * dstA * (1 - srcA)) / outA);
  dst[dstIdx + 1] = Math.round((sg * srcA + dst[dstIdx + 1] * dstA * (1 - srcA)) / outA);
  dst[dstIdx + 2] = Math.round((sb * srcA + dst[dstIdx + 2] * dstA * (1 - srcA)) / outA);
  dst[dstIdx + 3] = Math.round(outA * 255);
}

/**
 * Blit a pixel buffer onto a target buffer with optional flip and opacity.
 */
export function blitPixels(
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
  flipY = false
): void {
  if (opacity <= 0) return;
  for (let sy = 0; sy < srcH; sy++) {
    const ty = destY + sy;
    if (ty < 0 || ty >= dstH) continue;
    const readY = flipY ? srcH - 1 - sy : sy;
    for (let sx = 0; sx < srcW; sx++) {
      const tx = destX + sx;
      if (tx < 0 || tx >= dstW) continue;
      const readX = flipX ? srcW - 1 - sx : sx;
      const sIdx = (readY * srcW + readX) * 4;
      const a = Math.round(src[sIdx + 3] * opacity);
      if (a <= 0) continue;
      const dIdx = (ty * dstW + tx) * 4;
      blendPixelOver(dst, dIdx, src[sIdx], src[sIdx + 1], src[sIdx + 2], a);
    }
  }
}

/**
 * Composites all visible layers (and their live component instances) of a frame into one RGBA buffer.
 * Layer order: layers[0] is bottom, layers[length - 1] is top.
 */
export function compositeFrame(
  frame: Frame,
  layers: Layer[],
  components: ComponentMaster[],
  width: number,
  height: number,
  onlyLayerId?: string
): Uint8ClampedArray {
  const out = createEmptyPixels(width, height);
  const compMap = new Map(components.map((c) => [c.id, c]));

  for (const layer of layers) {
    if (!layer.visible) continue;
    if (onlyLayerId && layer.id !== onlyLayerId) continue;

    const cel = frame.cels[layer.id];
    if (cel) {
      blitPixels(out, width, height, cel, width, height, 0, 0, layer.opacity);
    }

    // Render any component instances attached to this layer
    for (const inst of frame.instances) {
      if (inst.layerId !== layer.id) continue;
      const master = compMap.get(inst.componentId);
      if (!master) continue;
      blitPixels(
        out,
        width,
        height,
        master.pixels,
        master.width,
        master.height,
        inst.x,
        inst.y,
        layer.opacity * inst.opacity,
        inst.flipX,
        inst.flipY
      );
    }
  }

  return out;
}

export function cropPixels(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  rect: Rect
): Uint8ClampedArray {
  const out = createEmptyPixels(rect.w, rect.h);
  for (let y = 0; y < rect.h; y++) {
    const sy = rect.y + y;
    if (sy < 0 || sy >= srcH) continue;
    for (let x = 0; x < rect.w; x++) {
      const sx = rect.x + x;
      if (sx < 0 || sx >= srcW) continue;
      const sIdx = (sy * srcW + sx) * 4;
      const dIdx = (y * rect.w + x) * 4;
      out[dIdx] = src[sIdx];
      out[dIdx + 1] = src[sIdx + 1];
      out[dIdx + 2] = src[sIdx + 2];
      out[dIdx + 3] = src[sIdx + 3];
    }
  }
  return out;
}

export function clearRectPixels(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  rect: Rect
): void {
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    if (y < 0 || y >= height) continue;
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      if (x < 0 || x >= width) continue;
      const idx = (y * width + x) * 4;
      buf[idx] = 0;
      buf[idx + 1] = 0;
      buf[idx + 2] = 0;
      buf[idx + 3] = 0;
    }
  }
}

export function flipPixelsH(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = createEmptyPixels(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sIdx = (y * w + (w - 1 - x)) * 4;
      const dIdx = (y * w + x) * 4;
      out[dIdx] = src[sIdx];
      out[dIdx + 1] = src[sIdx + 1];
      out[dIdx + 2] = src[sIdx + 2];
      out[dIdx + 3] = src[sIdx + 3];
    }
  }
  return out;
}

export function flipPixelsV(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = createEmptyPixels(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sIdx = ((h - 1 - y) * w + x) * 4;
      const dIdx = (y * w + x) * 4;
      out[dIdx] = src[sIdx];
      out[dIdx + 1] = src[sIdx + 1];
      out[dIdx + 2] = src[sIdx + 2];
      out[dIdx + 3] = src[sIdx + 3];
    }
  }
  return out;
}

export function getOpaqueBounds(buf: Uint8ClampedArray, w: number, h: number): Rect | null {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (buf[(y * w + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

export function hasNonEmptyPixels(buf: Uint8ClampedArray | undefined): boolean {
  if (!buf) return false;
  for (let i = 3; i < buf.length; i += 4) {
    if (buf[i] > 0) return true;
  }
  return false;
}

export interface OnionSkinTarget {
  frameIndex: number;
  kind: 'prev' | 'next';
  alpha: number;
}

/**
 * Computes the ordered list of neighbor frames (farthest first) and opacities for onion skinning.
 */
export function getOnionSkinTargets(
  currIdx: number,
  totalFrames: number,
  prevFrames: number,
  nextFrames: number,
  baseOpacity: number,
  loop = false
): OnionSkinTarget[] {
  if (totalFrames < 2) return [];

  const targets: OnionSkinTarget[] = [];
  const visited = new Set<number>([currIdx]);

  // Previous frames (farthest -> nearest so nearest paints on top)
  const prevHits: Array<{ idx: number; d: number }> = [];
  for (let d = 1; d <= prevFrames; d++) {
    const raw = currIdx - d;
    if (!loop && raw < 0) break;
    const idx = ((raw % totalFrames) + totalFrames) % totalFrames;
    if (visited.has(idx)) continue;
    visited.add(idx);
    prevHits.push({ idx, d });
  }
  for (let i = prevHits.length - 1; i >= 0; i--) {
    const { idx, d } = prevHits[i];
    const alpha = Math.max(0.12, Math.min(0.9, baseOpacity * (1 - (d - 1) / (prevFrames + 1))));
    targets.push({ frameIndex: idx, kind: 'prev', alpha });
  }

  // Next frames (farthest -> nearest)
  const nextHits: Array<{ idx: number; d: number }> = [];
  for (let d = 1; d <= nextFrames; d++) {
    const raw = currIdx + d;
    if (!loop && raw >= totalFrames) break;
    const idx = ((raw % totalFrames) + totalFrames) % totalFrames;
    if (visited.has(idx)) continue;
    visited.add(idx);
    nextHits.push({ idx, d });
  }
  for (let i = nextHits.length - 1; i >= 0; i--) {
    const { idx, d } = nextHits[i];
    const alpha = Math.max(0.12, Math.min(0.9, baseOpacity * (1 - (d - 1) / (nextFrames + 1))));
    targets.push({ frameIndex: idx, kind: 'next', alpha });
  }

  return targets;
}

export function tintOnionPixels(
  src: Uint8ClampedArray,
  tr: number,
  tg: number,
  tb: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    if (src[i + 3] === 0) continue;
    out[i] = Math.round(src[i] * 0.25 + tr * 0.75);
    out[i + 1] = Math.round(src[i + 1] * 0.25 + tg * 0.75);
    out[i + 2] = Math.round(src[i + 2] * 0.25 + tb * 0.75);
    out[i + 3] = src[i + 3];
  }
  return out;
}

/**
 * Renders a pixel buffer to a crisp PNG data URL (useful for thumbnails and exports).
 */
export function pixelsToDataUrl(buf: Uint8ClampedArray, width: number, height: number, scale = 1): string {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const srcCtx = srcCanvas.getContext('2d')!;
  const imgData = new ImageData(new Uint8ClampedArray(buf), width, height);
  srcCtx.putImageData(imgData, 0, 0);

  if (scale <= 1) {
    return srcCanvas.toDataURL('image/png');
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width * scale;
  outCanvas.height = height * scale;
  const outCtx = outCanvas.getContext('2d')!;
  outCtx.imageSmoothingEnabled = false;
  outCtx.drawImage(srcCanvas, 0, 0, outCanvas.width, outCanvas.height);
  return outCanvas.toDataURL('image/png');
}
