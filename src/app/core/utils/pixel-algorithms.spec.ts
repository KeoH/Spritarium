// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ComponentMaster, Frame, Layer, RGBA } from '../models/project.models';
import {
  blendPixelOver,
  blitPixels,
  bresenhamLine,
  clearRectPixels,
  clonePixels,
  compositeFrame,
  createEmptyPixels,
  cropPixels,
  flipPixelsH,
  flipPixelsV,
  floodFill,
  getOnionSkinTargets,
  getOpaqueBounds,
  getPixel,
  hasNonEmptyPixels,
  hexToRgba,
  pixelPerfectFilter,
  pixelsToDataUrl,
  rasterizeEllipse,
  rasterizeRect,
  rgbaToHex,
  setPixel,
  stampBrush,
  tintOnionPixels,
} from './pixel-algorithms';

const RED: RGBA = { r: 255, g: 0, b: 0, a: 255 };
const GREEN: RGBA = { r: 0, g: 255, b: 0, a: 255 };
const BLUE: RGBA = { r: 0, g: 0, b: 255, a: 255 };
const CLEAR: RGBA = { r: 0, g: 0, b: 0, a: 0 };

describe('pixel-algorithms', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('converts between hex and RGBA with clamping and fallbacks', () => {
    expect(hexToRgba('#f0a')).toEqual({ r: 255, g: 0, b: 170, a: 255 });
    expect(hexToRgba('0af', 128)).toEqual({ r: 0, g: 170, b: 255, a: 128 });
    expect(hexToRgba('#112233')).toEqual({ r: 0x11, g: 0x22, b: 0x33, a: 255 });
    expect(hexToRgba('#11223380')).toEqual({ r: 0x11, g: 0x22, b: 0x33, a: 0x80 });
    expect(hexToRgba('invalid', 200)).toEqual({ r: 255, g: 255, b: 255, a: 200 });

    expect(rgbaToHex(15, 255, 0)).toBe('#0fff00');
    expect(rgbaToHex(-10, 127.6, 300)).toBe('#0080ff');
  });

  it('clones, reads, and writes pixels honoring bounds, alphaLock, and no-op detection', () => {
    const buf = createEmptyPixels(4, 4);
    expect(getPixel(buf, 4, 4, -1, 0)).toBeNull();
    expect(getPixel(buf, 4, 4, 4, 0)).toBeNull();
    expect(setPixel(buf, 4, 4, -1, 0, RED)).toBe(false);
    expect(setPixel(buf, 4, 4, 0, 4, RED)).toBe(false);

    // alphaLock prevents painting on transparent pixel
    expect(setPixel(buf, 4, 4, 1, 1, RED, true)).toBe(false);
    expect(getPixel(buf, 4, 4, 1, 1)).toEqual(CLEAR);

    // Normal write and duplicate no-op
    expect(setPixel(buf, 4, 4, 1, 1, { r: 10, g: 20, b: 30, a: 120 })).toBe(true);
    expect(setPixel(buf, 4, 4, 1, 1, { r: 10, g: 20, b: 30, a: 120 })).toBe(false);

    // alphaLock preserves existing alpha when writing opaque color
    expect(setPixel(buf, 4, 4, 1, 1, RED, true)).toBe(true);
    expect(getPixel(buf, 4, 4, 1, 1)).toEqual({ r: 255, g: 0, b: 0, a: 120 });

    // alphaLock allows erasing (color.a === 0)
    expect(setPixel(buf, 4, 4, 1, 1, CLEAR, true)).toBe(true);
    expect(getPixel(buf, 4, 4, 1, 1)?.a).toBe(0);

    const copy = clonePixels(buf);
    setPixel(copy, 4, 4, 0, 0, GREEN);
    expect(getPixel(buf, 4, 4, 0, 0)?.a).toBe(0);
    expect(getPixel(copy, 4, 4, 0, 0)).toEqual(GREEN);
  });

  it('stamps square and round brushes of sizes 1, 2, 3, and 5 with alphaLock', () => {
    const buf = createEmptyPixels(9, 9);
    expect(stampBrush(buf, 9, 9, 4, 4, 1, RED)).toBe(true);
    expect(stampBrush(buf, 9, 9, 4, 4, 1, RED)).toBe(false);

    // Size 2 square
    const b2 = createEmptyPixels(6, 6);
    expect(stampBrush(b2, 6, 6, 2, 2, 2, GREEN)).toBe(true);
    let count2 = 0;
    for (let i = 3; i < b2.length; i += 4) if (b2[i] > 0) count2++;
    expect(count2).toBe(4);

    // Size 3 round excludes extreme corners if outside radius
    const b3 = createEmptyPixels(7, 7);
    expect(stampBrush(b3, 7, 7, 3, 3, 3, BLUE)).toBe(true);
    expect(getPixel(b3, 7, 7, 3, 3)).toEqual(BLUE);

    // Size 5 round clips corners
    const b5 = createEmptyPixels(9, 9);
    expect(stampBrush(b5, 9, 9, 4, 4, 5, RED)).toBe(true);
    expect(getPixel(b5, 9, 9, 2, 2)?.a).toBe(0);
    expect(getPixel(b5, 9, 9, 4, 4)).toEqual(RED);

    // alphaLock on empty buffer does nothing
    const empty = createEmptyPixels(5, 5);
    expect(stampBrush(empty, 5, 5, 2, 2, 3, RED, true)).toBe(false);
  });

  it('generates bresenham lines and filters pixel-perfect corners', () => {
    expect(bresenhamLine(2, 2, 2, 2)).toEqual([{ x: 2, y: 2 }]);
    expect(bresenhamLine(0, 0, 3, 0)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ]);
    expect(bresenhamLine(3, 4, 1, 0)).toHaveLength(5);
    expect(bresenhamLine(0, 4, 0, 0)).toHaveLength(5);

    expect(pixelPerfectFilter([])).toEqual([]);
    expect(pixelPerfectFilter([{ x: 0, y: 0 }, { x: 1, y: 0 }])).toHaveLength(2);
    const straight = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ];
    expect(pixelPerfectFilter(straight)).toEqual(straight);

    const lCorner = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ];
    expect(pixelPerfectFilter(lCorner)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ]);
  });

  it('rasterizes rectangles and ellipses (filled, outline, degenerate, reversed)', () => {
    expect(rasterizeRect(2, 2, 2, 2, false)).toEqual([{ x: 2, y: 2 }]);
    expect(rasterizeRect(3, 1, 1, 1, false)).toHaveLength(3);
    expect(rasterizeRect(1, 3, 1, 1, false)).toHaveLength(3);
    expect(rasterizeRect(0, 0, 2, 2, true)).toHaveLength(9);
    expect(rasterizeRect(2, 2, 0, 0, false)).toHaveLength(8);

    // Degenerate 1px ellipse falls back to filled rect
    expect(rasterizeEllipse(0, 0, 3, 0, false)).toHaveLength(4);
    expect(rasterizeEllipse(2, 0, 2, 2, true)).toHaveLength(3);

    const filled = rasterizeEllipse(0, 0, 6, 4, true);
    expect(filled.length).toBeGreaterThan(10);
    expect(filled.some((p) => p.x === 3 && p.y === 2)).toBe(true);

    const outline = rasterizeEllipse(6, 4, 0, 0, false);
    expect(outline.length).toBeGreaterThan(8);
    expect(outline.some((p) => p.x === 3 && p.y === 2)).toBe(false);
  });

  it('performs floodFill edge cases cleanly', () => {
    const buf = createEmptyPixels(4, 4);
    expect(floodFill(buf, 4, 4, -1, 0, RED)).toBe(false);
    expect(floodFill(buf, 4, 4, 0, 0, RED, true)).toBe(false);
    expect(floodFill(buf, 4, 4, 0, 0, CLEAR)).toBe(false);

    setPixel(buf, 4, 4, 1, 1, RED);
    setPixel(buf, 4, 4, 2, 1, RED);
    expect(floodFill(buf, 4, 4, 1, 1, GREEN, true)).toBe(true);
    expect(getPixel(buf, 4, 4, 1, 1)).toEqual(GREEN);
    expect(getPixel(buf, 4, 4, 2, 1)).toEqual(GREEN);
    expect(getPixel(buf, 4, 4, 0, 0)).toEqual(CLEAR);
  });

  it('blends pixels over transparent, opaque, and semi-transparent destinations', () => {
    const dst = createEmptyPixels(3, 1);
    blendPixelOver(dst, 0, 255, 0, 0, 0);
    expect(getPixel(dst, 3, 1, 0, 0)).toEqual(CLEAR);

    blendPixelOver(dst, 0, 255, 0, 0, 255);
    expect(getPixel(dst, 3, 1, 0, 0)).toEqual(RED);

    // Semi-transparent over empty
    blendPixelOver(dst, 4, 0, 255, 0, 128);
    expect(getPixel(dst, 3, 1, 1, 0)?.a).toBe(128);
    expect(getPixel(dst, 3, 1, 1, 0)?.g).toBe(255);

    // Semi-transparent over opaque
    blendPixelOver(dst, 0, 0, 0, 255, 128);
    const blended = getPixel(dst, 3, 1, 0, 0)!;
    expect(blended.a).toBe(255);
    expect(blended.r).toBeGreaterThan(100);
    expect(blended.b).toBeGreaterThan(100);
  });

  it('blits pixels with opacity, flipX, flipY, and clipping', () => {
    const src = createEmptyPixels(2, 2);
    setPixel(src, 2, 2, 0, 0, RED);
    setPixel(src, 2, 2, 1, 0, GREEN);
    setPixel(src, 2, 2, 0, 1, BLUE);

    const dst = createEmptyPixels(4, 4);
    blitPixels(dst, 4, 4, src, 2, 2, 0, 0, 0);
    expect(hasNonEmptyPixels(dst)).toBe(false);

    blitPixels(dst, 4, 4, src, 2, 2, 1, 1, 1, true, true);
    expect(getPixel(dst, 4, 4, 2, 2)).toEqual(RED);
    expect(getPixel(dst, 4, 4, 1, 2)).toEqual(GREEN);
    expect(getPixel(dst, 4, 4, 2, 1)).toEqual(BLUE);

    // Clipping partially outside destination
    const small = createEmptyPixels(2, 2);
    blitPixels(small, 2, 2, src, 2, 2, -1, -1, 0.5);
    expect(getPixel(small, 2, 2, 0, 0)?.a).toBe(0);
  });

  it('composites frames respecting visibility, onlyLayerId, and missing components', () => {
    const celA = createEmptyPixels(4, 4);
    setPixel(celA, 4, 4, 0, 0, RED);
    const celHidden = createEmptyPixels(4, 4);
    setPixel(celHidden, 4, 4, 1, 1, GREEN);

    const compBuf = createEmptyPixels(2, 2);
    setPixel(compBuf, 2, 2, 0, 0, BLUE);

    const layers: Layer[] = [
      { id: 'l1', name: 'L1', visible: true, locked: false, alphaLock: false, opacity: 1 },
      { id: 'l2', name: 'L2', visible: false, locked: false, alphaLock: false, opacity: 1 },
      { id: 'l3', name: 'L3', visible: true, locked: false, alphaLock: false, opacity: 1 },
    ];
    const comps: ComponentMaster[] = [
      { id: 'c1', name: 'C1', width: 2, height: 2, pixels: compBuf, createdAt: 1 },
    ];
    const frame: Frame = {
      id: 'f1',
      durationMs: 100,
      cels: { l1: celA, l2: celHidden },
      instances: [
        { id: 'i1', componentId: 'c1', layerId: 'l3', x: 2, y: 2, flipX: false, flipY: false, opacity: 1 },
        { id: 'i2', componentId: 'missing', layerId: 'l3', x: 0, y: 0, flipX: false, flipY: false, opacity: 1 },
      ],
    };

    const full = compositeFrame(frame, layers, comps, 4, 4);
    expect(getPixel(full, 4, 4, 0, 0)).toEqual(RED);
    expect(getPixel(full, 4, 4, 1, 1)?.a).toBe(0);
    expect(getPixel(full, 4, 4, 2, 2)).toEqual(BLUE);

    const onlyL1 = compositeFrame(frame, layers, comps, 4, 4, 'l1');
    expect(getPixel(onlyL1, 4, 4, 0, 0)).toEqual(RED);
    expect(getPixel(onlyL1, 4, 4, 2, 2)?.a).toBe(0);
  });

  it('crops, clears, flips, computes opaque bounds, and checks emptiness', () => {
    const buf = createEmptyPixels(4, 4);
    expect(hasNonEmptyPixels(undefined)).toBe(false);
    expect(hasNonEmptyPixels(buf)).toBe(false);
    expect(getOpaqueBounds(buf, 4, 4)).toBeNull();

    setPixel(buf, 4, 4, 0, 1, RED);
    setPixel(buf, 4, 4, 2, 3, GREEN);
    expect(hasNonEmptyPixels(buf)).toBe(true);
    expect(getOpaqueBounds(buf, 4, 4)).toEqual({ x: 0, y: 1, w: 3, h: 3 });

    const cropped = cropPixels(buf, 4, 4, { x: -1, y: 0, w: 3, h: 3 });
    expect(getPixel(cropped, 3, 3, 1, 1)).toEqual(RED);

    const hFlipped = flipPixelsH(buf, 4, 4);
    expect(getPixel(hFlipped, 4, 4, 3, 1)).toEqual(RED);
    expect(getPixel(hFlipped, 4, 4, 1, 3)).toEqual(GREEN);

    const vFlipped = flipPixelsV(buf, 4, 4);
    expect(getPixel(vFlipped, 4, 4, 0, 2)).toEqual(RED);
    expect(getPixel(vFlipped, 4, 4, 2, 0)).toEqual(GREEN);

    clearRectPixels(buf, 4, 4, { x: -1, y: -1, w: 2, h: 3 });
    expect(getPixel(buf, 4, 4, 0, 1)?.a).toBe(0);
    expect(getPixel(buf, 4, 4, 2, 3)).toEqual(GREEN);
  });

  it('computes onion skin targets with loop/clamping and tints pixels', () => {
    expect(getOnionSkinTargets(0, 1, 1, 1, 0.5, true)).toEqual([]);
    const targets = getOnionSkinTargets(1, 3, 2, 2, 0.5, true);
    expect(targets.map((t) => [t.frameIndex, t.kind])).toEqual([
      [2, 'prev'],
      [0, 'prev'],
    ]);

    const nonLoop = getOnionSkinTargets(0, 2, 2, 2, 0.4, false);
    expect(nonLoop.map((t) => [t.frameIndex, t.kind])).toEqual([[1, 'next']]);

    const px = createEmptyPixels(2, 1);
    setPixel(px, 2, 1, 1, 0, { r: 0, g: 100, b: 200, a: 255 });
    const tinted = tintOnionPixels(px, 200, 0, 0);
    expect(getPixel(tinted, 2, 1, 0, 0)?.a).toBe(0);
    expect(getPixel(tinted, 2, 1, 1, 0)).toEqual({ r: 150, g: 25, b: 50, a: 255 });
  });

  it('renders pixelsToDataUrl for scale 1 and scale > 1', () => {
    const origImageData = globalThis.ImageData;
    class FakeImageData {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number
      ) {}
    }
    globalThis.ImageData = FakeImageData as unknown as typeof ImageData;

    const putImageData = vi.fn();
    const drawImage = vi.fn();
    const mockCtx = {
      imageSmoothingEnabled: true,
      putImageData,
      drawImage,
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,MOCK');

    try {
      const buf = createEmptyPixels(2, 2);
      setPixel(buf, 2, 2, 0, 0, RED);

      expect(pixelsToDataUrl(buf, 2, 2, 1)).toBe('data:image/png;base64,MOCK');
      expect(putImageData).toHaveBeenCalledTimes(1);
      expect(drawImage).not.toHaveBeenCalled();

      expect(pixelsToDataUrl(buf, 2, 2, 3)).toBe('data:image/png;base64,MOCK');
      expect(drawImage).toHaveBeenCalledTimes(1);
      expect(mockCtx.imageSmoothingEnabled).toBe(false);
    } finally {
      globalThis.ImageData = origImageData;
    }
  });
});
