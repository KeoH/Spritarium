// @vitest-environment jsdom
import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPixel, hexToRgba, setPixel } from '../utils/pixel-algorithms';
import { AutosaveService } from './autosave.service';
import { EditorStoreService } from './editor-store.service';
import { FileIoService } from './file-io.service';
import { GlobalLibraryService } from './global-library.service';
import { RecentProjectsService } from './recent-projects.service';

describe('EditorStoreService Phase 2A Integration', () => {
  let injector: EnvironmentInjector;
  let store: EditorStoreService;

  beforeEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    injector = createEnvironmentInjector(
      [
        { provide: FileIoService, useFactory: () => new FileIoService() },
        { provide: RecentProjectsService, useFactory: () => new RecentProjectsService() },
        { provide: AutosaveService, useFactory: () => new AutosaveService() },
        { provide: GlobalLibraryService, useFactory: () => new GlobalLibraryService() },
        { provide: EditorStoreService, useFactory: () => new EditorStoreService() },
      ],
      null as unknown as EnvironmentInjector
    );
    store = injector.get(EditorStoreService);
  });

  afterEach(() => {
    injector.destroy();
    vi.useRealTimers();
  });

  it('tracks labeled history up to 100 steps and jumps backward/forward via jumpToHistory', () => {
    store.newProject('History_Test', 8, 8);
    expect(store.historyEntries()).toHaveLength(1);
    expect(store.historyEntries()[0].current).toBe(true);

    store.addLayer('Capa A');
    store.addLayer('Capa B');
    store.addFrame(false);

    const entries = store.historyEntries();
    expect(entries).toHaveLength(4);
    expect(entries.map((e) => e.index)).toEqual([0, 1, 2, 3]);
    expect(entries[3].current).toBe(true);
    expect(store.project().layers).toHaveLength(3);
    expect(store.activeFrames()).toHaveLength(2);

    // Jump back to index 1 (after Capa A, before Capa B and Frame 2)
    store.jumpToHistory(1);
    expect(store.historyEntries()[1].current).toBe(true);
    expect(store.project().layers).toHaveLength(2);
    expect(store.activeFrames()).toHaveLength(1);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);

    // Jump forward to index 3 (all restored)
    store.jumpToHistory(3);
    expect(store.historyEntries()[3].current).toBe(true);
    expect(store.project().layers).toHaveLength(3);
    expect(store.activeFrames()).toHaveLength(2);

    // Verify 100-step cap
    for (let i = 0; i < 110; i++) {
      store.pushUndoSnapshot(`Paso ${i}`);
    }
    expect(store.historyEntries().length).toBe(101); // 100 undo + 1 current
  });

  it('supports masked selections, custom brush capture, RotSprite rotation, and tiled/color modes', () => {
    store.newProject('Selection_Test', 8, 8);
    const target = store.getActiveEditableBuffer()!;
    const red = hexToRgba('#ff0000');
    const blue = hexToRgba('#0000ff');

    // Paint a 2x2 block at (2,2)-(3,3) where top-left is red and rest blue
    setPixel(target.buffer, 8, 8, 2, 2, red);
    setPixel(target.buffer, 8, 8, 3, 2, blue);
    setPixel(target.buffer, 8, 8, 2, 3, blue);
    setPixel(target.buffer, 8, 8, 3, 3, blue);

    // Select only (2,2) and (3,3) via diagonal mask inside rect (2,2,2,2)
    const mask = new Uint8Array(8 * 8);
    mask[2 * 8 + 2] = 1;
    mask[3 * 8 + 3] = 1;
    store.setSelectionFromMask({ x: 2, y: 2, w: 2, h: 2 }, mask);
    expect(store.selectionMask()).not.toBeNull();

    // Copy respects mask
    store.copySelection();
    // Delete respects mask: only masked pixels cleared, (3,2) and (2,3) remain intact
    store.deleteSelection();
    expect(getPixel(target.buffer, 8, 8, 2, 2)?.a).toBe(0);
    expect(getPixel(target.buffer, 8, 8, 3, 3)?.a).toBe(0);
    expect(getPixel(target.buffer, 8, 8, 3, 2)).toEqual(blue);
    expect(getPixel(target.buffer, 8, 8, 2, 3)).toEqual(blue);

    // Paste restores only the 2 masked pixels as floating selection
    store.pasteClipboard();
    const fl = store.floatingSelection()!;
    expect(fl).not.toBeNull();
    expect(getPixel(fl.pixels, fl.width, fl.height, 0, 0)).toEqual(red);
    expect(getPixel(fl.pixels, fl.width, fl.height, 1, 0)?.a).toBe(0);
    expect(getPixel(fl.pixels, fl.width, fl.height, 1, 1)).toEqual(blue);

    // Capture custom brush from floating selection switches activeTool to custom-brush
    const brush = store.captureCustomBrushFromSelection('Mi_Pincel');
    expect(brush).not.toBeNull();
    expect(store.customBrush()?.name).toBe('Mi_Pincel');
    expect(store.activeTool()).toBe('custom-brush');

    // Clear selection clears selectionMask as well
    store.clearSelection();
    expect(store.selectionRect()).toBeNull();
    expect(store.selectionMask()).toBeNull();

    // RotSprite 90-degree rotation lifts active layer opaque bounds and rotates cleanly
    store.newProject('Rot_Test', 8, 8);
    const rotBuf = store.getActiveEditableBuffer()!;
    // Draw a 3x1 horizontal red bar at y=3, x=2..4
    setPixel(rotBuf.buffer, 8, 8, 2, 3, red);
    setPixel(rotBuf.buffer, 8, 8, 3, 3, red);
    setPixel(rotBuf.buffer, 8, 8, 4, 3, red);

    expect(store.rotateSelectionRotSprite(90)).toBe(true);
    const rotatedFl = store.floatingSelection()!;
    expect(rotatedFl.width).toBe(1);
    expect(rotatedFl.height).toBe(3);

    // Tiled & Color modes
    store.setTiledMode('both');
    expect(store.project().tiledMode).toBe('both');
    store.setColorMode('indexed');
    expect(store.project().colorMode).toBe('indexed');
  });

  it('recolors all frames and animated component frames in indexed mode and supports palette operations', () => {
    store.loadDemoProject();
    const proj = store.project();
    const oldHex = '#38b764'; // slime body main green
    const oldIdx = proj.palette.indexOf(oldHex);
    expect(oldIdx).toBeGreaterThanOrEqual(0);

    // Also paint oldHex onto animated component Destello frame 1
    const destello = proj.components.find((c) => c.name === 'Destello')!;
    setPixel(destello.frames![1].pixels, destello.width, destello.height, 0, 0, hexToRgba(oldHex));

    store.setColorMode('indexed');
    store.primaryColor.set(oldHex);
    store.replacePaletteColor(oldIdx, '#ff00aa');

    const newRgba = hexToRgba('#ff00aa');
    expect(store.project().palette[oldIdx]).toBe('#ff00aa');
    expect(store.primaryColor()).toBe('#ff00aa');

    // Verify recolor happened in frame cels AND animated component frame 1
    const bodyLayerId = store.project().layers[1].id;
    const frame0Body = store.activeFrames()[0].cels[bodyLayerId];
    let foundRecolored = false;
    for (let i = 0; i < frame0Body.length; i += 4) {
      if (
        frame0Body[i] === newRgba.r &&
        frame0Body[i + 1] === newRgba.g &&
        frame0Body[i + 2] === newRgba.b &&
        frame0Body[i + 3] === 255
      ) {
        foundRecolored = true;
        break;
      }
    }
    expect(foundRecolored).toBe(true);

    const updatedDestello = store.project().components.find((c) => c.name === 'Destello')!;
    expect(getPixel(updatedDestello.frames![1].pixels, updatedDestello.width, updatedDestello.height, 0, 0)).toEqual(
      newRgba
    );

    // Undo reverts indexed recolor
    store.undo();
    expect(store.project().palette[oldIdx]).toBe(oldHex);

    // Palette reorder, import, and hue-shifted ramp
    const first = store.project().palette[0];
    const second = store.project().palette[1];
    store.reorderPaletteColor(0, 1);
    expect(store.project().palette[0]).toBe(second);
    expect(store.project().palette[1]).toBe(first);

    const beforeLen = store.project().palette.length;
    store.importPaletteColors(['#123456', '#abcdef'], false);
    expect(store.project().palette.length).toBe(beforeLen + 2);

    const ramp = store.addHueShiftedRamp('#4488cc', 2, 2);
    expect(ramp).toHaveLength(5);
  });

  it('manages groups, blend modes, clipping masks, metadata layers, drag reorder, and advanced compositing', () => {
    store.newProject('Layers_Test', 4, 4);
    const baseLayerId = store.project().layers[0].id;
    store.addLayer('Top');
    const topLayerId = store.activeLayerId();
    const group = store.addGroupLayer('Personaje');
    const meta = store.addMetadataLayer('Hitboxes');

    // Group & metadata layers report locked editable buffer
    store.selectLayer(meta.id);
    expect(store.getActiveEditableBuffer()?.locked).toBe(true);
    store.selectLayer(group.id);
    expect(store.getActiveEditableBuffer()?.locked).toBe(true);

    // Parenting + cycle guard + hidden ancestor locks child
    store.setLayerParent(topLayerId, group.id);
    expect(store.project().layers.find((l) => l.id === topLayerId)?.parentId).toBe(group.id);
    store.updateLayer(group.id, { visible: false });
    store.selectLayer(topLayerId);
    expect(store.getActiveEditableBuffer()?.locked).toBe(true);
    store.updateLayer(group.id, { visible: true });
    expect(store.getActiveEditableBuffer()?.locked).toBe(false);

    // Collapse toggle
    store.toggleLayerCollapsed(group.id);
    expect(store.project().layers.find((l) => l.id === group.id)?.collapsed).toBe(true);

    // Blend mode & clipping mask
    store.setLayerBlendMode(topLayerId, 'multiply');
    store.toggleLayerClippingMask(topLayerId);
    const topLayer = store.project().layers.find((l) => l.id === topLayerId)!;
    expect(topLayer.blendMode).toBe('multiply');
    expect(topLayer.clippingMask).toBe(true);

    // Reorder by top index (layersTopFirst[0] moved to layersTopFirst[1])
    const beforeTopOrder = store.layersTopFirst().map((l) => l.id);
    store.reorderLayerByTopIndex(0, 1);
    const afterTopOrder = store.layersTopFirst().map((l) => l.id);
    expect(afterTopOrder[0]).toBe(beforeTopOrder[1]);
    expect(afterTopOrder[1]).toBe(beforeTopOrder[0]);

    // Composite frame via advanced engine
    setPixel(store.activeFrames()[0].cels[baseLayerId], 4, 4, 0, 0, { r: 200, g: 100, b: 50, a: 255 });
    const composed = store.compositeProjectFrame(0);
    expect(getPixel(composed, 4, 4, 0, 0)).toEqual({ r: 200, g: 100, b: 50, a: 255 });
  });

  it('syncs linked cels across frames and executes batch timeline operations', () => {
    store.newProject('Timeline_Test', 4, 4);
    const layerId = store.project().layers[0].id;
    store.addFrame(false);
    store.addFrame(false);
    expect(store.activeFrames()).toHaveLength(3);

    // Paint pixel on frame 0 and link frames [0, 1, 2]
    const green = hexToRgba('#00ff00');
    setPixel(store.activeFrames()[0].cels[layerId], 4, 4, 1, 1, green);
    const linkId = store.linkCels(layerId, [0, 1, 2]);
    expect(linkId).not.toBeNull();
    expect(getPixel(store.activeFrames()[1].cels[layerId], 4, 4, 1, 1)).toEqual(green);
    expect(getPixel(store.activeFrames()[2].cels[layerId], 4, 4, 1, 1)).toEqual(green);

    // Modify frame 1 and syncLinkedCel -> updates frame 0 and 2
    const white = hexToRgba('#ffffff');
    setPixel(store.activeFrames()[1].cels[layerId], 4, 4, 2, 2, white);
    store.syncLinkedCel(layerId, 1);
    expect(getPixel(store.activeFrames()[0].cels[layerId], 4, 4, 2, 2)).toEqual(white);
    expect(getPixel(store.activeFrames()[2].cels[layerId], 4, 4, 2, 2)).toEqual(white);

    // Unlink frame 2 -> clearing frame 0 does NOT clear frame 2
    store.unlinkCel(layerId, 2);
    store.clearCel(0, layerId);
    expect(getPixel(store.activeFrames()[1].cels[layerId], 4, 4, 2, 2)?.a).toBe(0);
    expect(getPixel(store.activeFrames()[2].cels[layerId], 4, 4, 2, 2)).toEqual(white);

    // Batch timeline ops: durations, reverse, duplicate range, reorder, clearCelRange
    store.setFrameDuration(0, 100);
    store.setFrameDuration(1, 200);
    store.setFrameDuration(2, 300);
    store.scaleFrameDurations(0, 2, 0.5);
    expect(store.activeFrames().map((f) => f.durationMs)).toEqual([50, 100, 150]);

    const idsBeforeReverse = store.activeFrames().map((f) => f.id);
    store.reverseFrameRange(0, 2);
    expect(store.activeFrames().map((f) => f.id)).toEqual([...idsBeforeReverse].reverse());

    store.duplicateFrameRange(0, 1);
    expect(store.activeFrames()).toHaveLength(5);

    const movedId = store.activeFrames()[0].id;
    store.reorderFrame(0, 3);
    expect(store.activeFrames()[3].id).toBe(movedId);

    store.clearCelRange(layerId, 0, 4);
    for (const f of store.activeFrames()) {
      expect(getPixel(f.cels[layerId], 4, 4, 2, 2)?.a).toBe(0);
    }
  });

  it('supports animated component frames and global component library round-trip', async () => {
    store.newProject('Comp_Test', 16, 16);
    const comp = store.createBlankComponent('Spark', 4, 4);
    expect(store.editingComponentId()).toBe(comp.id);
    expect(store.editingComponentFrameIndex()).toBe(0);

    // Paint frame 0 red
    const red = hexToRgba('#ff0000');
    const buf0 = store.getActiveEditableBuffer()!;
    setPixel(buf0.buffer, 4, 4, 0, 0, red);
    store.syncComponentMasterPreview(comp.id);
    expect(getPixel(comp.pixels, 4, 4, 0, 0)).toEqual(red);

    // Add frame 1 and paint green
    const frame1 = store.addComponentFrame(comp.id, false);
    expect(frame1).not.toBeNull();
    expect(store.editingComponentFrameIndex()).toBe(1);
    const green = hexToRgba('#00ff00');
    const buf1 = store.getActiveEditableBuffer()!;
    setPixel(buf1.buffer, 4, 4, 1, 1, green);
    store.setComponentFrameDuration(comp.id, 1, 240);

    store.updateComponentMeta(comp.id, {
      name: 'Spark_Anim',
      folder: 'FX',
      tags: ['glow', 'loop'],
    });

    // Save to global library, delete local, re-import from global library
    const saved = await store.saveComponentToGlobalLibrary(comp.id);
    expect(saved).not.toBeNull();
    expect(store.globalLibraryItems().length).toBe(1);

    const loaded = await store.loadGlobalLibrary();
    expect(loaded.length).toBe(1);

    const imported = await store.importComponentFromGlobalLibrary(saved!.id);
    expect(imported).not.toBeNull();
    expect(imported!.name).toBe('Spark_Anim');
    expect(imported!.folder).toBe('FX');
    expect(imported!.tags).toEqual(['glow', 'loop']);
    expect(imported!.frames).toHaveLength(2);
    expect(getPixel(imported!.frames![0].pixels, 4, 4, 0, 0)).toEqual(red);
    expect(getPixel(imported!.frames![1].pixels, 4, 4, 1, 1)).toEqual(green);
    expect(imported!.frames![1].durationMs).toBe(240);

    // Delete frame 1 on original component & remove from global library
    store.deleteComponentFrame(comp.id, 1);
    expect(store.project().components.find((c) => c.id === comp.id)?.frames).toHaveLength(1);
    await store.deleteFromGlobalLibrary(saved!.id);
    expect(store.globalLibraryItems()).toHaveLength(0);

    // Ensure service injection matches
    expect(injector.get(GlobalLibraryService).items()).toHaveLength(0);
  });

  it('handles game pipeline metadata CRUD (pivot, hitboxes, hurtboxes, sockets, 9-slice) with undo', () => {
    store.newProject('Meta_Test', 32, 32);

    store.setProjectPivot({ x: 15.6, y: 30.2 });
    expect(store.project().pivot).toEqual({ x: 16, y: 30 });

    const hb = store.addMetadataBox('hitbox', { name: 'Sword', x: 10, y: 8, w: 6, h: 4 });
    expect(hb).not.toBeNull();
    expect(store.activeFrame().hitboxes).toHaveLength(1);
    store.updateMetadataBox('hitbox', hb!.id, { w: 12 });
    expect(store.activeFrame().hitboxes![0].w).toBe(12);

    const hurt = store.addMetadataBox('hurtbox', { name: 'Body', x: 6, y: 12, w: 10, h: 12 });
    expect(store.activeFrame().hurtboxes).toHaveLength(1);

    const sock = store.addSocket({ name: 'Hand', x: 18, y: 14 });
    expect(store.activeFrame().sockets).toHaveLength(1);
    store.updateSocket(sock!.id, { x: 20 });
    expect(store.activeFrame().sockets![0].x).toBe(20);

    const slice = store.addNineSlice({
      name: 'Dialog',
      x: 0,
      y: 0,
      w: 32,
      h: 32,
      left: 4,
      right: 4,
      top: 4,
      bottom: 4,
    });
    expect(store.project().slices).toHaveLength(1);
    store.updateNineSlice(slice.id, { left: 6 });
    expect(store.project().slices![0].left).toBe(6);

    // Delete & verify undo restores
    store.deleteMetadataBox('hitbox', hb!.id);
    expect(store.activeFrame().hitboxes).toHaveLength(0);
    store.undo();
    expect(store.activeFrame().hitboxes).toHaveLength(1);

    store.deleteMetadataBox('hurtbox', hurt!.id);
    store.deleteSocket(sock!.id);
    store.deleteNineSlice(slice.id);
    expect(store.activeFrame().hurtboxes).toHaveLength(0);
    expect(store.activeFrame().sockets).toHaveLength(0);
    expect(store.project().slices).toHaveLength(0);
  });

  it('schedules autosave on dirty edits, recovers crashed sessions, and clears on save/close', async () => {
    vi.useFakeTimers();
    const autosave = injector.get(AutosaveService);
    const fileIo = injector.get(FileIoService);
    const saveSpy = vi
      .spyOn(fileIo, 'saveProjectFile')
      .mockResolvedValue({ saved: true, filePath: '/tmp/recovered.spritarium.json' });

    store.newProject('Autosave_Hero', 16, 16);
    store.addLayer('Capa_Extra');

    // Advance past debounce timer (2000ms) so autosave writes recovery snapshot
    await vi.advanceTimersByTimeAsync(2500);
    const meta = await autosave.getRecoveryMeta();
    expect(meta).not.toBeNull();
    expect(meta!.projectName).toBe('Autosave_Hero');

    // Check pending recovery and restore into store
    vi.useRealTimers();
    await store.checkPendingRecovery();
    expect(store.pendingRecovery()?.projectName).toBe('Autosave_Hero');

    const restored = await store.restoreAutosaveRecovery();
    expect(restored).toBe(true);
    expect(store.project().name).toBe('Autosave_Hero');
    expect(store.project().layers).toHaveLength(2);
    expect(store.hasUnsavedChanges()).toBe(true);
    expect(store.pendingRecovery()).toBeNull();

    // Explicit save clears autosave recovery
    expect(await store.saveCurrentProject(false)).toBe(true);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(await autosave.hasRecovery()).toBe(false);

    // Dismissing pending recovery clears it
    await autosave.saveRecovery({
      projectName: 'Draft',
      width: 8,
      height: 8,
      filePath: null,
      savedAt: Date.now(),
      serializedProject: fileIo.serializeProject(store.project()),
    });
    await store.checkPendingRecovery();
    expect(store.pendingRecovery()).not.toBeNull();
    await store.dismissAutosaveRecovery();
    expect(store.pendingRecovery()).toBeNull();
    expect(await autosave.hasRecovery()).toBe(false);
  });

  it('exposes floating reference & panel layout signals cleanly', () => {
    expect(store.floatingReferenceId()).toBeNull();
    expect(store.rightDockWidth()).toBe(308);
    expect(store.rightDockCollapsed()).toBe(false);
    expect(store.timelineHeight()).toBe(228);
    expect(store.timelineCollapsed()).toBe(false);

    store.newProject('Ref_Test', 8, 8);
    store.addReference('Ref1', 'data:image/png;base64,', 8, 8);
    const refId = store.project().references[0].id;
    store.floatingReferenceId.set(refId);
    store.deleteReference(refId);
    expect(store.floatingReferenceId()).toBeNull();
  });

  it('handles openProjectViaDialog and openRecentProject flows', async () => {
    const fileIo = injector.get(FileIoService);
    const recents = injector.get(RecentProjectsService);

    // openProjectViaDialog cancelled
    vi.spyOn(fileIo, 'openProjectFile').mockResolvedValueOnce(null);
    expect(await store.openProjectViaDialog()).toBe(false);

    // openProjectViaDialog throws
    vi.spyOn(fileIo, 'openProjectFile').mockRejectedValueOnce(new Error('boom'));
    expect(await store.openProjectViaDialog()).toBe(false);

    // openProjectViaDialog succeeds
    store.newProject('Opened_Proj', 16, 16);
    const proj = store.project();
    store.closeProjectToWelcome();
    vi.spyOn(fileIo, 'openProjectFile').mockResolvedValueOnce({
      project: proj,
      filePath: '/tmp/opened.spritarium.json',
    });
    expect(await store.openProjectViaDialog()).toBe(true);
    expect(store.project().name).toBe('Opened_Proj');
    expect(store.currentFilePath()).toBe('/tmp/opened.spritarium.json');

    // openRecentProject: missing local snapshot
    const missingRes = await store.openRecentProject({
      key: 'local:missing',
      projectId: 'missing',
      name: 'Missing',
      width: 8,
      height: 8,
      frameCount: 1,
      lastOpenedAt: Date.now(),
      hasLocalSnapshot: false,
    });
    expect(missingRes.ok).toBe(false);
    expect(missingRes.error).toContain('Missing');

    // openRecentProject: invalid snapshot JSON
    vi.spyOn(recents, 'loadSnapshot').mockResolvedValueOnce('not-json');
    const badRes = await store.openRecentProject({
      key: 'local:bad',
      projectId: 'bad',
      name: 'Bad',
      width: 8,
      height: 8,
      frameCount: 1,
      lastOpenedAt: Date.now(),
      hasLocalSnapshot: true,
    });
    expect(badRes.ok).toBe(false);

    // openRecentProject: valid snapshot
    vi.spyOn(recents, 'loadSnapshot').mockResolvedValueOnce(fileIo.serializeProject(proj));
    const okRes = await store.openRecentProject({
      key: 'local:ok',
      projectId: proj.id,
      name: proj.name,
      width: 16,
      height: 16,
      frameCount: 1,
      lastOpenedAt: Date.now(),
      hasLocalSnapshot: true,
    });
    expect(okRes.ok).toBe(true);
    expect(store.project().name).toBe('Opened_Proj');
  });

  it('covers onion skin toggle, color palette helpers, and layer lifecycle (duplicate/delete/move/mergeLayerDown)', () => {
    store.newProject('Layer_Ops', 8, 8);
    expect(store.onionSkin().enabled).toBe(false);
    store.toggleOnionSkin();
    expect(store.onionSkin().enabled).toBe(true);
    store.toggleOnionSkin();
    expect(store.onionSkin().enabled).toBe(false);

    // Colors & palette
    store.primaryColor.set('#112233');
    store.secondaryColor.set('#aabbcc');
    store.swapColors();
    expect(store.primaryColor()).toBe('#aabbcc');
    expect(store.secondaryColor()).toBe('#112233');

    store.setPaletteColors(['#ff0000', '#00ff00']);
    expect(store.project().palette).toEqual(['#ff0000', '#00ff00']);
    store.addColorToPalette('#FF0000'); // duplicate ignored
    expect(store.project().palette).toHaveLength(2);
    store.addColorToPalette('#0000ff');
    expect(store.project().palette).toEqual(['#ff0000', '#00ff00', '#0000ff']);
    store.removeColorFromPalette('#00ff00');
    expect(store.project().palette).toEqual(['#ff0000', '#0000ff']);

    // Cannot delete the last remaining layer
    const l0 = store.project().layers[0].id;
    store.deleteLayer(l0);
    expect(store.project().layers).toHaveLength(1);

    // Paint pixel on layer 0, duplicate it, move, mergeLayerDown
    const red = hexToRgba('#ff0000');
    const green = hexToRgba('#00ff00');
    setPixel(store.activeFrames()[0].cels[l0], 8, 8, 0, 0, red);
    store.duplicateLayer(l0);
    expect(store.project().layers).toHaveLength(2);
    const lCopy = store.activeLayerId();
    expect(getPixel(store.activeFrames()[0].cels[lCopy], 8, 8, 0, 0)).toEqual(red);

    // Also attach a component instance on lCopy so mergeLayerDown bakes it
    const comp = store.createBlankComponent('Badge', 2, 2);
    setPixel(comp.pixels, 2, 2, 0, 0, green);
    store.exitComponentEditMode();
    store.selectLayer(lCopy);
    store.instantiateComponent(comp.id, false);
    const instId = store.selectedInstanceId()!;
    store.updateInstance(instId, { x: 2, y: 2 }, false);
    store.updateInstance(instId, { x: 3, y: 3 }, true);
    expect(store.countComponentInstances(comp.id)).toBe(1);

    // moveLayer down and back up
    store.moveLayer(lCopy, 'up'); // already at top -> no-op
    store.moveLayer(lCopy, 'down');
    expect(store.project().layers[0].id).toBe(lCopy);
    store.moveLayer(lCopy, 'down'); // already at bottom -> no-op
    store.moveLayer(lCopy, 'up');
    expect(store.project().layers[1].id).toBe(lCopy);

    // mergeLayerDown guards for bottom layer and non-pixel layer
    store.mergeLayerDown(l0);
    expect(store.project().layers).toHaveLength(2);
    const grp = store.addGroupLayer('G');
    store.mergeLayerDown(grp.id);
    expect(store.project().layers).toHaveLength(3);
    store.deleteLayer(grp.id);

    // Actual mergeLayerDown of lCopy into l0
    store.mergeLayerDown(lCopy);
    expect(store.project().layers).toHaveLength(1);
    expect(store.activeLayerId()).toBe(l0);
    expect(getPixel(store.activeFrames()[0].cels[l0], 8, 8, 3, 3)).toEqual(green);
    expect(store.activeFrames()[0].instances).toHaveLength(0);
  });

  it('covers frame navigation, deletion, move, duration, independent animations, and RAF playback modes', () => {
    store.newProject('Play_Test', 8, 8);
    // Cannot delete last frame or last animation
    store.deleteFrame(0);
    expect(store.activeFrames()).toHaveLength(1);
    expect(store.deleteAnimation(store.activeAnimationId())).toBe(false);

    store.addFrame(false);
    store.addFrame(false);
    expect(store.activeFrames()).toHaveLength(3);

    store.applyDurationToAllFrames(100);
    expect(store.activeFrames().map((f) => f.durationMs)).toEqual([100, 100, 100]);

    const id0 = store.activeFrames()[0].id;
    store.moveFrame(0, 'right');
    expect(store.activeFrames()[1].id).toBe(id0);
    store.moveFrame(1, 'left');
    expect(store.activeFrames()[0].id).toBe(id0);

    store.selectFrame(99);
    expect(store.activeFrameIndex()).toBe(2);
    store.selectFrame(-5);
    expect(store.activeFrameIndex()).toBe(0);

    store.stepFrame(1);
    expect(store.activeFrameIndex()).toBe(1);
    store.stepFrame(-2);
    expect(store.activeFrameIndex()).toBe(2);

    // Playback with mocked requestAnimationFrame & performance.now
    let now = 0;
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);

    const stepRaf = (ms: number) => {
      now += ms;
      const cb = callbacks.shift()!;
      cb(now);
    };

    // Forward mode
    store.setPlaybackMode('forward');
    store.selectFrame(0);
    store.togglePlayback();
    expect(store.isPlaying()).toBe(true);
    stepRaf(120);
    expect(store.activeFrameIndex()).toBe(1);
    stepRaf(120);
    expect(store.activeFrameIndex()).toBe(2);
    stepRaf(120);
    expect(store.activeFrameIndex()).toBe(0);

    // Reverse mode
    store.setPlaybackMode('reverse');
    stepRaf(120);
    expect(store.activeFrameIndex()).toBe(2);
    stepRaf(120);
    expect(store.activeFrameIndex()).toBe(1);

    // Ping-pong mode
    store.setPlaybackMode('pingpong');
    store.selectFrame(1);
    stepRaf(120);
    expect(store.activeFrameIndex()).toBe(2);
    stepRaf(120);
    expect(store.activeFrameIndex()).toBe(1);
    stepRaf(120);
    expect(store.activeFrameIndex()).toBe(0);
    stepRaf(120);
    expect(store.activeFrameIndex()).toBe(1);

    store.togglePlayback();
    expect(store.isPlaying()).toBe(false);

    store.deleteFrame(1);
    expect(store.activeFrames()).toHaveLength(2);
  });

  it('supports animation clip CRUD, linked cel remapping on duplicate/transfer, cross-animation layer/palette ops, and undo/redo', () => {
    store.newProject('Clips_Test', 8, 8);
    const baseLayerId = store.project().layers[0].id;
    const idleId = store.activeAnimationId();
    const red = hexToRgba('#ff0000');
    const blue = hexToRgba('#0000ff');

    // Paint frame 0 of Idle and link with frame 1
    store.addFrame(false);
    setPixel(store.activeFrames()[0].cels[baseLayerId], 8, 8, 1, 1, red);
    const origLinkId = store.linkCels(baseLayerId, [0, 1])!;
    expect(origLinkId).toBeTruthy();

    // Create a second animation by copying current frame
    const jump = store.addAnimation({
      name: 'Jump',
      color: '#ffb347',
      playbackMode: 'pingpong',
      duplicateCurrentFrame: true,
    });
    expect(store.project().animations).toHaveLength(2);
    expect(store.activeAnimationId()).toBe(jump.id);
    expect(store.playbackMode()).toBe('pingpong');
    expect(getPixel(store.activeFrames()[0].cels[baseLayerId], 8, 8, 1, 1)).toEqual(red);

    // Update animation metadata
    expect(store.updateAnimation(jump.id, { name: 'Leap', color: '#5c9dff', playbackMode: 'reverse' })).toBe(true);
    expect(store.activeAnimation().name).toBe('Leap');
    expect(store.playbackMode()).toBe('reverse');

    // Duplicate Idle -> cloned frames stay linked internally with a NEW linkId
    const idleCopy = store.duplicateAnimation(idleId)!;
    expect(store.project().animations).toHaveLength(3);
    const copyLink0 = idleCopy.frames[0].celLinks?.[baseLayerId];
    const copyLink1 = idleCopy.frames[1].celLinks?.[baseLayerId];
    expect(copyLink0).toBeTruthy();
    expect(copyLink0).toBe(copyLink1);
    expect(copyLink0).not.toBe(origLinkId);

    // Editing copy does NOT modify original Idle
    setPixel(idleCopy.frames[0].cels[baseLayerId], 8, 8, 2, 2, blue);
    store.syncLinkedCel(baseLayerId, 0);
    expect(getPixel(idleCopy.frames[1].cels[baseLayerId], 8, 8, 2, 2)).toEqual(blue);
    expect(getPixel(store.project().animations[0].frames[0].cels[baseLayerId], 8, 8, 2, 2)?.a).toBe(0);

    // Reorder animations
    const beforeIds = store.project().animations.map((a) => a.id);
    store.reorderAnimation(0, 2);
    expect(store.project().animations[2].id).toBe(beforeIds[0]);

    // Transfer frames: refuse moving all frames out of source
    store.selectAnimation(jump.id);
    expect(store.transferFramesToAnimation(0, 0, idleId, true)).toBe(false);
    // Copy works
    expect(store.transferFramesToAnimation(0, 0, idleId, false)).toBe(true);
    const idleAfterCopy = store.project().animations.find((a) => a.id === idleId)!;
    expect(idleAfterCopy.frames).toHaveLength(3);

    // Project-wide addLayer propagates to every animation
    store.addLayer('FX');
    const fxId = store.activeLayerId();
    for (const anim of store.project().animations) {
      for (const f of anim.frames) {
        expect(f.cels[fxId]).toBeInstanceOf(Uint8ClampedArray);
      }
    }

    // Delete animation & undo restores it and activeAnimationId
    expect(store.deleteAnimation(jump.id)).toBe(true);
    expect(store.project().animations.some((a) => a.id === jump.id)).toBe(false);
    store.undo();
    expect(store.project().animations.some((a) => a.id === jump.id)).toBe(true);
    expect(store.activeAnimationId()).toBe(jump.id);
  });

  it('covers liftSelection, flipSelection, component CRUD, rasterizeInstance, and reference snapshot', () => {
    store.newProject('Comp_Ops', 8, 8);
    const layerId = store.activeLayerId();
    const red = hexToRgba('#ff0000');
    const blue = hexToRgba('#0000ff');

    // Empty layer cannot create component
    expect(store.createComponentFromSelectionOrLayer('Empty')).toBeNull();

    setPixel(store.activeFrames()[0].cels[layerId], 8, 8, 0, 0, red);
    setPixel(store.activeFrames()[0].cels[layerId], 8, 8, 1, 0, blue);

    // Flip whole layer horizontally and vertically
    store.flipSelection('h');
    expect(getPixel(store.activeFrames()[0].cels[layerId], 8, 8, 7, 0)).toEqual(red);
    expect(getPixel(store.activeFrames()[0].cels[layerId], 8, 8, 6, 0)).toEqual(blue);
    store.flipSelection('v');
    expect(getPixel(store.activeFrames()[0].cels[layerId], 8, 8, 7, 7)).toEqual(red);
    // Flip back to top-left
    store.flipSelection('h');
    store.flipSelection('v');

    // Lift rectangular selection & flip floating selection
    store.selectionRect.set({ x: 0, y: 0, w: 2, h: 1 });
    expect(store.liftSelection()).toBe(true);
    expect(store.floatingSelection()).not.toBeNull();
    store.flipSelection('h');
    expect(getPixel(store.floatingSelection()!.pixels, 2, 1, 0, 0)).toEqual(blue);
    store.flipSelection('v');

    // Create component from floating selection
    const comp = store.createComponentFromSelectionOrLayer('Pair')!;
    expect(comp.name).toBe('Pair');
    expect(comp.width).toBe(2);
    expect(comp.height).toBe(1);

    // Also create component from full layer bounds (no selection)
    store.commitFloatingSelection(true);
    const compFromLayer = store.createComponentFromSelectionOrLayer('FullLayer')!;
    expect(compFromLayer.width).toBe(2);

    // Rename, enter edit mode, selectComponentFrame, exit
    store.renameComponent(comp.id, 'Pair_Renamed');
    expect(store.project().components.find((c) => c.id === comp.id)?.name).toBe('Pair_Renamed');
    store.enterComponentEditMode(comp.id);
    store.addComponentFrame(comp.id, true);
    store.selectComponentFrame(0);
    expect(store.editingComponentFrameIndex()).toBe(0);
    store.selectComponentFrame(1);
    expect(store.editingComponentFrameIndex()).toBe(1);

    // Instantiate on all frames (exits edit mode automatically)
    store.addFrame(false);
    store.instantiateComponent(comp.id, true);
    expect(store.editingComponentId()).toBeNull();
    expect(store.countComponentInstances(comp.id)).toBe(2);

    // Rasterize instance on frame 1
    store.selectFrame(1);
    const instId = store.activeFrame().instances[0].id;
    store.rasterizeInstance(instId);
    expect(store.activeFrame().instances).toHaveLength(0);
    expect(store.countComponentInstances(comp.id)).toBe(1);

    // Delete instance & delete component while editing
    store.selectFrame(0);
    store.deleteInstance(store.activeFrame().instances[0].id);
    expect(store.countComponentInstances(comp.id)).toBe(0);
    store.enterComponentEditMode(comp.id);
    store.deleteComponent(comp.id);
    expect(store.editingComponentId()).toBeNull();
    expect(store.project().components.some((c) => c.id === comp.id)).toBe(false);

    // Reference snapshot + updateReference
    const origImageData = globalThis.ImageData;
    class FakeImageData {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number
      ) {}
    }
    globalThis.ImageData = FakeImageData as unknown as typeof ImageData;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      putImageData: vi.fn(),
      drawImage: vi.fn(),
      imageSmoothingEnabled: false,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,SNAP');

    try {
      store.snapshotCurrentFrameAsReference();
      expect(store.project().references).toHaveLength(1);
      const refId = store.project().references[0].id;
      store.updateReference(refId, { opacity: 0.75, flipX: true });
      expect(store.project().references[0].opacity).toBe(0.75);
      expect(store.project().references[0].flipX).toBe(true);
    } finally {
      globalThis.ImageData = origImageData;
      vi.restoreAllMocks();
    }
  });
});
