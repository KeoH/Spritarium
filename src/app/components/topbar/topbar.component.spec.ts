// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolType } from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { TopbarComponent } from './topbar.component';

function stubPopovers(): () => void {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  const origShow = proto['showPopover'];
  const origHide = proto['hidePopover'];
  const origMatches = HTMLElement.prototype.matches;

  proto['showPopover'] = function (this: HTMLElement) {
    this.dataset['mockPopoverOpen'] = 'true';
    const ev = new Event('toggle');
    Object.defineProperty(ev, 'newState', { value: 'open' });
    this.dispatchEvent(ev);
  };
  proto['hidePopover'] = function (this: HTMLElement) {
    delete this.dataset['mockPopoverOpen'];
    const ev = new Event('toggle');
    Object.defineProperty(ev, 'newState', { value: 'closed' });
    this.dispatchEvent(ev);
  };
  (HTMLElement.prototype as unknown as Record<string, unknown>)['matches'] = function (
    this: HTMLElement,
    sel: string
  ): boolean {
    if (sel === ':popover-open') {
      return this.dataset['mockPopoverOpen'] === 'true';
    }
    return origMatches.call(this, sel);
  };

  return () => {
    proto['showPopover'] = origShow;
    proto['hidePopover'] = origHide;
    HTMLElement.prototype.matches = origMatches;
  };
}

describe('TopbarComponent', () => {
  let store: EditorStoreService;
  let restorePopovers: () => void;

  beforeEach(() => {
    localStorage.clear();
    restorePopovers = stubPopovers();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    store = TestBed.inject(EditorStoreService);
  });

  afterEach(() => {
    restorePopovers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('renders in welcome mode and switches to editor mode with all contextual toolbars', () => {
    const fixture = TestBed.createComponent(TopbarComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    store.newProject('Topbar_Hero', 16, 16);
    fixture.detectChanges();

    const tools: ToolType[] = [
      'pencil', 'eraser', 'rect', 'ellipse', 'bucket', 'wand',
      'dither', 'shading', 'custom-brush', 'collision', 'select', 'pan', 'line', 'eyedropper',
    ];
    for (const tool of tools) {
      store.activeTool.set(tool);
      fixture.detectChanges();
      const expected = !['pan', 'line', 'eyedropper'].includes(tool);
      expect(cmp.hasContextualOptions()).toBe(expected);
    }

    expect(cmp.hasSelection()).toBe(false);
    store.selectionRect.set({ x: 0, y: 0, w: 2, h: 2 });
    expect(cmp.hasSelection()).toBe(true);
    fixture.destroy();
  });

  it('handles tiled mode cycling, indexed mode toggle, zoom, brush size, rename, and menu actions', async () => {
    store.newProject('Actions_Hero', 16, 16);
    const fixture = TestBed.createComponent(TopbarComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    const outputs = {
      newP: vi.fn(), exp: vi.fn(), sc: vi.fn(), about: vi.fn(),
      settings: vi.fn(), help: vi.fn(), welcome: vi.fn(), open: vi.fn(),
    };
    cmp.openNewProject.subscribe(outputs.newP);
    cmp.openExport.subscribe(outputs.exp);
    cmp.openShortcuts.subscribe(outputs.sc);
    cmp.openAbout.subscribe(outputs.about);
    cmp.openSettings.subscribe(outputs.settings);
    cmp.openHelpGuide.subscribe(outputs.help);
    cmp.goWelcome.subscribe(outputs.welcome);
    cmp.openProject.subscribe(outputs.open);

    cmp.onNewProject();
    cmp.onExport();
    cmp.onShortcuts();
    cmp.onAbout();
    cmp.onSettings();
    cmp.onHelpGuide();
    cmp.onGoWelcome();
    cmp.onOpen();
    expect(outputs.newP).toHaveBeenCalledTimes(1);
    expect(outputs.exp).toHaveBeenCalledTimes(1);
    expect(outputs.sc).toHaveBeenCalledTimes(1);
    expect(outputs.about).toHaveBeenCalledTimes(1);
    expect(outputs.settings).toHaveBeenCalledTimes(1);
    expect(outputs.help).toHaveBeenCalledTimes(1);
    expect(outputs.welcome).toHaveBeenCalledTimes(1);
    expect(outputs.open).toHaveBeenCalledTimes(1);

    // Tiled mode labels & badges
    expect(cmp.tiledShortBadge()).toBe('');
    expect(cmp.tiledModeLabel()).toBeTruthy();
    cmp.cycleTiledMode();
    expect(cmp.tiledShortBadge()).toBe('X');
    cmp.cycleTiledMode();
    expect(cmp.tiledShortBadge()).toBe('Y');
    cmp.cycleTiledMode();
    expect(cmp.tiledShortBadge()).toBe('XY');
    cmp.cycleTiledMode();
    expect(cmp.tiledShortBadge()).toBe('');

    cmp.toggleIndexedMode();
    expect(store.project().colorMode).toBe('indexed');
    cmp.toggleIndexedMode();
    expect(store.project().colorMode).toBe('rgba');

    // Rename, brush size, onion, zoom, reset view
    cmp.onRenameProject({ target: { value: 'Renamed_Sprite' } } as unknown as Event);
    expect(store.project().name).toBe('Renamed_Sprite');
    cmp.onBrushSize({ target: { value: '20' } } as unknown as Event);
    expect(store.brushSize()).toBe(8);
    cmp.onBrushSize({ target: { value: '0' } } as unknown as Event);
    expect(store.brushSize()).toBe(1);

    cmp.toggleOnion();
    expect(store.onionSkin().enabled).toBe(true);

    store.zoom.set(39);
    cmp.onZoomIn();
    expect(store.zoom()).toBe(40);
    store.zoom.set(2);
    cmp.onZoomOut();
    expect(store.zoom()).toBe(1);
    cmp.resetView();
    expect(store.pan()).toEqual({ x: 0, y: 0 });

    // Edit/Layer/Frame/Save bound callbacks
    const saveSpy = vi.spyOn(store, 'saveCurrentProject').mockResolvedValue(true);
    await cmp.onSave();
    await cmp.onSaveAs();
    expect(saveSpy).toHaveBeenNthCalledWith(1, false);
    expect(saveSpy).toHaveBeenNthCalledWith(2, true);

    cmp.onAddLayer();
    cmp.onUndo();
    cmp.onRedo();
    cmp.onAddFrame();
    cmp.onDuplicateFrame();
    cmp.onCopy();
    cmp.onPaste();
    cmp.onFlipH();
    cmp.onFlipV();
    cmp.onCaptureBrush();
    cmp.onCreateComponent();
    cmp.onDeleteSelection();
    cmp.onClearSelection();
    cmp.onTogglePlay();
    store.stopPlayback();

    fixture.destroy();
  });

  it('supports menubar keyboard/pointer navigation and toolbar roving focus fallback', () => {
    store.newProject('Menu_Test', 16, 16);
    const fixture = TestBed.createComponent(TopbarComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const triggers = Array.from(el.querySelectorAll<HTMLButtonElement>('button[popovertarget]'));
    expect(triggers.length).toBeGreaterThan(2);

    // Open first menu with ArrowDown, navigate inside menu, close with runMenuAction / Tab
    triggers[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    expect(cmp.openMenuId()).toBeTruthy();

    triggers[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    triggers[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true }));
    triggers[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', cancelable: true }));
    triggers[1].dispatchEvent(new PointerEvent('pointerenter'));

    const openMenu = document.getElementById(cmp.openMenuId()!);
    const list = openMenu?.querySelector('[focusgroup~="menu"]');
    if (list) {
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true }));
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', cancelable: true }));
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', cancelable: true }));
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true }));
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));
    }

    const called = vi.fn();
    cmp.runMenuAction(triggers[0].getAttribute('popovertarget')!, called);
    expect(called).toHaveBeenCalledTimes(1);

    triggers[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));

    // Window blur / focus
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));

    // Secondary toolbar roving focus fallback
    const toolbar = el.querySelector<HTMLElement>('[focusgroup~="toolbar"]');
    if (toolbar) {
      const firstBtn = toolbar.querySelector<HTMLButtonElement>('button');
      if (firstBtn) {
        firstBtn.focus();
        firstBtn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        toolbar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        toolbar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
        toolbar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
        toolbar.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
      }
    }

    fixture.destroy();
  });

  it('splits titlebar and options bar cleanly, removes redundant quick buttons, and guards drag events', () => {
    const fixture = TestBed.createComponent(TopbarComponent);
    const cmp = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    // Welcome mode: single titlebar with drag region, no options row
    expect(el.querySelector('.title-bar')).not.toBeNull();
    expect(el.querySelectorAll('.title-bar .window-drag-region').length).toBe(1);
    expect(el.querySelector('.options-bar')).toBeNull();

    // Editor mode: titlebar with two drag regions flanking project-meta + options bar
    store.newProject('Split_Hero', 16, 16);
    fixture.detectChanges();

    const titleBar = el.querySelector<HTMLElement>('.title-bar')!;
    const optionsBar = el.querySelector<HTMLElement>('.options-bar')!;
    expect(titleBar).not.toBeNull();
    expect(optionsBar).not.toBeNull();
    expect(titleBar.querySelectorAll('.window-drag-region').length).toBe(2);
    expect(titleBar.querySelector('.project-meta')).not.toBeNull();
    expect(optionsBar.getAttribute('focusgroup')).toContain('toolbar');

    // Redundant buttons removed from titlebar and options bar
    expect(el.querySelector('.options-bar [aria-label="Onion skinning"]')).toBeNull();
    expect(titleBar.querySelector('.quick-utility-actions [aria-label="Keyboard shortcuts"]')).toBeNull();
    expect(titleBar.querySelector('.quick-utility-actions [aria-label="User Guide"]')).toBeNull();
    expect(titleBar.querySelector('.quick-utility-actions [aria-label="Settings"]')).not.toBeNull();

    // Actions remain available in the menus
    expect(el.querySelector('#menu-view')?.textContent).toContain('Onion skinning');
    expect(el.querySelector('#menu-help')?.textContent).toContain('Keyboard shortcuts');
    expect(el.querySelector('#menu-help')?.textContent).toContain('User Guide');

    // Drag/dblclick handlers ignore interactive elements inside titlebar
    Object.defineProperty(cmp, 'isTauri', { value: true, configurable: true });
    const maxSpy = vi.spyOn(cmp, 'onToggleMaximize').mockImplementation(() => {});
    const menuBtn = titleBar.querySelector<HTMLButtonElement>('#menu-trigger-file')!;
    const nameInput = titleBar.querySelector<HTMLInputElement>('.project-name-input')!;
    const dragRegion = titleBar.querySelector<HTMLElement>('.window-drag-region')!;

    cmp.onTitlebarDoubleClick({ target: menuBtn } as unknown as MouseEvent);
    cmp.onTitlebarDoubleClick({ target: nameInput } as unknown as MouseEvent);
    expect(maxSpy).not.toHaveBeenCalled();

    cmp.onTitlebarDoubleClick({ target: dragRegion } as unknown as MouseEvent);
    expect(maxSpy).toHaveBeenCalledTimes(1);

    // onDragRegionMouseDown safely ignores button/input targets
    cmp.onDragRegionMouseDown({ target: menuBtn, button: 0, detail: 1 } as unknown as MouseEvent);
    cmp.onDragRegionMouseDown({ target: nameInput, button: 0, detail: 1 } as unknown as MouseEvent);

    fixture.destroy();
  });
});
