// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentBridgeService } from './agent-bridge.service';

describe('AgentBridgeService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('exposes window.__SPRITARIUM_AGENT__ in web mode, records activity, and builds MCP config', async () => {
    const bridge = TestBed.inject(AgentBridgeService);
    expect(bridge.isTauri()).toBe(false);
    expect(window.__SPRITARIUM_AGENT__).toBeDefined();
    expect(window.__SPRITARIUM_AGENT__!.listMethods().length).toBe(26);

    const stateRes = await window.__SPRITARIUM_AGENT__!.getState();
    expect(stateRes.ok).toBe(true);
    expect(bridge.recentActivity().length).toBe(1);
    expect(bridge.recentActivity()[0].method).toBe('state.get');

    const badRes = await window.__SPRITARIUM_AGENT__!.dispatch('invalid.method');
    expect(badRes.ok).toBe(false);
    expect(badRes.error?.code).toBe('UNKNOWN_COMMAND');
    expect(bridge.recentActivity().length).toBe(2);

    const defaultSnippet = JSON.parse(bridge.buildMcpConfigSnippet()) as {
      mcpServers: { spritarium: { command: string; args: string[] } };
    };
    expect(defaultSnippet.mcpServers.spritarium.command).toBe('spritarium');
    expect(defaultSnippet.mcpServers.spritarium.args).toEqual(['--mcp']);

    bridge.status.set({
      enabled: true,
      running: true,
      webviewReady: true,
      host: '127.0.0.1',
      port: 42891,
      url: 'http://127.0.0.1:42891',
      discoveryPath: '/home/u/.spritarium/bridge.json',
      token: 'abc',
      tokenPreview: 'abc...abc',
      requestCount: 0,
      lastRequestAt: null,
      mcpCommand: '/opt/Spritarium.AppImage',
      mcpArgs: ['--mcp'],
    });
    const resolvedSnippet = JSON.parse(bridge.buildMcpConfigSnippet()) as {
      mcpServers: { spritarium: { command: string; args: string[] } };
    };
    expect(resolvedSnippet.mcpServers.spritarium.command).toBe('/opt/Spritarium.AppImage');
    expect(resolvedSnippet.mcpServers.spritarium.args).toEqual(['--mcp']);

    const overrideSnippet = JSON.parse(
      bridge.buildMcpConfigSnippet({
        command: 'node',
        args: ['/opt/spritarium/mcp-server/dist/index.js'],
      })
    ) as {
      mcpServers: { spritarium: { command: string; args: string[] } };
    };
    expect(overrideSnippet.mcpServers.spritarium.command).toBe('node');
    expect(overrideSnippet.mcpServers.spritarium.args[0]).toBe('/opt/spritarium/mcp-server/dist/index.js');
  });
});
