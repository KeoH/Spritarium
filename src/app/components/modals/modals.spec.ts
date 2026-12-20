// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nService } from '../../core/i18n/i18n.service';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { FileIoService } from '../../core/services/file-io.service';
import { AboutModalComponent } from './about-modal.component';
import { ExportModalComponent } from './export-modal.component';
import { HelpGuideModalComponent } from './help-guide-modal.component';
import { NewProjectModalComponent } from './new-project-modal.component';
import { SettingsModalComponent } from './settings-modal.component';
import { ShortcutsModalComponent } from './shortcuts-modal.component';
import { UnsavedChangesModalComponent } from './unsaved-changes-modal.component';

function patchDialogs(): () => void {
  const origShow = HTMLDialogElement.prototype.showModal;
  const origClose = HTMLDialogElement.prototype.close;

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

  return () => {
    HTMLDialogElement.prototype.showModal = origShow;
    HTMLDialogElement.prototype.close = origClose;
  };
}

function fakePointer(target: EventTarget, clientX = 0, clientY = 0): PointerEvent {
  return { target, clientX, clientY } as unknown as PointerEvent;
}

describe('Studio Modals', () => {
  let restoreDialogs: () => void;
  let store: EditorStoreService;
  let i18n: I18nService;

  beforeEach(() => {
    localStorage.clear();
    restoreDialogs = patchDialogs();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    store = TestBed.inject(EditorStoreService);
    i18n = TestBed.inject(I18nService);
    store.newProject('Modal_Hero', 16, 16);
  });

  afterEach(() => {
    restoreDialogs();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('mounts AboutModalComponent and closes on backdrop click', () => {
    const fixture = TestBed.createComponent(AboutModalComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;
    const dlg = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;

    cmp.open();
    expect(dlg.open).toBe(true);
    cmp.open(); // idempotent when already open
    cmp.onBackdropPointerDown(fakePointer(dlg.firstElementChild!));
    cmp.onBackdropPointerUp(fakePointer(dlg));
    expect(dlg.open).toBe(true);

    cmp.onBackdropPointerDown(fakePointer(dlg));
    cmp.onBackdropPointerUp(fakePointer(dlg));
    expect(dlg.open).toBe(false);
    fixture.destroy();
  });

  it('mounts NewProjectModalComponent, applies presets, clamps dimensions, and closes on outside pointer', () => {
    const fixture = TestBed.createComponent(NewProjectModalComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;
    const dlg = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    vi.spyOn(dlg, 'getBoundingClientRect').mockReturnValue({
      left: 100, right: 400, top: 100, bottom: 400, width: 300, height: 300, x: 100, y: 100, toJSON: () => ({}),
    });

    cmp.open();
    expect(dlg.open).toBe(true);
    i18n.setLanguage('es');
    fixture.detectChanges();

    cmp.applyPreset(64, 48);
    expect(cmp.width).toBe(64);
    expect(cmp.height).toBe(48);

    cmp.name = 'Clamped';
    cmp.width = 999;
    cmp.height = 1;
    cmp.create();
    expect(store.project().name).toBe('Clamped');
    expect(store.project().width).toBe(256);
    expect(store.project().height).toBe(4);
    expect(dlg.open).toBe(false);

    cmp.open();
    cmp.onBackdropPointerDown(fakePointer(dlg, 10, 10));
    cmp.onBackdropPointerUp(fakePointer(dlg, 10, 10));
    expect(dlg.open).toBe(false);
    fixture.destroy();
  });

  it('mounts ShortcutsModalComponent and handles backdrop close', () => {
    const fixture = TestBed.createComponent(ShortcutsModalComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;
    const dlg = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    vi.spyOn(dlg, 'getBoundingClientRect').mockReturnValue({
      left: 100, right: 400, top: 100, bottom: 400, width: 300, height: 300, x: 100, y: 100, toJSON: () => ({}),
    });

    cmp.open();
    expect(dlg.open).toBe(true);
    cmp.onBackdropPointerDown(fakePointer(dlg, 200, 200));
    cmp.onBackdropPointerUp(fakePointer(dlg, 200, 200));
    expect(dlg.open).toBe(true);
    cmp.onBackdropPointerDown(fakePointer(dlg, 10, 10));
    cmp.onBackdropPointerUp(fakePointer(dlg, 10, 10));
    expect(dlg.open).toBe(false);
    fixture.destroy();
  });

  it('mounts UnsavedChangesModalComponent and resolves save, discard, cancel, and concurrent calls', async () => {
    const fixture = TestBed.createComponent(UnsavedChangesModalComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;
    const dlg = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;

    const p1 = cmp.confirm({ projectName: 'Hero', actionLabel: 'open project' });
    const p2 = cmp.confirm({ projectName: 'Other', actionLabel: '' });
    expect(p1).toBe(p2);
    expect(cmp.actionContextText()).toContain('open project');

    i18n.setLanguage('es');
    expect(cmp.actionContextText()).toContain('descartas');
    cmp.actionLabel.set('');
    expect(cmp.actionContextText()).toContain('Si no guardas');
    i18n.setLanguage('en');
    expect(cmp.actionContextText()).toContain('If you do not save');

    dlg.close('save');
    expect(await p1).toBe('save');

    const pDiscard = cmp.confirm({ projectName: 'Hero', actionLabel: 'exit' });
    dlg.close('discard');
    expect(await pDiscard).toBe('discard');

    const pCancel = cmp.confirm({ projectName: 'Hero', actionLabel: 'exit' });
    dlg.close('');
    expect(await pCancel).toBe('cancel');
    fixture.destroy();
  });

  it('mounts SettingsModalComponent and exercises all toggles, modes, layout reset, recovery clear, and formatting', async () => {
    const fixture = TestBed.createComponent(SettingsModalComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;
    const dlg = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    const dismissSpy = vi.spyOn(store, 'dismissAutosaveRecovery').mockResolvedValue();

    cmp.open();
    expect(dlg.open).toBe(true);
    cmp.selectLanguage('es');
    expect(cmp.formatTime(Date.now())).toBeTruthy();
    cmp.selectLanguage('en');
    expect(cmp.formatTime(Date.now())).toBeTruthy();

    cmp.onTogglePixelPerfect({ target: { checked: false } } as unknown as Event);
    expect(store.pixelPerfect()).toBe(false);
    cmp.onToggleShowGrid({ target: { checked: false } } as unknown as Event);
    expect(store.showGrid()).toBe(false);
    cmp.onToggleMetadataOverlay({ target: { checked: true } } as unknown as Event);
    expect(store.showMetadataOverlay()).toBe(true);

    cmp.setColorMode('indexed');
    expect(store.project().colorMode).toBe('indexed');
    cmp.setTiledMode('both');
    expect(store.project().tiledMode).toBe('both');

    store.rightDockWidth.set(420);
    store.timelineCollapsed.set(true);
    cmp.resetPanelLayout();
    expect(store.rightDockWidth()).toBe(308);
    expect(store.timelineCollapsed()).toBe(false);
    expect(cmp.feedbackKey()).toBe('settings.layoutResetDone');

    await cmp.clearRecovery();
    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(cmp.feedbackKey()).toBe('settings.recoveryCleared');

    cmp.onBackdropPointerDown(fakePointer(dlg));
    cmp.onBackdropPointerUp(fakePointer(dlg));
    expect(dlg.open).toBe(false);
    fixture.destroy();
  });

  it('mounts ExportModalComponent and previews/exports across formats', async () => {
    const fileIo = TestBed.inject(FileIoService);
    const fixture = TestBed.createComponent(ExportModalComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;
    const dlg = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,EXP');
    vi.spyOn(dlg, 'getBoundingClientRect').mockReturnValue({
      left: 100, right: 400, top: 100, bottom: 400, width: 300, height: 300, x: 100, y: 100, toJSON: () => ({}),
    });

    cmp.open();
    expect(dlg.open).toBe(true);
    expect(cmp.previewDims()).toBe('32 × 32 px');

    cmp.onScaleChange('4');
    expect(cmp.options.scale).toBe(4);
    cmp.onScaleChange('99'); // ignored
    expect(cmp.options.scale).toBe(4);

    cmp.setFormat('gif');
    cmp.setFormat('png');
    cmp.setFormat('png-sequence');
    cmp.setFormat('spritesheet');

    const exportSpy = vi.spyOn(fileIo, 'exportAsset').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await cmp.runExport();
    expect(dlg.open).toBe(true);
    expect(cmp.exporting()).toBe(false);

    await cmp.runExport();
    expect(exportSpy).toHaveBeenCalledTimes(2);
    expect(dlg.open).toBe(false);

    cmp.open();
    cmp.onBackdropPointerDown(fakePointer(dlg, 5, 5));
    cmp.onBackdropPointerUp(fakePointer(dlg, 5, 5));
    expect(dlg.open).toBe(false);
    fixture.destroy();
  });

  it('mounts HelpGuideModalComponent and covers navigation, search, language switching, and backdrop close', () => {
    const fixture = TestBed.createComponent(HelpGuideModalComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;
    const dlg = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    vi.spyOn(dlg, 'getBoundingClientRect').mockReturnValue({
      left: 100, right: 400, top: 100, bottom: 400, width: 300, height: 300, x: 100, y: 100, toJSON: () => ({}),
    });

    cmp.open('invalid-id');
    expect(dlg.open).toBe(true);
    const firstId = cmp.sections()[0].id;
    expect(cmp.activeSectionId()).toBe(firstId);

    cmp.goToNext();
    expect(cmp.activeSectionId()).not.toBe(firstId);
    cmp.goToPrev();
    expect(cmp.activeSectionId()).toBe(firstId);

    // Search with matches and without matches
    cmp.onSearchInput({ target: { value: 'hitbox' } } as unknown as Event);
    expect(cmp.isSearching()).toBe(true);
    expect(cmp.totalSearchMatches()).toBeGreaterThan(0);
    fixture.detectChanges();

    const matchedId = cmp.filteredResults()[0].section.id;
    cmp.openSectionFromSearch(matchedId);
    expect(cmp.searchQuery()).toBe('');
    expect(cmp.activeSectionId()).toBe(matchedId);

    cmp.onSearchInput({ target: { value: 'zzzz_no_match_999' } } as unknown as Event);
    expect(cmp.filteredResults()).toHaveLength(0);
    cmp.clearSearch();
    expect(cmp.isSearching()).toBe(false);

    // Switch to Spanish and select section
    i18n.setLanguage('es');
    fixture.detectChanges();
    cmp.onSearchInput({ target: { value: 'paleta' } } as unknown as Event);
    cmp.selectSection(cmp.sections()[1].id);
    expect(cmp.searchQuery()).toBe('');

    cmp.onBackdropPointerDown(fakePointer(dlg, 10, 10));
    cmp.onBackdropPointerUp(fakePointer(dlg, 10, 10));
    expect(dlg.open).toBe(false);
    fixture.destroy();
  });
});
