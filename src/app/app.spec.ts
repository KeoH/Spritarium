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

    const frame0 = proj.frames[0];
    const inst = frame0.instances.find((i) => i.componentId === sword.id)!;
    const composed = compositeFrame(frame0, proj.layers, proj.components, proj.width, proj.height);
    expect(getPixel(composed, proj.width, proj.height, inst.x + 4, inst.y + 0)).toEqual(red);
  });

  it('encodes valid GIF89a animated byte stream', () => {
    const proj = createStarterProject();
    const frames = proj.frames.slice(0, 2).map((f) => ({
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
    expect(restored.frames.length).toBe(proj.frames.length);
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
    expect(exportModal.options.splitByTag).toBe(false);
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
});
