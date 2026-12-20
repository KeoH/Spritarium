/**
 * Pure TypeScript GIF89a animated encoder tailored for pixel art sprites.
 * Supports crisp transparency, exact color palettes (with graceful quantization > 255 colors),
 * per-frame millisecond delays, infinite looping, and clean integer upscaling.
 */

export interface GifFrameInput {
  pixels: Uint8ClampedArray;
  delayMs: number;
}

class ByteWriter {
  private bytes: number[] = [];

  writeByte(b: number): void {
    this.bytes.push(b & 0xff);
  }

  writeUint16LE(v: number): void {
    this.bytes.push(v & 0xff, (v >> 8) & 0xff);
  }

  writeAscii(str: string): void {
    for (let i = 0; i < str.length; i++) {
      this.bytes.push(str.charCodeAt(i) & 0xff);
    }
  }

  writeBytes(arr: number[] | Uint8Array): void {
    for (let i = 0; i < arr.length; i++) {
      this.bytes.push(arr[i] & 0xff);
    }
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

function upscalePixels(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  scale: number
): Uint8ClampedArray {
  if (scale <= 1) return src;
  const nw = w * scale;
  const nh = h * scale;
  const out = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sIdx = (y * w + x) * 4;
      const r = src[sIdx];
      const g = src[sIdx + 1];
      const b = src[sIdx + 2];
      const a = src[sIdx + 3];
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const dIdx = ((y * scale + sy) * nw + (x * scale + sx)) * 4;
          out[dIdx] = r;
          out[dIdx + 1] = g;
          out[dIdx + 2] = b;
          out[dIdx + 3] = a;
        }
      }
    }
  }
  return out;
}

function quantizeFrame(
  pixels: Uint8ClampedArray,
  pixelCount: number
): { palette: number[]; indices: Uint8Array; transparentIndex: number } {
  // Reserve index 0 for transparency
  const palette: number[] = [0, 0, 0];
  const colorToIndex = new Map<number, number>();
  const indices = new Uint8Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const a = pixels[idx + 3];
    if (a < 128) {
      indices[i] = 0;
      continue;
    }
    const r = pixels[idx];
    const g = pixels[idx + 1];
    const b = pixels[idx + 2];
    const key = (r << 16) | (g << 8) | b;

    let palIdx = colorToIndex.get(key);
    if (palIdx === undefined) {
      if (palette.length / 3 < 256) {
        palIdx = palette.length / 3;
        palette.push(r, g, b);
        colorToIndex.set(key, palIdx);
      } else {
        // Find nearest color in palette[1..255]
        let bestIdx = 1;
        let bestDist = Infinity;
        for (let c = 1; c < 256; c++) {
          const dr = palette[c * 3] - r;
          const dg = palette[c * 3 + 1] - g;
          const db = palette[c * 3 + 2] - b;
          const dist = dr * dr + dg * dg + db * db;
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = c;
          }
        }
        palIdx = bestIdx;
        colorToIndex.set(key, palIdx);
      }
    }
    indices[i] = palIdx;
  }

  return { palette, indices, transparentIndex: 0 };
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): number[] {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map<number, number>();

  const outputBytes: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;

  const emitCode = (code: number) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      outputBytes.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };

  const resetDict = () => {
    dict = new Map<number, number>();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  emitCode(clearCode);
  if (indices.length === 0) {
    emitCode(eoiCode);
  } else {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
      } else {
        emitCode(prefix);
        if (nextCode < 4096) {
          dict.set(key, nextCode++);
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
        } else {
          emitCode(clearCode);
          resetDict();
        }
        prefix = k;
      }
    }
    emitCode(prefix);
    emitCode(eoiCode);
  }

  if (bitCount > 0) {
    outputBytes.push(bitBuffer & 0xff);
  }

  // Pack into GIF sub-blocks (max 255 bytes each)
  const subBlocks: number[] = [];
  let pos = 0;
  while (pos < outputBytes.length) {
    const chunk = Math.min(255, outputBytes.length - pos);
    subBlocks.push(chunk);
    for (let i = 0; i < chunk; i++) {
      subBlocks.push(outputBytes[pos + i]);
    }
    pos += chunk;
  }
  subBlocks.push(0); // Block terminator
  return subBlocks;
}

export function encodeAnimatedGif(
  frames: GifFrameInput[],
  width: number,
  height: number,
  scale = 1
): Uint8Array {
  const outW = width * scale;
  const outH = height * scale;
  const writer = new ByteWriter();

  // Header
  writer.writeAscii('GIF89a');

  // Logical Screen Descriptor (no global color table; each frame carries a local table for max fidelity)
  writer.writeUint16LE(outW);
  writer.writeUint16LE(outH);
  writer.writeByte(0x70); // Color resolution = 8 bit, no GCT
  writer.writeByte(0);    // Background color index
  writer.writeByte(0);    // Pixel aspect ratio

  // NETSCAPE2.0 Application Extension for infinite looping
  writer.writeByte(0x21);
  writer.writeByte(0xff);
  writer.writeByte(0x0b);
  writer.writeAscii('NETSCAPE2.0');
  writer.writeByte(0x03);
  writer.writeByte(0x01);
  writer.writeUint16LE(0); // 0 = loop forever
  writer.writeByte(0x00);

  const pixelCount = outW * outH;

  for (const frame of frames) {
    const scaled = upscalePixels(frame.pixels, width, height, scale);
    const { palette, indices, transparentIndex } = quantizeFrame(scaled, pixelCount);

    const numColors = palette.length / 3;
    let colorBits = 2;
    while ((1 << colorBits) < numColors && colorBits < 8) {
      colorBits++;
    }
    const tableSize = 1 << colorBits;

    // Graphic Control Extension (disposal method 2 = restore to background, transparent flag = 1)
    const delayCs = Math.max(2, Math.round(frame.delayMs / 10));
    writer.writeByte(0x21);
    writer.writeByte(0xf9);
    writer.writeByte(0x04);
    writer.writeByte(0x09); // Disposal = 2 (010 << 2 = 0x08) | transparency flag (0x01)
    writer.writeUint16LE(delayCs);
    writer.writeByte(transparentIndex);
    writer.writeByte(0x00);

    // Image Descriptor
    writer.writeByte(0x2c);
    writer.writeUint16LE(0);
    writer.writeUint16LE(0);
    writer.writeUint16LE(outW);
    writer.writeUint16LE(outH);
    writer.writeByte(0x80 | (colorBits - 1)); // Local color table flag + size

    // Local Color Table
    for (let i = 0; i < tableSize; i++) {
      if (i < numColors) {
        writer.writeByte(palette[i * 3]);
        writer.writeByte(palette[i * 3 + 1]);
        writer.writeByte(palette[i * 3 + 2]);
      } else {
        writer.writeByte(0);
        writer.writeByte(0);
        writer.writeByte(0);
      }
    }

    // LZW Image Data
    const minCodeSize = Math.max(2, colorBits);
    writer.writeByte(minCodeSize);
    writer.writeBytes(lzwEncode(indices, minCodeSize));
  }

  // GIF Trailer
  writer.writeByte(0x3b);
  return writer.toUint8Array();
}
