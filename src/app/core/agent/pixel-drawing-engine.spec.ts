import { describe, expect, it } from 'vitest';
import { createEmptyPixels, getPixel, setPixel } from '../utils/pixel-algorithms';
import {
  applyOutline,
  applyPixelGrid,
  applyPixelList,
  applyShape,
  applyStroke,
  computeColorHistogram,
  encodePixelsAsAsciiGrid,
  encodePixelsAsSparse,
  parseColorToRgba,
  resizeBufferCanvas,
  scaleBufferNearest,
  shiftBuffer,
} from './pixel-drawing-engine';

describe('pixel-drawing-engine', () => {
  it('parses colors including transparent, short hex, full hex, and alpha override', () => {
    expect(parseColorToRgba(null)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseColorToRgba('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseColorToRgba('#f0a')).toEqual({ r: 255, g: 0, b: 170, a: 255 });
    expect(parseColorToRgba('#112233', 128)).toEqual({ r: 17, g: 34, b: 51, a: 128 });
  });

  it('paints char and whitespace pixel grids with over/replace, clearFirst, and symmetry', () => {
    const buf = createEmptyPixels(8, 8);
    setPixel(buf, 8, 8, 0, 0, { r: 255, g: 0, b: 0, a: 255 });

    // 'over' preserves existing pixel under '.'
    const res1 = applyPixelGrid(buf, 8, 8, {
      rows: ['.g', 'gg'],
      paletteMap: { '.': null, g: '#00ff00' },
      replaceMode: 'over',
      mirrorX: true,
    });
    expect(res1.changedPixels).toBeGreaterThan(0);
    expect(getPixel(buf, 8, 8, 0, 0)).toEqual({ r: 255, g: 0, b: 0, a: 255 });
    expect(getPixel(buf, 8, 8, 1, 0)).toEqual({ r: 0, g: 255, b: 0, a: 255 });
    expect(getPixel(buf, 8, 8, 6, 0)).toEqual({ r: 0, g: 255, b: 0, a: 255 });

    // 'replace' with clearFirst and whitespace tokens
    applyPixelGrid(buf, 8, 8, {
      rows: ['bg fg', '. bg'],
      paletteMap: { bg: '#0000ff', fg: '#ffffff' },
      clearFirst: true,
      replaceMode: 'replace',
    });
    expect(getPixel(buf, 8, 8, 0, 0)).toEqual({ r: 0, g: 0, b: 255, a: 255 });
    expect(getPixel(buf, 8, 8, 1, 0)).toEqual({ r: 255, g: 255, b: 255, a: 255 });
    expect(getPixel(buf, 8, 8, 0, 1)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(getPixel(buf, 8, 8, 6, 0)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it('draws pixel lists, shapes (line, rect, ellipse, polygon), and strokes', () => {
    const buf = createEmptyPixels(16, 16);
    expect(
      applyPixelList(buf, 16, 16, [{ x: 1, y: 1, color: '#ff0000' }], { mirrorY: true })
    ).toBe(2);
    expect(getPixel(buf, 16, 16, 1, 14)).toEqual({ r: 255, g: 0, b: 0, a: 255 });

    applyShape(buf, 16, 16, { shape: 'line', x0: 0, y0: 0, x1: 3, y1: 0, color: '#ffffff' });
    expect(getPixel(buf, 16, 16, 3, 0)).toEqual({ r: 255, g: 255, b: 255, a: 255 });

    applyShape(buf, 16, 16, { shape: 'rect', x0: 4, y0: 4, x1: 7, y1: 7, color: '#00ff00', filled: true });
    expect(getPixel(buf, 16, 16, 5, 5)).toEqual({ r: 0, g: 255, b: 0, a: 255 });

    applyShape(buf, 16, 16, { shape: 'ellipse', x0: 9, y0: 2, x1: 13, y1: 6, color: '#0000ff', filled: true });
    expect(getPixel(buf, 16, 16, 11, 4)).toEqual({ r: 0, g: 0, b: 255, a: 255 });

    applyShape(buf, 16, 16, {
      shape: 'polygon',
      points: [{ x: 2, y: 10 }, { x: 6, y: 10 }, { x: 4, y: 14 }],
      color: '#ffaa00',
      filled: true,
    });
    expect(getPixel(buf, 16, 16, 4, 11)).toEqual({ r: 255, g: 170, b: 0, a: 255 });

    // Strokes
    applyStroke(buf, 16, 16, {
      tool: 'pencil',
      points: [{ x: 0, y: 8 }, { x: 4, y: 8 }],
      color: '#38d9a9',
      brushSize: 1,
      pixelPerfect: true,
    });
    expect(getPixel(buf, 16, 16, 2, 8)).toEqual({ r: 56, g: 217, b: 169, a: 255 });

    applyStroke(buf, 16, 16, {
      tool: 'dither',
      points: [{ x: 10, y: 10 }, { x: 12, y: 12 }],
      color: '#ff0000',
      secondaryColor: '#0000ff',
      ditherPattern: 'checker',
    });

    applyStroke(buf, 16, 16, {
      tool: 'shading',
      points: [{ x: 5, y: 5 }],
      shadingMode: 'darken',
      palette: ['#003300', '#00ff00'],
    });
    expect(getPixel(buf, 16, 16, 5, 5)).toEqual({ r: 0, g: 51, b: 0, a: 255 });

    applyStroke(buf, 16, 16, {
      tool: 'eraser',
      points: [{ x: 2, y: 8 }],
    });
    expect(getPixel(buf, 16, 16, 2, 8)?.a).toBe(0);
  });

  it('applies outside and inside outlines cleanly', () => {
    const buf = createEmptyPixels(5, 5);
    setPixel(buf, 5, 5, 2, 2, { r: 255, g: 255, b: 255, a: 255 });

    const added = applyOutline(buf, 5, 5, { color: '#000000', connectivity: 4, inside: false });
    expect(added).toBe(4);
    expect(getPixel(buf, 5, 5, 2, 1)?.a).toBe(255);
    expect(getPixel(buf, 5, 5, 1, 1)?.a).toBe(0);

    const addedInside4 = applyOutline(buf, 5, 5, { color: '#ff0000', connectivity: 4, inside: true });
    expect(addedInside4).toBe(4);
    expect(getPixel(buf, 5, 5, 2, 2)).toEqual({ r: 255, g: 255, b: 255, a: 255 });

    const addedInside8 = applyOutline(buf, 5, 5, { color: '#00ff00', connectivity: 8, inside: true });
    expect(addedInside8).toBe(5);
    expect(getPixel(buf, 5, 5, 2, 2)).toEqual({ r: 0, g: 255, b: 0, a: 255 });
  });

  it('shifts, resizes, scales, and encodes buffers cleanly', () => {
    const buf = createEmptyPixels(4, 4);
    setPixel(buf, 4, 4, 3, 0, { r: 255, g: 0, b: 0, a: 255 });
    shiftBuffer(buf, 4, 4, 1, 0, true);
    expect(getPixel(buf, 4, 4, 0, 0)).toEqual({ r: 255, g: 0, b: 0, a: 255 });

    const canvasResized = resizeBufferCanvas(buf, 4, 4, 6, 6, 'center');
    expect(getPixel(canvasResized, 6, 6, 1, 1)).toEqual({ r: 255, g: 0, b: 0, a: 255 });

    const scaled = scaleBufferNearest(buf, 4, 4, 8, 8);
    expect(getPixel(scaled, 8, 8, 0, 0)).toEqual({ r: 255, g: 0, b: 0, a: 255 });
    expect(getPixel(scaled, 8, 8, 1, 1)).toEqual({ r: 255, g: 0, b: 0, a: 255 });

    const ascii = encodePixelsAsAsciiGrid(buf, 4, 4);
    expect(ascii.opaqueCount).toBe(1);
    expect(ascii.rows[0].startsWith('0.')).toBe(true);
    expect(ascii.legend['0']).toBe('#ff0000');

    const sparse = encodePixelsAsSparse(buf, 4, 4, undefined, 10);
    expect(sparse.totalOpaque).toBe(1);
    expect(sparse.truncated).toBe(false);
    expect(sparse.pixels[0]).toEqual({ x: 0, y: 0, hex: '#ff0000', a: 255 });

    const hist = computeColorHistogram(buf, 4, 4);
    expect(hist).toEqual([{ hex: '#ff0000', count: 1 }]);
  });
});
