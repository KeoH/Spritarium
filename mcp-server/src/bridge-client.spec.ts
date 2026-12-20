import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeClient, BridgeError } from './bridge-client.js';

interface MockServer {
  server: http.Server;
  url: string;
  setToken: (token: string) => void;
  calls: Array<{ method: string; params: Record<string, unknown> }>;
  close: () => Promise<void>;
}

async function startMockBridge(initialToken: string): Promise<MockServer> {
  let activeToken = initialToken;
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];

  const server = http.createServer(async (req, res) => {
    const auth = req.headers.authorization;
    if (auth !== `Bearer ${activeToken}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Bad token' } }));
      return;
    }

    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, app: 'spritarium', webviewReady: true }));
      return;
    }

    if (req.method === 'POST' && req.url === '/rpc') {
      let body = '';
      for await (const chunk of req) {
        body += String(chunk);
      }
      const parsed = JSON.parse(body) as { method: string; params: Record<string, unknown> };
      calls.push({ method: parsed.method, params: parsed.params });

      if (parsed.method === 'fail.me') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: false,
            error: { code: 'NO_ACTIVE_PROJECT', message: 'Open a project first.' },
          })
        );
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { echoed: parsed.method, params: parsed.params } }));
      return;
    }

    res.writeHead(404);
    res.end('{}');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return {
    server,
    url: `http://127.0.0.1:${addr.port}`,
    setToken: (t) => {
      activeToken = t;
    },
    calls,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe('BridgeClient', () => {
  const tempDirs: string[] = [];
  const mocks: MockServer[] = [];

  afterEach(async () => {
    for (const m of mocks.splice(0)) {
      await m.close();
    }
    for (const d of tempDirs.splice(0)) {
      await fs.rm(d, { recursive: true, force: true });
    }
  });

  async function writeBridgeJson(url: string, token: string): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spritarium-mcp-test-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'bridge.json');
    await fs.writeFile(filePath, JSON.stringify({ version: 1, url, token }), 'utf8');
    return filePath;
  }

  it('discovers bridge.json, calls /health and /rpc, and propagates app errors', async () => {
    const mock = await startMockBridge('token_1');
    mocks.push(mock);
    const bridgeFile = await writeBridgeJson(mock.url, 'token_1');

    const client = new BridgeClient({ bridgeFile, url: '', token: '' });
    const health = await client.health();
    expect(health['ok']).toBe(true);

    const res = await client.call<{ echoed: string }>('state.get', { a: 1 });
    expect(res.echoed).toBe('state.get');

    await expect(client.call('fail.me', {})).rejects.toMatchObject({
      code: 'NO_ACTIVE_PROJECT',
      message: 'Open a project first.',
    });
  });

  it('reloads bridge.json and retries automatically on 401 token rotation', async () => {
    const mock = await startMockBridge('old_token');
    mocks.push(mock);
    const bridgeFile = await writeBridgeJson(mock.url, 'old_token');

    const client = new BridgeClient({ bridgeFile, url: '', token: '' });
    await client.call('state.get', {});

    // Simulate user rotating token in Settings
    mock.setToken('new_token');
    await fs.writeFile(bridgeFile, JSON.stringify({ version: 1, url: mock.url, token: 'new_token' }), 'utf8');

    const res = await client.call<{ echoed: string }>('state.get', { rotated: true });
    expect(res.echoed).toBe('state.get');
    expect(mock.calls).toHaveLength(2);
  });

  it('throws clear BridgeError when discovery file is missing', async () => {
    const client = new BridgeClient({
      bridgeFile: '/tmp/nonexistent-spritarium-bridge-12345.json',
      url: '',
      token: '',
    });
    await expect(client.call('state.get', {})).rejects.toBeInstanceOf(BridgeError);
    await expect(client.call('state.get', {})).rejects.toMatchObject({
      code: 'BRIDGE_NOT_FOUND',
    });
  });
});
