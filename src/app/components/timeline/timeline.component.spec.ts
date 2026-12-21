// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nService } from '../../core/i18n/i18n.service';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { setPixel } from '../../core/utils/pixel-algorithms';
import { TimelineComponent } from './timeline.component';

describe('TimelineComponent', () => {
  let store: EditorStoreService;
  let i18n: I18nService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    store = TestBed.inject(EditorStoreService);
    i18n = TestBed.inject(I18nService);
    store.newProject('Timeline_UI', 8, 8);
    store.addFrame(false);
    store.addFrame(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('handles playback, duration, onion skin controls, animation clips, range selection, batch transfer, drag reorder, thumbnails, and cels', () => {
    const fixture = TestBed.createComponent(TimelineComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    // Playback & duration (per active animation)
    cmp.onPlaybackMode('pingpong');
    expect(store.playbackMode()).toBe('pingpong');
    cmp.onDurationChange(200);
    expect(store.activeFrame().durationMs).toBe(200);
    cmp.onDurationChange(Number.NaN);
    expect(store.activeFrame().durationMs).toBe(200);
    expect(cmp.currentFps()).toBe(5);

    // Thumbnails toggle (safe in jsdom without 2D canvas context)
    expect(cmp.showThumbnails()).toBe(true);
    expect(cmp.frameThumbnail(0)).toBeNull();
    cmp.toggleThumbnails();
    expect(cmp.showThumbnails()).toBe(false);

    // Onion skin
    cmp.toggleOnion();
    expect(store.onionSkin().enabled).toBe(true);
    cmp.updateOnionPrev(3);
    cmp.updateOnionNext(2);
    cmp.updateOnionOpacity(60);
    const wasInFront = store.onionSkin().inFront;
    const wasLoop = store.onionSkin().loop;
    cmp.toggleOnionInFront();
    cmp.toggleOnionLoop();
    expect(store.onionSkin().prevFrames).toBe(3);
    expect(store.onionSkin().nextFrames).toBe(2);
    expect(cmp.onionOpacityPercent()).toBe(60);
    expect(store.onionSkin().inFront).toBe(!wasInFront);
    expect(store.onionSkin().loop).toBe(!wasLoop);

    // Frame range selection & batch bar
    cmp.selectSingleFrame(0);
    expect(cmp.hasMultiRange()).toBe(false);
    cmp.onFrameHeaderClick({ shiftKey: true } as MouseEvent, 2);
    expect(cmp.hasMultiRange()).toBe(true);
    expect(cmp.isFrameInSelectedRange(1)).toBe(true);

    cmp.toggleBatchBar();
    expect(cmp.showBatchBar()).toBe(true);
    fixture.detectChanges();

    const layer = store.activeLayer();
    setPixel(store.activeFrames()[0].cels[layer.id], 8, 8, 0, 0, { r: 255, g: 0, b: 0, a: 255 });
    expect(cmp.celHasPixels(0, layer.id)).toBe(true);
    expect(cmp.celHasInstances(0, layer.id)).toBe(false);

    cmp.linkSelectedRange();
    const linkId = cmp.celLinkId(0, layer.id);
    expect(linkId).toBeTruthy();
    expect(cmp.activeCelIsLinked()).toBe(true);
    expect(cmp.celLinkColor(linkId!)).toMatch(/^#[0-9a-f]{6}$/i);

    cmp.unlinkActiveCel();
    expect(cmp.celLinkId(2, layer.id)).toBeNull();

    // Tooltips in EN and ES
    expect(cmp.frameHeaderTooltip(0)).toContain('Frame 1');
    expect(cmp.celTooltip(layer, 0, linkId)).toContain('Linked cel');
    expect(cmp.animTabTooltip(store.activeAnimation())).toContain('Double-click');
    i18n.setLanguage('es');
    expect(cmp.frameHeaderTooltip(0)).toContain('Fotograma 1');
    expect(cmp.celTooltip(layer, 0, linkId)).toContain('Celda enlazada');
    expect(cmp.animTabTooltip(store.activeAnimation())).toContain('Doble clic');

    // Batch transforms
    cmp.reverseSelectedRange();
    cmp.scaleSelectedTiming(0.5);
    cmp.duplicateSelectedRange();
    expect(store.activeFrames().length).toBeGreaterThan(3);
    cmp.clearSelectedRange();

    // Animation Clip Creator
    const idleId = store.activeAnimationId();
    cmp.toggleCreateAnimation();
    expect(cmp.animEditorMode()).toBe('create');
    cmp.animFormName = 'Run';
    cmp.animFormColor = '#5c9dff';
    cmp.animFormPlaybackMode = 'reverse';
    cmp.animFormCopyCurrentFrame = true;
    cmp.submitAnimationForm();
    expect(cmp.animEditorMode()).toBeNull();
    expect(store.project().animations).toHaveLength(2);
    const runAnim = store.activeAnimation();
    expect(runAnim.name).toBe('Run');
    expect(runAnim.playbackMode).toBe('reverse');

    // Animation Clip Editor
    cmp.openEditAnimation(runAnim);
    expect(cmp.animEditorMode()).toBe('edit');
    cmp.animFormName = 'Sprint';
    cmp.animFormPlaybackMode = 'forward';
    cmp.submitAnimationForm();
    expect(store.activeAnimation().name).toBe('Sprint');
    expect(store.activeAnimation().playbackMode).toBe('forward');

    // Drag & drop animation reorder
    const dt = { effectAllowed: '', dropEffect: '', setData: vi.fn() } as unknown as DataTransfer;
    cmp.onAnimDragStart({ dataTransfer: dt } as DragEvent, 0);
    cmp.onAnimDragOver({ preventDefault: vi.fn(), dataTransfer: dt } as unknown as DragEvent, 1);
    cmp.onAnimDragLeave(1);
    cmp.onAnimDragOver({ preventDefault: vi.fn(), dataTransfer: dt } as unknown as DragEvent, 1);
    cmp.onAnimDrop({ preventDefault: vi.fn() } as unknown as DragEvent, 1);
    cmp.onAnimDragEnd();
    expect(store.project().animations[0].id).toBe(runAnim.id);

    // Transfer frame from Idle to Sprint
    cmp.selectAnimation(idleId);
    expect(cmp.otherAnimations()).toHaveLength(1);
    expect(cmp.resolvedTransferTargetId()).toBe(runAnim.id);
    cmp.selectSingleFrame(0);
    cmp.transferSelectedRange(false);
    expect(store.project().animations.find((a) => a.id === runAnim.id)!.frames).toHaveLength(2);

    // Drag & drop frame reorder inside active animation
    cmp.onFrameDragStart({ dataTransfer: dt } as DragEvent, 0);
    cmp.onFrameDragOver({ preventDefault: vi.fn(), dataTransfer: dt } as unknown as DragEvent, 2);
    cmp.onFrameDragLeave(2);
    cmp.onFrameDragOver({ preventDefault: vi.fn(), dataTransfer: dt } as unknown as DragEvent, 2);
    cmp.onFrameDrop({ preventDefault: vi.fn() } as unknown as DragEvent, 2);
    cmp.onFrameDragEnd();

    // Cel select & context menu clear
    cmp.selectCel({ shiftKey: false } as MouseEvent, 0, layer.id);
    cmp.selectCel({ shiftKey: true } as MouseEvent, 1, layer.id);
    cmp.clearFrameRange();
    cmp.onCelContextMenu({ preventDefault: vi.fn() } as unknown as MouseEvent, 0, layer.id);

    // Delete animation
    cmp.onDeleteAnimation(runAnim.id);
    expect(store.project().animations).toHaveLength(1);

    fixture.destroy();
  });

  it('renders component-edit timeline mode cleanly', () => {
    const comp = store.createBlankComponent('Spark', 4, 4);
    const fixture = TestBed.createComponent(TimelineComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    expect(cmp.editingComp()?.id).toBe(comp.id);
    expect(cmp.editingCompFrames()).toHaveLength(1);
    expect(cmp.compFrameHasPixels(cmp.editingCompFrames()[0])).toBe(false);

    cmp.onCompDurationChange(comp.id, 250);
    expect(store.editingComponent()!.frames![0].durationMs).toBe(250);
    cmp.onCompDurationChange(comp.id, Number.NaN);
    expect(store.editingComponent()!.frames![0].durationMs).toBe(250);
    expect(cmp.compCurrentFps()).toBeGreaterThan(0);
    fixture.destroy();
  });
});
