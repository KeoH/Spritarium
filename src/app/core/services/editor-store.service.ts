import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import {
  AnimationTag,
  BlendMode,
  ColorMode,
  ComponentFrame,
  ComponentInstance,
  ComponentMaster,
  createId,
  CustomBrush,
  DitherPattern,
  FloatingSelection,
  Frame,
  HistorySummaryItem,
  Layer,
  MetadataBox,
  MetadataBoxKind,
  MetadataSocket,
  MetadataToolSubmode,
  NineSlice,
  OnionSkinConfig,
  PlaybackMode,
  Point,
  Rect,
  ReferenceItem,
  RightDockTab,
  SelectionMask,
  ShadingMode,
  SpriteProject,
  TiledMode,
  ToolType,
} from '../models/project.models';
import { ResizeAnchor } from '../agent/agent-protocol';
import {
  computeAnchorOffset,
  resizeBufferCanvas,
  scaleBufferNearest,
} from '../agent/pixel-drawing-engine';
import {
  blitPixelsWithMode,
  clearPixelsWithMask,
  compositeFrameAdvanced,
  cropPixelsWithMask,
  replaceColorInBuffer,
  rotSpriteRotate,
} from '../utils/advanced-pixel-algorithms';
import { createBlankProject, createStarterProject } from '../utils/demo-project';
import { generateHueShiftedRamp } from '../utils/palette-io';
import {
  blitPixels,
  clearRectPixels,
  clonePixels,
  createEmptyPixels,
  cropPixels,
  flipPixelsH,
  flipPixelsV,
  getOpaqueBounds,
  hexToRgba,
  pixelsToDataUrl,
} from '../utils/pixel-algorithms';
import { AutosaveRecoveryMeta, AutosaveService } from './autosave.service';
import { FileIoService } from './file-io.service';
import { GlobalLibraryItem, GlobalLibraryService } from './global-library.service';
import { RecentProjectEntry, RecentProjectsService } from './recent-projects.service';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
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

function normalizeHex(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `#${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`;
  }
  return null;
}

interface ProjectSnapshot {
  project: SpriteProject;
  activeLayerId: string;
  activeFrameIndex: number;
  editingComponentId: string | null;
  editingComponentFrameIndex: number;
  label: string;
  timestamp: number;
}

const MAX_HISTORY = 100;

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
        celLinks: f.celLinks ? { ...f.celLinks } : undefined,
        hitboxes: f.hitboxes ? f.hitboxes.map((b) => ({ ...b })) : undefined,
        hurtboxes: f.hurtboxes ? f.hurtboxes.map((b) => ({ ...b })) : undefined,
        sockets: f.sockets ? f.sockets.map((s) => ({ ...s })) : undefined,
      };
    }),
    tags: proj.tags.map((t) => ({ ...t })),
    components: proj.components.map((c) => {
      if (c.frames && c.frames.length > 0) {
        const clonedFrames = c.frames.map((cf) => ({
          ...cf,
          pixels: clonePixels(cf.pixels),
        }));
        return {
          ...c,
          pixels: clonedFrames[0].pixels,
          frames: clonedFrames,
          tags: c.tags ? [...c.tags] : undefined,
        };
      }
      return {
        ...c,
        pixels: clonePixels(c.pixels),
        frames: undefined,
        tags: c.tags ? [...c.tags] : undefined,
      };
    }),
    references: proj.references.map((r) => ({ ...r })),
    palette: [...proj.palette],
    pivot: proj.pivot ? { ...proj.pivot } : proj.pivot,
    slices: proj.slices ? proj.slices.map((s) => ({ ...s })) : undefined,
  };
}

@Injectable({ providedIn: 'root' })
export class EditorStoreService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly fileIo = inject(FileIoService);
  private readonly recentProjects = inject(RecentProjectsService);
  private readonly autosave = inject(AutosaveService);
  private readonly globalLibrary = inject(GlobalLibraryService);

  // Active workspace / welcome screen state
  readonly hasActiveProject = signal<boolean>(false);
  readonly currentFilePath = signal<string | null>(null);
  readonly hasUnsavedChanges = signal<boolean>(false);

  // Autosave / recovery state
  readonly pendingRecovery = signal<AutosaveRecoveryMeta | null>(null);
  readonly lastAutosaveAt = this.autosave.lastAutosaveAt;

  // Global component library reactive items
  readonly globalLibraryItems = this.globalLibrary.items;

  // Core project state (starts with lightweight blank placeholder; welcome screen is shown until a project opens)
  readonly project = signal<SpriteProject>(createBlankProject('Sin título', 32, 32));
  readonly revision = signal<number>(1);

  // Active editing targets
  readonly activeFrameIndex = signal<number>(0);
  readonly activeLayerId = signal<string>('');
  readonly editingComponentId = signal<string | null>(null);
  readonly editingComponentFrameIndex = signal<number>(0);
  readonly selectedInstanceId = signal<string | null>(null);
  readonly selectedMetadataId = signal<string | null>(null);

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

  // Extended v2 tooling options
  readonly bucketContiguous = signal<boolean>(true);
  readonly wandContiguous = signal<boolean>(true);
  readonly ditherPattern = signal<DitherPattern>('bayer4');
  readonly shadingMode = signal<ShadingMode>('darken');
  readonly customBrush = signal<CustomBrush | null>(null);
  readonly metadataSubmode = signal<MetadataToolSubmode>('hitbox');
  readonly showMetadataOverlay = signal<boolean>(true);

  // Selection state
  readonly selectionRect = signal<Rect | null>(null);
  readonly selectionMask = signal<SelectionMask | null>(null);
  readonly floatingSelection = signal<FloatingSelection | null>(null);
  private clipboard: { width: number; height: number; pixels: Uint8ClampedArray } | null = null;

  // Onion skinning
  readonly onionSkin = signal<OnionSkinConfig>({
    enabled: false,
    prevFrames: 2,
    nextFrames: 1,
    opacity: 0.45,
    tint: true,
    allLayers: true,
    inFront: true,
    loop: false,
  });

  // Playback state
  readonly isPlaying = signal<boolean>(false);
  readonly playbackMode = signal<PlaybackMode>('forward');
  readonly activeTagId = signal<string | null>(null);
  readonly previewScale = signal<number>(4);
  readonly showPreviewWindow = signal<boolean>(true);

  // UI Dock & Panel Layout state
  readonly rightDockTab = signal<RightDockTab>('layers');
  readonly statusMessage = signal<string>('Listo');
  readonly floatingReferenceId = signal<string | null>(null);
  readonly rightDockWidth = signal<number>(308);
  readonly rightDockCollapsed = signal<boolean>(false);
  readonly timelineHeight = signal<number>(228);
  readonly timelineCollapsed = signal<boolean>(false);

  // Undo / Redo history
  private undoStack: ProjectSnapshot[] = [];
  private redoStack: ProjectSnapshot[] = [];
  private savedUndoLength: number | null = 0;
  private currentHistoryLabel = 'Estado inicial';
  private currentHistoryTimestamp = Date.now();
  private batchUndoDepth = 0;
  private readonly historyVersion = signal<number>(0);
  readonly canUndo = signal<boolean>(false);
  readonly canRedo = signal<boolean>(false);

  readonly historyEntries = computed<HistorySummaryItem[]>(() => {
    this.historyVersion();
    const items: HistorySummaryItem[] = [];
    for (let i = 0; i < this.undoStack.length; i++) {
      const snap = this.undoStack[i];
      items.push({
        index: i,
        label: snap.label,
        timestamp: snap.timestamp,
        current: false,
      });
    }
    const currentIndex = this.undoStack.length;
    items.push({
      index: currentIndex,
      label: this.currentHistoryLabel,
      timestamp: this.currentHistoryTimestamp,
      current: true,
    });
    for (let i = this.redoStack.length - 1, offset = 1; i >= 0; i--, offset++) {
      const snap = this.redoStack[i];
      items.push({
        index: currentIndex + offset,
        label: snap.label,
        timestamp: snap.timestamp,
        current: false,
      });
    }
    return items;
  });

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
    this.activeLayerId.set(initial.layers[0]?.id ?? '');
    void this.checkPendingRecovery();

    this.destroyRef.onDestroy(() => {
      this.stopPlayback();
      this.autosave.cancelScheduled();
    });
  }

  notifyRevision(
    message?: string,
    options?: { markDirty?: boolean; nonUndoable?: boolean }
  ): void {
    this.revision.update((r) => r + 1);
    if (message) {
      this.statusMessage.set(message);
    }
    if (options?.markDirty !== false && this.hasActiveProject()) {
      this.hasUnsavedChanges.set(true);
      if (options?.nonUndoable) {
        this.savedUndoLength = null;
      }
      this.autosave.scheduleAutosave(() => {
        if (!this.hasActiveProject()) return null;
        const proj = this.project();
        return {
          projectName: proj.name,
          width: proj.width,
          height: proj.height,
          filePath: this.currentFilePath(),
          savedAt: Date.now(),
          serializedProject: this.fileIo.serializeProject(proj),
        };
      });
    }
  }

  // ==================== AUTOSAVE & CRASH RECOVERY ====================

  async checkPendingRecovery(): Promise<void> {
    try {
      const meta = await this.autosave.getRecoveryMeta();
      this.pendingRecovery.set(meta);
    } catch {
      this.pendingRecovery.set(null);
    }
  }

  async restoreAutosaveRecovery(): Promise<boolean> {
    try {
      const recovery = await this.autosave.loadRecovery();
      if (!recovery) {
        this.pendingRecovery.set(null);
        return false;
      }
      const proj = this.fileIo.deserializeProject(recovery.serializedProject);
      this.loadProject(proj, recovery.filePath ?? null, {
        recordRecent: false,
        statusMessage: `Sesión recuperada: "${proj.name}"`,
      });
      this.hasUnsavedChanges.set(true);
      this.savedUndoLength = null;
      this.pendingRecovery.set(null);
      return true;
    } catch {
      this.statusMessage.set('No se pudo restaurar la recuperación automática');
      return false;
    }
  }

  async dismissAutosaveRecovery(): Promise<void> {
    this.autosave.cancelScheduled();
    await this.autosave.clearRecovery();
    this.pendingRecovery.set(null);
  }

  // ==================== HISTORY ====================

  beginUndoBatch(label = 'Lote'): void {
    if (this.batchUndoDepth === 0) {
      this.pushUndoSnapshot(label);
    }
    this.batchUndoDepth++;
  }

  endUndoBatch(): void {
    if (this.batchUndoDepth > 0) {
      this.batchUndoDepth--;
    }
  }

  pushUndoSnapshot(label = 'Edición'): void {
    if (this.batchUndoDepth > 0) return;
    if (this.savedUndoLength !== null && this.undoStack.length < this.savedUndoLength) {
      // Branching history discards the previously saved future state
      this.savedUndoLength = null;
    }
    this.undoStack.push({
      project: cloneProject(this.project()),
      activeLayerId: this.activeLayerId(),
      activeFrameIndex: this.activeFrameIndex(),
      editingComponentId: this.editingComponentId(),
      editingComponentFrameIndex: this.editingComponentFrameIndex(),
      label: this.currentHistoryLabel,
      timestamp: this.currentHistoryTimestamp,
    });
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift();
      if (this.savedUndoLength !== null) {
        this.savedUndoLength--;
        if (this.savedUndoLength < 0) {
          this.savedUndoLength = null;
        }
      }
    }
    this.currentHistoryLabel = label;
    this.currentHistoryTimestamp = Date.now();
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
      editingComponentFrameIndex: this.editingComponentFrameIndex(),
      label: this.currentHistoryLabel,
      timestamp: this.currentHistoryTimestamp,
    });
    this.project.set(snap.project);
    this.activeLayerId.set(snap.activeLayerId);
    this.activeFrameIndex.set(snap.activeFrameIndex);
    this.editingComponentId.set(snap.editingComponentId);
    this.editingComponentFrameIndex.set(snap.editingComponentFrameIndex);
    this.currentHistoryLabel = snap.label;
    this.currentHistoryTimestamp = snap.timestamp;
    this.syncHistoryFlags();
    this.hasUnsavedChanges.set(
      this.savedUndoLength === null || this.undoStack.length !== this.savedUndoLength
    );
    this.notifyRevision('Deshacer', { markDirty: false });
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
      editingComponentFrameIndex: this.editingComponentFrameIndex(),
      label: this.currentHistoryLabel,
      timestamp: this.currentHistoryTimestamp,
    });
    this.project.set(snap.project);
    this.activeLayerId.set(snap.activeLayerId);
    this.activeFrameIndex.set(snap.activeFrameIndex);
    this.editingComponentId.set(snap.editingComponentId);
    this.editingComponentFrameIndex.set(snap.editingComponentFrameIndex);
    this.currentHistoryLabel = snap.label;
    this.currentHistoryTimestamp = snap.timestamp;
    this.syncHistoryFlags();
    this.hasUnsavedChanges.set(
      this.savedUndoLength === null || this.undoStack.length !== this.savedUndoLength
    );
    this.notifyRevision('Rehacer', { markDirty: false });
  }

  jumpToHistory(targetIndex: number): void {
    const total = this.undoStack.length + 1 + this.redoStack.length;
    const clamped = Math.max(0, Math.min(Math.floor(targetIndex), total - 1));
    const currentIndex = this.undoStack.length;
    if (clamped === currentIndex) return;

    if (clamped < currentIndex) {
      const steps = currentIndex - clamped;
      for (let i = 0; i < steps; i++) {
        this.undo();
      }
    } else {
      const steps = clamped - currentIndex;
      for (let i = 0; i < steps; i++) {
        this.redo();
      }
    }
  }

  private syncHistoryFlags(): void {
    this.canUndo.set(this.undoStack.length > 0);
    this.canRedo.set(this.redoStack.length > 0);
    this.historyVersion.update((v) => v + 1);
  }

  private resetHistory(initialLabel = 'Estado inicial'): void {
    this.undoStack = [];
    this.redoStack = [];
    this.savedUndoLength = 0;
    this.currentHistoryLabel = initialLabel;
    this.currentHistoryTimestamp = Date.now();
    this.syncHistoryFlags();
  }

  // ==================== PROJECT LIFECYCLE ====================

  newProject(name: string, width: number, height: number): void {
    this.stopPlayback();
    this.autosave.cancelScheduled();
    this.clearSelection();
    this.editingComponentId.set(null);
    this.editingComponentFrameIndex.set(0);
    this.selectedInstanceId.set(null);
    this.selectedMetadataId.set(null);
    this.floatingReferenceId.set(null);
    this.activeTagId.set(null);
    const fresh = createBlankProject(name, width, height);
    this.project.set(fresh);
    this.currentFilePath.set(null);
    this.hasActiveProject.set(true);
    this.activeLayerId.set(fresh.layers[0].id);
    this.activeFrameIndex.set(0);
    this.hasUnsavedChanges.set(false);
    this.resetHistory('Nuevo proyecto');
    this.pan.set({ x: 0, y: 0 });
    this.zoom.set(this.computeIdealZoom(width, height));
    this.notifyRevision(`Nuevo proyecto "${fresh.name}" (${width}×${height})`, { markDirty: false });
  }

  loadProject(
    proj: SpriteProject,
    filePath?: string | null,
    options?: { recordRecent?: boolean; statusMessage?: string }
  ): void {
    this.stopPlayback();
    this.autosave.cancelScheduled();
    this.clearSelection();
    this.editingComponentId.set(null);
    this.editingComponentFrameIndex.set(0);
    this.selectedInstanceId.set(null);
    this.selectedMetadataId.set(null);
    this.floatingReferenceId.set(null);
    this.activeTagId.set(null);
    this.project.set(proj);
    this.currentFilePath.set(filePath ?? null);
    this.hasActiveProject.set(true);
    this.activeLayerId.set(proj.layers[proj.layers.length - 1]?.id ?? '');
    this.activeFrameIndex.set(0);
    this.hasUnsavedChanges.set(false);
    this.resetHistory('Proyecto abierto');
    this.pan.set({ x: 0, y: 0 });
    this.zoom.set(this.computeIdealZoom(proj.width, proj.height));
    if (options?.recordRecent !== false) {
      void this.recentProjects.recordProject(proj, filePath ?? null);
    }
    this.notifyRevision(options?.statusMessage ?? `Proyecto "${proj.name}" cargado`, {
      markDirty: false,
    });
  }

  loadDemoProject(): void {
    const demo = createStarterProject();
    this.loadProject(demo, null, {
      recordRecent: false,
      statusMessage: 'Proyecto de ejemplo cargado',
    });
    // Select character body layer by default for the starter demo
    this.activeLayerId.set(demo.layers[1]?.id ?? demo.layers[0]?.id ?? '');
  }

  closeProjectToWelcome(): void {
    if (!this.hasActiveProject()) return;
    this.stopPlayback();
    this.autosave.cancelScheduled();
    void this.autosave.clearRecovery();
    this.pendingRecovery.set(null);
    this.commitFloatingSelection(false);
    this.clearSelection();
    this.editingComponentId.set(null);
    this.editingComponentFrameIndex.set(0);
    this.selectedInstanceId.set(null);
    this.selectedMetadataId.set(null);
    this.floatingReferenceId.set(null);
    this.activeTagId.set(null);
    this.currentFilePath.set(null);
    this.hasUnsavedChanges.set(false);
    this.resetHistory('Estado inicial');
    this.hasActiveProject.set(false);
    this.statusMessage.set('Listo');
  }

  async saveCurrentProject(saveAs = false): Promise<boolean> {
    if (!this.hasActiveProject()) return false;
    this.commitFloatingSelection(true);
    try {
      const result = await this.fileIo.saveProjectFile(this.project(), {
        existingPath: this.currentFilePath(),
        saveAs,
      });
      if (!result.saved) return false;
      if (result.filePath) {
        this.currentFilePath.set(result.filePath);
      }
      this.savedUndoLength = this.undoStack.length;
      this.hasUnsavedChanges.set(false);
      this.autosave.cancelScheduled();
      await this.autosave.clearRecovery();
      this.pendingRecovery.set(null);
      await this.recentProjects.recordProject(this.project(), this.currentFilePath());
      this.statusMessage.set(`Proyecto "${this.project().name}" guardado`);
      return true;
    } catch {
      this.statusMessage.set('Error al guardar el proyecto');
      return false;
    }
  }

  async saveProjectToPath(filePath: string): Promise<boolean> {
    if (!this.hasActiveProject()) return false;
    this.commitFloatingSelection(true);
    try {
      await this.fileIo.saveProjectToPath(this.project(), filePath);
      this.currentFilePath.set(filePath);
      this.savedUndoLength = this.undoStack.length;
      this.hasUnsavedChanges.set(false);
      this.autosave.cancelScheduled();
      await this.autosave.clearRecovery();
      this.pendingRecovery.set(null);
      await this.recentProjects.recordProject(this.project(), filePath);
      this.statusMessage.set(`Proyecto "${this.project().name}" guardado`);
      return true;
    } catch {
      this.statusMessage.set('Error al guardar el proyecto');
      return false;
    }
  }

  async openProjectFromPathAndLoad(filePath: string): Promise<boolean> {
    try {
      const proj = await this.fileIo.openProjectFromPath(filePath);
      this.loadProject(proj, filePath);
      return true;
    } catch {
      this.statusMessage.set('No se pudo abrir el archivo de proyecto');
      return false;
    }
  }

  async openProjectViaDialog(): Promise<boolean> {
    try {
      const opened = await this.fileIo.openProjectFile();
      if (!opened) return false;
      this.loadProject(opened.project, opened.filePath ?? null);
      return true;
    } catch {
      this.statusMessage.set('No se pudo abrir el archivo de proyecto');
      return false;
    }
  }

  async openRecentProject(entry: RecentProjectEntry): Promise<{ ok: boolean; error?: string }> {
    if (entry.filePath && isTauriRuntime()) {
      try {
        const proj = await this.fileIo.openProjectFromPath(entry.filePath);
        this.loadProject(proj, entry.filePath);
        return { ok: true };
      } catch {
        return {
          ok: false,
          error: `No se pudo abrir "${entry.name}". Es posible que el archivo se haya movido o eliminado.`,
        };
      }
    }

    const raw = await this.recentProjects.loadSnapshot(entry.key);
    if (!raw) {
      return {
        ok: false,
        error: `No se encontró la copia local de "${entry.name}". Ábrelo manualmente con "Abrir proyecto…".`,
      };
    }

    try {
      const proj = this.fileIo.deserializeProject(raw);
      this.loadProject(proj, entry.filePath ?? null);
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: `Los datos guardados de "${entry.name}" no son válidos.`,
      };
    }
  }

  renameProject(name: string): void {
    const clean = name.trim();
    if (!clean || clean === this.project().name) return;
    this.project.update((p) => ({ ...p, name: clean }));
    this.notifyRevision(undefined, { nonUndoable: true });
  }

  setTiledMode(mode: TiledMode): void {
    if (this.project().tiledMode === mode) return;
    this.project.update((p) => ({ ...p, tiledMode: mode }));
    const labelMap: Record<TiledMode, string> = {
      none: 'Desactivado',
      x: 'Horizontal (X)',
      y: 'Vertical (Y)',
      both: 'Ambos ejes (X+Y)',
    };
    this.notifyRevision(`Modo mosaico: ${labelMap[mode]}`, { nonUndoable: true });
  }

  setColorMode(mode: ColorMode): void {
    if (this.project().colorMode === mode) return;
    this.project.update((p) => ({ ...p, colorMode: mode }));
    this.notifyRevision(
      `Modo de color: ${mode === 'indexed' ? 'Indexado (paleta viva)' : 'RGBA'}`,
      { nonUndoable: true }
    );
  }

  computeIdealZoom(w: number, h: number): number {
    const maxDim = Math.max(w, h);
    if (maxDim <= 16) return 22;
    if (maxDim <= 32) return 14;
    if (maxDim <= 64) return 8;
    if (maxDim <= 128) return 4;
    return 2;
  }

  // ==================== DRAWING TARGET BUFFER & COMPOSITING ====================

  private isAncestorHiddenOrLocked(layer: Layer, layers: Layer[]): boolean {
    const layerMap = new Map(layers.map((l) => [l.id, l]));
    const seen = new Set<string>([layer.id]);
    let parentId = layer.parentId ?? null;
    while (parentId) {
      if (seen.has(parentId)) break;
      seen.add(parentId);
      const parent = layerMap.get(parentId);
      if (!parent) break;
      if (!parent.visible || parent.locked) return true;
      parentId = parent.parentId ?? null;
    }
    return false;
  }

  getActiveEditableBuffer(): {
    buffer: Uint8ClampedArray;
    width: number;
    height: number;
    alphaLock: boolean;
    locked: boolean;
  } | null {
    const comp = this.editingComponent();
    if (comp) {
      const frames = comp.frames;
      if (frames && frames.length > 0) {
        const idx = Math.max(0, Math.min(this.editingComponentFrameIndex(), frames.length - 1));
        return {
          buffer: frames[idx].pixels,
          width: comp.width,
          height: comp.height,
          alphaLock: false,
          locked: false,
        };
      }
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

    if (layer.type === 'group' || layer.type === 'metadata') {
      return {
        buffer: frame.cels[layer.id] ?? createEmptyPixels(proj.width, proj.height),
        width: proj.width,
        height: proj.height,
        alphaLock: layer.alphaLock,
        locked: true,
      };
    }

    if (!frame.cels[layer.id]) {
      frame.cels[layer.id] = createEmptyPixels(proj.width, proj.height);
    }

    const ancestorLocked = this.isAncestorHiddenOrLocked(layer, proj.layers);

    return {
      buffer: frame.cels[layer.id],
      width: proj.width,
      height: proj.height,
      alphaLock: layer.alphaLock,
      locked: layer.locked || !layer.visible || ancestorLocked,
    };
  }

  compositeProjectFrame(frameIndex: number, onlyLayerId?: string): Uint8ClampedArray {
    const proj = this.project();
    const clampedIdx = Math.max(0, Math.min(frameIndex, proj.frames.length - 1));
    const frame = proj.frames[clampedIdx];
    if (!frame) return createEmptyPixels(proj.width, proj.height);
    return compositeFrameAdvanced(
      frame,
      proj.layers,
      proj.components,
      proj.width,
      proj.height,
      { onlyLayerId, frameIndex: clampedIdx }
    );
  }

  resizeProject(
    width: number,
    height: number,
    options?: { mode?: 'canvas' | 'scale'; anchor?: ResizeAnchor }
  ): void {
    const newW = Math.max(1, Math.min(1024, Math.round(width)));
    const newH = Math.max(1, Math.min(1024, Math.round(height)));
    const proj = this.project();
    const oldW = proj.width;
    const oldH = proj.height;
    if (newW === oldW && newH === oldH) return;

    const mode = options?.mode ?? 'canvas';
    const anchor: ResizeAnchor = options?.anchor ?? 'center';

    this.commitFloatingSelection(true);
    this.clearSelection();
    this.pushUndoSnapshot(mode === 'scale' ? 'Escalar proyecto' : 'Redimensionar lienzo');

    const live = this.project();
    const { ox, oy } = computeAnchorOffset(oldW, oldH, newW, newH, anchor);
    const sx = newW / oldW;
    const sy = newH / oldH;

    for (const frame of live.frames) {
      for (const [lid, buf] of Object.entries(frame.cels)) {
        frame.cels[lid] =
          mode === 'scale'
            ? scaleBufferNearest(buf, oldW, oldH, newW, newH)
            : resizeBufferCanvas(buf, oldW, oldH, newW, newH, anchor);
      }
      if (mode === 'scale') {
        frame.instances = frame.instances.map((i) => ({
          ...i,
          x: Math.round(i.x * sx),
          y: Math.round(i.y * sy),
        }));
        frame.hitboxes = frame.hitboxes?.map((b) => ({
          ...b,
          x: Math.round(b.x * sx),
          y: Math.round(b.y * sy),
          w: Math.max(1, Math.round(b.w * sx)),
          h: Math.max(1, Math.round(b.h * sy)),
        }));
        frame.hurtboxes = frame.hurtboxes?.map((b) => ({
          ...b,
          x: Math.round(b.x * sx),
          y: Math.round(b.y * sy),
          w: Math.max(1, Math.round(b.w * sx)),
          h: Math.max(1, Math.round(b.h * sy)),
        }));
        frame.sockets = frame.sockets?.map((s) => ({
          ...s,
          x: Math.round(s.x * sx),
          y: Math.round(s.y * sy),
        }));
      } else {
        frame.instances = frame.instances.map((i) => ({
          ...i,
          x: i.x + ox,
          y: i.y + oy,
        }));
        frame.hitboxes = frame.hitboxes?.map((b) => ({
          ...b,
          x: b.x + ox,
          y: b.y + oy,
        }));
        frame.hurtboxes = frame.hurtboxes?.map((b) => ({
          ...b,
          x: b.x + ox,
          y: b.y + oy,
        }));
        frame.sockets = frame.sockets?.map((s) => ({
          ...s,
          x: s.x + ox,
          y: s.y + oy,
        }));
      }
    }

    if (live.pivot) {
      live.pivot =
        mode === 'scale'
          ? { x: Math.round(live.pivot.x * sx), y: Math.round(live.pivot.y * sy) }
          : { x: live.pivot.x + ox, y: live.pivot.y + oy };
    }

    if (live.slices) {
      live.slices = live.slices.map((sl) =>
        mode === 'scale'
          ? {
              ...sl,
              x: Math.round(sl.x * sx),
              y: Math.round(sl.y * sy),
              w: Math.max(1, Math.round(sl.w * sx)),
              h: Math.max(1, Math.round(sl.h * sy)),
              left: Math.round(sl.left * sx),
              right: Math.round(sl.right * sx),
              top: Math.round(sl.top * sy),
              bottom: Math.round(sl.bottom * sy),
            }
          : { ...sl, x: sl.x + ox, y: sl.y + oy }
      );
    }

    live.width = newW;
    live.height = newH;
    this.project.set({ ...live });
    this.zoom.set(this.computeIdealZoom(newW, newH));
    this.notifyRevision(`Lienzo redimensionado a ${newW}×${newH}`);
  }

  commitActiveBufferMutation(message?: string): void {
    this.syncActiveEditSideEffects();
    this.notifyRevision(message);
  }

  private syncActiveEditSideEffects(): void {
    const compId = this.editingComponentId();
    if (compId) {
      this.syncComponentMasterPreview(compId);
    } else {
      const layer = this.activeLayer();
      if (layer) {
        this.syncLinkedCel(layer.id, this.activeFrameIndex());
      }
    }
  }

  toggleOnionSkin(): void {
    const nextEnabled = !this.onionSkin().enabled;
    this.onionSkin.update((o) => ({ ...o, enabled: nextEnabled }));
    if (!nextEnabled) {
      this.statusMessage.set('Papel cebolla desactivado');
    } else if (this.project().frames.length < 2) {
      this.statusMessage.set(
        'Papel cebolla activado — añade al menos 2 fotogramas para ver el efecto'
      );
    } else {
      this.statusMessage.set('Papel cebolla activado (rojo: anterior · azul: siguiente)');
    }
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
    this.notifyRevision(`Color ${norm} añadido a la paleta`, { nonUndoable: true });
  }

  removeColorFromPalette(hex: string): void {
    this.project.update((p) => ({
      ...p,
      palette: p.palette.filter((c) => c !== hex),
    }));
    this.notifyRevision(undefined, { nonUndoable: true });
  }

  setPaletteColors(colors: string[]): void {
    this.project.update((p) => ({ ...p, palette: [...colors] }));
    this.notifyRevision('Paleta actualizada', { nonUndoable: true });
  }

  reorderPaletteColor(fromIndex: number, toIndex: number): void {
    const proj = this.project();
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= proj.palette.length ||
      toIndex >= proj.palette.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const next = [...proj.palette];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    this.project.update((p) => ({ ...p, palette: next }));
    this.notifyRevision('Paleta reordenada', { nonUndoable: true });
  }

  replacePaletteColor(index: number, newHex: string): void {
    const proj = this.project();
    if (index < 0 || index >= proj.palette.length) return;
    const normalizedNew = normalizeHex(newHex);
    if (!normalizedNew) return;
    const oldHex = proj.palette[index].toLowerCase();
    if (oldHex === normalizedNew) return;

    if (proj.colorMode === 'indexed') {
      this.pushUndoSnapshot('Recolorear paleta indexada');
      const liveProj = this.project();
      const nextPalette = [...liveProj.palette];
      nextPalette[index] = normalizedNew;
      liveProj.palette = nextPalette;

      const oldRgba = hexToRgba(oldHex);
      const newRgba = hexToRgba(normalizedNew);

      for (const frame of liveProj.frames) {
        for (const buf of Object.values(frame.cels)) {
          replaceColorInBuffer(buf, oldRgba, newRgba);
        }
      }
      for (const comp of liveProj.components) {
        if (comp.frames && comp.frames.length > 0) {
          for (const cf of comp.frames) {
            replaceColorInBuffer(cf.pixels, oldRgba, newRgba);
          }
          comp.pixels = comp.frames[0].pixels;
        } else {
          replaceColorInBuffer(comp.pixels, oldRgba, newRgba);
        }
      }

      if (this.primaryColor().toLowerCase() === oldHex) {
        this.primaryColor.set(normalizedNew);
      }
      if (this.secondaryColor().toLowerCase() === oldHex) {
        this.secondaryColor.set(normalizedNew);
      }

      this.project.set({ ...liveProj });
      this.notifyRevision(`Color indexado ${oldHex} → ${normalizedNew}`);
    } else {
      const nextPalette = [...proj.palette];
      nextPalette[index] = normalizedNew;
      this.project.update((p) => ({ ...p, palette: nextPalette }));
      this.notifyRevision(`Color de paleta actualizado a ${normalizedNew}`, { nonUndoable: true });
    }
  }

  importPaletteColors(colors: string[], replace = false): void {
    const cleaned: string[] = [];
    const seen = new Set<string>();
    for (const raw of colors) {
      const hex = normalizeHex(raw);
      if (!hex || seen.has(hex)) continue;
      seen.add(hex);
      cleaned.push(hex);
    }
    if (cleaned.length === 0) return;

    if (replace) {
      this.project.update((p) => ({ ...p, palette: cleaned }));
      this.notifyRevision(`Paleta reemplazada (${cleaned.length} colores)`, { nonUndoable: true });
      return;
    }

    const current = this.project().palette.map((c) => c.toLowerCase());
    const existing = new Set(current);
    const additions = cleaned.filter((c) => !existing.has(c));
    if (additions.length === 0) return;

    this.project.update((p) => ({ ...p, palette: [...p.palette, ...additions] }));
    this.notifyRevision(`${additions.length} colores importados a la paleta`, {
      nonUndoable: true,
    });
  }

  addHueShiftedRamp(baseHex: string, darkSteps = 2, lightSteps = 2): string[] {
    const ramp = generateHueShiftedRamp(baseHex, darkSteps, lightSteps);
    const existing = new Set(this.project().palette.map((c) => c.toLowerCase()));
    const additions = ramp.filter((c) => !existing.has(c.toLowerCase()));
    if (additions.length > 0) {
      this.project.update((p) => ({ ...p, palette: [...p.palette, ...additions] }));
      this.notifyRevision(`Rampa Hue Shifting añadida (+${additions.length} colores)`, {
        nonUndoable: true,
      });
    }
    return ramp;
  }

  // ==================== LAYERS ====================

  selectLayer(layerId: string): void {
    this.commitFloatingSelection(true);
    this.activeLayerId.set(layerId);
  }

  addLayer(name?: string): void {
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Nueva capa');
    const proj = this.project();
    const active = proj.layers.find((l) => l.id === this.activeLayerId());
    const parentId =
      active?.type === 'group' ? active.id : (active?.parentId ?? null);
    const newLayer: Layer = {
      id: createId('layer'),
      name: name ?? `Capa ${proj.layers.length + 1}`,
      visible: true,
      locked: false,
      alphaLock: false,
      opacity: 1,
      type: 'pixel',
      parentId,
      blendMode: 'normal',
      clippingMask: false,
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

  addGroupLayer(name?: string): Layer {
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Nueva carpeta');
    const proj = this.project();
    const groupCount = proj.layers.filter((l) => l.type === 'group').length;
    const group: Layer = {
      id: createId('group'),
      name: name?.trim() || `Grupo ${groupCount + 1}`,
      visible: true,
      locked: false,
      alphaLock: false,
      opacity: 1,
      type: 'group',
      parentId: null,
      collapsed: false,
      blendMode: 'normal',
      clippingMask: false,
    };
    const activeIdx = proj.layers.findIndex((l) => l.id === this.activeLayerId());
    const insertIdx = activeIdx >= 0 ? activeIdx + 1 : proj.layers.length;
    proj.layers.splice(insertIdx, 0, group);
    this.activeLayerId.set(group.id);
    this.notifyRevision(`Carpeta "${group.name}" creada`);
    return group;
  }

  addMetadataLayer(name?: string): Layer {
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Nueva capa de metadatos');
    const proj = this.project();
    const metaCount = proj.layers.filter((l) => l.type === 'metadata').length;
    const metaLayer: Layer = {
      id: createId('meta'),
      name: name?.trim() || `Colisiones ${metaCount + 1}`,
      visible: true,
      locked: false,
      alphaLock: false,
      opacity: 1,
      type: 'metadata',
      parentId: null,
      blendMode: 'normal',
      clippingMask: false,
    };
    proj.layers.push(metaLayer);
    this.activeLayerId.set(metaLayer.id);
    this.notifyRevision(`Capa de metadatos "${metaLayer.name}" creada`);
    return metaLayer;
  }

  duplicateLayer(layerId: string): void {
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Duplicar capa');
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
    if ((src.type ?? 'pixel') === 'pixel') {
      for (const frame of proj.frames) {
        const srcCel = frame.cels[layerId];
        frame.cels[copy.id] = srcCel
          ? clonePixels(srcCel)
          : createEmptyPixels(proj.width, proj.height);
        const copiedInstances = frame.instances
          .filter((i) => i.layerId === layerId)
          .map((i) => ({ ...i, id: createId('inst'), layerId: copy.id }));
        frame.instances.push(...copiedInstances);
      }
    }
    this.activeLayerId.set(copy.id);
    this.notifyRevision(`Capa "${src.name}" duplicada`);
  }

  deleteLayer(layerId: string): void {
    const proj = this.project();
    if (proj.layers.length <= 1) return;
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Eliminar capa');
    const idx = proj.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return;
    const removed = proj.layers[idx];
    proj.layers.splice(idx, 1);
    for (const l of proj.layers) {
      if (l.parentId === layerId) {
        l.parentId = removed.parentId ?? null;
      }
    }
    for (const frame of proj.frames) {
      delete frame.cels[layerId];
      if (frame.celLinks) {
        delete frame.celLinks[layerId];
      }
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
    this.pushUndoSnapshot('Mover capa');
    const [layer] = proj.layers.splice(idx, 1);
    proj.layers.splice(targetIdx, 0, layer);
    this.notifyRevision('Orden de capas actualizado');
  }

  reorderLayerByTopIndex(fromTopIdx: number, toTopIdx: number): void {
    const proj = this.project();
    const len = proj.layers.length;
    if (
      fromTopIdx < 0 ||
      toTopIdx < 0 ||
      fromTopIdx >= len ||
      toTopIdx >= len ||
      fromTopIdx === toTopIdx
    ) {
      return;
    }
    this.pushUndoSnapshot('Reordenar capas');
    const fromIdx = len - 1 - fromTopIdx;
    const toIdx = len - 1 - toTopIdx;
    const [moved] = proj.layers.splice(fromIdx, 1);
    proj.layers.splice(toIdx, 0, moved);
    this.notifyRevision('Orden de capas actualizado');
  }

  setLayerParent(layerId: string, parentId: string | null): void {
    const proj = this.project();
    const layer = proj.layers.find((l) => l.id === layerId);
    if (!layer || layerId === parentId) return;

    if (parentId !== null) {
      const layerMap = new Map(proj.layers.map((l) => [l.id, l]));
      const targetParent = layerMap.get(parentId);
      if (!targetParent || targetParent.type !== 'group') return;

      // Guard against cyclic hierarchy
      let cursor: Layer | undefined = targetParent;
      const seen = new Set<string>();
      while (cursor) {
        if (cursor.id === layerId) return;
        if (seen.has(cursor.id)) break;
        seen.add(cursor.id);
        cursor = cursor.parentId ? layerMap.get(cursor.parentId) : undefined;
      }
    }

    if ((layer.parentId ?? null) === parentId) return;
    this.pushUndoSnapshot('Cambiar carpeta de capa');
    layer.parentId = parentId;
    this.notifyRevision('Jerarquía de capas actualizada');
  }

  toggleLayerCollapsed(layerId: string): void {
    const layer = this.project().layers.find((l) => l.id === layerId);
    if (!layer) return;
    layer.collapsed = !layer.collapsed;
    this.notifyRevision(undefined, { markDirty: false });
  }

  setLayerBlendMode(layerId: string, blendMode: BlendMode): void {
    const layer = this.project().layers.find((l) => l.id === layerId);
    if (!layer || (layer.blendMode ?? 'normal') === blendMode) return;
    this.pushUndoSnapshot('Cambiar modo de fusión');
    layer.blendMode = blendMode;
    this.notifyRevision(`Modo de fusión: ${blendMode}`);
  }

  toggleLayerClippingMask(layerId: string): void {
    const layer = this.project().layers.find((l) => l.id === layerId);
    if (!layer || layer.type === 'group' || layer.type === 'metadata') return;
    this.pushUndoSnapshot('Alternar máscara de recorte');
    layer.clippingMask = !layer.clippingMask;
    this.notifyRevision(
      layer.clippingMask ? 'Máscara de recorte activada' : 'Máscara de recorte desactivada'
    );
  }

  mergeLayerDown(layerId: string): void {
    const proj = this.project();
    const idx = proj.layers.findIndex((l) => l.id === layerId);
    if (idx <= 0) return;
    const top = proj.layers[idx];
    const bottom = proj.layers[idx - 1];
    if (
      top.type === 'group' ||
      top.type === 'metadata' ||
      bottom.type === 'group' ||
      bottom.type === 'metadata'
    ) {
      return;
    }

    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Combinar hacia abajo');

    const compMap = new Map(proj.components.map((c) => [c.id, c]));
    const mode: BlendMode = top.blendMode ?? 'normal';

    for (let fIdx = 0; fIdx < proj.frames.length; fIdx++) {
      const frame = proj.frames[fIdx];
      const bottomBuf = frame.cels[bottom.id] ?? createEmptyPixels(proj.width, proj.height);
      const topBuf = frame.cels[top.id];
      if (topBuf) {
        blitPixelsWithMode(
          bottomBuf,
          proj.width,
          proj.height,
          topBuf,
          proj.width,
          proj.height,
          0,
          0,
          top.opacity,
          false,
          false,
          mode
        );
      }
      // Bake instances from top layer onto bottom layer
      for (const inst of frame.instances) {
        if (inst.layerId === top.id) {
          const master = compMap.get(inst.componentId);
          if (master) {
            const srcPixels = this.resolveInstancePixels(master, inst, fIdx);
            blitPixelsWithMode(
              bottomBuf,
              proj.width,
              proj.height,
              srcPixels,
              master.width,
              master.height,
              inst.x,
              inst.y,
              top.opacity * inst.opacity,
              inst.flipX,
              inst.flipY,
              mode
            );
          }
        }
      }
      frame.instances = frame.instances.filter((i) => i.layerId !== top.id);
      frame.cels[bottom.id] = bottomBuf;
      delete frame.cels[top.id];
      if (frame.celLinks) {
        delete frame.celLinks[top.id];
      }
    }

    proj.layers.splice(idx, 1);
    this.activeLayerId.set(bottom.id);
    this.notifyRevision(`"${top.name}" combinada con "${bottom.name}"`);
  }

  flattenVisibleLayers(name = 'Flattened'): Layer | null {
    const proj = this.project();
    if (proj.layers.length === 0) return null;

    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Aplanar capas visibles');

    const live = this.project();
    const composedPerFrame = live.frames.map((_f, idx) =>
      compositeFrameAdvanced(
        live.frames[idx],
        live.layers,
        live.components,
        live.width,
        live.height,
        { frameIndex: idx }
      )
    );

    const flatLayer: Layer = {
      id: createId('layer'),
      name: name.trim() || 'Flattened',
      visible: true,
      locked: false,
      alphaLock: false,
      opacity: 1,
      type: 'pixel',
      parentId: null,
      blendMode: 'normal',
      clippingMask: false,
    };

    live.layers = [flatLayer];
    for (let i = 0; i < live.frames.length; i++) {
      live.frames[i].cels = { [flatLayer.id]: composedPerFrame[i] };
      live.frames[i].instances = [];
      live.frames[i].celLinks = {};
    }

    this.activeLayerId.set(flatLayer.id);
    this.selectedInstanceId.set(null);
    this.project.set({ ...live });
    this.notifyRevision(`Capas aplanadas en "${flatLayer.name}"`);
    return flatLayer;
  }

  updateLayer(layerId: string, patch: Partial<Layer>): void {
    const proj = this.project();
    const layer = proj.layers.find((l) => l.id === layerId);
    if (!layer) return;
    Object.assign(layer, patch);
    this.notifyRevision(undefined, { nonUndoable: true });
  }

  // ==================== FRAMES & TIMELINE ====================

  selectFrame(index: number): void {
    const proj = this.project();
    const clamped = Math.max(0, Math.min(index, proj.frames.length - 1));
    if (clamped === this.activeFrameIndex()) return;
    this.commitFloatingSelection(true);
    this.selectedInstanceId.set(null);
    this.selectedMetadataId.set(null);
    this.activeFrameIndex.set(clamped);
  }

  addFrame(duplicateCurrent = false): void {
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot(duplicateCurrent ? 'Duplicar fotograma' : 'Añadir fotograma');
    const proj = this.project();
    const currIdx = this.activeFrameIndex();
    const curr = proj.frames[currIdx];

    const cels: Record<string, Uint8ClampedArray> = {};
    for (const layer of proj.layers) {
      if (layer.type === 'group' || layer.type === 'metadata') continue;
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
      celLinks: {},
      hitboxes: duplicateCurrent
        ? (curr?.hitboxes ?? []).map((b) => ({ ...b, id: createId('hbox') }))
        : [],
      hurtboxes: duplicateCurrent
        ? (curr?.hurtboxes ?? []).map((b) => ({ ...b, id: createId('hbox') }))
        : [],
      sockets: duplicateCurrent
        ? (curr?.sockets ?? []).map((s) => ({ ...s, id: createId('sock') }))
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
    this.notifyRevision(
      duplicateCurrent ? `Fotograma ${insertIdx + 1} duplicado` : `Fotograma ${insertIdx + 1} añadido`
    );
  }

  deleteFrame(index: number): void {
    const proj = this.project();
    if (proj.frames.length <= 1) return;
    if (index < 0 || index >= proj.frames.length) return;
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Eliminar fotograma');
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

    this.activeFrameIndex.set(
      Math.max(0, Math.min(this.activeFrameIndex(), proj.frames.length - 1))
    );
    this.notifyRevision(`Fotograma ${index + 1} eliminado`);
  }

  moveFrame(index: number, direction: 'left' | 'right'): void {
    const target = direction === 'left' ? index - 1 : index + 1;
    this.reorderFrame(index, target);
  }

  reorderFrame(fromIdx: number, toIdx: number): void {
    const proj = this.project();
    const len = proj.frames.length;
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= len || toIdx >= len || fromIdx === toIdx) {
      return;
    }
    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Reordenar fotograma');
    const [frame] = proj.frames.splice(fromIdx, 1);
    proj.frames.splice(toIdx, 0, frame);

    const mapIndex = (idx: number): number => {
      if (idx === fromIdx) return toIdx;
      if (fromIdx < toIdx && idx > fromIdx && idx <= toIdx) return idx - 1;
      if (toIdx < fromIdx && idx >= toIdx && idx < fromIdx) return idx + 1;
      return idx;
    };

    for (const tag of proj.tags) {
      if (tag.fromFrame === fromIdx && tag.toFrame === fromIdx) {
        tag.fromFrame = toIdx;
        tag.toFrame = toIdx;
      } else {
        tag.fromFrame = Math.max(0, Math.min(tag.fromFrame, len - 1));
        tag.toFrame = Math.max(tag.fromFrame, Math.min(tag.toFrame, len - 1));
      }
    }

    this.activeFrameIndex.set(mapIndex(this.activeFrameIndex()));
    this.notifyRevision('Fotograma reordenado');
  }

  setFrameDuration(index: number, durationMs: number): void {
    const proj = this.project();
    const frame = proj.frames[index];
    if (!frame) return;
    const clamped = Math.max(20, Math.min(5000, Math.round(durationMs)));
    if (frame.durationMs === clamped) return;
    frame.durationMs = clamped;
    this.notifyRevision(undefined, { nonUndoable: true });
  }

  applyDurationToAllFrames(durationMs: number): void {
    this.pushUndoSnapshot('Aplicar duración a todos');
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
    this.pushUndoSnapshot('Limpiar celda');
    frame.cels[layerId] = createEmptyPixels(proj.width, proj.height);
    this.syncLinkedCel(layerId, frameIndex);
    this.notifyRevision('Celda limpiada');
  }

  // ==================== LINKED CELS & BATCH TIMELINE ACTIONS ====================

  linkCels(layerId: string, frameIndices: number[]): string | null {
    const proj = this.project();
    const uniqueValid: number[] = [];
    const seen = new Set<number>();
    for (const rawIdx of frameIndices) {
      if (rawIdx >= 0 && rawIdx < proj.frames.length && !seen.has(rawIdx)) {
        seen.add(rawIdx);
        uniqueValid.push(rawIdx);
      }
    }
    if (uniqueValid.length < 2) return null;

    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Enlazar celdas');

    const sourceIdx = uniqueValid[0];
    const sourceFrame = proj.frames[sourceIdx];
    const linkId = sourceFrame.celLinks?.[layerId] ?? createId('link');
    if (!sourceFrame.cels[layerId]) {
      sourceFrame.cels[layerId] = createEmptyPixels(proj.width, proj.height);
    }
    const sourceBuf = sourceFrame.cels[layerId];

    for (const fIdx of uniqueValid) {
      const f = proj.frames[fIdx];
      if (!f.celLinks) f.celLinks = {};
      f.celLinks[layerId] = linkId;
      if (fIdx !== sourceIdx) {
        f.cels[layerId] = clonePixels(sourceBuf);
      }
    }

    this.notifyRevision(`${uniqueValid.length} celdas enlazadas`);
    return linkId;
  }

  unlinkCel(layerId: string, frameIndex: number): void {
    const proj = this.project();
    const frame = proj.frames[frameIndex];
    const oldLinkId = frame?.celLinks?.[layerId];
    if (!frame || !oldLinkId) return;

    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Desenlazar celda');

    delete frame.celLinks![layerId];
    if (frame.cels[layerId]) {
      frame.cels[layerId] = clonePixels(frame.cels[layerId]);
    }

    // Remove dangling singleton linkId if only one frame remains in that link group
    const remaining = proj.frames.filter((f) => f.celLinks?.[layerId] === oldLinkId);
    if (remaining.length === 1 && remaining[0].celLinks) {
      delete remaining[0].celLinks[layerId];
    }

    this.notifyRevision('Celda desenlazada');
  }

  syncLinkedCel(layerId: string, sourceFrameIndex: number): void {
    const proj = this.project();
    const sourceFrame = proj.frames[sourceFrameIndex];
    const linkId = sourceFrame?.celLinks?.[layerId];
    if (!linkId) return;
    const srcBuf = sourceFrame.cels[layerId];
    if (!srcBuf) return;

    for (let i = 0; i < proj.frames.length; i++) {
      if (i === sourceFrameIndex) continue;
      if (proj.frames[i].celLinks?.[layerId] === linkId) {
        proj.frames[i].cels[layerId] = clonePixels(srcBuf);
      }
    }
  }

  reverseFrameRange(fromIdx: number, toIdx: number): void {
    const proj = this.project();
    const start = Math.max(0, Math.min(fromIdx, toIdx));
    const end = Math.min(proj.frames.length - 1, Math.max(fromIdx, toIdx));
    if (end <= start) return;

    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Invertir fotogramas');

    let left = start;
    let right = end;
    while (left < right) {
      const tmp = proj.frames[left];
      proj.frames[left] = proj.frames[right];
      proj.frames[right] = tmp;
      left++;
      right--;
    }

    this.notifyRevision(`Fotogramas ${start + 1}–${end + 1} invertidos`);
  }

  scaleFrameDurations(fromIdx: number, toIdx: number, factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const proj = this.project();
    const start = Math.max(0, Math.min(fromIdx, toIdx));
    const end = Math.min(proj.frames.length - 1, Math.max(fromIdx, toIdx));
    if (start > end) return;

    this.pushUndoSnapshot('Escalar duraciones');
    for (let i = start; i <= end; i++) {
      const next = Math.round(proj.frames[i].durationMs * factor);
      proj.frames[i].durationMs = Math.max(20, Math.min(5000, next));
    }
    this.notifyRevision(`Duraciones de ${start + 1}–${end + 1} escaladas (×${factor})`);
  }

  clearCelRange(layerId: string, fromIdx: number, toIdx: number): void {
    const proj = this.project();
    const start = Math.max(0, Math.min(fromIdx, toIdx));
    const end = Math.min(proj.frames.length - 1, Math.max(fromIdx, toIdx));
    if (start > end) return;

    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Limpiar rango de celdas');
    for (let i = start; i <= end; i++) {
      proj.frames[i].cels[layerId] = createEmptyPixels(proj.width, proj.height);
      this.syncLinkedCel(layerId, i);
    }
    this.notifyRevision(`Celdas ${start + 1}–${end + 1} limpiadas`);
  }

  duplicateFrameRange(fromIdx: number, toIdx: number): void {
    const proj = this.project();
    const start = Math.max(0, Math.min(fromIdx, toIdx));
    const end = Math.min(proj.frames.length - 1, Math.max(fromIdx, toIdx));
    if (start > end) return;

    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Duplicar rango de fotogramas');

    const copies: Frame[] = [];
    for (let i = start; i <= end; i++) {
      const src = proj.frames[i];
      const cels: Record<string, Uint8ClampedArray> = {};
      for (const [lid, buf] of Object.entries(src.cels)) {
        cels[lid] = clonePixels(buf);
      }
      copies.push({
        id: createId('frame'),
        durationMs: src.durationMs,
        cels,
        instances: src.instances.map((inst) => ({ ...inst, id: createId('inst') })),
        celLinks: {},
        hitboxes: (src.hitboxes ?? []).map((b) => ({ ...b, id: createId('hbox') })),
        hurtboxes: (src.hurtboxes ?? []).map((b) => ({ ...b, id: createId('hbox') })),
        sockets: (src.sockets ?? []).map((s) => ({ ...s, id: createId('sock') })),
      });
    }

    const insertIdx = end + 1;
    const count = copies.length;
    proj.frames.splice(insertIdx, 0, ...copies);

    for (const tag of proj.tags) {
      if (tag.fromFrame >= insertIdx) {
        tag.fromFrame += count;
        tag.toFrame += count;
      } else if (tag.toFrame >= end) {
        tag.toFrame += count;
      }
    }

    this.activeFrameIndex.set(insertIdx);
    this.notifyRevision(`${count} fotogramas duplicados`);
  }

  // ==================== ANIMATION TAGS ====================

  addTag(name: string, fromFrame: number, toFrame: number, color: string): void {
    const proj = this.project();
    const f = Math.max(0, Math.min(fromFrame, proj.frames.length - 1));
    const t = Math.max(f, Math.min(toFrame, proj.frames.length - 1));
    this.pushUndoSnapshot('Añadir etiqueta');
    proj.tags.push({
      id: createId('tag'),
      name: name.trim() || 'Animación',
      color,
      fromFrame: f,
      toFrame: t,
    });
    this.notifyRevision(`Etiqueta "${name}" creada`);
  }

  updateTag(tagId: string, patch: Partial<Omit<AnimationTag, 'id'>>): boolean {
    const proj = this.project();
    const tag = proj.tags.find((t) => t.id === tagId);
    if (!tag) return false;
    this.pushUndoSnapshot('Editar etiqueta');
    const liveTag = this.project().tags.find((t) => t.id === tagId);
    if (!liveTag) return false;
    if (patch.name !== undefined) {
      const clean = patch.name.trim();
      if (clean) liveTag.name = clean;
    }
    if (patch.color !== undefined) {
      liveTag.color = patch.color;
    }
    const maxIdx = Math.max(0, this.project().frames.length - 1);
    const nextFrom =
      patch.fromFrame !== undefined
        ? Math.max(0, Math.min(Math.round(patch.fromFrame), maxIdx))
        : liveTag.fromFrame;
    const nextTo =
      patch.toFrame !== undefined
        ? Math.max(nextFrom, Math.min(Math.round(patch.toFrame), maxIdx))
        : Math.max(nextFrom, liveTag.toFrame);
    liveTag.fromFrame = nextFrom;
    liveTag.toFrame = nextTo;
    this.notifyRevision(`Etiqueta "${liveTag.name}" actualizada`);
    return true;
  }

  deleteTag(tagId: string): void {
    this.pushUndoSnapshot('Eliminar etiqueta');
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

  // ==================== SELECTION, CUSTOM BRUSH, ROTSPRITE & CLIPBOARD ====================

  setSelectionFromMask(rect: Rect, mask: Uint8Array): void {
    this.commitFloatingSelection(true);
    if (rect.w <= 0 || rect.h <= 0) {
      this.selectionRect.set(null);
      this.selectionMask.set(null);
      return;
    }
    const width = this.activeCanvasWidth();
    const height = this.activeCanvasHeight();
    this.selectionRect.set({ ...rect });
    this.selectionMask.set({ width, height, mask: new Uint8Array(mask) });
  }

  clearSelection(): void {
    this.commitFloatingSelection(true);
    this.selectionRect.set(null);
    this.selectionMask.set(null);
  }

  private getMatchingMask(width: number, height: number): Uint8Array | null {
    const selMask = this.selectionMask();
    if (selMask && selMask.width === width && selMask.height === height) {
      return selMask.mask;
    }
    return null;
  }

  liftSelection(): boolean {
    if (this.floatingSelection()) return true;
    const rect = this.selectionRect();
    const target = this.getActiveEditableBuffer();
    if (!rect || !target || target.locked) return false;

    this.pushUndoSnapshot('Mover selección');
    const mask = this.getMatchingMask(target.width, target.height);
    const pixels = mask
      ? cropPixelsWithMask(target.buffer, target.width, target.height, rect, mask)
      : cropPixels(target.buffer, target.width, target.height, rect);
    if (mask) {
      clearPixelsWithMask(target.buffer, target.width, target.height, mask);
    } else {
      clearRectPixels(target.buffer, target.width, target.height, rect);
    }
    this.selectionMask.set(null);
    this.floatingSelection.set({
      x: rect.x,
      y: rect.y,
      width: rect.w,
      height: rect.h,
      pixels,
    });
    this.syncActiveEditSideEffects();
    this.notifyRevision();
    return true;
  }

  commitFloatingSelection(recordNotify = true): void {
    const fl = this.floatingSelection();
    if (!fl) return;
    const target = this.getActiveEditableBuffer();
    if (target && !target.locked) {
      blitPixels(
        target.buffer,
        target.width,
        target.height,
        fl.pixels,
        fl.width,
        fl.height,
        fl.x,
        fl.y
      );
      this.syncActiveEditSideEffects();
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
      this.selectionMask.set(null);
      this.notifyRevision('Selección eliminada');
      return;
    }
    const rect = this.selectionRect();
    const target = this.getActiveEditableBuffer();
    if (!rect || !target || target.locked) return;
    this.pushUndoSnapshot('Borrar selección');
    const mask = this.getMatchingMask(target.width, target.height);
    if (mask) {
      clearPixelsWithMask(target.buffer, target.width, target.height, mask);
    } else {
      clearRectPixels(target.buffer, target.width, target.height, rect);
    }
    this.syncActiveEditSideEffects();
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
    const mask = this.getMatchingMask(target.width, target.height);
    this.clipboard = {
      width: rect.w,
      height: rect.h,
      pixels: mask
        ? cropPixelsWithMask(target.buffer, target.width, target.height, rect, mask)
        : cropPixels(target.buffer, target.width, target.height, rect),
    };
    this.statusMessage.set(`Copiado (${rect.w}×${rect.h} px)`);
  }

  pasteClipboard(): void {
    if (!this.clipboard) return;
    const target = this.getActiveEditableBuffer();
    if (!target || target.locked) return;
    this.commitFloatingSelection(false);
    this.pushUndoSnapshot('Pegar');
    this.selectionMask.set(null);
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
        pixels:
          axis === 'h'
            ? flipPixelsH(fl.pixels, fl.width, fl.height)
            : flipPixelsV(fl.pixels, fl.width, fl.height),
      });
      this.notifyRevision(axis === 'h' ? 'Volteado horizontalmente' : 'Volteado verticalmente');
      return;
    }
    const rect = this.selectionRect();
    const target = this.getActiveEditableBuffer();
    if (!target || target.locked) return;

    this.pushUndoSnapshot(axis === 'h' ? 'Voltear horizontal' : 'Voltear vertical');
    if (rect) {
      const mask = this.getMatchingMask(target.width, target.height);
      const cropped = mask
        ? cropPixelsWithMask(target.buffer, target.width, target.height, rect, mask)
        : cropPixels(target.buffer, target.width, target.height, rect);
      const flipped =
        axis === 'h' ? flipPixelsH(cropped, rect.w, rect.h) : flipPixelsV(cropped, rect.w, rect.h);
      if (mask) {
        clearPixelsWithMask(target.buffer, target.width, target.height, mask);
      } else {
        clearRectPixels(target.buffer, target.width, target.height, rect);
      }
      blitPixels(target.buffer, target.width, target.height, flipped, rect.w, rect.h, rect.x, rect.y);
    } else {
      const flipped =
        axis === 'h'
          ? flipPixelsH(target.buffer, target.width, target.height)
          : flipPixelsV(target.buffer, target.width, target.height);
      target.buffer.set(flipped);
    }
    this.syncActiveEditSideEffects();
    this.notifyRevision(axis === 'h' ? 'Volteado horizontalmente' : 'Volteado verticalmente');
  }

  captureCustomBrushFromSelection(name?: string): CustomBrush | null {
    const fl = this.floatingSelection();
    const rect = this.selectionRect();
    const target = this.getActiveEditableBuffer();

    let pixels: Uint8ClampedArray;
    let width: number;
    let height: number;

    if (fl) {
      width = fl.width;
      height = fl.height;
      pixels = clonePixels(fl.pixels);
    } else if (rect && target) {
      const mask = this.getMatchingMask(target.width, target.height);
      width = rect.w;
      height = rect.h;
      pixels = mask
        ? cropPixelsWithMask(target.buffer, target.width, target.height, rect, mask)
        : cropPixels(target.buffer, target.width, target.height, rect);
    } else if (target) {
      const bounds = getOpaqueBounds(target.buffer, target.width, target.height);
      if (!bounds) {
        this.statusMessage.set('No hay píxeles opacos para capturar como pincel');
        return null;
      }
      width = bounds.w;
      height = bounds.h;
      pixels = cropPixels(target.buffer, target.width, target.height, bounds);
    } else {
      return null;
    }

    if (!getOpaqueBounds(pixels, width, height)) {
      this.statusMessage.set('La selección está vacía; dibuja algo antes de capturar el pincel');
      return null;
    }

    const brush: CustomBrush = {
      id: createId('brush'),
      name: name?.trim() || `Pincel ${width}×${height}`,
      width,
      height,
      pixels,
    };
    this.customBrush.set(brush);
    this.activeTool.set('custom-brush');
    this.statusMessage.set(`Pincel personalizado capturado (${width}×${height} px)`);
    return brush;
  }

  rotateSelectionRotSprite(angleDeg: number): boolean {
    if (!Number.isFinite(angleDeg)) return false;

    if (!this.floatingSelection()) {
      if (this.selectionRect()) {
        if (!this.liftSelection()) return false;
      } else {
        const target = this.getActiveEditableBuffer();
        if (!target || target.locked) return false;
        const bounds = getOpaqueBounds(target.buffer, target.width, target.height);
        if (!bounds) return false;

        this.pushUndoSnapshot(`Rotar ${angleDeg}° (RotSprite)`);
        const pixels = cropPixels(target.buffer, target.width, target.height, bounds);
        clearRectPixels(target.buffer, target.width, target.height, bounds);
        this.floatingSelection.set({
          x: bounds.x,
          y: bounds.y,
          width: bounds.w,
          height: bounds.h,
          pixels,
        });
        this.selectionRect.set({ ...bounds });
        this.syncActiveEditSideEffects();
      }
    }

    const fl = this.floatingSelection();
    if (!fl) return false;

    const rotated = rotSpriteRotate(fl.pixels, fl.width, fl.height, angleDeg);
    if (rotated.width <= 0 || rotated.height <= 0) return false;

    const cx = fl.x + fl.width / 2;
    const cy = fl.y + fl.height / 2;
    const nx = Math.round(cx - rotated.width / 2);
    const ny = Math.round(cy - rotated.height / 2);

    this.floatingSelection.set({
      x: nx,
      y: ny,
      width: rotated.width,
      height: rotated.height,
      pixels: rotated.pixels,
    });
    this.selectionRect.set({ x: nx, y: ny, w: rotated.width, h: rotated.height });
    this.selectionMask.set(null);
    this.notifyRevision(`Rotado ${angleDeg}° (RotSprite)`);
    return true;
  }

  // ==================== REUSABLE & ANIMATED COMPONENTS LIBRARY ====================

  private ensureComponentFrames(comp: ComponentMaster): ComponentFrame[] {
    if (!comp.frames || comp.frames.length === 0) {
      comp.frames = [
        {
          id: createId('cframe'),
          durationMs: 120,
          pixels: comp.pixels,
        },
      ];
    } else {
      comp.pixels = comp.frames[0].pixels;
    }
    return comp.frames;
  }

  private resolveInstancePixels(
    master: ComponentMaster,
    inst: ComponentInstance,
    frameIndex: number
  ): Uint8ClampedArray {
    if (inst.animated !== false && master.frames && master.frames.length > 0) {
      const len = master.frames.length;
      const idx = (((frameIndex + (inst.frameOffset ?? 0)) % len) + len) % len;
      return master.frames[idx].pixels;
    }
    return master.pixels;
  }

  syncComponentMasterPreview(compId: string): void {
    const comp = this.project().components.find((c) => c.id === compId);
    if (comp?.frames && comp.frames.length > 0) {
      comp.pixels = comp.frames[0].pixels;
    }
  }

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
      const mask = this.getMatchingMask(target.width, target.height);
      w = rect.w;
      h = rect.h;
      pixels = mask
        ? cropPixelsWithMask(target.buffer, target.width, target.height, rect, mask)
        : cropPixels(target.buffer, target.width, target.height, rect);
    } else {
      const bounds = getOpaqueBounds(target.buffer, target.width, target.height);
      if (!bounds) {
        this.statusMessage.set(
          'La capa/selección está vacía; dibuja algo antes de crear un componente'
        );
        return null;
      }
      w = bounds.w;
      h = bounds.h;
      pixels = cropPixels(target.buffer, target.width, target.height, bounds);
    }

    this.pushUndoSnapshot('Crear componente');
    const comp: ComponentMaster = {
      id: createId('comp'),
      name: name?.trim() || `Componente_${proj.components.length + 1}`,
      width: w,
      height: h,
      pixels,
      createdAt: Date.now(),
      frames: [{ id: createId('cframe'), durationMs: 120, pixels }],
      folder: '',
      tags: [],
    };
    proj.components.push(comp);
    this.rightDockTab.set('components');
    this.notifyRevision(`Componente "${comp.name}" (${w}×${h}) guardado en librería`);
    return comp;
  }

  createBlankComponent(name: string, width: number, height: number): ComponentMaster {
    this.pushUndoSnapshot('Nuevo componente');
    const proj = this.project();
    const clampedW = Math.max(1, Math.min(128, width));
    const clampedH = Math.max(1, Math.min(128, height));
    const pixels = createEmptyPixels(clampedW, clampedH);
    const comp: ComponentMaster = {
      id: createId('comp'),
      name: name.trim() || `Componente_${proj.components.length + 1}`,
      width: clampedW,
      height: clampedH,
      pixels,
      createdAt: Date.now(),
      frames: [{ id: createId('cframe'), durationMs: 120, pixels }],
      folder: '',
      tags: [],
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
    if (!comp || comp.name === clean) return;
    comp.name = clean;
    this.notifyRevision(undefined, { nonUndoable: true });
  }

  updateComponentMeta(
    compId: string,
    patch: { name?: string; folder?: string; tags?: string[] }
  ): void {
    const comp = this.project().components.find((c) => c.id === compId);
    if (!comp) return;
    if (patch.name !== undefined) {
      const clean = patch.name.trim();
      if (clean) comp.name = clean;
    }
    if (patch.folder !== undefined) {
      comp.folder = patch.folder.trim();
    }
    if (patch.tags !== undefined) {
      comp.tags = patch.tags.map((t) => t.trim()).filter((t) => t.length > 0);
    }
    this.notifyRevision('Metadatos de componente actualizados', { nonUndoable: true });
  }

  deleteComponent(compId: string): void {
    this.pushUndoSnapshot('Eliminar componente');
    const proj = this.project();
    proj.components = proj.components.filter((c) => c.id !== compId);
    for (const f of proj.frames) {
      f.instances = f.instances.filter((i) => i.componentId !== compId);
    }
    if (this.editingComponentId() === compId) {
      this.editingComponentId.set(null);
      this.editingComponentFrameIndex.set(0);
    }
    this.selectedInstanceId.set(null);
    this.notifyRevision('Componente y sus instancias eliminados');
  }

  enterComponentEditMode(compId: string): void {
    this.stopPlayback();
    this.commitFloatingSelection(true);
    this.selectionRect.set(null);
    this.selectionMask.set(null);
    this.selectedInstanceId.set(null);
    const comp = this.project().components.find((c) => c.id === compId);
    if (!comp) return;
    this.ensureComponentFrames(comp);
    this.editingComponentId.set(compId);
    this.editingComponentFrameIndex.set(0);
    this.pan.set({ x: 0, y: 0 });
    this.zoom.set(this.computeIdealZoom(comp.width, comp.height));
    this.notifyRevision(`Editando componente maestro "${comp.name}"`, { markDirty: false });
  }

  exitComponentEditMode(): void {
    const compId = this.editingComponentId();
    if (!compId) return;
    this.commitFloatingSelection(true);
    this.syncComponentMasterPreview(compId);
    this.selectionRect.set(null);
    this.selectionMask.set(null);
    this.editingComponentId.set(null);
    this.editingComponentFrameIndex.set(0);
    const proj = this.project();
    this.pan.set({ x: 0, y: 0 });
    this.zoom.set(this.computeIdealZoom(proj.width, proj.height));
    this.notifyRevision('De vuelta a la escena principal (instancias actualizadas)', {
      markDirty: false,
    });
  }

  selectComponentFrame(idx: number): void {
    const comp = this.editingComponent();
    if (!comp) return;
    const frames = this.ensureComponentFrames(comp);
    const clamped = Math.max(0, Math.min(idx, frames.length - 1));
    if (clamped === this.editingComponentFrameIndex()) return;
    this.commitFloatingSelection(true);
    this.editingComponentFrameIndex.set(clamped);
    this.notifyRevision(undefined, { markDirty: false });
  }

  addComponentFrame(compId: string, duplicateCurrent = false): ComponentFrame | null {
    const comp = this.project().components.find((c) => c.id === compId);
    if (!comp) return null;

    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Añadir fotograma de componente');

    const liveComp = this.project().components.find((c) => c.id === compId);
    if (!liveComp) return null;
    const frames = this.ensureComponentFrames(liveComp);
    const srcIdx =
      this.editingComponentId() === compId
        ? Math.max(0, Math.min(this.editingComponentFrameIndex(), frames.length - 1))
        : frames.length - 1;
    const srcFrame = frames[srcIdx];

    const newFrame: ComponentFrame = {
      id: createId('cframe'),
      durationMs: srcFrame?.durationMs ?? 120,
      pixels:
        duplicateCurrent && srcFrame
          ? clonePixels(srcFrame.pixels)
          : createEmptyPixels(liveComp.width, liveComp.height),
    };

    const insertIdx = srcIdx + 1;
    frames.splice(insertIdx, 0, newFrame);
    this.syncComponentMasterPreview(compId);
    if (this.editingComponentId() === compId) {
      this.editingComponentFrameIndex.set(insertIdx);
    }
    this.notifyRevision(`Fotograma ${insertIdx + 1} añadido a "${liveComp.name}"`);
    return newFrame;
  }

  deleteComponentFrame(compId: string, idx: number): void {
    const comp = this.project().components.find((c) => c.id === compId);
    if (!comp) return;
    const frames = this.ensureComponentFrames(comp);
    if (frames.length <= 1 || idx < 0 || idx >= frames.length) return;

    this.commitFloatingSelection(true);
    this.pushUndoSnapshot('Eliminar fotograma de componente');

    const liveComp = this.project().components.find((c) => c.id === compId);
    if (!liveComp?.frames || liveComp.frames.length <= 1) return;
    liveComp.frames.splice(idx, 1);
    this.syncComponentMasterPreview(compId);

    if (this.editingComponentId() === compId) {
      this.editingComponentFrameIndex.set(
        Math.max(0, Math.min(this.editingComponentFrameIndex(), liveComp.frames.length - 1))
      );
    }
    this.notifyRevision(`Fotograma eliminado de "${liveComp.name}"`);
  }

  setComponentFrameDuration(compId: string, idx: number, durationMs: number): void {
    const comp = this.project().components.find((c) => c.id === compId);
    if (!comp) return;
    const frames = this.ensureComponentFrames(comp);
    const frame = frames[idx];
    if (!frame) return;
    const clamped = Math.max(20, Math.min(5000, Math.round(durationMs)));
    if (frame.durationMs === clamped) return;
    frame.durationMs = clamped;
    this.notifyRevision(undefined, { nonUndoable: true });
  }

  async loadGlobalLibrary(): Promise<GlobalLibraryItem[]> {
    return this.globalLibrary.load();
  }

  async saveComponentToGlobalLibrary(compId: string): Promise<GlobalLibraryItem | null> {
    const comp = this.project().components.find((c) => c.id === compId);
    if (!comp) return null;
    const frames =
      comp.frames && comp.frames.length > 0
        ? comp.frames
        : [{ id: createId('cframe'), durationMs: 120, pixels: comp.pixels }];

    const now = Date.now();
    const item: GlobalLibraryItem = {
      id: comp.id,
      name: comp.name,
      width: comp.width,
      height: comp.height,
      folder: comp.folder ?? '',
      tags: comp.tags ? [...comp.tags] : [],
      framesB64: frames.map((f) => ({
        id: f.id,
        durationMs: f.durationMs,
        pixelsB64: uint8ToBase64(f.pixels),
      })),
      createdAt: comp.createdAt || now,
      updatedAt: now,
    };

    await this.globalLibrary.saveComponent(item);
    this.statusMessage.set(`"${comp.name}" guardado en la librería global`);
    return item;
  }

  async importComponentFromGlobalLibrary(globalId: string): Promise<ComponentMaster | null> {
    let item = this.globalLibrary.items().find((i) => i.id === globalId);
    if (!item) {
      await this.globalLibrary.load();
      item = this.globalLibrary.items().find((i) => i.id === globalId);
    }
    if (!item) return null;

    const frames: ComponentFrame[] =
      item.framesB64.length > 0
        ? item.framesB64.map((fb) => ({
            id: createId('cframe'),
            durationMs: fb.durationMs,
            pixels: base64ToUint8Clamped(fb.pixelsB64),
          }))
        : [
            {
              id: createId('cframe'),
              durationMs: 120,
              pixels: createEmptyPixels(item.width, item.height),
            },
          ];

    this.pushUndoSnapshot('Importar componente global');
    const comp: ComponentMaster = {
      id: createId('comp'),
      name: item.name,
      width: item.width,
      height: item.height,
      pixels: frames[0].pixels,
      frames,
      folder: item.folder,
      tags: [...item.tags],
      createdAt: Date.now(),
    };
    this.project().components.push(comp);
    this.rightDockTab.set('components');
    this.notifyRevision(`"${comp.name}" importado desde librería global`);
    return comp;
  }

  async deleteFromGlobalLibrary(globalId: string): Promise<void> {
    await this.globalLibrary.deleteComponent(globalId);
    this.statusMessage.set('Componente eliminado de la librería global');
  }

  instantiateComponent(compId: string, allFrames = false): void {
    const proj = this.project();
    const comp = proj.components.find((c) => c.id === compId);
    const layer = this.activeLayer();
    if (!comp || !layer) return;

    if (this.editingComponentId()) {
      this.exitComponentEditMode();
    }

    this.pushUndoSnapshot('Instanciar componente');
    const x = Math.floor((proj.width - comp.width) / 2);
    const y = Math.floor((proj.height - comp.height) / 2);
    const isAnimated = (comp.frames?.length ?? 0) > 1;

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
          frameOffset: 0,
          animated: isAnimated,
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
        frameOffset: 0,
        animated: isAnimated,
      };
      frame.instances.push(inst);
      this.selectedInstanceId.set(inst.id);
      this.notifyRevision(
        `Instancia de "${comp.name}" añadida al fotograma ${this.activeFrameIndex() + 1}`
      );
    }
  }

  updateInstance(instId: string, patch: Partial<ComponentInstance>, pushHistory = false): void {
    const frame = this.activeFrame();
    const inst = frame?.instances.find((i) => i.id === instId);
    if (!inst) return;
    if (pushHistory) this.pushUndoSnapshot('Editar instancia');
    Object.assign(inst, patch);
    this.notifyRevision(undefined, { nonUndoable: !pushHistory });
  }

  deleteInstance(instId: string): void {
    const frame = this.activeFrame();
    if (!frame) return;
    this.pushUndoSnapshot('Eliminar instancia');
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

    this.pushUndoSnapshot('Rasterizar instancia');
    if (!frame.cels[inst.layerId]) {
      frame.cels[inst.layerId] = createEmptyPixels(proj.width, proj.height);
    }
    const srcPixels = this.resolveInstancePixels(master, inst, this.activeFrameIndex());
    blitPixels(
      frame.cels[inst.layerId],
      proj.width,
      proj.height,
      srcPixels,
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
    this.syncLinkedCel(inst.layerId, this.activeFrameIndex());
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

  // ==================== GAME PIPELINE METADATA ====================

  setProjectPivot(pivot: Point | null): void {
    this.pushUndoSnapshot('Cambiar pivote');
    const clean = pivot ? { x: Math.round(pivot.x), y: Math.round(pivot.y) } : null;
    this.project.update((p) => ({ ...p, pivot: clean }));
    this.notifyRevision(clean ? `Pivote en (${clean.x}, ${clean.y})` : 'Pivote eliminado');
  }

  addMetadataBox(kind: MetadataBoxKind, box: Omit<MetadataBox, 'id' | 'kind'>): MetadataBox | null {
    const frame = this.activeFrame();
    if (!frame) return null;
    this.pushUndoSnapshot(kind === 'hitbox' ? 'Añadir hitbox' : 'Añadir hurtbox');
    const liveFrame = this.activeFrame();
    if (!liveFrame) return null;

    const listKey = kind === 'hitbox' ? 'hitboxes' : 'hurtboxes';
    if (!liveFrame[listKey]) liveFrame[listKey] = [];

    const created: MetadataBox = {
      ...box,
      id: createId('hbox'),
      kind,
      name: box.name.trim() || (kind === 'hitbox' ? 'Hitbox' : 'Hurtbox'),
      color: box.color ?? (kind === 'hitbox' ? '#ff5c7c' : '#38d9a9'),
    };
    liveFrame[listKey]!.push(created);
    this.selectedMetadataId.set(created.id);
    this.notifyRevision(`${kind === 'hitbox' ? 'Hitbox' : 'Hurtbox'} "${created.name}" añadida`);
    return created;
  }

  updateMetadataBox(kind: MetadataBoxKind, id: string, patch: Partial<MetadataBox>): void {
    const frame = this.activeFrame();
    const listKey = kind === 'hitbox' ? 'hitboxes' : 'hurtboxes';
    if (!frame?.[listKey]?.some((b) => b.id === id)) return;

    this.pushUndoSnapshot(kind === 'hitbox' ? 'Editar hitbox' : 'Editar hurtbox');
    const liveTarget = this.activeFrame()?.[listKey]?.find((b) => b.id === id);
    if (!liveTarget) return;
    Object.assign(liveTarget, patch, { id: liveTarget.id, kind });
    this.notifyRevision();
  }

  deleteMetadataBox(kind: MetadataBoxKind, id: string): void {
    const frame = this.activeFrame();
    const listKey = kind === 'hitbox' ? 'hitboxes' : 'hurtboxes';
    if (!frame?.[listKey]?.some((b) => b.id === id)) return;

    this.pushUndoSnapshot(kind === 'hitbox' ? 'Eliminar hitbox' : 'Eliminar hurtbox');
    const liveFrame = this.activeFrame();
    if (!liveFrame?.[listKey]) return;
    liveFrame[listKey] = liveFrame[listKey]!.filter((b) => b.id !== id);
    if (this.selectedMetadataId() === id) {
      this.selectedMetadataId.set(null);
    }
    this.notifyRevision(`${kind === 'hitbox' ? 'Hitbox' : 'Hurtbox'} eliminada`);
  }

  addSocket(socket: Omit<MetadataSocket, 'id'>): MetadataSocket | null {
    const frame = this.activeFrame();
    if (!frame) return null;
    this.pushUndoSnapshot('Añadir socket');
    const liveFrame = this.activeFrame();
    if (!liveFrame) return null;

    if (!liveFrame.sockets) liveFrame.sockets = [];
    const created: MetadataSocket = {
      ...socket,
      id: createId('sock'),
      name: socket.name.trim() || 'Socket',
      color: socket.color ?? '#ffd166',
    };
    liveFrame.sockets.push(created);
    this.selectedMetadataId.set(created.id);
    this.notifyRevision(`Socket "${created.name}" añadido`);
    return created;
  }

  updateSocket(id: string, patch: Partial<MetadataSocket>): void {
    const frame = this.activeFrame();
    if (!frame?.sockets?.some((s) => s.id === id)) return;

    this.pushUndoSnapshot('Editar socket');
    const liveTarget = this.activeFrame()?.sockets?.find((s) => s.id === id);
    if (!liveTarget) return;
    Object.assign(liveTarget, patch, { id: liveTarget.id });
    this.notifyRevision();
  }

  deleteSocket(id: string): void {
    const frame = this.activeFrame();
    if (!frame?.sockets?.some((s) => s.id === id)) return;

    this.pushUndoSnapshot('Eliminar socket');
    const liveFrame = this.activeFrame();
    if (!liveFrame?.sockets) return;
    liveFrame.sockets = liveFrame.sockets.filter((s) => s.id !== id);
    if (this.selectedMetadataId() === id) {
      this.selectedMetadataId.set(null);
    }
    this.notifyRevision('Socket eliminado');
  }

  addNineSlice(slice: Omit<NineSlice, 'id'>): NineSlice {
    this.pushUndoSnapshot('Añadir 9-Slice');
    const created: NineSlice = {
      ...slice,
      id: createId('slice'),
      name: slice.name.trim() || 'Slice',
    };
    this.project.update((p) => ({
      ...p,
      slices: [...(p.slices ?? []), created],
    }));
    this.selectedMetadataId.set(created.id);
    this.notifyRevision(`9-Slice "${created.name}" añadido`);
    return created;
  }

  updateNineSlice(id: string, patch: Partial<NineSlice>): void {
    if (!this.project().slices?.some((s) => s.id === id)) return;
    this.pushUndoSnapshot('Editar 9-Slice');
    this.project.update((p) => ({
      ...p,
      slices: (p.slices ?? []).map((s) => (s.id === id ? { ...s, ...patch, id: s.id } : s)),
    }));
    this.notifyRevision();
  }

  deleteNineSlice(id: string): void {
    if (!this.project().slices?.some((s) => s.id === id)) return;
    this.pushUndoSnapshot('Eliminar 9-Slice');
    this.project.update((p) => ({
      ...p,
      slices: (p.slices ?? []).filter((s) => s.id !== id),
    }));
    if (this.selectedMetadataId() === id) {
      this.selectedMetadataId.set(null);
    }
    this.notifyRevision('9-Slice eliminado');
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
    this.notifyRevision(`Referencia "${name}" añadida`, { nonUndoable: true });
  }

  snapshotCurrentFrameAsReference(): void {
    const proj = this.project();
    const frame = this.activeFrame();
    if (!frame) return;
    const composed = this.compositeProjectFrame(this.activeFrameIndex());
    const dataUrl = pixelsToDataUrl(composed, proj.width, proj.height, 1);
    this.addReference(
      `Ref_Frame_${this.activeFrameIndex() + 1}`,
      dataUrl,
      proj.width,
      proj.height
    );
  }

  updateReference(refId: string, patch: Partial<ReferenceItem>): void {
    const proj = this.project();
    const ref = proj.references.find((r) => r.id === refId);
    if (!ref) return;
    Object.assign(ref, patch);
    this.notifyRevision(undefined, { nonUndoable: true });
  }

  deleteReference(refId: string): void {
    if (this.floatingReferenceId() === refId) {
      this.floatingReferenceId.set(null);
    }
    this.project.update((p) => ({
      ...p,
      references: p.references.filter((r) => r.id !== refId),
    }));
    this.notifyRevision('Referencia eliminada', { nonUndoable: true });
  }
}
