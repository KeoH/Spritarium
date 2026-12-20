// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { setPixel } from '../../core/utils/pixel-algorithms';
import { CanvasViewportComponent } from './canvas-viewport.component';

function stubCanvasEnvironment(): () => void {
  const origImageData = globalThis.ImageData;
  const origImage = globalThis.Image;
  const origRO = globalThis.ResizeObserver;
  const origCapture = Element.prototype.setPointerCapture;
  const origRelease = Element.prototype.releasePointerCapture;

  class FakeImageData {
    constructor(
      public data: Uint8ClampedArray,
      public width: number,
      public height: number
    ) {}
  }
  class FakeImage {
    complete = true;
    naturalWidth = 8;
    naturalHeight = 8;
    onload: (() => void) | null = null;
    set src(_v: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  class FakeResizeObserver {
    observe = vi.fn();
    disconnect = vi.fn();
    unobserve = vi.fn();
  }

  globalThis.ImageData = FakeImageData as unknown as typeof ImageData;
  globalThis.Image = FakeImage as unknown as typeof Image;
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();

  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    arc: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray([10, 20, 30, 255]) })),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    shadowColor: '',
    shadowBlur: 0,
    globalAlpha: 1,
    imageSmoothingEnabled: false,
  } as unknown as CanvasRenderingContext2D;

  const getCtxSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, right: 400, bottom: 400, width: 400, height: 400, x: 0, y: 0, toJSON: () => ({}),
  });

  return () => {
    globalThis.ImageData = origImageData;
    globalThis.Image = origImage;
    globalThis.ResizeObserver = origRO;
    Element.prototype.setPointerCapture = origCapture;
    Element.prototype.releasePointerCapture = origRelease;
    getCtxSpy.mockRestore();
    rectSpy.mockRestore();
  };
}

function pe(clientX: number, clientY: number, opts: Partial<PointerEvent> = {}): PointerEvent {
  return {
    pointerId: 1,
    button: 0,
    altKey: false,
    clientX,
    clientY,
    preventDefault: vi.fn(),
    ...opts,
  } as unknown as PointerEvent;
}

describe('CanvasViewportComponent', () => {
  let store: EditorStoreService;
  let restoreEnv: () => void;

  beforeEach(() => {
    localStorage.clear();
    restoreEnv = stubCanvasEnvironment();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    store = TestBed.inject(EditorStoreService);
    store.newProject('Canvas_Hero', 16, 16);
    store.zoom.set(10); // origin = (400-160)/2 = 120, 120
    store.pan.set({ x: 0, y: 0 });
  });

  afterEach(() => {
    restoreEnv();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  const pxClient = (x: number, y: number): [number, number] => [120 + x * 10 + 5, 120 + y * 10 + 5];

  it('renders grid, symmetry, tiled modes, onion skin, masks, instances, metadata, references, and preview window', () => {
    store.addFrame(false);
    store.selectFrame(1);
    store.showGrid.set(true);
    store.mirrorX.set(true);
    store.mirrorY.set(true);
    store.onionSkin.update((o) => ({ ...o, enabled: true, inFront: false, tint: true }));
    store.setTiledMode('both');
    store.showMetadataOverlay.set(true);
    store.setProjectPivot({ x: 8, y: 8 });
    store.addMetadataBox('hitbox', { name: 'H', x: 2, y: 2, w: 4, h: 4 });
    store.addMetadataBox('hurtbox', { name: 'B', x: 4, y: 4, w: 4, h: 4 });
    store.addSocket({ name: 'S', x: 6, y: 6 });
    store.addNineSlice({ name: 'N', x: 0, y: 0, w: 16, h: 16, left: 2, right: 2, top: 2, bottom: 2 });
    store.addReference('Ref', 'data:image/png;base64,AAA', 8, 8);
    store.updateReference(store.project().references[0].id, { showOnCanvas: true, flipX: true });
    store.floatingReferenceId.set(store.project().references[0].id);

    const comp = store.createBlankComponent('Orb', 4, 4);
    store.exitComponentEditMode();
    store.instantiateComponent(comp.id, false);

    const mask = new Uint8Array(16 * 16);
    mask[3 * 16 + 3] = 1;
    store.setSelectionFromMask({ x: 3, y: 3, w: 1, h: 1 }, mask);

    const fixture = TestBed.createComponent(CanvasViewportComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    // Tiled label & preview scale & custom angle
    expect(cmp.getTiledLabel('x')).toBeTruthy();
    expect(cmp.getTiledLabel('y')).toBeTruthy();
    expect(cmp.getTiledLabel('both')).toBeTruthy();
    expect(cmp.getTiledLabel('none')).toBeTruthy();
    cmp.cyclePreviewScale();
    cmp.onCustomAngleInput({ target: { value: '45' } } as unknown as Event);
    expect(cmp.customRotateAngle()).toBe(45);
    cmp.applyCustomAngle();

    // Onion in front + tiled x/y + hover preview for custom brush
    store.onionSkin.update((o) => ({ ...o, inFront: true, tint: false }));
    store.setTiledMode('x');
    store.hoverPixel.set({ x: 4, y: 4 });
    store.customBrush.set({ id: 'b1', name: 'B', width: 2, height: 2, pixels: new Uint8ClampedArray(16) });
    store.activeTool.set('custom-brush');
    fixture.detectChanges();

    store.setTiledMode('y');
    store.activeTool.set('eraser');
    fixture.detectChanges();

    // Floating reference drag, zoom, opacity, color pick
    cmp.onFloatRefDragStart(pe(50, 50));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 80, clientY: 90 }));
    window.dispatchEvent(new PointerEvent('pointerup'));
    cmp.adjustFloatRefZoom(0.5);
    cmp.onFloatRefOpacity({ target: { value: '0.6' } } as unknown as Event, cmp.floatingReference()!.id);
    const fakeImg = {
      naturalWidth: 8,
      naturalHeight: 8,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 80, height: 80 }),
    };
    cmp.pickColorFromFloatingRef(
      { preventDefault: vi.fn(), currentTarget: fakeImg, clientX: 10, clientY: 10 } as unknown as MouseEvent,
      cmp.floatingReference()!,
      false
    );
    expect(store.primaryColor()).toBe('#0a141e');

    // Space/Alt keys & Escape
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt' }));
    expect(cmp.isSpacePressed()).toBe(true);
    expect(cmp.isAltPressed()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));

    fixture.destroy();
  });

  it('exercises pointer interactions for pan, wheel, eyedropper, draw, shapes, bucket, lasso, wand, select, and collision tools', () => {
    const fixture = TestBed.createComponent(CanvasViewportComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    // Pan & wheel zoom
    store.activeTool.set('pan');
    cmp.onPointerDown(pe(...pxClient(2, 2)));
    cmp.onPointerMove(pe(...pxClient(4, 4)));
    cmp.onPointerUp(pe(...pxClient(4, 4)));
    expect(store.pan().x).toBe(20);
    store.pan.set({ x: 0, y: 0 });
    cmp.onWheel({ preventDefault: vi.fn(), deltaY: -100, clientX: 200, clientY: 200 } as unknown as WheelEvent);
    expect(store.zoom()).toBeGreaterThan(10);
    store.zoom.set(10);
    store.pan.set({ x: 0, y: 0 });

    // Pencil stroke with Bresenham gap & symmetry
    store.activeTool.set('pencil');
    store.mirrorX.set(true);
    store.mirrorY.set(true);
    store.primaryColor.set('#ff0000');
    cmp.onPointerDown(pe(...pxClient(1, 1)));
    cmp.onPointerMove(pe(...pxClient(3, 2)));
    cmp.onPointerUp(pe(...pxClient(3, 2)));
    store.mirrorX.set(false);
    store.mirrorY.set(false);

    // Eyedropper picks red
    store.activeTool.set('eyedropper');
    cmp.onPointerDown(pe(...pxClient(1, 1)));
    expect(store.primaryColor()).toBe('#ff0000');
    cmp.onPointerDown(pe(...pxClient(1, 1), { button: 2 }));
    expect(store.secondaryColor()).toBe('#ff0000');

    // Bucket contiguous & global
    store.activeTool.set('bucket');
    store.primaryColor.set('#00ff00');
    store.bucketContiguous.set(true);
    cmp.onPointerDown(pe(...pxClient(10, 10)));
    store.bucketContiguous.set(false);
    store.primaryColor.set('#0000ff');
    cmp.onPointerDown(pe(...pxClient(10, 10)));

    // Dither, shading (left & right click), custom brush (missing + present), eraser
    for (const tool of ['dither', 'shading', 'eraser'] as const) {
      store.activeTool.set(tool);
      cmp.onPointerDown(pe(...pxClient(5, 5)));
      cmp.onPointerMove(pe(...pxClient(6, 5)));
      cmp.onPointerUp(pe(...pxClient(6, 5)));
    }
    store.activeTool.set('shading');
    cmp.onPointerDown(pe(...pxClient(5, 5), { button: 2 }));
    cmp.onPointerUp(pe(...pxClient(5, 5), { button: 2 }));

    store.activeTool.set('custom-brush');
    store.customBrush.set(null);
    cmp.onPointerDown(pe(...pxClient(4, 4))); // warning
    store.customBrush.set({ id: 'b2', name: 'Dot', width: 1, height: 1, pixels: new Uint8ClampedArray([255, 0, 0, 255]) });
    cmp.onPointerDown(pe(...pxClient(4, 4)));
    cmp.onPointerUp(pe(...pxClient(4, 4)));

    // Shapes: line, rect, ellipse
    for (const tool of ['line', 'rect', 'ellipse'] as const) {
      store.activeTool.set(tool);
      cmp.onPointerDown(pe(...pxClient(1, 1)));
      cmp.onPointerMove(pe(...pxClient(4, 4)));
      cmp.onPointerUp(pe(...pxClient(4, 4)));
    }

    // Locked layer guard
    store.updateLayer(store.activeLayerId(), { locked: true });
    store.activeTool.set('pencil');
    cmp.onPointerDown(pe(...pxClient(2, 2)));
    store.updateLayer(store.activeLayerId(), { locked: false });

    // Lasso drag + Escape cancel + commit polygon
    store.activeTool.set('lasso');
    cmp.onPointerDown(pe(...pxClient(1, 1)));
    cmp.onPointerMove(pe(...pxClient(5, 1)));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    cmp.onPointerDown(pe(...pxClient(1, 1)));
    cmp.onPointerMove(pe(...pxClient(5, 1)));
    cmp.onPointerMove(pe(...pxClient(5, 5)));
    cmp.onPointerMove(pe(...pxClient(1, 5)));
    cmp.onPointerUp(pe(...pxClient(1, 5)));

    // Wand
    store.activeTool.set('wand');
    cmp.onPointerDown(pe(...pxClient(2, 2)));

    // Select: lift & move floating, then drag instance
    store.activeTool.set('select');
    store.selectionMask.set(null);
    store.selectionRect.set({ x: 1, y: 1, w: 3, h: 3 });
    cmp.onPointerDown(pe(...pxClient(2, 2)));
    cmp.onPointerMove(pe(...pxClient(4, 4)));
    cmp.onPointerUp(pe(...pxClient(4, 4)));
    // Move existing floating
    cmp.onPointerDown(pe(...pxClient(4, 4)));
    cmp.onPointerMove(pe(...pxClient(5, 5)));
    cmp.onPointerUp(pe(...pxClient(5, 5)));
    // Clear and click outside -> marquee drag
    cmp.onPointerDown(pe(...pxClient(14, 14)));
    cmp.onPointerMove(pe(...pxClient(15, 15)));
    cmp.onPointerUp(pe(...pxClient(15, 15)));

    // Instance hit & drag
    const comp = store.createBlankComponent('Chip', 4, 4);
    setPixel(comp.pixels, 4, 4, 0, 0, { r: 255, g: 255, b: 0, a: 255 });
    store.exitComponentEditMode();
    store.instantiateComponent(comp.id, false);
    const inst = store.activeFrame().instances[0];
    cmp.onPointerDown(pe(...pxClient(inst.x + 1, inst.y + 1)));
    cmp.onPointerMove(pe(...pxClient(inst.x + 3, inst.y + 2)));
    cmp.onPointerUp(pe(...pxClient(inst.x + 3, inst.y + 2)));

    // Collision / metadata tool: pivot, socket, hitbox, slice
    store.activeTool.set('collision');
    store.metadataSubmode.set('pivot');
    cmp.onPointerDown(pe(...pxClient(6, 6)));
    cmp.onPointerMove(pe(...pxClient(7, 7)));
    cmp.onPointerUp(pe(...pxClient(7, 7)));

    store.metadataSubmode.set('socket');
    cmp.onPointerDown(pe(...pxClient(3, 3))); // create
    cmp.onPointerDown(pe(...pxClient(3, 3))); // hit & move
    cmp.onPointerMove(pe(...pxClient(5, 5)));
    cmp.onPointerUp(pe(...pxClient(5, 5)));

    store.metadataSubmode.set('hitbox');
    cmp.onPointerDown(pe(...pxClient(1, 1)));
    cmp.onPointerMove(pe(...pxClient(4, 4)));
    cmp.onPointerUp(pe(...pxClient(4, 4))); // draw
    cmp.onPointerDown(pe(...pxClient(2, 2)));
    cmp.onPointerMove(pe(...pxClient(3, 3)));
    cmp.onPointerUp(pe(...pxClient(3, 3))); // move existing

    store.metadataSubmode.set('slice');
    cmp.onPointerDown(pe(...pxClient(0, 0)));
    cmp.onPointerMove(pe(...pxClient(8, 8)));
    cmp.onPointerUp(pe(...pxClient(8, 8)));

    cmp.onPointerLeave();
    expect(store.hoverPixel()).toBeNull();

    fixture.destroy();
  });
});
