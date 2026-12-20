import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export interface BridgeDiscovery {
  version: number;
  pid?: number;
  host?: string;
  port?: number;
  url: string;
  token: string;
  startedAt?: number;
}

export interface BridgeRpcResponse<T = unknown> {
  id?: string;
  ok: boolean;
  result?: T;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface BridgeClientOptions {
  bridgeFile?: string;
  url?: string;
  token?: string;
  defaultTimeoutMs?: number;
}

export class BridgeError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status?: number,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'BridgeError';
  }
}

export function resolveDefaultBridgeFile(): string {
  const override = process.env['SPRITARIUM_BRIDGE_FILE'];
  if (override && override.trim().length > 0) {
    return override.trim();
  }
  return path.join(os.homedir(), '.spritarium', 'bridge.json');
}

export class BridgeClient {
  private readonly bridgeFile: string;
  private readonly envUrl?: string;
  private readonly envToken?: string;
  private readonly defaultTimeoutMs: number;
  private cached: BridgeDiscovery | null = null;

  constructor(options: BridgeClientOptions = {}) {
    this.bridgeFile = options.bridgeFile ?? resolveDefaultBridgeFile();
    this.envUrl = options.url ?? process.env['SPRITARIUM_BRIDGE_URL'];
    this.envToken = options.token ?? process.env['SPRITARIUM_BRIDGE_TOKEN'];
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
  }

  private async resolveConnection(forceReload = false): Promise<{ url: string; token: string }> {
    if (this.envUrl && this.envToken) {
      return {
        url: this.envUrl.replace(/\/+$/, ''),
        token: this.envToken,
      };
    }

    if (!forceReload && this.cached) {
      return {
        url: this.cached.url.replace(/\/+$/, ''),
        token: this.cached.token,
      };
    }

    try {
      const raw = await fs.readFile(this.bridgeFile, 'utf8');
      const parsed = JSON.parse(raw) as Partial<BridgeDiscovery>;
      if (typeof parsed.url !== 'string' || typeof parsed.token !== 'string') {
        throw new BridgeError(
          'INVALID_DISCOVERY',
          `Bridge discovery file "${this.bridgeFile}" is missing "url" or "token".`
        );
      }
      this.cached = parsed as BridgeDiscovery;
      return {
        url: parsed.url.replace(/\/+$/, ''),
        token: parsed.token,
      };
    } catch (err) {
      if (err instanceof BridgeError) throw err;
      throw new BridgeError(
        'BRIDGE_NOT_FOUND',
        `Spritarium bridge is not running or disabled (could not read "${this.bridgeFile}"). Open Spritarium and verify "Enable local agent bridge" is turned on in Settings.`
      );
    }
  }

  private isConnectionError(err: unknown): boolean {
    if (!(err instanceof Error)) return false;
    const msg = err.message.toLowerCase();
    const cause = (err as { cause?: { code?: string } }).cause;
    return (
      cause?.code === 'ECONNREFUSED' ||
      cause?.code === 'ECONNRESET' ||
      msg.includes('fetch failed') ||
      msg.includes('econnrefused')
    );
  }

  async health(): Promise<Record<string, unknown>> {
    const conn = await this.resolveConnection();
    const res = await fetch(`${conn.url}/health`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${conn.token}`,
      },
    });
    const payload = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      throw new BridgeError(
        'HEALTH_FAILED',
        String((payload['error'] as { message?: string } | undefined)?.message ?? `HTTP ${res.status}`),
        res.status
      );
    }
    return payload;
  }

  async call<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = this.defaultTimeoutMs
  ): Promise<T> {
    let retried = false;
    while (true) {
      const conn = await this.resolveConnection(retried);
      let res: Response;
      try {
        res = await fetch(`${conn.url}/rpc`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${conn.token}`,
          },
          body: JSON.stringify({
            method,
            params,
            timeoutMs,
          }),
        });
      } catch (err) {
        if (!retried && !this.envUrl && this.isConnectionError(err)) {
          retried = true;
          this.cached = null;
          continue;
        }
        throw new BridgeError(
          'BRIDGE_UNREACHABLE',
          `Could not connect to Spritarium bridge at ${conn.url}. Make sure Spritarium is running and the AI Agent Bridge is enabled in Settings.`
        );
      }

      if (res.status === 401 && !retried && !this.envToken) {
        // Token may have been rotated in Settings; re-read bridge.json once
        retried = true;
        this.cached = null;
        continue;
      }

      let data: BridgeRpcResponse<T>;
      try {
        data = (await res.json()) as BridgeRpcResponse<T>;
      } catch {
        throw new BridgeError('INVALID_RESPONSE', `Invalid JSON response (HTTP ${res.status}).`, res.status);
      }

      if (!res.ok || !data.ok) {
        const code = data.error?.code ?? `HTTP_${res.status}`;
        const message =
          data.error?.message ?? `Spritarium command "${method}" failed (HTTP ${res.status}).`;
        throw new BridgeError(code, message, res.status, data.error?.details);
      }

      return data.result as T;
    }
  }
}
