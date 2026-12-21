// @vitest-environment jsdom
import '@angular/compiler';
import { ElementRef, signal } from '@angular/core';
import { getTestBed, TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { ExportModalComponent } from './components/modals/export-modal.component';
import { HelpGuideModalComponent } from './components/modals/help-guide-modal.component';
import { SettingsModalComponent } from './components/modals/settings-modal.component';
import { TopbarComponent } from './components/topbar/topbar.component';
import { I18nService } from './core/i18n/i18n.service';
import { EditorStoreService } from './core/services/editor-store.service';
import { FileIoService } from './core/services/file-io.service';
import { createStarterProject } from './core/utils/demo-project';
import { encodeAnimatedGif } from './core/utils/gif-encoder';
import {
  bresenhamLine,
  compositeFrame,
  createEmptyPixels,
  floodFill,
  getOnionSkinTargets,
  getPixel,
  hexToRgba,
  pixelPerfectFilter,
  setPixel,
  tintOnionPixels,
} from './core/utils/pixel-algorithms';

function createMockDialogRef(): ElementRef<HTMLDialogElement> {
  const dlg = document.createElement('dialog') as HTMLDialogElement;
  let isOpen = false;
  Object.defineProperty(dlg, 'open', {
    get: () => isOpen,
    configurable: true,
  });
  dlg.showModal = vi.fn(() => {
    isOpen = true;
    dlg.setAttribute('open', '');
  });
  dlg.close = vi.fn(() => {
    isOpen = false;
    dlg.removeAttribute('open');
  });
  return new ElementRef(dlg);
}

describe('Spritarium Core Engine', () => {
  it('filters L-shaped double corners in pixel-perfect strokes', () => {
    const raw = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ];
    const filtered = pixelPerfectFilter(raw);
    expect(filtered.length).toBeLessThan(raw.length);
    expect(filtered[0]).toEqual({ x: 0, y: 0 });
    expect(filtered[filtered.length - 1]).toEqual({ x: 2, y: 1 });
  });

  it('draws pixel-perfect Bresenham lines and contiguous flood fill', () => {
    const pts = bresenhamLine(0, 0, 4, 2);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 4, y: 2 });

    const buf = createEmptyPixels(8, 8);
    const border = hexToRgba('#ffffff');
    for (let x = 1; x <= 5; x++) {
      setPixel(buf, 8, 8, x, 1, border);
      setPixel(buf, 8, 8, x, 5, border);
    }
    for (let y = 1; y <= 5; y++) {
      setPixel(buf, 8, 8, 1, y, border);
      setPixel(buf, 8, 8, 5, y, border);
    }

    const fill = hexToRgba('#38d9a9');
    expect(floodFill(buf, 8, 8, 3, 3, fill)).toBe(true);
    expect(getPixel(buf, 8, 8, 3, 3)).toEqual(fill);
    expect(getPixel(buf, 8, 8, 0, 0)?.a).toBe(0);
  });

  it('propagates edits in a reusable ComponentMaster to all composite frames', () => {
    const proj = createStarterProject();
    const sword = proj.components[0];
    const red = hexToRgba('#ff004d');
    setPixel(sword.pixels, sword.width, sword.height, 4, 0, red);

    const frame0 = proj.animations[0].frames[0];
    const inst = frame0.instances.find((i) => i.componentId === sword.id)!;
    const composed = compositeFrame(frame0, proj.layers, proj.components, proj.width, proj.height);
    expect(getPixel(composed, proj.width, proj.height, inst.x + 4, inst.y + 0)).toEqual(red);
  });

  it('encodes valid GIF89a animated byte stream', () => {
    const proj = createStarterProject();
    const frames = proj.animations[0].frames.slice(0, 2).map((f) => ({
      pixels: compositeFrame(f, proj.layers, proj.components, proj.width, proj.height),
      delayMs: f.durationMs,
    }));
    const gif = encodeAnimatedGif(frames, proj.width, proj.height, 2);
    const header = String.fromCharCode(...gif.slice(0, 6));
    expect(header).toBe('GIF89a');
    expect(gif[gif.length - 1]).toBe(0x3b);
  });

  it('round-trips project serialization cleanly', () => {
    const io = new FileIoService();
    const proj = createStarterProject();
    const json = io.serializeProject(proj);
    const restored = io.deserializeProject(json);

    expect(restored.name).toBe(proj.name);
    expect(restored.animations.length).toBe(proj.animations.length);
    expect(restored.animations[0].frames.length).toBe(proj.animations[0].frames.length);
    expect(restored.components.length).toBe(proj.components.length);
    expect(restored.components[0].pixels.length).toBe(proj.components[0].pixels.length);
  });

  it('computes onion skin targets with farthest-first order, loop support, and pixel tinting', () => {
    expect(getOnionSkinTargets(0, 1, 2, 1, 0.45, false)).toEqual([]);

    const mid = getOnionSkinTargets(2, 4, 2, 1, 0.45, false);
    expect(mid.map((t) => [t.frameIndex, t.kind])).toEqual([
      [0, 'prev'],
      [1, 'prev'],
      [3, 'next'],
    ]);
    expect(mid[1].alpha).toBeGreaterThan(mid[0].alpha);

    const looped = getOnionSkinTargets(0, 3, 2, 1, 0.45, true);
    expect(looped.map((t) => [t.frameIndex, t.kind])).toEqual([
      [1, 'prev'],
      [2, 'prev'],
    ]);

    const buf = createEmptyPixels(2, 1);
    setPixel(buf, 2, 1, 0, 0, { r: 0, g: 0, b: 0, a: 255 });
    const tinted = tintOnionPixels(buf, 255, 85, 110);
    expect(tinted[0]).toBeGreaterThan(180);
    expect(tinted[3]).toBe(255);
    expect(tinted[7]).toBe(0);
  });
});

function ensureTestEnvironment(): void {
  const testBed = getTestBed();
  if (!testBed.platform) {
    testBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
  }
}

describe('Spritarium App Shell, i18n, Modals & Shortcuts', () => {
  let store: EditorStoreService;
  let i18n: I18nService;

  beforeEach(() => {
    ensureTestEnvironment();
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    store = TestBed.inject(EditorStoreService);
    i18n = TestBed.inject(I18nService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('defaults I18nService to English and switches to Spanish cleanly', () => {
    expect(i18n.language()).toBe('en');
    expect(i18n.t('menu.file')).toBe('File');
    expect(i18n.t('settings.title')).toBe('Settings');
    expect(i18n.t('menu.userGuide')).toBe('User Guide');

    i18n.setLanguage('es');
    expect(i18n.language()).toBe('es');
    expect(i18n.t('menu.file')).toBe('Archivo');
    expect(i18n.t('settings.title')).not.toBe('settings.title');
  });

  it('handles Settings (Ctrl+,), User Guide (F1), and all new tool shortcuts in App', () => {
    const app = TestBed.runInInjectionContext(() => new App());
    const openSettingsSpy = vi.spyOn(app, 'openSettings').mockImplementation(() => {});
    const openHelpSpy = vi.spyOn(app, 'openHelpGuide').mockImplementation(() => {});

    // Global shortcuts work even before a project is opened
    const settingsEv = new KeyboardEvent('keydown', { key: ',', ctrlKey: true, cancelable: true });
    app.onKeyDown(settingsEv);
    expect(openSettingsSpy).toHaveBeenCalledTimes(1);
    expect(settingsEv.defaultPrevented).toBe(true);

    const helpEv = new KeyboardEvent('keydown', { key: 'F1', cancelable: true });
    app.onKeyDown(helpEv);
    expect(openHelpSpy).toHaveBeenCalledTimes(1);
    expect(helpEv.defaultPrevented).toBe(true);

    // Editor tool shortcuts require an active project
    store.newProject('Hero_Test', 32, 32);

    const toolShortcuts: Array<[string, string]> = [
      ['q', 'lasso'],
      ['w', 'wand'],
      ['d', 'dither'],
      ['s', 'shading'],
      ['u', 'custom-brush'],
      ['k', 'collision'],
      ['b', 'pencil'],
      ['e', 'eraser'],
      ['g', 'bucket'],
      ['m', 'select'],
      ['h', 'pan'],
    ];

    for (const [key, expectedTool] of toolShortcuts) {
      app.onKeyDown(new KeyboardEvent('keydown', { key }));
      expect(store.activeTool()).toBe(expectedTool);
    }

    // Ctrl+S should save and NOT switch to shading tool
    const saveSpy = vi.spyOn(store, 'saveCurrentProject').mockResolvedValue(true);
    store.activeTool.set('pencil');
    app.onKeyDown(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }));
    expect(saveSpy).toHaveBeenCalledWith(false);
    expect(store.activeTool()).toBe('pencil');
  });

  it('clamps right-dock width (240..480) and timeline height (150..420) via splitters', () => {
    const app = TestBed.runInInjectionContext(() => new App());

    store.rightDockWidth.set(475);
    app.onRightDockSplitterKeyDown(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(store.rightDockWidth()).toBe(480);

    store.rightDockWidth.set(245);
    app.onRightDockSplitterKeyDown(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(store.rightDockWidth()).toBe(240);

    app.onRightDockSplitterKeyDown(new KeyboardEvent('keydown', { key: 'Home' }));
    expect(store.rightDockWidth()).toBe(308);

    store.timelineHeight.set(415);
    app.onTimelineSplitterKeyDown(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(store.timelineHeight()).toBe(420);

    store.timelineHeight.set(155);
    app.onTimelineSplitterKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(store.timelineHeight()).toBe(150);

    app.onTimelineSplitterKeyDown(new KeyboardEvent('keydown', { key: 'Home' }));
    expect(store.timelineHeight()).toBe(228);
  });

  it('opens SettingsModalComponent and HelpGuideModalComponent cleanly', () => {
    const settingsModal = TestBed.runInInjectionContext(() => new SettingsModalComponent());
    const settingsDialogRef = createMockDialogRef();
    Object.defineProperty(settingsModal, 'dialogEl', {
      value: signal(settingsDialogRef),
    });

    settingsModal.open();
    expect(settingsDialogRef.nativeElement.showModal).toHaveBeenCalledTimes(1);
    settingsModal.selectLanguage('es');
    expect(i18n.language()).toBe('es');
    settingsModal.selectLanguage('en');
    expect(i18n.language()).toBe('en');
    settingsModal.close();
    expect(settingsDialogRef.nativeElement.close).toHaveBeenCalledTimes(1);

    const helpModal = TestBed.runInInjectionContext(() => new HelpGuideModalComponent());
    const helpDialogRef = createMockDialogRef();
    Object.defineProperty(helpModal, 'dialogRef', {
      value: signal(helpDialogRef),
    });
    Object.defineProperty(helpModal, 'contentRef', {
      value: signal(undefined),
    });

    helpModal.open('game-pipeline-export');
    expect(helpDialogRef.nativeElement.showModal).toHaveBeenCalledTimes(1);
    expect(helpModal.activeSectionId()).toBe('game-pipeline-export');
    helpModal.close();
    expect(helpDialogRef.nativeElement.close).toHaveBeenCalledTimes(1);
  });

  it('configures ExportModalComponent with png-sequence and metadata/split options', () => {
    const exportModal = TestBed.runInInjectionContext(() => new ExportModalComponent());

    expect(exportModal.options.includeMetadata).toBe(true);
    expect(exportModal.options.splitByAnimation).toBe(false);
    expect(exportModal.options.splitByLayer).toBe(false);

    exportModal.setFormat('png-sequence');
    expect(exportModal.options.format).toBe('png-sequence');
  });

  it('cycles tiled mode and toggles indexed color mode from TopbarComponent', () => {
    store.newProject('Tile_Test', 16, 16);
    const topbar = TestBed.runInInjectionContext(() => new TopbarComponent());

    expect(topbar.currentTiledMode()).toBe('none');
    topbar.cycleTiledMode();
    expect(topbar.currentTiledMode()).toBe('x');
    topbar.cycleTiledMode();
    expect(topbar.currentTiledMode()).toBe('y');
    topbar.cycleTiledMode();
    expect(topbar.currentTiledMode()).toBe('both');
    topbar.cycleTiledMode();
    expect(topbar.currentTiledMode()).toBe('none');

    expect(store.project().colorMode ?? 'rgba').toBe('rgba');
    topbar.toggleIndexedMode();
    expect(store.project().colorMode).toBe('indexed');
    topbar.toggleIndexedMode();
    expect(store.project().colorMode).toBe('rgba');
  });

  it('mounts App, updates document.title, guards unsaved changes, resizes via pointer, and handles all shortcuts', async () => {
    const origImageData = globalThis.ImageData;
    const origRO = globalThis.ResizeObserver;
    const origShow = HTMLDialogElement.prototype.showModal;
    const origClose = HTMLDialogElement.prototype.close;
    const origPopShow = (HTMLElement.prototype as unknown as Record<string, unknown>)['showPopover'];
    const origPopHide = (HTMLElement.prototype as unknown as Record<string, unknown>)['hidePopover'];
    const origMatches = HTMLElement.prototype.matches;

    class FakeImageData {
      constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
    }
    class FakeResizeObserver {
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    }
    globalThis.ImageData = FakeImageData as unknown as typeof ImageData;
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
      Object.defineProperty(this, 'open', { get: () => true, configurable: true });
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement, rv?: string) {
      if (rv !== undefined) this.returnValue = rv;
      this.removeAttribute('open');
      Object.defineProperty(this, 'open', { get: () => false, configurable: true });
      this.dispatchEvent(new Event('close'));
    };
    (HTMLElement.prototype as unknown as Record<string, unknown>)['showPopover'] = vi.fn();
    (HTMLElement.prototype as unknown as Record<string, unknown>)['hidePopover'] = vi.fn();
    (HTMLElement.prototype as unknown as Record<string, unknown>)['matches'] = function (
      this: HTMLElement,
      sel: string
    ): boolean {
      if (sel === ':popover-open') return false;
      return origMatches.call(this, sel);
    };
    const ctxSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(),
      fillRect: vi.fn(), strokeRect: vi.fn(), beginPath: vi.fn(), closePath: vi.fn(),
      moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), fill: vi.fn(), arc: vi.fn(),
      rect: vi.fn(), clip: vi.fn(), setLineDash: vi.fn(), fillText: vi.fn(),
      translate: vi.fn(), scale: vi.fn(), drawImage: vi.fn(), putImageData: vi.fn(),
      getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4) })),
    } as unknown as CanvasRenderingContext2D);
    const urlSpy = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,APP');

    try {
      const fixture = TestBed.createComponent(App);
      const app = fixture.componentInstance;
      fixture.detectChanges();

      expect(document.title).toContain('Spritarium');
      expect(app.formatRecoveryTime(Date.now())).toBeTruthy();
      i18n.setLanguage('es');
      fixture.detectChanges();
      expect(app.formatRecoveryTime(Date.now())).toBeTruthy();
      i18n.setLanguage('en');

      // openExport is no-op without active project
      app.openExport();

      // Open project and verify title updates cleanly & dirty
      store.newProject('Shell_Hero', 16, 16);
      fixture.detectChanges();
      expect(document.title).toBe('Shell_Hero — Spritarium');

      store.addLayer('Extra');
      fixture.detectChanges();
      expect(document.title).toBe('● Shell_Hero — Spritarium');

      // beforeunload prevents unload when dirty
      const unloadEv = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
      app.onBeforeUnload(unloadEv);
      expect(unloadEv.defaultPrevented).toBe(true);

      // Modal openers & unsaved guard (cancel, discard, save)
      app.openExport();
      expect(document.querySelector('dialog[open]')).not.toBeNull();
      (document.querySelector('dialog[open]') as HTMLDialogElement).close();

      app.openShortcuts();
      (document.querySelector('dialog[open]') as HTMLDialogElement).close();
      app.openAbout();
      (document.querySelector('dialog[open]') as HTMLDialogElement).close();
      app.openSettings();
      (document.querySelector('dialog[open]') as HTMLDialogElement).close();
      app.openHelpGuide('getting-started');
      (document.querySelector('dialog[open]') as HTMLDialogElement).close();

      // Cancel unsaved dialog keeps project open
      const pNew = app.openNewProject();
      (document.querySelector('dialog[open]') as HTMLDialogElement).close('cancel');
      await pNew;
      expect(store.hasActiveProject()).toBe(true);

      // Save choice calls saveCurrentProject
      const saveSpy = vi.spyOn(store, 'saveCurrentProject').mockResolvedValueOnce(true);
      const pOpen = app.requestOpenProject();
      vi.spyOn(store, 'openProjectViaDialog').mockResolvedValueOnce(false);
      (document.querySelector('dialog[open]') as HTMLDialogElement).close('save');
      await pOpen;
      expect(saveSpy).toHaveBeenCalledTimes(1);

      // Discard choice returns to welcome
      const pWelcome = app.requestGoWelcome();
      (document.querySelector('dialog[open]') as HTMLDialogElement).close('discard');
      await pWelcome;
      expect(store.hasActiveProject()).toBe(false);

      // Re-open project to test pointer resizers and remaining shortcuts
      store.newProject('Keys_Hero', 16, 16);
      store.addFrame(false);
      fixture.detectChanges();

      // Pointer resize right dock & timeline
      const startW = store.rightDockWidth();
      app.startRightDockResize({ button: 2, clientX: 500, preventDefault: vi.fn() } as unknown as PointerEvent);
      app.startRightDockResize({ button: 0, clientX: 500, preventDefault: vi.fn() } as unknown as PointerEvent);
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 480 }));
      window.dispatchEvent(new PointerEvent('pointerup'));
      expect(store.rightDockWidth()).toBe(Math.min(480, startW + 20));

      const startH = store.timelineHeight();
      app.startTimelineResize({ button: 0, clientY: 500, preventDefault: vi.fn() } as unknown as PointerEvent);
      window.dispatchEvent(new PointerEvent('pointermove', { clientY: 480 }));
      window.dispatchEvent(new PointerEvent('pointerup'));
      expect(store.timelineHeight()).toBe(Math.min(420, startH + 20));

      // Remaining shortcuts
      const input = document.createElement('input');
      app.onKeyDown({ target: input, key: 'b', ctrlKey: false, metaKey: false } as unknown as KeyboardEvent);

      const keys: Array<[string, Partial<KeyboardEventInit>]> = [
        ['i', {}], ['l', {}], ['r', {}], ['o', {}], ['x', {}], [',', {}], ['.', {}],
        ['+', {}], ['-', {}], ['0', {}], ['Enter', {}], ['Enter', {}],
        ['z', { ctrlKey: true }], ['z', { ctrlKey: true, shiftKey: true }],
        ['y', { ctrlKey: true }], ['c', { ctrlKey: true }], ['v', { ctrlKey: true }],
        ['e', { ctrlKey: true }],
      ];
      for (const [key, init] of keys) {
        app.onKeyDown(new KeyboardEvent('keydown', { key, cancelable: true, ...init }));
      }
      // Close export modal opened by Ctrl+E
      const openDlg = document.querySelector('dialog[open]') as HTMLDialogElement | null;
      openDlg?.close();

      // Delete & Escape for selection, instance, and component edit mode
      store.selectionRect.set({ x: 0, y: 0, w: 2, h: 2 });
      app.onKeyDown(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(store.selectionRect()).toBeNull();

      const delSelSpy = vi.spyOn(store, 'deleteSelection');
      store.selectionRect.set({ x: 0, y: 0, w: 2, h: 2 });
      app.onKeyDown(new KeyboardEvent('keydown', { key: 'Delete', cancelable: true }));
      expect(delSelSpy).toHaveBeenCalledTimes(1);
      store.clearSelection();

      const comp = store.createBlankComponent('Tmp', 4, 4);
      app.onKeyDown(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(store.editingComponentId()).toBeNull();

      store.instantiateComponent(comp.id, false);
      expect(store.selectedInstanceId()).not.toBeNull();
      app.onKeyDown(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(store.selectedInstanceId()).toBeNull();

      store.selectedInstanceId.set(store.activeFrame().instances[0].id);
      app.onKeyDown(new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true }));
      expect(store.activeFrame().instances).toHaveLength(0);

      // Ctrl+Shift+N & Ctrl+O & ?
      app.onKeyDown(new KeyboardEvent('keydown', { key: '?', cancelable: true }));
      (document.querySelector('dialog[open]') as HTMLDialogElement | null)?.close();

      fixture.destroy();
    } finally {
      globalThis.ImageData = origImageData;
      globalThis.ResizeObserver = origRO;
      HTMLDialogElement.prototype.showModal = origShow;
      HTMLDialogElement.prototype.close = origClose;
      (HTMLElement.prototype as unknown as Record<string, unknown>)['showPopover'] = origPopShow;
      (HTMLElement.prototype as unknown as Record<string, unknown>)['hidePopover'] = origPopHide;
      HTMLElement.prototype.matches = origMatches;
      ctxSpy.mockRestore();
      urlSpy.mockRestore();
    }
  });
});
