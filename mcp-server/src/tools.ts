import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { BridgeClient } from './bridge-client.js';

function jsonResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string })?.code ?? 'ERROR';
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ ok: false, code, message }, null, 2) }],
  };
}

function wrapHandler<T extends Record<string, unknown>>(
  bridge: BridgeClient,
  method: string,
  transform?: (args: T) => Record<string, unknown>
) {
  return async (args: T) => {
    try {
      const payload = transform ? transform(args) : args;
      const result = await bridge.call(method, payload);
      return jsonResult(result);
    } catch (err) {
      return errorResult(err);
    }
  };
}

const pointSchema = z.object({ x: z.number(), y: z.number() });
const rectSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });

export function registerSpritariumTools(server: McpServer, bridge: BridgeClient): void {
  // 1. State Inspection
  server.tool(
    'spritarium_get_state',
    'Inspect the full current Spritarium studio state: active project dimensions, layers, animations, active animation frames, palette, components, instances, game metadata (pivot/hitboxes/hurtboxes/sockets/9-slices), references, active tool, selection, viewport, and history.',
    {},
    wrapHandler(bridge, 'state.get', () => ({}))
  );

  // 2. Visual Preview (returns native PNG image content block!)
  server.tool(
    'spritarium_render_preview',
    'Render a crisp nearest-neighbor PNG preview of a frame, component, or sprite sheet so you can visually inspect your pixel art.',
    {
      target: z.enum(['frame', 'component', 'spritesheet']).optional(),
      animationId: z.string().nullable().optional(),
      frameIndex: z.number().int().min(0).optional(),
      onlyLayerId: z.string().optional(),
      componentId: z.string().optional(),
      componentFrameIndex: z.number().int().min(0).optional(),
      scale: z.number().int().min(1).max(32).optional(),
      background: z.string().optional().describe('"checker" (default), "transparent", or hex color like "#1a1c2c"'),
      includeGrid: z.boolean().optional(),
      includeMetadata: z.boolean().optional().describe('Overlay pivot, hitboxes, hurtboxes, sockets & 9-slices'),
      layout: z.enum(['horizontal', 'vertical', 'grid']).optional(),
      padding: z.number().int().min(0).optional(),
    },
    async (args) => {
      try {
        const res = await bridge.call<{
          mimeType: 'image/png';
          base64: string;
          width: number;
          height: number;
          sourceWidth: number;
          sourceHeight: number;
          scale: number;
          target: string;
          metadata?: unknown;
        }>('preview.render', args);

        const info: Record<string, unknown> = {
          target: res.target,
          sourceSize: `${res.sourceWidth}x${res.sourceHeight}`,
          renderedSize: `${res.width}x${res.height}`,
          scale: res.scale,
        };
        if (res.metadata !== undefined) {
          info['metadata'] = res.metadata;
        }

        return {
          content: [
            { type: 'image' as const, data: res.base64, mimeType: 'image/png' as const },
            { type: 'text' as const, text: JSON.stringify(info, null, 2) },
          ],
        };
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 3. Read Pixels
  server.tool(
    'spritarium_read_pixels',
    'Read pixel data from a composed frame, specific layer cel, or component in compact ASCII grid, sparse pixel list, or base64 RGBA format, along with opaque bounds and color histogram.',
    {
      target: z.enum(['frame', 'layer', 'component']).optional(),
      frameIndex: z.number().int().min(0).optional(),
      layerId: z.string().optional(),
      componentId: z.string().optional(),
      componentFrameIndex: z.number().int().min(0).optional(),
      rect: rectSchema.optional(),
      format: z.enum(['ascii', 'sparse', 'rgba_b64']).optional(),
      maxPixels: z.number().int().min(1).max(20000).optional(),
    },
    wrapHandler(bridge, 'pixels.read')
  );

  // 4. Project Lifecycle
  server.tool(
    'spritarium_project',
    'Manage Spritarium project lifecycle: new, load_demo, open, save (dialog-free when path provided), close, rename, resize (canvas crop/pad or nearest-neighbor scale), configure (colorMode/tiledMode), recovery, or list_recent.',
    {
      action: z.enum([
        'new',
        'load_demo',
        'open',
        'save',
        'close',
        'rename',
        'resize',
        'configure',
        'recovery',
        'list_recent',
      ]),
      name: z.string().optional(),
      width: z.number().int().min(1).max(1024).optional(),
      height: z.number().int().min(1).max(1024).optional(),
      path: z.string().optional(),
      saveAs: z.boolean().optional(),
      palettePreset: z.string().optional(),
      palette: z.array(z.string()).optional(),
      colorMode: z.enum(['rgba', 'indexed']).optional(),
      tiledMode: z.enum(['none', 'x', 'y', 'both']).optional(),
      mode: z.enum(['canvas', 'scale']).optional(),
      anchor: z
        .enum([
          'top-left',
          'top',
          'top-right',
          'left',
          'center',
          'right',
          'bottom-left',
          'bottom',
          'bottom-right',
        ])
        .optional(),
      subAction: z.enum(['status', 'restore', 'dismiss']).optional(),
    },
    wrapHandler(bridge, 'project.action')
  );

  // 5. Draw Grid (PRIMARY LLM-friendly drawing tool!)
  server.tool(
    'spritarium_draw_grid',
    'Paint an entire 2D pixel grid in one call using rows of characters/tokens and a paletteMap (e.g. {".":"#00000000","o":"#1a1c2c","g":"#38d9a9"}). "." defaults to transparent. Best tool for authoring crisp pixel art sprites.',
    {
      frameIndex: z.number().int().min(0).optional(),
      layerId: z.string().optional(),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      rows: z.array(z.string()).min(1),
      paletteMap: z.record(z.string().nullable()),
      delimiter: z.enum(['char', 'whitespace']).optional(),
      clearFirst: z.boolean().optional(),
      replaceMode: z.enum(['over', 'replace']).optional(),
      mirrorX: z.boolean().optional(),
      mirrorY: z.boolean().optional(),
      tiledMode: z.enum(['none', 'x', 'y', 'both']).optional(),
    },
    wrapHandler(bridge, 'draw.grid')
  );

  // 6. Draw Pixels
  server.tool(
    'spritarium_draw_pixels',
    'Set or erase an explicit list of pixels [{ x, y, color, alpha? }]. Pass color: null or "transparent" to erase.',
    {
      frameIndex: z.number().int().min(0).optional(),
      layerId: z.string().optional(),
      pixels: z.array(
        z.object({
          x: z.number().int(),
          y: z.number().int(),
          color: z.string().nullable(),
          alpha: z.number().min(0).max(255).optional(),
        })
      ),
      mirrorX: z.boolean().optional(),
      mirrorY: z.boolean().optional(),
      tiledMode: z.enum(['none', 'x', 'y', 'both']).optional(),
    },
    wrapHandler(bridge, 'draw.pixels')
  );

  // 7. Draw Shape
  server.tool(
    'spritarium_draw_shape',
    'Draw a pixel-accurate geometric shape: line, rect, ellipse, or polygon (outline or filled).',
    {
      frameIndex: z.number().int().min(0).optional(),
      layerId: z.string().optional(),
      shape: z.enum(['line', 'rect', 'ellipse', 'polygon']),
      x0: z.number().optional(),
      y0: z.number().optional(),
      x1: z.number().optional(),
      y1: z.number().optional(),
      points: z.array(pointSchema).optional(),
      color: z.string().nullable(),
      filled: z.boolean().optional(),
      brushSize: z.number().int().min(1).max(32).optional(),
      mirrorX: z.boolean().optional(),
      mirrorY: z.boolean().optional(),
      tiledMode: z.enum(['none', 'x', 'y', 'both']).optional(),
    },
    wrapHandler(bridge, 'draw.shape')
  );

  // 8. Draw Stroke
  server.tool(
    'spritarium_draw_stroke',
    'Apply a freehand interpolated stroke using pencil, eraser, dither (bayer2/bayer4/checker), shading (lighten/darken along palette ramp), or custom-brush.',
    {
      frameIndex: z.number().int().min(0).optional(),
      layerId: z.string().optional(),
      tool: z.enum(['pencil', 'eraser', 'dither', 'shading', 'custom-brush']),
      points: z.array(pointSchema).min(1),
      color: z.string().nullable().optional(),
      secondaryColor: z.string().nullable().optional(),
      brushSize: z.number().int().min(1).max(32).optional(),
      pixelPerfect: z.boolean().optional(),
      ditherPattern: z.enum(['bayer2', 'bayer4', 'checker']).optional(),
      shadingMode: z.enum(['lighten', 'darken']).optional(),
      mirrorX: z.boolean().optional(),
      mirrorY: z.boolean().optional(),
      tiledMode: z.enum(['none', 'x', 'y', 'both']).optional(),
    },
    wrapHandler(bridge, 'draw.stroke')
  );

  // 9. Fill
  server.tool(
    'spritarium_draw_fill',
    'Flood fill (contiguous) or global color replace at (x, y). Pass color: null to erase matching region.',
    {
      frameIndex: z.number().int().min(0).optional(),
      layerId: z.string().optional(),
      x: z.number().int(),
      y: z.number().int(),
      color: z.string().nullable(),
      contiguous: z.boolean().optional(),
    },
    wrapHandler(bridge, 'draw.fill')
  );

  // 10. Transform Cel
  server.tool(
    'spritarium_draw_transform_cel',
    'High-level cel pixel operations: shift (move pixels with optional wrap), outline (1px 4/8-conn outside/inside outline), replace_color (cel/layer/project scope), clear, or import_image (from disk path or dataUrl).',
    {
      action: z.enum(['shift', 'outline', 'replace_color', 'clear', 'import_image']),
      frameIndex: z.number().int().min(0).optional(),
      layerId: z.string().optional(),
      dx: z.number().int().optional(),
      dy: z.number().int().optional(),
      wrap: z.boolean().optional(),
      color: z.string().optional(),
      connectivity: z.union([z.literal(4), z.literal(8)]).optional(),
      inside: z.boolean().optional(),
      oldColor: z.string().optional(),
      newColor: z.string().optional(),
      scope: z.enum(['cel', 'layer', 'project']).optional(),
      path: z.string().optional(),
      dataUrl: z.string().optional(),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      width: z.number().int().optional(),
      height: z.number().int().optional(),
      createLayer: z.boolean().optional(),
      layerName: z.string().optional(),
    },
    wrapHandler(bridge, 'draw.transform_cel')
  );

  // 11. Selection
  server.tool(
    'spritarium_selection',
    'Create, manipulate, copy/paste, flip, or RotSprite-rotate selections (rect, lasso, wand, all, clear, lift, move, commit, delete, copy, paste, flip, rotate).',
    {
      action: z.enum([
        'rect',
        'lasso',
        'wand',
        'all',
        'clear',
        'lift',
        'move',
        'commit',
        'delete',
        'copy',
        'paste',
        'flip',
        'rotate',
      ]),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      w: z.number().int().optional(),
      h: z.number().int().optional(),
      dx: z.number().int().optional(),
      dy: z.number().int().optional(),
      points: z.array(pointSchema).optional(),
      contiguous: z.boolean().optional(),
      tolerance: z.number().min(0).max(255).optional(),
      axis: z.enum(['h', 'v']).optional(),
      angleDeg: z.number().optional(),
    },
    wrapHandler(bridge, 'selection.action')
  );

  // 12. Custom Brush
  server.tool(
    'spritarium_custom_brush',
    'Capture a custom brush from the active selection/layer, define one directly from a pixel grid, or clear it.',
    {
      action: z.enum(['capture', 'set', 'clear']),
      name: z.string().optional(),
      rows: z.array(z.string()).optional(),
      paletteMap: z.record(z.string().nullable()).optional(),
    },
    wrapHandler(bridge, 'custom_brush.action')
  );

  // 13. Layers
  server.tool(
    'spritarium_layer',
    'Manage layers, groups, and metadata layers: create, update (name/visible/locked/alphaLock/opacity/blendMode/clippingMask/parentId/collapsed), select, duplicate, delete, move, reorder, merge_down, flatten.',
    {
      action: z.enum([
        'create',
        'update',
        'select',
        'duplicate',
        'delete',
        'move',
        'reorder',
        'merge_down',
        'flatten',
      ]),
      layerId: z.string().optional(),
      type: z.enum(['pixel', 'group', 'metadata']).optional(),
      name: z.string().optional(),
      visible: z.boolean().optional(),
      locked: z.boolean().optional(),
      alphaLock: z.boolean().optional(),
      opacity: z.number().min(0).max(1).optional(),
      parentId: z.string().nullable().optional(),
      collapsed: z.boolean().optional(),
      blendMode: z
        .enum(['normal', 'multiply', 'screen', 'overlay', 'add', 'darken', 'lighten'])
        .optional(),
      clippingMask: z.boolean().optional(),
      direction: z.enum(['up', 'down']).optional(),
      fromTopIndex: z.number().int().min(0).optional(),
      toTopIndex: z.number().int().min(0).optional(),
    },
    wrapHandler(bridge, 'layer.action')
  );

  // 14. Frames
  server.tool(
    'spritarium_frame',
    'Manage animation frames & timeline batch operations: select, add (with duplicateCurrent & count), delete, reorder, set_duration, apply_duration_all, clear_cel, reverse_range, scale_durations, clear_cel_range, duplicate_range.',
    {
      action: z.enum([
        'select',
        'add',
        'delete',
        'reorder',
        'set_duration',
        'apply_duration_all',
        'clear_cel',
        'reverse_range',
        'scale_durations',
        'clear_cel_range',
        'duplicate_range',
      ]),
      frameIndex: z.number().int().min(0).optional(),
      layerId: z.string().optional(),
      duplicateCurrent: z.boolean().optional(),
      count: z.number().int().min(1).max(64).optional(),
      durationMs: z.number().min(20).max(5000).optional(),
      fromIndex: z.number().int().min(0).optional(),
      toIndex: z.number().int().min(0).optional(),
      factor: z.number().positive().optional(),
    },
    wrapHandler(bridge, 'frame.action')
  );

  // 15. Linked Cels
  server.tool(
    'spritarium_cel_link',
    'Link or unlink cels across multiple frames on a layer so pixel edits automatically propagate.',
    {
      action: z.enum(['link', 'unlink']),
      layerId: z.string().optional(),
      frameIndices: z.array(z.number().int().min(0)).optional(),
      frameIndex: z.number().int().min(0).optional(),
    },
    wrapHandler(bridge, 'cel_link.action')
  );

  // 16. Animations (independent clips)
  server.tool(
    'spritarium_animation',
    'Manage independent animation clips (e.g. Idle, Walk, Attack): select, add, update, duplicate, delete, reorder, or transfer_frames.',
    {
      action: z.enum([
        'select',
        'add',
        'update',
        'duplicate',
        'delete',
        'reorder',
        'transfer_frames',
      ]),
      animationId: z.string().optional(),
      name: z.string().optional(),
      color: z.string().optional(),
      playbackMode: z.enum(['forward', 'reverse', 'pingpong']).optional(),
      duplicateCurrentFrame: z.boolean().optional(),
      fromIndex: z.number().int().min(0).optional(),
      toIndex: z.number().int().min(0).optional(),
      targetAnimationId: z.string().optional(),
      move: z.boolean().optional(),
    },
    wrapHandler(bridge, 'animation.action')
  );

  // 17. Playback & Onion Skin
  server.tool(
    'spritarium_playback',
    'Control animation playback (play, pause, toggle, step, set_mode) and configure onion skinning.',
    {
      action: z.enum(['play', 'pause', 'toggle', 'step', 'set_mode', 'configure_onion_skin']),
      delta: z.number().int().optional(),
      mode: z.enum(['forward', 'reverse', 'pingpong']).optional(),
      enabled: z.boolean().optional(),
      prevFrames: z.number().int().min(0).max(8).optional(),
      nextFrames: z.number().int().min(0).max(8).optional(),
      opacity: z.number().min(0.05).max(1).optional(),
      tint: z.boolean().optional(),
      allLayers: z.boolean().optional(),
      inFront: z.boolean().optional(),
      loop: z.boolean().optional(),
    },
    wrapHandler(bridge, 'playback.action')
  );

  // 18. Palette & Color
  server.tool(
    'spritarium_palette',
    'Manage active colors and project palette: set_colors, swap, eyedropper, add, remove, set, reorder, replace (live recolors indexed projects!), apply_preset, list_presets, generate_hue_ramp, extract_from_frame, import_file (.gpl/.pal/.hex), export_file.',
    {
      action: z.enum([
        'set_colors',
        'swap',
        'eyedropper',
        'add',
        'remove',
        'set',
        'reorder',
        'replace',
        'apply_preset',
        'list_presets',
        'generate_hue_ramp',
        'extract_from_frame',
        'import_file',
        'export_file',
      ]),
      primary: z.string().optional(),
      secondary: z.union([z.string(), z.boolean()]).optional(),
      color: z.string().optional(),
      colors: z.array(z.string()).optional(),
      index: z.number().int().min(0).optional(),
      fromIndex: z.number().int().min(0).optional(),
      toIndex: z.number().int().min(0).optional(),
      presetId: z.string().optional(),
      baseColor: z.string().optional(),
      darkSteps: z.number().int().min(0).max(8).optional(),
      lightSteps: z.number().int().min(0).max(8).optional(),
      frameIndex: z.number().int().min(0).optional(),
      maxColors: z.number().int().min(1).max(64).optional(),
      apply: z.boolean().optional(),
      replace: z.boolean().optional(),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      path: z.string().optional(),
      format: z.enum(['gpl', 'hex']).optional(),
    },
    wrapHandler(bridge, 'palette.action')
  );

  // 19. Reusable & Animated Components + Global Library
  server.tool(
    'spritarium_component',
    'Create, edit, animate, and organize reusable components & the cross-project Global Library.',
    {
      action: z.enum([
        'create_from_selection',
        'create_blank',
        'update_meta',
        'delete',
        'enter_edit',
        'exit_edit',
        'select_frame',
        'add_frame',
        'delete_frame',
        'set_frame_duration',
        'save_to_global',
        'import_from_global',
        'delete_from_global',
        'list_global',
      ]),
      componentId: z.string().optional(),
      globalId: z.string().optional(),
      name: z.string().optional(),
      width: z.number().int().min(1).max(128).optional(),
      height: z.number().int().min(1).max(128).optional(),
      folder: z.string().optional(),
      tags: z.array(z.string()).optional(),
      frameIndex: z.number().int().min(0).optional(),
      duplicateCurrent: z.boolean().optional(),
      durationMs: z.number().min(20).max(5000).optional(),
    },
    wrapHandler(bridge, 'component.action')
  );

  // 20. Component Instances
  server.tool(
    'spritarium_instance',
    'Place, select, transform, delete, or rasterize live component instances on frames.',
    {
      action: z.enum(['instantiate', 'select', 'update', 'delete', 'rasterize']),
      componentId: z.string().optional(),
      instanceId: z.string().nullable().optional(),
      layerId: z.string().optional(),
      allFrames: z.boolean().optional(),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      flipX: z.boolean().optional(),
      flipY: z.boolean().optional(),
      opacity: z.number().min(0).max(1).optional(),
      frameOffset: z.number().int().optional(),
      animated: z.boolean().optional(),
    },
    wrapHandler(bridge, 'instance.action')
  );

  // 21. Game Pipeline Metadata
  server.tool(
    'spritarium_metadata',
    'Manage game-dev metadata: project pivot (coords or preset "center"/"bottom-center"), per-frame hitboxes & hurtboxes, sockets, and project 9-slice guides.',
    {
      action: z.enum([
        'set_pivot',
        'add_box',
        'update_box',
        'delete_box',
        'add_socket',
        'update_socket',
        'delete_socket',
        'add_slice',
        'update_slice',
        'delete_slice',
        'set_overlay',
        'set_submode',
        'select',
      ]),
      frameIndex: z.number().int().min(0).optional(),
      kind: z.enum(['hitbox', 'hurtbox']).optional(),
      id: z.string().nullable().optional(),
      name: z.string().optional(),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      w: z.number().int().min(1).optional(),
      h: z.number().int().min(1).optional(),
      left: z.number().int().min(0).optional(),
      right: z.number().int().min(0).optional(),
      top: z.number().int().min(0).optional(),
      bottom: z.number().int().min(0).optional(),
      color: z.string().optional(),
      preset: z.enum(['center', 'bottom-center']).optional(),
      clear: z.boolean().optional(),
      visible: z.boolean().optional(),
      submode: z.enum(['hitbox', 'hurtbox', 'socket', 'pivot', 'slice']).optional(),
    },
    wrapHandler(bridge, 'metadata.action')
  );

  // 22. Reference Board
  server.tool(
    'spritarium_reference',
    'Manage reference images & PureRef-style floating reference window: add_from_file, add_from_data_url, snapshot_frame, update, delete, set_floating.',
    {
      action: z.enum([
        'add_from_file',
        'add_from_data_url',
        'snapshot_frame',
        'update',
        'delete',
        'set_floating',
      ]),
      referenceId: z.string().nullable().optional(),
      path: z.string().optional(),
      dataUrl: z.string().optional(),
      name: z.string().optional(),
      width: z.number().int().optional(),
      height: z.number().int().optional(),
      opacity: z.number().min(0.05).max(1).optional(),
      flipX: z.boolean().optional(),
      showOnCanvas: z.boolean().optional(),
      canvasOffsetX: z.number().int().optional(),
      canvasOffsetY: z.number().int().optional(),
      canvasScale: z.number().min(0.1).max(10).optional(),
    },
    wrapHandler(bridge, 'reference.action')
  );

  // 23. History (Undo / Redo / Jump)
  server.tool(
    'spritarium_history',
    'Inspect undo/redo history or perform undo, redo, or jump directly to any history snapshot index.',
    {
      action: z.enum(['list', 'undo', 'redo', 'jump']),
      steps: z.number().int().min(1).max(100).optional(),
      index: z.number().int().min(0).optional(),
    },
    wrapHandler(bridge, 'history.action')
  );

  // 24. Export Assets
  server.tool(
    'spritarium_export',
    'Export Sprite Sheet (PNG + JSON), Animated GIF, single PNG, or PNG Sequence directly to disk (no OS dialogs) or return base64.',
    {
      format: z.enum(['spritesheet', 'gif', 'png', 'png-sequence']),
      outputPath: z.string().optional(),
      outputDir: z.string().optional(),
      returnBase64: z.boolean().optional(),
      layout: z.enum(['horizontal', 'vertical', 'grid']).optional(),
      scale: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8)]).optional(),
      padding: z.number().int().min(0).optional(),
      includeJson: z.boolean().optional(),
      animationId: z.string().nullable().optional(),
      splitByAnimation: z.boolean().optional(),
      splitByLayer: z.boolean().optional(),
      includeMetadata: z.boolean().optional(),
    },
    wrapHandler(bridge, 'export.asset')
  );

  // 25. UI & Viewport Control
  server.tool(
    'spritarium_ui',
    'Control the Spritarium UI: active tool, tool options, zoom/pan/grid/preview viewport, right dock/timeline layout, language (en/es), and opening/closing modals.',
    {
      action: z.enum([
        'set_tool',
        'set_tool_options',
        'set_viewport',
        'set_layout',
        'set_language',
        'open_modal',
        'close_modals',
      ]),
      tool: z
        .enum([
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
        ])
        .optional(),
      brushSize: z.number().int().min(1).max(32).optional(),
      pixelPerfect: z.boolean().optional(),
      shapeFilled: z.boolean().optional(),
      mirrorX: z.boolean().optional(),
      mirrorY: z.boolean().optional(),
      bucketContiguous: z.boolean().optional(),
      wandContiguous: z.boolean().optional(),
      ditherPattern: z.enum(['bayer2', 'bayer4', 'checker']).optional(),
      shadingMode: z.enum(['lighten', 'darken']).optional(),
      metadataSubmode: z.enum(['hitbox', 'hurtbox', 'socket', 'pivot', 'slice']).optional(),
      showMetadataOverlay: z.boolean().optional(),
      zoom: z.number().min(1).max(40).optional(),
      panX: z.number().optional(),
      panY: z.number().optional(),
      fit: z.boolean().optional(),
      showGrid: z.boolean().optional(),
      showPreviewWindow: z.boolean().optional(),
      previewScale: z.number().int().min(1).max(12).optional(),
      rightDockTab: z.enum(['layers', 'components', 'references', 'history']).optional(),
      rightDockCollapsed: z.boolean().optional(),
      rightDockWidth: z.number().int().min(240).max(480).optional(),
      timelineCollapsed: z.boolean().optional(),
      timelineHeight: z.number().int().min(150).max(420).optional(),
      reset: z.boolean().optional(),
      language: z.enum(['en', 'es']).optional(),
      modal: z
        .enum(['new-project', 'export', 'shortcuts', 'about', 'settings', 'help'])
        .optional(),
      sectionId: z.string().optional(),
    },
    wrapHandler(bridge, 'ui.action')
  );

  // 26. Atomic Batch Execution
  server.tool(
    'spritarium_batch',
    'Execute multiple Spritarium RPC commands in sequence. By default wraps the entire batch into a SINGLE undo step (singleUndo: true) so Ctrl+Z reverts the whole batch cleanly. Use raw RPC method names (e.g. "layer.action", "draw.grid", "frame.action", "metadata.action").',
    {
      commands: z
        .array(
          z.object({
            method: z.string(),
            params: z.record(z.unknown()).optional(),
          })
        )
        .min(1),
      singleUndo: z.boolean().optional(),
      undoLabel: z.string().optional(),
      stopOnError: z.boolean().optional(),
    },
    wrapHandler(bridge, 'batch')
  );
}
