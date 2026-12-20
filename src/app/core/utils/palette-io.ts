function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function rgbToHex(r: number, g: number, b: number): string {
  const hex = (v: number) => clampByte(v).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function normalizeHexColor(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = cleaned[0] + cleaned[0];
    const g = cleaned[1] + cleaned[1];
    const b = cleaned[2] + cleaned[2];
    return `#${r}${g}${b}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{8}$/.test(cleaned)) {
    return `#${cleaned.slice(0, 6).toLowerCase()}`;
  }
  return null;
}

function parseHexToRgb(hex: string): [number, number, number] | null {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return null;
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return [r, g, b];
}

function parseRgbTriplet(line: string, allowTrailingName: boolean): string | null {
  const pattern = allowTrailingName
    ? /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+.*)?$/
    : /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})$/;
  const match = line.match(pattern);
  if (!match) return null;

  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  if (r > 255 || g > 255 || b > 255) return null;
  return rgbToHex(r, g, b);
}

function deduplicateColors(colors: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const color of colors) {
    const normalized = normalizeHexColor(color);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) {
    return [0, 0, l];
  }

  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / delta + 2) * 60;
  } else {
    h = ((rn - gn) / delta + 4) * 60;
  }

  return [h % 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const light = Math.max(0, Math.min(1, l));

  if (sat === 0) {
    const v = clampByte(light * 255);
    return [v, v, v];
  }

  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) {
    [r1, g1, b1] = [c, x, 0];
  } else if (hue < 120) {
    [r1, g1, b1] = [x, c, 0];
  } else if (hue < 180) {
    [r1, g1, b1] = [0, c, x];
  } else if (hue < 240) {
    [r1, g1, b1] = [0, x, c];
  } else if (hue < 300) {
    [r1, g1, b1] = [x, 0, c];
  } else {
    [r1, g1, b1] = [c, 0, x];
  }

  return [clampByte((r1 + m) * 255), clampByte((g1 + m) * 255), clampByte((b1 + m) * 255)];
}

function shortestHueDelta(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180;
}

/**
 * Parses GIMP Palette (.gpl) files: header, Name/Columns metadata lines,
 * `#` comment lines, and `R G B [optional name]` color entries.
 */
export function parseGplPalette(text: string): string[] {
  const lines = stripBom(text).split(/\r?\n/);
  const colors: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#')) continue;
    if (/^gimp\s+palette$/i.test(line)) continue;
    if (/^(name|columns|channels)\s*:/i.test(line)) continue;

    const parsed = parseRgbTriplet(line, true);
    if (parsed) {
      colors.push(parsed);
    }
  }

  return colors;
}

/**
 * Parses JASC-PAL (.pal) files: `JASC-PAL` header, version (`0100`), color count,
 * and `R G B` color lines.
 */
export function parseJascPalPalette(text: string): string[] {
  const lines = stripBom(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 3 || lines[0].toUpperCase() !== 'JASC-PAL') {
    return [];
  }

  const declaredCount = /^\d+$/.test(lines[2]) ? Number(lines[2]) : null;
  if (declaredCount === 0) {
    return [];
  }

  const startIndex = declaredCount !== null ? 3 : 2;
  const colors: string[] = [];

  for (let i = startIndex; i < lines.length; i++) {
    if (declaredCount !== null && colors.length >= declaredCount) {
      break;
    }
    const parsed = parseRgbTriplet(lines[i], false);
    if (parsed) {
      colors.push(parsed);
    }
  }

  return colors;
}

/**
 * Parses `.hex` / Lospec palette files (one hex color per line, with or without `#`,
 * ignoring blank lines and comments).
 */
export function parseHexPalette(text: string): string[] {
  const lines = stripBom(text).split(/\r?\n/);
  const colors: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('//') || trimmed.startsWith(';')) continue;
    if (trimmed === '#' || /^#\s/.test(trimmed)) continue;

    // Strip inline comments (`//` or `;`)
    const withoutComment = trimmed.replace(/\s*(?:\/\/|;).*$/, '').trim();
    if (!withoutComment) continue;

    const normalized = normalizeHexColor(withoutComment);
    if (normalized) {
      colors.push(normalized);
    }
  }

  return colors;
}

/**
 * Auto-detects palette format by filename extension or content and returns
 * deduplicated lowercase `#rrggbb` colors.
 */
export function parsePaletteFile(filename: string, text: string): string[] {
  const cleanText = stripBom(text);
  const firstNonEmpty =
    cleanText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? '';

  const extMatch = filename.trim().toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';

  const looksLikeGpl = /^gimp\s+palette$/i.test(firstNonEmpty);
  const looksLikeJasc = firstNonEmpty.toUpperCase() === 'JASC-PAL';

  let parsed: string[] = [];

  if (ext === 'gpl') {
    parsed = parseGplPalette(cleanText);
  } else if (ext === 'pal') {
    parsed = parseJascPalPalette(cleanText);
  } else if (ext === 'hex') {
    parsed = parseHexPalette(cleanText);
  }

  if (parsed.length === 0) {
    if (looksLikeGpl) {
      parsed = parseGplPalette(cleanText);
    } else if (looksLikeJasc) {
      parsed = parseJascPalPalette(cleanText);
    } else {
      parsed = parseHexPalette(cleanText);
      if (parsed.length === 0) {
        parsed = parseGplPalette(cleanText);
      }
    }
  }

  return deduplicateColors(parsed);
}

/**
 * Exports colors as a GIMP Palette (`.gpl`) text file.
 */
export function exportGplPalette(name: string, colors: string[]): string {
  const safeName = name.replace(/[\r\n]+/g, ' ').trim() || 'Spritarium Palette';
  const validEntries: Array<{ r: number; g: number; b: number; hex: string }> = [];

  for (const color of colors) {
    const rgb = parseHexToRgb(color);
    const hex = normalizeHexColor(color);
    if (!rgb || !hex) continue;
    validEntries.push({ r: rgb[0], g: rgb[1], b: rgb[2], hex });
  }

  const columns = Math.min(16, Math.max(1, validEntries.length));
  const lines = ['GIMP Palette', `Name: ${safeName}`, `Columns: ${columns}`, '#'];

  for (const entry of validEntries) {
    const r = String(entry.r).padStart(3, ' ');
    const g = String(entry.g).padStart(3, ' ');
    const b = String(entry.b).padStart(3, ' ');
    lines.push(`${r} ${g} ${b}\t${entry.hex}`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Exports colors in Lospec `.hex` format (one 6-digit lowercase hex per line).
 */
export function exportHexPalette(colors: string[]): string {
  const lines: string[] = [];
  for (const color of colors) {
    const hex = normalizeHexColor(color);
    if (!hex) continue;
    lines.push(hex.slice(1));
  }
  return lines.length > 0 ? `${lines.join('\n')}\n` : '';
}

const MIN_EXTRACTION_RGB_DIST_SQ = 18 * 18;

/**
 * Extracts up to `maxColors` (default 16) representative opaque colors from an RGBA buffer,
 * ranked by frequency with RGB distance deduplication so near-duplicates don't flood the palette.
 */
export function extractPaletteFromRgba(rgba: Uint8ClampedArray, maxColors = 16): string[] {
  const limit = Math.floor(maxColors);
  if (limit <= 0 || rgba.length < 4) {
    return [];
  }

  const counts = new Map<number, number>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a < 128) continue;
    const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  if (counts.size === 0) {
    return [];
  }

  const sorted = Array.from(counts.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return a[0] - b[0];
  });

  const selectedRgb: Array<[number, number, number]> = [];
  const palette: string[] = [];

  for (const [packed] of sorted) {
    if (palette.length >= limit) break;
    const r = (packed >> 16) & 0xff;
    const g = (packed >> 8) & 0xff;
    const b = packed & 0xff;

    let tooClose = false;
    for (const [sr, sg, sb] of selectedRgb) {
      const dr = r - sr;
      const dg = g - sg;
      const db = b - sb;
      if (dr * dr + dg * dg + db * db < MIN_EXTRACTION_RGB_DIST_SQ) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    selectedRgb.push([r, g, b]);
    palette.push(rgbToHex(r, g, b));
  }

  return palette;
}

const COOL_SHADOW_HUE = 250;
const WARM_HIGHLIGHT_HUE = 55;

/**
 * Generates a classic pixel-art hue-shifted ramp ordered from darkest to lightest,
 * including `baseHex` in the middle:
 * - Darker steps shift hue toward cool blue-violet (~250 deg) with higher saturation.
 * - Lighter steps shift hue toward warm yellow (~55 deg) with adjusted saturation & lightness.
 */
export function generateHueShiftedRamp(
  baseHex: string,
  darkSteps = 3,
  lightSteps = 3
): string[] {
  const safeDark = Number.isFinite(darkSteps) ? Math.max(0, Math.floor(darkSteps)) : 0;
  const safeLight = Number.isFinite(lightSteps) ? Math.max(0, Math.floor(lightSteps)) : 0;

  const normalizedBase = normalizeHexColor(baseHex) ?? '#808080';
  const baseRgb = parseHexToRgb(normalizedBase) ?? [128, 128, 128];
  const [baseH, baseS, baseL] = rgbToHsl(baseRgb[0], baseRgb[1], baseRgb[2]);

  const darkColors: string[] = [];
  const darkFloor = baseL * 0.18;
  const darkHueDelta = shortestHueDelta(baseH, COOL_SHADOW_HUE);

  for (let i = safeDark; i >= 1; i--) {
    const t = i / (safeDark + 1);
    const stepL = baseL === 0 ? 0 : Math.max(0.02, baseL - (baseL - darkFloor) * t);
    const stepH =
      baseS < 0.01 ? COOL_SHADOW_HUE : (baseH + darkHueDelta * 0.45 * t + 360) % 360;
    const stepS =
      baseS < 0.05
        ? Math.min(1, baseS + 0.18 * t)
        : Math.min(1, baseS + (1 - baseS) * 0.3 * t);
    const [r, g, b] = hslToRgb(stepH, stepS, stepL);
    darkColors.push(rgbToHex(r, g, b));
  }

  const lightColors: string[] = [];
  const lightCeil = 1 - (1 - baseL) * 0.12;
  const lightHueDelta = shortestHueDelta(baseH, WARM_HIGHLIGHT_HUE);

  for (let i = 1; i <= safeLight; i++) {
    const t = i / (safeLight + 1);
    const stepL =
      baseL >= 0.98
        ? Math.min(1, baseL + (1 - baseL) * t)
        : Math.min(0.98, baseL + (lightCeil - baseL) * t);
    const stepH =
      baseS < 0.01 ? WARM_HIGHLIGHT_HUE : (baseH + lightHueDelta * 0.45 * t + 360) % 360;
    const stepS =
      baseS < 0.05
        ? Math.min(1, baseS + 0.15 * t)
        : Math.max(0.08, baseS - baseS * 0.22 * t);
    const [r, g, b] = hslToRgb(stepH, stepS, stepL);
    lightColors.push(rgbToHex(r, g, b));
  }

  return [...darkColors, normalizedBase, ...lightColors];
}
