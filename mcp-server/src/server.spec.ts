import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import type { BridgeClient } from './bridge-client.js';
import { createSpritariumMcpServer } from './index.js';

describe('Spritarium MCP Server', () => {
  it('registers all 26 tools, 3 resources, and 2 prompts and returns native PNG blocks', async () => {
    const callMock = vi.fn(async (method: string, params: Record<string, unknown>) => {
      if (method === 'preview.render') {
        return {
          mimeType: 'image/png',
          base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          width: 16,
          height: 16,
          sourceWidth: 1,
          sourceHeight: 1,
          scale: 16,
          target: 'frame',
        };
      }
      if (method === 'palette.action' && params['action'] === 'list_presets') {
        return { presets: [{ id: 'pico-8', name: 'PICO-8', colors: ['#000000'] }] };
      }
      return { ok: true, method, params };
    });

    const fakeBridge = {
      call: callMock,
      health: vi.fn(async () => ({ ok: true })),
    } as unknown as BridgeClient;

    const mcpServer = createSpritariumMcpServer(fakeBridge);
    const client = new Client({ name: 'test-client', version: '1.0.0' });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const toolsRes = await client.listTools();
      expect(toolsRes.tools.length).toBe(26);
      const toolNames = toolsRes.tools.map((t) => t.name);
      expect(toolNames).toContain('spritarium_get_state');
      expect(toolNames).toContain('spritarium_render_preview');
      expect(toolNames).toContain('spritarium_draw_grid');
      expect(toolNames).toContain('spritarium_batch');
      expect(toolNames).toContain('spritarium_export');

      const resourcesRes = await client.listResources();
      expect(resourcesRes.resources.length).toBe(3);

      const promptsRes = await client.listPrompts();
      expect(promptsRes.prompts.length).toBe(2);

      // Call render_preview -> returns native image/png block + metadata text block
      const previewRes = await client.callTool({
        name: 'spritarium_render_preview',
        arguments: { target: 'frame', scale: 16, includeMetadata: true },
      });
      const content = previewRes.content as Array<{ type: string; mimeType?: string; data?: string; text?: string }>;
      expect(content[0].type).toBe('image');
      expect(content[0].mimeType).toBe('image/png');
      expect(content[0].data).toBeTruthy();
      expect(content[1].type).toBe('text');

      // Call draw_grid
      const gridRes = await client.callTool({
        name: 'spritarium_draw_grid',
        arguments: {
          rows: ['.o.', 'ooo', '.o.'],
          paletteMap: { o: '#38d9a9' },
        },
      });
      expect(gridRes.isError).toBeFalsy();
      expect(callMock).toHaveBeenCalledWith(
        'draw.grid',
        expect.objectContaining({ rows: ['.o.', 'ooo', '.o.'] })
      );

      // Read workflow guide resource
      const guideRes = await client.readResource({ uri: 'spritarium://guide/agent-workflow' });
      expect(guideRes.contents[0].text).toContain('Spritarium AI Agent Workflow Guide');
      const presetRes = await client.readResource({ uri: 'spritarium://palettes/presets' });
      expect(presetRes.contents[0].text).toContain('pico-8');

      // Get prompt
      const prompt = await client.getPrompt({
        name: 'animate_character_cycle',
        arguments: { cycleName: 'Walk', frameCount: '4', durationMs: '100' },
      });
      expect(prompt.messages[0].role).toBe('user');
    } finally {
      await client.close();
      await mcpServer.close();
    }
  });
});
