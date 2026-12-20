import { describe, expect, it } from 'vitest';
import { ComponentMaster, Frame, Layer, RGBA } from '../models/project.models';
import { createEmptyPixels, getPixel, setPixel } from './pixel-algorithms';
import {
  AdvancedComponentMaster,
  AdvancedFrame,
  AdvancedLayer,
  BlendMode,
  blendPixelWithMode,
  blitPixelsWithMask,
  blitPixelsWithMode,
  clearPixelsWithMask,
  compositeFrameAdvanced,
  cropPixelsWithMask,
  globalColorFill,
  magicWandSelect,
  polygonLassoMask,
  rectToMask,
  replaceColorInBuffer,
  rotSpriteRotate,
  setPixelTiled,
  stampBrushTiled,
  stampCustomBrush,
  stampDitherBrush,
  stampShadingBrush,
  wrapCoord,
} from './advanced-pixel-algorithms';

const RED: RGBA = { r: 255, g: 0, b: 0, a: 255 };
const GREEN: RGBA = { r: 0, g: 255, b: 0, a: 255 };
const BLUE: RGBA = { r: 0, g: 0, b: 255, a: 255 };
const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 255 };
const BLACK: RGBA = { r: 0, g: 0, b: 0, a: 255 };
const TRANSPARENT: RGBA = { r: 0, g: 0, b: 0, a: 0 };

function makeFilledBuffer(w: number, h: number, color: RGBA): Uint8ClampedArray {
  const buf = createEmptyPixels(w, h);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = color.r;
    buf[i + 1] = color.g;
    buf[i + 2] = color.b;
    buf[i + 3] = color.a;
  }
  return buf;
}

function makeLayer(overrides: Partial<AdvancedLayer> & { id: string }): AdvancedLayer {
  return {
    name: overrides.id,
    visible: true,
    locked: false,
    alphaLock: false,
    opacity: 1,
    ...overrides,
  };
}

describe('advanced-pixel-algorithms', () => {
  // ==========================================================================
  // 1. Global Bucket Fill
  // ==========================================================================
  describe('globalColorFill', () => {
    it('replaces all matching pixels across disconnected regions', () => {
      const buf = createEmptyPixels(6, 4);
      setPixel(buf, 6, 4, 0, 0, RED);
      setPixel(buf, 6, 4, 5, 3, RED);
      setPixel(buf, 6, 4, 2, 1, BLUE);

      const changed = globalColorFill(buf, 6, 4, 0, 0, GREEN);
      expect(changed).toBe(true);
      expect(getPixel(buf, 6, 4, 0, 0)).toEqual(GREEN);
      expect(getPixel(buf, 6, 4, 5, 3)).toEqual(GREEN);
      expect(getPixel(buf, 6, 4, 2, 1)).toEqual(BLUE);
      expect(getPixel(buf, 6, 4, 1, 0)).toEqual(TRANSPARENT);
    });

    it('returns false for out-of-bounds coordinates or identical fill color', () => {
      const buf = makeFilledBuffer(4, 4, RED);
      expect(globalColorFill(buf, 4, 4, -1, 0, GREEN)).toBe(false);
      expect(globalColorFill(buf, 4, 4, 4, 0, GREEN)).toBe(false);
      expect(globalColorFill(buf, 4, 4, 0, 0, RED)).toBe(false);
    });

    it('respects alphaLock on transparent and semi-transparent pixels', () => {
      const buf = createEmptyPixels(4, 4);
      const semiRed: RGBA = { r: 255, g: 0, b: 0, a: 120 };
      setPixel(buf, 4, 4, 1, 1, semiRed);
      setPixel(buf, 4, 4, 3, 2, semiRed);

      // Transparent start pixel with alphaLock should do nothing
      expect(globalColorFill(buf, 4, 4, 0, 0, GREEN, true)).toBe(false);

      // Semi-transparent start pixel with alphaLock preserves original alpha
      expect(globalColorFill(buf, 4, 4, 1, 1, BLUE, true)).toBe(true);
      expect(getPixel(buf, 4, 4, 1, 1)).toEqual({ r: 0, g: 0, b: 255, a: 120 });
      expect(getPixel(buf, 4, 4, 3, 2)).toEqual({ r: 0, g: 0, b: 255, a: 120 });
    });
  });

  // ==========================================================================
  // 2. Magic Wand Selection
  // ==========================================================================
  describe('magicWandSelect', () => {
    it('selects only the 4-connected contiguous region when contiguous=true', () => {
      const buf = createEmptyPixels(6, 6);
      // Island 1: (1,1), (2,1), (1,2)
      setPixel(buf, 6, 6, 1, 1, RED);
      setPixel(buf, 6, 6, 2, 1, RED);
      setPixel(buf, 6, 6, 1, 2, RED);
      // Diagonal pixel (not 4-connected) and separate island
      setPixel(buf, 6, 6, 3, 2, RED);
      setPixel(buf, 6, 6, 5, 5, RED);

      const res = magicWandSelect(buf, 6, 6, 1, 1, true, 0);
      expect(res).not.toBeNull();
      expect(res!.rect).toEqual({ x: 1, y: 1, w: 2, h: 2 });
      expect(res!.mask[1 * 6 + 1]).toBe(1);
      expect(res!.mask[1 * 6 + 2]).toBe(1);
      expect(res!.mask[2 * 6 + 1]).toBe(1);
      expect(res!.mask[2 * 6 + 2]).toBe(0);
      expect(res!.mask[2 * 6 + 3]).toBe(0);
      expect(res!.mask[5 * 6 + 5]).toBe(0);
    });

    it('selects all matching pixels globally when contiguous=false', () => {
      const buf = createEmptyPixels(6, 6);
      setPixel(buf, 6, 6, 0, 1, RED);
      setPixel(buf, 6, 6, 4, 5, RED);
      setPixel(buf, 6, 6, 2, 2, BLUE);

      const res = magicWandSelect(buf, 6, 6, 0, 1, false, 0);
      expect(res).not.toBeNull();
      expect(res!.rect).toEqual({ x: 0, y: 1, w: 5, h: 5 });
      expect(res!.mask[1 * 6 + 0]).toBe(1);
      expect(res!.mask[5 * 6 + 4]).toBe(1);
      expect(res!.mask[2 * 6 + 2]).toBe(0);
    });

    it('supports color tolerance threshold', () => {
      const buf = createEmptyPixels(5, 1);
      setPixel(buf, 5, 1, 0, 0, { r: 100, g: 100, b: 100, a: 255 });
      setPixel(buf, 5, 1, 1, 0, { r: 110, g: 95, b: 105, a: 255 });
      setPixel(buf, 5, 1, 2, 0, { r: 115, g: 100, b: 100, a: 255 });
      setPixel(buf, 5, 1, 3, 0, { r: 140, g: 100, b: 100, a: 255 });

      const res = magicWandSelect(buf, 5, 1, 0, 0, true, 15);
      expect(res).not.toBeNull();
      expect(res!.rect).toEqual({ x: 0, y: 0, w: 3, h: 1 });
      expect(Array.from(res!.mask)).toEqual([1, 1, 1, 0, 0]);
    });

    it('returns null for out-of-bounds start coordinates', () => {
      const buf = createEmptyPixels(4, 4);
      expect(magicWandSelect(buf, 4, 4, -1, 0)).toBeNull();
      expect(magicWandSelect(buf, 4, 4, 0, 4)).toBeNull();
    });
  });

  // ==========================================================================
  // 3. Polygon Lasso Selection & Mask Helpers
  // ==========================================================================
  describe('polygonLassoMask and mask helpers', () => {
    it('rasterizes a rectangular polygon into an exact tight rect and mask', () => {
      const res = polygonLassoMask(
        [
          { x: 2, y: 1 },
          { x: 6, y: 1 },
          { x: 6, y: 5 },
          { x: 2, y: 5 },
        ],
        10,
        10
      );
      expect(res).not.toBeNull();
      expect(res!.rect).toEqual({ x: 2, y: 1, w: 4, h: 4 });

      let count = 0;
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 10; x++) {
          const expected = x >= 2 && x < 6 && y >= 1 && y < 5 ? 1 : 0;
          expect(res!.mask[y * 10 + x]).toBe(expected);
          count += res!.mask[y * 10 + x];
        }
      }
      expect(count).toBe(16);
    });

    it('handles concave / U-shaped polygons via even-odd rule', () => {
      // U-shape: outer 0..6 x 0..6 with cutout 2..4 x 0..4
      const uPoly = [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 4 },
        { x: 4, y: 4 },
        { x: 4, y: 0 },
        { x: 6, y: 0 },
        { x: 6, y: 6 },
        { x: 0, y: 6 },
      ];
      const res = polygonLassoMask(uPoly, 8, 8);
      expect(res).not.toBeNull();
      expect(res!.rect).toEqual({ x: 0, y: 0, w: 6, h: 6 });
      // Inside notch should be unselected
      expect(res!.mask[2 * 8 + 3]).toBe(0);
      // Left leg, right leg, bottom bar should be selected
      expect(res!.mask[2 * 8 + 1]).toBe(1);
      expect(res!.mask[2 * 8 + 5]).toBe(1);
      expect(res!.mask[5 * 8 + 3]).toBe(1);
    });

    it('returns null for fewer than 3 points or polygons completely outside canvas', () => {
      expect(polygonLassoMask([{ x: 0, y: 0 }, { x: 4, y: 4 }], 8, 8)).toBeNull();
      expect(
        polygonLassoMask(
          [
            { x: 20, y: 20 },
            { x: 30, y: 20 },
            { x: 25, y: 30 },
          ],
          8,
          8
        )
      ).toBeNull();
    });

    it('rectToMask, cropPixelsWithMask, clearPixelsWithMask, and blitPixelsWithMask work together', () => {
      const src = makeFilledBuffer(6, 6, RED);
      setPixel(src, 6, 6, 2, 2, BLUE);

      // Build an L-shaped mask inside rect {x:1, y:1, w:3, h:3}
      const mask = rectToMask({ x: 1, y: 1, w: 3, h: 3 }, 6, 6);
      mask[1 * 6 + 3] = 0; // punch out top-right corner of the 3x3 rect

      const cropped = cropPixelsWithMask(src, 6, 6, { x: 1, y: 1, w: 3, h: 3 }, mask);
      expect(getPixel(cropped, 3, 3, 1, 1)).toEqual(BLUE);
      expect(getPixel(cropped, 3, 3, 0, 0)).toEqual(RED);
      expect(getPixel(cropped, 3, 3, 2, 0)).toEqual(TRANSPARENT);

      // Clear masked pixels from src
      clearPixelsWithMask(src, 6, 6, mask);
      expect(getPixel(src, 6, 6, 2, 2)).toEqual(TRANSPARENT);
      expect(getPixel(src, 6, 6, 3, 1)).toEqual(RED); // was punched out of mask, so preserved!
      expect(getPixel(src, 6, 6, 0, 0)).toEqual(RED);

      // Blit cropped patch onto a green canvas at (2, 2)
      const dst = makeFilledBuffer(6, 6, GREEN);
      blitPixelsWithMask(dst, 6, 6, cropped, 3, 3, 2, 2, 1);
      expect(getPixel(dst, 6, 6, 3, 3)).toEqual(BLUE);
      expect(getPixel(dst, 6, 6, 2, 2)).toEqual(RED);
      // Punched-out transparent corner in cropped must NOT overwrite green dst
      expect(getPixel(dst, 6, 6, 4, 2)).toEqual(GREEN);
    });
  });

  // ==========================================================================
  // 4. Advanced Layer Composition
  // ==========================================================================
  describe('blendPixelWithMode and blitPixelsWithMode', () => {
    it('computes accurate results for all blend modes over opaque backdrop', () => {
      const testMode = (mode: BlendMode, base: RGBA, top: RGBA): RGBA => {
        const buf = new Uint8ClampedArray([base.r, base.g, base.b, base.a]);
        blendPixelWithMode(buf, 0, top.r, top.g, top.b, top.a, mode);
        return { r: buf[0], g: buf[1], b: buf[2], a: buf[3] };
      };

      const midGray: RGBA = { r: 128, g: 128, b: 128, a: 255 };
      const warm: RGBA = { r: 200, g: 100, b: 50, a: 255 };
      const cool: RGBA = { r: 100, g: 200, b: 150, a: 255 };

      // normal
      expect(testMode('normal', warm, cool)).toEqual(cool);

      // multiply: (200/255 * 100/255) * 255 ≈ 78
      const mul = testMode('multiply', warm, cool);
      expect(mul.r).toBeCloseTo(78, 0);
      expect(mul.g).toBeCloseTo(78, 0);
      expect(mul.b).toBeCloseTo(29, 0);
      expect(mul.a).toBe(255);

      // screen: 1 - (1 - 200/255)*(1 - 100/255) -> ~222
      const scr = testMode('screen', warm, cool);
      expect(scr.r).toBeCloseTo(222, 0);
      expect(scr.g).toBeCloseTo(222, 0);
      expect(scr.b).toBeCloseTo(171, 0);

      // add: clamped sum
      expect(testMode('add', warm, cool)).toEqual({ r: 255, g: 255, b: 200, a: 255 });

      // darken: min per channel
      expect(testMode('darken', warm, cool)).toEqual({ r: 100, g: 100, b: 50, a: 255 });

      // lighten: max per channel
      expect(testMode('lighten', warm, cool)).toEqual({ r: 200, g: 200, b: 150, a: 255 });

      // overlay: dark base (<0.5) multiplies*2, light base (>=0.5) screens*2
      const ovDark = testMode('overlay', { r: 64, g: 64, b: 64, a: 255 }, midGray);
      expect(ovDark.r).toBeCloseTo(64, 1);
      const ovLight = testMode('overlay', { r: 200, g: 200, b: 200, a: 255 }, { r: 200, g: 200, b: 200, a: 255 });
      expect(ovLight.r).toBeGreaterThan(200);
    });

    it('writes source directly when destination pixel is completely transparent', () => {
      const buf = new Uint8ClampedArray([0, 0, 0, 0]);
      blendPixelWithMode(buf, 0, 120, 80, 40, 200, 'multiply');
      expect(Array.from(buf)).toEqual([120, 80, 40, 200]);
    });

    it('applies clipping mask alpha scaling in blitPixelsWithMode', () => {
      const dst = createEmptyPixels(4, 4);
      const src = makeFilledBuffer(4, 4, BLUE);
      const clipMask = createEmptyPixels(4, 4);
      setPixel(clipMask, 4, 4, 1, 1, { r: 255, g: 0, b: 0, a: 255 });
      setPixel(clipMask, 4, 4, 2, 2, { r: 255, g: 0, b: 0, a: 128 });

      blitPixelsWithMode(dst, 4, 4, src, 4, 4, 0, 0, 1, false, false, 'normal', clipMask);
      expect(getPixel(dst, 4, 4, 0, 0)).toEqual(TRANSPARENT);
      expect(getPixel(dst, 4, 4, 1, 1)).toEqual(BLUE);
      expect(getPixel(dst, 4, 4, 2, 2)).toEqual({ r: 0, g: 0, b: 255, a: 128 });
    });
  });

  describe('compositeFrameAdvanced', () => {
    it('inherits group visibility and multiplies group opacity across nested groups', () => {
      const layers: AdvancedLayer[] = [
        makeLayer({ id: 'grp_outer', type: 'group', visible: true, opacity: 0.5 }),
        makeLayer({
          id: 'grp_inner',
          type: 'group',
          parentId: 'grp_outer',
          visible: true,
          opacity: 0.5,
        }),
        makeLayer({
          id: 'child_vis',
          type: 'pixel',
          parentId: 'grp_inner',
          visible: true,
          opacity: 1,
        }),
        makeLayer({ id: 'grp_hidden', type: 'group', visible: false, opacity: 1 }),
        makeLayer({
          id: 'child_hidden',
          type: 'pixel',
          parentId: 'grp_hidden',
          visible: true,
          opacity: 1,
        }),
        makeLayer({ id: 'meta', type: 'metadata', visible: true, opacity: 1 }),
      ];

      const celVis = createEmptyPixels(2, 2);
      setPixel(celVis, 2, 2, 0, 0, RED);
      const celHidden = createEmptyPixels(2, 2);
      setPixel(celHidden, 2, 2, 1, 0, GREEN);
      const celMeta = createEmptyPixels(2, 2);
      setPixel(celMeta, 2, 2, 0, 1, BLUE);

      const frame: AdvancedFrame = {
        id: 'f1',
        cels: {
          child_vis: celVis,
          child_hidden: celHidden,
          meta: celMeta,
        },
        instances: [],
      };

      const out = compositeFrameAdvanced(frame, layers, [], 2, 2);
      // 0.5 * 0.5 * 1.0 = 0.25 => alpha ~64
      expect(getPixel(out, 2, 2, 0, 0)).toEqual({ r: 255, g: 0, b: 0, a: 64 });
      // Hidden parent group skips visible child
      expect(getPixel(out, 2, 2, 1, 0)).toEqual(TRANSPARENT);
      // Metadata layer is skipped from raster output
      expect(getPixel(out, 2, 2, 0, 1)).toEqual(TRANSPARENT);
    });

    it('clips clippingMask layers to nearest non-clipping pixel layer in same parent scope', () => {
      const layers: AdvancedLayer[] = [
        makeLayer({ id: 'base', type: 'pixel' }),
        makeLayer({ id: 'clip1', type: 'pixel', clippingMask: true }),
        makeLayer({ id: 'clip2', type: 'pixel', clippingMask: true, blendMode: 'add' }),
        makeLayer({ id: 'grp', type: 'group' }),
        // Clipping layer inside group with NO base layer inside group should not leak to root base
        makeLayer({ id: 'orphan_clip', type: 'pixel', parentId: 'grp', clippingMask: true }),
      ];

      const baseCel = createEmptyPixels(4, 4);
      setPixel(baseCel, 4, 4, 1, 1, RED);

      const clip1Cel = makeFilledBuffer(4, 4, { r: 0, g: 100, b: 0, a: 255 });
      const clip2Cel = makeFilledBuffer(4, 4, { r: 0, g: 0, b: 120, a: 255 });
      const orphanCel = makeFilledBuffer(4, 4, WHITE);

      const frame: AdvancedFrame = {
        id: 'f1',
        cels: {
          base: baseCel,
          clip1: clip1Cel,
          clip2: clip2Cel,
          orphan_clip: orphanCel,
        },
        instances: [],
      };

      const out = compositeFrameAdvanced(frame, layers, [], 4, 4);
      // At (1,1): base=RED -> clip1 replaces with (0,100,0) -> clip2 adds (0,0,120) => (0,100,120,255)
      expect(getPixel(out, 4, 4, 1, 1)).toEqual({ r: 0, g: 100, b: 120, a: 255 });
      // Elsewhere must remain transparent (clipped!)
      expect(getPixel(out, 4, 4, 0, 0)).toEqual(TRANSPARENT);
      expect(getPixel(out, 4, 4, 3, 3)).toEqual(TRANSPARENT);
    });

    it('renders animated component instances with frameIndex, frameOffset, negative wrap, and animated=false', () => {
      const f0 = makeFilledBuffer(1, 1, RED);
      const f1 = makeFilledBuffer(1, 1, GREEN);
      const f2 = makeFilledBuffer(1, 1, BLUE);

      const master: AdvancedComponentMaster = {
        id: 'comp_1',
        name: 'Blinker',
        width: 1,
        height: 1,
        pixels: makeFilledBuffer(1, 1, WHITE),
        frames: [f0, f1, f2],
        createdAt: 0,
      };

      const layers: AdvancedLayer[] = [makeLayer({ id: 'l1', type: 'pixel' })];
      const frame: AdvancedFrame = {
        id: 'fr',
        cels: {},
        instances: [
          {
            id: 'i_anim',
            componentId: 'comp_1',
            layerId: 'l1',
            x: 0,
            y: 0,
            flipX: false,
            flipY: false,
            opacity: 1,
            frameOffset: 1,
            animated: true,
          },
          {
            id: 'i_neg',
            componentId: 'comp_1',
            layerId: 'l1',
            x: 1,
            y: 0,
            flipX: false,
            flipY: false,
            opacity: 1,
            frameOffset: -1,
          },
          {
            id: 'i_static',
            componentId: 'comp_1',
            layerId: 'l1',
            x: 2,
            y: 0,
            flipX: false,
            flipY: false,
            opacity: 1,
            animated: false,
          },
        ],
      };

      // frameIndex = 0:
      // i_anim: (0 + 1) % 3 = 1 -> GREEN
      // i_neg:  ((0 - 1) % 3 + 3) % 3 = 2 -> BLUE
      // i_static: master.pixels -> WHITE
      const out0 = compositeFrameAdvanced(frame, layers, [master], 3, 1, { frameIndex: 0 });
      expect(getPixel(out0, 3, 1, 0, 0)).toEqual(GREEN);
      expect(getPixel(out0, 3, 1, 1, 0)).toEqual(BLUE);
      expect(getPixel(out0, 3, 1, 2, 0)).toEqual(WHITE);

      // frameIndex = 2:
      // i_anim: (2 + 1) % 3 = 0 -> RED
      // i_neg:  (2 - 1) % 3 = 1 -> GREEN
      const out2 = compositeFrameAdvanced(frame, layers, [master], 3, 1, { frameIndex: 2 });
      expect(getPixel(out2, 3, 1, 0, 0)).toEqual(RED);
      expect(getPixel(out2, 3, 1, 1, 0)).toEqual(GREEN);
      expect(getPixel(out2, 3, 1, 2, 0)).toEqual(WHITE);
    });

    it('supports blendMode and onlyLayerId filtering', () => {
      const layers: AdvancedLayer[] = [
        makeLayer({ id: 'l1', type: 'pixel' }),
        makeLayer({ id: 'l2', type: 'pixel', blendMode: 'multiply' }),
      ];
      const frame: AdvancedFrame = {
        id: 'f1',
        cels: {
          l1: makeFilledBuffer(2, 2, { r: 200, g: 100, b: 50, a: 255 }),
          l2: makeFilledBuffer(2, 2, { r: 128, g: 255, b: 0, a: 255 }),
        },
        instances: [],
      };

      const full = compositeFrameAdvanced(frame, layers, [], 2, 2);
      expect(getPixel(full, 2, 2, 0, 0)).toEqual({ r: 100, g: 100, b: 0, a: 255 });

      const only1 = compositeFrameAdvanced(frame, layers, [], 2, 2, { onlyLayerId: 'l1' });
      expect(getPixel(only1, 2, 2, 0, 0)).toEqual({ r: 200, g: 100, b: 50, a: 255 });
    });

    it('accepts ComponentMaster with ComponentFrame objects and project Layer/Frame types directly', () => {
      const comp: ComponentMaster = {
        id: 'c_obj',
        name: 'Spark',
        width: 1,
        height: 1,
        pixels: makeFilledBuffer(1, 1, RED),
        createdAt: 1,
        frames: [
          { id: 'cf0', durationMs: 100, pixels: makeFilledBuffer(1, 1, RED) },
          { id: 'cf1', durationMs: 100, pixels: makeFilledBuffer(1, 1, GREEN) },
        ],
      };
      const layers: Layer[] = [
        {
          id: 'l1',
          name: 'Layer 1',
          visible: true,
          locked: false,
          alphaLock: false,
          opacity: 1,
          type: 'pixel',
          blendMode: 'normal',
        },
      ];
      const frame: Frame = {
        id: 'f_proj',
        durationMs: 100,
        cels: {},
        instances: [
          {
            id: 'inst1',
            componentId: 'c_obj',
            layerId: 'l1',
            x: 0,
            y: 0,
            flipX: false,
            flipY: false,
            opacity: 1,
            frameOffset: 0,
            animated: true,
          },
        ],
      };

      const out0 = compositeFrameAdvanced(frame, layers, [comp], 1, 1, { frameIndex: 0 });
      const out1 = compositeFrameAdvanced(frame, layers, [comp], 1, 1, { frameIndex: 1 });
      expect(getPixel(out0, 1, 1, 0, 0)).toEqual(RED);
      expect(getPixel(out1, 1, 1, 0, 0)).toEqual(GREEN);
    });
  });

  // ==========================================================================
  // 5. Artistic Brushes & Tiled Wrap
  // ==========================================================================
  describe('artistic brushes and tiled wrapping', () => {
    it('wrapCoord handles positive, negative, and zero coordinates', () => {
      expect(wrapCoord(0, 8)).toBe(0);
      expect(wrapCoord(9, 8)).toBe(1);
      expect(wrapCoord(-1, 8)).toBe(7);
      expect(wrapCoord(-9, 8)).toBe(7);
      expect(wrapCoord(-16, 8)).toBe(0);
    });

    it('setPixelTiled and stampBrushTiled wrap properly per tiledMode', () => {
      const bufX = createEmptyPixels(4, 4);
      expect(setPixelTiled(bufX, 4, 4, -1, 0, RED, false, 'x')).toBe(true);
      expect(getPixel(bufX, 4, 4, 3, 0)).toEqual(RED);
      // Out-of-bounds y should not wrap in mode 'x'
      expect(setPixelTiled(bufX, 4, 4, 0, -1, RED, false, 'x')).toBe(false);

      const bufBoth = createEmptyPixels(4, 4);
      // 3x3 brush centered at (0, 0) wraps around to x=3 and y=3
      expect(stampBrushTiled(bufBoth, 4, 4, 0, 0, 3, BLUE, false, 'both')).toBe(true);
      expect(getPixel(bufBoth, 4, 4, 0, 0)).toEqual(BLUE);
      expect(getPixel(bufBoth, 4, 4, 3, 0)).toEqual(BLUE);
      expect(getPixel(bufBoth, 4, 4, 0, 3)).toEqual(BLUE);
      expect(getPixel(bufBoth, 4, 4, 1, 0)).toEqual(BLUE);
      expect(getPixel(bufBoth, 4, 4, 0, 1)).toEqual(BLUE);
    });

    it('stampDitherBrush generates distinct checker, bayer2, and bayer4 patterns', () => {
      const runPattern = (pattern: 'checker' | 'bayer2' | 'bayer4') => {
        const buf = createEmptyPixels(8, 8);
        // Paint full 8x8 using 1px stamps so every pixel is populated
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            stampDitherBrush(buf, 8, 8, x, y, 1, WHITE, BLACK, pattern);
          }
        }
        let whiteCount = 0;
        let blackCount = 0;
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const p = getPixel(buf, 8, 8, x, y)!;
            if (p.r === 255) whiteCount++;
            else if (p.r === 0 && p.a === 255) blackCount++;
          }
        }
        return { buf, whiteCount, blackCount };
      };

      const checker = runPattern('checker');
      const bayer2 = runPattern('bayer2');
      const bayer4 = runPattern('bayer4');

      expect(checker.whiteCount).toBe(32);
      expect(checker.blackCount).toBe(32);
      expect(bayer2.whiteCount).toBe(48);
      expect(bayer2.blackCount).toBe(16);
      expect(bayer4.whiteCount).toBe(40);
      expect(bayer4.blackCount).toBe(24);

      // Verify checkerboard alternation
      expect(getPixel(checker.buf, 8, 8, 0, 0)).toEqual(WHITE);
      expect(getPixel(checker.buf, 8, 8, 1, 0)).toEqual(BLACK);
      expect(getPixel(checker.buf, 8, 8, 0, 1)).toEqual(BLACK);
      expect(getPixel(checker.buf, 8, 8, 1, 1)).toEqual(WHITE);
    });

    it('stampShadingBrush steps along palette luminance ramp and avoids double-shading with visited', () => {
      const palette = ['#ffffff', '#222244', '#8888aa']; // intentionally unsorted
      const buf = createEmptyPixels(4, 4);
      // Set (1,1) to darkest palette color #222244
      setPixel(buf, 4, 4, 1, 1, { r: 0x22, g: 0x22, b: 0x44, a: 255 });

      const visited = new Uint8Array(4 * 4);
      // First lighten step -> #8888aa
      expect(stampShadingBrush(buf, 4, 4, 1, 1, 1, 'lighten', palette, false, 'none', visited)).toBe(true);
      expect(getPixel(buf, 4, 4, 1, 1)).toEqual({ r: 0x88, g: 0x88, b: 0xaa, a: 255 });

      // Second lighten within same stroke (same visited array) must NOT double-shade
      expect(stampShadingBrush(buf, 4, 4, 1, 1, 1, 'lighten', palette, false, 'none', visited)).toBe(false);
      expect(getPixel(buf, 4, 4, 1, 1)).toEqual({ r: 0x88, g: 0x88, b: 0xaa, a: 255 });

      // New stroke (fresh visited) steps to #ffffff
      const visited2 = new Uint8Array(4 * 4);
      expect(stampShadingBrush(buf, 4, 4, 1, 1, 1, 'lighten', palette, false, 'none', visited2)).toBe(true);
      expect(getPixel(buf, 4, 4, 1, 1)).toEqual(WHITE);

      // Darken steps back down to #8888aa
      expect(stampShadingBrush(buf, 4, 4, 1, 1, 1, 'darken', palette)).toBe(true);
      expect(getPixel(buf, 4, 4, 1, 1)).toEqual({ r: 0x88, g: 0x88, b: 0xaa, a: 255 });

      // Transparent pixel is never painted by shading brush
      expect(stampShadingBrush(buf, 4, 4, 0, 0, 1, 'lighten', palette)).toBe(false);
      expect(getPixel(buf, 4, 4, 0, 0)).toEqual(TRANSPARENT);
    });

    it('stampShadingBrush uses hue-shifted fallback for non-palette colors', () => {
      const buf = createEmptyPixels(2, 2);
      const midRed: RGBA = { r: 180, g: 50, b: 50, a: 255 };
      setPixel(buf, 2, 2, 0, 0, midRed);
      setPixel(buf, 2, 2, 1, 0, midRed);

      expect(stampShadingBrush(buf, 2, 2, 0, 0, 1, 'lighten', [])).toBe(true);
      expect(stampShadingBrush(buf, 2, 2, 1, 0, 1, 'darken', [])).toBe(true);

      const lighter = getPixel(buf, 2, 2, 0, 0)!;
      const darker = getPixel(buf, 2, 2, 1, 0)!;
      const lum = (c: RGBA) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      expect(lum(lighter)).toBeGreaterThan(lum(midRed));
      expect(lum(darker)).toBeLessThan(lum(midRed));
    });

    it('stampCustomBrush centers brush, skips transparent brush pixels, and respects alphaLock and tiling', () => {
      const brush = createEmptyPixels(3, 3);
      setPixel(brush, 3, 3, 1, 0, RED);
      setPixel(brush, 3, 3, 0, 1, GREEN);
      setPixel(brush, 3, 3, 1, 1, BLUE);

      const buf = createEmptyPixels(4, 4);
      expect(stampCustomBrush(buf, 4, 4, 0, 0, brush, 3, 3, false, 'both')).toBe(true);
      // Center (1,1) of 3x3 lands at (0,0)
      expect(getPixel(buf, 4, 4, 0, 0)).toEqual(BLUE);
      // (1,0) of brush lands at (0, -1) -> wrapped to (0, 3)
      expect(getPixel(buf, 4, 4, 0, 3)).toEqual(RED);
      // (0,1) of brush lands at (-1, 0) -> wrapped to (3, 0)
      expect(getPixel(buf, 4, 4, 3, 0)).toEqual(GREEN);
      // Transparent pixels in brush leave canvas untouched
      expect(getPixel(buf, 4, 4, 1, 1)).toEqual(TRANSPARENT);

      // Alpha lock prevents painting onto transparent pixels
      const lockedBuf = createEmptyPixels(4, 4);
      setPixel(lockedBuf, 4, 4, 1, 1, WHITE);
      expect(stampCustomBrush(lockedBuf, 4, 4, 1, 1, brush, 3, 3, true, 'none')).toBe(true);
      expect(getPixel(lockedBuf, 4, 4, 1, 1)).toEqual(BLUE);
      expect(getPixel(lockedBuf, 4, 4, 1, 0)).toEqual(TRANSPARENT);
    });
  });

  // ==========================================================================
  // 6. RotSprite Rotation
  // ==========================================================================
  describe('rotSpriteRotate', () => {
    it('executes exact lossless fast paths for 0, 90, 180, 270, and negative multiples', () => {
      // 3x2 asymmetric sprite
      const src = createEmptyPixels(3, 2);
      setPixel(src, 3, 2, 0, 0, RED);
      setPixel(src, 3, 2, 2, 0, GREEN);
      setPixel(src, 3, 2, 0, 1, BLUE);
      setPixel(src, 3, 2, 2, 1, WHITE);

      // 0 deg -> exact copy
      const r0 = rotSpriteRotate(src, 3, 2, 0);
      expect(r0.width).toBe(3);
      expect(r0.height).toBe(2);
      expect(Array.from(r0.pixels)).toEqual(Array.from(src));

      // 90 deg CW -> 2x3
      const r90 = rotSpriteRotate(src, 3, 2, 90);
      expect(r90.width).toBe(2);
      expect(r90.height).toBe(3);
      expect(getPixel(r90.pixels, 2, 3, 1, 0)).toEqual(RED);   // (0,0) -> (1,0)
      expect(getPixel(r90.pixels, 2, 3, 1, 2)).toEqual(GREEN); // (2,0) -> (1,2)
      expect(getPixel(r90.pixels, 2, 3, 0, 0)).toEqual(BLUE);  // (0,1) -> (0,0)
      expect(getPixel(r90.pixels, 2, 3, 0, 2)).toEqual(WHITE); // (2,1) -> (0,2)

      // 180 deg -> 3x2
      const r180 = rotSpriteRotate(src, 3, 2, 180);
      expect(r180.width).toBe(3);
      expect(r180.height).toBe(2);
      expect(getPixel(r180.pixels, 3, 2, 2, 1)).toEqual(RED);
      expect(getPixel(r180.pixels, 3, 2, 0, 0)).toEqual(WHITE);

      // 270 deg CW (same as -90 deg)
      const r270 = rotSpriteRotate(src, 3, 2, 270);
      const rNeg90 = rotSpriteRotate(src, 3, 2, -90);
      expect(Array.from(r270.pixels)).toEqual(Array.from(rNeg90.pixels));

      // Four 90-degree rotations return exact original sprite
      let cur = { width: 3, height: 2, pixels: src };
      for (let i = 0; i < 4; i++) {
        cur = rotSpriteRotate(cur.pixels, cur.width, cur.height, 90);
      }
      expect(cur.width).toBe(3);
      expect(cur.height).toBe(2);
      expect(Array.from(cur.pixels)).toEqual(Array.from(src));
    });

    it('rotates at arbitrary angles without introducing anti-aliased colors and produces tight bounds', () => {
      // 8x4 two-color horizontal bar
      const src = createEmptyPixels(8, 4);
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 8; x++) {
          setPixel(src, 8, 4, x, y, x < 4 ? RED : BLUE);
        }
      }

      const rotated = rotSpriteRotate(src, 8, 4, 45);
      expect(rotated.width).toBeGreaterThan(4);
      expect(rotated.height).toBeGreaterThan(4);

      let hasRed = false;
      let hasBlue = false;
      let topRowHasOpaque = false;
      let bottomRowHasOpaque = false;
      let leftColHasOpaque = false;
      let rightColHasOpaque = false;

      for (let y = 0; y < rotated.height; y++) {
        for (let x = 0; x < rotated.width; x++) {
          const p = getPixel(rotated.pixels, rotated.width, rotated.height, x, y)!;
          if (p.a === 0) continue;

          if (y === 0) topRowHasOpaque = true;
          if (y === rotated.height - 1) bottomRowHasOpaque = true;
          if (x === 0) leftColHasOpaque = true;
          if (x === rotated.width - 1) rightColHasOpaque = true;

          // Every opaque pixel MUST be strictly RED or BLUE (zero muddy AA colors)
          const isRed = p.r === 255 && p.g === 0 && p.b === 0 && p.a === 255;
          const isBlue = p.r === 0 && p.g === 0 && p.b === 255 && p.a === 255;
          expect(isRed || isBlue).toBe(true);
          if (isRed) hasRed = true;
          if (isBlue) hasBlue = true;
        }
      }

      expect(hasRed).toBe(true);
      expect(hasBlue).toBe(true);
      // Tight bounding box check: all 4 edges have at least one opaque pixel
      expect(topRowHasOpaque).toBe(true);
      expect(bottomRowHasOpaque).toBe(true);
      expect(leftColHasOpaque).toBe(true);
      expect(rightColHasOpaque).toBe(true);
    });

    it('handles empty transparent input gracefully', () => {
      const empty = createEmptyPixels(4, 4);
      const res = rotSpriteRotate(empty, 4, 4, 30);
      expect(res.width).toBe(4);
      expect(res.height).toBe(4);
      expect(res.pixels.every((v) => v === 0)).toBe(true);
    });
  });

  // ==========================================================================
  // 7. Indexed Color Recolor
  // ==========================================================================
  describe('replaceColorInBuffer', () => {
    it('replaces matching opaque and semi-transparent pixels while preserving transparent pixels', () => {
      const buf = createEmptyPixels(4, 2);
      setPixel(buf, 4, 2, 0, 0, BLACK); // opaque black
      setPixel(buf, 4, 2, 1, 0, { r: 0, g: 0, b: 0, a: 128 }); // semi-transparent black
      setPixel(buf, 4, 2, 2, 0, RED);
      // Remaining pixels are transparent (0, 0, 0, 0)

      const count = replaceColorInBuffer(buf, BLACK, GREEN);
      expect(count).toBe(2);
      expect(getPixel(buf, 4, 2, 0, 0)).toEqual(GREEN);
      expect(getPixel(buf, 4, 2, 1, 0)).toEqual({ r: 0, g: 255, b: 0, a: 128 });
      expect(getPixel(buf, 4, 2, 2, 0)).toEqual(RED);
      // Transparent (0, 0, 0, 0) pixels MUST NOT be recolored!
      expect(getPixel(buf, 4, 2, 3, 0)).toEqual(TRANSPARENT);
      expect(getPixel(buf, 4, 2, 0, 1)).toEqual(TRANSPARENT);
    });

    it('returns 0 when oldColor equals newColor or oldColor is transparent', () => {
      const buf = makeFilledBuffer(2, 2, RED);
      expect(replaceColorInBuffer(buf, RED, RED)).toBe(0);
      expect(replaceColorInBuffer(buf, TRANSPARENT, GREEN)).toBe(0);
      expect(getPixel(buf, 2, 2, 0, 0)).toEqual(RED);
    });
  });
});
