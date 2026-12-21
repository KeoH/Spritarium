import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  ComponentInstance,
  MetadataBox,
  MetadataBoxKind,
  MetadataSocket,
  Point,
  Rect,
  ReferenceItem,
  RGBA,
  TiledMode,
} from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import {
  globalColorFill,
  magicWandSelect,
  polygonLassoMask,
  stampBrushTiled,
  stampCustomBrush,
  stampDitherBrush,
  stampShadingBrush,
} from '../../core/utils/advanced-pixel-algorithms';
import {
  bresenhamLine,
  floodFill,
  getOnionSkinTargets,
  getPixel,
  hexToRgba,
  pixelPerfectFilter,
  rasterizeEllipse,
  rasterizeRect,
  rgbaToHex,
  tintOnionPixels,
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
              {{ i18n.t('canvas.editingComponent', { name: comp.name }) }}
              <span class="mono">({{ comp.width }}×{{ comp.height }} px · F{{ store.editingComponentFrameIndex() + 1 }}/{{ comp.frames?.length || 1 }})</span>
            </span>
          </div>
          <button type="button" class="btn-return" (click)="store.exitComponentEditMode()">
            {{ i18n.t('canvas.exitComponentEdit') }}
          </button>
        </div>
      }

      <!-- Floating Transform & RotSprite Bar when selection is active -->
      @if (store.selectionRect() || store.floatingSelection()) {
        <div
          class="transform-bar"
          [class.below-banner]="!!store.editingComponent()"
          role="toolbar"
          [attr.aria-label]="i18n.t('canvas.rotSpriteTitle')"
        >
          <span class="transform-label">
            <app-icon name="rotate" [size]="13" />
            <span>{{ i18n.t('canvas.rotSpriteTitle') }}</span>
          </span>
          <div class="transform-group">
            @for (deg of quickAngles; track deg) {
              <button
                type="button"
                class="tf-btn mono"
                [title]="(deg > 0 ? '+' : '') + deg + '°'"
                (click)="store.rotateSelectionRotSprite(deg)"
              >
                {{ deg > 0 ? '+' + deg : deg }}°
              </button>
            }
          </div>
          <div class="tf-sep"></div>
          <div class="transform-group">
            <input
              type="number"
              class="angle-input mono"
              [value]="customRotateAngle()"
              [title]="i18n.t('canvas.rotateAngle')"
              [attr.aria-label]="i18n.t('canvas.rotateAngle')"
              step="5"
              min="-360"
              max="360"
              (input)="onCustomAngleInput($event)"
              (keydown.enter)="applyCustomAngle()"
            />
            <button
              type="button"
              class="tf-btn accent"
              (click)="applyCustomAngle()"
            >
              {{ i18n.t('canvas.applyRotate') }}
            </button>
          </div>
          <div class="tf-sep"></div>
          <div class="transform-group">
            <button
              type="button"
              class="tf-btn"
              [title]="i18n.t('menu.flipH')"
              [attr.aria-label]="i18n.t('menu.flipH')"
              (click)="store.flipSelection('h')"
            >
              <app-icon name="flipH" [size]="13" />
            </button>
            <button
              type="button"
              class="tf-btn"
              [title]="i18n.t('menu.flipV')"
              [attr.aria-label]="i18n.t('menu.flipV')"
              (click)="store.flipSelection('v')"
            >
              <app-icon name="flipV" [size]="13" />
            </button>
            <button
              type="button"
              class="tf-btn"
              [title]="i18n.t('tools.captureBrush')"
              (click)="store.captureCustomBrushFromSelection()"
            >
              <app-icon name="stamp" [size]="13" />
              <span>{{ i18n.t('tools.captureBrush') }}</span>
            </button>
          </div>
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

      <!-- Floating PureRef Reference Window -->
      @if (floatingReference(); as fRef) {
        <section
          class="float-ref-window"
          [style.left.px]="floatRefPos().x"
          [style.top.px]="floatRefPos().y"
          [attr.aria-label]="i18n.t('references.alwaysOnTop')"
        >
          <header
            class="float-ref-header"
            (pointerdown)="onFloatRefDragStart($event)"
          >
            <span class="float-ref-title" [title]="fRef.name">{{ fRef.name }}</span>
            <div class="float-ref-actions" (pointerdown)="$event.stopPropagation()">
              <button
                type="button"
                class="mini-btn"
                [title]="i18n.t('canvas.zoom') + ' -'"
                (click)="adjustFloatRefZoom(-0.25)"
              >
                <app-icon name="zoomOut" [size]="12" />
              </button>
              <span class="mono float-zoom-label">{{ (floatRefZoom() * 100).toFixed(0) }}%</span>
              <button
                type="button"
                class="mini-btn"
                [title]="i18n.t('canvas.zoom') + ' +'"
                (click)="adjustFloatRefZoom(0.25)"
              >
                <app-icon name="zoomIn" [size]="12" />
              </button>
              <button
                type="button"
                class="mini-btn"
                [class.active]="fRef.flipX"
                [title]="i18n.t('references.flipH')"
                (click)="store.updateReference(fRef.id, { flipX: !fRef.flipX })"
              >
                <app-icon name="flipH" [size]="12" />
              </button>
              <button
                type="button"
                class="mini-btn"
                [title]="i18n.t('common.close')"
                (click)="store.floatingReferenceId.set(null)"
              >
                <app-icon name="close" [size]="12" />
              </button>
            </div>
          </header>
          <div class="float-ref-body pixel-checker">
            <img
              class="float-ref-img pixelated"
              [src]="fRef.dataUrl"
              [alt]="fRef.name"
              [style.width.px]="Math.max(64, Math.min(440, fRef.width * floatRefZoom() * 2))"
              [style.opacity]="Math.max(0.15, fRef.opacity)"
              [style.transform]="fRef.flipX ? 'scaleX(-1)' : 'none'"
              [title]="i18n.t('references.eyedropperHint')"
              draggable="false"
              (click)="pickColorFromFloatingRef($event, fRef, false)"
              (contextmenu)="pickColorFromFloatingRef($event, fRef, true)"
            />
          </div>
          <footer class="float-ref-footer">
            <label class="float-opacity-row">
              <span>{{ i18n.t('references.opacity') }}</span>
              <input
                type="range"
                min="0.15"
                max="1"
                step="0.05"
                [value]="fRef.opacity"
                (input)="onFloatRefOpacity($event, fRef.id)"
              />
              <span class="mono">{{ Math.round(fRef.opacity * 100) }}%</span>
            </label>
          </footer>
        </section>
      }

      <!-- Bottom-left status pill -->
      <div class="canvas-hud-left">
        @if (store.hoverPixel(); as pt) {
          <span class="hud-chip mono">{{ i18n.t('canvas.pixelCoords', { x: pt.x, y: pt.y }) }}</span>
        } @else {
          <span class="hud-chip mono">—</span>
        }
        @if (store.selectionRect(); as sel) {
          <span class="hud-chip mono accent">{{ sel.w }}×{{ sel.h }}</span>
        }
        @if (store.project().tiledMode && store.project().tiledMode !== 'none' && !store.editingComponent()) {
          <span class="hud-chip mono accent">
            {{ getTiledLabel(store.project().tiledMode!) }}
          </span>
        }
        @if (store.onionSkin().enabled && !store.editingComponent()) {
          @if (store.activeFrames().length < 2) {
            <span class="hud-chip warn">
              {{ i18n.t('timeline.onionSkin') }} (2+ {{ i18n.t('timeline.frames') }})
            </span>
          } @else {
            <span class="hud-chip onion-badge">
              <span class="onion-dot prev" aria-hidden="true"></span>
              <span class="onion-dot next" aria-hidden="true"></span>
              {{ i18n.t('timeline.onionSkin') }}
            </span>
          }
        }
        <span class="hud-status">{{ store.statusMessage() }}</span>
      </div>

      <!-- Floating Live Animation Preview -->
      @if (store.showPreviewWindow() && !store.editingComponent()) {
        <section class="preview-card" [attr.aria-label]="i18n.t('export.preview')">
          <header class="preview-header">
            <span class="preview-title">{{ i18n.t('export.preview') }}</span>
            <div class="preview-controls">
              <button
                type="button"
                class="mini-btn"
                [title]="i18n.t('menu.playPause')"
                (click)="store.togglePlayback()"
              >
                <app-icon [name]="store.isPlaying() ? 'pause' : 'play'" [size]="12" />
              </button>
              <button
                type="button"
                class="mini-btn mono"
                [title]="i18n.t('export.scale')"
                (click)="cyclePreviewScale()"
              >
                {{ store.previewScale() }}x
              </button>
              <button
                type="button"
                class="mini-btn"
                [title]="i18n.t('common.close')"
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
            <span>F{{ store.activeFrameIndex() + 1 }}/{{ store.activeFrames().length }}</span>
            @if (store.activeAnimation(); as anim) {
              <span class="tag-dot" [style.color]="anim.color">● {{ anim.name }}</span>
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
          <span>{{ i18n.t('export.preview') }}</span>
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
      z-index: 9;
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 6px 12px;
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

    .transform-bar {
      position: absolute;
      top: 10px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 8;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 8px;
      border-radius: var(--radius-md);
      background: rgba(20, 23, 33, 0.94);
      border: 1px solid var(--border-strong);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      backdrop-filter: blur(8px);
      max-width: calc(100% - 24px);
      overflow-x: auto;
      scrollbar-width: none;
    }

    .transform-bar.below-banner {
      top: 50px;
    }

    .transform-label {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 600;
      color: var(--accent);
      white-space: nowrap;
      padding-right: 2px;
    }

    .transform-group {
      display: inline-flex;
      align-items: center;
      gap: 3px;
    }

    .tf-sep {
      width: 1px;
      height: 16px;
      background: var(--border-subtle);
      flex-shrink: 0;
    }

    .tf-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 22px;
      padding: 0 6px;
      border-radius: 4px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 10.5px;
      white-space: nowrap;
    }

    .tf-btn:hover {
      border-color: var(--accent);
      background: var(--bg-surface-hover);
    }

    .tf-btn.accent {
      background: var(--accent-dim);
      border-color: var(--accent);
      color: var(--accent);
      font-weight: 600;
    }

    .angle-input {
      width: 50px;
      height: 22px;
      padding: 0 4px;
      border-radius: 4px;
      border: 1px solid var(--border-strong);
      background: var(--bg-input, #12151f);
      color: var(--text-primary);
      font-size: 11px;
      text-align: center;
    }

    .float-ref-window {
      position: absolute;
      z-index: 10;
      min-width: 180px;
      max-width: 460px;
      background: rgba(18, 21, 30, 0.96);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.6);
      backdrop-filter: blur(8px);
      overflow: hidden;
      user-select: none;
    }

    .float-ref-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 8px;
      background: rgba(30, 34, 46, 0.9);
      border-bottom: 1px solid var(--border-subtle);
      cursor: move;
    }

    .float-ref-title {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 120px;
    }

    .float-ref-actions {
      display: flex;
      align-items: center;
      gap: 3px;
    }

    .float-zoom-label {
      font-size: 10px;
      color: var(--text-muted);
      min-width: 30px;
      text-align: center;
    }

    .float-ref-body {
      padding: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      max-height: 360px;
      overflow: auto;
    }

    .float-ref-img {
      display: block;
      height: auto;
      cursor: crosshair;
      border-radius: 2px;
    }

    .float-ref-footer {
      padding: 5px 8px;
      border-top: 1px solid var(--border-subtle);
      background: rgba(22, 25, 34, 0.85);
    }

    .float-opacity-row {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 10.5px;
      color: var(--text-secondary);
    }

    .float-opacity-row input[type='range'] {
      flex: 1;
      min-width: 70px;
      accent-color: var(--accent);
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

    .hud-chip.warn {
      border-color: rgba(245, 158, 11, 0.55);
      color: #fcd34d;
    }

    .hud-chip.onion-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      border-color: var(--accent-border);
      color: var(--text-primary);
    }

    .onion-dot {
      inline-size: 6px;
      block-size: 6px;
      border-radius: 999px;
      flex-shrink: 0;
    }

    .onion-dot.prev {
      background: #ff556e;
    }

    .onion-dot.next {
      background: #40beff;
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

    .mini-btn:hover,
    .mini-btn.active {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .mini-btn.active {
      border-color: var(--accent);
      color: var(--accent);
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
  readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly Math = Math;
  readonly quickAngles = [-90, -45, -15, 15, 45, 90];
  readonly customRotateAngle = signal<number>(30);

  private readonly containerRef = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('mainCanvas');
  private readonly previewCanvasRef = viewChild<ElementRef<HTMLCanvasElement>>('previewCanvas');

  readonly isSpacePressed = signal(false);
  readonly isAltPressed = signal(false);

  // Floating reference window state
  readonly floatRefPos = signal<Point>({ x: 16, y: 56 });
  readonly floatRefZoom = signal<number>(1);
  readonly floatingReference = computed<ReferenceItem | null>(() => {
    this.store.revision();
    const id = this.store.floatingReferenceId();
    if (!id) return null;
    return this.store.project().references.find((r) => r.id === id) ?? null;
  });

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
    | 'lasso-drag'
    | 'move-floating'
    | 'move-instance'
    | 'meta-draw-box'
    | 'meta-move-box'
    | 'meta-move-socket'
    | 'meta-pivot'
    | 'meta-draw-slice' = 'none';
  private activePointerId: number | null = null;
  private activeStrokeColor: RGBA = { r: 255, g: 255, b: 255, a: 255 };
  private activeSecondaryColor: RGBA = { r: 26, g: 28, b: 44, a: 255 };
  private activeStrokeRightClick = false;
  private panStartClient: Point = { x: 0, y: 0 };
  private panStartOffset: Point = { x: 0, y: 0 };

  // Stroke / Lasso / Shape tracking
  private rawStrokePoints: Point[] = [];
  private strokeBaseBuffer: Uint8ClampedArray | null = null;
  private shapeStart: Point | null = null;
  private shapeEnd: Point | null = null;
  private lassoPoints: Point[] = [];

  // Dragging floating selection, instance, or metadata
  private dragStartPixel: Point = { x: 0, y: 0 };
  private dragInitialPos: Point = { x: 0, y: 0 };
  private draggedInstanceId: string | null = null;
  private draggedMetaId: string | null = null;
  private draggedMetaKind: MetadataBoxKind = 'hitbox';
  private draggedMetaPreviewDelta: Point = { x: 0, y: 0 };

  // Floating reference drag
  private floatDragActive = false;
  private floatDragStart: Point = { x: 0, y: 0 };
  private floatDragOrigin: Point = { x: 16, y: 56 };

  constructor() {
    // Re-render whenever any visual store signal changes
    effect(() => {
      this.store.revision();
      this.store.activeAnimationId();
      this.store.activeFrameIndex();
      this.store.activeLayerId();
      this.store.editingComponentId();
      this.store.editingComponentFrameIndex();
      this.store.selectedInstanceId();
      this.store.selectedMetadataId();
      this.store.zoom();
      this.store.pan();
      this.store.showGrid();
      this.store.mirrorX();
      this.store.mirrorY();
      this.store.onionSkin();
      this.store.selectionRect();
      this.store.selectionMask();
      this.store.floatingSelection();
      this.store.hoverPixel();
      this.store.activeTool();
      this.store.brushSize();
      this.store.customBrush();
      this.store.ditherPattern();
      this.store.shadingMode();
      this.store.showMetadataOverlay();
      this.store.metadataSubmode();
      this.store.showPreviewWindow();
      this.store.previewScale();
      this.i18n.language();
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
      if (e.key === 'Escape' && this.interactionMode === 'lasso-drag') {
        this.interactionMode = 'none';
        this.lassoPoints = [];
        this.renderAll();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') this.isSpacePressed.set(false);
      if (e.key === 'Alt') this.isAltPressed.set(false);
    };
    const onWindowPointerMove = (e: PointerEvent) => {
      if (!this.floatDragActive) return;
      const dx = e.clientX - this.floatDragStart.x;
      const dy = e.clientY - this.floatDragStart.y;
      const rect = container.getBoundingClientRect();
      this.floatRefPos.set({
        x: Math.max(4, Math.min(rect.width - 120, this.floatDragOrigin.x + dx)),
        y: Math.max(4, Math.min(rect.height - 80, this.floatDragOrigin.y + dy)),
      });
    };
    const onWindowPointerUp = () => {
      this.floatDragActive = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    this.destroyRef.onDestroy(() => {
      this.resizeObserver?.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
    });

    this.resizeCanvasToContainer();
    this.renderAll();
  }

  getTiledLabel(mode: TiledMode): string {
    switch (mode) {
      case 'x':
        return this.i18n.t('canvas.tiledX');
      case 'y':
        return this.i18n.t('canvas.tiledY');
      case 'both':
        return this.i18n.t('canvas.tiledBoth');
      case 'none':
      default:
        return this.i18n.t('canvas.tiledNone');
    }
  }

  onCustomAngleInput(ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    if (Number.isFinite(val)) {
      this.customRotateAngle.set(val);
    }
  }

  applyCustomAngle(): void {
    this.store.rotateSelectionRotSprite(this.customRotateAngle());
  }

  cyclePreviewScale(): void {
    const scales = [1, 2, 4, 6];
    const curr = this.store.previewScale();
    const next = scales[(scales.indexOf(curr) + 1) % scales.length];
    this.store.previewScale.set(next);
  }

  // ==================== FLOATING REFERENCE WINDOW ====================

  onFloatRefDragStart(ev: PointerEvent): void {
    ev.preventDefault();
    this.floatDragActive = true;
    this.floatDragStart = { x: ev.clientX, y: ev.clientY };
    this.floatDragOrigin = { ...this.floatRefPos() };
  }

  adjustFloatRefZoom(delta: number): void {
    const next = Math.max(0.25, Math.min(4, Math.round((this.floatRefZoom() + delta) * 100) / 100));
    this.floatRefZoom.set(next);
  }

  onFloatRefOpacity(ev: Event, refId: string): void {
    const val = Number((ev.target as HTMLInputElement).value);
    if (Number.isFinite(val)) {
      this.store.updateReference(refId, { opacity: Math.max(0.1, Math.min(1, val)) });
    }
  }

  pickColorFromFloatingRef(ev: MouseEvent, ref: ReferenceItem, intoSecondary: boolean): void {
    ev.preventDefault();
    const imgEl = ev.currentTarget as HTMLImageElement;
    if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) return;

    const rect = imgEl.getBoundingClientRect();
    let relX = (ev.clientX - rect.left) / rect.width;
    const relY = (ev.clientY - rect.top) / rect.height;
    if (ref.flipX) {
      relX = 1 - relX;
    }

    const px = Math.max(0, Math.min(imgEl.naturalWidth - 1, Math.floor(relX * imgEl.naturalWidth)));
    const py = Math.max(0, Math.min(imgEl.naturalHeight - 1, Math.floor(relY * imgEl.naturalHeight)));

    const probe = document.createElement('canvas');
    probe.width = imgEl.naturalWidth;
    probe.height = imgEl.naturalHeight;
    const pCtx = probe.getContext('2d');
    if (!pCtx) return;
    pCtx.drawImage(imgEl, 0, 0);
    const data = pCtx.getImageData(px, py, 1, 1).data;
    if (data[3] === 0) return;

    const hex = rgbaToHex(data[0], data[1], data[2]);
    if (intoSecondary) {
      this.store.secondaryColor.set(hex);
    } else {
      this.store.primaryColor.set(hex);
    }
    this.store.statusMessage.set(`${this.i18n.t('tools.eyedropper')}: ${hex}`);
  }

  private isInputFocused(): boolean {
    const el = document.activeElement;
    return (
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement
    );
  }

  private getActiveTiledMode(): TiledMode {
    if (this.store.editingComponent()) return 'none';
    return this.store.project().tiledMode ?? 'none';
  }

  private syncEditedBuffer(): void {
    const comp = this.store.editingComponent();
    if (comp) {
      this.store.syncComponentMasterPreview(comp.id);
    } else {
      const layer = this.store.activeLayer();
      if (layer) {
        this.store.syncLinkedCel(layer.id, this.store.activeFrameIndex());
      }
    }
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

  private clampToCanvas(pt: Point): Point {
    const w = this.store.activeCanvasWidth();
    const h = this.store.activeCanvasHeight();
    return {
      x: Math.max(0, Math.min(w - 1, pt.x)),
      y: Math.max(0, Math.min(h - 1, pt.y)),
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
    this.activeStrokeRightClick = useSecondary;
    const primaryHex = useSecondary ? this.store.secondaryColor() : this.store.primaryColor();
    const secondaryHex = useSecondary ? this.store.primaryColor() : this.store.secondaryColor();
    this.activeStrokeColor =
      tool === 'eraser' ? { r: 0, g: 0, b: 0, a: 0 } : hexToRgba(primaryHex, 255);
    this.activeSecondaryColor = hexToRgba(secondaryHex, 255);

    if (tool === 'select') {
      this.handleSelectPointerDown(pt);
      return;
    }

    if (tool === 'lasso') {
      this.store.commitFloatingSelection(true);
      this.interactionMode = 'lasso-drag';
      this.lassoPoints = [{ x: pt.x + 0.5, y: pt.y + 0.5 }];
      this.renderAll();
      return;
    }

    if (tool === 'wand') {
      this.store.commitFloatingSelection(true);
      const target = this.store.getActiveEditableBuffer();
      if (!target) return;
      const res = magicWandSelect(
        target.buffer,
        target.width,
        target.height,
        pt.x,
        pt.y,
        this.store.wandContiguous()
      );
      if (res) {
        this.store.setSelectionFromMask(res.rect, res.mask);
        this.store.statusMessage.set(
          `${this.i18n.t('tools.wand')}: ${res.rect.w}×${res.rect.h}`
        );
      }
      return;
    }

    if (tool === 'collision') {
      this.handleCollisionPointerDown(pt);
      return;
    }

    // Any drawing tool commits existing floating selection first
    this.store.commitFloatingSelection(true);

    const target = this.store.getActiveEditableBuffer();
    if (!target) return;
    if (target.locked) {
      this.store.statusMessage.set(this.i18n.t('layers.lock'));
      return;
    }

    if (tool === 'bucket') {
      this.store.pushUndoSnapshot(this.i18n.t('tools.bucket'));
      const changed = this.store.bucketContiguous()
        ? floodFill(
            target.buffer,
            target.width,
            target.height,
            pt.x,
            pt.y,
            this.activeStrokeColor,
            target.alphaLock
          )
        : globalColorFill(
            target.buffer,
            target.width,
            target.height,
            pt.x,
            pt.y,
            this.activeStrokeColor,
            target.alphaLock
          );
      if (changed) {
        this.syncEditedBuffer();
        this.store.notifyRevision(this.i18n.t('tools.bucket'));
      }
      return;
    }

    if (tool === 'custom-brush' && !this.store.customBrush()) {
      this.store.statusMessage.set(this.i18n.t('tools.noCustomBrush'));
      return;
    }

    if (
      tool === 'pencil' ||
      tool === 'eraser' ||
      tool === 'dither' ||
      tool === 'shading' ||
      tool === 'custom-brush'
    ) {
      const labelMap: Record<string, string> = {
        pencil: this.i18n.t('tools.pencil'),
        eraser: this.i18n.t('tools.eraser'),
        dither: this.i18n.t('tools.dither'),
        shading: this.i18n.t('tools.shading'),
        'custom-brush': this.i18n.t('tools.customBrush'),
      };
      this.store.pushUndoSnapshot(labelMap[tool] ?? 'Stroke');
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

    if (this.interactionMode === 'lasso-drag') {
      const candidate = { x: pt.x + 0.5, y: pt.y + 0.5 };
      const last = this.lassoPoints[this.lassoPoints.length - 1];
      if (!last || last.x !== candidate.x || last.y !== candidate.y) {
        this.lassoPoints.push(candidate);
        this.renderAll();
      }
      return;
    }

    if (this.interactionMode === 'select-drag' && this.shapeStart) {
      this.shapeEnd = pt;
      const rect = this.normalizeRect(this.shapeStart, this.shapeEnd);
      this.store.selectionMask.set(null);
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
      return;
    }

    if (this.interactionMode === 'meta-draw-box' || this.interactionMode === 'meta-draw-slice') {
      this.shapeEnd = pt;
      this.renderAll();
      return;
    }

    if (this.interactionMode === 'meta-move-box' || this.interactionMode === 'meta-move-socket') {
      this.draggedMetaPreviewDelta = {
        x: pt.x - this.dragStartPixel.x,
        y: pt.y - this.dragStartPixel.y,
      };
      this.renderAll();
      return;
    }

    if (this.interactionMode === 'meta-pivot') {
      const clamped = this.clampToCanvas(pt);
      this.store.project.update((p) => ({ ...p, pivot: clamped }));
      this.store.notifyRevision(undefined, { nonUndoable: true });
    }
  }

  onPointerUp(_ev: PointerEvent): void {
    if (this.activePointerId !== null) {
      try {
        this.canvasRef().nativeElement.releasePointerCapture(this.activePointerId);
      } catch {
        // Ignore if capture already released
      }
      this.activePointerId = null;
    }

    if (this.interactionMode === 'draw') {
      this.syncEditedBuffer();
    }

    if (this.interactionMode === 'shape' && this.shapeStart && this.shapeEnd) {
      const target = this.store.getActiveEditableBuffer();
      if (target && !target.locked) {
        this.store.pushUndoSnapshot(this.i18n.t(`tools.${this.store.activeTool()}`));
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
        this.syncEditedBuffer();
        this.store.notifyRevision();
      }
    }

    if (this.interactionMode === 'lasso-drag') {
      if (this.lassoPoints.length >= 3) {
        const w = this.store.activeCanvasWidth();
        const h = this.store.activeCanvasHeight();
        const res = polygonLassoMask(this.lassoPoints, w, h);
        if (res) {
          this.store.setSelectionFromMask(res.rect, res.mask);
        } else {
          this.store.clearSelection();
        }
      }
      this.lassoPoints = [];
    }

    if (this.interactionMode === 'meta-draw-box' && this.shapeStart && this.shapeEnd) {
      const r = this.normalizeRect(this.shapeStart, this.shapeEnd);
      const kind = this.draggedMetaKind;
      const frame = this.store.activeFrame();
      const count =
        kind === 'hitbox' ? (frame.hitboxes?.length ?? 0) : (frame.hurtboxes?.length ?? 0);
      this.store.addMetadataBox(kind, {
        name: `${kind === 'hitbox' ? 'Hitbox' : 'Hurtbox'}_${count + 1}`,
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
      });
    }

    if (this.interactionMode === 'meta-move-box' && this.draggedMetaId) {
      const { x: dx, y: dy } = this.draggedMetaPreviewDelta;
      if (dx !== 0 || dy !== 0) {
        this.store.updateMetadataBox(this.draggedMetaKind, this.draggedMetaId, {
          x: this.dragInitialPos.x + dx,
          y: this.dragInitialPos.y + dy,
        });
      }
    }

    if (this.interactionMode === 'meta-move-socket' && this.draggedMetaId) {
      const { x: dx, y: dy } = this.draggedMetaPreviewDelta;
      if (dx !== 0 || dy !== 0) {
        const clamped = this.clampToCanvas({
          x: this.dragInitialPos.x + dx,
          y: this.dragInitialPos.y + dy,
        });
        this.store.updateSocket(this.draggedMetaId, clamped);
      }
    }

    if (this.interactionMode === 'meta-draw-slice' && this.shapeStart && this.shapeEnd) {
      const r = this.normalizeRect(this.shapeStart, this.shapeEnd);
      const count = this.store.project().slices?.length ?? 0;
      const insetX = Math.max(1, Math.floor(r.w / 4));
      const insetY = Math.max(1, Math.floor(r.h / 4));
      this.store.addNineSlice({
        name: `Slice_${count + 1}`,
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
        left: insetX,
        right: insetX,
        top: insetY,
        bottom: insetY,
      });
    }

    this.interactionMode = 'none';
    this.strokeBaseBuffer = null;
    this.rawStrokePoints = [];
    this.shapeStart = null;
    this.shapeEnd = null;
    this.draggedInstanceId = null;
    this.draggedMetaId = null;
    this.draggedMetaPreviewDelta = { x: 0, y: 0 };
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

  // ==================== COLLISION / METADATA INTERACTION ====================

  private handleCollisionPointerDown(pt: Point): void {
    if (this.store.editingComponent()) return;
    this.store.commitFloatingSelection(true);
    this.store.showMetadataOverlay.set(true);

    const submode = this.store.metadataSubmode();
    const frame = this.store.activeFrame();

    if (submode === 'pivot') {
      const clamped = this.clampToCanvas(pt);
      this.store.setProjectPivot(clamped);
      this.interactionMode = 'meta-pivot';
      return;
    }

    if (submode === 'socket') {
      const hit = this.findSocketAt(frame.sockets ?? [], pt);
      if (hit) {
        this.store.selectedMetadataId.set(hit.id);
        this.interactionMode = 'meta-move-socket';
        this.draggedMetaId = hit.id;
        this.dragStartPixel = pt;
        this.dragInitialPos = { x: hit.x, y: hit.y };
        this.draggedMetaPreviewDelta = { x: 0, y: 0 };
        return;
      }
      const clamped = this.clampToCanvas(pt);
      const count = frame.sockets?.length ?? 0;
      this.store.addSocket({
        name: `Socket_${count + 1}`,
        x: clamped.x,
        y: clamped.y,
      });
      return;
    }

    if (submode === 'hitbox' || submode === 'hurtbox') {
      const list = submode === 'hitbox' ? (frame.hitboxes ?? []) : (frame.hurtboxes ?? []);
      const hit = this.findMetadataBoxAt(list, pt);
      if (hit) {
        this.store.selectedMetadataId.set(hit.id);
        this.interactionMode = 'meta-move-box';
        this.draggedMetaId = hit.id;
        this.draggedMetaKind = submode;
        this.dragStartPixel = pt;
        this.dragInitialPos = { x: hit.x, y: hit.y };
        this.draggedMetaPreviewDelta = { x: 0, y: 0 };
        return;
      }
      this.interactionMode = 'meta-draw-box';
      this.draggedMetaKind = submode;
      this.shapeStart = pt;
      this.shapeEnd = pt;
      this.renderAll();
      return;
    }

    if (submode === 'slice') {
      this.interactionMode = 'meta-draw-slice';
      this.shapeStart = pt;
      this.shapeEnd = pt;
      this.renderAll();
    }
  }

  private findMetadataBoxAt(boxes: MetadataBox[], pt: Point): MetadataBox | null {
    for (let i = boxes.length - 1; i >= 0; i--) {
      const b = boxes[i];
      if (pt.x >= b.x && pt.x < b.x + b.w && pt.y >= b.y && pt.y < b.y + b.h) {
        return b;
      }
    }
    return null;
  }

  private findSocketAt(sockets: MetadataSocket[], pt: Point): MetadataSocket | null {
    for (let i = sockets.length - 1; i >= 0; i--) {
      const s = sockets[i];
      if (Math.abs(pt.x - s.x) <= 1 && Math.abs(pt.y - s.y) <= 1) {
        return s;
      }
    }
    return null;
  }

  // ==================== SELECTION & INSTANCE HIT TESTING ====================

  private handleSelectPointerDown(pt: Point): void {
    // 1. Check if clicking inside existing floating selection
    const fl = this.store.floatingSelection();
    if (
      fl &&
      pt.x >= fl.x &&
      pt.x < fl.x + fl.width &&
      pt.y >= fl.y &&
      pt.y < fl.y + fl.height
    ) {
      this.interactionMode = 'move-floating';
      this.dragStartPixel = pt;
      this.dragInitialPos = { x: fl.x, y: fl.y };
      return;
    }

    // 2. Check if clicking inside existing marquee rect/mask -> lift and drag
    const sel = this.store.selectionRect();
    const selMask = this.store.selectionMask();
    const insideSel =
      sel &&
      pt.x >= sel.x &&
      pt.x < sel.x + sel.w &&
      pt.y >= sel.y &&
      pt.y < sel.y + sel.h &&
      (!selMask ||
        (pt.x >= 0 &&
          pt.y >= 0 &&
          pt.x < selMask.width &&
          pt.y < selMask.height &&
          selMask.mask[pt.y * selMask.width + pt.x] === 1));

    if (insideSel) {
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
        this.store.selectionMask.set(null);
        this.store.selectedInstanceId.set(hit.id);
        this.store.pushUndoSnapshot('Move instance');
        this.interactionMode = 'move-instance';
        this.draggedInstanceId = hit.id;
        this.dragStartPixel = pt;
        this.dragInitialPos = { x: hit.x, y: hit.y };
        return;
      }
    }

    // 4. Start new rectangular marquee selection
    this.store.selectedInstanceId.set(null);
    this.store.selectionMask.set(null);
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
    const visibleLayers = new Set(
      proj.layers.filter((l) => l.visible && !l.locked).map((l) => l.id)
    );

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
      const buf = this.getEditingComponentPixels(comp);
      rgba = getPixel(buf, comp.width, comp.height, pt.x, pt.y);
    } else {
      const proj = this.store.project();
      const composed = this.store.compositeProjectFrame(this.store.activeFrameIndex());
      rgba = getPixel(composed, proj.width, proj.height, pt.x, pt.y);
    }

    if (rgba && rgba.a > 0) {
      const hex = rgbaToHex(rgba.r, rgba.g, rgba.b);
      if (intoSecondary) {
        this.store.secondaryColor.set(hex);
      } else {
        this.store.primaryColor.set(hex);
      }
      this.store.statusMessage.set(`${this.i18n.t('tools.eyedropper')}: ${hex}`);
    }
  }

  private getEditingComponentPixels(comp: {
    pixels: Uint8ClampedArray;
    frames?: Array<{ pixels: Uint8ClampedArray }>;
  }): Uint8ClampedArray {
    if (comp.frames && comp.frames.length > 0) {
      const idx = Math.max(
        0,
        Math.min(this.store.editingComponentFrameIndex(), comp.frames.length - 1)
      );
      return comp.frames[idx].pixels;
    }
    return comp.pixels;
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
    const tiledMode = this.getActiveTiledMode();
    const usePixelPerfect = tool === 'pencil' && size === 1 && this.store.pixelPerfect();
    const pts = usePixelPerfect ? pixelPerfectFilter(this.rawStrokePoints) : this.rawStrokePoints;

    if (tool === 'dither') {
      const pattern = this.store.ditherPattern();
      for (const p of pts) {
        this.forEachSymmetryPoint(p.x, p.y, w, h, (sx, sy) => {
          stampDitherBrush(
            targetBuf,
            w,
            h,
            sx,
            sy,
            size,
            this.activeStrokeColor,
            this.activeSecondaryColor,
            pattern,
            alphaLock,
            tiledMode
          );
        });
      }
      return;
    }

    if (tool === 'shading') {
      const baseMode = this.store.shadingMode();
      const mode = this.activeStrokeRightClick
        ? baseMode === 'darken'
          ? 'lighten'
          : 'darken'
        : baseMode;
      const palette = this.store.project().palette;
      const visited = new Uint8Array(w * h);
      for (const p of pts) {
        this.forEachSymmetryPoint(p.x, p.y, w, h, (sx, sy) => {
          stampShadingBrush(
            targetBuf,
            w,
            h,
            sx,
            sy,
            size,
            mode,
            palette,
            alphaLock,
            tiledMode,
            visited
          );
        });
      }
      return;
    }

    if (tool === 'custom-brush') {
      const brush = this.store.customBrush();
      if (!brush) return;
      for (const p of pts) {
        this.forEachSymmetryPoint(p.x, p.y, w, h, (sx, sy) => {
          stampCustomBrush(
            targetBuf,
            w,
            h,
            sx,
            sy,
            brush.pixels,
            brush.width,
            brush.height,
            alphaLock,
            tiledMode
          );
        });
      }
      return;
    }

    for (const p of pts) {
      this.stampWithSymmetry(
        targetBuf,
        w,
        h,
        p.x,
        p.y,
        size,
        this.activeStrokeColor,
        alphaLock
      );
    }
  }

  private forEachSymmetryPoint(
    x: number,
    y: number,
    w: number,
    h: number,
    fn: (sx: number, sy: number) => void
  ): void {
    const mx = this.store.mirrorX();
    const my = this.store.mirrorY();
    fn(x, y);
    if (mx) fn(w - 1 - x, y);
    if (my) fn(x, h - 1 - y);
    if (mx && my) fn(w - 1 - x, h - 1 - y);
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
    const tiledMode = this.getActiveTiledMode();
    this.forEachSymmetryPoint(x, y, w, h, (sx, sy) => {
      stampBrushTiled(buf, w, h, sx, sy, size, color, alphaLock, tiledMode);
    });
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
    const compEdit = this.store.editingComponent();
    const proj = this.store.project();

    // Resolve main composed pixels once (used by tiled neighbors, main canvas, and preview window)
    const mainPixels: Uint8ClampedArray = compEdit
      ? this.getEditingComponentPixels(compEdit)
      : this.store.compositeProjectFrame(this.store.activeFrameIndex());

    // 0. Faint Tiled Neighbor Previews (when tiledMode !== 'none' in scene mode)
    const tiledMode = this.getActiveTiledMode();
    if (tiledMode !== 'none') {
      this.drawTiledNeighbors(ctx, mainPixels, spriteW, spriteH, originX, originY, drawW, drawH, tiledMode);
    }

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
    if (!compEdit) {
      this.drawReferenceOverlays(ctx, originX, originY, drawW, drawH, zoom);
    }

    // 4. Onion Skinning behind active frame (when inFront is false)
    const onionCfg = this.store.onionSkin();
    if (!compEdit && onionCfg.enabled && !onionCfg.inFront) {
      this.drawOnionSkins(ctx, originX, originY, drawW, drawH);
    }

    // 5. Main composed sprite pixels
    this.drawBufferToCtx(ctx, mainPixels, spriteW, spriteH, originX, originY, drawW, drawH, 1);

    // 5b. Onion Skinning in front of active frame
    if (!compEdit && onionCfg.enabled && onionCfg.inFront) {
      this.drawOnionSkins(ctx, originX, originY, drawW, drawH);
    }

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

    // 9b. Game Pipeline Metadata Overlay (Pivot, Hitboxes, Hurtboxes, Sockets, 9-Slice)
    if (!compEdit && this.store.showMetadataOverlay()) {
      this.drawMetadataOverlays(ctx, originX, originY, zoom);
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

    // 11. Selection mask perimeter OR marquee rect + Lasso polyline preview
    this.drawSelectionOverlay(ctx, originX, originY, spriteW, spriteH, zoom);

    // 12. Canvas outer border
    ctx.strokeStyle = compEdit ? '#ffb347' : '#3a435a';
    ctx.lineWidth = 1;
    ctx.strokeRect(originX - 0.5, originY - 0.5, drawW + 1, drawH + 1);

    // 13. Hover brush preview
    this.drawHoverPreview(ctx, originX, originY, spriteW, spriteH, zoom);

    ctx.restore();

    // Update floating preview window canvas
    this.renderPreviewWindow(mainPixels);
  }

  private drawTiledNeighbors(
    ctx: CanvasRenderingContext2D,
    buf: Uint8ClampedArray,
    spriteW: number,
    spriteH: number,
    ox: number,
    oy: number,
    drawW: number,
    drawH: number,
    mode: TiledMode
  ): void {
    const offsets: Array<[number, number]> = [];
    if (mode === 'x') {
      offsets.push([-1, 0], [1, 0]);
    } else if (mode === 'y') {
      offsets.push([0, -1], [0, 1]);
    } else if (mode === 'both') {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          offsets.push([dx, dy]);
        }
      }
    }

    for (const [dx, dy] of offsets) {
      const nx = ox + dx * drawW;
      const ny = oy + dy * drawH;
      this.drawBufferToCtx(ctx, buf, spriteW, spriteH, nx, ny, drawW, drawH, 0.32);
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 217, 169, 0.25)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.strokeRect(nx + 0.5, ny + 0.5, drawW - 1, drawH - 1);
      ctx.restore();
    }
  }

  private drawMetadataOverlays(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    zoom: number
  ): void {
    const proj = this.store.project();
    const frame = this.store.activeFrame();
    const selectedId = this.store.selectedMetadataId();

    // 9-Slice guides (violet)
    for (const slice of proj.slices ?? []) {
      const sx = ox + slice.x * zoom;
      const sy = oy + slice.y * zoom;
      const sw = slice.w * zoom;
      const sh = slice.h * zoom;
      const isSelected = selectedId === slice.id;

      ctx.save();
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = isSelected ? 2 : 1.25;
      ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);

      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.85)';
      ctx.beginPath();
      const lx = sx + slice.left * zoom;
      const rx = sx + (slice.w - slice.right) * zoom;
      const ty = sy + slice.top * zoom;
      const by = sy + (slice.h - slice.bottom) * zoom;
      ctx.moveTo(lx, sy);
      ctx.lineTo(lx, sy + sh);
      ctx.moveTo(rx, sy);
      ctx.lineTo(rx, sy + sh);
      ctx.moveTo(sx, ty);
      ctx.lineTo(sx + sw, ty);
      ctx.moveTo(sx, by);
      ctx.lineTo(sx + sw, by);
      ctx.stroke();

      ctx.fillStyle = '#c4b5fd';
      ctx.font = '600 10px monospace';
      ctx.fillText(`⊞ ${slice.name}`, sx + 2, sy - 3);
      ctx.restore();
    }

    // Hurtboxes (green) & Hitboxes (red)
    const drawBoxes = (boxes: MetadataBox[], defaultColor: string, fillRgba: string) => {
      for (const box of boxes) {
        const isDraggingThis =
          this.interactionMode === 'meta-move-box' && this.draggedMetaId === box.id;
        const dx = isDraggingThis ? this.draggedMetaPreviewDelta.x : 0;
        const dy = isDraggingThis ? this.draggedMetaPreviewDelta.y : 0;

        const bx = ox + (box.x + dx) * zoom;
        const by = oy + (box.y + dy) * zoom;
        const bw = box.w * zoom;
        const bh = box.h * zoom;
        const color = box.color ?? defaultColor;
        const isSelected = selectedId === box.id;

        ctx.save();
        ctx.fillStyle = fillRgba;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = color;
        ctx.lineWidth = isSelected ? 2.2 : 1.3;
        ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
        ctx.fillStyle = color;
        ctx.font = '600 10px monospace';
        ctx.fillText(box.name, bx + 2, by - 3);
        ctx.restore();
      }
    };

    drawBoxes(frame.hurtboxes ?? [], '#38d9a9', 'rgba(56, 217, 169, 0.2)');
    drawBoxes(frame.hitboxes ?? [], '#ff5c7c', 'rgba(255, 92, 124, 0.24)');

    // Sockets (amber diamond + crosshair)
    for (const sock of frame.sockets ?? []) {
      const isDraggingThis =
        this.interactionMode === 'meta-move-socket' && this.draggedMetaId === sock.id;
      const dx = isDraggingThis ? this.draggedMetaPreviewDelta.x : 0;
      const dy = isDraggingThis ? this.draggedMetaPreviewDelta.y : 0;

      const cx = ox + (sock.x + dx + 0.5) * zoom;
      const cy = oy + (sock.y + dy + 0.5) * zoom;
      const color = sock.color ?? '#ffd166';
      const r = Math.max(4, Math.min(7, zoom * 0.45));
      const isSelected = selectedId === sock.id;

      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = 'rgba(255, 209, 102, 0.35)';
      ctx.lineWidth = isSelected ? 2 : 1.3;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx - r - 3, cy);
      ctx.lineTo(cx + r + 3, cy);
      ctx.moveTo(cx, cy - r - 3);
      ctx.lineTo(cx, cy + r + 3);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.font = '600 10px monospace';
      ctx.fillText(sock.name, cx + r + 4, cy + 3);
      ctx.restore();
    }

    // Project Pivot (cyan crosshair)
    if (proj.pivot) {
      const px = ox + (proj.pivot.x + 0.5) * zoom;
      const py = oy + (proj.pivot.y + 0.5) * zoom;
      ctx.save();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.moveTo(px - 10, py);
      ctx.lineTo(px + 10, py);
      ctx.moveTo(px, py - 10);
      ctx.lineTo(px, py + 10);
      ctx.stroke();
      ctx.fillStyle = '#22d3ee';
      ctx.font = '600 9.5px monospace';
      ctx.fillText('PIVOT', px + 8, py - 5);
      ctx.restore();
    }

    // Live drag preview for new hitbox/hurtbox/slice
    if (
      (this.interactionMode === 'meta-draw-box' || this.interactionMode === 'meta-draw-slice') &&
      this.shapeStart &&
      this.shapeEnd
    ) {
      const r = this.normalizeRect(this.shapeStart, this.shapeEnd);
      const rx = ox + r.x * zoom;
      const ry = oy + r.y * zoom;
      const rw = r.w * zoom;
      const rh = r.h * zoom;
      const strokeColor =
        this.interactionMode === 'meta-draw-slice'
          ? '#a78bfa'
          : this.draggedMetaKind === 'hitbox'
            ? '#ff5c7c'
            : '#38d9a9';
      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.6;
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      ctx.restore();
    }
  }

  private drawSelectionOverlay(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    spriteW: number,
    spriteH: number,
    zoom: number
  ): void {
    // Live lasso polygon preview
    if (this.interactionMode === 'lasso-drag' && this.lassoPoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#38d9a9';
      ctx.fillStyle = 'rgba(56, 217, 169, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      const first = this.lassoPoints[0];
      ctx.moveTo(ox + first.x * zoom, oy + first.y * zoom);
      for (let i = 1; i < this.lassoPoints.length; i++) {
        const pt = this.lassoPoints[i];
        ctx.lineTo(ox + pt.x * zoom, oy + pt.y * zoom);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    const selMask = this.store.selectionMask();
    if (selMask && selMask.width === spriteW && selMask.height === spriteH) {
      const mask = selMask.mask;
      ctx.save();
      ctx.fillStyle = 'rgba(56, 217, 169, 0.14)';
      for (let y = 0; y < spriteH; y++) {
        const row = y * spriteW;
        for (let x = 0; x < spriteW; x++) {
          if (mask[row + x]) {
            ctx.fillRect(ox + x * zoom, oy + y * zoom, zoom, zoom);
          }
        }
      }

      // Draw crisp outer perimeter segments for masked pixels
      const traceMaskPerimeter = () => {
        ctx.beginPath();
        for (let y = 0; y < spriteH; y++) {
          const row = y * spriteW;
          for (let x = 0; x < spriteW; x++) {
            if (!mask[row + x]) continue;
            const px = ox + x * zoom;
            const py = oy + y * zoom;
            if (y === 0 || !mask[(y - 1) * spriteW + x]) {
              ctx.moveTo(px, py + 0.5);
              ctx.lineTo(px + zoom, py + 0.5);
            }
            if (y === spriteH - 1 || !mask[(y + 1) * spriteW + x]) {
              ctx.moveTo(px, py + zoom - 0.5);
              ctx.lineTo(px + zoom, py + zoom - 0.5);
            }
            if (x === 0 || !mask[row + x - 1]) {
              ctx.moveTo(px + 0.5, py);
              ctx.lineTo(px + 0.5, py + zoom);
            }
            if (x === spriteW - 1 || !mask[row + x + 1]) {
              ctx.moveTo(px + zoom - 0.5, py);
              ctx.lineTo(px + zoom - 0.5, py + zoom);
            }
          }
        }
      };

      traceMaskPerimeter();
      ctx.strokeStyle = '#0f1117';
      ctx.lineWidth = 2;
      ctx.stroke();

      traceMaskPerimeter();
      ctx.strokeStyle = '#38d9a9';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const sel = this.store.selectionRect();
    if (sel) {
      const sx = ox + sel.x * zoom;
      const sy = oy + sel.y * zoom;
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
  }

  private drawHoverPreview(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    spriteW: number,
    spriteH: number,
    zoom: number
  ): void {
    const hover = this.store.hoverPixel();
    const tool = this.store.activeTool();
    if (
      !hover ||
      this.isSpacePressed() ||
      tool === 'pan' ||
      hover.x < 0 ||
      hover.y < 0 ||
      hover.x >= spriteW ||
      hover.y >= spriteH
    ) {
      return;
    }

    if (tool === 'custom-brush') {
      const brush = this.store.customBrush();
      if (brush) {
        const bx = hover.x - Math.floor(brush.width / 2);
        const by = hover.y - Math.floor(brush.height / 2);
        this.drawBufferToCtx(
          ctx,
          brush.pixels,
          brush.width,
          brush.height,
          ox + bx * zoom,
          oy + by * zoom,
          brush.width * zoom,
          brush.height * zoom,
          0.5
        );
        ctx.strokeStyle = '#38d9a9';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(
          ox + bx * zoom + 0.5,
          oy + by * zoom + 0.5,
          brush.width * zoom - 1,
          brush.height * zoom - 1
        );
        return;
      }
    }

    const usesSize =
      tool === 'pencil' || tool === 'eraser' || tool === 'dither' || tool === 'shading';
    const bSize = usesSize ? this.store.brushSize() : 1;
    const offset = Math.floor(bSize / 2);
    const bx = ox + (hover.x - offset) * zoom;
    const by = oy + (hover.y - offset) * zoom;
    ctx.strokeStyle =
      tool === 'eraser' ? '#ff6b6b' : tool === 'collision' ? '#ffd166' : '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bx + 0.5, by + 0.5, bSize * zoom - 1, bSize * zoom - 1);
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
    drawH: number,
    zoom: number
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

      const scale = ref.canvasScale || 1;
      const rw = drawW * scale;
      const rh = drawH * scale;
      const rx = ox + (ref.canvasOffsetX || 0) * zoom;
      const ry = oy + (ref.canvasOffsetY || 0) * zoom;

      ctx.save();
      ctx.globalAlpha = ref.opacity;
      ctx.imageSmoothingEnabled = false;
      if (ref.flipX) {
        ctx.translate(rx + rw, ry);
        ctx.scale(-1, 1);
        ctx.drawImage(img, 0, 0, rw, rh);
      } else {
        ctx.drawImage(img, rx, ry, rw, rh);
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

    const targets = getOnionSkinTargets(
      currIdx,
      this.store.activeFrames().length,
      cfg.prevFrames,
      cfg.nextFrames,
      cfg.opacity,
      cfg.loop
    );

    for (const target of targets) {
      const buf = this.store.compositeProjectFrame(target.frameIndex, onlyLayer);
      const tinted = cfg.tint
        ? target.kind === 'prev'
          ? tintOnionPixels(buf, 255, 85, 110)
          : tintOnionPixels(buf, 64, 190, 255)
        : buf;
      this.drawBufferToCtx(
        ctx,
        tinted,
        proj.width,
        proj.height,
        ox,
        oy,
        drawW,
        drawH,
        target.alpha
      );
    }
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
