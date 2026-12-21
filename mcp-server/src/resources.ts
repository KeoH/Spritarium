import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { BridgeClient } from './bridge-client.js';

const AGENT_WORKFLOW_GUIDE = `# Spritarium AI Agent Workflow Guide

Spritarium is a live pixel art & sprite animation studio controlled via MCP.

## Recommended Workflow
1. **Inspect**: Call \`spritarium_get_state\` to see the current project, layers, animations, active animation frames, palette, and active selection.
2. **Plan & Batch**: Group related edits into \`spritarium_batch\` (e.g. create layers, draw art, add outline, set pivot/hitboxes) with \`singleUndo: true\` so the user can revert your entire step with a single Ctrl+Z.
3. **Draw with Grids**: Prefer \`spritarium_draw_grid\` for characters, props, and icons — author clean 2D ASCII rows paired with a \`paletteMap\`, using \`.\` for transparent pixels.
4. **Add Polish**: Use \`spritarium_draw_transform_cel\` (\`action: "outline"\`) for crisp 1px outlines, \`spritarium_palette\` (\`generate_hue_ramp\`) for vibrant shadows/highlights, and \`spritarium_draw_stroke\` (\`tool: "shading"\` or \`"dither"\`) for texture.
5. **Animate**: Create independent clips with \`spritarium_animation\` (\`add\`, \`update\`, \`duplicate\`, \`delete\`, \`reorder\`, \`transfer_frames\`). Inside the active animation, use \`spritarium_frame\` (\`duplicateCurrent: true\`) + \`spritarium_draw_transform_cel\` (\`shift\`) or localized \`draw_grid\` edits.
6. **Visual Verification**: Call \`spritarium_render_preview\` (with \`includeMetadata: true\` when placing hitboxes/hurtboxes/sockets/pivot) to inspect the actual rendered PNG and iterate if anything looks off.
7. **Export**: Use \`spritarium_export\` with \`outputPath\` or \`outputDir\` to write Sprite Sheets (+ JSON), GIFs, PNGs, or PNG sequences directly to disk with no blocking dialogs.

## Raw RPC Method Names (for \`spritarium_batch\`)
\`state.get\`, \`preview.render\`, \`pixels.read\`, \`project.action\`, \`draw.grid\`, \`draw.pixels\`, \`draw.shape\`, \`draw.stroke\`, \`draw.fill\`, \`draw.transform_cel\`, \`selection.action\`, \`custom_brush.action\`, \`layer.action\`, \`frame.action\`, \`cel_link.action\`, \`animation.action\`, \`playback.action\`, \`palette.action\`, \`component.action\`, \`instance.action\`, \`metadata.action\`, \`reference.action\`, \`history.action\`, \`export.asset\`, \`ui.action\`.
`;

export function registerSpritariumResources(server: McpServer, bridge: BridgeClient): void {
  server.resource(
    'state',
    'spritarium://state',
    {
      description: 'Live JSON snapshot of the open Spritarium project, layers, animations, frames, palette, components, and metadata.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const state = await bridge.call('state.get', {});
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(state, null, 2),
          },
        ],
      };
    }
  );

  server.resource(
    'palette-presets',
    'spritarium://palettes/presets',
    {
      description: 'Built-in pixel art palette presets available in Spritarium (Sweetie 16, PICO-8, Endesga 32, Game Boy, Spritarium 16).',
      mimeType: 'application/json',
    },
    async (uri) => {
      const presets = await bridge.call('palette.action', { action: 'list_presets' });
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(presets, null, 2),
          },
        ],
      };
    }
  );

  server.resource(
    'agent-workflow-guide',
    'spritarium://guide/agent-workflow',
    {
      description: 'Concise best-practices guide for AI agents authoring pixel art and animations in Spritarium.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: AGENT_WORKFLOW_GUIDE,
        },
      ],
    })
  );

  server.prompt(
    'create_sprite_asset',
    'Create a complete game-ready pixel art sprite asset with layered art, outline, pivot, hitboxes, and visual inspection.',
    {
      subject: z.string(),
      width: z.string().optional(),
      height: z.string().optional(),
      palettePreset: z.string().optional(),
      animations: z.string().optional(),
    },
    ({ subject, width, height, palettePreset, animations }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Create a polished pixel art sprite asset for: "${subject}".`,
              `Canvas size: ${width ?? '32'}x${height ?? '32'} px.`,
              palettePreset ? `Use palette preset: "${palettePreset}".` : 'Choose a cohesive limited pixel art palette (e.g. sweetie-16 or pico-8).',
              animations ? `Include animation tags/cycles: ${animations}.` : 'Include at least a clean Idle pose (or 2-4 frame Idle bob).',
              'Use separate layers (e.g. Body, Details/Highlights, Shadow), draw crisp art with spritarium_draw_grid, apply a clean 1px outline, configure pivot (bottom-center) and hurtbox metadata, then call spritarium_render_preview with includeMetadata: true to visually inspect and refine the result.',
            ].join('\n'),
          },
        },
      ],
    })
  );

  server.prompt(
    'animate_character_cycle',
    'Animate a multi-frame sprite cycle on the currently open Spritarium project and verify it with preview renders.',
    {
      cycleName: z.string(),
      frameCount: z.string().optional(),
      durationMs: z.string().optional(),
    },
    ({ cycleName, frameCount, durationMs }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Inspect the current Spritarium project using spritarium_get_state and spritarium_render_preview.`,
              `Create a "${cycleName}" animation cycle with ${frameCount ?? '4'} frames at ${durationMs ?? '120'}ms per frame.`,
              'Use spritarium_animation (add) to create the clip, spritarium_frame (duplicateCurrent: true) to add frames, adjust silhouettes/limbs cleanly per frame, and inspect each frame + a horizontal spritesheet via spritarium_render_preview.',
            ].join('\n'),
          },
        },
      ],
    })
  );
}
