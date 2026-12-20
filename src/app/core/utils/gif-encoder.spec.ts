import { describe, expect, it } from 'vitest';
import { encodeAnimatedGif } from './gif-encoder';

describe('gif-encoder', () => {
  it('encodes single-frame GIF at scale 1 with transparency and clamped delay', () => {
    const w = 4;
    const h = 4;
    const pixels = new Uint8ClampedArray(w * h * 4);
    // Pixel 0 opaque red, pixel 1 semi-transparent (treated as transparent < 128)
    pixels[0] = 255;
    pixels[1] = 0;
    pixels[2] = 0;
    pixels[3] = 255;
    pixels[4] = 0;
    pixels[5] = 255;
    pixels[6] = 0;
    pixels[7] = 100;

    const gif = encodeAnimatedGif([{ pixels, delayMs: 5 }], w, h, 1);
    expect(String.fromCharCode(...gif.slice(0, 6))).toBe('GIF89a');
    expect(gif[6]).toBe(w);
    expect(gif[8]).toBe(h);
    expect(gif[gif.length - 1]).toBe(0x3b);
    // Graphic Control Extension delay clamped to minimum 2 centiseconds
    const gceIdx = gif.indexOf(0xf9);
    expect(gceIdx).toBeGreaterThan(0);
    expect(gif[gceIdx + 3]).toBe(2);
  });

  it('upscales frames cleanly when scale > 1', () => {
    const w = 2;
    const h = 2;
    const pixels = new Uint8ClampedArray(w * h * 4);
    pixels.set([10, 20, 30, 255], 0);
    const gif = encodeAnimatedGif([{ pixels, delayMs: 100 }], w, h, 3);
    expect(gif[6]).toBe(6);
    expect(gif[8]).toBe(6);
    expect(gif[gif.length - 1]).toBe(0x3b);
  });

  it('quantizes frames with more than 255 unique opaque colors to nearest palette entry', () => {
    const w = 20;
    const h = 20; // 400 pixels
    const pixels = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      pixels[i * 4] = (i * 37) % 256;
      pixels[i * 4 + 1] = (i * 73) % 256;
      pixels[i * 4 + 2] = (i * 151) % 256;
      pixels[i * 4 + 3] = 255;
    }

    const gif = encodeAnimatedGif([{ pixels, delayMs: 80 }], w, h, 1);
    expect(String.fromCharCode(...gif.slice(0, 6))).toBe('GIF89a');
    expect(gif[gif.length - 1]).toBe(0x3b);
    expect(gif.length).toBeGreaterThan(800);
  });

  it('resets the LZW dictionary cleanly when encoding large high-entropy frames', () => {
    const w = 96;
    const h = 96; // 9216 pixels
    const pixels = new Uint8ClampedArray(w * h * 4);
    let seed = 1337;
    for (let i = 0; i < w * h; i++) {
      // LCG over 200 distinct colors to exceed 4096 LZW codes
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const c = seed % 200;
      pixels[i * 4] = (c * 13) % 256;
      pixels[i * 4 + 1] = (c * 29) % 256;
      pixels[i * 4 + 2] = (c * 53) % 256;
      pixels[i * 4 + 3] = 255;
    }

    const gif = encodeAnimatedGif([{ pixels, delayMs: 120 }], w, h, 1);
    expect(String.fromCharCode(...gif.slice(0, 6))).toBe('GIF89a');
    expect(gif[gif.length - 1]).toBe(0x3b);
  });

  it('handles zero-pixel frames gracefully (indices.length === 0)', () => {
    const gif = encodeAnimatedGif([{ pixels: new Uint8ClampedArray(0), delayMs: 100 }], 0, 0, 1);
    expect(String.fromCharCode(...gif.slice(0, 6))).toBe('GIF89a');
    expect(gif[gif.length - 1]).toBe(0x3b);
  });
});
