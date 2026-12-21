import { describe, expect, it } from 'vitest';
import {
  BlendMode,
  ComponentFrame,
  ComponentInstance,
  ComponentMaster,
  createId,
  CustomBrush,
  DitherPattern,
  ExportOptions,
  Frame,
  GlobalComponentEntry,
  HistorySummaryItem,
  Layer,
  LayerType,
  MetadataBox,
  MetadataBoxKind,
  MetadataSocket,
  MetadataToolSubmode,
  NineSlice,
  RightDockTab,
  SelectionMask,
  ShadingMode,
  SpriteProject,
  ToolType,
} from './project.models';
import { createBlankProject, createStarterProject } from '../utils/demo-project';

describe('Project Data Models & Demo Projects', () => {
  it('supports backwards-compatible v1 project, layer, frame, component, and export structures', () => {
    const v1Layer: Layer = {
      id: 'layer_1',
      name: 'Base',
      visible: true,
      locked: false,
      alphaLock: false,
      opacity: 1,
    };
    const v1Component: ComponentMaster = {
      id: 'comp_1',
      name: 'Shield',
      width: 4,
      height: 4,
      pixels: new Uint8ClampedArray(4 * 4 * 4),
      createdAt: 1700000000000,
    };
    const v1Instance: ComponentInstance = {
      id: 'inst_1',
      componentId: v1Component.id,
      layerId: v1Layer.id,
      x: 2,
      y: 3,
      flipX: false,
      flipY: false,
      opacity: 1,
    };
    const v1Frame: Frame = {
      id: 'frame_1',
      durationMs: 100,
      cels: { [v1Layer.id]: new Uint8ClampedArray(16 * 16 * 4) },
      instances: [v1Instance],
    };
    const v1Project: SpriteProject = {
      id: 'proj_1',
      name: 'Legacy_V1',
      width: 16,
      height: 16,
      layers: [v1Layer],
      animations: [
        {
          id: 'anim_1',
          name: 'Idle',
          color: '#38d9a9',
          playbackMode: 'forward',
          frames: [v1Frame],
        },
      ],
      components: [v1Component],
      references: [],
      palette: ['#1a1c2c', '#f4f4f4'],
    };
    const v1Export: ExportOptions = {
      format: 'spritesheet',
      layout: 'horizontal',
      scale: 2,
      padding: 0,
      includeJson: true,
      animationId: null,
    };

    expect(v1Project.colorMode).toBeUndefined();
    expect(v1Project.tiledMode).toBeUndefined();
    expect(v1Project.pivot).toBeUndefined();
    expect(v1Project.slices).toBeUndefined();
    expect(v1Layer.blendMode).toBeUndefined();
    expect(v1Frame.hitboxes).toBeUndefined();
    expect(v1Component.frames).toBeUndefined();
    expect(v1Export.splitByAnimation).toBeUndefined();
  });

  it('supports all extended v2 tools, composition, metadata, and global library types', () => {
    const allTools: ToolType[] = [
      'pencil',
      'eraser',
      'bucket',
      'eyedropper',
      'line',
      'rect',
      'ellipse',
      'select',
      'lasso',
      'wand',
      'dither',
      'shading',
      'custom-brush',
      'collision',
      'pan',
    ];
    const allBlendModes: BlendMode[] = [
      'normal',
      'multiply',
      'screen',
      'overlay',
      'add',
      'darken',
      'lighten',
    ];
    const allLayerTypes: LayerType[] = ['pixel', 'group', 'metadata'];
    const allDithers: DitherPattern[] = ['bayer2', 'bayer4', 'checker'];
    const allShading: ShadingMode[] = ['lighten', 'darken'];
    const allTabs: RightDockTab[] = ['layers', 'components', 'references', 'history'];
    const allSubmodes: MetadataToolSubmode[] = ['hitbox', 'hurtbox', 'socket', 'pivot', 'slice'];
    const allBoxKinds: MetadataBoxKind[] = ['hitbox', 'hurtbox'];

    const mask: SelectionMask = {
      width: 4,
      height: 4,
      mask: new Uint8Array(16).fill(1),
    };
    const brush: CustomBrush = {
      id: createId('brush'),
      name: 'Stamp',
      width: 3,
      height: 3,
      pixels: new Uint8ClampedArray(3 * 3 * 4),
    };
    const historyItem: HistorySummaryItem = {
      index: 0,
      label: 'Initial',
      timestamp: Date.now(),
      current: true,
    };
    const box: MetadataBox = {
      id: createId('hbox'),
      name: 'Slash',
      kind: 'hitbox',
      x: 4,
      y: 2,
      w: 8,
      h: 6,
      color: '#ff5c7c',
    };
    const socket: MetadataSocket = {
      id: createId('sock'),
      name: 'Muzzle',
      x: 12,
      y: 5,
      color: '#ffd166',
    };
    const slice: NineSlice = {
      id: createId('slice'),
      name: 'Panel',
      x: 0,
      y: 0,
      w: 16,
      h: 16,
      left: 3,
      right: 3,
      top: 3,
      bottom: 3,
    };
    const compFrame: ComponentFrame = {
      id: createId('cframe'),
      durationMs: 120,
      pixels: new Uint8ClampedArray(4 * 4 * 4),
    };
    const globalEntry: GlobalComponentEntry = {
      id: createId('gcomp'),
      name: 'Flame',
      width: 4,
      height: 4,
      folder: 'FX',
      tags: ['fire', 'loop'],
      framesB64: [{ id: compFrame.id, durationMs: 120, pixelsB64: '' }],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const exportOpts: ExportOptions = {
      format: 'png-sequence',
      layout: 'grid',
      scale: 4,
      padding: 1,
      includeJson: true,
      animationId: null,
      splitByAnimation: true,
      splitByLayer: true,
      includeMetadata: true,
    };

    expect(allTools).toHaveLength(15);
    expect(allBlendModes).toHaveLength(7);
    expect(allLayerTypes).toHaveLength(3);
    expect(allDithers).toHaveLength(3);
    expect(allShading).toHaveLength(2);
    expect(allTabs).toHaveLength(4);
    expect(allSubmodes).toHaveLength(5);
    expect(allBoxKinds).toHaveLength(2);
    expect(mask.mask.length).toBe(mask.width * mask.height);
    expect(brush.pixels.length).toBe(brush.width * brush.height * 4);
    expect(historyItem.current).toBe(true);
    expect(box.kind).toBe('hitbox');
    expect(socket.name).toBe('Muzzle');
    expect(slice.left).toBe(3);
    expect(globalEntry.framesB64).toHaveLength(1);
    expect(exportOpts.format).toBe('png-sequence');
    expect(exportOpts.includeMetadata).toBe(true);
  });

  it('creates a blank project with sensible defaults including bottom-center pivot and empty metadata', () => {
    const blank = createBlankProject('  Hero_Test  ', 48, 32);

    expect(blank.name).toBe('Hero_Test');
    expect(blank.width).toBe(48);
    expect(blank.height).toBe(32);
    expect(blank.colorMode).toBe('rgba');
    expect(blank.tiledMode).toBe('none');
    expect(blank.pivot).toEqual({ x: 24, y: 31 });
    expect(blank.slices).toEqual([]);
    expect(blank.palette.length).toBeGreaterThan(0);

    expect(blank.layers).toHaveLength(1);
    const layer = blank.layers[0];
    expect(layer.type).toBe('pixel');
    expect(layer.parentId).toBeNull();
    expect(layer.blendMode).toBe('normal');
    expect(layer.clippingMask).toBe(false);

    expect(blank.animations).toHaveLength(1);
    expect(blank.animations[0].name).toBe('Idle');
    expect(blank.animations[0].playbackMode).toBe('forward');
    expect(blank.animations[0].frames).toHaveLength(1);
    const frame = blank.animations[0].frames[0];
    expect(frame.cels[layer.id]).toBeInstanceOf(Uint8ClampedArray);
    expect(frame.cels[layer.id].length).toBe(48 * 32 * 4);
    expect(frame.instances).toEqual([]);
    expect(frame.celLinks).toEqual({});
    expect(frame.hitboxes).toEqual([]);
    expect(frame.hurtboxes).toEqual([]);
    expect(frame.sockets).toEqual([]);

    const fallback = createBlankProject('   ', 16, 16);
    expect(fallback.name).toBe('Nuevo_Sprite');
    expect(fallback.pivot).toEqual({ x: 8, y: 15 });
  });

  it('creates starter project with defaults, sample metadata (hitbox, hurtbox, socket), and a 2-frame animated component', () => {
    const starter = createStarterProject();

    expect(starter.name).toBe('Heroe_Slime');
    expect(starter.width).toBe(32);
    expect(starter.height).toBe(32);
    expect(starter.colorMode).toBe('rgba');
    expect(starter.tiledMode).toBe('none');
    expect(starter.pivot).toEqual({ x: 16, y: 31 });
    expect(starter.slices).toEqual([]);
    expect(starter.layers).toHaveLength(3);
    expect(starter.animations).toHaveLength(2);
    expect(starter.animations[0].name).toBe('Idle');
    expect(starter.animations[0].frames).toHaveLength(4);
    expect(starter.animations[1].name).toBe('Salto');
    expect(starter.animations[1].frames).toHaveLength(4);
    const allFrames = starter.animations.flatMap((a) => a.frames);
    expect(allFrames).toHaveLength(8);

    for (const layer of starter.layers) {
      expect(layer.type).toBe('pixel');
      expect(layer.parentId).toBeNull();
      expect(layer.blendMode).toBe('normal');
      expect(layer.clippingMask).toBe(false);
    }

    // Backwards compatibility: Espada_Hierro stays component[0]
    expect(starter.components[0].name).toBe('Espada_Hierro');

    // Animated 2-frame component: Destello
    const animatedComp = starter.components.find((c) => (c.frames?.length ?? 0) >= 2);
    expect(animatedComp).toBeDefined();
    expect(animatedComp!.name).toBe('Destello');
    expect(animatedComp!.frames).toHaveLength(2);
    // pixels must stay synced with frame 0 for backwards compatibility
    expect(animatedComp!.pixels).toBe(animatedComp!.frames![0].pixels);
    expect(animatedComp!.frames![0].pixels.length).toBe(
      animatedComp!.width * animatedComp!.height * 4
    );
    expect(animatedComp!.frames![1].pixels.length).toBe(
      animatedComp!.width * animatedComp!.height * 4
    );
    // Frame 0 and frame 1 should visibly differ
    const differs = animatedComp!.frames![0].pixels.some(
      (v, idx) => v !== animatedComp!.frames![1].pixels[idx]
    );
    expect(differs).toBe(true);

    // At least one animated instance references the 2-frame component
    const animatedInstance = allFrames
      .flatMap((f) => f.instances)
      .find((inst) => inst.componentId === animatedComp!.id);
    expect(animatedInstance).toBeDefined();
    expect(animatedInstance!.animated).toBe(true);
    expect(animatedInstance!.frameOffset).toBe(0);

    // Sample game pipeline metadata on frames (hitbox, hurtbox, socket within canvas bounds)
    for (const frame of allFrames) {
      expect(frame.hitboxes?.length).toBeGreaterThanOrEqual(1);
      expect(frame.hurtboxes?.length).toBeGreaterThanOrEqual(1);
      expect(frame.sockets?.length).toBeGreaterThanOrEqual(1);

      const hitbox = frame.hitboxes![0];
      expect(hitbox.kind).toBe('hitbox');
      expect(hitbox.x).toBeGreaterThanOrEqual(0);
      expect(hitbox.y).toBeGreaterThanOrEqual(0);
      expect(hitbox.x + hitbox.w).toBeLessThanOrEqual(starter.width);
      expect(hitbox.y + hitbox.h).toBeLessThanOrEqual(starter.height);

      const hurtbox = frame.hurtboxes![0];
      expect(hurtbox.kind).toBe('hurtbox');
      expect(hurtbox.x).toBeGreaterThanOrEqual(0);
      expect(hurtbox.y).toBeGreaterThanOrEqual(0);
      expect(hurtbox.x + hurtbox.w).toBeLessThanOrEqual(starter.width);
      expect(hurtbox.y + hurtbox.h).toBeLessThanOrEqual(starter.height);

      const socket = frame.sockets![0];
      expect(socket.x).toBeGreaterThanOrEqual(0);
      expect(socket.x).toBeLessThan(starter.width);
      expect(socket.y).toBeGreaterThanOrEqual(0);
      expect(socket.y).toBeLessThan(starter.height);
    }
  });

  it('generates prefixed unique IDs via createId', () => {
    const a = createId('hbox');
    const b = createId('hbox');
    expect(a.startsWith('hbox_')).toBe(true);
    expect(b.startsWith('hbox_')).toBe(true);
    expect(a).not.toBe(b);
  });
});
