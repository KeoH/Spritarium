// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ExportOptions,
  RGBA,
  SpriteProject,
} from '../models/project.models';
import { createEmptyPixels, setPixel } from '../utils/pixel-algorithms';
import { FileIoService } from './file-io.service';

const RED: RGBA = { r: 255, g: 0, b: 0, a: 255 };
const GREEN: RGBA = { r: 0, g: 255, b: 0, a: 255 };
const BLUE: RGBA = { r: 0, g: 0, b: 255, a: 255 };

function filledPixels(w: number, h: number, c: RGBA): Uint8ClampedArray {
  const buf = createEmptyPixels(w, h);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = c.r;
    buf[i + 1] = c.g;
    buf[i + 2] = c.b;
    buf[i + 3] = c.a;
  }
  return buf;
}

function bytesToB64(bytes: Uint8ClampedArray): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function makeRichV2Project(): SpriteProject {
  const celL1F0 = createEmptyPixels(8, 8);
  setPixel(celL1F0, 8, 8, 1, 1, RED);
  const celL1F1 = createEmptyPixels(8, 8);
  setPixel(celL1F1, 8, 8, 2, 2, RED);
  const celL2F0 = createEmptyPixels(8, 8);
  setPixel(celL2F0, 8, 8, 1, 1, BLUE);

  const compF0 = filledPixels(2, 2, RED);
  const compF1 = filledPixels(2, 2, GREEN);

  return {
    id: 'proj_v2',
    name: 'Hero Knight',
    width: 8,
    height: 8,
    colorMode: 'indexed',
    tiledMode: 'x',
    pivot: { x: 4, y: 8 },
    slices: [
      {
        id: 'sl_1',
        name: 'Panel',
        x: 1,
        y: 1,
        w: 6,
        h: 6,
        left: 2,
        right: 2,
        top: 1,
        bottom: 1,
      },
    ],
    palette: ['#ff0000', '#00ff00', '#0000ff'],
    layers: [
      {
        id: 'grp_1',
        name: 'Character',
        visible: true,
        locked: false,
        alphaLock: false,
        opacity: 0.8,
        type: 'group',
        parentId: null,
        collapsed: true,
        blendMode: 'normal',
        clippingMask: false,
      },
      {
        id: 'l_base',
        name: 'Base Body',
        visible: true,
        locked: false,
        alphaLock: true,
        opacity: 1,
        type: 'pixel',
        parentId: 'grp_1',
        collapsed: false,
        blendMode: 'normal',
        clippingMask: false,
      },
      {
        id: 'l_shade',
        name: 'Shading',
        visible: true,
        locked: false,
        alphaLock: false,
        opacity: 0.5,
        type: 'pixel',
        parentId: 'grp_1',
        collapsed: false,
        blendMode: 'multiply',
        clippingMask: true,
      },
      {
        id: 'l_hidden',
        name: 'Hidden Sketch',
        visible: false,
        locked: false,
        alphaLock: false,
        opacity: 1,
        type: 'pixel',
        parentId: null,
        blendMode: 'normal',
        clippingMask: false,
      },
      {
        id: 'l_meta',
        name: 'Colisiones',
        visible: true,
        locked: false,
        alphaLock: false,
        opacity: 1,
        type: 'metadata',
        parentId: null,
        blendMode: 'normal',
        clippingMask: false,
      },
    ],
    components: [
      {
        id: 'comp_spark',
        name: 'Spark',
        width: 2,
        height: 2,
        pixels: compF0,
        createdAt: 1700000000000,
        folder: 'VFX',
        tags: ['fx', 'loop'],
        frames: [
          { id: 'cf_0', durationMs: 80, pixels: compF0 },
          { id: 'cf_1', durationMs: 120, pixels: compF1 },
        ],
      },
    ],
    animations: [
      {
        id: 'anim_idle',
        name: 'Idle Pose',
        color: '#22c55e',
        playbackMode: 'pingpong',
        frames: [
          {
            id: 'f_0',
            durationMs: 100,
            cels: {
              l_base: celL1F0,
              l_shade: celL2F0,
            },
            celLinks: { l_base: 'link_body' },
            instances: [
              {
                id: 'inst_0',
                componentId: 'comp_spark',
                layerId: 'l_base',
                x: 5,
                y: 5,
                flipX: false,
                flipY: true,
                opacity: 0.9,
                frameOffset: 1,
                animated: true,
              },
            ],
            hitboxes: [
              { id: 'hb_1', name: 'Sword', kind: 'hitbox', x: 4, y: 2, w: 3, h: 4, color: '#ef4444' },
            ],
            hurtboxes: [
              { id: 'hu_1', name: 'Torso', kind: 'hurtbox', x: 1, y: 1, w: 4, h: 6 },
            ],
            sockets: [{ id: 'sk_1', name: 'Hand', x: 5, y: 3, color: '#38bdf8' }],
          },
        ],
      },
      {
        id: 'anim_walk',
        name: 'Walk/Run',
        color: '#3b82f6',
        playbackMode: 'reverse',
        frames: [
          {
            id: 'f_1',
            durationMs: 150,
            cels: {
              l_base: celL1F1,
            },
            celLinks: { l_base: 'link_body' },
            instances: [
              {
                id: 'inst_1',
                componentId: 'comp_spark',
                layerId: 'l_base',
                x: 5,
                y: 5,
                flipX: false,
                flipY: false,
                opacity: 1,
                frameOffset: 0,
                animated: false,
              },
            ],
            hitboxes: [],
            hurtboxes: [],
            sockets: [],
          },
        ],
      },
    ],
    references: [],
  };
}

describe('FileIoService', () => {
  const service = new FileIoService();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ==========================================================================
  // 1. v1 Backwards-Compatible Deserialization & v2 Roundtrip
  // ==========================================================================
  describe('serialization v1 & v2', () => {
    it('deserializes legacy version 1 project and synthesizes v2 defaults & component frame 0', () => {
      const celPixels = filledPixels(2, 2, RED);
      const compPixels = filledPixels(1, 1, GREEN);

      const legacyV1 = JSON.stringify({
        format: 'spritarium-project',
        version: 1,
        id: 'legacy_1',
        name: 'OldSprite',
        width: 2,
        height: 2,
        layers: [
          {
            id: 'l1',
            name: 'Layer 1',
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
          },
        ],
        tags: [],
        references: [],
        palette: ['#ff0000'],
        components: [
          {
            id: 'c1',
            name: 'Dot',
            width: 1,
            height: 1,
            createdAt: 42,
            pixelsB64: bytesToB64(compPixels),
          },
        ],
        frames: [
          {
            id: 'f1',
            durationMs: 120,
            instances: [
              {
                id: 'i1',
                componentId: 'c1',
                layerId: 'l1',
                x: 0,
                y: 0,
                flipX: false,
                flipY: false,
                opacity: 1,
              },
            ],
            celsB64: { l1: bytesToB64(celPixels) },
          },
        ],
      });

      const proj = service.deserializeProject(legacyV1);
      expect(proj.id).toBe('legacy_1');
      expect(proj.colorMode).toBe('rgba');
      expect(proj.tiledMode).toBe('none');
      expect(proj.pivot).toBeNull();
      expect(proj.slices).toEqual([]);

      // Layer defaults
      expect(proj.layers[0].type).toBe('pixel');
      expect(proj.layers[0].parentId).toBeNull();
      expect(proj.layers[0].blendMode).toBe('normal');
      expect(proj.layers[0].clippingMask).toBe(false);

      // Synthesized 1-frame component from v1 pixelsB64
      expect(proj.components).toHaveLength(1);
      expect(proj.components[0].frames).toHaveLength(1);
      expect(Array.from(proj.components[0].pixels)).toEqual(Array.from(compPixels));
      expect(Array.from(proj.components[0].frames![0].pixels)).toEqual(Array.from(compPixels));

      // Migrated into 1 default Idle animation
      expect(proj.animations).toHaveLength(1);
      expect(proj.animations[0].name).toBe('Idle');
      expect(proj.animations[0].playbackMode).toBe('forward');
      expect(Array.from(proj.animations[0].frames[0].cels['l1'])).toEqual(Array.from(celPixels));
      expect(proj.animations[0].frames[0].hitboxes).toEqual([]);
      expect(proj.animations[0].frames[0].hurtboxes).toEqual([]);
      expect(proj.animations[0].frames[0].sockets).toEqual([]);
    });

    it('migrates legacy version 2 overlapping tags and uncovered frames into independent animations', () => {
      const f0 = bytesToB64(filledPixels(1, 1, RED));
      const f1 = bytesToB64(filledPixels(1, 1, GREEN));
      const f2 = bytesToB64(filledPixels(1, 1, BLUE));

      const legacyV2 = JSON.stringify({
        format: 'spritarium-project',
        version: 2,
        id: 'legacy_v2',
        name: 'TaggedHero',
        width: 1,
        height: 1,
        layers: [{ id: 'l1', name: 'Body', visible: true, locked: false, alphaLock: false, opacity: 1 }],
        tags: [
          { id: 't_a', name: 'A', color: '#22c55e', fromFrame: 0, toFrame: 1 },
          { id: 't_b', name: 'B', color: '#3b82f6', fromFrame: 1, toFrame: 1 },
        ],
        references: [],
        palette: [],
        components: [],
        frames: [
          { id: 'f0', durationMs: 100, instances: [], celsB64: { l1: f0 } },
          { id: 'f1', durationMs: 110, instances: [], celsB64: { l1: f1 } },
          { id: 'f2', durationMs: 120, instances: [], celsB64: { l1: f2 } },
        ],
      });

      const migrated = service.deserializeProject(legacyV2);
      expect(migrated.animations.map((a) => a.name)).toEqual(['A', 'B', 'Otros']);
      expect(migrated.animations[0].frames).toHaveLength(2);
      expect(migrated.animations[1].frames).toHaveLength(1);
      expect(migrated.animations[2].frames).toHaveLength(1);
      // Overlapping frame 1 must NOT share the same Frame object reference or ID
      expect(migrated.animations[1].frames[0]).not.toBe(migrated.animations[0].frames[1]);
      expect(migrated.animations[1].frames[0].id).not.toBe(migrated.animations[0].frames[1].id);
      expect(migrated.animations[2].frames[0].id).toBe('f2');
    });

    it('serializes version 3 and roundtrips all animation fields losslessly', () => {
      const original = makeRichV2Project();
      const raw = service.serializeProject(original);
      const parsedJson = JSON.parse(raw);

      expect(parsedJson.format).toBe('spritarium-project');
      expect(parsedJson.version).toBe(3);
      expect(parsedJson.frames).toBeUndefined();
      expect(parsedJson.tags).toBeUndefined();
      expect(parsedJson.animations).toHaveLength(2);
      expect(parsedJson.components[0].pixelsB64).toBe(
        parsedJson.components[0].framesB64[0].pixelsB64
      );

      const restored = service.deserializeProject(raw);
      expect(restored.colorMode).toBe('indexed');
      expect(restored.tiledMode).toBe('x');
      expect(restored.pivot).toEqual({ x: 4, y: 8 });
      expect(restored.slices).toEqual(original.slices);

      // Layers: group, blendMode, clippingMask, parentId, collapsed, metadata
      expect(restored.layers[0]).toMatchObject({
        id: 'grp_1',
        type: 'group',
        collapsed: true,
        opacity: 0.8,
      });
      expect(restored.layers[2]).toMatchObject({
        id: 'l_shade',
        parentId: 'grp_1',
        blendMode: 'multiply',
        clippingMask: true,
      });
      expect(restored.layers[4].type).toBe('metadata');

      // Animated component + folder + tags
      expect(restored.components[0].folder).toBe('VFX');
      expect(restored.components[0].tags).toEqual(['fx', 'loop']);
      expect(restored.components[0].frames).toHaveLength(2);
      expect(restored.components[0].frames![0].durationMs).toBe(80);
      expect(restored.components[0].frames![1].durationMs).toBe(120);
      expect(Array.from(restored.components[0].frames![1].pixels)).toEqual(
        Array.from(original.components[0].frames![1].pixels)
      );

      // Animations, playback modes, celLinks, metadata, instance frameOffset & animated
      expect(restored.animations).toHaveLength(2);
      expect(restored.animations[0].playbackMode).toBe('pingpong');
      expect(restored.animations[1].playbackMode).toBe('reverse');
      expect(restored.animations[0].frames[0].celLinks).toEqual({ l_base: 'link_body' });
      expect(restored.animations[0].frames[0].hitboxes).toEqual(
        original.animations[0].frames[0].hitboxes
      );
      expect(restored.animations[0].frames[0].hurtboxes).toEqual(
        original.animations[0].frames[0].hurtboxes
      );
      expect(restored.animations[0].frames[0].sockets).toEqual(
        original.animations[0].frames[0].sockets
      );
      expect(restored.animations[0].frames[0].instances[0]).toMatchObject({
        frameOffset: 1,
        animated: true,
      });
      expect(restored.animations[1].frames[0].instances[0]).toMatchObject({
        frameOffset: 0,
        animated: false,
      });
    });

    it('throws for invalid format or unsupported version', () => {
      expect(() => service.deserializeProject(JSON.stringify({ format: 'other' }))).toThrow();
      expect(() =>
        service.deserializeProject(JSON.stringify({ format: 'spritarium-project', version: 99 }))
      ).toThrow();
    });
  });

  // ==========================================================================
  // 2. Sprite Sheet Metadata JSON & Advanced Composition
  // ==========================================================================
  describe('buildSpriteSheet', () => {
    it('scales pivot, slices, hitboxes, hurtboxes, and sockets by options.scale', () => {
      const proj = makeRichV2Project();
      const options: ExportOptions = {
        format: 'spritesheet',
        layout: 'horizontal',
        scale: 2,
        padding: 4,
        includeJson: true,
        animationId: null,
        includeMetadata: true,
      };

      const { canvas, metadata } = service.buildSpriteSheet(proj, options);
      const meta = metadata as {
        frames: Record<string, Record<string, unknown>>;
        meta: Record<string, unknown>;
      };

      // 2 frames * (8*2=16) + 3 * 4 padding = 44 wide, 16 + 8 = 24 tall
      expect(canvas.width).toBe(44);
      expect(canvas.height).toBe(24);
      expect(meta.meta['scale']).toBe('2');
      expect(meta.meta['size']).toEqual({ w: 44, h: 24 });
      expect(meta.meta['frameTags']).toEqual([
        { name: 'Idle Pose', from: 0, to: 0, direction: 'pingpong', color: '#22c55e' },
        { name: 'Walk/Run', from: 1, to: 1, direction: 'reverse', color: '#3b82f6' },
      ]);
      expect(meta.meta['pivot']).toEqual({ x: 8, y: 16 });
      expect(meta.meta['slices']).toEqual([
        {
          id: 'sl_1',
          name: 'Panel',
          x: 2,
          y: 2,
          w: 12,
          h: 12,
          left: 4,
          right: 4,
          top: 2,
          bottom: 2,
        },
      ]);

      const f0 = meta.frames['Hero Knight_0'];
      expect(f0['frame']).toEqual({ x: 4, y: 4, w: 16, h: 16 });
      expect(f0['hitboxes']).toEqual([
        {
          id: 'hb_1',
          name: 'Sword',
          kind: 'hitbox',
          x: 8,
          y: 4,
          w: 6,
          h: 8,
          color: '#ef4444',
        },
      ]);
      expect(f0['hurtboxes']).toEqual([
        {
          id: 'hu_1',
          name: 'Torso',
          kind: 'hurtbox',
          x: 2,
          y: 2,
          w: 8,
          h: 12,
        },
      ]);
      expect(f0['sockets']).toEqual([
        { id: 'sk_1', name: 'Hand', x: 10, y: 6, color: '#38bdf8' },
      ]);
    });

    it('omits game metadata when includeMetadata is false', () => {
      const proj = makeRichV2Project();
      const options: ExportOptions = {
        format: 'spritesheet',
        layout: 'vertical',
        scale: 1,
        padding: 0,
        includeJson: true,
        animationId: null,
        includeMetadata: false,
      };

      const { metadata } = service.buildSpriteSheet(proj, options);
      const meta = metadata as {
        frames: Record<string, Record<string, unknown>>;
        meta: Record<string, unknown>;
      };

      expect(meta.meta['pivot']).toBeUndefined();
      expect(meta.meta['slices']).toBeUndefined();
      expect(meta.frames['Hero Knight_0']['hitboxes']).toBeUndefined();
      expect(meta.frames['Hero Knight_0']['hurtboxes']).toBeUndefined();
      expect(meta.frames['Hero Knight_0']['sockets']).toBeUndefined();
    });

    it('supports override.animationId, override.imageName, and override.onlyLayerId with advanced compositing', () => {
      const proj = makeRichV2Project();
      const options: ExportOptions = {
        format: 'spritesheet',
        layout: 'horizontal',
        scale: 1,
        padding: 0,
        includeJson: true,
        animationId: null,
        includeMetadata: true,
      };

      // Mock 2D context & ImageData to inspect the actual pixels drawn to tempCanvas
      const putImageDataSpy = vi.fn();
      const drawImageSpy = vi.fn();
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
        imageSmoothingEnabled: false,
        putImageData: putImageDataSpy,
        drawImage: drawImageSpy,
      } as unknown as CanvasRenderingContext2D);

      try {
        const { metadata } = service.buildSpriteSheet(proj, options, {
          animationId: 'anim_idle',
          onlyLayerId: 'l_base',
          imageName: 'custom_layer_sheet.png',
        });

        const meta = metadata as {
          frames: Record<string, unknown>;
          meta: Record<string, unknown>;
        };
        expect(meta.meta['image']).toBe('custom_layer_sheet.png');
        expect(Object.keys(meta.frames)).toEqual(['Hero Knight_0']);
        expect(putImageDataSpy).toHaveBeenCalledTimes(1);

        // Inspect composed pixels for frame 0, onlyLayerId='l_base':
        // - Group grp_1 has opacity 0.8, so RED at (1,1) has alpha ~204 (not multiplied by l_shade)
        // - Animated component inst_0 has frameOffset=1 -> at frameIndex=0 selects frame 1 (GREEN) at (5,5)
        const drawnData = (putImageDataSpy.mock.calls[0][0] as FakeImageData).data;
        const idx11 = (1 * 8 + 1) * 4;
        expect(drawnData[idx11]).toBe(255);
        expect(drawnData[idx11 + 1]).toBe(0);
        expect(drawnData[idx11 + 2]).toBe(0);
        expect(drawnData[idx11 + 3]).toBe(204);

        const idx55 = (5 * 8 + 5) * 4;
        expect(drawnData[idx55]).toBe(0);
        expect(drawnData[idx55 + 1]).toBe(255);
        expect(drawnData[idx55 + 2]).toBe(0);
        expect(drawnData[idx55 + 3]).toBeGreaterThan(0);
      } finally {
        globalThis.ImageData = origImageData;
      }
    });
  });

  // ==========================================================================
  // 3. New Export Modes (png-sequence, splitByTag, splitByLayer) & Palette I/O
  // ==========================================================================
  describe('exportAsset batch modes and palette helpers', () => {
    function spyBrowserDownloads(): string[] {
      const downloaded: string[] = [];
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement
      ) {
        downloaded.push(this.download);
      });
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
        cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
      });
      return downloaded;
    }

    it('exports png-sequence as numbered PNG files', async () => {
      const downloaded = spyBrowserDownloads();
      const proj = makeRichV2Project();

      const ok = await service.exportAsset(proj, 0, {
        format: 'png-sequence',
        layout: 'horizontal',
        scale: 2,
        padding: 0,
        includeJson: false,
        animationId: null,
      });

      expect(ok).toBe(true);
      expect(downloaded).toEqual(['Hero_Knight_001.png', 'Hero_Knight_002.png']);
    });

    it('exports splitByAnimation for spritesheet and gif with sanitized animation filenames', async () => {
      const downloaded = spyBrowserDownloads();
      const proj = makeRichV2Project();

      await service.exportAsset(proj, 0, {
        format: 'spritesheet',
        layout: 'horizontal',
        scale: 1,
        padding: 0,
        includeJson: true,
        animationId: null,
        splitByAnimation: true,
      });

      expect(downloaded).toEqual([
        'Hero_Knight_Idle_Pose_sheet.png',
        'Hero_Knight_Idle_Pose_sheet.json',
        'Hero_Knight_Walk_Run_sheet.png',
        'Hero_Knight_Walk_Run_sheet.json',
      ]);

      downloaded.length = 0;
      await service.exportAsset(proj, 0, {
        format: 'gif',
        layout: 'horizontal',
        scale: 1,
        padding: 0,
        includeJson: false,
        animationId: null,
        splitByAnimation: true,
      });

      expect(downloaded).toEqual(['Hero_Knight_Idle_Pose.gif', 'Hero_Knight_Walk_Run.gif']);
    });

    it('exports splitByLayer only for visible pixel layers (skipping group, hidden, and metadata layers)', async () => {
      const downloaded = spyBrowserDownloads();
      const proj = makeRichV2Project();

      const ok = await service.exportAsset(proj, 0, {
        format: 'spritesheet',
        layout: 'horizontal',
        scale: 1,
        padding: 0,
        includeJson: false,
        animationId: null,
        splitByLayer: true,
      });

      expect(ok).toBe(true);
      expect(downloaded).toEqual([
        'Hero_Knight_Base_Body_sheet.png',
        'Hero_Knight_Shading_sheet.png',
      ]);
    });

    it('exports palette files in .gpl and .hex formats', async () => {
      const downloaded = spyBrowserDownloads();
      const blobs: Blob[] = [];
      vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
        blobs.push(obj as Blob);
        return 'blob:pal';
      });

      const okGpl = await service.exportPaletteFile('My Palette', ['#ff0000', '#00ff00'], 'gpl');
      const okHex = await service.exportPaletteFile('My Palette', ['#ff0000', '#00ff00'], 'hex');

      expect(okGpl).toBe(true);
      expect(okHex).toBe(true);
      expect(downloaded).toEqual(['My_Palette.gpl', 'My_Palette.hex']);

      const gplText = await blobs[0].text();
      const hexText = await blobs[1].text();
      expect(gplText).toContain('GIMP Palette');
      expect(gplText).toContain('255   0   0');
      expect(hexText).toBe('ff0000\n00ff00\n');
    });

    it('exports single png, single spritesheet (with/without json), grid layout, single gif, and handles empty layer split', async () => {
      const downloaded = spyBrowserDownloads();
      const proj = makeRichV2Project();

      // Single PNG
      expect(
        await service.exportAsset(proj, 0, {
          format: 'png',
          layout: 'horizontal',
          scale: 2,
          padding: 0,
          includeJson: false,
          animationId: null,
        })
      ).toBe(true);
      expect(downloaded).toEqual(['Hero Knight_frame1.png']);

      // Single spritesheet with JSON & grid layout
      downloaded.length = 0;
      const sheet = service.buildSpriteSheet(proj, {
        format: 'spritesheet',
        layout: 'grid',
        scale: 1,
        padding: 2,
        includeJson: true,
        animationId: 'anim_idle',
      });
      expect(sheet.canvas.width).toBe(12);
      expect(sheet.canvas.height).toBe(12);

      expect(
        await service.exportAsset(proj, 0, {
          format: 'spritesheet',
          layout: 'grid',
          scale: 1,
          padding: 0,
          includeJson: true,
          animationId: null,
        })
      ).toBe(true);
      expect(downloaded).toEqual(['Hero Knight_sheet.png', 'Hero Knight_sheet.json']);

      // Single spritesheet without JSON
      downloaded.length = 0;
      expect(
        await service.exportAsset(proj, 0, {
          format: 'spritesheet',
          layout: 'horizontal',
          scale: 1,
          padding: 0,
          includeJson: false,
          animationId: null,
        })
      ).toBe(true);
      expect(downloaded).toEqual(['Hero Knight_sheet.png']);

      // Single GIF with and without animationId
      downloaded.length = 0;
      expect(
        await service.exportAsset(proj, 0, {
          format: 'gif',
          layout: 'horizontal',
          scale: 1,
          padding: 0,
          includeJson: false,
          animationId: 'anim_walk',
        })
      ).toBe(true);
      expect(downloaded).toEqual(['Hero Knight_Walk_Run.gif']);

      downloaded.length = 0;
      expect(
        await service.exportAsset(proj, 0, {
          format: 'gif',
          layout: 'horizontal',
          scale: 1,
          padding: 0,
          includeJson: false,
          animationId: null,
        })
      ).toBe(true);
      expect(downloaded).toEqual(['Hero Knight.gif']);

      // splitByLayer with no visible pixel layers returns false
      proj.layers.forEach((l) => {
        if ((l.type ?? 'pixel') === 'pixel') l.visible = false;
      });
      expect(
        await service.exportAsset(proj, 0, {
          format: 'spritesheet',
          layout: 'horizontal',
          scale: 1,
          padding: 0,
          includeJson: false,
          animationId: null,
          splitByLayer: true,
        })
      ).toBe(false);
    });

    it('handles browser saveProjectFile, openProjectFile, openProjectFromPath, pickReferenceImage, pickPaletteFile, and pickImageAndExtractPalette', async () => {
      const downloaded = spyBrowserDownloads();
      const proj = makeRichV2Project();

      // saveProjectFile (browser)
      expect(await service.saveProjectFile(proj)).toEqual({ saved: true });
      expect(downloaded).toEqual(['Hero Knight.spritarium.json']);

      // openProjectFromPath rejects outside Tauri
      await expect(service.openProjectFromPath('/tmp/test.json')).rejects.toThrow();

      // Helper to intercept created <input type="file">
      const origCreate = document.createElement.bind(document);
      let nextFile: { name: string; text?: () => Promise<string> } | null = null;
      let lastInputAccept = '';
      vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
        const el = origCreate(tag);
        if (tag === 'input') {
          const inputEl = el as HTMLInputElement;
          inputEl.click = () => {
            lastInputAccept = inputEl.accept;
            Object.defineProperty(inputEl, 'files', {
              value: nextFile ? [nextFile] : [],
              configurable: true,
            });
            inputEl.onchange?.(new Event('change'));
          };
        }
        return el;
      });

      // openProjectFile: no file, invalid JSON, valid JSON, valid .spritarium
      nextFile = null;
      expect(await service.openProjectFile()).toBeNull();
      expect(lastInputAccept).toBe('.spritarium,.json,application/json');
      nextFile = { name: 'bad.json', text: async () => '{not json' };
      expect(await service.openProjectFile()).toBeNull();
      nextFile = { name: 'ok.json', text: async () => service.serializeProject(proj) };
      const opened = await service.openProjectFile();
      expect(opened?.project.name).toBe('Hero Knight');
      nextFile = { name: 'chr_paco.spritarium', text: async () => service.serializeProject(proj) };
      const openedSpritarium = await service.openProjectFile();
      expect(openedSpritarium?.project.name).toBe('Hero Knight');

      // pickPaletteFile: no file, valid .hex, invalid/throwing
      nextFile = null;
      expect(await service.pickPaletteFile()).toBeNull();
      nextFile = { name: 'p.hex', text: async () => 'ff0000\n00ff00\n' };
      const pal = await service.pickPaletteFile();
      expect(pal).toEqual({ filename: 'p.hex', colors: ['#ff0000', '#00ff00'] });
      nextFile = { name: 'err.hex', text: async () => { throw new Error('read'); } };
      expect(await service.pickPaletteFile()).toBeNull();

      // pickReferenceImage & pickImageAndExtractPalette with mocked FileReader + Image
      const OrigFileReader = globalThis.FileReader;
      const OrigImage = globalThis.Image;
      let shouldImgError = false;
      class FakeFileReader {
        result: string | null = null;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        readAsDataURL(): void {
          this.result = 'data:image/png;base64,AAA';
          queueMicrotask(() => this.onload?.());
        }
      }
      class FakeImage {
        naturalWidth = 4;
        naturalHeight = 4;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_v: string) {
          queueMicrotask(() => {
            if (shouldImgError) this.onerror?.();
            else this.onload?.();
          });
        }
      }
      globalThis.FileReader = FakeFileReader as unknown as typeof FileReader;
      globalThis.Image = FakeImage as unknown as typeof Image;

      try {
        // pickReferenceImage: empty, error, success
        nextFile = null;
        expect(await service.pickReferenceImage()).toBeNull();
        nextFile = { name: 'ref.png' };
        shouldImgError = true;
        expect(await service.pickReferenceImage()).toBeNull();
        shouldImgError = false;
        const ref = await service.pickReferenceImage();
        expect(ref).toEqual({
          name: 'ref',
          dataUrl: 'data:image/png;base64,AAA',
          width: 4,
          height: 4,
        });

        // pickImageAndExtractPalette: empty, null ctx, valid ctx, image error
        nextFile = null;
        expect(await service.pickImageAndExtractPalette(4)).toBeNull();
        nextFile = { name: 'sprite.png' };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValueOnce(null);
        expect(await service.pickImageAndExtractPalette(4)).toBeNull();

        const sampleRgba = new Uint8ClampedArray([
          255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
        ]);
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
          imageSmoothingEnabled: false,
          drawImage: vi.fn(),
          getImageData: vi.fn(() => ({ data: sampleRgba })),
        } as unknown as CanvasRenderingContext2D);
        const extracted = await service.pickImageAndExtractPalette(4);
        expect(extracted?.name).toBe('sprite');
        expect(extracted?.colors.length).toBeGreaterThan(0);

        shouldImgError = true;
        expect(await service.pickImageAndExtractPalette(4)).toBeNull();
      } finally {
        globalThis.FileReader = OrigFileReader;
        globalThis.Image = OrigImage;
      }
    });
  });
});
