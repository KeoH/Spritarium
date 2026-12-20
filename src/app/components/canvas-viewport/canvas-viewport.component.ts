import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ComponentInstance, Point, Rect, RGBA } from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import {
  bresenhamLine,
  compositeFrame,
  floodFill,
  getPixel,
  hexToRgba,
  pixelPerfectFilter,
  rasterizeEllipse,
  rasterizeRect,
  rgbaToHex,
  stampBrush,
} from '../../core/utils/pixel-algorithms';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-canvas-viewport',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="viewport-shell" #container>
      @if (store.editingComponent(); as comp) {
        <div class="comp-banner" role="status">
          <div class="comp-banner-info">
            <app-icon name="component" [size]="15" />
            <span>
              Editando componente maestro: <strong>{{ comp.name }}</strong>
              ({{ comp.width }}×{{ comp.height }} px) — Los cambios actualizan todas sus instancias
            </span>
          </div>
          <button type="button" class="btn-return" (click)="store.exitComponentEditMode()">
            Volver a la escena
          </button>
        </div>
      }

      <canvas
        #mainCanvas
        class="main-canvas"
        [class.cursor-pan]="isSpacePressed() || store.activeTool() === 'pan'"
        [class.cursor-eyedropper]="isAltPressed() || store.activeTool() === 'eyedropper'"
        (pointerdown)="onPointerDown($event)"
        (pointermove)="onPointerMove($event)"
        (pointerup)="onPointerUp($event)"
        (pointerleave)="onPointerLeave()"
        (wheel)="onWheel($event)"
        (contextmenu)="$event.preventDefault()"
      ></canvas>

      <!-- Bottom-left status pill -->
      <div class="canvas-hud-left">
        @if (store.hoverPixel(); as pt) {
          <span class="hud-chip mono">X:{{ pt.x }} Y:{{ pt.y }}</span>
        } @else {
          <span class="hud-chip mono">—</span>
        }
        @if (store.selectionRect(); as sel) {
          <span class="hud-chip mono accent">Sel {{ sel.w }}×{{ sel.h }}</span>
        }
        <span class="hud-status">{{ store.statusMessage() }}</span>
      </div>

      <!-- Floating Live Animation Preview -->
      @if (store.showPreviewWindow() && !store.editingComponent()) {
        <section class="preview-card" aria-label="Vista previa de animación">
          <header class="preview-header">
            <span class="preview-title">Vista previa</span>
            <div class="preview-controls">
              <button
                type="button"
                class="mini-btn"
                [title]="store.isPlaying() ? 'Pausar' : 'Reproducir'"
                (click)="store.togglePlayback()"
              >
                <app-icon [name]="store.isPlaying() ? 'pause' : 'play'" [size]="12" />
              </button>
              <button
                type="button"
                class="mini-btn mono"
                title="Cambiar escala de vista previa"
                (click)="cyclePreviewScale()"
              >
                {{ store.previewScale() }}x
              </button>
              <button
                type="button"
                class="mini-btn"
                title="Ocultar vista previa"
                (click)="store.showPreviewWindow.set(false)"
              >
                <app-icon name="close" [size]="12" />
              </button>
            </div>
          </header>
          <div class="preview-stage pixel-checker">
            <canvas
              #previewCanvas
              class="pixelated"
              [width]="store.project().width"
              [height]="store.project().height"
              [style.width.px]="store.project().width * store.previewScale()"
              [style.height.px]="store.project().height * store.previewScale()"
            ></canvas>
          </div>
          <footer class="preview-footer mono">
            <span>F{{ store.activeFrameIndex() + 1 }}/{{ store.project().frames.length }}</span>
            @if (store.activeTag(); as tag) {
              <span class="tag-dot" [style.color]="tag.color">● {{ tag.name }}</span>
            }
          </footer>
        </section>
      } @else if (!store.editingComponent()) {
        <button
          type="button"
          class="preview-reopen"
          (click)="store.showPreviewWindow.set(true)"
        >
          <app-icon name="play" [size]="12" />
          <span>Vista previa</span>
        </button>
      }
    </div>
  `,
  styles: [`
    :host {
      display: flex;
      flex: 1;
      min-width: 0;
      min-height: 0;
    }

    .viewport-shell {
      position: relative;
      flex: 1;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      background:
        radial-gradient(circle at 50% 45%, #191d29 0%, #10131b 75%);
    }

    .main-canvas {
      display: block;
      width: 100%;
      height: 100%;
      cursor: crosshair;
      touch-action: none;
    }

    .main-canvas.cursor-pan {
      cursor: grab;
    }
    .main-canvas.cursor-pan:active {
      cursor: grabbing;
    }
    .main-canvas.cursor-eyedropper {
      cursor: copy;
    }

    .comp-banner {
      position: absolute;
      top: 10px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 8;
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 7px 12px;
      border-radius: var(--radius-md);
      background: rgba(34, 26, 14, 0.94);
      border: 1px solid var(--amber);
      color: #ffdfa8;
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5);
      font-size: 12px;
      width: max-content;
      max-width: calc(100% - 24px);
    }

    .comp-banner-info {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .btn-return {
      background: var(--amber);
      color: #1c1306;
      border: none;
      border-radius: var(--radius-sm);
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }

    .btn-return:hover {
      filter: brightness(1.08);
    }

    .canvas-hud-left {
      position: absolute;
      left: 12px;
      bottom: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      pointer-events: none;
      z-index: 6;
    }

    .hud-chip {
      background: rgba(20, 23, 33, 0.88);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      padding: 3px 7px;
      font-size: 11px;
      color: var(--text-primary);
      backdrop-filter: blur(6px);
    }

    .hud-chip.accent {
      border-color: var(--accent);
      color: var(--accent);
    }

    .hud-status {
      background: rgba(20, 23, 33, 0.78);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-sm);
      padding: 3px 8px;
      font-size: 11px;
      color: var(--text-secondary);
      max-width: 360px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .mono {
      font-family: var(--font-mono);
    }

    .preview-card {
      position: absolute;
      right: 12px;
      bottom: 12px;
      z-index: 6;
      background: rgba(22, 25, 34, 0.94);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5);
      min-width: 148px;
      overflow: hidden;
      backdrop-filter: blur(8px);
    }

    .preview-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 5px 8px;
      border-bottom: 1px solid var(--border-subtle);
      background: rgba(30, 34, 46, 0.8);
    }

    .preview-title {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-secondary);
    }

    .preview-controls {
      display: flex;
      align-items: center;
      gap: 3px;
    }

    .mini-btn {
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      border-radius: 4px;
      height: 20px;
      min-width: 20px;
      padding: 0 4px;
      font-size: 10px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .mini-btn:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .preview-stage {
      padding: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 96px;
      max-width: 240px;
      max-height: 240px;
      overflow: auto;
    }

    .preview-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 8px;
      font-size: 10px;
      color: var(--text-muted);
      border-top: 1px solid var(--border-subtle);
    }

    .tag-dot {
      font-weight: 600;
    }

    .preview-reopen {
      position: absolute;
      right: 12px;
      bottom: 12px;
      z-index: 6;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-strong);
      background: rgba(22, 25, 34, 0.92);
      color: var(--text-secondary);
      font-size: 11px;
    }

    .preview-reopen:hover {
      color: var(--text-primary);
      border-color: var(--accent);
    }
  `],
})
export class CanvasViewportComponent implements AfterViewInit {
  readonly store = inject(EditorStoreService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly containerRef = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('mainCanvas');
  private readonly previewCanvasRef = viewChild<ElementRef<HTMLCanvasElement>>('previewCanvas');

  readonly isSpacePressed = signal(false);
  readonly isAltPressed = signal(false);

  private resizeObserver: ResizeObserver | null = null;
  private offscreenCanvas = document.createElement('canvas');
  private offscreenCtx = this.offscreenCanvas.getContext('2d')!;
  private refImageCache = new Map<string, HTMLImageElement>();

  // Pointer interaction state
  private interactionMode:
    | 'none'
    | 'pan'
    | 'draw'
    | 'shape'
    | 'select-drag'
    | 'move-floating'
    | 'move-instance' = 'none';
  private activePointerId: number | null = null;
  private activeStrokeColor: RGBA = { r: 255, g: 255, b: 255, a: 255 };
  private panStartClient: Point = { x: 0, y: 0 };
  private panStartOffset: Point = { x: 0, y: 0 };

  // Stroke tracking
  private rawStrokePoints: Point[] = [];
  private strokeBaseBuffer: Uint8ClampedArray | null = null;
  private shapeStart: Point | null = null;
  private shapeEnd: Point | null = null;

  // Dragging floating selection or component instance
  private dragStartPixel: Point = { x: 0, y: 0 };
  private dragInitialPos: Point = { x: 0, y: 0 };
  private draggedInstanceId: string | null = null;

  constructor() {
    // Re-render whenever any visual store signal changes
    effect(() => {
      this.store.revision();
      this.store.activeFrameIndex();
      this.store.activeLayerId();
      this.store.editingComponentId();
      this.store.selectedInstanceId();
      this.store.zoom();
      this.store.pan();
      this.store.showGrid();
      this.store.mirrorX();
      this.store.mirrorY();
      this.store.onionSkin();
      this.store.selectionRect();
      this.store.floatingSelection();
      this.store.hoverPixel();
      this.store.activeTool();
      this.store.brushSize();
      this.store.showPreviewWindow();
      this.store.previewScale();
      this.renderAll();
    });
  }

  ngAfterViewInit(): void {
    const container = this.containerRef().nativeElement;
    this.resizeObserver = new ResizeObserver(() => {
      this.resizeCanvasToContainer();
      this.renderAll();
    });
    this.resizeObserver.observe(container);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !this.isInputFocused()) {
        this.isSpacePressed.set(true);
      }
      if (e.key === 'Alt') {
        this.isAltPressed.set(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') this.isSpacePressed.set(false);
      if (e.key === 'Alt') this.isAltPressed.set(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    this.destroyRef.onDestroy(() => {
      this.resizeObserver?.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    });

    this.resizeCanvasToContainer();
    this.renderAll();
  }

  cyclePreviewScale(): void {
    const scales = [1, 2, 4, 6];
    const curr = this.store.previewScale();
    const next = scales[(scales.indexOf(curr) + 1) % scales.length];
    this.store.previewScale.set(next);
  }

  private isInputFocused(): boolean {
    const el = document.activeElement;
    return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
  }

  private resizeCanvasToContainer(): void {
    const container = this.containerRef().nativeElement;
    const canvas = this.canvasRef().nativeElement;
    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  }

  private getCanvasOriginCss(): { originX: number; originY: number; zoom: number } {
    const container = this.containerRef().nativeElement;
    const rect = container.getBoundingClientRect();
    const zoom = this.store.zoom();
    const w = this.store.activeCanvasWidth() * zoom;
    const h = this.store.activeCanvasHeight() * zoom;
    const pan = this.store.pan();
    return {
      originX: Math.floor((rect.width - w) / 2 + pan.x),
      originY: Math.floor((rect.height - h) / 2 + pan.y),
      zoom,
    };
  }

  private clientToPixel(clientX: number, clientY: number): Point {
    const rect = this.canvasRef().nativeElement.getBoundingClientRect();
    const { originX, originY, zoom } = this.getCanvasOriginCss();
    const lx = clientX - rect.left - originX;
    const ly = clientY - rect.top - originY;
    return {
      x: Math.floor(lx / zoom),
      y: Math.floor(ly / zoom),
    };
  }

  // ==================== POINTER EVENTS ====================

  onPointerDown(ev: PointerEvent): void {
    const canvas = this.canvasRef().nativeElement;
    canvas.setPointerCapture(ev.pointerId);
    this.activePointerId = ev.pointerId;

    // Middle click, spacebar, or pan tool -> Pan
    if (ev.button === 1 || this.isSpacePressed() || this.store.activeTool() === 'pan') {
      this.interactionMode = 'pan';
      this.panStartClient = { x: ev.clientX, y: ev.clientY };
      this.panStartOffset = { ...this.store.pan() };
      return;
    }

    const pt = this.clientToPixel(ev.clientX, ev.clientY);
    this.store.hoverPixel.set(pt);

    // Alt-click or Eyedropper -> Pick color
    if (ev.altKey || this.store.activeTool() === 'eyedropper') {
      this.pickColorAt(pt, ev.button === 2);
      return;
    }

    const tool = this.store.activeTool();
    const useSecondary = ev.button === 2;
    const hex = useSecondary ? this.store.secondaryColor() : this.store.primaryColor();
    this.activeStrokeColor = tool === 'eraser' ? { r: 0, g: 0, b: 0, a: 0 } : hexToRgba(hex, 255);

    if (tool === 'select') {
      this.handleSelectPointerDown(pt);
      return;
    }

    // Any drawing tool commits existing floating selection first
    this.store.commitFloatingSelection(true);

    const target = this.store.getActiveEditableBuffer();
    if (!target) return;
    if (target.locked) {
      this.store.statusMessage.set('La capa activa está bloqueada u oculta');
      return;
    }

    if (tool === 'bucket') {
      this.store.pushUndoSnapshot();
      const changed = floodFill(
        target.buffer,
        target.width,
        target.height,
        pt.x,
        pt.y,
        this.activeStrokeColor,
        target.alphaLock
      );
      if (changed) {
        this.store.notifyRevision('Relleno aplicado');
      }
      return;
    }

    if (tool === 'pencil' || tool === 'eraser') {
      this.store.pushUndoSnapshot();
      this.interactionMode = 'draw';
      this.strokeBaseBuffer = new Uint8ClampedArray(target.buffer);
      this.rawStrokePoints = [pt];
      this.applyStrokeToBuffer(target.buffer, target.width, target.height, target.alphaLock);
      this.store.notifyRevision();
      return;
    }

    if (tool === 'line' || tool === 'rect' || tool === 'ellipse') {
      this.interactionMode = 'shape';
      this.shapeStart = pt;
      this.shapeEnd = pt;
      this.renderAll();
    }
  }

  onPointerMove(ev: PointerEvent): void {
    const pt = this.clientToPixel(ev.clientX, ev.clientY);
    const prevHover = this.store.hoverPixel();
    if (!prevHover || prevHover.x !== pt.x || prevHover.y !== pt.y) {
      this.store.hoverPixel.set(pt);
    }

    if (this.interactionMode === 'pan') {
      const dx = ev.clientX - this.panStartClient.x;
      const dy = ev.clientY - this.panStartClient.y;
      this.store.pan.set({
        x: this.panStartOffset.x + dx,
        y: this.panStartOffset.y + dy,
      });
      return;
    }

    if (this.interactionMode === 'draw') {
      const target = this.store.getActiveEditableBuffer();
      if (!target || !this.strokeBaseBuffer) return;
      const last = this.rawStrokePoints[this.rawStrokePoints.length - 1];
      if (last && last.x === pt.x && last.y === pt.y) return;

      // Interpolate gaps with Bresenham so fast strokes never skip pixels
      if (last) {
        const linePts = bresenhamLine(last.x, last.y, pt.x, pt.y);
        for (let i = 1; i < linePts.length; i++) {
          this.rawStrokePoints.push(linePts[i]);
        }
      } else {
        this.rawStrokePoints.push(pt);
      }

      this.applyStrokeToBuffer(target.buffer, target.width, target.height, target.alphaLock);
      this.store.notifyRevision();
      return;
    }

    if (this.interactionMode === 'shape') {
      this.shapeEnd = pt;
      this.renderAll();
      return;
    }

    if (this.interactionMode === 'select-drag' && this.shapeStart) {
      this.shapeEnd = pt;
      const rect = this.normalizeRect(this.shapeStart, this.shapeEnd);
      this.store.selectionRect.set(rect);
      return;
    }

    if (this.interactionMode === 'move-floating') {
      const fl = this.store.floatingSelection();
      if (!fl) return;
      const dx = pt.x - this.dragStartPixel.x;
      const dy = pt.y - this.dragStartPixel.y;
      const nx = this.dragInitialPos.x + dx;
      const ny = this.dragInitialPos.y + dy;
      this.store.floatingSelection.set({ ...fl, x: nx, y: ny });
      this.store.selectionRect.set({ x: nx, y: ny, w: fl.width, h: fl.height });
      return;
    }

    if (this.interactionMode === 'move-instance' && this.draggedInstanceId) {
      const dx = pt.x - this.dragStartPixel.x;
      const dy = pt.y - this.dragStartPixel.y;
      this.store.updateInstance(this.draggedInstanceId, {
        x: this.dragInitialPos.x + dx,
        y: this.dragInitialPos.y + dy,
      });
    }
  }

  onPointerUp(ev: PointerEvent): void {
    if (this.activePointerId !== null) {
      try {
        this.canvasRef().nativeElement.releasePointerCapture(this.activePointerId);
      } catch {
        // Ignore if capture already released
      }
      this.activePointerId = null;
    }

    if (this.interactionMode === 'shape' && this.shapeStart && this.shapeEnd) {
      const target = this.store.getActiveEditableBuffer();
      if (target && !target.locked) {
        this.store.pushUndoSnapshot();
        const pts = this.computeShapePoints(this.shapeStart, this.shapeEnd);
        for (const p of pts) {
          this.stampWithSymmetry(
            target.buffer,
            target.width,
            target.height,
            p.x,
            p.y,
            1,
            this.activeStrokeColor,
            target.alphaLock
          );
        }
        this.store.notifyRevision();
      }
    }

    this.interactionMode = 'none';
    this.strokeBaseBuffer = null;
    this.rawStrokePoints = [];
    this.shapeStart = null;
    this.shapeEnd = null;
    this.draggedInstanceId = null;
    this.renderAll();
  }

  onPointerLeave(): void {
    if (this.interactionMode === 'none') {
      this.store.hoverPixel.set(null);
    }
  }

  onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    const oldZoom = this.store.zoom();
    const factor = ev.deltaY < 0 ? 1.2 : 1 / 1.2;
    const newZoom = Math.max(1, Math.min(40, Math.round(oldZoom * factor * 2) / 2));
    if (newZoom === oldZoom) return;

    // Zoom smoothly toward cursor position
    const rect = this.canvasRef().nativeElement.getBoundingClientRect();
    const cx = ev.clientX - rect.left - rect.width / 2;
    const cy = ev.clientY - rect.top - rect.height / 2;
    const pan = this.store.pan();
    const scaleRatio = newZoom / oldZoom;

    this.store.zoom.set(newZoom);
    this.store.pan.set({
      x: cx - (cx - pan.x) * scaleRatio,
      y: cy - (cy - pan.y) * scaleRatio,
    });
  }

  // ==================== SELECTION & INSTANCE HIT TESTING ====================

  private handleSelectPointerDown(pt: Point): void {
    // 1. Check if clicking inside existing floating selection
    const fl = this.store.floatingSelection();
    if (fl && pt.x >= fl.x && pt.x < fl.x + fl.width && pt.y >= fl.y && pt.y < fl.y + fl.height) {
      this.interactionMode = 'move-floating';
      this.dragStartPixel = pt;
      this.dragInitialPos = { x: fl.x, y: fl.y };
      return;
    }

    // 2. Check if clicking inside existing marquee rect -> lift and drag
    const sel = this.store.selectionRect();
    if (sel && pt.x >= sel.x && pt.x < sel.x + sel.w && pt.y >= sel.y && pt.y < sel.y + sel.h) {
      if (this.store.liftSelection()) {
        const lifted = this.store.floatingSelection()!;
        this.interactionMode = 'move-floating';
        this.dragStartPixel = pt;
        this.dragInitialPos = { x: lifted.x, y: lifted.y };
        return;
      }
    }

    this.store.commitFloatingSelection(true);

    // 3. Check if clicking a live Component Instance in the current frame (only in main scene mode)
    if (!this.store.editingComponent()) {
      const hit = this.findInstanceAt(pt);
      if (hit) {
        this.store.selectionRect.set(null);
        this.store.selectedInstanceId.set(hit.id);
        this.store.pushUndoSnapshot();
        this.interactionMode = 'move-instance';
        this.draggedInstanceId = hit.id;
        this.dragStartPixel = pt;
        this.dragInitialPos = { x: hit.x, y: hit.y };
        this.store.statusMessage.set('Moviendo instancia de componente');
        return;
      }
    }

    // 4. Start new rectangular marquee selection
    this.store.selectedInstanceId.set(null);
    this.interactionMode = 'select-drag';
    this.shapeStart = pt;
    this.shapeEnd = pt;
    this.store.selectionRect.set({ x: pt.x, y: pt.y, w: 1, h: 1 });
  }

  private findInstanceAt(pt: Point): ComponentInstance | null {
    const proj = this.store.project();
    const frame = this.store.activeFrame();
    if (!frame) return null;
    const compMap = new Map(proj.components.map((c) => [c.id, c]));
    const visibleLayers = new Set(proj.layers.filter((l) => l.visible && !l.locked).map((l) => l.id));

    // Top-most instance first
    for (let i = frame.instances.length - 1; i >= 0; i--) {
      const inst = frame.instances[i];
      if (!visibleLayers.has(inst.layerId)) continue;
      const master = compMap.get(inst.componentId);
      if (!master) continue;
      if (
        pt.x >= inst.x &&
        pt.x < inst.x + master.width &&
        pt.y >= inst.y &&
        pt.y < inst.y + master.height
      ) {
        return inst;
      }
    }
    return null;
  }

  private pickColorAt(pt: Point, intoSecondary: boolean): void {
    const comp = this.store.editingComponent();
    let rgba: RGBA | null = null;
    if (comp) {
      rgba = getPixel(comp.pixels, comp.width, comp.height, pt.x, pt.y);
    } else {
      const proj = this.store.project();
      const composed = compositeFrame(
        this.store.activeFrame(),
        proj.layers,
        proj.components,
        proj.width,
        proj.height
      );
      rgba = getPixel(composed, proj.width, proj.height, pt.x, pt.y);
    }

    if (rgba && rgba.a > 0) {
      const hex = rgbaToHex(rgba.r, rgba.g, rgba.b);
      if (intoSecondary) {
        this.store.secondaryColor.set(hex);
      } else {
        this.store.primaryColor.set(hex);
      }
      this.store.statusMessage.set(`Color capturado: ${hex}`);
    }
  }

  private applyStrokeToBuffer(
    targetBuf: Uint8ClampedArray,
    w: number,
    h: number,
    alphaLock: boolean
  ): void {
    if (!this.strokeBaseBuffer) return;
    targetBuf.set(this.strokeBaseBuffer);

    const tool = this.store.activeTool();
    const size = this.store.brushSize();
    const usePixelPerfect = tool === 'pencil' && size === 1 && this.store.pixelPerfect();
    const pts = usePixelPerfect ? pixelPerfectFilter(this.rawStrokePoints) : this.rawStrokePoints;

    for (const p of pts) {
      this.stampWithSymmetry(targetBuf, w, h, p.x, p.y, size, this.activeStrokeColor, alphaLock);
    }
  }

  private stampWithSymmetry(
    buf: Uint8ClampedArray,
    w: number,
    h: number,
    x: number,
    y: number,
    size: number,
    color: RGBA,
    alphaLock: boolean
  ): void {
    const mx = this.store.mirrorX();
    const my = this.store.mirrorY();
    stampBrush(buf, w, h, x, y, size, color, alphaLock);
    if (mx) {
      stampBrush(buf, w, h, w - 1 - x, y, size, color, alphaLock);
    }
    if (my) {
      stampBrush(buf, w, h, x, h - 1 - y, size, color, alphaLock);
    }
    if (mx && my) {
      stampBrush(buf, w, h, w - 1 - x, h - 1 - y, size, color, alphaLock);
    }
  }

  private computeShapePoints(a: Point, b: Point): Point[] {
    const tool = this.store.activeTool();
    if (tool === 'line') return bresenhamLine(a.x, a.y, b.x, b.y);
    if (tool === 'rect') return rasterizeRect(a.x, a.y, b.x, b.y, this.store.shapeFilled());
    if (tool === 'ellipse') return rasterizeEllipse(a.x, a.y, b.x, b.y, this.store.shapeFilled());
    return [];
  }

  private normalizeRect(a: Point, b: Point): Rect {
    const w = this.store.activeCanvasWidth();
    const h = this.store.activeCanvasHeight();
    const minX = Math.max(0, Math.min(a.x, b.x));
    const minY = Math.max(0, Math.min(a.y, b.y));
    const maxX = Math.min(w - 1, Math.max(a.x, b.x));
    const maxY = Math.min(h - 1, Math.max(a.y, b.y));
    return {
      x: minX,
      y: minY,
      w: Math.max(1, maxX - minX + 1),
      h: Math.max(1, maxY - minY + 1),
    };
  }

  // ==================== RENDERING ====================

  private renderAll(): void {
    const canvasEl = this.canvasRef()?.nativeElement;
    if (!canvasEl) return;
    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cssW = canvasEl.width / dpr;
    const cssH = canvasEl.height / dpr;
    ctx.clearRect(0, 0, cssW, cssH);

    const spriteW = this.store.activeCanvasWidth();
    const spriteH = this.store.activeCanvasHeight();
    const { originX, originY, zoom } = this.getCanvasOriginCss();
    const drawW = spriteW * zoom;
    const drawH = spriteH * zoom;

    // 1. Canvas drop shadow & frame
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#1d212d';
    ctx.fillRect(originX, originY, drawW, drawH);
    ctx.restore();

    // 2. Pixel checkerboard inside sprite bounds
    this.drawCheckerboard(ctx, originX, originY, spriteW, spriteH, zoom);

    // 3. Reference overlays on canvas (main scene mode)
    const compEdit = this.store.editingComponent();
    if (!compEdit) {
      this.drawReferenceOverlays(ctx, originX, originY, drawW, drawH);
    }

    // 4. Onion Skinning (main scene mode)
    if (!compEdit && this.store.onionSkin().enabled) {
      this.drawOnionSkins(ctx, originX, originY, drawW, drawH);
    }

    // 5. Main composed sprite pixels
    const proj = this.store.project();
    let mainPixels: Uint8ClampedArray;
    if (compEdit) {
      mainPixels = compEdit.pixels;
    } else {
      mainPixels = compositeFrame(
        this.store.activeFrame(),
        proj.layers,
        proj.components,
        proj.width,
        proj.height
      );
    }
    this.drawBufferToCtx(ctx, mainPixels, spriteW, spriteH, originX, originY, drawW, drawH, 1);

    // 6. Floating selection pixels
    const fl = this.store.floatingSelection();
    if (fl) {
      this.drawBufferToCtx(
        ctx,
        fl.pixels,
        fl.width,
        fl.height,
        originX + fl.x * zoom,
        originY + fl.y * zoom,
        fl.width * zoom,
        fl.height * zoom,
        1
      );
    }

    // 7. Live shape preview
    if (this.interactionMode === 'shape' && this.shapeStart && this.shapeEnd) {
      const pts = this.computeShapePoints(this.shapeStart, this.shapeEnd);
      const { r, g, b, a } = this.activeStrokeColor;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(a / 255) * 0.85})`;
      for (const p of pts) {
        if (p.x >= 0 && p.y >= 0 && p.x < spriteW && p.y < spriteH) {
          ctx.fillRect(originX + p.x * zoom, originY + p.y * zoom, zoom, zoom);
        }
      }
    }

    // 8. Pixel grid
    if (this.store.showGrid() && zoom >= 6) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.075)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 1; x < spriteW; x++) {
        const px = Math.floor(originX + x * zoom) + 0.5;
        ctx.moveTo(px, originY);
        ctx.lineTo(px, originY + drawH);
      }
      for (let y = 1; y < spriteH; y++) {
        const py = Math.floor(originY + y * zoom) + 0.5;
        ctx.moveTo(originX, py);
        ctx.lineTo(originX + drawW, py);
      }
      ctx.stroke();
    }

    // 9. Symmetry guides
    if (this.store.mirrorX() || this.store.mirrorY()) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 217, 169, 0.7)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.25;
      if (this.store.mirrorX()) {
        const mx = Math.floor(originX + drawW / 2) + 0.5;
        ctx.beginPath();
        ctx.moveTo(mx, originY - 8);
        ctx.lineTo(mx, originY + drawH + 8);
        ctx.stroke();
      }
      if (this.store.mirrorY()) {
        const my = Math.floor(originY + drawH / 2) + 0.5;
        ctx.beginPath();
        ctx.moveTo(originX - 8, my);
        ctx.lineTo(originX + drawW + 8, my);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 10. Selected Component Instance box
    const selInst = this.store.selectedInstance();
    if (selInst && !compEdit) {
      const master = proj.components.find((c) => c.id === selInst.componentId);
      if (master) {
        const ix = originX + selInst.x * zoom;
        const iy = originY + selInst.y * zoom;
        const iw = master.width * zoom;
        const ih = master.height * zoom;
        ctx.save();
        ctx.strokeStyle = '#ffb347';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1);
        ctx.fillStyle = 'rgba(255, 179, 71, 0.9)';
        ctx.font = '600 10px monospace';
        ctx.fillText(`◆ ${master.name}`, ix + 2, iy - 4);
        ctx.restore();
      }
    }

    // 11. Selection marquee
    const sel = this.store.selectionRect();
    if (sel) {
      const sx = originX + sel.x * zoom;
      const sy = originY + sel.y * zoom;
      const sw = sel.w * zoom;
      const sh = sel.h * zoom;
      ctx.save();
      ctx.strokeStyle = '#0f1117';
      ctx.lineWidth = 2;
      ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
      ctx.strokeStyle = '#38d9a9';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
      ctx.restore();
    }

    // 12. Canvas outer border
    ctx.strokeStyle = compEdit ? '#ffb347' : '#3a435a';
    ctx.lineWidth = 1;
    ctx.strokeRect(originX - 0.5, originY - 0.5, drawW + 1, drawH + 1);

    // 13. Hover brush preview
    const hover = this.store.hoverPixel();
    const tool = this.store.activeTool();
    if (
      hover &&
      !this.isSpacePressed() &&
      tool !== 'pan' &&
      hover.x >= 0 &&
      hover.y >= 0 &&
      hover.x < spriteW &&
      hover.y < spriteH
    ) {
      const bSize = tool === 'pencil' || tool === 'eraser' ? this.store.brushSize() : 1;
      const offset = Math.floor(bSize / 2);
      const bx = originX + (hover.x - offset) * zoom;
      const by = originY + (hover.y - offset) * zoom;
      ctx.strokeStyle = tool === 'eraser' ? '#ff6b6b' : '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx + 0.5, by + 0.5, bSize * zoom - 1, bSize * zoom - 1);
    }

    ctx.restore();

    // Update floating preview window canvas
    this.renderPreviewWindow(mainPixels);
  }

  private renderPreviewWindow(currentComposed: Uint8ClampedArray): void {
    const previewEl = this.previewCanvasRef()?.nativeElement;
    if (!previewEl || this.store.editingComponent()) return;
    const pCtx = previewEl.getContext('2d');
    if (!pCtx) return;
    const proj = this.store.project();
    pCtx.clearRect(0, 0, proj.width, proj.height);
    pCtx.putImageData(
      new ImageData(new Uint8ClampedArray(currentComposed), proj.width, proj.height),
      0,
      0
    );
  }

  private drawCheckerboard(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    w: number,
    h: number,
    zoom: number
  ): void {
    const cellPx = zoom >= 4 ? zoom : Math.max(4, zoom * 2);
    const cols = Math.ceil((w * zoom) / cellPx);
    const rows = Math.ceil((h * zoom) / cellPx);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, w * zoom, h * zoom);
    ctx.clip();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#232836' : '#1b1f2b';
        ctx.fillRect(ox + c * cellPx, oy + r * cellPx, cellPx, cellPx);
      }
    }
    ctx.restore();
  }

  private drawReferenceOverlays(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    drawW: number,
    drawH: number
  ): void {
    const refs = this.store.project().references.filter((r) => r.showOnCanvas);
    for (const ref of refs) {
      let img = this.refImageCache.get(ref.dataUrl);
      if (!img) {
        img = new Image();
        img.onload = () => this.renderAll();
        img.src = ref.dataUrl;
        this.refImageCache.set(ref.dataUrl, img);
      }
      if (!img.complete) continue;
      ctx.save();
      ctx.globalAlpha = ref.opacity;
      ctx.imageSmoothingEnabled = false;
      if (ref.flipX) {
        ctx.translate(ox + drawW, oy);
        ctx.scale(-1, 1);
        ctx.drawImage(img, 0, 0, drawW, drawH);
      } else {
        ctx.drawImage(img, ox, oy, drawW, drawH);
      }
      ctx.restore();
    }
  }

  private drawOnionSkins(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    drawW: number,
    drawH: number
  ): void {
    const cfg = this.store.onionSkin();
    const proj = this.store.project();
    const currIdx = this.store.activeFrameIndex();
    const onlyLayer = cfg.allLayers ? undefined : this.store.activeLayerId();

    // Previous frames (red/coral tint)
    for (let d = cfg.prevFrames; d >= 1; d--) {
      const idx = currIdx - d;
      if (idx < 0) continue;
      const buf = compositeFrame(proj.frames[idx], proj.layers, proj.components, proj.width, proj.height, onlyLayer);
      const tinted = cfg.tint ? this.tintPixels(buf, 255, 95, 110) : buf;
      const alpha = cfg.opacity * (1 - (d - 1) / (cfg.prevFrames + 1));
      this.drawBufferToCtx(ctx, tinted, proj.width, proj.height, ox, oy, drawW, drawH, alpha);
    }

    // Next frames (cyan/blue tint)
    for (let d = cfg.nextFrames; d >= 1; d--) {
      const idx = currIdx + d;
      if (idx >= proj.frames.length) continue;
      const buf = compositeFrame(proj.frames[idx], proj.layers, proj.components, proj.width, proj.height, onlyLayer);
      const tinted = cfg.tint ? this.tintPixels(buf, 80, 175, 255) : buf;
      const alpha = cfg.opacity * (1 - (d - 1) / (cfg.nextFrames + 1));
      this.drawBufferToCtx(ctx, tinted, proj.width, proj.height, ox, oy, drawW, drawH, alpha);
    }
  }

  private tintPixels(src: Uint8ClampedArray, tr: number, tg: number, tb: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(src.length);
    for (let i = 0; i < src.length; i += 4) {
      if (src[i + 3] === 0) continue;
      out[i] = Math.round(src[i] * 0.35 + tr * 0.65);
      out[i + 1] = Math.round(src[i + 1] * 0.35 + tg * 0.65);
      out[i + 2] = Math.round(src[i + 2] * 0.35 + tb * 0.65);
      out[i + 3] = src[i + 3];
    }
    return out;
  }

  private drawBufferToCtx(
    ctx: CanvasRenderingContext2D,
    buf: Uint8ClampedArray,
    w: number,
    h: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    alpha: number
  ): void {
    if (this.offscreenCanvas.width !== w || this.offscreenCanvas.height !== h) {
      this.offscreenCanvas.width = w;
      this.offscreenCanvas.height = h;
    }
    this.offscreenCtx.clearRect(0, 0, w, h);
    this.offscreenCtx.putImageData(new ImageData(new Uint8ClampedArray(buf), w, h), 0, 0);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.offscreenCanvas, 0, 0, w, h, dx, dy, dw, dh);
    ctx.restore();
  }
}
