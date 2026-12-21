import { Injectable } from '@angular/core';
import {
  ANIMATION_COLOR_PALETTE,
  AnimationClip,
  AnimationTag,
  BlendMode,
  ColorMode,
  ComponentFrame,
  ComponentInstance,
  ComponentMaster,
  createId,
  ExportOptions,
  Frame,
  Layer,
  LayerType,
  MetadataBox,
  MetadataSocket,
  NineSlice,
  PlaybackMode,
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

export interface ExportFrameEntry {
  frame: Frame;
  animation: AnimationClip;
  localIndex: number;
  globalIndex: number;
}

export interface ExportFrameTag {
  name: string;
  from: number;
  to: number;
  direction: PlaybackMode;
  color: string;
}

export interface BuildSpriteSheetOverride {
  entries?: ExportFrameEntry[];
  frameTags?: ExportFrameTag[];
  animationId?: string | null;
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

interface SerializedAnimationClip {
  id: string;
  name: string;
  color: string;
  playbackMode?: PlaybackMode;
  frames: SerializedFrame[];
}

interface SerializedProjectPayload {
  format: 'spritarium-project';
  version: 1 | 2 | 3;
  id: string;
  name: string;
  width: number;
  height: number;
  layers: Layer[];
  animations?: SerializedAnimationClip[];
  /** Legacy v1/v2 fields (migrated on load) */
  tags?: AnimationTag[];
  frames?: SerializedFrame[];
  references: SpriteProject['references'];
  palette: string[];
  colorMode?: ColorMode;
  tiledMode?: TiledMode;
  pivot?: Point | null;
  slices?: NineSlice[];
  components: SerializedComponent[];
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

function guessImageMimeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

export interface RenderPngOptions {
  scale?: number;
  onlyLayerId?: string;
  background?: 'transparent' | 'checker' | string;
  includeGrid?: boolean;
  includeMetadata?: boolean;
}

export interface RenderPngResult {
  base64: string;
  width: number;
  height: number;
}

export interface ExportToDiskTarget {
  outputPath?: string;
  outputDir?: string;
}

export interface ExportToDiskResult {
  files: string[];
  metadata?: object;
}

function serializeFrame(f: Frame): SerializedFrame {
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
}

function deserializeFrame(f: SerializedFrame): Frame {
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
}

function cloneFrameWithFreshIds(src: Frame): Frame {
  const cels: Record<string, Uint8ClampedArray> = {};
  for (const [lid, buf] of Object.entries(src.cels)) {
    cels[lid] = new Uint8ClampedArray(buf);
  }
  const cloned: Frame = {
    id: createId('frame'),
    durationMs: src.durationMs,
    cels,
    instances: src.instances.map((i) => ({ ...i, id: createId('inst') })),
    celLinks: {},
    hitboxes: (src.hitboxes ?? []).map((b) => ({ ...b, id: createId('hbox') })),
    hurtboxes: (src.hurtboxes ?? []).map((b) => ({ ...b, id: createId('hbox') })),
    sockets: (src.sockets ?? []).map((s) => ({ ...s, id: createId('sock') })),
  };
  return cloned;
}

function createEmptyFrameForLayers(width: number, height: number, layers: Layer[]): Frame {
  const cels: Record<string, Uint8ClampedArray> = {};
  for (const layer of layers) {
    if ((layer.type ?? 'pixel') !== 'pixel') continue;
    cels[layer.id] = new Uint8ClampedArray(width * height * 4);
  }
  return {
    id: createId('frame'),
    durationMs: 120,
    cels,
    instances: [],
    celLinks: {},
    hitboxes: [],
    hurtboxes: [],
    sockets: [],
  };
}

function normalizePlaybackMode(raw: unknown): PlaybackMode {
  return raw === 'reverse' || raw === 'pingpong' ? raw : 'forward';
}

@Injectable({ providedIn: 'root' })
export class FileIoService {
  serializeProject(proj: SpriteProject): string {
    const payload: SerializedProjectPayload = {
      format: 'spritarium-project',
      version: 3,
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
      animations: proj.animations.map((anim) => ({
        id: anim.id,
        name: anim.name,
        color: anim.color,
        playbackMode: anim.playbackMode,
        frames: anim.frames.map(serializeFrame),
      })),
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
    };
    return JSON.stringify(payload);
  }

  deserializeProject(raw: string): SpriteProject {
    const data = JSON.parse(raw) as Partial<SerializedProjectPayload>;
    if (data.format !== 'spritarium-project') {
      throw new Error('El archivo no es un proyecto válido de Spritarium.');
    }
    if (
      data.version !== undefined &&
      data.version !== 1 &&
      data.version !== 2 &&
      data.version !== 3
    ) {
      throw new Error(`Versión de proyecto no soportada: ${String(data.version)}.`);
    }

    const width = data.width!;
    const height = data.height!;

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

    let animations: AnimationClip[];

    if (Array.isArray(data.animations)) {
      animations = data.animations.map((a, idx) => {
        const animFrames = (a.frames ?? []).map(deserializeFrame);
        if (animFrames.length === 0) {
          animFrames.push(createEmptyFrameForLayers(width, height, layers));
        }
        return {
          id: a.id || createId('anim'),
          name: (a.name ?? '').trim() || `Animación ${idx + 1}`,
          color: a.color || ANIMATION_COLOR_PALETTE[idx % ANIMATION_COLOR_PALETTE.length],
          playbackMode: normalizePlaybackMode(a.playbackMode),
          frames: animFrames,
        };
      });
      if (animations.length === 0) {
        animations = [
          {
            id: createId('anim'),
            name: 'Idle',
            color: ANIMATION_COLOR_PALETTE[0],
            playbackMode: 'forward',
            frames: [createEmptyFrameForLayers(width, height, layers)],
          },
        ];
      }
    } else {
      // Legacy v1 / v2 migration from flat frames[] + tags[]
      const legacyFrames: Frame[] = (data.frames ?? []).map(deserializeFrame);
      if (legacyFrames.length === 0) {
        legacyFrames.push(createEmptyFrameForLayers(width, height, layers));
      }

      const legacyTags = data.tags ?? [];
      if (legacyTags.length === 0) {
        animations = [
          {
            id: createId('anim'),
            name: 'Idle',
            color: ANIMATION_COLOR_PALETTE[0],
            playbackMode: 'forward',
            frames: legacyFrames,
          },
        ];
      } else {
        const sortedTags = [...legacyTags].sort((a, b) => a.fromFrame - b.fromFrame);
        const covered = new Set<number>();
        animations = sortedTags.map((tag, idx) => {
          const from = Math.max(0, Math.min(tag.fromFrame, legacyFrames.length - 1));
          const to = Math.max(from, Math.min(tag.toFrame, legacyFrames.length - 1));
          const clipFrames: Frame[] = [];
          for (let i = from; i <= to; i++) {
            if (covered.has(i)) {
              clipFrames.push(cloneFrameWithFreshIds(legacyFrames[i]));
            } else {
              clipFrames.push(legacyFrames[i]);
              covered.add(i);
            }
          }
          return {
            id: tag.id || createId('anim'),
            name: (tag.name ?? '').trim() || `Animación ${idx + 1}`,
            color: tag.color || ANIMATION_COLOR_PALETTE[idx % ANIMATION_COLOR_PALETTE.length],
            playbackMode: 'forward' as PlaybackMode,
            frames: clipFrames,
          };
        });

        const uncoveredFrames: Frame[] = [];
        for (let i = 0; i < legacyFrames.length; i++) {
          if (!covered.has(i)) {
            uncoveredFrames.push(legacyFrames[i]);
          }
        }
        if (uncoveredFrames.length > 0) {
          animations.push({
            id: createId('anim'),
            name: 'Otros',
            color: '#94a3b8',
            playbackMode: 'forward',
            frames: uncoveredFrames,
          });
        }
      }
    }

    return {
      id: data.id!,
      name: data.name!,
      width,
      height,
      layers,
      animations,
      references: (data.references ?? []).map((r) => ({ ...r })),
      palette: [...(data.palette ?? [])],
      colorMode: data.colorMode ?? 'rgba',
      tiledMode: data.tiledMode ?? 'none',
      pivot: data.pivot ? { x: data.pivot.x, y: data.pivot.y } : null,
      slices: (data.slices ?? []).map((s) => ({ ...s })),
      components,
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
        filters: [{ name: 'Proyecto Spritarium', extensions: ['json', 'spritarium'] }],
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
        filters: [{ name: 'Proyecto Spritarium', extensions: ['spritarium', 'json'] }],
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
      input.accept = '.spritarium,.json,application/json';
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

  async saveProjectToPath(proj: SpriteProject, filePath: string): Promise<void> {
    if (!isTauriRuntime()) {
      throw new Error('Direct disk save is only available in the desktop app.');
    }
    const json = this.serializeProject(proj);
    await this.writeTextFileDirect(filePath, json);
  }

  async readTextFileDirect(filePath: string): Promise<string> {
    if (!isTauriRuntime()) {
      throw new Error('Direct disk read is only available in the desktop app.');
    }
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<string>('read_project_file', { path: filePath });
  }

  async writeTextFileDirect(filePath: string, content: string): Promise<void> {
    if (!isTauriRuntime()) {
      throw new Error('Direct disk write is only available in the desktop app.');
    }
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('write_text_file_direct', { path: filePath, content });
  }

  async readBinaryFileB64(filePath: string): Promise<string> {
    if (!isTauriRuntime()) {
      throw new Error('Direct binary disk read is only available in the desktop app.');
    }
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<string>('read_binary_file_b64', { path: filePath });
  }

  async writeBinaryFileDirect(filePath: string, bytes: Uint8Array): Promise<void> {
    if (!isTauriRuntime()) {
      throw new Error('Direct binary disk write is only available in the desktop app.');
    }
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('write_binary_file_b64', {
      path: filePath,
      dataB64: uint8ToBase64(bytes),
    });
  }

  async exportPaletteToPath(
    name: string,
    colors: string[],
    format: 'gpl' | 'hex',
    filePath: string
  ): Promise<void> {
    const content =
      format === 'gpl' ? exportGplPalette(name, colors) : exportHexPalette(colors);
    await this.writeTextFileDirect(filePath, content);
  }

  async decodeImageDataUrlToRgba(
    dataUrl: string
  ): Promise<{ width: number; height: number; pixels: Uint8ClampedArray }> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const w = Math.max(1, img.naturalWidth);
        const h = Math.max(1, img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not acquire 2D context for image decode.'));
          return;
        }
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h);
        resolve({ width: w, height: h, pixels: new Uint8ClampedArray(data.data) });
      };
      img.onerror = () => reject(new Error('Failed to decode image data URL.'));
      img.src = dataUrl;
    });
  }

  async readImageFromPath(
    filePath: string
  ): Promise<{ name: string; width: number; height: number; pixels: Uint8ClampedArray; dataUrl: string }> {
    const b64 = await this.readBinaryFileB64(filePath);
    const mime = guessImageMimeFromPath(filePath);
    const dataUrl = `data:${mime};base64,${b64}`;
    const decoded = await this.decodeImageDataUrlToRgba(dataUrl);
    const baseName = (filePath.split(/[\\/]/).pop() ?? filePath).replace(/\.[^.]+$/, '');
    return {
      name: baseName || 'image',
      width: decoded.width,
      height: decoded.height,
      pixels: decoded.pixels,
      dataUrl,
    };
  }

  async renderBufferToPngBase64(
    buf: Uint8ClampedArray,
    width: number,
    height: number,
    options?: RenderPngOptions
  ): Promise<RenderPngResult> {
    const scale = Math.max(1, Math.min(32, Math.round(options?.scale ?? 1)));
    const outW = Math.max(1, width * scale);
    const outH = Math.max(1, height * scale);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');

    if (outCtx) {
      outCtx.imageSmoothingEnabled = false;
      const bg = options?.background ?? 'transparent';
      if (bg === 'checker') {
        const tile = Math.max(4, Math.min(16, scale));
        for (let y = 0; y < outH; y += tile) {
          for (let x = 0; x < outW; x += tile) {
            const even = (Math.floor(x / tile) + Math.floor(y / tile)) % 2 === 0;
            outCtx.fillStyle = even ? '#262b38' : '#1b1f2a';
            outCtx.fillRect(x, y, tile, tile);
          }
        }
      } else if (bg && bg !== 'transparent') {
        outCtx.fillStyle = bg;
        outCtx.fillRect(0, 0, outW, outH);
      }

      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = width;
      srcCanvas.height = height;
      const srcCtx = srcCanvas.getContext('2d');
      if (srcCtx && typeof ImageData !== 'undefined') {
        srcCtx.putImageData(
          new ImageData(new Uint8ClampedArray(buf), width, height),
          0,
          0
        );
        outCtx.drawImage(srcCanvas, 0, 0, outW, outH);
      }

      if (options?.includeGrid && scale >= 4) {
        outCtx.strokeStyle = 'rgba(255,255,255,0.14)';
        outCtx.lineWidth = 1;
        outCtx.beginPath();
        for (let x = 1; x < width; x++) {
          const px = x * scale + 0.5;
          outCtx.moveTo(px, 0);
          outCtx.lineTo(px, outH);
        }
        for (let y = 1; y < height; y++) {
          const py = y * scale + 0.5;
          outCtx.moveTo(0, py);
          outCtx.lineTo(outW, py);
        }
        outCtx.stroke();
      }
    }

    const dataUrl = outCanvas.toDataURL('image/png');
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
    return { base64, width: outW, height: outH };
  }

  async renderFrameToPngBase64(
    proj: SpriteProject,
    frameIndex: number,
    options?: RenderPngOptions & { animationId?: string | null }
  ): Promise<RenderPngResult> {
    const anim = this.resolveAnimation(proj, options?.animationId);
    const safeIdx = Math.max(0, Math.min(frameIndex, anim.frames.length - 1));
    const frame = anim.frames[safeIdx];
    const composed = compositeFrameAdvanced(
      frame,
      proj.layers,
      proj.components,
      proj.width,
      proj.height,
      { frameIndex: safeIdx, onlyLayerId: options?.onlyLayerId }
    );

    const scale = Math.max(1, Math.min(32, Math.round(options?.scale ?? 1)));
    const outW = Math.max(1, proj.width * scale);
    const outH = Math.max(1, proj.height * scale);

    if (!options?.includeMetadata) {
      return this.renderBufferToPngBase64(composed, proj.width, proj.height, options);
    }

    const rendered = await this.renderBufferToPngBase64(
      composed,
      proj.width,
      proj.height,
      options
    );
    const overlayCanvas = document.createElement('canvas');
    overlayCanvas.width = outW;
    overlayCanvas.height = outH;
    const ctx = overlayCanvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      const baseCanvas = document.createElement('canvas');
      baseCanvas.width = proj.width;
      baseCanvas.height = proj.height;
      const bCtx = baseCanvas.getContext('2d');
      const bg = options.background ?? 'transparent';
      if (bg === 'checker') {
        const tile = Math.max(4, Math.min(16, scale));
        for (let y = 0; y < outH; y += tile) {
          for (let x = 0; x < outW; x += tile) {
            const even = (Math.floor(x / tile) + Math.floor(y / tile)) % 2 === 0;
            ctx.fillStyle = even ? '#262b38' : '#1b1f2a';
            ctx.fillRect(x, y, tile, tile);
          }
        }
      } else if (bg && bg !== 'transparent') {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, outW, outH);
      }
      if (bCtx && typeof ImageData !== 'undefined') {
        bCtx.putImageData(
          new ImageData(new Uint8ClampedArray(composed), proj.width, proj.height),
          0,
          0
        );
        ctx.drawImage(baseCanvas, 0, 0, outW, outH);
      }
      if (options.includeGrid && scale >= 4) {
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 1; x < proj.width; x++) {
          ctx.moveTo(x * scale + 0.5, 0);
          ctx.lineTo(x * scale + 0.5, outH);
        }
        for (let y = 1; y < proj.height; y++) {
          ctx.moveTo(0, y * scale + 0.5);
          ctx.lineTo(outW, y * scale + 0.5);
        }
        ctx.stroke();
      }
      for (const sl of proj.slices ?? []) {
        ctx.strokeStyle = '#a78bfa';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sl.x * scale, sl.y * scale, sl.w * scale, sl.h * scale);
      }
      for (const hb of frame.hurtboxes ?? []) {
        ctx.fillStyle = 'rgba(56,217,169,0.2)';
        ctx.strokeStyle = hb.color ?? '#38d9a9';
        ctx.lineWidth = 1.5;
        ctx.fillRect(hb.x * scale, hb.y * scale, hb.w * scale, hb.h * scale);
        ctx.strokeRect(hb.x * scale, hb.y * scale, hb.w * scale, hb.h * scale);
      }
      for (const hb of frame.hitboxes ?? []) {
        ctx.fillStyle = 'rgba(255,92,124,0.24)';
        ctx.strokeStyle = hb.color ?? '#ff5c7c';
        ctx.lineWidth = 1.5;
        ctx.fillRect(hb.x * scale, hb.y * scale, hb.w * scale, hb.h * scale);
        ctx.strokeRect(hb.x * scale, hb.y * scale, hb.w * scale, hb.h * scale);
      }
      for (const sock of frame.sockets ?? []) {
        const cx = (sock.x + 0.5) * scale;
        const cy = (sock.y + 0.5) * scale;
        const r = Math.max(4, Math.min(8, scale * 0.45));
        ctx.strokeStyle = sock.color ?? '#ffd166';
        ctx.fillStyle = 'rgba(255,209,102,0.35)';
        ctx.beginPath();
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx + r, cy);
        ctx.lineTo(cx, cy + r);
        ctx.lineTo(cx - r, cy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      if (proj.pivot) {
        const px = (proj.pivot.x + 0.5) * scale;
        const py = (proj.pivot.y + 0.5) * scale;
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.moveTo(px - 10, py);
        ctx.lineTo(px + 10, py);
        ctx.moveTo(px, py - 10);
        ctx.lineTo(px, py + 10);
        ctx.stroke();
      }
      const url = overlayCanvas.toDataURL('image/png');
      const comma = url.indexOf(',');
      return { base64: comma >= 0 ? url.slice(comma + 1) : '', width: outW, height: outH };
    }
    return rendered;
  }

  async renderSpriteSheetToPngBase64(
    proj: SpriteProject,
    options: ExportOptions
  ): Promise<{ base64: string; width: number; height: number; metadata: object }> {
    const { canvas, metadata } = this.buildSpriteSheet(proj, options);
    const dataUrl = canvas.toDataURL('image/png');
    const commaIdx = dataUrl.indexOf(',');
    return {
      base64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '',
      width: canvas.width,
      height: canvas.height,
      metadata,
    };
  }

  async exportAssetToDisk(
    proj: SpriteProject,
    activeFrameIndex: number,
    options: ExportOptions,
    target: ExportToDiskTarget,
    activeAnimationId?: string | null
  ): Promise<ExportToDiskResult> {
    if (!target.outputPath && !target.outputDir) {
      throw new Error('Provide either outputPath or outputDir for disk export.');
    }

    const writtenFiles: string[] = [];
    const safeProject = sanitizeName(proj.name);

    const resolveSinglePath = (defaultFilename: string, ext: string): string => {
      if (target.outputPath) {
        return target.outputPath.toLowerCase().endsWith(`.${ext}`)
          ? target.outputPath
          : `${target.outputPath}.${ext}`;
      }
      return joinExportPath(target.outputDir!, defaultFilename);
    };

    if (options.format === 'png') {
      const pngBytes = await this.renderFrameToPngBytes(
        proj,
        activeFrameIndex,
        options.scale,
        undefined,
        activeAnimationId
      );
      const outPath = resolveSinglePath(`${safeProject}_frame${activeFrameIndex + 1}.png`, 'png');
      await this.writeBinaryFileDirect(outPath, pngBytes);
      return { files: [outPath] };
    }

    const doSplitByAnimation =
      Boolean(options.splitByAnimation) &&
      proj.animations.length > 0 &&
      (options.format === 'spritesheet' ||
        options.format === 'gif' ||
        options.format === 'png-sequence');

    const doSplitByLayer =
      Boolean(options.splitByLayer) &&
      (options.format === 'spritesheet' || options.format === 'png-sequence');

    const isMultiFile =
      options.format === 'png-sequence' || doSplitByAnimation || doSplitByLayer;

    if (!isMultiFile) {
      if (options.format === 'spritesheet') {
        const baseName = `${safeProject}_sheet`;
        const pngPath = resolveSinglePath(`${baseName}.png`, 'png');
        const pngFileName = pngPath.split(/[\\/]/).pop() ?? `${baseName}.png`;
        const { canvas, metadata } = this.buildSpriteSheet(proj, options, {
          imageName: pngFileName,
        });
        const pngBytes = await this.canvasToPngBytes(canvas);
        await this.writeBinaryFileDirect(pngPath, pngBytes);
        writtenFiles.push(pngPath);
        if (options.includeJson) {
          const jsonPath = pngPath.replace(/\.png$/i, '.json');
          await this.writeTextFileDirect(jsonPath, JSON.stringify(metadata, null, 2));
          writtenFiles.push(jsonPath);
        }
        return { files: writtenFiles, metadata };
      }

      const anim = options.animationId
        ? proj.animations.find((a) => a.id === options.animationId) ?? null
        : null;
      const { entries } = this.flattenExportFrames(proj, options.animationId);
      const gifBytes = this.encodeGifForFrames(proj, entries, options.scale);
      const suffix = anim ? `_${sanitizeName(anim.name)}` : '';
      const outPath = resolveSinglePath(`${safeProject}${suffix}.gif`, 'gif');
      await this.writeBinaryFileDirect(outPath, gifBytes);
      return { files: [outPath] };
    }

    const outputDir = target.outputDir;
    if (!outputDir) {
      throw new Error('Multi-file exports (png-sequence, splitByAnimation, splitByLayer) require outputDir.');
    }

    const animSlices: Array<{ suffix: string; entries: ExportFrameEntry[]; frameTags: ExportFrameTag[] }> =
      doSplitByAnimation
        ? proj.animations.map((anim) => {
            const flattened = this.flattenExportFrames(proj, anim.id);
            return {
              suffix: `_${sanitizeName(anim.name)}`,
              entries: flattened.entries,
              frameTags: flattened.frameTags,
            };
          })
        : (() => {
            const anim = options.animationId
              ? proj.animations.find((a) => a.id === options.animationId) ?? null
              : null;
            const flattened = this.flattenExportFrames(proj, options.animationId);
            return [
              {
                suffix: anim ? `_${sanitizeName(anim.name)}` : '',
                entries: flattened.entries,
                frameTags: flattened.frameTags,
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
      throw new Error('No visible pixel layers to export.');
    }

    let lastMeta: object | undefined;
    for (const animSlice of animSlices) {
      if (animSlice.entries.length === 0) continue;
      for (const layerSlice of layerSlices) {
        const stem = `${safeProject}${animSlice.suffix}${layerSlice.suffix}`;
        if (options.format === 'spritesheet') {
          const pngName = `${stem}_sheet.png`;
          const { canvas, metadata } = this.buildSpriteSheet(proj, options, {
            entries: animSlice.entries,
            frameTags: animSlice.frameTags,
            onlyLayerId: layerSlice.onlyLayerId,
            imageName: pngName,
          });
          lastMeta = metadata;
          const pngPath = joinExportPath(outputDir, pngName);
          const pngBytes = await this.canvasToPngBytes(canvas);
          await this.writeBinaryFileDirect(pngPath, pngBytes);
          writtenFiles.push(pngPath);
          if (options.includeJson) {
            const jsonPath = joinExportPath(outputDir, `${stem}_sheet.json`);
            await this.writeTextFileDirect(jsonPath, JSON.stringify(metadata, null, 2));
            writtenFiles.push(jsonPath);
          }
        } else if (options.format === 'gif') {
          const gifPath = joinExportPath(outputDir, `${stem}.gif`);
          const gifBytes = this.encodeGifForFrames(
            proj,
            animSlice.entries,
            options.scale,
            layerSlice.onlyLayerId
          );
          await this.writeBinaryFileDirect(gifPath, gifBytes);
          writtenFiles.push(gifPath);
        } else if (options.format === 'png-sequence') {
          for (let i = 0; i < animSlice.entries.length; i++) {
            const entry = animSlice.entries[i];
            const num = String(i + 1).padStart(3, '0');
            const pngPath = joinExportPath(outputDir, `${stem}_${num}.png`);
            const pngBytes = await this.renderFrameToPngBytes(
              proj,
              entry.localIndex,
              options.scale,
              layerSlice.onlyLayerId,
              entry.animation.id
            );
            await this.writeBinaryFileDirect(pngPath, pngBytes);
            writtenFiles.push(pngPath);
          }
        }
      }
    }

    return { files: writtenFiles, metadata: lastMeta };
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
    let entries: ExportFrameEntry[];
    let frameTags: ExportFrameTag[];

    if (override?.entries) {
      entries = override.entries;
      frameTags = override.frameTags ?? [];
    } else {
      const targetAnimId = override?.animationId !== undefined ? override.animationId : options.animationId;
      const flattened = this.flattenExportFrames(proj, targetAnimId);
      entries = flattened.entries;
      frameTags = override?.frameTags ?? flattened.frameTags;
    }

    const scale = options.scale;
    const fw = proj.width * scale;
    const fh = proj.height * scale;
    const pad = Math.max(0, options.padding);

    let cols = Math.max(1, entries.length);
    let rows = 1;
    if (options.layout === 'vertical') {
      cols = 1;
      rows = Math.max(1, entries.length);
    } else if (options.layout === 'grid') {
      cols = Math.max(1, Math.ceil(Math.sqrt(entries.length)));
      rows = Math.max(1, Math.ceil(entries.length / cols));
    }

    const sheetW = entries.length > 0 ? cols * fw + (cols + 1) * pad : 1;
    const sheetH = entries.length > 0 ? rows * fh + (rows + 1) * pad : 1;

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

    entries.forEach((entry, i) => {
      const frame = entry.frame;
      const composed = compositeFrameAdvanced(
        frame,
        proj.layers,
        proj.components,
        proj.width,
        proj.height,
        {
          frameIndex: entry.localIndex,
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

      framesMeta[`${proj.name}_${entry.globalIndex}`] = frameEntry;
    });

    const metaObj: Record<string, unknown> = {
      app: 'Spritarium',
      version: '0.3.0',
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
    options: ExportOptions,
    activeAnimationId?: string | null
  ): Promise<boolean> {
    if (options.format === 'png') {
      const pngBytes = await this.renderFrameToPngBytes(
        proj,
        activeFrameIndex,
        options.scale,
        undefined,
        activeAnimationId
      );
      return this.saveBinaryFile(
        pngBytes,
        `${proj.name}_frame${activeFrameIndex + 1}.png`,
        'PNG Image',
        ['png']
      );
    }

    const doSplitByAnimation =
      Boolean(options.splitByAnimation) &&
      proj.animations.length > 0 &&
      (options.format === 'spritesheet' ||
        options.format === 'gif' ||
        options.format === 'png-sequence');

    const doSplitByLayer =
      Boolean(options.splitByLayer) &&
      (options.format === 'spritesheet' || options.format === 'png-sequence');

    const isMultiFileExport =
      options.format === 'png-sequence' || doSplitByAnimation || doSplitByLayer;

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
      const anim = options.animationId
        ? proj.animations.find((a) => a.id === options.animationId) ?? null
        : null;
      const { entries } = this.flattenExportFrames(proj, options.animationId);
      const gifBytes = this.encodeGifForFrames(proj, entries, options.scale);
      const suffix = anim ? `_${sanitizeName(anim.name)}` : '';
      return this.saveBinaryFile(gifBytes, `${proj.name}${suffix}.gif`, 'GIF Animado', ['gif']);
    }

    // Batch / multi-file export (png-sequence, splitByAnimation, and/or splitByLayer)
    const animSlices: Array<{ suffix: string; entries: ExportFrameEntry[]; frameTags: ExportFrameTag[] }> =
      doSplitByAnimation
        ? proj.animations.map((anim) => {
            const flattened = this.flattenExportFrames(proj, anim.id);
            return {
              suffix: `_${sanitizeName(anim.name)}`,
              entries: flattened.entries,
              frameTags: flattened.frameTags,
            };
          })
        : (() => {
            const anim = options.animationId
              ? proj.animations.find((a) => a.id === options.animationId) ?? null
              : null;
            const flattened = this.flattenExportFrames(proj, options.animationId);
            return [
              {
                suffix: anim ? `_${sanitizeName(anim.name)}` : '',
                entries: flattened.entries,
                frameTags: flattened.frameTags,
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

    for (const animSlice of animSlices) {
      if (animSlice.entries.length === 0) continue;

      for (const layerSlice of layerSlices) {
        const stem = `${baseProjectName}${animSlice.suffix}${layerSlice.suffix}`;

        if (options.format === 'spritesheet') {
          const pngName = `${stem}_sheet.png`;
          const { canvas, metadata } = this.buildSpriteSheet(proj, options, {
            entries: animSlice.entries,
            frameTags: animSlice.frameTags,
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
            animSlice.entries,
            options.scale,
            layerSlice.onlyLayerId
          );
          await this.writeBatchBinary(targetDir, `${stem}.gif`, gifBytes, 'image/gif');
        } else if (options.format === 'png-sequence') {
          for (let i = 0; i < animSlice.entries.length; i++) {
            const entry = animSlice.entries[i];
            const num = String(i + 1).padStart(3, '0');
            const pngBytes = await this.renderFrameToPngBytes(
              proj,
              entry.localIndex,
              options.scale,
              layerSlice.onlyLayerId,
              entry.animation.id
            );
            await this.writeBatchBinary(targetDir, `${stem}_${num}.png`, pngBytes, 'image/png');
          }
        }
      }
    }

    return true;
  }

  private resolveAnimation(proj: SpriteProject, animationId?: string | null): AnimationClip {
    if (animationId) {
      const found = proj.animations.find((a) => a.id === animationId);
      if (found) return found;
    }
    return proj.animations[0];
  }

  private flattenExportFrames(
    proj: SpriteProject,
    animationId?: string | null
  ): { entries: ExportFrameEntry[]; frameTags: ExportFrameTag[] } {
    const selectedAnims = animationId
      ? proj.animations.filter((a) => a.id === animationId)
      : proj.animations;
    const anims = selectedAnims.length > 0 ? selectedAnims : proj.animations;

    const entries: ExportFrameEntry[] = [];
    const frameTags: ExportFrameTag[] = [];
    let globalIndex = 0;

    for (const anim of anims) {
      if (anim.frames.length === 0) continue;
      const start = globalIndex;
      for (let localIndex = 0; localIndex < anim.frames.length; localIndex++) {
        entries.push({
          frame: anim.frames[localIndex],
          animation: anim,
          localIndex,
          globalIndex,
        });
        globalIndex++;
      }
      frameTags.push({
        name: anim.name,
        from: start,
        to: globalIndex - 1,
        direction: anim.playbackMode,
        color: anim.color,
      });
    }

    return { entries, frameTags };
  }

  private encodeGifForFrames(
    proj: SpriteProject,
    entries: Array<{ frame: Frame; localIndex: number }>,
    scale: number,
    onlyLayerId?: string
  ): Uint8Array {
    const inputs = entries.map((entry) => {
      const composed = compositeFrameAdvanced(
        entry.frame,
        proj.layers,
        proj.components,
        proj.width,
        proj.height,
        { frameIndex: entry.localIndex, onlyLayerId }
      );
      return { pixels: composed, delayMs: entry.frame.durationMs };
    });
    return encodeAnimatedGif(inputs, proj.width, proj.height, scale);
  }

  private async renderFrameToPngBytes(
    proj: SpriteProject,
    frameIndex: number,
    scale: number,
    onlyLayerId?: string,
    animationId?: string | null
  ): Promise<Uint8Array> {
    const anim = this.resolveAnimation(proj, animationId);
    const safeIdx = Math.max(0, Math.min(frameIndex, anim.frames.length - 1));
    const frame = anim.frames[safeIdx];
    const composed = compositeFrameAdvanced(
      frame,
      proj.layers,
      proj.components,
      proj.width,
      proj.height,
      { frameIndex: safeIdx, onlyLayerId }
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
