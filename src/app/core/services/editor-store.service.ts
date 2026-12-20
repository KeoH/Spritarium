import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import {
  AnimationTag,
  ComponentInstance,
  ComponentMaster,
  createId,
  FloatingSelection,
  Frame,
  Layer,
  OnionSkinConfig,
  PlaybackMode,
  Point,
  Rect,
  ReferenceItem,
  RightDockTab,
  SpriteProject,
  ToolType,
} from '../models/project.models';
import { createBlankProject, createStarterProject } from '../utils/demo-project';
import {
  blitPixels,
  clearRectPixels,
  clonePixels,
  compositeFrame,
  createEmptyPixels,
  cropPixels,
  flipPixelsH,
  flipPixelsV,
  getOpaqueBounds,
  pixelsToDataUrl,
} from '../utils/pixel-algorithms';

interface ProjectSnapshot {
  project: SpriteProject;
  activeLayerId: string;
  activeFrameIndex: number;
  editingComponentId: string | null;
}

const MAX_HISTORY = 50;

function cloneProject(proj: SpriteProject): SpriteProject {
  return {
    ...proj,
    layers: proj.layers.map((l) => ({ ...l })),
    frames: proj.frames.map((f) => {
      const cels: Record<string, Uint8ClampedArray> = {};
      for (const [lid, buf] of Object.entries(f.cels)) {
        cels[lid] = clonePixels(buf);
      }
      return {
        ...f,
        cels,
        instances: f.instances.map((i) => ({ ...i })),
      };
    }),
    tags: proj.tags.map((t) => ({ ...t })),
    components: proj.components.map((c) => ({
      ...c,
      pixels: clonePixels(c.pixels),
    })),
    references: proj.references.map((r) => ({ ...r })),
    palette: [...proj.palette],
  };
}

@Injectable({ providedIn: 'root' })
export class EditorStoreService {
  private readonly destroyRef = inject(DestroyRef);

  // Core project state
  readonly project = signal<SpriteProject>(createStarterProject());
  readonly revision = signal<number>(1);

  // Active editing targets
  readonly activeFrameIndex = signal<number>(0);
  readonly activeLayerId = signal<string>('');
  readonly editingComponentId = signal<string | null>(null);
  readonly selectedInstanceId = signal<string | null>(null);

  // Tooling & drawing options
  readonly activeTool = signal<ToolType>('pencil');
  readonly primaryColor = signal<string>('#38d9a9');
  readonly secondaryColor = signal<string>('#1a1c2c');
  readonly brushSize = signal<number>(1);
  readonly pixelPerfect = signal<boolean>(true);
  readonly shapeFilled = signal<boolean>(false);
  readonly mirrorX = signal<boolean>(false);
  readonly mirrorY = signal<boolean>(false);
  readonly showGrid = signal<boolean>(true);
  readonly zoom = signal<number>(14);
  readonly pan = signal<Point>({ x: 0, y: 0 });
  readonly hoverPixel = signal<Point | null>(null);

  // Selection state
  readonly selectionRect = signal<Rect | null>(null);
  readonly floatingSelection = signal<FloatingSelection | null>(null);
  private clipboard: { width: number; height: number; pixels: Uint8ClampedArray } | null = null;

  // Onion skinning
  readonly onionSkin = signal<OnionSkinConfig>({
    enabled: false,
    prevFrames: 2,
    nextFrames: 1,
    opacity: 0.35,
    tint: true,
    allLayers: true,
  });

  // Playback state
  readonly isPlaying = signal<boolean>(false);
  readonly playbackMode = signal<PlaybackMode>('forward');
  readonly activeTagId = signal<string | null>(null);
  readonly previewScale = signal<number>(4);
  readonly showPreviewWindow = signal<boolean>(true);

  // UI Dock state
  readonly rightDockTab = signal<RightDockTab>('layers');
  readonly statusMessage = signal<string>('Listo — Proyecto de ejemplo cargado');

  // Undo / Redo history
  private undoStack: ProjectSnapshot[] = [];
  private redoStack: ProjectSnapshot[] = [];
  readonly canUndo = signal<boolean>(false);
  readonly canRedo = signal<boolean>(false);

  // Playback internals
  private rafId: number | null = null;
  private lastPlaybackTime = 0;
  private playbackAccumMs = 0;
  private pingPongDir = 1;

  // Computed helpers
  readonly activeFrame = computed(() => {
    const p = this.project();
    const idx = Math.max(0, Math.min(this.activeFrameIndex(), p.frames.length - 1));
    return p.frames[idx];
  });

  readonly activeLayer = computed(() => {
    const p = this.project();
    return p.layers.find((l) => l.id === this.activeLayerId()) ?? p.layers[p.layers.length - 1];
  });

  readonly editingComponent = computed(() => {
    const id = this.editingComponentId();
    if (!id) return null;
    return this.project().components.find((c) => c.id === id) ?? null;
  });

  readonly activeCanvasWidth = computed(() => {
    const comp = this.editingComponent();
    return comp ? comp.width : this.project().width;
  });

  readonly activeCanvasHeight = computed(() => {
    const comp = this.editingComponent();
    return comp ? comp.height : this.project().height;
  });

  readonly activeTag = computed(() => {
    const id = this.activeTagId();
    if (!id) return null;
    return this.project().tags.find((t) => t.id === id) ?? null;
  });

  readonly selectedInstance = computed(() => {
    const id = this.selectedInstanceId();
    if (!id) return null;
    return this.activeFrame()?.instances.find((i) => i.id === id) ?? null;
  });

  readonly layersTopFirst = computed(() => {
    this.revision();
    return [...this.project().layers].reverse();
  });

  constructor() {
    const initial = this.project();
    // Select character body layer by default
    this.activeLayerId.set(initial.layers[1]?.id ?? initial.layers[0].id);

    this.destroyRef.onDestroy(() => {
      this.stopPlayback();
    });
  }

  notifyRevision(message?: string): void {
    this.revision.update((r) => r + 1);
    if (message) {
      this.statusMessage.set(message);
    }
  }

  // ==================== HISTORY ====================

  pushUndoSnapshot(): void {
    this.undoStack.push({
      project: cloneProject(this.project()),
      activeLayerId: this.activeLayerId(),
      activeFrameIndex: this.activeFrameIndex(),
      editingComponentId: this.editingComponentId(),
    });
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.syncHistoryFlags();
  }

  undo(): void {
    const snap = this.undoStack.pop();
    if (!snap) return;
    this.commitFloatingSelection(false);
    this.redoStack.push({
      project: cloneProject(this.project()),
      activeLayerId: this.activeLayerId(),
      activeFrameIndex: this.activeFrameIndex(),
      editingComponentId: this.editingComponentId(),
    });
    this.project.set(snap.project);
    this.activeLayerId.set(snap.activeLayerId);
    this.activeFrameIndex.set(snap.activeFrameIndex);
    this.editingComponentId.set(snap.editingComponentId);
    this.syncHistoryFlags();
    this.notifyRevision('Deshacer');
  }

  redo(): void {
    const snap = this.redoStack.pop();
    if (!snap) return;
    this.commitFloatingSelection(false);
    this.undoStack.push({
      project: cloneProject(this.project()),
      activeLayerId: this.activeLayerId(),
      activeFrameIndex: this.activeFrameIndex(),
      editingComponentId: this.editingComponentId(),
    });
    this.project.set(snap.project);
    this.activeLayerId.set(snap.activeLayerId);
    this.activeFrameIndex.set(snap.activeFrameIndex);
    this.editingComponentId.set(snap.editingComponentId);
    this.syncHistoryFlags();
    this.notifyRevision('Rehacer');
  }

  private syncHistoryFlags(): void {
    this.canUndo.set(this.undoStack.length > 0);
    this.canRedo.set(this.redoStack.length > 0);
  }

  // ==================== PROJECT LIFECYCLE ====================

  newProject(name: string, width: number, height: number): void {
    this.stopPlayback();
    this.clearSelection();
    this.editingComponentId.set(null);
    this.selectedInstanceId.set(null);
    this.activeTagId.set(null);
    const fresh = createBlankProject(name, width, height);
    this.project.set(fresh);
    this.activeLayerId.set(fresh.layers[0].id);
    this.activeFrameIndex.set(0);
    this.undoStack = [];
    this.redoStack = [];
    this.syncHistoryFlags();
    this.pan.set({ x: 0, y: 0 });
    this.zoom.set(this.computeIdealZoom(width, height));
    this.notifyRevision(`Nuevo proyecto "${fresh.name}" (${width}×${height})`);
  }

  loadProject(proj: SpriteProject): void {
    this.stopPlayback();
    this.clearSelection();
    this.editingComponentId.set(null);
    this.selectedInstanceId.set(null);
    this.activeTagId.set(null);
    this.project.set(proj);
    this.activeLayerId.set(proj.layers[proj.layers.length - 1]?.id ?? '');
    this.activeFrameIndex.set(0);
    this.undoStack = [];
    this.redoStack = [];
    this.syncHistoryFlags();
    this.pan.set({ x: 0, y: 0 });
    this.zoom.set(this.computeIdealZoom(proj.width, proj.height));
    this.notifyRevision(`Proyecto "${proj.name}" cargado`);
  }

  renameProject(name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.project.update((p) => ({ ...p, name: clean }));
    this.notifyRevision();
  }

  computeIdealZoom(w: number, h: number): number {
    const maxDim = Math.max(w, h);
    if (maxDim <= 16) return 22;
    if (maxDim <= 32) return 14;
    if (maxDim <= 64) return 8;
    if (maxDim <= 128) return 4;
    return 2;
  }

  // ==================== DRAWING TARGET BUFFER ====================

  getActiveEditableBuffer(): {
    buffer: Uint8ClampedArray;
    width: number;
    height: number;
    alphaLock: boolean;
    locked: boolean;
  } | null {
    const comp = this.editingComponent();
    if (comp) {
      return {
        buffer: comp.pixels,
        width: comp.width,
        height: comp.height,
        alphaLock: false,
        locked: false,
      };
    }

    const layer = this.activeLayer();
    const frame = this.activeFrame();
    const proj = this.project();
    if (!layer || !frame) return null;

    if (!frame.cels[layer.id]) {
      frame.cels[layer.id] = createEmptyPixels(proj.width, proj.height);
    }

    return {
      buffer: frame.cels[layer.id],
      width: proj.width,
      height: proj.height,
      alphaLock: layer.alphaLock,
      locked: layer.locked || !layer.visible,
    };
  }

  // ==================== COLOR & PALETTE ====================

  swapColors(): void {
    const p = this.primaryColor();
    this.primaryColor.set(this.secondaryColor());
    this.secondaryColor.set(p);
  }

  addColorToPalette(hex: string): void {
    const norm = hex.toLowerCase();
    const proj = this.project();
    if (proj.palette.includes(norm)) return;
    this.project.update((p) => ({ ...p, palette: [...p.palette, norm] }));
    this.notifyRevision(`Color ${norm} añadido a la paleta`);
  }

  removeColorFromPalette(hex: string): void {
    this.project.update((p) => ({
      ...p,
      palette: p.palette.filter((c) => c !== hex),
    }));
    this.notifyRevision();
  }

  setPaletteColors(colors: string[]): void {
    this.project.update((p) => ({ ...p, palette: [...colors] }));
    this.notifyRevision('Paleta actualizada');
  }

  // ==================== LAYERS ====================

  selectLayer(layerId: string): void {
    this.commitFloatingSelection(true);
    this.activeLayerId.set(layerId);
  }

  addLayer(name?: string): void {
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot();
    const proj = this.project();
    const newLayer: Layer = {
      id: createId('layer'),
      name: name ?? `Capa ${proj.layers.length + 1}`,
      visible: true,
      locked: false,
      alphaLock: false,
      opacity: 1,
    };
    const activeIdx = proj.layers.findIndex((l) => l.id === this.activeLayerId());
    const insertIdx = activeIdx >= 0 ? activeIdx + 1 : proj.layers.length;
    proj.layers.splice(insertIdx, 0, newLayer);
    for (const frame of proj.frames) {
      frame.cels[newLayer.id] = createEmptyPixels(proj.width, proj.height);
    }
    this.activeLayerId.set(newLayer.id);
    this.notifyRevision(`Capa "${newLayer.name}" creada`);
  }

  duplicateLayer(layerId: string): void {
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot();
    const proj = this.project();
    const idx = proj.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return;
    const src = proj.layers[idx];
    const copy: Layer = {
      ...src,
      id: createId('layer'),
      name: `${src.name} copia`,
    };
    proj.layers.splice(idx + 1, 0, copy);
    for (const frame of proj.frames) {
      const srcCel = frame.cels[layerId];
      frame.cels[copy.id] = srcCel ? clonePixels(srcCel) : createEmptyPixels(proj.width, proj.height);
      const copiedInstances = frame.instances
        .filter((i) => i.layerId === layerId)
        .map((i) => ({ ...i, id: createId('inst'), layerId: copy.id }));
      frame.instances.push(...copiedInstances);
    }
    this.activeLayerId.set(copy.id);
    this.notifyRevision(`Capa "${src.name}" duplicada`);
  }

  deleteLayer(layerId: string): void {
    const proj = this.project();
    if (proj.layers.length <= 1) return;
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot();
    const idx = proj.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return;
    const removed = proj.layers[idx];
    proj.layers.splice(idx, 1);
    for (const frame of proj.frames) {
      delete frame.cels[layerId];
      frame.instances = frame.instances.filter((i) => i.layerId !== layerId);
    }
    if (this.activeLayerId() === layerId) {
      const nextIdx = Math.max(0, Math.min(idx, proj.layers.length - 1));
      this.activeLayerId.set(proj.layers[nextIdx].id);
    }
    this.notifyRevision(`Capa "${removed.name}" eliminada`);
  }

  moveLayer(layerId: string, direction: 'up' | 'down'): void {
    const proj = this.project();
    const idx = proj.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return;
    const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
    if (targetIdx < 0 || targetIdx >= proj.layers.length) return;
    this.pushUndoSnapshot();
    const [layer] = proj.layers.splice(idx, 1);
    proj.layers.splice(targetIdx, 0, layer);
    this.notifyRevision('Orden de capas actualizado');
  }

  mergeLayerDown(layerId: string): void {
    const proj = this.project();
    const idx = proj.layers.findIndex((l) => l.id === layerId);
    if (idx <= 0) return;
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot();

    const top = proj.layers[idx];
    const bottom = proj.layers[idx - 1];
    const compMap = new Map(proj.components.map((c) => [c.id, c]));

    for (const frame of proj.frames) {
      const bottomBuf = frame.cels[bottom.id] ?? createEmptyPixels(proj.width, proj.height);
      const topBuf = frame.cels[top.id];
      if (topBuf) {
        blitPixels(bottomBuf, proj.width, proj.height, topBuf, proj.width, proj.height, 0, 0, top.opacity);
      }
      // Bake or reassign instances from top layer onto bottom layer
      for (const inst of frame.instances) {
        if (inst.layerId === top.id) {
          const master = compMap.get(inst.componentId);
          if (master) {
            blitPixels(
              bottomBuf,
              proj.width,
              proj.height,
              master.pixels,
              master.width,
              master.height,
              inst.x,
              inst.y,
              top.opacity * inst.opacity,
              inst.flipX,
              inst.flipY
            );
          }
        }
      }
      frame.instances = frame.instances.filter((i) => i.layerId !== top.id);
      frame.cels[bottom.id] = bottomBuf;
      delete frame.cels[top.id];
    }

    proj.layers.splice(idx, 1);
    this.activeLayerId.set(bottom.id);
    this.notifyRevision(`"${top.name}" combinada con "${bottom.name}"`);
  }

  updateLayer(layerId: string, patch: Partial<Layer>): void {
    const proj = this.project();
    const layer = proj.layers.find((l) => l.id === layerId);
    if (!layer) return;
    Object.assign(layer, patch);
    this.notifyRevision();
  }

  // ==================== FRAMES & TIMELINE ====================

  selectFrame(index: number): void {
    const proj = this.project();
    const clamped = Math.max(0, Math.min(index, proj.frames.length - 1));
    if (clamped === this.activeFrameIndex()) return;
    this.commitFloatingSelection(true);
    this.selectedInstanceId.set(null);
    this.activeFrameIndex.set(clamped);
  }

  addFrame(duplicateCurrent = false): void {
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot();
    const proj = this.project();
    const currIdx = this.activeFrameIndex();
    const curr = proj.frames[currIdx];

    const cels: Record<string, Uint8ClampedArray> = {};
    for (const layer of proj.layers) {
      if (duplicateCurrent && curr?.cels[layer.id]) {
        cels[layer.id] = clonePixels(curr.cels[layer.id]);
      } else {
        cels[layer.id] = createEmptyPixels(proj.width, proj.height);
      }
    }

    const newFrame: Frame = {
      id: createId('frame'),
      durationMs: curr?.durationMs ?? 120,
      cels,
      instances: duplicateCurrent
        ? (curr?.instances ?? []).map((i) => ({ ...i, id: createId('inst') }))
        : [],
    };

    const insertIdx = currIdx + 1;
    proj.frames.splice(insertIdx, 0, newFrame);

    // Adjust animation tags ranges cleanly
    for (const tag of proj.tags) {
      if (tag.fromFrame >= insertIdx) {
        tag.fromFrame++;
        tag.toFrame++;
      } else if (tag.toFrame >= currIdx) {
        tag.toFrame++;
      }
    }

    this.activeFrameIndex.set(insertIdx);
    this.notifyRevision(duplicateCurrent ? `Fotograma ${insertIdx + 1} duplicado` : `Fotograma ${insertIdx + 1} añadido`);
  }

  deleteFrame(index: number): void {
    const proj = this.project();
    if (proj.frames.length <= 1) return;
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot();
    proj.frames.splice(index, 1);

    // Update or clean up tags
    proj.tags = proj.tags
      .map((tag) => {
        let from = tag.fromFrame;
        let to = tag.toFrame;
        if (index < from) {
          from--;
          to--;
        } else if (index <= to) {
          to--;
        }
        return { ...tag, fromFrame: from, toFrame: to };
      })
      .filter((t) => t.fromFrame <= t.toFrame && t.fromFrame < proj.frames.length);

    if (this.activeTagId() && !proj.tags.some((t) => t.id === this.activeTagId())) {
      this.activeTagId.set(null);
    }

    this.activeFrameIndex.set(Math.max(0, Math.min(this.activeFrameIndex(), proj.frames.length - 1)));
    this.notifyRevision(`Fotograma ${index + 1} eliminado`);
  }

  moveFrame(index: number, direction: 'left' | 'right'): void {
    const proj = this.project();
    const target = direction === 'left' ? index - 1 : index + 1;
    if (target < 0 || target >= proj.frames.length) return;
    this.pushUndoSnapshot();
    const [frame] = proj.frames.splice(index, 1);
    proj.frames.splice(target, 0, frame);
    this.activeFrameIndex.set(target);
    this.notifyRevision('Fotograma reordenado');
  }

  setFrameDuration(index: number, durationMs: number): void {
    const proj = this.project();
    const frame = proj.frames[index];
    if (!frame) return;
    frame.durationMs = Math.max(20, Math.min(5000, Math.round(durationMs)));
    this.notifyRevision();
  }

  applyDurationToAllFrames(durationMs: number): void {
    this.pushUndoSnapshot();
    const clamped = Math.max(20, Math.min(5000, Math.round(durationMs)));
    for (const f of this.project().frames) {
      f.durationMs = clamped;
    }
    this.notifyRevision(`Duración ${clamped}ms aplicada a todos los fotogramas`);
  }

  clearCel(frameIndex: number, layerId: string): void {
    const proj = this.project();
    const frame = proj.frames[frameIndex];
    if (!frame) return;
    this.pushUndoSnapshot();
    frame.cels[layerId] = createEmptyPixels(proj.width, proj.height);
    this.notifyRevision('Celda limpiada');
  }

  // ==================== ANIMATION TAGS ====================

  addTag(name: string, fromFrame: number, toFrame: number, color: string): void {
    const proj = this.project();
    const f = Math.max(0, Math.min(fromFrame, proj.frames.length - 1));
    const t = Math.max(f, Math.min(toFrame, proj.frames.length - 1));
    this.pushUndoSnapshot();
    proj.tags.push({
      id: createId('tag'),
      name: name.trim() || 'Animación',
      color,
      fromFrame: f,
      toFrame: t,
    });
    this.notifyRevision(`Etiqueta "${name}" creada`);
  }

  deleteTag(tagId: string): void {
    this.pushUndoSnapshot();
    const proj = this.project();
    proj.tags = proj.tags.filter((t) => t.id !== tagId);
    if (this.activeTagId() === tagId) {
      this.activeTagId.set(null);
    }
    this.notifyRevision('Etiqueta eliminada');
  }

  toggleActiveTag(tagId: string | null): void {
    const next = this.activeTagId() === tagId ? null : tagId;
    this.activeTagId.set(next);
    if (next) {
      const tag = this.project().tags.find((t) => t.id === next);
      if (tag) {
        this.activeFrameIndex.set(tag.fromFrame);
      }
    }
  }

  // ==================== PLAYBACK ====================

  togglePlayback(): void {
    if (this.isPlaying()) {
      this.stopPlayback();
    } else {
      this.startPlayback();
    }
  }

  startPlayback(): void {
    if (this.isPlaying()) return;
    this.commitFloatingSelection(true);
    this.isPlaying.set(true);
    this.lastPlaybackTime = performance.now();
    this.playbackAccumMs = 0;
    this.pingPongDir = 1;

    const tick = (now: number) => {
      if (!this.isPlaying()) return;
      const dt = now - this.lastPlaybackTime;
      this.lastPlaybackTime = now;
      this.playbackAccumMs += dt;

      const proj = this.project();
      const tag = this.activeTag();
      const minF = tag ? tag.fromFrame : 0;
      const maxF = tag ? Math.min(tag.toFrame, proj.frames.length - 1) : proj.frames.length - 1;

      if (maxF > minF) {
        let curr = this.activeFrameIndex();
        if (curr < minF || curr > maxF) {
          curr = minF;
          this.activeFrameIndex.set(curr);
        }
        const duration = proj.frames[curr]?.durationMs ?? 120;
        if (this.playbackAccumMs >= duration) {
          this.playbackAccumMs -= duration;
          const mode = this.playbackMode();
          if (mode === 'forward') {
            curr = curr >= maxF ? minF : curr + 1;
          } else if (mode === 'reverse') {
            curr = curr <= minF ? maxF : curr - 1;
          } else {
            curr += this.pingPongDir;
            if (curr >= maxF) {
              curr = maxF;
              this.pingPongDir = -1;
            } else if (curr <= minF) {
              curr = minF;
              this.pingPongDir = 1;
            }
          }
          this.activeFrameIndex.set(curr);
        }
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  stopPlayback(): void {
    this.isPlaying.set(false);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  stepFrame(delta: number): void {
    this.stopPlayback();
    const proj = this.project();
    const len = proj.frames.length;
    const next = (this.activeFrameIndex() + delta + len) % len;
    this.selectFrame(next);
  }

  // ==================== SELECTION & CLIPBOARD ====================

  clearSelection(): void {
    this.commitFloatingSelection(true);
    this.selectionRect.set(null);
  }

  liftSelection(): boolean {
    if (this.floatingSelection()) return true;
    const rect = this.selectionRect();
    const target = this.getActiveEditableBuffer();
    if (!rect || !target || target.locked) return false;

    this.pushUndoSnapshot();
    const pixels = cropPixels(target.buffer, target.width, target.height, rect);
    clearRectPixels(target.buffer, target.width, target.height, rect);
    this.floatingSelection.set({
      x: rect.x,
      y: rect.y,
      width: rect.w,
      height: rect.h,
      pixels,
    });
    this.notifyRevision();
    return true;
  }

  commitFloatingSelection(recordNotify = true): void {
    const fl = this.floatingSelection();
    if (!fl) return;
    const target = this.getActiveEditableBuffer();
    if (target && !target.locked) {
      blitPixels(target.buffer, target.width, target.height, fl.pixels, fl.width, fl.height, fl.x, fl.y);
    }
    this.floatingSelection.set(null);
    if (recordNotify) {
      this.notifyRevision();
    }
  }

  deleteSelection(): void {
    const fl = this.floatingSelection();
    if (fl) {
      this.floatingSelection.set(null);
      this.selectionRect.set(null);
      this.notifyRevision('Selección eliminada');
      return;
    }
    const rect = this.selectionRect();
    const target = this.getActiveEditableBuffer();
    if (!rect || !target || target.locked) return;
    this.pushUndoSnapshot();
    clearRectPixels(target.buffer, target.width, target.height, rect);
    this.notifyRevision('Área borrada');
  }

  copySelection(): void {
    const fl = this.floatingSelection();
    if (fl) {
      this.clipboard = { width: fl.width, height: fl.height, pixels: clonePixels(fl.pixels) };
      this.statusMessage.set('Selección copiada');
      return;
    }
    const rect = this.selectionRect();
    const target = this.getActiveEditableBuffer();
    if (!rect || !target) return;
    this.clipboard = {
      width: rect.w,
      height: rect.h,
      pixels: cropPixels(target.buffer, target.width, target.height, rect),
    };
    this.statusMessage.set(`Copiado (${rect.w}×${rect.h} px)`);
  }

  pasteClipboard(): void {
    if (!this.clipboard) return;
    const target = this.getActiveEditableBuffer();
    if (!target || target.locked) return;
    this.commitFloatingSelection(false);
    this.pushUndoSnapshot();
    const x = Math.max(0, Math.floor((target.width - this.clipboard.width) / 2));
    const y = Math.max(0, Math.floor((target.height - this.clipboard.height) / 2));
    this.floatingSelection.set({
      x,
      y,
      width: this.clipboard.width,
      height: this.clipboard.height,
      pixels: clonePixels(this.clipboard.pixels),
    });
    this.selectionRect.set({ x, y, w: this.clipboard.width, h: this.clipboard.height });
    this.activeTool.set('select');
    this.notifyRevision('Pegado como selección flotante');
  }

  flipSelection(axis: 'h' | 'v'): void {
    if (this.floatingSelection()) {
      const fl = this.floatingSelection()!;
      this.floatingSelection.set({
        ...fl,
        pixels: axis === 'h' ? flipPixelsH(fl.pixels, fl.width, fl.height) : flipPixelsV(fl.pixels, fl.width, fl.height),
      });
      this.notifyRevision(axis === 'h' ? 'Volteado horizontalmente' : 'Volteado verticalmente');
      return;
    }
    const rect = this.selectionRect();
    const target = this.getActiveEditableBuffer();
    if (!target || target.locked) return;

    this.pushUndoSnapshot();
    if (rect) {
      const cropped = cropPixels(target.buffer, target.width, target.height, rect);
      const flipped = axis === 'h' ? flipPixelsH(cropped, rect.w, rect.h) : flipPixelsV(cropped, rect.w, rect.h);
      clearRectPixels(target.buffer, target.width, target.height, rect);
      blitPixels(target.buffer, target.width, target.height, flipped, rect.w, rect.h, rect.x, rect.y);
    } else {
      const flipped =
        axis === 'h'
          ? flipPixelsH(target.buffer, target.width, target.height)
          : flipPixelsV(target.buffer, target.width, target.height);
      target.buffer.set(flipped);
    }
    this.notifyRevision(axis === 'h' ? 'Volteado horizontalmente' : 'Volteado verticalmente');
  }

  // ==================== REUSABLE COMPONENTS LIBRARY ====================

  createComponentFromSelectionOrLayer(name?: string): ComponentMaster | null {
    const proj = this.project();
    const target = this.getActiveEditableBuffer();
    if (!target) return null;

    let pixels: Uint8ClampedArray;
    let w: number;
    let h: number;

    const fl = this.floatingSelection();
    const rect = this.selectionRect();

    if (fl) {
      w = fl.width;
      h = fl.height;
      pixels = clonePixels(fl.pixels);
    } else if (rect) {
      w = rect.w;
      h = rect.h;
      pixels = cropPixels(target.buffer, target.width, target.height, rect);
    } else {
      const bounds = getOpaqueBounds(target.buffer, target.width, target.height);
      if (!bounds) {
        this.statusMessage.set('La capa/selección está vacía; dibuja algo antes de crear un componente');
        return null;
      }
      w = bounds.w;
      h = bounds.h;
      pixels = cropPixels(target.buffer, target.width, target.height, bounds);
    }

    this.pushUndoSnapshot();
    const comp: ComponentMaster = {
      id: createId('comp'),
      name: (name?.trim() || `Componente_${proj.components.length + 1}`),
      width: w,
      height: h,
      pixels,
      createdAt: Date.now(),
    };
    proj.components.push(comp);
    this.rightDockTab.set('components');
    this.notifyRevision(`Componente "${comp.name}" (${w}×${h}) guardado en librería`);
    return comp;
  }

  createBlankComponent(name: string, width: number, height: number): ComponentMaster {
    this.pushUndoSnapshot();
    const proj = this.project();
    const comp: ComponentMaster = {
      id: createId('comp'),
      name: name.trim() || `Componente_${proj.components.length + 1}`,
      width: Math.max(1, Math.min(128, width)),
      height: Math.max(1, Math.min(128, height)),
      pixels: createEmptyPixels(width, height),
      createdAt: Date.now(),
    };
    proj.components.push(comp);
    this.enterComponentEditMode(comp.id);
    this.notifyRevision(`Nuevo componente "${comp.name}" creado`);
    return comp;
  }

  renameComponent(compId: string, name: string): void {
    const clean = name.trim();
    if (!clean) return;
    const comp = this.project().components.find((c) => c.id === compId);
    if (!comp) return;
    comp.name = clean;
    this.notifyRevision();
  }

  deleteComponent(compId: string): void {
    this.pushUndoSnapshot();
    const proj = this.project();
    proj.components = proj.components.filter((c) => c.id !== compId);
    for (const f of proj.frames) {
      f.instances = f.instances.filter((i) => i.componentId !== compId);
    }
    if (this.editingComponentId() === compId) {
      this.editingComponentId.set(null);
    }
    this.selectedInstanceId.set(null);
    this.notifyRevision('Componente y sus instancias eliminados');
  }

  enterComponentEditMode(compId: string): void {
    this.stopPlayback();
    this.commitFloatingSelection(true);
    this.selectionRect.set(null);
    this.selectedInstanceId.set(null);
    const comp = this.project().components.find((c) => c.id === compId);
    if (!comp) return;
    this.editingComponentId.set(compId);
    this.pan.set({ x: 0, y: 0 });
    this.zoom.set(this.computeIdealZoom(comp.width, comp.height));
    this.notifyRevision(`Editando componente maestro "${comp.name}"`);
  }

  exitComponentEditMode(): void {
    if (!this.editingComponentId()) return;
    this.commitFloatingSelection(true);
    this.selectionRect.set(null);
    this.editingComponentId.set(null);
    const proj = this.project();
    this.pan.set({ x: 0, y: 0 });
    this.zoom.set(this.computeIdealZoom(proj.width, proj.height));
    this.notifyRevision('De vuelta a la escena principal (instancias actualizadas)');
  }

  instantiateComponent(compId: string, allFrames = false): void {
    const proj = this.project();
    const comp = proj.components.find((c) => c.id === compId);
    const layer = this.activeLayer();
    if (!comp || !layer) return;

    if (this.editingComponentId()) {
      this.exitComponentEditMode();
    }

    this.pushUndoSnapshot();
    const x = Math.floor((proj.width - comp.width) / 2);
    const y = Math.floor((proj.height - comp.height) / 2);

    if (allFrames) {
      let lastId = '';
      for (const frame of proj.frames) {
        const inst: ComponentInstance = {
          id: createId('inst'),
          componentId: comp.id,
          layerId: layer.id,
          x,
          y,
          flipX: false,
          flipY: false,
          opacity: 1,
        };
        frame.instances.push(inst);
        if (frame === this.activeFrame()) {
          lastId = inst.id;
        }
      }
      this.selectedInstanceId.set(lastId || null);
      this.notifyRevision(`"${comp.name}" instanciado en todos los fotogramas`);
    } else {
      const frame = this.activeFrame();
      const inst: ComponentInstance = {
        id: createId('inst'),
        componentId: comp.id,
        layerId: layer.id,
        x,
        y,
        flipX: false,
        flipY: false,
        opacity: 1,
      };
      frame.instances.push(inst);
      this.selectedInstanceId.set(inst.id);
      this.notifyRevision(`Instancia de "${comp.name}" añadida al fotograma ${this.activeFrameIndex() + 1}`);
    }
  }

  updateInstance(instId: string, patch: Partial<ComponentInstance>, pushHistory = false): void {
    const frame = this.activeFrame();
    const inst = frame?.instances.find((i) => i.id === instId);
    if (!inst) return;
    if (pushHistory) this.pushUndoSnapshot();
    Object.assign(inst, patch);
    this.notifyRevision();
  }

  deleteInstance(instId: string): void {
    const frame = this.activeFrame();
    if (!frame) return;
    this.pushUndoSnapshot();
    frame.instances = frame.instances.filter((i) => i.id !== instId);
    if (this.selectedInstanceId() === instId) {
      this.selectedInstanceId.set(null);
    }
    this.notifyRevision('Instancia eliminada');
  }

  rasterizeInstance(instId: string): void {
    const proj = this.project();
    const frame = this.activeFrame();
    const inst = frame?.instances.find((i) => i.id === instId);
    if (!inst) return;
    const master = proj.components.find((c) => c.id === inst.componentId);
    if (!master) return;

    this.pushUndoSnapshot();
    if (!frame.cels[inst.layerId]) {
      frame.cels[inst.layerId] = createEmptyPixels(proj.width, proj.height);
    }
    blitPixels(
      frame.cels[inst.layerId],
      proj.width,
      proj.height,
      master.pixels,
      master.width,
      master.height,
      inst.x,
      inst.y,
      inst.opacity,
      inst.flipX,
      inst.flipY
    );
    frame.instances = frame.instances.filter((i) => i.id !== instId);
    this.selectedInstanceId.set(null);
    this.notifyRevision(`Instancia "${master.name}" rasterizada a píxeles`);
  }

  countComponentInstances(compId: string): number {
    let count = 0;
    for (const f of this.project().frames) {
      for (const i of f.instances) {
        if (i.componentId === compId) count++;
      }
    }
    return count;
  }

  // ==================== REFERENCE BOARD ====================

  addReference(name: string, dataUrl: string, width: number, height: number): void {
    const ref: ReferenceItem = {
      id: createId('ref'),
      name,
      dataUrl,
      width,
      height,
      opacity: 0.4,
      flipX: false,
      showOnCanvas: false,
      canvasOffsetX: 0,
      canvasOffsetY: 0,
      canvasScale: 1,
    };
    this.project.update((p) => ({
      ...p,
      references: [...p.references, ref],
    }));
    this.rightDockTab.set('references');
    this.notifyRevision(`Referencia "${name}" añadida`);
  }

  snapshotCurrentFrameAsReference(): void {
    const proj = this.project();
    const frame = this.activeFrame();
    if (!frame) return;
    const composed = compositeFrame(frame, proj.layers, proj.components, proj.width, proj.height);
    const dataUrl = pixelsToDataUrl(composed, proj.width, proj.height, 1);
    this.addReference(`Ref_Frame_${this.activeFrameIndex() + 1}`, dataUrl, proj.width, proj.height);
  }

  updateReference(refId: string, patch: Partial<ReferenceItem>): void {
    const proj = this.project();
    const ref = proj.references.find((r) => r.id === refId);
    if (!ref) return;
    Object.assign(ref, patch);
    this.notifyRevision();
  }

  deleteReference(refId: string): void {
    this.project.update((p) => ({
      ...p,
      references: p.references.filter((r) => r.id !== refId),
    }));
    this.notifyRevision('Referencia eliminada');
  }
}
