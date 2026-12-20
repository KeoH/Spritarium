import { Injectable } from '@angular/core';
import {
  ComponentMaster,
  ExportOptions,
  Frame,
  SpriteProject,
} from '../models/project.models';
import { encodeAnimatedGif } from '../utils/gif-encoder';
import { compositeFrame } from '../utils/pixel-algorithms';

interface SerializedProjectV1 {
  format: 'spritarium-project';
  version: 1;
  id: string;
  name: string;
  width: number;
  height: number;
  layers: SpriteProject['layers'];
  tags: SpriteProject['tags'];
  references: SpriteProject['references'];
  palette: string[];
  components: Array<Omit<ComponentMaster, 'pixels'> & { pixelsB64: string }>;
  frames: Array<Omit<Frame, 'cels'> & { celsB64: Record<string, string> }>;
}

function uint8ToBase64(bytes: Uint8Array | Uint8ClampedArray): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8Clamped(b64: string): Uint8ClampedArray {
  const binary = atob(b64);
  const out = new Uint8ClampedArray(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

@Injectable({ providedIn: 'root' })
export class FileIoService {
  serializeProject(proj: SpriteProject): string {
    const payload: SerializedProjectV1 = {
      format: 'spritarium-project',
      version: 1,
      id: proj.id,
      name: proj.name,
      width: proj.width,
      height: proj.height,
      layers: proj.layers,
      tags: proj.tags,
      references: proj.references,
      palette: proj.palette,
      components: proj.components.map((c) => ({
        id: c.id,
        name: c.name,
        width: c.width,
        height: c.height,
        createdAt: c.createdAt,
        pixelsB64: uint8ToBase64(c.pixels),
      })),
      frames: proj.frames.map((f) => {
        const celsB64: Record<string, string> = {};
        for (const [lid, buf] of Object.entries(f.cels)) {
          celsB64[lid] = uint8ToBase64(buf);
        }
        return {
          id: f.id,
          durationMs: f.durationMs,
          instances: f.instances,
          celsB64,
        };
      }),
    };
    return JSON.stringify(payload);
  }

  deserializeProject(raw: string): SpriteProject {
    const data = JSON.parse(raw) as SerializedProjectV1;
    if (data.format !== 'spritarium-project') {
      throw new Error('El archivo no es un proyecto válido de Spritarium.');
    }
    return {
      id: data.id,
      name: data.name,
      width: data.width,
      height: data.height,
      layers: data.layers,
      tags: data.tags ?? [],
      references: data.references ?? [],
      palette: data.palette ?? [],
      components: (data.components ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        width: c.width,
        height: c.height,
        createdAt: c.createdAt,
        pixels: base64ToUint8Clamped(c.pixelsB64),
      })),
      frames: data.frames.map((f) => {
        const cels: Record<string, Uint8ClampedArray> = {};
        for (const [lid, b64] of Object.entries(f.celsB64)) {
          cels[lid] = base64ToUint8Clamped(b64);
        }
        return {
          id: f.id,
          durationMs: f.durationMs,
          instances: f.instances ?? [],
          cels,
        };
      }),
    };
  }

  async saveProjectFile(proj: SpriteProject): Promise<boolean> {
    const json = this.serializeProject(proj);
    const defaultName = `${proj.name}.spritarium.json`;

    if (isTauriRuntime()) {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');
      const path = await save({
        defaultPath: defaultName,
        filters: [{ name: 'Proyecto Spritarium', extensions: ['json'] }],
      });
      if (!path) return false;
      await writeTextFile(path, json);
      return true;
    }

    triggerBrowserDownload(new Blob([json], { type: 'application/json' }), defaultName);
    return true;
  }

  async openProjectFile(): Promise<SpriteProject | null> {
    if (isTauriRuntime()) {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const { readTextFile } = await import('@tauri-apps/plugin-fs');
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Proyecto Spritarium', extensions: ['json'] }],
      });
      if (!selected || Array.isArray(selected)) return null;
      const content = await readTextFile(selected);
      return this.deserializeProject(content);
    }

    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        try {
          const text = await file.text();
          resolve(this.deserializeProject(text));
        } catch {
          resolve(null);
        }
      };
      input.click();
    });
  }

  async pickReferenceImage(): Promise<{ name: string; dataUrl: string; width: number; height: number } | null> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/webp,image/gif';
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = reader.result as string;
          const img = new Image();
          img.onload = () => {
            resolve({
              name: file.name.replace(/\.[^.]+$/, ''),
              dataUrl,
              width: img.naturalWidth,
              height: img.naturalHeight,
            });
          };
          img.onerror = () => resolve(null);
          img.src = dataUrl;
        };
        reader.readAsDataURL(file);
      };
      input.click();
    });
  }

  buildSpriteSheet(
    proj: SpriteProject,
    options: ExportOptions
  ): { canvas: HTMLCanvasElement; metadata: object } {
    const tag = options.tagId ? proj.tags.find((t) => t.id === options.tagId) : null;
    const startIdx = tag ? tag.fromFrame : 0;
    const endIdx = tag ? Math.min(tag.toFrame, proj.frames.length - 1) : proj.frames.length - 1;
    const frameIndices: number[] = [];
    for (let i = startIdx; i <= endIdx; i++) frameIndices.push(i);

    const fw = proj.width * options.scale;
    const fh = proj.height * options.scale;
    const pad = Math.max(0, options.padding);

    let cols = frameIndices.length;
    let rows = 1;
    if (options.layout === 'vertical') {
      cols = 1;
      rows = frameIndices.length;
    } else if (options.layout === 'grid') {
      cols = Math.ceil(Math.sqrt(frameIndices.length));
      rows = Math.ceil(frameIndices.length / cols);
    }

    const sheetW = cols * fw + (cols + 1) * pad;
    const sheetH = rows * fh + (rows + 1) * pad;

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, sheetW);
    canvas.height = Math.max(1, sheetH);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = proj.width;
    tempCanvas.height = proj.height;
    const tempCtx = tempCanvas.getContext('2d')!;

    const framesMeta: Record<string, unknown> = {};

    frameIndices.forEach((fIdx, i) => {
      const frame = proj.frames[fIdx];
      const composed = compositeFrame(frame, proj.layers, proj.components, proj.width, proj.height);
      tempCtx.putImageData(new ImageData(new Uint8ClampedArray(composed), proj.width, proj.height), 0, 0);

      const col = i % cols;
      const row = Math.floor(i / cols);
      const dx = pad + col * (fw + pad);
      const dy = pad + row * (fh + pad);

      ctx.drawImage(tempCanvas, 0, 0, proj.width, proj.height, dx, dy, fw, fh);

      framesMeta[`${proj.name}_${fIdx}`] = {
        frame: { x: dx, y: dy, w: fw, h: fh },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
        sourceSize: { w: fw, h: fh },
        duration: frame.durationMs,
      };
    });

    const metadata = {
      frames: framesMeta,
      meta: {
        app: 'Spritarium',
        version: '0.1.0',
        image: `${proj.name}_sheet.png`,
        format: 'RGBA8888',
        size: { w: sheetW, h: sheetH },
        scale: String(options.scale),
        frameTags: proj.tags
          .filter((t) => !tag || t.id === tag.id)
          .map((t) => ({
            name: t.name,
            from: t.fromFrame - startIdx,
            to: t.toFrame - startIdx,
            direction: 'forward',
            color: t.color,
          })),
      },
    };

    return { canvas, metadata };
  }

  async exportAsset(
    proj: SpriteProject,
    activeFrameIndex: number,
    options: ExportOptions
  ): Promise<boolean> {
    if (options.format === 'spritesheet') {
      const { canvas, metadata } = this.buildSpriteSheet(proj, options);
      const pngBytes = await this.canvasToPngBytes(canvas);
      const baseName = `${proj.name}_sheet`;
      const savedPng = await this.saveBinaryFile(pngBytes, `${baseName}.png`, 'PNG Image', ['png']);
      if (!savedPng) return false;
      if (options.includeJson) {
        const jsonStr = JSON.stringify(metadata, null, 2);
        await this.saveTextFile(jsonStr, `${baseName}.json`, 'Sprite Sheet JSON', ['json']);
      }
      return true;
    }

    if (options.format === 'gif') {
      const tag = options.tagId ? proj.tags.find((t) => t.id === options.tagId) : null;
      const startIdx = tag ? tag.fromFrame : 0;
      const endIdx = tag ? Math.min(tag.toFrame, proj.frames.length - 1) : proj.frames.length - 1;
      const inputs = [];
      for (let i = startIdx; i <= endIdx; i++) {
        const frame = proj.frames[i];
        const composed = compositeFrame(frame, proj.layers, proj.components, proj.width, proj.height);
        inputs.push({ pixels: composed, delayMs: frame.durationMs });
      }
      const gifBytes = encodeAnimatedGif(inputs, proj.width, proj.height, options.scale);
      const suffix = tag ? `_${tag.name}` : '';
      return this.saveBinaryFile(gifBytes, `${proj.name}${suffix}.gif`, 'GIF Animado', ['gif']);
    }

    // Single PNG of active frame
    const frame = proj.frames[activeFrameIndex];
    const composed = compositeFrame(frame, proj.layers, proj.components, proj.width, proj.height);
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = proj.width;
    srcCanvas.height = proj.height;
    srcCanvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(composed), proj.width, proj.height), 0, 0);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = proj.width * options.scale;
    outCanvas.height = proj.height * options.scale;
    const outCtx = outCanvas.getContext('2d')!;
    outCtx.imageSmoothingEnabled = false;
    outCtx.drawImage(srcCanvas, 0, 0, outCanvas.width, outCanvas.height);

    const pngBytes = await this.canvasToPngBytes(outCanvas);
    return this.saveBinaryFile(
      pngBytes,
      `${proj.name}_frame${activeFrameIndex + 1}.png`,
      'PNG Image',
      ['png']
    );
  }

  private async canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png');
    });
    return new Uint8Array(await blob.arrayBuffer());
  }

  private async saveBinaryFile(
    bytes: Uint8Array,
    defaultName: string,
    filterName: string,
    extensions: string[]
  ): Promise<boolean> {
    if (isTauriRuntime()) {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeFile } = await import('@tauri-apps/plugin-fs');
      const path = await save({
        defaultPath: defaultName,
        filters: [{ name: filterName, extensions }],
      });
      if (!path) return false;
      await writeFile(path, bytes);
      return true;
    }

    const mime = extensions[0] === 'gif' ? 'image/gif' : 'image/png';
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    triggerBrowserDownload(new Blob([copy], { type: mime }), defaultName);
    return true;
  }

  private async saveTextFile(
    text: string,
    defaultName: string,
    filterName: string,
    extensions: string[]
  ): Promise<boolean> {
    if (isTauriRuntime()) {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');
      const path = await save({
        defaultPath: defaultName,
        filters: [{ name: filterName, extensions }],
      });
      if (!path) return false;
      await writeTextFile(path, text);
      return true;
    }

    triggerBrowserDownload(new Blob([text], { type: 'application/json' }), defaultName);
    return true;
  }
}
