// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nService } from '../../core/i18n/i18n.service';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { FileIoService } from '../../core/services/file-io.service';
import { setPixel } from '../../core/utils/pixel-algorithms';
import { RightDockComponent } from './right-dock.component';

function mockCanvasAndImage(): () => void {
  const origImageData = globalThis.ImageData;
  const origImage = globalThis.Image;
  class FakeImageData {
    constructor(
      public data: Uint8ClampedArray,
      public width: number,
      public height: number
    ) {}
  }
  class FakeImage {
    onload: (() => void) | null = null;
    set src(_v: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  globalThis.ImageData = FakeImageData as unknown as typeof ImageData;
  globalThis.Image = FakeImage as unknown as typeof Image;

  const ctxSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    imageSmoothingEnabled: false,
    putImageData: vi.fn(),
    drawImage: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray([10, 200, 30, 255]) })),
  } as unknown as CanvasRenderingContext2D);
  const urlSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
    .mockReturnValue('data:image/png;base64,RD');

  return () => {
    globalThis.ImageData = origImageData;
    globalThis.Image = origImage;
    ctxSpy.mockRestore();
    urlSpy.mockRestore();
  };
}

describe('RightDockComponent', () => {
  let store: EditorStoreService;
  let fileIo: FileIoService;
  let i18n: I18nService;
  let restoreMedia: () => void;

  beforeEach(() => {
    localStorage.clear();
    restoreMedia = mockCanvasAndImage();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    store = TestBed.inject(EditorStoreService);
    fileIo = TestBed.inject(FileIoService);
    i18n = TestBed.inject(I18nService);
    store.newProject('Dock_Hero', 16, 16);
  });

  afterEach(() => {
    restoreMedia();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('exercises palette tab, layer hierarchy, metadata inspector, components, references, and history tabs', async () => {
    const fixture = TestBed.createComponent(RightDockComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    // ---- Palette (always visible in right dock) ----
    fixture.detectChanges();
    cmp.setColorMode('indexed');
    expect(cmp.colorMode()).toBe('indexed');
    cmp.onColorInput({ target: { value: '#AABBCC' } } as unknown as Event);
    expect(store.primaryColor()).toBe('#aabbcc');
    cmp.onHexChange({ target: { value: '112233' } } as unknown as Event);
    expect(store.primaryColor()).toBe('#112233');
    cmp.onHexChange({ target: { value: 'zzz' } } as unknown as Event);
    expect(store.primaryColor()).toBe('#112233');

    const firstColor = cmp.paletteColors()[0];
    cmp.onSwatchClick({ shiftKey: false } as MouseEvent, firstColor, 0);
    expect(store.primaryColor()).toBe(firstColor);
    expect(cmp.activeIndexedSwatchIndex()).toBe(0);
    cmp.onSwatchDblClick(0);
    cmp.onSwatchRightClick({ preventDefault: vi.fn() } as unknown as MouseEvent, '#ff0000');
    expect(store.secondaryColor()).toBe('#ff0000');

    // Swatch drag reorder
    cmp.onSwatchDragStart(0, { dataTransfer: { setData: vi.fn() } } as unknown as DragEvent);
    cmp.onSwatchDragOver(1, { preventDefault: vi.fn() } as unknown as DragEvent);
    cmp.onSwatchDragLeave(1);
    cmp.onSwatchDragOver(1, { preventDefault: vi.fn() } as unknown as DragEvent);
    cmp.onSwatchDrop(1, { preventDefault: vi.fn() } as unknown as DragEvent);
    cmp.onSwatchDragEnd();

    cmp.onIndexedRecolor(0, { target: { value: '#123456' } } as unknown as Event);
    expect(store.project().palette[0]).toBe('#123456');

    const preset = cmp.presets[0];
    const presetSel = { value: preset.id };
    cmp.onPresetChange({ target: presetSel } as unknown as Event);
    expect(presetSel.value).toBe('');

    cmp.onSwatchClick({ shiftKey: true } as MouseEvent, cmp.paletteColors()[0], 0);

    vi.spyOn(fileIo, 'pickPaletteFile').mockResolvedValueOnce({ filename: 'p.hex', colors: ['#ff0000', '#00ff00'] });
    await cmp.onImportPalette();
    vi.spyOn(fileIo, 'pickImageAndExtractPalette').mockResolvedValueOnce({ name: 'img', colors: ['#111111'] });
    await cmp.onExtractPaletteFromImage();
    const expPalSpy = vi.spyOn(fileIo, 'exportPaletteFile').mockResolvedValueOnce(true);
    await cmp.onExportPaletteGpl();
    expect(expPalSpy).toHaveBeenCalledTimes(1);

    // ---- Layers & Metadata tab ----
    cmp.setTab('layers');
    const baseId = store.project().layers[0].id;
    const grp = store.addGroupLayer('GroupA');
    const subGrp = store.addGroupLayer('SubGroup');
    store.setLayerParent(subGrp.id, grp.id);
    store.setLayerParent(baseId, subGrp.id);
    fixture.detectChanges();

    expect(cmp.availableParentGroups(grp.id).some((g) => g.id === subGrp.id)).toBe(false);
    expect(cmp.visibleLayersTopFirst().length).toBeGreaterThanOrEqual(3);
    store.toggleLayerCollapsed(grp.id);
    expect(cmp.visibleLayersTopFirst().some((e) => e.layer.id === baseId)).toBe(false);
    store.toggleLayerCollapsed(grp.id);

    cmp.onLayerOpacity(baseId, { target: { value: '50' } } as unknown as Event);
    cmp.onLayerBlendMode(baseId, { target: { value: 'multiply' } } as unknown as Event);
    cmp.onLayerParentChange(baseId, { target: { value: '' } } as unknown as Event);
    cmp.finishRenameLayer(baseId, { target: { value: 'BaseRenamed' } } as unknown as Event);
    expect(store.project().layers.find((l) => l.id === baseId)?.name).toBe('BaseRenamed');

    cmp.onLayerDragStart(0, { dataTransfer: { setData: vi.fn() } } as unknown as DragEvent);
    cmp.onLayerDragOver(1, { preventDefault: vi.fn() } as unknown as DragEvent);
    cmp.onLayerDragLeave(1);
    cmp.onLayerDragOver(1, { preventDefault: vi.fn() } as unknown as DragEvent);
    cmp.onLayerDrop(1, { preventDefault: vi.fn() } as unknown as DragEvent);
    cmp.onLayerDragEnd();

    // Metadata inspector
    cmp.toggleMetadataInspector();
    expect(cmp.metadataExpanded()).toBe(true);
    cmp.setPivotBottomCenter();
    expect(cmp.projectPivot()).toEqual({ x: 8, y: 16 });
    cmp.setPivotCenter();
    expect(cmp.projectPivot()).toEqual({ x: 8, y: 8 });
    cmp.quickAddBox('hitbox');
    cmp.quickAddBox('hurtbox');
    cmp.onBoxNameChange(cmp.frameBoxes()[0], { target: { value: 'SwordHit' } } as unknown as Event);
    cmp.quickAddSocket();
    cmp.onSocketNameChange(cmp.frameSockets()[0], { target: { value: 'Hand' } } as unknown as Event);
    cmp.quickAddNineSlice();
    cmp.onSliceNameChange(cmp.projectSlices()[0], { target: { value: 'Box9' } } as unknown as Event);
    fixture.detectChanges();

    // ---- Components tab ----
    const c1 = store.createBlankComponent('Fire', 4, 4);
    setPixel(c1.pixels, 4, 4, 0, 0, { r: 255, g: 100, b: 0, a: 255 });
    store.exitComponentEditMode();
    cmp.setTab('components');
    fixture.detectChanges();

    cmp.onRenameComponent(c1.id, { target: { value: 'Flame' } } as unknown as Event);
    cmp.onComponentFolderChange(c1.id, { target: { value: 'VFX' } } as unknown as Event);
    cmp.onComponentTagsChange(c1.id, { target: { value: 'fire, loop' } } as unknown as Event);
    expect(cmp.activeFolderList()).toEqual(['VFX']);
    cmp.compSearch.set('flame');
    expect(cmp.filteredProjectComponents()).toHaveLength(1);
    cmp.compFolderFilter.set('VFX');
    expect(cmp.filteredProjectComponents()).toHaveLength(1);

    await cmp.onSaveToGlobal(c1.id);
    cmp.setCompSubTab('global');
    await Promise.resolve();
    fixture.detectChanges();
    cmp.compSearch.set('flame');
    expect(cmp.filteredGlobalComponents()).toHaveLength(1);
    const gId = cmp.filteredGlobalComponents()[0].item.id;
    await cmp.onImportFromGlobal(gId);
    expect(cmp.compSubTab()).toBe('project');

    store.instantiateComponent(c1.id, false);
    const inst = cmp.frameInstances()[0];
    cmp.selectInstanceOnCanvas(inst.id);
    expect(store.selectedInstanceId()).toBe(inst.id);
    expect(store.activeTool()).toBe('select');

    // ---- References tab ----
    cmp.setTab('references');
    vi.spyOn(fileIo, 'pickReferenceImage').mockResolvedValueOnce({
      name: 'RefA',
      dataUrl: 'data:image/png;base64,AAA',
      width: 8,
      height: 8,
    });
    await cmp.onImportReference();
    fixture.detectChanges();
    const refId = cmp.references()[0].id;
    cmp.toggleFloatingReference(refId);
    expect(store.floatingReferenceId()).toBe(refId);
    cmp.toggleFloatingReference(refId);
    expect(store.floatingReferenceId()).toBeNull();
    cmp.adjustRefZoom(2);
    expect(cmp.refZoom()).toBe(5);
    cmp.onRefOpacity(refId, { target: { value: '80' } } as unknown as Event);
    expect(cmp.references()[0].opacity).toBe(0.8);
    store.updateReference(refId, { flipX: true });
    await Promise.resolve();
    fixture.detectChanges();

    const refCanvas = fixture.nativeElement.querySelector('canvas') as HTMLCanvasElement | null;
    if (refCanvas) {
      refCanvas.width = 8;
      refCanvas.height = 8;
      vi.spyOn(refCanvas, 'getBoundingClientRect').mockReturnValue({
        left: 0, top: 0, width: 80, height: 80, right: 80, bottom: 80, x: 0, y: 0, toJSON: () => ({}),
      });
      cmp.pickColorFromRef({ clientX: 10, clientY: 10 } as MouseEvent);
    }

    // ---- History tab ----
    cmp.setTab('history');
    fixture.detectChanges();
    expect(cmp.historyEntriesReversed().length).toBeGreaterThan(0);
    expect(cmp.currentHistoryIndex()).toBeGreaterThanOrEqual(0);
    expect(cmp.formatHistoryTime(Date.now())).toBeTruthy();
    i18n.setLanguage('es');
    expect(cmp.formatHistoryTime(Date.now())).toBeTruthy();

    fixture.destroy();
  });
});
