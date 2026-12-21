import { inject, Injectable } from '@angular/core';
import { AppLanguage, I18nService } from '../i18n/i18n.service';
import {
  BlendMode,
  ColorMode,
  ComponentInstance,
  CustomBrush,
  DitherPattern,
  ExportOptions,
  getAllProjectFrames,
  Layer,
  MetadataBoxKind,
  MetadataToolSubmode,
  PlaybackMode,
  Point,
  Rect,
  RightDockTab,
  ShadingMode,
  TiledMode,
  ToolType,
} from '../models/project.models';
import {
  globalColorFill,
  magicWandSelect,
  polygonLassoMask,
  rectToMask,
  replaceColorInBuffer,
} from '../utils/advanced-pixel-algorithms';
import {
  extractPaletteFromRgba,
  parsePaletteFile,
} from '../utils/palette-io';
import { PALETTE_PRESETS } from '../utils/palettes';
import {
  floodFill,
  getOpaqueBounds,
  getPixel,
  hasNonEmptyPixels,
  rgbaToHex,
} from '../utils/pixel-algorithms';
import { EditorStoreService } from '../services/editor-store.service';
import { FileIoService } from '../services/file-io.service';
import { GlobalLibraryService } from '../services/global-library.service';
import { RecentProjectsService } from '../services/recent-projects.service';
import {
  AgentCommandError,
  AgentModalName,
  AgentUiActions,
  ResizeAnchor,
} from './agent-protocol';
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
  PixelEntry,
  shiftBuffer,
} from './pixel-drawing-engine';

const SUPPORTED_METHODS = [
  'state.get',
  'preview.render',
  'pixels.read',
  'project.action',
  'draw.grid',
  'draw.pixels',
  'draw.shape',
  'draw.stroke',
  'draw.fill',
  'draw.transform_cel',
  'selection.action',
  'custom_brush.action',
  'layer.action',
  'frame.action',
  'cel_link.action',
  'tag.action',
  'playback.action',
  'palette.action',
  'component.action',
  'instance.action',
  'metadata.action',
  'reference.action',
  'history.action',
  'export.asset',
  'ui.action',
  'batch',
] as const;

function uint8ToBase64(bytes: Uint8Array | Uint8ClampedArray): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function asString(value: unknown, fallback?: string): string {
  if (typeof value === 'string') return value;
  if (fallback !== undefined) return fallback;
  throw new AgentCommandError('INVALID_PARAMS', `Expected string, got ${typeof value}.`);
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asNumber(value: unknown, fallback?: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (fallback !== undefined) return fallback;
  throw new AgentCommandError('INVALID_PARAMS', `Expected finite number, got ${typeof value}.`);
}

function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asPointArray(value: unknown): Point[] {
  if (!Array.isArray(value)) {
    throw new AgentCommandError('INVALID_PARAMS', 'Expected array of { x, y } points.');
  }
  return value.map((item) => {
    const rec = asRecord(item);
    return {
      x: asNumber(rec['x']),
      y: asNumber(rec['y']),
    };
  });
}

function asRect(value: unknown): Rect | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const rec = asRecord(value);
  return {
    x: asNumber(rec['x']),
    y: asNumber(rec['y']),
    w: asNumber(rec['w']),
    h: asNumber(rec['h']),
  };
}

function computeAutoScale(w: number, h: number): number {
  const maxDim = Math.max(1, w, h);
  if (maxDim <= 16) return 16;
  if (maxDim <= 32) return 12;
  if (maxDim <= 64) return 6;
  if (maxDim <= 128) return 4;
  if (maxDim <= 256) return 2;
  return 1;
}

@Injectable({ providedIn: 'root' })
export class AgentControllerService {
  private readonly store = inject(EditorStoreService);
  private readonly fileIo = inject(FileIoService);
  private readonly globalLibrary = inject(GlobalLibraryService);
  private readonly recentProjects = inject(RecentProjectsService);
  private readonly i18n = inject(I18nService);

  private uiActions: AgentUiActions | null = null;
  private batchDepth = 0;

  registerUiActions(actions: AgentUiActions): void {
    this.uiActions = actions;
  }

  listMethods(): string[] {
    return [...SUPPORTED_METHODS];
  }

  async dispatch(method: string, rawParams?: Record<string, unknown>): Promise<unknown> {
    const params = asRecord(rawParams);

    switch (method) {
      case 'state.get':
        return this.handleGetState();
      case 'preview.render':
        return this.handleRenderPreview(params);
      case 'pixels.read':
        return this.handleReadPixels(params);
      case 'project.action':
        return this.handleProjectAction(params);
      case 'draw.grid':
        return this.handleDrawGrid(params);
      case 'draw.pixels':
        return this.handleDrawPixels(params);
      case 'draw.shape':
        return this.handleDrawShape(params);
      case 'draw.stroke':
        return this.handleDrawStroke(params);
      case 'draw.fill':
        return this.handleDrawFill(params);
      case 'draw.transform_cel':
        return this.handleTransformCel(params);
      case 'selection.action':
        return this.handleSelectionAction(params);
      case 'custom_brush.action':
        return this.handleCustomBrushAction(params);
      case 'layer.action':
        return this.handleLayerAction(params);
      case 'frame.action':
        return this.handleFrameAction(params);
      case 'cel_link.action':
        return this.handleCelLinkAction(params);
      case 'animation.action':
        return this.handleAnimationAction(params);
      case 'tag.action':
        return this.handleLegacyTagAction(params);
      case 'playback.action':
        return this.handlePlaybackAction(params);
      case 'palette.action':
        return this.handlePaletteAction(params);
      case 'component.action':
        return this.handleComponentAction(params);
      case 'instance.action':
        return this.handleInstanceAction(params);
      case 'metadata.action':
        return this.handleMetadataAction(params);
      case 'reference.action':
        return this.handleReferenceAction(params);
      case 'history.action':
        return this.handleHistoryAction(params);
      case 'export.asset':
        return this.handleExportAsset(params);
      case 'ui.action':
        return this.handleUiAction(params);
      case 'batch':
        return this.handleBatch(params);
      default:
        throw new AgentCommandError('UNKNOWN_COMMAND', `Unknown agent command: "${method}"`);
    }
  }

  private requireActiveProject(): void {
    if (!this.store.hasActiveProject()) {
      throw new AgentCommandError(
        'NO_ACTIVE_PROJECT',
        'No active project is open. Use project.action with action="new", "load_demo", or "open" first.'
      );
    }
  }

  private applyOptionalTarget(params: Record<string, unknown>): void {
    const animationId = asOptionalString(params['animationId']);
    const frameIndex = asOptionalNumber(params['frameIndex']);
    const layerId = asOptionalString(params['layerId']);
    if (animationId && !this.store.editingComponentId()) {
      const exists = this.store.project().animations.some((a) => a.id === animationId);
      if (!exists) {
        throw new AgentCommandError('NOT_FOUND', `Animation "${animationId}" not found.`);
      }
      this.store.selectAnimation(animationId);
    }
    if (frameIndex !== undefined) {
      if (this.store.editingComponentId()) {
        this.store.selectComponentFrame(Math.round(frameIndex));
      } else {
        this.store.selectFrame(Math.round(frameIndex));
      }
    }
    if (layerId) {
      const exists = this.store.project().layers.some((l) => l.id === layerId);
      if (!exists) {
        throw new AgentCommandError('NOT_FOUND', `Layer "${layerId}" not found.`);
      }
      this.store.selectLayer(layerId);
    }
  }

  private requireWritableBuffer(): {
    buffer: Uint8ClampedArray;
    width: number;
    height: number;
    alphaLock: boolean;
  } {
    this.store.commitFloatingSelection(true);
    const target = this.store.getActiveEditableBuffer();
    if (!target) {
      throw new AgentCommandError('NO_ACTIVE_PROJECT', 'No editable drawing buffer is active.');
    }
    if (target.locked) {
      throw new AgentCommandError(
        'LAYER_LOCKED',
        'Active layer is locked, hidden, a group, or a metadata layer.'
      );
    }
    return {
      buffer: target.buffer,
      width: target.width,
      height: target.height,
      alphaLock: target.alphaLock,
    };
  }

  private getActiveTiledMode(): TiledMode {
    if (this.store.editingComponent()) return 'none';
    return this.store.project().tiledMode ?? 'none';
  }

  private readDrawFlags(params: Record<string, unknown>): {
    mirrorX: boolean;
    mirrorY: boolean;
    tiledMode: TiledMode;
  } {
    return {
      mirrorX:
        typeof params['mirrorX'] === 'boolean' ? params['mirrorX'] : this.store.mirrorX(),
      mirrorY:
        typeof params['mirrorY'] === 'boolean' ? params['mirrorY'] : this.store.mirrorY(),
      tiledMode:
        typeof params['tiledMode'] === 'string'
          ? (params['tiledMode'] as TiledMode)
          : this.getActiveTiledMode(),
    };
  }

  // ==================== 1. STATE INSPECTION ====================

  private handleGetState(): Record<string, unknown> {
    const hasProj = this.store.hasActiveProject();
    const proj = this.store.project();

    return {
      hasActiveProject: hasProj,
      currentFilePath: this.store.currentFilePath(),
      hasUnsavedChanges: this.store.hasUnsavedChanges(),
      language: this.i18n.language(),
      pendingRecovery: this.store.pendingRecovery(),
      lastAutosaveAt: this.store.lastAutosaveAt(),
      statusMessage: this.store.statusMessage(),
      project: hasProj
        ? {
            id: proj.id,
            name: proj.name,
            width: proj.width,
            height: proj.height,
            colorMode: proj.colorMode ?? 'rgba',
            tiledMode: proj.tiledMode ?? 'none',
            palette: [...proj.palette],
            pivot: proj.pivot ? { ...proj.pivot } : null,
            slices: (proj.slices ?? []).map((s) => ({ ...s })),
            layers: proj.layers.map((l) => ({
              id: l.id,
              name: l.name,
              type: l.type ?? 'pixel',
              visible: l.visible,
              locked: l.locked,
              alphaLock: l.alphaLock,
              opacity: l.opacity,
              parentId: l.parentId ?? null,
              collapsed: l.collapsed ?? false,
              blendMode: l.blendMode ?? 'normal',
              clippingMask: l.clippingMask ?? false,
            })),
            animations: proj.animations.map((a) => ({
              id: a.id,
              name: a.name,
              color: a.color,
              playbackMode: a.playbackMode,
              frameCount: a.frames.length,
              frames: a.frames.map((f, index) => ({
                index,
                id: f.id,
                durationMs: f.durationMs,
                nonEmptyLayerIds: Object.entries(f.cels)
                  .filter(([, buf]) => hasNonEmptyPixels(buf))
                  .map(([lid]) => lid),
                celLinks: f.celLinks ? { ...f.celLinks } : {},
                instances: f.instances.map((i) => ({ ...i })),
                hitboxes: (f.hitboxes ?? []).map((b) => ({ ...b })),
                hurtboxes: (f.hurtboxes ?? []).map((b) => ({ ...b })),
                sockets: (f.sockets ?? []).map((s) => ({ ...s })),
              })),
            })),
            frames: this.store.activeFrames().map((f, index) => ({
              index,
              id: f.id,
              durationMs: f.durationMs,
              nonEmptyLayerIds: Object.entries(f.cels)
                .filter(([, buf]) => hasNonEmptyPixels(buf))
                .map(([lid]) => lid),
              celLinks: f.celLinks ? { ...f.celLinks } : {},
              instances: f.instances.map((i) => ({ ...i })),
              hitboxes: (f.hitboxes ?? []).map((b) => ({ ...b })),
              hurtboxes: (f.hurtboxes ?? []).map((b) => ({ ...b })),
              sockets: (f.sockets ?? []).map((s) => ({ ...s })),
            })),
            components: proj.components.map((c) => ({
              id: c.id,
              name: c.name,
              width: c.width,
              height: c.height,
              folder: c.folder ?? '',
              tags: c.tags ? [...c.tags] : [],
              frameCount: c.frames?.length ?? 1,
              frameDurations: c.frames ? c.frames.map((cf) => cf.durationMs) : [120],
              instanceCount: this.store.countComponentInstances(c.id),
            })),
            references: proj.references.map((r) => ({
              id: r.id,
              name: r.name,
              width: r.width,
              height: r.height,
              opacity: r.opacity,
              flipX: r.flipX,
              showOnCanvas: r.showOnCanvas,
              canvasOffsetX: r.canvasOffsetX,
              canvasOffsetY: r.canvasOffsetY,
              canvasScale: r.canvasScale,
            })),
          }
        : null,
      editor: {
        activeAnimationId: this.store.activeAnimationId(),
        activeFrameIndex: this.store.activeFrameIndex(),
        activeLayerId: this.store.activeLayerId(),
        editingComponentId: this.store.editingComponentId(),
        editingComponentFrameIndex: this.store.editingComponentFrameIndex(),
        selectedInstanceId: this.store.selectedInstanceId(),
        selectedMetadataId: this.store.selectedMetadataId(),
        activeTool: this.store.activeTool(),
        primaryColor: this.store.primaryColor(),
        secondaryColor: this.store.secondaryColor(),
        brushSize: this.store.brushSize(),
        pixelPerfect: this.store.pixelPerfect(),
        shapeFilled: this.store.shapeFilled(),
        mirrorX: this.store.mirrorX(),
        mirrorY: this.store.mirrorY(),
        bucketContiguous: this.store.bucketContiguous(),
        wandContiguous: this.store.wandContiguous(),
        ditherPattern: this.store.ditherPattern(),
        shadingMode: this.store.shadingMode(),
        hasCustomBrush: this.store.customBrush() !== null,
        customBrushSize: this.store.customBrush()
          ? {
              width: this.store.customBrush()!.width,
              height: this.store.customBrush()!.height,
            }
          : null,
        metadataSubmode: this.store.metadataSubmode(),
        showMetadataOverlay: this.store.showMetadataOverlay(),
        selectionRect: this.store.selectionRect(),
        hasSelectionMask: this.store.selectionMask() !== null,
        hasFloatingSelection: this.store.floatingSelection() !== null,
        isPlaying: this.store.isPlaying(),
        playbackMode: this.store.playbackMode(),
        onionSkin: { ...this.store.onionSkin() },
      },
      viewport: {
        zoom: this.store.zoom(),
        pan: { ...this.store.pan() },
        showGrid: this.store.showGrid(),
        showPreviewWindow: this.store.showPreviewWindow(),
        previewScale: this.store.previewScale(),
        rightDockTab: this.store.rightDockTab(),
        rightDockWidth: this.store.rightDockWidth(),
        rightDockCollapsed: this.store.rightDockCollapsed(),
        timelineHeight: this.store.timelineHeight(),
        timelineCollapsed: this.store.timelineCollapsed(),
        floatingReferenceId: this.store.floatingReferenceId(),
      },
      history: {
        canUndo: this.store.canUndo(),
        canRedo: this.store.canRedo(),
        count: this.store.historyEntries().length,
      },
    };
  }

  // ==================== 2. VISUAL PREVIEW & PIXEL READING ====================

  private async handleRenderPreview(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    this.requireActiveProject();
    const proj = this.store.project();
    const target = asString(params['target'], 'frame');
    const background = asOptionalString(params['background']) ?? 'checker';
    const includeGrid = asBoolean(params['includeGrid'], false);
    const includeMetadata = asBoolean(params['includeMetadata'], false);

    if (target === 'component') {
      const compId = asOptionalString(params['componentId']) ?? this.store.editingComponentId();
      if (!compId) {
        throw new AgentCommandError('INVALID_PARAMS', 'Provide componentId or enter component edit mode.');
      }
      const comp = proj.components.find((c) => c.id === compId);
      if (!comp) {
        throw new AgentCommandError('NOT_FOUND', `Component "${compId}" not found.`);
      }
      const cfIdx = Math.max(
        0,
        Math.min(
          Math.round(asOptionalNumber(params['componentFrameIndex']) ?? 0),
          (comp.frames?.length ?? 1) - 1
        )
      );
      const buf = comp.frames && comp.frames.length > 0 ? comp.frames[cfIdx].pixels : comp.pixels;
      const scale = Math.max(
        1,
        Math.min(32, Math.round(asOptionalNumber(params['scale']) ?? computeAutoScale(comp.width, comp.height)))
      );
      const rendered = await this.fileIo.renderBufferToPngBase64(buf, comp.width, comp.height, {
        scale,
        background,
        includeGrid,
      });
      return {
        mimeType: 'image/png',
        base64: rendered.base64,
        width: rendered.width,
        height: rendered.height,
        sourceWidth: comp.width,
        sourceHeight: comp.height,
        scale,
        target: 'component',
        componentId: comp.id,
        componentFrameIndex: cfIdx,
      };
    }

    if (target === 'spritesheet') {
      const layout = (asOptionalString(params['layout']) ?? 'horizontal') as ExportOptions['layout'];
      const padding = Math.max(0, Math.round(asOptionalNumber(params['padding']) ?? 0));
      const scaleParam = asOptionalNumber(params['scale']);
      const scale = ([1, 2, 4, 8].includes(scaleParam ?? 0) ? scaleParam : 2) as ExportOptions['scale'];
      const opts: ExportOptions = {
        format: 'spritesheet',
        layout,
        scale,
        padding,
        includeJson: true,
        animationId: asOptionalString(params['animationId']) ?? asOptionalString(params['tagId']) ?? null,
        includeMetadata: asBoolean(params['includeMetadata'], true),
      };
      const sheet = await this.fileIo.renderSpriteSheetToPngBase64(proj, opts);
      return {
        mimeType: 'image/png',
        base64: sheet.base64,
        width: sheet.width,
        height: sheet.height,
        sourceWidth: proj.width,
        sourceHeight: proj.height,
        scale,
        target: 'spritesheet',
        metadata: sheet.metadata,
      };
    }

    const requestedAnimId = asOptionalString(params['animationId']) ?? this.store.activeAnimationId();
    const targetAnim =
      proj.animations.find((a) => a.id === requestedAnimId) ?? this.store.activeAnimation();
    const frameIndex = Math.max(
      0,
      Math.min(
        Math.round(asOptionalNumber(params['frameIndex']) ?? this.store.activeFrameIndex()),
        targetAnim.frames.length - 1
      )
    );
    const scale = Math.max(
      1,
      Math.min(32, Math.round(asOptionalNumber(params['scale']) ?? computeAutoScale(proj.width, proj.height)))
    );
    const onlyLayerId = asOptionalString(params['onlyLayerId']);
    const rendered = await this.fileIo.renderFrameToPngBase64(proj, frameIndex, {
      scale,
      onlyLayerId,
      background,
      includeGrid,
      includeMetadata,
      animationId: targetAnim.id,
    });
    return {
      mimeType: 'image/png',
      base64: rendered.base64,
      width: rendered.width,
      height: rendered.height,
      sourceWidth: proj.width,
      sourceHeight: proj.height,
      scale,
      target: 'frame',
      animationId: targetAnim.id,
      frameIndex,
    };
  }

  private handleReadPixels(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const proj = this.store.project();
    const layerIdParam = asOptionalString(params['layerId']);
    const targetType = asString(
      params['target'],
      layerIdParam ? 'layer' : this.store.editingComponentId() ? 'component' : 'frame'
    );
    const format = asString(params['format'], 'ascii');
    const rect = asRect(params['rect']);
    const maxPixels = Math.max(1, Math.min(20000, Math.round(asOptionalNumber(params['maxPixels']) ?? 2000)));

    let buf: Uint8ClampedArray;
    let w: number;
    let h: number;

    if (targetType === 'component') {
      const compId = asOptionalString(params['componentId']) ?? this.store.editingComponentId();
      const comp = proj.components.find((c) => c.id === compId);
      if (!comp) {
        throw new AgentCommandError('NOT_FOUND', `Component "${String(compId)}" not found.`);
      }
      const cfIdx = Math.max(
        0,
        Math.min(
          Math.round(asOptionalNumber(params['componentFrameIndex']) ?? this.store.editingComponentFrameIndex()),
          (comp.frames?.length ?? 1) - 1
        )
      );
      buf = comp.frames && comp.frames.length > 0 ? comp.frames[cfIdx].pixels : comp.pixels;
      w = comp.width;
      h = comp.height;
    } else if (targetType === 'layer') {
      const requestedAnimId = asOptionalString(params['animationId']) ?? this.store.activeAnimationId();
      const anim = proj.animations.find((a) => a.id === requestedAnimId) ?? this.store.activeAnimation();
      const fIdx = Math.max(
        0,
        Math.min(
          Math.round(asOptionalNumber(params['frameIndex']) ?? this.store.activeFrameIndex()),
          anim.frames.length - 1
        )
      );
      const lid = layerIdParam ?? this.store.activeLayerId();
      if (!proj.layers.some((l) => l.id === lid)) {
        throw new AgentCommandError('NOT_FOUND', `Layer "${lid}" not found.`);
      }
      buf = anim.frames[fIdx].cels[lid] ?? new Uint8ClampedArray(proj.width * proj.height * 4);
      w = proj.width;
      h = proj.height;
    } else {
      const requestedAnimId = asOptionalString(params['animationId']) ?? this.store.activeAnimationId();
      const anim = proj.animations.find((a) => a.id === requestedAnimId) ?? this.store.activeAnimation();
      const fIdx = Math.max(
        0,
        Math.min(
          Math.round(asOptionalNumber(params['frameIndex']) ?? this.store.activeFrameIndex()),
          anim.frames.length - 1
        )
      );
      buf = this.store.compositeProjectFrame(fIdx, undefined, anim.id);
      w = proj.width;
      h = proj.height;
    }

    const opaqueBounds = getOpaqueBounds(buf, w, h);
    const colorHistogram = computeColorHistogram(buf, w, h, rect);

    if (format === 'rgba_b64') {
      return {
        target: targetType,
        format,
        width: w,
        height: h,
        opaqueBounds,
        colorHistogram,
        rgbaB64: uint8ToBase64(buf),
      };
    }

    if (format === 'sparse') {
      const sparse = encodePixelsAsSparse(buf, w, h, rect, maxPixels);
      return {
        target: targetType,
        format,
        width: w,
        height: h,
        opaqueBounds,
        colorHistogram,
        ...sparse,
      };
    }

    const ascii = encodePixelsAsAsciiGrid(buf, w, h, rect);
    return {
      target: targetType,
      format: 'ascii',
      width: w,
      height: h,
      opaqueBounds,
      colorHistogram,
      ...ascii,
    };
  }

  // ==================== 3. PROJECT LIFECYCLE ====================

  private async handleProjectAction(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const action = asString(params['action']);

    switch (action) {
      case 'new': {
        const name = asString(params['name'], 'Untitled');
        const width = Math.max(1, Math.min(1024, Math.round(asNumber(params['width'], 32))));
        const height = Math.max(1, Math.min(1024, Math.round(asNumber(params['height'], 32))));
        this.store.newProject(name, width, height);

        const presetId = asOptionalString(params['palettePreset']);
        if (presetId) {
          const preset = PALETTE_PRESETS.find((p) => p.id === presetId);
          if (preset) {
            this.store.setPaletteColors(preset.colors);
          }
        } else if (Array.isArray(params['palette'])) {
          const colors = params['palette'].filter((c): c is string => typeof c === 'string');
          if (colors.length > 0) this.store.setPaletteColors(colors);
        }

        const colorMode = asOptionalString(params['colorMode']);
        if (colorMode === 'rgba' || colorMode === 'indexed') {
          this.store.setColorMode(colorMode);
        }
        const tiledMode = asOptionalString(params['tiledMode']);
        if (tiledMode === 'none' || tiledMode === 'x' || tiledMode === 'y' || tiledMode === 'both') {
          this.store.setTiledMode(tiledMode);
        }

        return {
          ok: true,
          projectId: this.store.project().id,
          name: this.store.project().name,
          width: this.store.project().width,
          height: this.store.project().height,
          activeLayerId: this.store.activeLayerId(),
        };
      }
      case 'load_demo': {
        this.store.loadDemoProject();
        return {
          ok: true,
          projectId: this.store.project().id,
          name: this.store.project().name,
          width: this.store.project().width,
          height: this.store.project().height,
        };
      }
      case 'open': {
        const path = asOptionalString(params['path']);
        if (!path) {
          const opened = await this.store.openProjectViaDialog();
          return { ok: opened, filePath: this.store.currentFilePath() };
        }
        const ok = await this.store.openProjectFromPathAndLoad(path);
        if (!ok) {
          throw new AgentCommandError('IO_ERROR', `Failed to open project file "${path}".`);
        }
        return {
          ok: true,
          filePath: path,
          projectId: this.store.project().id,
          name: this.store.project().name,
        };
      }
      case 'save': {
        this.requireActiveProject();
        const path = asOptionalString(params['path']) ?? this.store.currentFilePath();
        if (path) {
          const ok = await this.store.saveProjectToPath(path);
          if (!ok) {
            throw new AgentCommandError('IO_ERROR', `Failed to save project to "${path}".`);
          }
          return { ok: true, filePath: path };
        }
        const saved = await this.store.saveCurrentProject(asBoolean(params['saveAs'], false));
        return { ok: saved, filePath: this.store.currentFilePath() };
      }
      case 'close': {
        this.store.closeProjectToWelcome();
        return { ok: true };
      }
      case 'rename': {
        this.requireActiveProject();
        this.store.renameProject(asString(params['name']));
        return { ok: true, name: this.store.project().name };
      }
      case 'resize': {
        this.requireActiveProject();
        const w = asNumber(params['width']);
        const h = asNumber(params['height']);
        const mode = asOptionalString(params['mode']) === 'scale' ? 'scale' : 'canvas';
        const anchor = (asOptionalString(params['anchor']) ?? 'center') as ResizeAnchor;
        this.store.resizeProject(w, h, { mode, anchor });
        return {
          ok: true,
          width: this.store.project().width,
          height: this.store.project().height,
          mode,
          anchor,
        };
      }
      case 'configure': {
        this.requireActiveProject();
        const colorMode = asOptionalString(params['colorMode']);
        if (colorMode === 'rgba' || colorMode === 'indexed') {
          this.store.setColorMode(colorMode as ColorMode);
        }
        const tiledMode = asOptionalString(params['tiledMode']);
        if (tiledMode === 'none' || tiledMode === 'x' || tiledMode === 'y' || tiledMode === 'both') {
          this.store.setTiledMode(tiledMode as TiledMode);
        }
        return {
          ok: true,
          colorMode: this.store.project().colorMode ?? 'rgba',
          tiledMode: this.store.project().tiledMode ?? 'none',
        };
      }
      case 'recovery': {
        const sub = asString(params['subAction'], 'status');
        if (sub === 'restore') {
          return { ok: await this.store.restoreAutosaveRecovery() };
        }
        if (sub === 'dismiss') {
          await this.store.dismissAutosaveRecovery();
          return { ok: true };
        }
        await this.store.checkPendingRecovery();
        return { pendingRecovery: this.store.pendingRecovery() };
      }
      case 'list_recent': {
        return { recent: this.recentProjects.entries() };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown project action: "${action}".`);
    }
  }

  // ==================== 4. DRAWING PRIMITIVES ====================

  private handleDrawGrid(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    this.applyOptionalTarget(params);
    const target = this.requireWritableBuffer();
    const rowsRaw = params['rows'];
    if (!Array.isArray(rowsRaw) || !rowsRaw.every((r) => typeof r === 'string')) {
      throw new AgentCommandError('INVALID_PARAMS', '"rows" must be an array of strings.');
    }
    const paletteMapRaw = asRecord(params['paletteMap']);
    const paletteMap: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(paletteMapRaw)) {
      paletteMap[k] = typeof v === 'string' ? v : null;
    }

    this.store.pushUndoSnapshot('AI: Draw grid');
    const flags = this.readDrawFlags(params);
    const res = applyPixelGrid(target.buffer, target.width, target.height, {
      x: asOptionalNumber(params['x']),
      y: asOptionalNumber(params['y']),
      rows: rowsRaw,
      paletteMap,
      delimiter:
        params['delimiter'] === 'char' || params['delimiter'] === 'whitespace'
          ? params['delimiter']
          : undefined,
      clearFirst: asBoolean(params['clearFirst'], false),
      replaceMode: params['replaceMode'] === 'replace' ? 'replace' : 'over',
      alphaLock: target.alphaLock,
      ...flags,
    });
    this.store.commitActiveBufferMutation(`AI: Grid (${res.changedPixels} px)`);
    return { ok: true, ...res };
  }

  private handleDrawPixels(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    this.applyOptionalTarget(params);
    const target = this.requireWritableBuffer();
    const pixelsRaw = params['pixels'];
    if (!Array.isArray(pixelsRaw)) {
      throw new AgentCommandError('INVALID_PARAMS', '"pixels" must be an array.');
    }

    const pixels: PixelEntry[] = pixelsRaw.map((item) => {
      const rec = asRecord(item);
      return {
        x: asNumber(rec['x']),
        y: asNumber(rec['y']),
        color: typeof rec['color'] === 'string' ? rec['color'] : null,
        alpha: asOptionalNumber(rec['alpha']),
      };
    });

    this.store.pushUndoSnapshot('AI: Draw pixels');
    const flags = this.readDrawFlags(params);
    const changedPixels = applyPixelList(target.buffer, target.width, target.height, pixels, {
      alphaLock: target.alphaLock,
      ...flags,
    });
    this.store.commitActiveBufferMutation(`AI: ${changedPixels} pixels updated`);
    return { ok: true, changedPixels };
  }

  private handleDrawShape(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    this.applyOptionalTarget(params);
    const target = this.requireWritableBuffer();
    const shape = asString(params['shape']);
    if (shape !== 'line' && shape !== 'rect' && shape !== 'ellipse' && shape !== 'polygon') {
      throw new AgentCommandError('INVALID_PARAMS', `Unsupported shape: "${shape}".`);
    }

    this.store.pushUndoSnapshot(`AI: Draw ${shape}`);
    const flags = this.readDrawFlags(params);
    const changedPixels = applyShape(target.buffer, target.width, target.height, {
      shape,
      x0: asOptionalNumber(params['x0']),
      y0: asOptionalNumber(params['y0']),
      x1: asOptionalNumber(params['x1']),
      y1: asOptionalNumber(params['y1']),
      points: Array.isArray(params['points']) ? asPointArray(params['points']) : undefined,
      color: params['color'] === null ? null : asString(params['color'], this.store.primaryColor()),
      filled: asBoolean(params['filled'], this.store.shapeFilled()),
      brushSize: asOptionalNumber(params['brushSize']) ?? this.store.brushSize(),
      alphaLock: target.alphaLock,
      ...flags,
    });
    this.store.commitActiveBufferMutation(`AI: ${shape} (${changedPixels} px)`);
    return { ok: true, changedPixels };
  }

  private handleDrawStroke(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    this.applyOptionalTarget(params);
    const target = this.requireWritableBuffer();
    const tool = asString(params['tool'], 'pencil');
    if (
      tool !== 'pencil' &&
      tool !== 'eraser' &&
      tool !== 'dither' &&
      tool !== 'shading' &&
      tool !== 'custom-brush'
    ) {
      throw new AgentCommandError('INVALID_PARAMS', `Unsupported stroke tool: "${tool}".`);
    }
    const points = asPointArray(params['points']);

    this.store.pushUndoSnapshot(`AI: Stroke (${tool})`);
    const flags = this.readDrawFlags(params);
    const changedPixels = applyStroke(target.buffer, target.width, target.height, {
      tool,
      points,
      color: asOptionalString(params['color']) ?? this.store.primaryColor(),
      secondaryColor: asOptionalString(params['secondaryColor']) ?? this.store.secondaryColor(),
      brushSize: asOptionalNumber(params['brushSize']) ?? this.store.brushSize(),
      pixelPerfect: asBoolean(params['pixelPerfect'], this.store.pixelPerfect()),
      ditherPattern: (asOptionalString(params['ditherPattern']) ?? this.store.ditherPattern()) as DitherPattern,
      shadingMode: (asOptionalString(params['shadingMode']) ?? this.store.shadingMode()) as ShadingMode,
      palette: this.store.project().palette,
      customBrush: this.store.customBrush(),
      alphaLock: target.alphaLock,
      ...flags,
    });
    this.store.commitActiveBufferMutation(`AI: Stroke (${changedPixels} px)`);
    return { ok: true, changedPixels };
  }

  private handleDrawFill(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    this.applyOptionalTarget(params);
    const target = this.requireWritableBuffer();
    const x = Math.round(asNumber(params['x']));
    const y = Math.round(asNumber(params['y']));
    const contiguous = asBoolean(params['contiguous'], this.store.bucketContiguous());
    const color =
      params['color'] === null
        ? parseColorToRgba(null)
        : parseColorToRgba(asString(params['color'], this.store.primaryColor()));

    this.store.pushUndoSnapshot('AI: Fill');
    const changed = contiguous
      ? floodFill(target.buffer, target.width, target.height, x, y, color, target.alphaLock)
      : globalColorFill(target.buffer, target.width, target.height, x, y, color, target.alphaLock);
    if (changed) {
      this.store.commitActiveBufferMutation('AI: Fill applied');
    }
    return { ok: true, changed };
  }

  private async handleTransformCel(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    this.requireActiveProject();
    this.applyOptionalTarget(params);
    const action = asString(params['action']);

    switch (action) {
      case 'shift': {
        const target = this.requireWritableBuffer();
        const dx = Math.round(asNumber(params['dx'], 0));
        const dy = Math.round(asNumber(params['dy'], 0));
        const wrap = asBoolean(params['wrap'], false);
        this.store.pushUndoSnapshot('AI: Shift cel');
        shiftBuffer(target.buffer, target.width, target.height, dx, dy, wrap);
        this.store.commitActiveBufferMutation(`AI: Shifted (${dx}, ${dy})`);
        return { ok: true, dx, dy, wrap };
      }
      case 'outline': {
        const target = this.requireWritableBuffer();
        const color = asString(params['color'], this.store.primaryColor());
        const connectivity = params['connectivity'] === 8 ? 8 : 4;
        const inside = asBoolean(params['inside'], false);
        this.store.pushUndoSnapshot('AI: Outline cel');
        const changedPixels = applyOutline(target.buffer, target.width, target.height, {
          color,
          connectivity,
          inside,
          alphaLock: target.alphaLock,
        });
        this.store.commitActiveBufferMutation(`AI: Outline (${changedPixels} px)`);
        return { ok: true, changedPixels };
      }
      case 'replace_color': {
        const oldColor = parseColorToRgba(asString(params['oldColor']));
        const newColor = parseColorToRgba(asString(params['newColor']));
        const scope = asString(params['scope'], 'cel');
        this.store.pushUndoSnapshot('AI: Replace color');
        let modifiedPixels = 0;

        if (scope === 'project') {
          const proj = this.store.project();
          for (const frame of getAllProjectFrames(proj)) {
            for (const buf of Object.values(frame.cels)) {
              modifiedPixels += replaceColorInBuffer(buf, oldColor, newColor);
            }
          }
          for (const comp of proj.components) {
            if (comp.frames && comp.frames.length > 0) {
              for (const cf of comp.frames) {
                modifiedPixels += replaceColorInBuffer(cf.pixels, oldColor, newColor);
              }
              comp.pixels = comp.frames[0].pixels;
            } else {
              modifiedPixels += replaceColorInBuffer(comp.pixels, oldColor, newColor);
            }
          }
          this.store.notifyRevision(`AI: Replaced ${modifiedPixels} pixels`);
        } else if (scope === 'layer') {
          const lid = asOptionalString(params['layerId']) ?? this.store.activeLayerId();
          const proj = this.store.project();
          for (const frame of getAllProjectFrames(proj)) {
            if (frame.cels[lid]) {
              modifiedPixels += replaceColorInBuffer(frame.cels[lid], oldColor, newColor);
            }
          }
          this.store.notifyRevision(`AI: Replaced ${modifiedPixels} pixels on layer`);
        } else {
          const target = this.requireWritableBuffer();
          modifiedPixels = replaceColorInBuffer(target.buffer, oldColor, newColor);
          this.store.commitActiveBufferMutation(`AI: Replaced ${modifiedPixels} pixels`);
        }
        return { ok: true, scope, modifiedPixels };
      }
      case 'clear': {
        const target = this.requireWritableBuffer();
        this.store.pushUndoSnapshot('AI: Clear cel');
        target.buffer.fill(0);
        this.store.commitActiveBufferMutation('AI: Cel cleared');
        return { ok: true };
      }
      case 'import_image': {
        const path = asOptionalString(params['path']);
        const dataUrlParam = asOptionalString(params['dataUrl']);
        let decoded: { width: number; height: number; pixels: Uint8ClampedArray };
        let imageName = asOptionalString(params['layerName']) ?? 'Imported Image';

        if (path) {
          const loaded = await this.fileIo.readImageFromPath(path);
          decoded = loaded;
          imageName = asOptionalString(params['layerName']) ?? loaded.name;
        } else if (dataUrlParam) {
          decoded = await this.fileIo.decodeImageDataUrlToRgba(dataUrlParam);
        } else {
          throw new AgentCommandError('INVALID_PARAMS', 'Provide "path" or "dataUrl" for import_image.');
        }

        if (asBoolean(params['createLayer'], false)) {
          this.store.addLayer(imageName);
        }
        const target = this.requireWritableBuffer();
        const ox = Math.round(asOptionalNumber(params['x']) ?? 0);
        const oy = Math.round(asOptionalNumber(params['y']) ?? 0);
        this.store.pushUndoSnapshot('AI: Import image');

        const drawW = Math.max(1, Math.round(asOptionalNumber(params['width']) ?? decoded.width));
        const drawH = Math.max(1, Math.round(asOptionalNumber(params['height']) ?? decoded.height));
        for (let dy = 0; dy < drawH; dy++) {
          const ty = oy + dy;
          if (ty < 0 || ty >= target.height) continue;
          const sy = Math.min(decoded.height - 1, Math.floor((dy * decoded.height) / drawH));
          for (let dx = 0; dx < drawW; dx++) {
            const tx = ox + dx;
            if (tx < 0 || tx >= target.width) continue;
            const sx = Math.min(decoded.width - 1, Math.floor((dx * decoded.width) / drawW));
            const sIdx = (sy * decoded.width + sx) * 4;
            const dIdx = (ty * target.width + tx) * 4;
            target.buffer[dIdx] = decoded.pixels[sIdx];
            target.buffer[dIdx + 1] = decoded.pixels[sIdx + 1];
            target.buffer[dIdx + 2] = decoded.pixels[sIdx + 2];
            target.buffer[dIdx + 3] = decoded.pixels[sIdx + 3];
          }
        }
        this.store.commitActiveBufferMutation(`AI: Imported "${imageName}"`);
        return { ok: true, width: drawW, height: drawH, x: ox, y: oy };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown transform_cel action: "${action}".`);
    }
  }

  // ==================== 5. SELECTION & CUSTOM BRUSH ====================

  private handleSelectionAction(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const action = asString(params['action']);

    switch (action) {
      case 'rect': {
        const w = this.store.activeCanvasWidth();
        const h = this.store.activeCanvasHeight();
        const rect: Rect = {
          x: Math.round(asNumber(params['x'])),
          y: Math.round(asNumber(params['y'])),
          w: Math.round(asNumber(params['w'])),
          h: Math.round(asNumber(params['h'])),
        };
        const mask = rectToMask(rect, w, h);
        this.store.setSelectionFromMask(rect, mask);
        return { ok: true, selectionRect: this.store.selectionRect() };
      }
      case 'all': {
        const w = this.store.activeCanvasWidth();
        const h = this.store.activeCanvasHeight();
        const rect: Rect = { x: 0, y: 0, w, h };
        this.store.setSelectionFromMask(rect, rectToMask(rect, w, h));
        return { ok: true, selectionRect: rect };
      }
      case 'lasso': {
        const pts = asPointArray(params['points']).map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 }));
        const w = this.store.activeCanvasWidth();
        const h = this.store.activeCanvasHeight();
        const res = polygonLassoMask(pts, w, h);
        if (!res) {
          this.store.clearSelection();
          return { ok: true, selected: false, selectionRect: null };
        }
        this.store.setSelectionFromMask(res.rect, res.mask);
        return { ok: true, selected: true, selectionRect: res.rect };
      }
      case 'wand': {
        const target = this.store.getActiveEditableBuffer();
        if (!target) throw new AgentCommandError('NO_ACTIVE_PROJECT', 'No active buffer.');
        const res = magicWandSelect(
          target.buffer,
          target.width,
          target.height,
          Math.round(asNumber(params['x'])),
          Math.round(asNumber(params['y'])),
          asBoolean(params['contiguous'], this.store.wandContiguous()),
          asOptionalNumber(params['tolerance']) ?? 0
        );
        if (!res) {
          this.store.clearSelection();
          return { ok: true, selected: false, selectionRect: null };
        }
        this.store.setSelectionFromMask(res.rect, res.mask);
        return { ok: true, selected: true, selectionRect: res.rect };
      }
      case 'clear': {
        this.store.clearSelection();
        return { ok: true };
      }
      case 'lift': {
        return { ok: this.store.liftSelection(), selectionRect: this.store.selectionRect() };
      }
      case 'move': {
        if (!this.store.floatingSelection()) {
          if (!this.store.liftSelection()) {
            throw new AgentCommandError('INVALID_PARAMS', 'No selection to move.');
          }
        }
        const fl = this.store.floatingSelection()!;
        const nx =
          params['x'] !== undefined
            ? Math.round(asNumber(params['x']))
            : fl.x + Math.round(asOptionalNumber(params['dx']) ?? 0);
        const ny =
          params['y'] !== undefined
            ? Math.round(asNumber(params['y']))
            : fl.y + Math.round(asOptionalNumber(params['dy']) ?? 0);
        this.store.floatingSelection.set({ ...fl, x: nx, y: ny });
        this.store.selectionRect.set({ x: nx, y: ny, w: fl.width, h: fl.height });
        this.store.notifyRevision('AI: Moved selection');
        return { ok: true, selectionRect: this.store.selectionRect() };
      }
      case 'commit': {
        this.store.commitFloatingSelection(true);
        return { ok: true };
      }
      case 'delete': {
        this.store.deleteSelection();
        return { ok: true };
      }
      case 'copy': {
        this.store.copySelection();
        return { ok: true };
      }
      case 'paste': {
        this.store.pasteClipboard();
        return { ok: true, selectionRect: this.store.selectionRect() };
      }
      case 'flip': {
        const axis = asString(params['axis'], 'h') === 'v' ? 'v' : 'h';
        this.store.flipSelection(axis);
        return { ok: true, axis };
      }
      case 'rotate': {
        const angleDeg = asNumber(params['angleDeg']);
        const ok = this.store.rotateSelectionRotSprite(angleDeg);
        return { ok, angleDeg, selectionRect: this.store.selectionRect() };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown selection action: "${action}".`);
    }
  }

  private handleCustomBrushAction(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const action = asString(params['action']);

    switch (action) {
      case 'capture': {
        const brush = this.store.captureCustomBrushFromSelection(asOptionalString(params['name']));
        if (!brush) {
          throw new AgentCommandError('INVALID_PARAMS', 'No opaque pixels to capture as custom brush.');
        }
        return { ok: true, id: brush.id, name: brush.name, width: brush.width, height: brush.height };
      }
      case 'set': {
        const rowsRaw = params['rows'];
        if (!Array.isArray(rowsRaw) || !rowsRaw.every((r) => typeof r === 'string')) {
          throw new AgentCommandError('INVALID_PARAMS', 'Provide "rows" string array for custom brush.');
        }
        const paletteMapRaw = asRecord(params['paletteMap']);
        const paletteMap: Record<string, string | null> = {};
        for (const [k, v] of Object.entries(paletteMapRaw)) {
          paletteMap[k] = typeof v === 'string' ? v : null;
        }
        const h = Math.max(1, rowsRaw.length);
        const w = Math.max(1, ...rowsRaw.map((r) => r.length));
        const buf = new Uint8ClampedArray(w * h * 4);
        applyPixelGrid(buf, w, h, { rows: rowsRaw, paletteMap, replaceMode: 'replace' });
        const brush: CustomBrush = {
          id: `brush_${Date.now().toString(36)}`,
          name: asString(params['name'], `Brush ${w}x${h}`),
          width: w,
          height: h,
          pixels: buf,
        };
        this.store.customBrush.set(brush);
        this.store.activeTool.set('custom-brush');
        return { ok: true, id: brush.id, name: brush.name, width: w, height: h };
      }
      case 'clear': {
        this.store.customBrush.set(null);
        return { ok: true };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown custom_brush action: "${action}".`);
    }
  }

  // ==================== 6. LAYERS ====================

  private handleLayerAction(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const action = asString(params['action']);

    switch (action) {
      case 'create': {
        const type = asString(params['type'], 'pixel');
        const name = asOptionalString(params['name']);
        let created: Layer;
        if (type === 'group') {
          created = this.store.addGroupLayer(name);
        } else if (type === 'metadata') {
          created = this.store.addMetadataLayer(name);
        } else {
          this.store.addLayer(name);
          created = this.store.activeLayer()!;
        }
        const patch = this.extractLayerPatch(params);
        if (patch.parentId !== undefined) {
          this.store.setLayerParent(created.id, patch.parentId ?? null);
          delete patch.parentId;
        }
        if (patch.blendMode !== undefined) {
          this.store.setLayerBlendMode(created.id, patch.blendMode);
          delete patch.blendMode;
        }
        if (Object.keys(patch).length > 0) {
          this.store.updateLayer(created.id, patch);
        }
        const live = this.store.project().layers.find((l) => l.id === created.id) ?? created;
        return { ok: true, layer: { ...live } };
      }
      case 'update': {
        const layerId = asOptionalString(params['layerId']) ?? this.store.activeLayerId();
        const layer = this.store.project().layers.find((l) => l.id === layerId);
        if (!layer) {
          throw new AgentCommandError('NOT_FOUND', `Layer "${layerId}" not found.`);
        }
        const patch = this.extractLayerPatch(params);
        if (patch.parentId !== undefined) {
          this.store.setLayerParent(layerId, patch.parentId ?? null);
          delete patch.parentId;
        }
        if (patch.blendMode !== undefined) {
          this.store.setLayerBlendMode(layerId, patch.blendMode);
          delete patch.blendMode;
        }
        if (typeof patch.clippingMask === 'boolean' && patch.clippingMask !== Boolean(layer.clippingMask)) {
          this.store.toggleLayerClippingMask(layerId);
          delete patch.clippingMask;
        }
        if (typeof patch.collapsed === 'boolean' && patch.collapsed !== Boolean(layer.collapsed)) {
          this.store.toggleLayerCollapsed(layerId);
          delete patch.collapsed;
        }
        if (Object.keys(patch).length > 0) {
          this.store.updateLayer(layerId, patch);
        }
        const updated = this.store.project().layers.find((l) => l.id === layerId);
        return { ok: true, layer: updated ? { ...updated } : null };
      }
      case 'select': {
        const layerId = asString(params['layerId']);
        if (!this.store.project().layers.some((l) => l.id === layerId)) {
          throw new AgentCommandError('NOT_FOUND', `Layer "${layerId}" not found.`);
        }
        this.store.selectLayer(layerId);
        return { ok: true, activeLayerId: layerId };
      }
      case 'duplicate': {
        const layerId = asOptionalString(params['layerId']) ?? this.store.activeLayerId();
        this.store.duplicateLayer(layerId);
        return { ok: true, activeLayerId: this.store.activeLayerId() };
      }
      case 'delete': {
        const layerId = asOptionalString(params['layerId']) ?? this.store.activeLayerId();
        this.store.deleteLayer(layerId);
        return { ok: true, activeLayerId: this.store.activeLayerId() };
      }
      case 'move': {
        const layerId = asOptionalString(params['layerId']) ?? this.store.activeLayerId();
        const direction = asString(params['direction']) === 'down' ? 'down' : 'up';
        this.store.moveLayer(layerId, direction);
        return { ok: true };
      }
      case 'reorder': {
        this.store.reorderLayerByTopIndex(
          Math.round(asNumber(params['fromTopIndex'])),
          Math.round(asNumber(params['toTopIndex']))
        );
        return { ok: true };
      }
      case 'merge_down': {
        const layerId = asOptionalString(params['layerId']) ?? this.store.activeLayerId();
        this.store.mergeLayerDown(layerId);
        return { ok: true, activeLayerId: this.store.activeLayerId() };
      }
      case 'flatten': {
        const layer = this.store.flattenVisibleLayers(asOptionalString(params['name']));
        return { ok: true, layer: layer ? { ...layer } : null };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown layer action: "${action}".`);
    }
  }

  private extractLayerPatch(params: Record<string, unknown>): Partial<Layer> {
    const patch: Partial<Layer> = {};
    if (typeof params['name'] === 'string') patch.name = params['name'];
    if (typeof params['visible'] === 'boolean') patch.visible = params['visible'];
    if (typeof params['locked'] === 'boolean') patch.locked = params['locked'];
    if (typeof params['alphaLock'] === 'boolean') patch.alphaLock = params['alphaLock'];
    if (typeof params['opacity'] === 'number') {
      patch.opacity = Math.max(0, Math.min(1, params['opacity']));
    }
    if (params['parentId'] === null || typeof params['parentId'] === 'string') {
      patch.parentId = params['parentId'];
    }
    if (typeof params['collapsed'] === 'boolean') patch.collapsed = params['collapsed'];
    if (typeof params['blendMode'] === 'string') {
      patch.blendMode = params['blendMode'] as BlendMode;
    }
    if (typeof params['clippingMask'] === 'boolean') patch.clippingMask = params['clippingMask'];
    return patch;
  }

  // ==================== 7. FRAMES, CEL LINKS, TAGS & PLAYBACK ====================

  private handleFrameAction(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const action = asString(params['action']);

    switch (action) {
      case 'select': {
        const idx = Math.round(asNumber(params['frameIndex']));
        this.store.selectFrame(idx);
        return { ok: true, activeFrameIndex: this.store.activeFrameIndex() };
      }
      case 'add': {
        const duplicateCurrent = asBoolean(params['duplicateCurrent'], false);
        const count = Math.max(1, Math.min(64, Math.round(asOptionalNumber(params['count']) ?? 1)));
        const durationMs = asOptionalNumber(params['durationMs']);
        for (let i = 0; i < count; i++) {
          this.store.addFrame(duplicateCurrent);
          if (durationMs !== undefined) {
            this.store.setFrameDuration(this.store.activeFrameIndex(), durationMs);
          }
        }
        return {
          ok: true,
          activeAnimationId: this.store.activeAnimationId(),
          activeFrameIndex: this.store.activeFrameIndex(),
          frameCount: this.store.activeFrames().length,
        };
      }
      case 'delete': {
        const idx = Math.round(asOptionalNumber(params['frameIndex']) ?? this.store.activeFrameIndex());
        this.store.deleteFrame(idx);
        return {
          ok: true,
          activeAnimationId: this.store.activeAnimationId(),
          activeFrameIndex: this.store.activeFrameIndex(),
          frameCount: this.store.activeFrames().length,
        };
      }
      case 'reorder': {
        this.store.reorderFrame(
          Math.round(asNumber(params['fromIndex'])),
          Math.round(asNumber(params['toIndex']))
        );
        return { ok: true, activeFrameIndex: this.store.activeFrameIndex() };
      }
      case 'set_duration': {
        const idx = Math.round(asOptionalNumber(params['frameIndex']) ?? this.store.activeFrameIndex());
        const durationMs = asNumber(params['durationMs']);
        this.store.setFrameDuration(idx, durationMs);
        return { ok: true, frameIndex: idx, durationMs: this.store.activeFrames()[idx]?.durationMs };
      }
      case 'apply_duration_all': {
        const durationMs = asNumber(params['durationMs']);
        this.store.applyDurationToAllFrames(durationMs);
        return { ok: true, durationMs };
      }
      case 'clear_cel': {
        const idx = Math.round(asOptionalNumber(params['frameIndex']) ?? this.store.activeFrameIndex());
        const lid = asOptionalString(params['layerId']) ?? this.store.activeLayerId();
        this.store.clearCel(idx, lid);
        return { ok: true, frameIndex: idx, layerId: lid };
      }
      case 'reverse_range': {
        this.store.reverseFrameRange(
          Math.round(asNumber(params['fromIndex'])),
          Math.round(asNumber(params['toIndex']))
        );
        return { ok: true };
      }
      case 'scale_durations': {
        this.store.scaleFrameDurations(
          Math.round(asNumber(params['fromIndex'])),
          Math.round(asNumber(params['toIndex'])),
          asNumber(params['factor'])
        );
        return { ok: true };
      }
      case 'clear_cel_range': {
        const lid = asOptionalString(params['layerId']) ?? this.store.activeLayerId();
        this.store.clearCelRange(
          lid,
          Math.round(asNumber(params['fromIndex'])),
          Math.round(asNumber(params['toIndex']))
        );
        return { ok: true };
      }
      case 'duplicate_range': {
        this.store.duplicateFrameRange(
          Math.round(asNumber(params['fromIndex'])),
          Math.round(asNumber(params['toIndex']))
        );
        return { ok: true, frameCount: this.store.activeFrames().length };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown frame action: "${action}".`);
    }
  }

  private handleCelLinkAction(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const action = asString(params['action']);
    const layerId = asOptionalString(params['layerId']) ?? this.store.activeLayerId();

    if (action === 'link') {
      const rawIndices = params['frameIndices'];
      if (!Array.isArray(rawIndices)) {
        throw new AgentCommandError('INVALID_PARAMS', '"frameIndices" must be an array of frame numbers.');
      }
      const indices = rawIndices.filter((n): n is number => typeof n === 'number').map((n) => Math.round(n));
      const linkId = this.store.linkCels(layerId, indices);
      return { ok: linkId !== null, linkId, layerId, frameIndices: indices };
    }
    if (action === 'unlink') {
      const frameIndex = Math.round(asOptionalNumber(params['frameIndex']) ?? this.store.activeFrameIndex());
      this.store.unlinkCel(layerId, frameIndex);
      return { ok: true, layerId, frameIndex };
    }
    throw new AgentCommandError('INVALID_PARAMS', `Unknown cel_link action: "${action}".`);
  }

  private handleAnimationAction(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const action = asString(params['action']);

    switch (action) {
      case 'select': {
        const animationId = asString(params['animationId']);
        const exists = this.store.project().animations.some((a) => a.id === animationId);
        if (!exists) {
          throw new AgentCommandError('NOT_FOUND', `Animation "${animationId}" not found.`);
        }
        this.store.selectAnimation(animationId);
        return {
          ok: true,
          activeAnimationId: this.store.activeAnimationId(),
          activeFrameIndex: this.store.activeFrameIndex(),
        };
      }
      case 'add': {
        const modeRaw = asOptionalString(params['playbackMode']);
        const playbackMode: PlaybackMode | undefined =
          modeRaw === 'forward' || modeRaw === 'reverse' || modeRaw === 'pingpong'
            ? modeRaw
            : undefined;
        const created = this.store.addAnimation({
          name: asOptionalString(params['name']),
          color: asOptionalString(params['color']),
          playbackMode,
          duplicateCurrentFrame: asBoolean(params['duplicateCurrentFrame'], false),
        });
        return {
          ok: true,
          animation: {
            id: created.id,
            name: created.name,
            color: created.color,
            playbackMode: created.playbackMode,
            frameCount: created.frames.length,
          },
        };
      }
      case 'update': {
        const animationId = asOptionalString(params['animationId']) ?? this.store.activeAnimationId();
        const modeRaw = asOptionalString(params['playbackMode']);
        const playbackMode: PlaybackMode | undefined =
          modeRaw === 'forward' || modeRaw === 'reverse' || modeRaw === 'pingpong'
            ? modeRaw
            : undefined;
        const ok = this.store.updateAnimation(animationId, {
          name: asOptionalString(params['name']),
          color: asOptionalString(params['color']),
          playbackMode,
        });
        if (!ok) {
          throw new AgentCommandError('NOT_FOUND', `Animation "${animationId}" not found.`);
        }
        const updated = this.store.project().animations.find((a) => a.id === animationId)!;
        return {
          ok: true,
          animation: {
            id: updated.id,
            name: updated.name,
            color: updated.color,
            playbackMode: updated.playbackMode,
            frameCount: updated.frames.length,
          },
        };
      }
      case 'duplicate': {
        const animationId = asOptionalString(params['animationId']) ?? this.store.activeAnimationId();
        const copy = this.store.duplicateAnimation(animationId);
        if (!copy) {
          throw new AgentCommandError('NOT_FOUND', `Animation "${animationId}" not found.`);
        }
        return {
          ok: true,
          animation: {
            id: copy.id,
            name: copy.name,
            color: copy.color,
            playbackMode: copy.playbackMode,
            frameCount: copy.frames.length,
          },
        };
      }
      case 'delete': {
        const animationId = asOptionalString(params['animationId']) ?? this.store.activeAnimationId();
        const ok = this.store.deleteAnimation(animationId);
        if (!ok) {
          throw new AgentCommandError(
            'INVALID_PARAMS',
            `Cannot delete animation "${animationId}" (not found or last remaining animation).`
          );
        }
        return {
          ok: true,
          activeAnimationId: this.store.activeAnimationId(),
          animationCount: this.store.project().animations.length,
        };
      }
      case 'reorder': {
        this.store.reorderAnimation(
          Math.round(asNumber(params['fromIndex'])),
          Math.round(asNumber(params['toIndex']))
        );
        return {
          ok: true,
          animationIds: this.store.project().animations.map((a) => a.id),
        };
      }
      case 'transfer_frames': {
        const targetAnimationId = asString(params['targetAnimationId']);
        const fromIndex = Math.round(asNumber(params['fromIndex']));
        const toIndex = Math.round(asNumber(params['toIndex']));
        const move = asBoolean(params['move'], false);
        const ok = this.store.transferFramesToAnimation(fromIndex, toIndex, targetAnimationId, move);
        if (!ok) {
          throw new AgentCommandError(
            'INVALID_PARAMS',
            'Could not transfer frames (check targetAnimationId and ensure source keeps at least 1 frame).'
          );
        }
        return { ok: true, activeFrameIndex: this.store.activeFrameIndex() };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown animation action: "${action}".`);
    }
  }

  private handleLegacyTagAction(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const action = asString(params['action']);

    switch (action) {
      case 'add': {
        const created = this.store.addAnimation({
          name: asString(params['name'], 'Anim'),
          color: asString(params['color'], '#38d9a9'),
          duplicateCurrentFrame: false,
        });
        return {
          ok: true,
          tag: {
            id: created.id,
            name: created.name,
            color: created.color,
            fromFrame: 0,
            toFrame: created.frames.length - 1,
          },
        };
      }
      case 'update': {
        const tagId = asString(params['tagId']);
        const ok = this.store.updateAnimation(tagId, {
          name: asOptionalString(params['name']),
          color: asOptionalString(params['color']),
        });
        if (!ok) throw new AgentCommandError('NOT_FOUND', `Animation "${tagId}" not found.`);
        const updated = this.store.project().animations.find((a) => a.id === tagId)!;
        return {
          ok: true,
          tag: {
            id: updated.id,
            name: updated.name,
            color: updated.color,
            fromFrame: 0,
            toFrame: updated.frames.length - 1,
          },
        };
      }
      case 'delete': {
        const tagId = asString(params['tagId']);
        this.store.deleteAnimation(tagId);
        return { ok: true };
      }
      case 'set_active': {
        const tagId = params['tagId'] === null ? null : asOptionalString(params['tagId']) ?? null;
        if (tagId) {
          this.store.selectAnimation(tagId);
        }
        return { ok: true, activeAnimationId: this.store.activeAnimationId() };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown tag action: "${action}".`);
    }
  }

  private handlePlaybackAction(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const action = asString(params['action']);

    switch (action) {
      case 'play':
        this.store.startPlayback();
        return { ok: true, isPlaying: this.store.isPlaying() };
      case 'pause':
        this.store.stopPlayback();
        return { ok: true, isPlaying: this.store.isPlaying() };
      case 'toggle':
        this.store.togglePlayback();
        return { ok: true, isPlaying: this.store.isPlaying() };
      case 'step': {
        const delta = Math.round(asNumber(params['delta'], 1));
        this.store.stepFrame(delta);
        return { ok: true, activeFrameIndex: this.store.activeFrameIndex() };
      }
      case 'set_mode': {
        const mode = asString(params['mode']);
        if (mode !== 'forward' && mode !== 'reverse' && mode !== 'pingpong') {
          throw new AgentCommandError('INVALID_PARAMS', `Invalid playback mode: "${mode}".`);
        }
        this.store.setPlaybackMode(mode as PlaybackMode);
        return { ok: true, playbackMode: mode };
      }
      case 'configure_onion_skin': {
        this.store.onionSkin.update((curr) => ({
          enabled: typeof params['enabled'] === 'boolean' ? params['enabled'] : curr.enabled,
          prevFrames:
            typeof params['prevFrames'] === 'number'
              ? Math.max(0, Math.min(8, Math.round(params['prevFrames'])))
              : curr.prevFrames,
          nextFrames:
            typeof params['nextFrames'] === 'number'
              ? Math.max(0, Math.min(8, Math.round(params['nextFrames'])))
              : curr.nextFrames,
          opacity:
            typeof params['opacity'] === 'number'
              ? Math.max(0.05, Math.min(1, params['opacity']))
              : curr.opacity,
          tint: typeof params['tint'] === 'boolean' ? params['tint'] : curr.tint,
          allLayers: typeof params['allLayers'] === 'boolean' ? params['allLayers'] : curr.allLayers,
          inFront: typeof params['inFront'] === 'boolean' ? params['inFront'] : curr.inFront,
          loop: typeof params['loop'] === 'boolean' ? params['loop'] : curr.loop,
        }));
        return { ok: true, onionSkin: { ...this.store.onionSkin() } };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown playback action: "${action}".`);
    }
  }

  // ==================== 8. PALETTE & COLOR ====================

  private async handlePaletteAction(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const action = asString(params['action']);

    if (action === 'list_presets') {
      return { presets: PALETTE_PRESETS };
    }

    this.requireActiveProject();

    switch (action) {
      case 'set_colors': {
        const primary = asOptionalString(params['primary']);
        const secondary = asOptionalString(params['secondary']);
        if (primary) this.store.primaryColor.set(primary);
        if (secondary) this.store.secondaryColor.set(secondary);
        return {
          ok: true,
          primaryColor: this.store.primaryColor(),
          secondaryColor: this.store.secondaryColor(),
        };
      }
      case 'swap':
        this.store.swapColors();
        return {
          ok: true,
          primaryColor: this.store.primaryColor(),
          secondaryColor: this.store.secondaryColor(),
        };
      case 'eyedropper': {
        const x = Math.round(asNumber(params['x']));
        const y = Math.round(asNumber(params['y']));
        const comp = this.store.editingComponent();
        let rgba;
        if (comp) {
          const cfIdx = Math.max(
            0,
            Math.min(this.store.editingComponentFrameIndex(), (comp.frames?.length ?? 1) - 1)
          );
          const buf = comp.frames && comp.frames.length > 0 ? comp.frames[cfIdx].pixels : comp.pixels;
          rgba = getPixel(buf, comp.width, comp.height, x, y);
        } else {
          const fIdx = Math.round(asOptionalNumber(params['frameIndex']) ?? this.store.activeFrameIndex());
          const composed = this.store.compositeProjectFrame(fIdx);
          rgba = getPixel(composed, this.store.project().width, this.store.project().height, x, y);
        }
        if (!rgba || rgba.a === 0) {
          return { ok: true, hex: null, rgba: rgba ?? null };
        }
        const hex = rgbaToHex(rgba.r, rgba.g, rgba.b);
        if (asBoolean(params['apply'], true)) {
          if (asBoolean(params['secondary'], false)) {
            this.store.secondaryColor.set(hex);
          } else {
            this.store.primaryColor.set(hex);
          }
        }
        return { ok: true, hex, rgba };
      }
      case 'add':
        this.store.addColorToPalette(asString(params['color']));
        return { ok: true, palette: [...this.store.project().palette] };
      case 'remove':
        this.store.removeColorFromPalette(asString(params['color']));
        return { ok: true, palette: [...this.store.project().palette] };
      case 'set': {
        const colors = Array.isArray(params['colors'])
          ? params['colors'].filter((c): c is string => typeof c === 'string')
          : [];
        this.store.setPaletteColors(colors);
        return { ok: true, palette: [...this.store.project().palette] };
      }
      case 'reorder':
        this.store.reorderPaletteColor(
          Math.round(asNumber(params['fromIndex'])),
          Math.round(asNumber(params['toIndex']))
        );
        return { ok: true, palette: [...this.store.project().palette] };
      case 'replace':
        this.store.replacePaletteColor(Math.round(asNumber(params['index'])), asString(params['color']));
        return { ok: true, palette: [...this.store.project().palette] };
      case 'apply_preset': {
        const presetId = asString(params['presetId']);
        const preset = PALETTE_PRESETS.find((p) => p.id === presetId);
        if (!preset) {
          throw new AgentCommandError('NOT_FOUND', `Palette preset "${presetId}" not found.`);
        }
        this.store.setPaletteColors(preset.colors);
        return { ok: true, presetId, palette: [...this.store.project().palette] };
      }
      case 'generate_hue_ramp': {
        const ramp = this.store.addHueShiftedRamp(
          asString(params['baseColor']),
          Math.round(asOptionalNumber(params['darkSteps']) ?? 2),
          Math.round(asOptionalNumber(params['lightSteps']) ?? 2)
        );
        return { ok: true, ramp, palette: [...this.store.project().palette] };
      }
      case 'extract_from_frame': {
        const fIdx = Math.round(asOptionalNumber(params['frameIndex']) ?? this.store.activeFrameIndex());
        const maxColors = Math.max(1, Math.min(64, Math.round(asOptionalNumber(params['maxColors']) ?? 16)));
        const composed = this.store.compositeProjectFrame(fIdx);
        const colors = extractPaletteFromRgba(composed, maxColors);
        if (asBoolean(params['apply'], true)) {
          this.store.importPaletteColors(colors, asBoolean(params['replace'], false));
        }
        return { ok: true, extracted: colors, palette: [...this.store.project().palette] };
      }
      case 'import_file': {
        const path = asString(params['path']);
        const content = await this.fileIo.readTextFileDirect(path);
        const colors = parsePaletteFile(path, content);
        this.store.importPaletteColors(colors, asBoolean(params['replace'], false));
        return { ok: true, importedCount: colors.length, palette: [...this.store.project().palette] };
      }
      case 'export_file': {
        const path = asString(params['path']);
        const format = asString(params['format'], 'gpl') === 'hex' ? 'hex' : 'gpl';
        await this.fileIo.exportPaletteToPath(
          this.store.project().name,
          this.store.project().palette,
          format,
          path
        );
        return { ok: true, path, format };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown palette action: "${action}".`);
    }
  }

  // ==================== 9. COMPONENTS, GLOBAL LIBRARY & INSTANCES ====================

  private async handleComponentAction(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const action = asString(params['action']);

    if (action === 'list_global') {
      const items = await this.globalLibrary.load();
      return {
        items: items.map((i) => ({
          id: i.id,
          name: i.name,
          width: i.width,
          height: i.height,
          folder: i.folder,
          tags: [...i.tags],
          frameCount: i.framesB64.length,
        })),
      };
    }

    if (action === 'delete_from_global') {
      await this.store.deleteFromGlobalLibrary(asString(params['globalId']));
      return { ok: true };
    }

    this.requireActiveProject();

    switch (action) {
      case 'create_from_selection': {
        const comp = this.store.createComponentFromSelectionOrLayer(asOptionalString(params['name']));
        if (!comp) {
          throw new AgentCommandError('INVALID_PARAMS', 'Selection or active layer is empty.');
        }
        return { ok: true, componentId: comp.id, name: comp.name, width: comp.width, height: comp.height };
      }
      case 'create_blank': {
        const comp = this.store.createBlankComponent(
          asString(params['name'], 'Component'),
          Math.round(asNumber(params['width'], 16)),
          Math.round(asNumber(params['height'], 16))
        );
        return { ok: true, componentId: comp.id, name: comp.name, width: comp.width, height: comp.height };
      }
      case 'update_meta': {
        const compId = asString(params['componentId']);
        this.store.updateComponentMeta(compId, {
          name: asOptionalString(params['name']),
          folder: asOptionalString(params['folder']),
          tags: Array.isArray(params['tags'])
            ? params['tags'].filter((t): t is string => typeof t === 'string')
            : undefined,
        });
        return { ok: true };
      }
      case 'delete':
        this.store.deleteComponent(asString(params['componentId']));
        return { ok: true };
      case 'enter_edit':
        this.store.enterComponentEditMode(asString(params['componentId']));
        return { ok: true, editingComponentId: this.store.editingComponentId() };
      case 'exit_edit':
        this.store.exitComponentEditMode();
        return { ok: true };
      case 'select_frame':
        this.store.selectComponentFrame(Math.round(asNumber(params['frameIndex'])));
        return { ok: true, editingComponentFrameIndex: this.store.editingComponentFrameIndex() };
      case 'add_frame': {
        const compId = asOptionalString(params['componentId']) ?? this.store.editingComponentId();
        if (!compId) throw new AgentCommandError('INVALID_PARAMS', 'Provide componentId.');
        const frame = this.store.addComponentFrame(compId, asBoolean(params['duplicateCurrent'], false));
        return { ok: frame !== null, frameId: frame?.id ?? null };
      }
      case 'delete_frame': {
        const compId = asOptionalString(params['componentId']) ?? this.store.editingComponentId();
        if (!compId) throw new AgentCommandError('INVALID_PARAMS', 'Provide componentId.');
        this.store.deleteComponentFrame(compId, Math.round(asNumber(params['frameIndex'])));
        return { ok: true };
      }
      case 'set_frame_duration': {
        const compId = asOptionalString(params['componentId']) ?? this.store.editingComponentId();
        if (!compId) throw new AgentCommandError('INVALID_PARAMS', 'Provide componentId.');
        this.store.setComponentFrameDuration(
          compId,
          Math.round(asNumber(params['frameIndex'])),
          asNumber(params['durationMs'])
        );
        return { ok: true };
      }
      case 'save_to_global': {
        const saved = await this.store.saveComponentToGlobalLibrary(asString(params['componentId']));
        return { ok: saved !== null, globalId: saved?.id ?? null };
      }
      case 'import_from_global': {
        const imported = await this.store.importComponentFromGlobalLibrary(asString(params['globalId']));
        return { ok: imported !== null, componentId: imported?.id ?? null };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown component action: "${action}".`);
    }
  }

  private handleInstanceAction(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const action = asString(params['action']);

    switch (action) {
      case 'instantiate': {
        const compId = asString(params['componentId']);
        if (asOptionalString(params['layerId'])) {
          this.store.selectLayer(asString(params['layerId']));
        }
        const allFrames = asBoolean(params['allFrames'], false);
        this.store.instantiateComponent(compId, allFrames);
        const instId = this.store.selectedInstanceId();
        const patch: Partial<ComponentInstance> = {};
        if (typeof params['x'] === 'number') patch.x = Math.round(params['x']);
        if (typeof params['y'] === 'number') patch.y = Math.round(params['y']);
        if (typeof params['flipX'] === 'boolean') patch.flipX = params['flipX'];
        if (typeof params['flipY'] === 'boolean') patch.flipY = params['flipY'];
        if (typeof params['opacity'] === 'number') patch.opacity = Math.max(0, Math.min(1, params['opacity']));
        if (typeof params['frameOffset'] === 'number') patch.frameOffset = Math.round(params['frameOffset']);
        if (typeof params['animated'] === 'boolean') patch.animated = params['animated'];
        if (instId && Object.keys(patch).length > 0) {
          this.store.updateInstance(instId, patch, false);
        }
        return { ok: true, instanceId: instId };
      }
      case 'select': {
        const id = params['instanceId'] === null ? null : asOptionalString(params['instanceId']) ?? null;
        this.store.selectedInstanceId.set(id);
        return { ok: true, selectedInstanceId: id };
      }
      case 'update': {
        const instId = asString(params['instanceId']);
        const patch: Partial<ComponentInstance> = {};
        if (typeof params['x'] === 'number') patch.x = Math.round(params['x']);
        if (typeof params['y'] === 'number') patch.y = Math.round(params['y']);
        if (typeof params['flipX'] === 'boolean') patch.flipX = params['flipX'];
        if (typeof params['flipY'] === 'boolean') patch.flipY = params['flipY'];
        if (typeof params['opacity'] === 'number') patch.opacity = Math.max(0, Math.min(1, params['opacity']));
        if (typeof params['frameOffset'] === 'number') patch.frameOffset = Math.round(params['frameOffset']);
        if (typeof params['animated'] === 'boolean') patch.animated = params['animated'];
        if (typeof params['layerId'] === 'string') patch.layerId = params['layerId'];
        this.store.updateInstance(instId, patch, true);
        return { ok: true };
      }
      case 'delete':
        this.store.deleteInstance(asString(params['instanceId']));
        return { ok: true };
      case 'rasterize':
        this.store.rasterizeInstance(asString(params['instanceId']));
        return { ok: true };
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown instance action: "${action}".`);
    }
  }

  // ==================== 10. GAME PIPELINE METADATA ====================

  private handleMetadataAction(params: Record<string, unknown>): Record<string, unknown> {
    this.requireActiveProject();
    const action = asString(params['action']);

    switch (action) {
      case 'set_pivot': {
        if (asBoolean(params['clear'], false) || params['pivot'] === null) {
          this.store.setProjectPivot(null);
          return { ok: true, pivot: null };
        }
        const preset = asOptionalString(params['preset']);
        if (preset === 'center') {
          const p = this.store.project();
          this.store.setProjectPivot({ x: Math.floor(p.width / 2), y: Math.floor(p.height / 2) });
        } else if (preset === 'bottom-center') {
          const p = this.store.project();
          this.store.setProjectPivot({ x: Math.floor(p.width / 2), y: p.height - 1 });
        } else {
          this.store.setProjectPivot({ x: asNumber(params['x']), y: asNumber(params['y']) });
        }
        return { ok: true, pivot: this.store.project().pivot };
      }
      case 'add_box': {
        this.applyOptionalTarget(params);
        const kind: MetadataBoxKind = asString(params['kind']) === 'hurtbox' ? 'hurtbox' : 'hitbox';
        const created = this.store.addMetadataBox(kind, {
          name: asString(params['name'], kind === 'hitbox' ? 'Hitbox' : 'Hurtbox'),
          x: Math.round(asNumber(params['x'])),
          y: Math.round(asNumber(params['y'])),
          w: Math.max(1, Math.round(asNumber(params['w']))),
          h: Math.max(1, Math.round(asNumber(params['h']))),
          color: asOptionalString(params['color']),
        });
        return { ok: created !== null, box: created };
      }
      case 'update_box': {
        this.applyOptionalTarget(params);
        const kind: MetadataBoxKind = asString(params['kind']) === 'hurtbox' ? 'hurtbox' : 'hitbox';
        const id = asString(params['id']);
        this.store.updateMetadataBox(kind, id, {
          ...(typeof params['name'] === 'string' ? { name: params['name'] } : {}),
          ...(typeof params['x'] === 'number' ? { x: Math.round(params['x']) } : {}),
          ...(typeof params['y'] === 'number' ? { y: Math.round(params['y']) } : {}),
          ...(typeof params['w'] === 'number' ? { w: Math.max(1, Math.round(params['w'])) } : {}),
          ...(typeof params['h'] === 'number' ? { h: Math.max(1, Math.round(params['h'])) } : {}),
          ...(typeof params['color'] === 'string' ? { color: params['color'] } : {}),
        });
        return { ok: true };
      }
      case 'delete_box': {
        this.applyOptionalTarget(params);
        const kind: MetadataBoxKind = asString(params['kind']) === 'hurtbox' ? 'hurtbox' : 'hitbox';
        this.store.deleteMetadataBox(kind, asString(params['id']));
        return { ok: true };
      }
      case 'add_socket': {
        this.applyOptionalTarget(params);
        const created = this.store.addSocket({
          name: asString(params['name'], 'Socket'),
          x: Math.round(asNumber(params['x'])),
          y: Math.round(asNumber(params['y'])),
          color: asOptionalString(params['color']),
        });
        return { ok: created !== null, socket: created };
      }
      case 'update_socket': {
        this.applyOptionalTarget(params);
        this.store.updateSocket(asString(params['id']), {
          ...(typeof params['name'] === 'string' ? { name: params['name'] } : {}),
          ...(typeof params['x'] === 'number' ? { x: Math.round(params['x']) } : {}),
          ...(typeof params['y'] === 'number' ? { y: Math.round(params['y']) } : {}),
          ...(typeof params['color'] === 'string' ? { color: params['color'] } : {}),
        });
        return { ok: true };
      }
      case 'delete_socket': {
        this.applyOptionalTarget(params);
        this.store.deleteSocket(asString(params['id']));
        return { ok: true };
      }
      case 'add_slice': {
        const created = this.store.addNineSlice({
          name: asString(params['name'], 'Slice'),
          x: Math.round(asNumber(params['x'], 0)),
          y: Math.round(asNumber(params['y'], 0)),
          w: Math.max(1, Math.round(asNumber(params['w'], this.store.project().width))),
          h: Math.max(1, Math.round(asNumber(params['h'], this.store.project().height))),
          left: Math.max(0, Math.round(asNumber(params['left'], 2))),
          right: Math.max(0, Math.round(asNumber(params['right'], 2))),
          top: Math.max(0, Math.round(asNumber(params['top'], 2))),
          bottom: Math.max(0, Math.round(asNumber(params['bottom'], 2))),
        });
        return { ok: true, slice: created };
      }
      case 'update_slice': {
        this.store.updateNineSlice(asString(params['id']), {
          ...(typeof params['name'] === 'string' ? { name: params['name'] } : {}),
          ...(typeof params['x'] === 'number' ? { x: Math.round(params['x']) } : {}),
          ...(typeof params['y'] === 'number' ? { y: Math.round(params['y']) } : {}),
          ...(typeof params['w'] === 'number' ? { w: Math.max(1, Math.round(params['w'])) } : {}),
          ...(typeof params['h'] === 'number' ? { h: Math.max(1, Math.round(params['h'])) } : {}),
          ...(typeof params['left'] === 'number' ? { left: Math.max(0, Math.round(params['left'])) } : {}),
          ...(typeof params['right'] === 'number' ? { right: Math.max(0, Math.round(params['right'])) } : {}),
          ...(typeof params['top'] === 'number' ? { top: Math.max(0, Math.round(params['top'])) } : {}),
          ...(typeof params['bottom'] === 'number' ? { bottom: Math.max(0, Math.round(params['bottom'])) } : {}),
        });
        return { ok: true };
      }
      case 'delete_slice':
        this.store.deleteNineSlice(asString(params['id']));
        return { ok: true };
      case 'set_overlay':
        this.store.showMetadataOverlay.set(asBoolean(params['visible'], true));
        return { ok: true, showMetadataOverlay: this.store.showMetadataOverlay() };
      case 'set_submode':
        this.store.metadataSubmode.set(asString(params['submode']) as MetadataToolSubmode);
        return { ok: true, metadataSubmode: this.store.metadataSubmode() };
      case 'select': {
        const id = params['id'] === null ? null : asOptionalString(params['id']) ?? null;
        this.store.selectedMetadataId.set(id);
        return { ok: true, selectedMetadataId: id };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown metadata action: "${action}".`);
    }
  }

  // ==================== 11. REFERENCES ====================

  private async handleReferenceAction(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    this.requireActiveProject();
    const action = asString(params['action']);

    switch (action) {
      case 'add_from_file': {
        const loaded = await this.fileIo.readImageFromPath(asString(params['path']));
        this.store.addReference(
          asOptionalString(params['name']) ?? loaded.name,
          loaded.dataUrl,
          loaded.width,
          loaded.height
        );
        const added = this.store.project().references[this.store.project().references.length - 1];
        return { ok: true, referenceId: added?.id ?? null };
      }
      case 'add_from_data_url': {
        const dataUrl = asString(params['dataUrl']);
        const decoded = await this.fileIo.decodeImageDataUrlToRgba(dataUrl);
        this.store.addReference(
          asString(params['name'], 'Reference'),
          dataUrl,
          asOptionalNumber(params['width']) ?? decoded.width,
          asOptionalNumber(params['height']) ?? decoded.height
        );
        const added = this.store.project().references[this.store.project().references.length - 1];
        return { ok: true, referenceId: added?.id ?? null };
      }
      case 'snapshot_frame': {
        this.store.snapshotCurrentFrameAsReference();
        const added = this.store.project().references[this.store.project().references.length - 1];
        return { ok: true, referenceId: added?.id ?? null };
      }
      case 'update': {
        const refId = asString(params['referenceId']);
        this.store.updateReference(refId, {
          ...(typeof params['name'] === 'string' ? { name: params['name'] } : {}),
          ...(typeof params['opacity'] === 'number' ? { opacity: Math.max(0.05, Math.min(1, params['opacity'])) } : {}),
          ...(typeof params['flipX'] === 'boolean' ? { flipX: params['flipX'] } : {}),
          ...(typeof params['showOnCanvas'] === 'boolean' ? { showOnCanvas: params['showOnCanvas'] } : {}),
          ...(typeof params['canvasOffsetX'] === 'number' ? { canvasOffsetX: Math.round(params['canvasOffsetX']) } : {}),
          ...(typeof params['canvasOffsetY'] === 'number' ? { canvasOffsetY: Math.round(params['canvasOffsetY']) } : {}),
          ...(typeof params['canvasScale'] === 'number' ? { canvasScale: Math.max(0.1, Math.min(10, params['canvasScale'])) } : {}),
        });
        return { ok: true };
      }
      case 'delete':
        this.store.deleteReference(asString(params['referenceId']));
        return { ok: true };
      case 'set_floating': {
        const id = params['referenceId'] === null ? null : asOptionalString(params['referenceId']) ?? null;
        this.store.floatingReferenceId.set(id);
        return { ok: true, floatingReferenceId: id };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown reference action: "${action}".`);
    }
  }

  // ==================== 12. HISTORY ====================

  private handleHistoryAction(params: Record<string, unknown>): Record<string, unknown> {
    const action = asString(params['action'], 'list');

    switch (action) {
      case 'list':
        return {
          canUndo: this.store.canUndo(),
          canRedo: this.store.canRedo(),
          entries: this.store.historyEntries(),
        };
      case 'undo': {
        const steps = Math.max(1, Math.min(100, Math.round(asOptionalNumber(params['steps']) ?? 1)));
        for (let i = 0; i < steps; i++) this.store.undo();
        return { ok: true, steps, canUndo: this.store.canUndo(), canRedo: this.store.canRedo() };
      }
      case 'redo': {
        const steps = Math.max(1, Math.min(100, Math.round(asOptionalNumber(params['steps']) ?? 1)));
        for (let i = 0; i < steps; i++) this.store.redo();
        return { ok: true, steps, canUndo: this.store.canUndo(), canRedo: this.store.canRedo() };
      }
      case 'jump': {
        this.store.jumpToHistory(Math.round(asNumber(params['index'])));
        return { ok: true, canUndo: this.store.canUndo(), canRedo: this.store.canRedo() };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown history action: "${action}".`);
    }
  }

  // ==================== 13. EXPORT ====================

  private async handleExportAsset(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    this.requireActiveProject();
    const proj = this.store.project();
    const formatRaw = asString(params['format'], 'spritesheet');
    if (
      formatRaw !== 'spritesheet' &&
      formatRaw !== 'gif' &&
      formatRaw !== 'png' &&
      formatRaw !== 'png-sequence'
    ) {
      throw new AgentCommandError('INVALID_PARAMS', `Unsupported export format: "${formatRaw}".`);
    }

    const scaleRaw = asOptionalNumber(params['scale']) ?? 1;
    const scale = ([1, 2, 4, 8].includes(scaleRaw) ? scaleRaw : 1) as ExportOptions['scale'];
    const layoutRaw = asOptionalString(params['layout']) ?? 'horizontal';
    const layout = (
      layoutRaw === 'vertical' || layoutRaw === 'grid' ? layoutRaw : 'horizontal'
    ) as ExportOptions['layout'];

    const options: ExportOptions = {
      format: formatRaw,
      layout,
      scale,
      padding: Math.max(0, Math.round(asOptionalNumber(params['padding']) ?? 0)),
      includeJson: asBoolean(params['includeJson'], true),
      animationId:
        asOptionalString(params['animationId']) ?? asOptionalString(params['tagId']) ?? null,
      splitByAnimation: asBoolean(params['splitByAnimation'], asBoolean(params['splitByTag'], false)),
      splitByLayer: asBoolean(params['splitByLayer'], false),
      includeMetadata: asBoolean(params['includeMetadata'], true),
    };

    const outputPath = asOptionalString(params['outputPath']);
    const outputDir = asOptionalString(params['outputDir']);

    if (outputPath || outputDir) {
      const res = await this.fileIo.exportAssetToDisk(
        proj,
        this.store.activeFrameIndex(),
        options,
        { outputPath, outputDir },
        this.store.activeAnimationId()
      );
      return { ok: true, files: res.files, metadata: res.metadata };
    }

    if (asBoolean(params['returnBase64'], false)) {
      if (formatRaw === 'spritesheet') {
        const sheet = await this.fileIo.renderSpriteSheetToPngBase64(proj, options);
        return { ok: true, mimeType: 'image/png', ...sheet };
      }
      if (formatRaw === 'png') {
        const rendered = await this.fileIo.renderFrameToPngBase64(
          proj,
          this.store.activeFrameIndex(),
          { scale, background: 'transparent', animationId: this.store.activeAnimationId() }
        );
        return { ok: true, mimeType: 'image/png', ...rendered };
      }
    }

    const saved = await this.fileIo.exportAsset(
      proj,
      this.store.activeFrameIndex(),
      options,
      this.store.activeAnimationId()
    );
    return { ok: saved };
  }

  // ==================== 14. UI & VIEWPORT ====================

  private handleUiAction(params: Record<string, unknown>): Record<string, unknown> {
    const action = asString(params['action']);

    switch (action) {
      case 'set_tool': {
        const tool = asString(params['tool']) as ToolType;
        this.store.activeTool.set(tool);
        return { ok: true, activeTool: this.store.activeTool() };
      }
      case 'set_tool_options': {
        if (typeof params['brushSize'] === 'number') {
          this.store.brushSize.set(Math.max(1, Math.min(32, Math.round(params['brushSize']))));
        }
        if (typeof params['pixelPerfect'] === 'boolean') {
          this.store.pixelPerfect.set(params['pixelPerfect']);
        }
        if (typeof params['shapeFilled'] === 'boolean') {
          this.store.shapeFilled.set(params['shapeFilled']);
        }
        if (typeof params['mirrorX'] === 'boolean') this.store.mirrorX.set(params['mirrorX']);
        if (typeof params['mirrorY'] === 'boolean') this.store.mirrorY.set(params['mirrorY']);
        if (typeof params['bucketContiguous'] === 'boolean') {
          this.store.bucketContiguous.set(params['bucketContiguous']);
        }
        if (typeof params['wandContiguous'] === 'boolean') {
          this.store.wandContiguous.set(params['wandContiguous']);
        }
        if (typeof params['ditherPattern'] === 'string') {
          this.store.ditherPattern.set(params['ditherPattern'] as DitherPattern);
        }
        if (typeof params['shadingMode'] === 'string') {
          this.store.shadingMode.set(params['shadingMode'] as ShadingMode);
        }
        if (typeof params['metadataSubmode'] === 'string') {
          this.store.metadataSubmode.set(params['metadataSubmode'] as MetadataToolSubmode);
        }
        if (typeof params['showMetadataOverlay'] === 'boolean') {
          this.store.showMetadataOverlay.set(params['showMetadataOverlay']);
        }
        return { ok: true };
      }
      case 'set_viewport': {
        if (asBoolean(params['fit'], false)) {
          this.store.pan.set({ x: 0, y: 0 });
          this.store.zoom.set(
            this.store.computeIdealZoom(
              this.store.activeCanvasWidth(),
              this.store.activeCanvasHeight()
            )
          );
        }
        if (typeof params['zoom'] === 'number') {
          this.store.zoom.set(Math.max(1, Math.min(40, params['zoom'])));
        }
        if (typeof params['panX'] === 'number' || typeof params['panY'] === 'number') {
          const curr = this.store.pan();
          this.store.pan.set({
            x: typeof params['panX'] === 'number' ? params['panX'] : curr.x,
            y: typeof params['panY'] === 'number' ? params['panY'] : curr.y,
          });
        }
        if (typeof params['showGrid'] === 'boolean') this.store.showGrid.set(params['showGrid']);
        if (typeof params['showPreviewWindow'] === 'boolean') {
          this.store.showPreviewWindow.set(params['showPreviewWindow']);
        }
        if (typeof params['previewScale'] === 'number') {
          this.store.previewScale.set(Math.max(1, Math.min(12, Math.round(params['previewScale']))));
        }
        return {
          ok: true,
          zoom: this.store.zoom(),
          pan: { ...this.store.pan() },
          showGrid: this.store.showGrid(),
        };
      }
      case 'set_layout': {
        if (asBoolean(params['reset'], false)) {
          this.store.rightDockWidth.set(308);
          this.store.rightDockCollapsed.set(false);
          this.store.timelineHeight.set(228);
          this.store.timelineCollapsed.set(false);
        }
        if (typeof params['rightDockTab'] === 'string') {
          this.store.rightDockTab.set(params['rightDockTab'] as RightDockTab);
        }
        if (typeof params['rightDockCollapsed'] === 'boolean') {
          this.store.rightDockCollapsed.set(params['rightDockCollapsed']);
        }
        if (typeof params['rightDockWidth'] === 'number') {
          this.store.rightDockWidth.set(Math.max(240, Math.min(480, Math.round(params['rightDockWidth']))));
        }
        if (typeof params['timelineCollapsed'] === 'boolean') {
          this.store.timelineCollapsed.set(params['timelineCollapsed']);
        }
        if (typeof params['timelineHeight'] === 'number') {
          this.store.timelineHeight.set(Math.max(150, Math.min(420, Math.round(params['timelineHeight']))));
        }
        return { ok: true };
      }
      case 'set_language': {
        const lang = asString(params['language']);
        if (lang !== 'en' && lang !== 'es') {
          throw new AgentCommandError('INVALID_PARAMS', `Unsupported language: "${lang}".`);
        }
        this.i18n.setLanguage(lang as AppLanguage);
        return { ok: true, language: lang };
      }
      case 'open_modal': {
        const modal = asString(params['modal']) as AgentModalName;
        this.uiActions?.openModal(modal, asOptionalString(params['sectionId']));
        return { ok: true, modal, handled: this.uiActions !== null };
      }
      case 'close_modals': {
        this.uiActions?.closeModals();
        return { ok: true, handled: this.uiActions !== null };
      }
      default:
        throw new AgentCommandError('INVALID_PARAMS', `Unknown ui action: "${action}".`);
    }
  }

  // ==================== 15. ATOMIC BATCH EXECUTION ====================

  private async handleBatch(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (this.batchDepth >= 2) {
      throw new AgentCommandError('INVALID_PARAMS', 'Nested batch depth limit exceeded.');
    }
    const commands = params['commands'];
    if (!Array.isArray(commands)) {
      throw new AgentCommandError('INVALID_PARAMS', '"commands" must be an array.');
    }

    const singleUndo = asBoolean(params['singleUndo'], true) && this.store.hasActiveProject();
    const stopOnError = asBoolean(params['stopOnError'], true);
    const undoLabel = asString(params['undoLabel'], 'AI Batch');

    this.batchDepth++;
    if (singleUndo) {
      this.store.beginUndoBatch(undoLabel);
    }

    const results: Array<{ index: number; method: string; ok: boolean; result?: unknown; error?: unknown }> = [];
    let failedCount = 0;

    try {
      for (let i = 0; i < commands.length; i++) {
        const entry = asRecord(commands[i]);
        const subMethod = asString(entry['method']);
        const subParams = asRecord(entry['params']);
        try {
          const res = await this.dispatch(subMethod, subParams);
          results.push({ index: i, method: subMethod, ok: true, result: res });
        } catch (err) {
          failedCount++;
          const payload =
            err instanceof AgentCommandError
              ? err.toPayload()
              : {
                  code: 'INTERNAL_ERROR',
                  message: err instanceof Error ? err.message : String(err),
                };
          results.push({ index: i, method: subMethod, ok: false, error: payload });
          if (stopOnError) {
            break;
          }
        }
      }
    } finally {
      if (singleUndo) {
        this.store.endUndoBatch();
      }
      this.batchDepth--;
    }

    return {
      ok: failedCount === 0,
      executed: results.length,
      failedCount,
      singleUndo,
      results,
    };
  }
}
