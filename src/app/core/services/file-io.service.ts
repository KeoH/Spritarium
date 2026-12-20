import { Injectable } from '@angular/core';
import {
  BlendMode,
  ColorMode,
  ComponentFrame,
  ComponentInstance,
  ComponentMaster,
  ExportOptions,
  Frame,
  Layer,
  LayerType,
  MetadataBox,
  MetadataSocket,
  NineSlice,
  Point,
  SpriteProject,
  TiledMode,
} from '../models/project.models';
import { compositeFrameAdvanced } from '../utils/advanced-pixel-algorithms';
import { encodeAnimatedGif } from '../utils/gif-encoder';
import {
  exportGplPalette,
  exportHexPalette,
  extractPaletteFromRgba,
  parsePaletteFile,
} from '../utils/palette-io';

export interface SaveProjectResult {
  saved: boolean;
  filePath?: string;
}

export interface OpenedProjectResult {
  project: SpriteProject;
  filePath?: string;
}

export interface BuildSpriteSheetOverride {
  frameIndices?: number[];
  onlyLayerId?: string;
  imageName?: string;
}

interface SerializedComponentFrame {
  id: string;
  durationMs: number;
  pixelsB64: string;
}

interface SerializedComponent {
  id: string;
  name: string;
  width: number;
  height: number;
  createdAt: number;
  pixelsB64: string;
  framesB64?: SerializedComponentFrame[];
  folder?: string;
  tags?: string[];
}

interface SerializedFrame {
  id: string;
  durationMs: number;
  instances: ComponentInstance[];
  celsB64: Record<string, string>;
  celLinks?: Record<string, string>;
  hitboxes?: MetadataBox[];
  hurtboxes?: MetadataBox[];
  sockets?: MetadataSocket[];
}

interface SerializedProjectPayload {
  format: 'spritarium-project';
  version: 1 | 2;
  id: string;
  name: string;
  width: number;
  height: number;
  layers: Layer[];
  tags: SpriteProject['tags'];
  references: SpriteProject['references'];
  palette: string[];
  colorMode?: ColorMode;
  tiledMode?: TiledMode;
  pivot?: Point | null;
  slices?: NineSlice[];
  components: SerializedComponent[];
  frames: SerializedFrame[];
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

function sanitizeName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'untitled';
}

function joinExportPath(dir: string, filename: string): string {
  return `${dir.replace(/[\\/]+$/, '')}/${filename}`;
}

@Injectable({ providedIn: 'root' })
export class FileIoService {
  serializeProject(proj: SpriteProject): string {
    const payload: SerializedProjectPayload = {
      format: 'spritarium-project',
      version: 2,
      id: proj.id,
      name: proj.name,
      width: proj.width,
      height: proj.height,
      colorMode: proj.colorMode ?? 'rgba',
      tiledMode: proj.tiledMode ?? 'none',
      pivot: proj.pivot ? { x: proj.pivot.x, y: proj.pivot.y } : null,
      slices: (proj.slices ?? []).map((s) => ({ ...s })),
      layers: proj.layers.map((l) => ({
        id: l.id,
        name: l.name,
        visible: l.visible,
        locked: l.locked,
        alphaLock: l.alphaLock,
        opacity: l.opacity,
        type: l.type ?? 'pixel',
        parentId: l.parentId ?? null,
        collapsed: l.collapsed ?? false,
        blendMode: l.blendMode ?? 'normal',
        clippingMask: l.clippingMask ?? false,
      })),
      tags: proj.tags.map((t) => ({ ...t })),
      references: proj.references.map((r) => ({ ...r })),
      palette: [...proj.palette],
      components: proj.components.map((c) => {
        const framesB64: SerializedComponentFrame[] =
          c.frames && c.frames.length > 0
            ? c.frames.map((cf) => ({
                id: cf.id,
                durationMs: cf.durationMs,
                pixelsB64: uint8ToBase64(cf.pixels),
              }))
            : [
                {
                  id: `${c.id}_f0`,
                  durationMs: 120,
                  pixelsB64: uint8ToBase64(c.pixels),
                },
              ];

        const serialized: SerializedComponent = {
          id: c.id,
          name: c.name,
          width: c.width,
          height: c.height,
          createdAt: c.createdAt,
          pixelsB64: framesB64[0].pixelsB64,
          framesB64,
        };
        if (c.folder !== undefined) serialized.folder = c.folder;
        if (c.tags !== undefined) serialized.tags = [...c.tags];
        return serialized;
      }),
      frames: proj.frames.map((f) => {
        const celsB64: Record<string, string> = {};
        for (const [lid, buf] of Object.entries(f.cels)) {
          celsB64[lid] = uint8ToBase64(buf);
        }
        const serializedFrame: SerializedFrame = {
          id: f.id,
          durationMs: f.durationMs,
          instances: f.instances.map((inst) => ({
            id: inst.id,
            componentId: inst.componentId,
            layerId: inst.layerId,
            x: inst.x,
            y: inst.y,
            flipX: inst.flipX,
            flipY: inst.flipY,
            opacity: inst.opacity,
            ...(inst.frameOffset !== undefined ? { frameOffset: inst.frameOffset } : {}),
            ...(inst.animated !== undefined ? { animated: inst.animated } : {}),
          })),
          celsB64,
          hitboxes: (f.hitboxes ?? []).map((b) => ({ ...b })),
          hurtboxes: (f.hurtboxes ?? []).map((b) => ({ ...b })),
          sockets: (f.sockets ?? []).map((s) => ({ ...s })),
        };
        if (f.celLinks && Object.keys(f.celLinks).length > 0) {
          serializedFrame.celLinks = { ...f.celLinks };
        }
        return serializedFrame;
      }),
    };
    return JSON.stringify(payload);
  }

  deserializeProject(raw: string): SpriteProject {
    const data = JSON.parse(raw) as Partial<SerializedProjectPayload>;
    if (data.format !== 'spritarium-project') {
      throw new Error('El archivo no es un proyecto válido de Spritarium.');
    }
    if (data.version !== undefined && data.version !== 1 && data.version !== 2) {
      throw new Error(`Versión de proyecto no soportada: ${String(data.version)}.`);
    }

    const layers: Layer[] = (data.layers ?? []).map((l) => ({
      id: l.id,
      name: l.name,
      visible: l.visible,
      locked: l.locked,
      alphaLock: l.alphaLock,
      opacity: l.opacity,
      type: (l.type ?? 'pixel') as LayerType,
      parentId: l.parentId ?? null,
      collapsed: l.collapsed ?? false,
      blendMode: (l.blendMode ?? 'normal') as BlendMode,
      clippingMask: l.clippingMask ?? false,
    }));

    const components: ComponentMaster[] = (data.components ?? []).map((c) => {
      let frames: ComponentFrame[];
      let pixels: Uint8ClampedArray;

      if (c.framesB64 && c.framesB64.length > 0) {
        frames = c.framesB64.map((cf) => ({
          id: cf.id,
          durationMs: cf.durationMs,
          pixels: base64ToUint8Clamped(cf.pixelsB64),
        }));
        pixels = c.pixelsB64
          ? base64ToUint8Clamped(c.pixelsB64)
          : new Uint8ClampedArray(frames[0].pixels);
      } else {
        pixels = base64ToUint8Clamped(c.pixelsB64);
        frames = [
          {
            id: `${c.id}_f0`,
            durationMs: 120,
            pixels: new Uint8ClampedArray(pixels),
          },
        ];
      }

      const master: ComponentMaster = {
        id: c.id,
        name: c.name,
        width: c.width,
        height: c.height,
        createdAt: c.createdAt,
        pixels,
        frames,
      };
      if (c.folder !== undefined) master.folder = c.folder;
      if (c.tags !== undefined) master.tags = [...c.tags];
      return master;
    });

    const frames: Frame[] = (data.frames ?? []).map((f) => {
      const cels: Record<string, Uint8ClampedArray> = {};
      for (const [lid, b64] of Object.entries(f.celsB64 ?? {})) {
        cels[lid] = base64ToUint8Clamped(b64);
      }
      const frame: Frame = {
        id: f.id,
        durationMs: f.durationMs,
        instances: (f.instances ?? []).map((inst) => ({
          id: inst.id,
          componentId: inst.componentId,
          layerId: inst.layerId,
          x: inst.x,
          y: inst.y,
          flipX: inst.flipX,
          flipY: inst.flipY,
          opacity: inst.opacity,
          ...(inst.frameOffset !== undefined ? { frameOffset: inst.frameOffset } : {}),
          ...(inst.animated !== undefined ? { animated: inst.animated } : {}),
        })),
        cels,
        hitboxes: (f.hitboxes ?? []).map((b) => ({ ...b })),
        hurtboxes: (f.hurtboxes ?? []).map((b) => ({ ...b })),
        sockets: (f.sockets ?? []).map((s) => ({ ...s })),
      };
      if (f.celLinks && Object.keys(f.celLinks).length > 0) {
        frame.celLinks = { ...f.celLinks };
      }
      return frame;
    });

    return {
      id: data.id!,
      name: data.name!,
      width: data.width!,
      height: data.height!,
      layers,
      tags: (data.tags ?? []).map((t) => ({ ...t })),
      references: (data.references ?? []).map((r) => ({ ...r })),
      palette: [...(data.palette ?? [])],
      colorMode: data.colorMode ?? 'rgba',
      tiledMode: data.tiledMode ?? 'none',
      pivot: data.pivot ? { x: data.pivot.x, y: data.pivot.y } : null,
      slices: (data.slices ?? []).map((s) => ({ ...s })),
      components,
      frames,
    };
  }

  async saveProjectFile(
    proj: SpriteProject,
    options?: { existingPath?: string | null; saveAs?: boolean }
  ): Promise<SaveProjectResult> {
    const json = this.serializeProject(proj);
    const defaultName = `${proj.name}.spritarium.json`;

    if (isTauriRuntime()) {
      if (!options?.saveAs && options?.existingPath) {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('write_project_file', { path: options.existingPath, content: json });
        return { saved: true, filePath: options.existingPath };
      }

      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');
      const path = await save({
        defaultPath: options?.existingPath || defaultName,
        filters: [{ name: 'Proyecto Spritarium', extensions: ['json'] }],
      });
      if (!path) return { saved: false };
      await writeTextFile(path, json);
      return { saved: true, filePath: path };
    }

    triggerBrowserDownload(new Blob([json], { type: 'application/json' }), defaultName);
    return { saved: true };
  }

  async openProjectFile(): Promise<OpenedProjectResult | null> {
    if (isTauriRuntime()) {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const { readTextFile } = await import('@tauri-apps/plugin-fs');
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Proyecto Spritarium', extensions: ['json'] }],
      });
      if (!selected || Array.isArray(selected)) return null;
      const content = await readTextFile(selected);
      return {
        project: this.deserializeProject(content),
        filePath: selected,
      };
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
          resolve({ project: this.deserializeProject(text) });
        } catch {
          resolve(null);
        }
      };
      input.click();
    });
  }

  async openProjectFromPath(filePath: string): Promise<SpriteProject> {
    if (!isTauriRuntime()) {
      throw new Error('La lectura directa desde disco solo está disponible en la aplicación de escritorio.');
    }
    const { invoke } = await import('@tauri-apps/api/core');
    const content = await invoke<string>('read_project_file', { path: filePath });
    return this.deserializeProject(content);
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

  async pickPaletteFile(): Promise<{ filename: string; colors: string[] } | null> {
    if (isTauriRuntime()) {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const { readTextFile } = await import('@tauri-apps/plugin-fs');
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Paletas (.gpl, .pal, .hex, .txt)', extensions: ['gpl', 'pal', 'hex', 'txt'] }],
      });
      if (!selected || Array.isArray(selected)) return null;
      const text = await readTextFile(selected);
      const filename = selected.split(/[\\/]/).pop() ?? selected;
      const colors = parsePaletteFile(filename, text);
      return { filename, colors };
    }

    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.gpl,.pal,.hex,.txt,text/plain';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        try {
          const text = await file.text();
          const colors = parsePaletteFile(file.name, text);
          resolve({ filename: file.name, colors });
        } catch {
          resolve(null);
        }
      };
      input.click();
    });
  }

  async pickImageAndExtractPalette(
    maxColors = 16
  ): Promise<{ name: string; colors: string[] } | null> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/webp';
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
            const maxDim = 512;
            const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
            const w = Math.max(1, Math.round(img.naturalWidth * scale));
            const h = Math.max(1, Math.round(img.naturalHeight * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(null);
              return;
            }
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(img, 0, 0, w, h);
            const imageData = ctx.getImageData(0, 0, w, h);
            const colors = extractPaletteFromRgba(imageData.data, maxColors);
            resolve({
              name: file.name.replace(/\.[^.]+$/, ''),
              colors,
            });
          };
          img.onerror = () => resolve(null);
          img.src = dataUrl;
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      };
      input.click();
    });
  }

  async exportPaletteFile(
    name: string,
    colors: string[],
    format: 'gpl' | 'hex'
  ): Promise<boolean> {
    const safeBase = sanitizeName(name);
    if (format === 'gpl') {
      const content = exportGplPalette(name, colors);
      return this.saveTextFile(content, `${safeBase}.gpl`, 'GIMP Palette', ['gpl'], 'text/plain');
    }
    const content = exportHexPalette(colors);
    return this.saveTextFile(content, `${safeBase}.hex`, 'HEX Palette', ['hex'], 'text/plain');
  }

  buildSpriteSheet(
    proj: SpriteProject,
    options: ExportOptions,
    override?: BuildSpriteSheetOverride
  ): { canvas: HTMLCanvasElement; metadata: object } {
    const tag = !override?.frameIndices && options.tagId
      ? proj.tags.find((t) => t.id === options.tagId) ?? null
      : null;

    let frameIndices: number[];
    if (override?.frameIndices) {
      frameIndices = override.frameIndices.filter(
        (idx) => idx >= 0 && idx < proj.frames.length
      );
    } else {
      const startIdx = tag ? tag.fromFrame : 0;
      const endIdx = tag ? Math.min(tag.toFrame, proj.frames.length - 1) : proj.frames.length - 1;
      frameIndices = [];
      for (let i = startIdx; i <= endIdx; i++) frameIndices.push(i);
    }

    const scale = options.scale;
    const fw = proj.width * scale;
    const fh = proj.height * scale;
    const pad = Math.max(0, options.padding);

    let cols = Math.max(1, frameIndices.length);
    let rows = 1;
    if (options.layout === 'vertical') {
      cols = 1;
      rows = Math.max(1, frameIndices.length);
    } else if (options.layout === 'grid') {
      cols = Math.max(1, Math.ceil(Math.sqrt(frameIndices.length)));
      rows = Math.max(1, Math.ceil(frameIndices.length / cols));
    }

    const sheetW = frameIndices.length > 0 ? cols * fw + (cols + 1) * pad : 1;
    const sheetH = frameIndices.length > 0 ? rows * fh + (rows + 1) * pad : 1;

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, sheetW);
    canvas.height = Math.max(1, sheetH);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
    }

    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = proj.width;
    tempCanvas.height = proj.height;
    const tempCtx = tempCanvas.getContext('2d');

    const includeMetadata = options.includeMetadata !== false;
    const framesMeta: Record<string, unknown> = {};

    frameIndices.forEach((fIdx, i) => {
      const frame = proj.frames[fIdx];
      const composed = compositeFrameAdvanced(
        frame,
        proj.layers,
        proj.components,
        proj.width,
        proj.height,
        {
          frameIndex: fIdx,
          onlyLayerId: override?.onlyLayerId,
        }
      );

      const col = i % cols;
      const row = Math.floor(i / cols);
      const dx = pad + col * (fw + pad);
      const dy = pad + row * (fh + pad);

      if (ctx && tempCtx && typeof ImageData !== 'undefined') {
        tempCtx.putImageData(
          new ImageData(new Uint8ClampedArray(composed), proj.width, proj.height),
          0,
          0
        );
        ctx.drawImage(tempCanvas, 0, 0, proj.width, proj.height, dx, dy, fw, fh);
      }

      const frameEntry: Record<string, unknown> = {
        frame: { x: dx, y: dy, w: fw, h: fh },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
        sourceSize: { w: fw, h: fh },
        duration: frame.durationMs,
      };

      if (includeMetadata) {
        frameEntry['hitboxes'] = (frame.hitboxes ?? []).map((b) => ({
          id: b.id,
          name: b.name,
          kind: b.kind,
          x: b.x * scale,
          y: b.y * scale,
          w: b.w * scale,
          h: b.h * scale,
          ...(b.color ? { color: b.color } : {}),
        }));
        frameEntry['hurtboxes'] = (frame.hurtboxes ?? []).map((b) => ({
          id: b.id,
          name: b.name,
          kind: b.kind,
          x: b.x * scale,
          y: b.y * scale,
          w: b.w * scale,
          h: b.h * scale,
          ...(b.color ? { color: b.color } : {}),
        }));
        frameEntry['sockets'] = (frame.sockets ?? []).map((s) => ({
          id: s.id,
          name: s.name,
          x: s.x * scale,
          y: s.y * scale,
          ...(s.color ? { color: s.color } : {}),
        }));
      }

      framesMeta[`${proj.name}_${fIdx}`] = frameEntry;
    });

    const minIncludedIdx = frameIndices.length > 0 ? frameIndices[0] : 0;
    const maxIncludedIdx = frameIndices.length > 0 ? frameIndices[frameIndices.length - 1] : -1;

    const frameTags = proj.tags
      .filter((t) => {
        if (tag) return t.id === tag.id;
        if (override?.frameIndices) {
          return t.fromFrame >= minIncludedIdx && t.toFrame <= maxIncludedIdx;
        }
        return true;
      })
      .map((t) => ({
        name: t.name,
        from: t.fromFrame - minIncludedIdx,
        to: t.toFrame - minIncludedIdx,
        direction: 'forward',
        color: t.color,
      }));

    const metaObj: Record<string, unknown> = {
      app: 'Spritarium',
      version: '0.2.0',
      image: override?.imageName ?? `${proj.name}_sheet.png`,
      format: 'RGBA8888',
      size: { w: sheetW, h: sheetH },
      scale: String(scale),
      frameTags,
    };

    if (includeMetadata) {
      if (proj.pivot) {
        metaObj['pivot'] = {
          x: proj.pivot.x * scale,
          y: proj.pivot.y * scale,
        };
      }
      metaObj['slices'] = (proj.slices ?? []).map((sl) => ({
        id: sl.id,
        name: sl.name,
        x: sl.x * scale,
        y: sl.y * scale,
        w: sl.w * scale,
        h: sl.h * scale,
        left: sl.left * scale,
        right: sl.right * scale,
        top: sl.top * scale,
        bottom: sl.bottom * scale,
      }));
    }

    const metadata = {
      frames: framesMeta,
      meta: metaObj,
    };

    return { canvas, metadata };
  }

  async exportAsset(
    proj: SpriteProject,
    activeFrameIndex: number,
    options: ExportOptions
  ): Promise<boolean> {
    if (options.format === 'png') {
      const pngBytes = await this.renderFrameToPngBytes(proj, activeFrameIndex, options.scale);
      return this.saveBinaryFile(
        pngBytes,
        `${proj.name}_frame${activeFrameIndex + 1}.png`,
        'PNG Image',
        ['png']
      );
    }

    const doSplitByTag =
      Boolean(options.splitByTag) &&
      proj.tags.length > 0 &&
      (options.format === 'spritesheet' ||
        options.format === 'gif' ||
        options.format === 'png-sequence');

    const doSplitByLayer =
      Boolean(options.splitByLayer) &&
      (options.format === 'spritesheet' || options.format === 'png-sequence');

    const isMultiFileExport =
      options.format === 'png-sequence' || doSplitByTag || doSplitByLayer;

    if (!isMultiFileExport) {
      if (options.format === 'spritesheet') {
        const baseName = `${proj.name}_sheet`;
        const { canvas, metadata } = this.buildSpriteSheet(proj, options, {
          imageName: `${baseName}.png`,
        });
        const pngBytes = await this.canvasToPngBytes(canvas);
        const savedPng = await this.saveBinaryFile(pngBytes, `${baseName}.png`, 'PNG Image', ['png']);
        if (!savedPng) return false;
        if (options.includeJson) {
          const jsonStr = JSON.stringify(metadata, null, 2);
          await this.saveTextFile(jsonStr, `${baseName}.json`, 'Sprite Sheet JSON', ['json']);
        }
        return true;
      }

      // Single GIF
      const tag = options.tagId ? proj.tags.find((t) => t.id === options.tagId) : null;
      const frameIndices = this.getRangeIndices(
        tag ? tag.fromFrame : 0,
        tag ? Math.min(tag.toFrame, proj.frames.length - 1) : proj.frames.length - 1
      );
      const gifBytes = this.encodeGifForFrames(proj, frameIndices, options.scale);
      const suffix = tag ? `_${sanitizeName(tag.name)}` : '';
      return this.saveBinaryFile(gifBytes, `${proj.name}${suffix}.gif`, 'GIF Animado', ['gif']);
    }

    // Batch / multi-file export (png-sequence, splitByTag, and/or splitByLayer)
    const tagSlices: Array<{ suffix: string; frameIndices: number[] }> = doSplitByTag
      ? proj.tags.map((t) => ({
          suffix: `_${sanitizeName(t.name)}`,
          frameIndices: this.getRangeIndices(
            t.fromFrame,
            Math.min(t.toFrame, proj.frames.length - 1)
          ),
        }))
      : (() => {
          const tag = options.tagId ? proj.tags.find((t) => t.id === options.tagId) : null;
          return [
            {
              suffix: tag ? `_${sanitizeName(tag.name)}` : '',
              frameIndices: this.getRangeIndices(
                tag ? tag.fromFrame : 0,
                tag ? Math.min(tag.toFrame, proj.frames.length - 1) : proj.frames.length - 1
              ),
            },
          ];
        })();

    const isLayerEffectivelyVisible = (layer: Layer): boolean => {
      if (!layer.visible) return false;
      const seen = new Set<string>([layer.id]);
      let parentId = layer.parentId;
      while (parentId) {
        if (seen.has(parentId)) break;
        seen.add(parentId);
        const parent = proj.layers.find((candidate) => candidate.id === parentId);
        if (!parent) break;
        if (!parent.visible) return false;
        parentId = parent.parentId;
      }
      return true;
    };

    const layerSlices: Array<{ suffix: string; onlyLayerId?: string }> = doSplitByLayer
      ? proj.layers
          .filter((l) => isLayerEffectivelyVisible(l) && (l.type ?? 'pixel') === 'pixel')
          .map((l) => ({
            suffix: `_${sanitizeName(l.name)}`,
            onlyLayerId: l.id,
          }))
      : [{ suffix: '', onlyLayerId: undefined }];

    if (layerSlices.length === 0) {
      return false;
    }

    let targetDir: string | null = null;
    if (isTauriRuntime()) {
      targetDir = await this.pickExportDirectory();
      if (!targetDir) return false;
    }

    const baseProjectName = sanitizeName(proj.name);

    for (const tagSlice of tagSlices) {
      if (tagSlice.frameIndices.length === 0) continue;

      for (const layerSlice of layerSlices) {
        const stem = `${baseProjectName}${tagSlice.suffix}${layerSlice.suffix}`;

        if (options.format === 'spritesheet') {
          const pngName = `${stem}_sheet.png`;
          const { canvas, metadata } = this.buildSpriteSheet(proj, options, {
            frameIndices: tagSlice.frameIndices,
            onlyLayerId: layerSlice.onlyLayerId,
            imageName: pngName,
          });
          const pngBytes = await this.canvasToPngBytes(canvas);
          await this.writeBatchBinary(targetDir, pngName, pngBytes, 'image/png');
          if (options.includeJson) {
            const jsonStr = JSON.stringify(metadata, null, 2);
            await this.writeBatchText(targetDir, `${stem}_sheet.json`, jsonStr, 'application/json');
          }
        } else if (options.format === 'gif') {
          const gifBytes = this.encodeGifForFrames(
            proj,
            tagSlice.frameIndices,
            options.scale,
            layerSlice.onlyLayerId
          );
          await this.writeBatchBinary(targetDir, `${stem}.gif`, gifBytes, 'image/gif');
        } else if (options.format === 'png-sequence') {
          for (let i = 0; i < tagSlice.frameIndices.length; i++) {
            const fIdx = tagSlice.frameIndices[i];
            const num = String(i + 1).padStart(3, '0');
            const pngBytes = await this.renderFrameToPngBytes(
              proj,
              fIdx,
              options.scale,
              layerSlice.onlyLayerId
            );
            await this.writeBatchBinary(targetDir, `${stem}_${num}.png`, pngBytes, 'image/png');
          }
        }
      }
    }

    return true;
  }

  private getRangeIndices(startIdx: number, endIdx: number): number[] {
    const out: number[] = [];
    const safeStart = Math.max(0, startIdx);
    for (let i = safeStart; i <= endIdx; i++) {
      out.push(i);
    }
    return out;
  }

  private encodeGifForFrames(
    proj: SpriteProject,
    frameIndices: number[],
    scale: number,
    onlyLayerId?: string
  ): Uint8Array {
    const inputs = frameIndices.map((fIdx) => {
      const frame = proj.frames[fIdx];
      const composed = compositeFrameAdvanced(
        frame,
        proj.layers,
        proj.components,
        proj.width,
        proj.height,
        { frameIndex: fIdx, onlyLayerId }
      );
      return { pixels: composed, delayMs: frame.durationMs };
    });
    return encodeAnimatedGif(inputs, proj.width, proj.height, scale);
  }

  private async renderFrameToPngBytes(
    proj: SpriteProject,
    frameIndex: number,
    scale: number,
    onlyLayerId?: string
  ): Promise<Uint8Array> {
    const frame = proj.frames[frameIndex];
    const composed = compositeFrameAdvanced(
      frame,
      proj.layers,
      proj.components,
      proj.width,
      proj.height,
      { frameIndex, onlyLayerId }
    );

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = proj.width;
    srcCanvas.height = proj.height;
    const srcCtx = srcCanvas.getContext('2d');
    if (srcCtx && typeof ImageData !== 'undefined') {
      srcCtx.putImageData(
        new ImageData(new Uint8ClampedArray(composed), proj.width, proj.height),
        0,
        0
      );
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = proj.width * scale;
    outCanvas.height = proj.height * scale;
    const outCtx = outCanvas.getContext('2d');
    if (outCtx) {
      outCtx.imageSmoothingEnabled = false;
      outCtx.drawImage(srcCanvas, 0, 0, outCanvas.width, outCanvas.height);
    }

    return this.canvasToPngBytes(outCanvas);
  }

  private async pickExportDirectory(): Promise<string | null> {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      directory: true,
      multiple: false,
    });
    if (!selected || Array.isArray(selected)) return null;
    return selected;
  }

  private async writeBatchBinary(
    targetDir: string | null,
    filename: string,
    bytes: Uint8Array,
    mime: string
  ): Promise<void> {
    if (isTauriRuntime() && targetDir) {
      const { writeFile } = await import('@tauri-apps/plugin-fs');
      await writeFile(joinExportPath(targetDir, filename), bytes);
      return;
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    triggerBrowserDownload(new Blob([copy], { type: mime }), filename);
  }

  private async writeBatchText(
    targetDir: string | null,
    filename: string,
    text: string,
    mime: string
  ): Promise<void> {
    if (isTauriRuntime() && targetDir) {
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');
      await writeTextFile(joinExportPath(targetDir, filename), text);
      return;
    }
    triggerBrowserDownload(new Blob([text], { type: mime }), filename);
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
    extensions: string[],
    mime = 'application/json'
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

    triggerBrowserDownload(new Blob([text], { type: mime }), defaultName);
    return true;
  }
}
