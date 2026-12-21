// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorStoreService } from '../services/editor-store.service';
import { FileIoService } from '../services/file-io.service';
import { AgentControllerService } from './agent-controller.service';

describe('AgentControllerService', () => {
  let controller: AgentControllerService;
  let store: EditorStoreService;
  let fileIo: FileIoService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    controller = TestBed.inject(AgentControllerService);
    store = TestBed.inject(EditorStoreService);
    fileIo = TestBed.inject(FileIoService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('reports error when unknown command or no active project', async () => {
    await expect(controller.dispatch('nope.cmd', {})).rejects.toMatchObject({
      code: 'UNKNOWN_COMMAND',
    });
    await expect(controller.dispatch('draw.grid', { rows: ['.'], paletteMap: {} })).rejects.toMatchObject({
      code: 'NO_ACTIVE_PROJECT',
    });
  });

  it('manages full project lifecycle, layers, drawing, outline, frames, tags, and single-undo batch', async () => {
    const newRes = (await controller.dispatch('project.action', {
      action: 'new',
      name: 'SlimeHero',
      width: 16,
      height: 16,
      palettePreset: 'sweetie-16',
    })) as { ok: boolean; activeLayerId: string };
    expect(newRes.ok).toBe(true);
    expect(store.project().palette.length).toBe(16);

    const historyBeforeBatch = store.historyEntries().length;

    const batchRes = (await controller.dispatch('batch', {
      singleUndo: true,
      undoLabel: 'Create Slime',
      commands: [
        {
          method: 'layer.action',
          params: { action: 'create', type: 'pixel', name: 'Body', opacity: 1, blendMode: 'normal' },
        },
        {
          method: 'draw.grid',
          params: {
            x: 6,
            y: 6,
            rows: ['.gg.', 'gggg', 'gggg', '.gg.'],
            paletteMap: { g: '#38b764' },
          },
        },
        {
          method: 'draw.transform_cel',
          params: { action: 'outline', color: '#1a1c2c', connectivity: 4 },
        },
        {
          method: 'frame.action',
          params: { action: 'add', duplicateCurrent: true, durationMs: 140 },
        },
        {
          method: 'draw.transform_cel',
          params: { action: 'shift', dx: 0, dy: -1 },
        },
        {
          method: 'animation.action',
          params: { action: 'add', name: 'Attack', color: '#ff5c7c', playbackMode: 'pingpong' },
        },
        {
          method: 'metadata.action',
          params: { action: 'set_pivot', preset: 'bottom-center' },
        },
        {
          method: 'metadata.action',
          params: { action: 'add_box', kind: 'hurtbox', name: 'BodyBox', x: 6, y: 6, w: 4, h: 4 },
        },
        {
          method: 'metadata.action',
          params: { action: 'add_socket', name: 'Top', x: 8, y: 5 },
        },
      ],
    })) as { ok: boolean; executed: number; failedCount: number };

    expect(batchRes.ok).toBe(true);
    expect(batchRes.failedCount).toBe(0);
    expect(batchRes.executed).toBe(9);
    expect(store.project().animations.length).toBe(2);
    expect(store.project().animations[0].frames.length).toBe(2);
    expect(store.project().animations[1].name).toBe('Attack');
    expect(store.project().animations[1].playbackMode).toBe('pingpong');
    expect(store.project().pivot).toEqual({ x: 8, y: 15 });

    // Entire 9-command batch collapses to a SINGLE undo step!
    expect(store.historyEntries().length).toBe(historyBeforeBatch + 1);

    const state = (await controller.dispatch('state.get', {})) as {
      hasActiveProject: boolean;
      project: {
        name: string;
        animations: Array<{ id: string; name: string; frameCount: number }>;
        frames: unknown[];
      };
    };
    expect(state.hasActiveProject).toBe(true);
    expect(state.project.name).toBe('SlimeHero');
    expect(state.project.animations.length).toBe(2);

    // Update animation
    await controller.dispatch('animation.action', {
      action: 'update',
      animationId: state.project.animations[1].id,
      name: 'AttackLoop',
    });
    expect(store.project().animations[1].name).toBe('AttackLoop');

    // Switch back to Idle animation to read drawn pixels
    await controller.dispatch('animation.action', {
      action: 'select',
      animationId: state.project.animations[0].id,
    });

    // Read pixels in ASCII & sparse formats
    const ascii = (await controller.dispatch('pixels.read', {
      target: 'frame',
      frameIndex: 0,
      format: 'ascii',
      rect: { x: 5, y: 5, w: 6, h: 6 },
    })) as { opaqueCount: number; rows: string[] };
    expect(ascii.opaqueCount).toBeGreaterThan(10);
    expect(ascii.rows.length).toBe(6);

    const sparse = (await controller.dispatch('pixels.read', {
      target: 'frame',
      frameIndex: 0,
      format: 'sparse',
    })) as { totalOpaque: number };
    expect(sparse.totalOpaque).toBeGreaterThan(10);

    // Undo animation update + undo entire batch -> back to 1 animation & 1 frame!
    await controller.dispatch('history.action', { action: 'undo', steps: 2 });
    expect(store.project().animations.length).toBe(1);
    expect(store.project().animations[0].frames.length).toBe(1);
  });

  it('supports palette indexed recolor, components/instances, selections, resize, flatten, and UI modals', async () => {
    const openModalSpy = vi.fn();
    const closeModalsSpy = vi.fn();
    controller.registerUiActions({ openModal: openModalSpy, closeModals: closeModalsSpy });

    await controller.dispatch('project.action', {
      action: 'new',
      name: 'AgentTest',
      width: 8,
      height: 8,
      colorMode: 'indexed',
      palette: ['#ff0000', '#00ff00'],
    });

    await controller.dispatch('draw.shape', {
      shape: 'rect',
      x0: 1,
      y0: 1,
      x1: 3,
      y1: 3,
      color: '#ff0000',
      filled: true,
    });

    // Replace palette index 0 -> live recolors pixels
    await controller.dispatch('palette.action', {
      action: 'replace',
      index: 0,
      color: '#0000ff',
    });
    const pick = (await controller.dispatch('palette.action', {
      action: 'eyedropper',
      x: 2,
      y: 2,
    })) as { hex: string };
    expect(pick.hex).toBe('#0000ff');

    // Selection + rotate + commit
    await controller.dispatch('selection.action', { action: 'rect', x: 1, y: 1, w: 3, h: 3 });
    const compRes = (await controller.dispatch('component.action', {
      action: 'create_from_selection',
      name: 'BlueBlock',
    })) as { componentId: string };
    expect(compRes.componentId).toBeTruthy();

    const instRes = (await controller.dispatch('instance.action', {
      action: 'instantiate',
      componentId: compRes.componentId,
      x: 4,
      y: 4,
    })) as { instanceId: string };
    expect(instRes.instanceId).toBeTruthy();
    await controller.dispatch('instance.action', { action: 'rasterize', instanceId: instRes.instanceId });

    // Resize & flatten
    await controller.dispatch('project.action', {
      action: 'resize',
      width: 12,
      height: 12,
      mode: 'canvas',
      anchor: 'center',
    });
    expect(store.project().width).toBe(12);

    await controller.dispatch('layer.action', { action: 'create', name: 'Top' });
    await controller.dispatch('layer.action', { action: 'flatten', name: 'All' });
    expect(store.project().layers.length).toBe(1);

    // Custom brush
    await controller.dispatch('custom_brush.action', {
      action: 'set',
      name: 'Dot2',
      rows: ['xx', 'xx'],
      paletteMap: { x: '#ffffff' },
    });
    expect(store.customBrush()?.width).toBe(2);

    // UI actions
    await controller.dispatch('ui.action', { action: 'set_language', language: 'es' });
    await controller.dispatch('ui.action', { action: 'open_modal', modal: 'settings' });
    await controller.dispatch('ui.action', { action: 'close_modals' });
    expect(openModalSpy).toHaveBeenCalledWith('settings', undefined);
    expect(closeModalsSpy).toHaveBeenCalled();

    // Preview render delegates cleanly to FileIoService
    vi.spyOn(fileIo, 'renderFrameToPngBase64').mockResolvedValue({
      base64: 'FAKE_PNG_B64',
      width: 144,
      height: 144,
    });
    const preview = (await controller.dispatch('preview.render', {
      target: 'frame',
      scale: 12,
    })) as { mimeType: string; base64: string };
    expect(preview.mimeType).toBe('image/png');
    expect(preview.base64).toBe('FAKE_PNG_B64');
  });

  it('rejects drawing on a locked layer', async () => {
    await controller.dispatch('project.action', { action: 'new', name: 'LockTest', width: 8, height: 8 });
    const lid = store.activeLayerId();
    await controller.dispatch('layer.action', { action: 'update', layerId: lid, locked: true });
    await expect(
      controller.dispatch('draw.pixels', { pixels: [{ x: 0, y: 0, color: '#ffffff' }] })
    ).rejects.toMatchObject({ code: 'LAYER_LOCKED' });
  });
});
