import {
  CustomBrush,
  DitherPattern,
  Point,
  Rect,
  RGBA,
  ShadingMode,
  TiledMode,
} from '../models/project.models';
import { ResizeAnchor } from './agent-protocol';
import {
  polygonLassoMask,
  setPixelTiled,
  stampBrushTiled,
  stampCustomBrush,
  stampDitherBrush,
  stampShadingBrush,
  wrapCoord,
} from '../utils/advanced-pixel-algorithms';
import {
  bresenhamLine,
  clonePixels,
  createEmptyPixels,
  hexToRgba,
  pixelPerfectFilter,
  rasterizeEllipse,
  rasterizeRect,
  rgbaToHex,
  setPixel,
} from '../utils/pixel-algorithms';

const ASCII_SYMBOLS =
  '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ@#$%&*+=-~^!?;:/\\|<>';

export interface PixelEntry {
  x: number;
  y: number;
  color: string | null;
  alpha?: number;
}

export interface DrawSymmetryOptions {
  alphaLock?: boolean;
  mirrorX?: boolean;
  mirrorY?: boolean;
  tiledMode?: TiledMode;
}

export interface DrawGridOptions extends DrawSymmetryOptions {
  x?: number;
  y?: number;
  rows: string[];
  paletteMap: Record<string, string | null>;
  delimiter?: 'char' | 'whitespace';
  clearFirst?: boolean;
  replaceMode?: 'over' | 'replace';
}

export interface DrawStrokeOptions extends DrawSymmetryOptions {
  tool: 'pencil' | 'eraser' | 'dither' | 'shading' | 'custom-brush';
  points: Point[];
  color?: string | null;
  secondaryColor?: string | null;
  brushSize?: number;
  pixelPerfect?: boolean;
  ditherPattern?: DitherPattern;
  shadingMode?: ShadingMode;
  palette?: string[];
  customBrush?: CustomBrush | null;
}

export interface DrawShapeOptions extends DrawSymmetryOptions {
  shape: 'line' | 'rect' | 'ellipse' | 'polygon';
  x0?: number;
  y0?: number;
  x1?: number;
  y1?: number;
  points?: Point[];
  color: string | null;
  filled?: boolean;
  brushSize?: number;
}

export interface OutlineOptions {
  color: string;
  connectivity?: 4 | 8;
  inside?: boolean;
  alphaLock?: boolean;
}

export interface AsciiGridResult {
  rect: Rect;
  rows: string[];
  delimiter: 'char' | 'whitespace';
  legend: Record<string, string | null>;
  opaqueCount: number;
}

export interface SparsePixelsResult {
  rect: Rect;
  pixels: Array<{ x: number; y: number; hex: string; a: number }>;
  totalOpaque: number;
  truncated: boolean;
}

export function parseColorToRgba(
  color: string | null | undefined,
  alphaOverride?: number
): RGBA {
  if (color === null || color === undefined) {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  const trimmed = color.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent' || trimmed === 'none') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  const rgba = hexToRgba(trimmed, 255);
  if (alphaOverride !== undefined && Number.isFinite(alphaOverride)) {
    rgba.a = Math.max(0, Math.min(255, Math.round(alphaOverride)));
  }
  return rgba;
}

export function forEachSymmetryPoint(
  x: number,
  y: number,
  w: number,
  h: number,
  mirrorX: boolean,
  mirrorY: boolean,
  fn: (sx: number, sy: number) => void
): void {
  fn(x, y);
  if (mirrorX) fn(w - 1 - x, y);
  if (mirrorY) fn(x, h - 1 - y);
  if (mirrorX && mirrorY) fn(w - 1 - x, h - 1 - y);
}

export function applyPixelList(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  pixels: ReadonlyArray<PixelEntry>,
  opts: DrawSymmetryOptions = {}
): number {
  const alphaLock = opts.alphaLock ?? false;
  const mirrorX = opts.mirrorX ?? false;
  const mirrorY = opts.mirrorY ?? false;
  const tiledMode: TiledMode = opts.tiledMode ?? 'none';

  let changed = 0;
  for (const entry of pixels) {
    const px = Math.round(entry.x);
    const py = Math.round(entry.y);
    const color = parseColorToRgba(entry.color, entry.alpha);
    forEachSymmetryPoint(px, py, w, h, mirrorX, mirrorY, (sx, sy) => {
      if (setPixelTiled(buf, w, h, sx, sy, color, alphaLock, tiledMode)) {
        changed++;
      }
    });
  }
  return changed;
}

function tokenizeGridRow(row: string, delimiter: 'char' | 'whitespace'): string[] {
  if (delimiter === 'whitespace') {
    const trimmed = row.trim();
    return trimmed ? trimmed.split(/\s+/) : [];
  }
  return Array.from(row);
}

function detectGridDelimiter(
  rows: string[],
  paletteMap: Record<string, string | null>
): 'char' | 'whitespace' {
  const keys = Object.keys(paletteMap);
  if (keys.some((k) => k.length > 1)) {
    return 'whitespace';
  }
  const hasWhitespace = rows.some((r) => /\s/.test(r));
  if (hasWhitespace && !Object.prototype.hasOwnProperty.call(paletteMap, ' ')) {
    return 'whitespace';
  }
  return 'char';
}

export function applyPixelGrid(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  opts: DrawGridOptions
): { width: number; height: number; changedPixels: number } {
  if (opts.clearFirst) {
    buf.fill(0);
  }
  const offsetX = Math.round(opts.x ?? 0);
  const offsetY = Math.round(opts.y ?? 0);
  const delimiter = opts.delimiter ?? detectGridDelimiter(opts.rows, opts.paletteMap);
  const replaceMode = opts.replaceMode ?? 'over';
  const alphaLock = opts.alphaLock ?? false;
  const mirrorX = opts.mirrorX ?? false;
  const mirrorY = opts.mirrorY ?? false;
  const tiledMode: TiledMode = opts.tiledMode ?? 'none';

  let maxCols = 0;
  let changed = 0;

  for (let ry = 0; ry < opts.rows.length; ry++) {
    const tokens = tokenizeGridRow(opts.rows[ry], delimiter);
    if (tokens.length > maxCols) maxCols = tokens.length;

    for (let rx = 0; rx < tokens.length; rx++) {
      const token = tokens[rx];
      let colorSpec: string | null | undefined;
      if (Object.prototype.hasOwnProperty.call(opts.paletteMap, token)) {
        colorSpec = opts.paletteMap[token];
      } else if (token === '.' || token === ' ') {
        colorSpec = null;
      } else if (/^#[0-9a-fA-F]{3,8}$/.test(token)) {
        colorSpec = token;
      } else {
        continue;
      }

      const rgba = parseColorToRgba(colorSpec);
      if (rgba.a === 0 && replaceMode === 'over') {
        continue;
      }

      forEachSymmetryPoint(
        offsetX + rx,
        offsetY + ry,
        w,
        h,
        mirrorX,
        mirrorY,
        (sx, sy) => {
          if (setPixelTiled(buf, w, h, sx, sy, rgba, alphaLock, tiledMode)) {
            changed++;
          }
        }
      );
    }
  }

  return { width: maxCols, height: opts.rows.length, changedPixels: changed };
}

export function applyStroke(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  opts: DrawStrokeOptions
): number {
  if (opts.points.length === 0) return 0;

  const size = Math.max(1, Math.min(32, Math.round(opts.brushSize ?? 1)));
  const alphaLock = opts.alphaLock ?? false;
  const mirrorX = opts.mirrorX ?? false;
  const mirrorY = opts.mirrorY ?? false;
  const tiledMode: TiledMode = opts.tiledMode ?? 'none';

  // Expand consecutive waypoints with Bresenham so gaps never occur
  const expanded: Point[] = [];
  for (let i = 0; i < opts.points.length; i++) {
    const curr = {
      x: Math.round(opts.points[i].x),
      y: Math.round(opts.points[i].y),
    };
    if (i === 0) {
      expanded.push(curr);
    } else {
      const prev = expanded[expanded.length - 1];
      if (prev.x === curr.x && prev.y === curr.y) continue;
      const seg = bresenhamLine(prev.x, prev.y, curr.x, curr.y);
      for (let j = 1; j < seg.length; j++) {
        expanded.push(seg[j]);
      }
    }
  }

  const usePixelPerfect =
    opts.tool === 'pencil' && size === 1 && (opts.pixelPerfect ?? true);
  const pts = usePixelPerfect ? pixelPerfectFilter(expanded) : expanded;

  const primaryRgba =
    opts.tool === 'eraser'
      ? { r: 0, g: 0, b: 0, a: 0 }
      : parseColorToRgba(opts.color ?? '#ffffff');
  const secondaryRgba = parseColorToRgba(opts.secondaryColor ?? '#000000');

  let changed = 0;

  if (opts.tool === 'dither') {
    const pattern: DitherPattern = opts.ditherPattern ?? 'bayer4';
    for (const p of pts) {
      forEachSymmetryPoint(p.x, p.y, w, h, mirrorX, mirrorY, (sx, sy) => {
        if (
          stampDitherBrush(
            buf,
            w,
            h,
            sx,
            sy,
            size,
            primaryRgba,
            secondaryRgba,
            pattern,
            alphaLock,
            tiledMode
          )
        ) {
          changed++;
        }
      });
    }
    return changed;
  }

  if (opts.tool === 'shading') {
    const mode: ShadingMode = opts.shadingMode ?? 'darken';
    const palette = opts.palette ?? [];
    const visited = new Uint8Array(w * h);
    for (const p of pts) {
      forEachSymmetryPoint(p.x, p.y, w, h, mirrorX, mirrorY, (sx, sy) => {
        if (
          stampShadingBrush(
            buf,
            w,
            h,
            sx,
            sy,
            size,
            mode,
            palette,
            alphaLock,
            tiledMode,
            visited
          )
        ) {
          changed++;
        }
      });
    }
    return changed;
  }

  if (opts.tool === 'custom-brush') {
    const brush = opts.customBrush;
    if (!brush) return 0;
    for (const p of pts) {
      forEachSymmetryPoint(p.x, p.y, w, h, mirrorX, mirrorY, (sx, sy) => {
        if (
          stampCustomBrush(
            buf,
            w,
            h,
            sx,
            sy,
            brush.pixels,
            brush.width,
            brush.height,
            alphaLock,
            tiledMode
          )
        ) {
          changed++;
        }
      });
    }
    return changed;
  }

  for (const p of pts) {
    forEachSymmetryPoint(p.x, p.y, w, h, mirrorX, mirrorY, (sx, sy) => {
      if (stampBrushTiled(buf, w, h, sx, sy, size, primaryRgba, alphaLock, tiledMode)) {
        changed++;
      }
    });
  }
  return changed;
}

export function applyShape(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  opts: DrawShapeOptions
): number {
  const filled = opts.filled ?? false;
  const size = Math.max(1, Math.min(32, Math.round(opts.brushSize ?? 1)));
  const color = parseColorToRgba(opts.color);
  const alphaLock = opts.alphaLock ?? false;
  const mirrorX = opts.mirrorX ?? false;
  const mirrorY = opts.mirrorY ?? false;
  const tiledMode: TiledMode = opts.tiledMode ?? 'none';

  let pts: Point[] = [];
  if (opts.shape === 'line') {
    pts = bresenhamLine(
      Math.round(opts.x0 ?? 0),
      Math.round(opts.y0 ?? 0),
      Math.round(opts.x1 ?? 0),
      Math.round(opts.y1 ?? 0)
    );
  } else if (opts.shape === 'rect') {
    pts = rasterizeRect(
      Math.round(opts.x0 ?? 0),
      Math.round(opts.y0 ?? 0),
      Math.round(opts.x1 ?? 0),
      Math.round(opts.y1 ?? 0),
      filled
    );
  } else if (opts.shape === 'ellipse') {
    pts = rasterizeEllipse(
      Math.round(opts.x0 ?? 0),
      Math.round(opts.y0 ?? 0),
      Math.round(opts.x1 ?? 0),
      Math.round(opts.y1 ?? 0),
      filled
    );
  } else if (opts.shape === 'polygon') {
    const polyPts = opts.points ?? [];
    if (polyPts.length < 2) return 0;
    if (filled && polyPts.length >= 3) {
      const shifted = polyPts.map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 }));
      const maskRes = polygonLassoMask(shifted, w, h);
      if (maskRes) {
        for (let y = maskRes.rect.y; y < maskRes.rect.y + maskRes.rect.h; y++) {
          for (let x = maskRes.rect.x; x < maskRes.rect.x + maskRes.rect.w; x++) {
            if (maskRes.mask[y * w + x]) {
              pts.push({ x, y });
            }
          }
        }
      }
    } else {
      for (let i = 0; i < polyPts.length; i++) {
        const a = polyPts[i];
        const b = polyPts[(i + 1) % polyPts.length];
        const seg = bresenhamLine(
          Math.round(a.x),
          Math.round(a.y),
          Math.round(b.x),
          Math.round(b.y)
        );
        pts.push(...seg);
      }
    }
  }

  let changed = 0;
  for (const p of pts) {
    forEachSymmetryPoint(p.x, p.y, w, h, mirrorX, mirrorY, (sx, sy) => {
      if (stampBrushTiled(buf, w, h, sx, sy, size, color, alphaLock, tiledMode)) {
        changed++;
      }
    });
  }
  return changed;
}

export function applyOutline(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  opts: OutlineOptions
): number {
  const snapshot = clonePixels(buf);
  const color = parseColorToRgba(opts.color);
  const connectivity = opts.connectivity ?? 4;
  const inside = opts.inside ?? false;
  const alphaLock = opts.alphaLock ?? false;

  const offsets: ReadonlyArray<[number, number]> =
    connectivity === 8
      ? [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]
      : [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ];

  const isOpaque = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    return snapshot[(y * w + x) * 4 + 3] > 0;
  };

  let changed = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const opaque = isOpaque(x, y);
      if (!inside) {
        if (opaque) continue;
        let touchesOpaque = false;
        for (const [dx, dy] of offsets) {
          if (isOpaque(x + dx, y + dy)) {
            touchesOpaque = true;
            break;
          }
        }
        if (touchesOpaque && setPixel(buf, w, h, x, y, color, alphaLock)) {
          changed++;
        }
      } else {
        if (!opaque) continue;
        let touchesEmpty = false;
        for (const [dx, dy] of offsets) {
          if (!isOpaque(x + dx, y + dy)) {
            touchesEmpty = true;
            break;
          }
        }
        if (touchesEmpty && setPixel(buf, w, h, x, y, color, alphaLock)) {
          changed++;
        }
      }
    }
  }
  return changed;
}

export function shiftBuffer(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  dx: number,
  dy: number,
  wrap = false
): void {
  const sdx = Math.round(dx);
  const sdy = Math.round(dy);
  if (sdx === 0 && sdy === 0) return;

  const src = clonePixels(buf);
  buf.fill(0);

  for (let y = 0; y < h; y++) {
    let ty = y + sdy;
    if (wrap) {
      ty = wrapCoord(ty, h);
    } else if (ty < 0 || ty >= h) {
      continue;
    }

    for (let x = 0; x < w; x++) {
      let tx = x + sdx;
      if (wrap) {
        tx = wrapCoord(tx, w);
      } else if (tx < 0 || tx >= w) {
        continue;
      }

      const sIdx = (y * w + x) * 4;
      const dIdx = (ty * w + tx) * 4;
      buf[dIdx] = src[sIdx];
      buf[dIdx + 1] = src[sIdx + 1];
      buf[dIdx + 2] = src[sIdx + 2];
      buf[dIdx + 3] = src[sIdx + 3];
    }
  }
}

export function computeAnchorOffset(
  oldW: number,
  oldH: number,
  newW: number,
  newH: number,
  anchor: ResizeAnchor
): { ox: number; oy: number } {
  let ox = 0;
  let oy = 0;

  if (anchor === 'top' || anchor === 'center' || anchor === 'bottom') {
    ox = Math.floor((newW - oldW) / 2);
  } else if (anchor === 'top-right' || anchor === 'right' || anchor === 'bottom-right') {
    ox = newW - oldW;
  }

  if (anchor === 'left' || anchor === 'center' || anchor === 'right') {
    oy = Math.floor((newH - oldH) / 2);
  } else if (anchor === 'bottom-left' || anchor === 'bottom' || anchor === 'bottom-right') {
    oy = newH - oldH;
  }

  return { ox, oy };
}

export function resizeBufferCanvas(
  buf: Uint8ClampedArray,
  oldW: number,
  oldH: number,
  newW: number,
  newH: number,
  anchor: ResizeAnchor = 'center'
): Uint8ClampedArray {
  const out = createEmptyPixels(newW, newH);
  const { ox, oy } = computeAnchorOffset(oldW, oldH, newW, newH, anchor);

  for (let y = 0; y < oldH; y++) {
    const ty = y + oy;
    if (ty < 0 || ty >= newH) continue;
    for (let x = 0; x < oldW; x++) {
      const tx = x + ox;
      if (tx < 0 || tx >= newW) continue;
      const sIdx = (y * oldW + x) * 4;
      const dIdx = (ty * newW + tx) * 4;
      out[dIdx] = buf[sIdx];
      out[dIdx + 1] = buf[sIdx + 1];
      out[dIdx + 2] = buf[sIdx + 2];
      out[dIdx + 3] = buf[sIdx + 3];
    }
  }
  return out;
}

export function scaleBufferNearest(
  buf: Uint8ClampedArray,
  oldW: number,
  oldH: number,
  newW: number,
  newH: number
): Uint8ClampedArray {
  const out = createEmptyPixels(newW, newH);
  if (oldW <= 0 || oldH <= 0 || newW <= 0 || newH <= 0) return out;

  for (let y = 0; y < newH; y++) {
    const sy = Math.min(oldH - 1, Math.floor((y * oldH) / newH));
    for (let x = 0; x < newW; x++) {
      const sx = Math.min(oldW - 1, Math.floor((x * oldW) / newW));
      const sIdx = (sy * oldW + sx) * 4;
      const dIdx = (y * newW + x) * 4;
      out[dIdx] = buf[sIdx];
      out[dIdx + 1] = buf[sIdx + 1];
      out[dIdx + 2] = buf[sIdx + 2];
      out[dIdx + 3] = buf[sIdx + 3];
    }
  }
  return out;
}

function clampRectToBounds(w: number, h: number, rect?: Rect): Rect {
  if (!rect) return { x: 0, y: 0, w, h };
  const x0 = Math.max(0, Math.min(w, Math.floor(rect.x)));
  const y0 = Math.max(0, Math.min(h, Math.floor(rect.y)));
  const x1 = Math.max(x0, Math.min(w, Math.floor(rect.x + rect.w)));
  const y1 = Math.max(y0, Math.min(h, Math.floor(rect.y + rect.h)));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function pixelKeyToHex(r: number, g: number, b: number, a: number): string {
  const hex = rgbaToHex(r, g, b);
  if (a >= 255) return hex;
  return `${hex}${Math.max(0, Math.min(255, a)).toString(16).padStart(2, '0')}`;
}

export function encodePixelsAsAsciiGrid(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  rect?: Rect
): AsciiGridResult {
  const r = clampRectToBounds(w, h, rect);
  const colorSet = new Set<string>();
  let opaqueCount = 0;

  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const idx = (y * w + x) * 4;
      const a = buf[idx + 3];
      if (a === 0) continue;
      opaqueCount++;
      colorSet.add(pixelKeyToHex(buf[idx], buf[idx + 1], buf[idx + 2], a));
    }
  }

  const uniqueColors = Array.from(colorSet);
  const delimiter: 'char' | 'whitespace' =
    uniqueColors.length > ASCII_SYMBOLS.length ? 'whitespace' : 'char';

  const colorToToken = new Map<string, string>();
  const legend: Record<string, string | null> = { '.': null };
  uniqueColors.forEach((hex, i) => {
    const token = delimiter === 'char' ? ASCII_SYMBOLS[i] : `c${i}`;
    colorToToken.set(hex, token);
    legend[token] = hex;
  });

  const rows: string[] = [];
  for (let y = r.y; y < r.y + r.h; y++) {
    const rowTokens: string[] = [];
    for (let x = r.x; x < r.x + r.w; x++) {
      const idx = (y * w + x) * 4;
      const a = buf[idx + 3];
      if (a === 0) {
        rowTokens.push('.');
      } else {
        const key = pixelKeyToHex(buf[idx], buf[idx + 1], buf[idx + 2], a);
        rowTokens.push(colorToToken.get(key) ?? '.');
      }
    }
    rows.push(delimiter === 'char' ? rowTokens.join('') : rowTokens.join(' '));
  }

  return { rect: r, rows, delimiter, legend, opaqueCount };
}

export function encodePixelsAsSparse(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  rect?: Rect,
  maxPixels = 2000
): SparsePixelsResult {
  const r = clampRectToBounds(w, h, rect);
  const pixels: Array<{ x: number; y: number; hex: string; a: number }> = [];
  let totalOpaque = 0;
  let truncated = false;

  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const idx = (y * w + x) * 4;
      const a = buf[idx + 3];
      if (a === 0) continue;
      totalOpaque++;
      if (pixels.length < maxPixels) {
        pixels.push({
          x,
          y,
          hex: rgbaToHex(buf[idx], buf[idx + 1], buf[idx + 2]),
          a,
        });
      } else {
        truncated = true;
      }
    }
  }

  return { rect: r, pixels, totalOpaque, truncated };
}

export function computeColorHistogram(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  rect?: Rect
): Array<{ hex: string; count: number }> {
  const r = clampRectToBounds(w, h, rect);
  const counts = new Map<string, number>();

  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const idx = (y * w + x) * 4;
      const a = buf[idx + 3];
      if (a === 0) continue;
      const hex = pixelKeyToHex(buf[idx], buf[idx + 1], buf[idx + 2], a);
      counts.set(hex, (counts.get(hex) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([hex, count]) => ({ hex, count }))
    .sort((a, b) => b.count - a.count);
}
