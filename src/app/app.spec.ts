import { describe, expect, it } from 'vitest';
import { createStarterProject } from './core/utils/demo-project';
import { encodeAnimatedGif } from './core/utils/gif-encoder';
import {
  bresenhamLine,
  compositeFrame,
  createEmptyPixels,
  floodFill,
  getPixel,
  hexToRgba,
  pixelPerfectFilter,
  setPixel,
} from './core/utils/pixel-algorithms';
import { FileIoService } from './core/services/file-io.service';

describe('Spritarium Core Engine', () => {
  it('filters L-shaped double corners in pixel-perfect strokes', () => {
    const raw = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ];
    const filtered = pixelPerfectFilter(raw);
    expect(filtered.length).toBeLessThan(raw.length);
    expect(filtered[0]).toEqual({ x: 0, y: 0 });
    expect(filtered[filtered.length - 1]).toEqual({ x: 2, y: 1 });
  });

  it('draws pixel-perfect Bresenham lines and contiguous flood fill', () => {
    const pts = bresenhamLine(0, 0, 4, 2);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 4, y: 2 });

    const buf = createEmptyPixels(8, 8);
    // Draw a closed 4x4 box border and fill interior
    const border = hexToRgba('#ffffff');
    for (let x = 1; x <= 5; x++) {
      setPixel(buf, 8, 8, x, 1, border);
      setPixel(buf, 8, 8, x, 5, border);
    }
    for (let y = 1; y <= 5; y++) {
      setPixel(buf, 8, 8, 1, y, border);
      setPixel(buf, 8, 8, 5, y, border);
    }

    const fill = hexToRgba('#38d9a9');
    expect(floodFill(buf, 8, 8, 3, 3, fill)).toBe(true);
    expect(getPixel(buf, 8, 8, 3, 3)).toEqual(fill);
    // Outside remains transparent
    expect(getPixel(buf, 8, 8, 0, 0)?.a).toBe(0);
  });

  it('propagates edits in a reusable ComponentMaster to all composite frames', () => {
    const proj = createStarterProject();
    const sword = proj.components[0];
    const red = hexToRgba('#ff004d');
    // Paint pixel (4, 0) of master sword component red
    setPixel(sword.pixels, sword.width, sword.height, 4, 0, red);

    const frame0 = proj.frames[0];
    const inst = frame0.instances.find((i) => i.componentId === sword.id)!;
    const composed = compositeFrame(frame0, proj.layers, proj.components, proj.width, proj.height);
    expect(getPixel(composed, proj.width, proj.height, inst.x + 4, inst.y + 0)).toEqual(red);
  });

  it('encodes valid GIF89a animated byte stream', () => {
    const proj = createStarterProject();
    const frames = proj.frames.slice(0, 2).map((f) => ({
      pixels: compositeFrame(f, proj.layers, proj.components, proj.width, proj.height),
      delayMs: f.durationMs,
    }));
    const gif = encodeAnimatedGif(frames, proj.width, proj.height, 2);
    const header = String.fromCharCode(...gif.slice(0, 6));
    expect(header).toBe('GIF89a');
    expect(gif[gif.length - 1]).toBe(0x3b);
  });

  it('round-trips project serialization cleanly', () => {
    const io = new FileIoService();
    const proj = createStarterProject();
    const json = io.serializeProject(proj);
    const restored = io.deserializeProject(json);

    expect(restored.name).toBe(proj.name);
    expect(restored.frames.length).toBe(proj.frames.length);
    expect(restored.components.length).toBe(proj.components.length);
    expect(restored.components[0].pixels.length).toBe(proj.components[0].pixels.length);
  });
});
