#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { BridgeClient } from './bridge-client.js';
import { registerSpritariumResources } from './resources.js';
import { registerSpritariumTools } from './tools.js';

export function createSpritariumMcpServer(bridge = new BridgeClient()): McpServer {
  const server = new McpServer({
    name: 'spritarium',
    version: '0.1.0',
  });
  registerSpritariumTools(server, bridge);
  registerSpritariumResources(server, bridge);
  return server;
}

async function main(): Promise<void> {
  const bridge = new BridgeClient();
  const server = createSpritariumMcpServer(bridge);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('[spritarium-mcp] Connected via stdio.\n');
}

const isDirectEntry =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop() ?? '__never__');

if (isDirectEntry) {
  main().catch((err) => {
    process.stderr.write(`[spritarium-mcp] Fatal error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
