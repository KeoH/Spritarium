import { describe, expect, it } from 'vitest';
import { PALETTE_PRESETS } from './palettes';
import {
  exportGplPalette,
  exportHexPalette,
  extractPaletteFromRgba,
  generateHueShiftedRamp,
  parseGplPalette,
  parseHexPalette,
  parseJascPalPalette,
  parsePaletteFile,
} from './palette-io';

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  if (delta === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / delta + 2) * 60;
  else h = ((r - g) / delta + 4) * 60;
  return { h: h % 360, s, l };
}

function angularDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

describe('palette-io', () => {
  describe('parseGplPalette', () => {
    it('parses GIMP Palette headers, comments, metadata, and RGB triplets with optional names', () => {
      const gpl = [
        '\uFEFFGIMP Palette',
        'Name: Test Palette',
        'Columns: 4',
        '# Comment line',
        '',
        ' 26  28  44\tDark Navy',
        '255 0 128 Hot Pink',
        '  0   0   0',
        '300 10 10 Invalid OutOfRange',
        'not a color',
        '244 244 244   Off White',
      ].join('\r\n');

      expect(parseGplPalette(gpl)).toEqual(['#1a1c2c', '#ff0080', '#000000', '#f4f4f4']);
    });
  });

  describe('parseJascPalPalette', () => {
    it('parses JASC-PAL files and respects declared count', () => {
      const pal = ['\uFEFFJASC-PAL', '0100', '3', '15 56 15', '48 98 48', '139 172 15', '255 255 255'].join(
        '\r\n'
      );

      expect(parseJascPalPalette(pal)).toEqual(['#0f380f', '#306230', '#8bac0f']);
    });

    it('returns empty array for invalid headers or zero count', () => {
      expect(parseJascPalPalette('NOT-JASC\n0100\n1\n255 0 0')).toEqual([]);
      expect(parseJascPalPalette('JASC-PAL\n0100\n0\n255 0 0')).toEqual([]);
    });
  });

  describe('parseHexPalette', () => {
    it('parses hex colors with or without #, supports 3/6/8 digits, and ignores comments/blanks', () => {
      const hex = [
        '# Lospec palette',
        '// another comment',
        '; semicolon comment',
        '',
        '1A1C2C',
        '#5d275d ; inline comment',
        '#f0a // shorthand',
        'ef7d57ff',
        'invalid-line',
        '#',
      ].join('\n');

      expect(parseHexPalette(hex)).toEqual(['#1a1c2c', '#5d275d', '#ff00aa', '#ef7d57']);
    });
  });

  describe('parsePaletteFile', () => {
    it('auto-detects format by extension and content, deduplicating and lowercasing colors', () => {
      const gpl = 'GIMP Palette\nName: Dup\n255 0 0 Red\n255 0 0 Red Again\n0 255 0 Green\n';
      expect(parsePaletteFile('custom.gpl', gpl)).toEqual(['#ff0000', '#00ff00']);
      expect(parsePaletteFile('unknown.txt', gpl)).toEqual(['#ff0000', '#00ff00']);

      const pal = 'JASC-PAL\n0100\n3\n255 0 0\n0 0 255\n255 0 0\n';
      expect(parsePaletteFile('retro.pal', pal)).toEqual(['#ff0000', '#0000ff']);
      expect(parsePaletteFile('noext', pal)).toEqual(['#ff0000', '#0000ff']);

      const hex = '#AABBCC\naabbcc\n112233\n';
      expect(parsePaletteFile('lospec.hex', hex)).toEqual(['#aabbcc', '#112233']);
      // Extension mismatch falls back to content detection
      expect(parsePaletteFile('misnamed.pal', hex)).toEqual(['#aabbcc', '#112233']);
    });
  });

  describe('exportGplPalette and exportHexPalette', () => {
    it('round-trips GPL palettes cleanly', () => {
      const colors = ['#1a1c2c', '#FF004D', '#0f0', 'not-valid'];
      const gpl = exportGplPalette('My\nPalette', colors);

      expect(gpl).toContain('GIMP Palette');
      expect(gpl).toContain('Name: My Palette');
      expect(gpl).toContain('Columns: 3');
      expect(parseGplPalette(gpl)).toEqual(['#1a1c2c', '#ff004d', '#00ff00']);
    });

    it('round-trips Lospec HEX palettes cleanly', () => {
      const colors = ['#1A1C2C', '#5d275d', '#abc'];
      const hexText = exportHexPalette(colors);

      expect(hexText).toBe('1a1c2c\n5d275d\naabbcc\n');
      expect(parseHexPalette(hexText)).toEqual(['#1a1c2c', '#5d275d', '#aabbcc']);
      expect(exportHexPalette([])).toBe('');
    });
  });

  describe('extractPaletteFromRgba', () => {
    function makeBuffer(entries: Array<{ rgba: [number, number, number, number]; count: number }>): Uint8ClampedArray {
      const total = entries.reduce((sum, e) => sum + e.count, 0);
      const buf = new Uint8ClampedArray(total * 4);
      let offset = 0;
      for (const entry of entries) {
        for (let i = 0; i < entry.count; i++) {
          buf[offset++] = entry.rgba[0];
          buf[offset++] = entry.rgba[1];
          buf[offset++] = entry.rgba[2];
          buf[offset++] = entry.rgba[3];
        }
      }
      return buf;
    }

    it('ranks opaque colors by frequency, skips transparent pixels, and deduplicates near-duplicates', () => {
      const buf = makeBuffer([
        { rgba: [0, 0, 0, 0], count: 500 }, // fully transparent - ignored
        { rgba: [255, 255, 255, 64], count: 200 }, // low alpha - ignored
        { rgba: [255, 0, 0, 255], count: 100 }, // #ff0000 (most frequent)
        { rgba: [250, 4, 4, 255], count: 90 }, // near-duplicate of #ff0000 - deduped
        { rgba: [0, 128, 255, 255], count: 60 }, // #0080ff
        { rgba: [30, 200, 50, 255], count: 30 }, // #1ec832
      ]);

      expect(extractPaletteFromRgba(buf, 16)).toEqual(['#ff0000', '#0080ff', '#1ec832']);
      expect(extractPaletteFromRgba(buf, 2)).toEqual(['#ff0000', '#0080ff']);
    });

    it('preserves distinct pixel-art palette colors like Game Boy', () => {
      const gb = PALETTE_PRESETS.find((p) => p.id === 'gameboy')!;
      const entries = gb.colors.map((hex, idx) => ({
        rgba: [
          parseInt(hex.slice(1, 3), 16),
          parseInt(hex.slice(3, 5), 16),
          parseInt(hex.slice(5, 7), 16),
          255,
        ] as [number, number, number, number],
        count: 40 - idx * 5,
      }));
      const extracted = extractPaletteFromRgba(makeBuffer(entries));
      expect(extracted).toEqual(gb.colors);
    });

    it('handles empty buffers and non-positive maxColors', () => {
      expect(extractPaletteFromRgba(new Uint8ClampedArray(0))).toEqual([]);
      expect(extractPaletteFromRgba(new Uint8ClampedArray([255, 0, 0, 255]), 0)).toEqual([]);
    });
  });

  describe('generateHueShiftedRamp', () => {
    it('generates a ramp from darkest to lightest including baseHex with cool shadows and warm highlights', () => {
      const base = '#38b764'; // green (~141 deg)
      const ramp = generateHueShiftedRamp(base, 3, 3);

      expect(ramp.length).toBe(7);
      expect(ramp[3]).toBe(base);

      const hsls = ramp.map(hexToHsl);

      // Lightness strictly increases from darkest to lightest
      for (let i = 1; i < hsls.length; i++) {
        expect(hsls[i].l).toBeGreaterThan(hsls[i - 1].l);
      }

      // Darkest step shifts hue closer to cool blue-violet (250 deg) and boosts saturation
      const baseHsl = hsls[3];
      const darkHsl = hsls[0];
      expect(angularDistance(darkHsl.h, 250)).toBeLessThan(angularDistance(baseHsl.h, 250));
      expect(darkHsl.s).toBeGreaterThanOrEqual(baseHsl.s);

      // Lightest step shifts hue closer to warm yellow (55 deg)
      const lightHsl = hsls[6];
      expect(angularDistance(lightHsl.h, 55)).toBeLessThan(angularDistance(baseHsl.h, 55));
    });

    it('supports custom step counts and achromatic/extreme base colors', () => {
      expect(generateHueShiftedRamp('#FF0000', 0, 0)).toEqual(['#ff0000']);
      expect(generateHueShiftedRamp('#808080', 2, 1)).toHaveLength(4);
      expect(generateHueShiftedRamp('#808080', 2, 1)[2]).toBe('#808080');
      expect(generateHueShiftedRamp('#000000', 2, 2)).toHaveLength(5);
      expect(generateHueShiftedRamp('#ffffff', 2, 2)).toHaveLength(5);
    });
  });
});
