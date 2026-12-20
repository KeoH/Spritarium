import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { AgentControllerService } from './agent-controller.service';
import {
  AgentActivityEntry,
  AgentBridgeStatus,
  AgentCommandError,
  AgentRpcRequest,
  AgentRpcResult,
} from './agent-protocol';

declare global {
  interface Window {
    __SPRITARIUM_AGENT__?: {
      dispatch: (method: string, params?: Record<string, unknown>) => Promise<AgentRpcResult>;
      listMethods: () => string[];
      getState: () => Promise<AgentRpcResult>;
    };
  }
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const MAX_ACTIVITY_ENTRIES = 20;

@Injectable({ providedIn: 'root' })
export class AgentBridgeService {
  private readonly controller = inject(AgentControllerService);
  private readonly destroyRef = inject(DestroyRef);

  readonly isTauri = signal<boolean>(isTauriRuntime());
  readonly status = signal<AgentBridgeStatus | null>(null);
  readonly recentActivity = signal<AgentActivityEntry[]>([]);

  private initialized = false;
  private unlistenRpc: (() => void) | null = null;

  constructor() {
    this.init();
    this.destroyRef.onDestroy(() => {
      if (this.unlistenRpc) {
        this.unlistenRpc();
        this.unlistenRpc = null;
      }
      if (typeof window !== 'undefined' && window.__SPRITARIUM_AGENT__) {
        delete window.__SPRITARIUM_AGENT__;
      }
    });
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    this.isTauri.set(isTauriRuntime());
    this.exposeWindowApi();

    if (this.isTauri()) {
      void this.connectTauriBridge();
    }
  }

  private exposeWindowApi(): void {
    if (typeof window === 'undefined') return;
    window.__SPRITARIUM_AGENT__ = {
      dispatch: (method: string, params?: Record<string, unknown>) =>
        this.executeRpc(method, params),
      listMethods: () => this.controller.listMethods(),
      getState: () => this.executeRpc('state.get', {}),
    };
  }

  private async connectTauriBridge(): Promise<void> {
    try {
      const [{ invoke }, { listen }] = await Promise.all([
        import('@tauri-apps/api/core'),
        import('@tauri-apps/api/event'),
      ]);

      this.unlistenRpc = await listen<AgentRpcRequest>('agent:rpc-request', async (event) => {
        const req = event.payload;
        if (!req || !req.requestId || !req.method) return;

        const outcome = await this.executeRpc(req.method, req.params, req.requestId);
        try {
          await invoke('agent_bridge_respond', {
            requestId: req.requestId,
            ok: outcome.ok,
            result: outcome.ok ? (outcome.result ?? null) : null,
            error: outcome.ok ? null : (outcome.error ?? null),
          });
        } catch {
          // Ignore response errors if bridge stopped mid-flight
        }
        void this.refreshStatus();
      });

      await invoke('agent_bridge_set_ready');
      await this.refreshStatus();
    } catch {
      // Ignore bridge setup failures outside live Tauri runtime
    }
  }

  async executeRpc(
    method: string,
    params?: Record<string, unknown>,
    id?: string
  ): Promise<AgentRpcResult> {
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const entryId = id ?? `web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      const result = await this.controller.dispatch(method, params);
      const durationMs = Math.max(
        0,
        Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start)
      );
      this.recordActivity({
        id: entryId,
        method,
        ok: true,
        durationMs,
        timestamp: Date.now(),
      });
      return { ok: true, result };
    } catch (err) {
      const durationMs = Math.max(
        0,
        Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start)
      );
      const errorPayload =
        err instanceof AgentCommandError
          ? err.toPayload()
          : {
              code: 'INTERNAL_ERROR' as const,
              message: err instanceof Error ? err.message : String(err),
            };
      this.recordActivity({
        id: entryId,
        method,
        ok: false,
        durationMs,
        timestamp: Date.now(),
        errorMessage: errorPayload.message,
      });
      return { ok: false, error: errorPayload };
    }
  }

  private recordActivity(entry: AgentActivityEntry): void {
    this.recentActivity.update((curr) => [entry, ...curr].slice(0, MAX_ACTIVITY_ENTRIES));
  }

  async refreshStatus(): Promise<AgentBridgeStatus | null> {
    if (!this.isTauri()) return null;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const st = await invoke<AgentBridgeStatus>('agent_bridge_get_status');
      this.status.set(st);
      return st;
    } catch {
      return null;
    }
  }

  async setEnabled(enabled: boolean): Promise<AgentBridgeStatus | null> {
    if (!this.isTauri()) return null;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const st = await invoke<AgentBridgeStatus>('agent_bridge_set_enabled', { enabled });
      this.status.set(st);
      return st;
    } catch {
      return null;
    }
  }

  async regenerateToken(): Promise<AgentBridgeStatus | null> {
    if (!this.isTauri()) return null;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const st = await invoke<AgentBridgeStatus>('agent_bridge_regenerate_token');
      this.status.set(st);
      return st;
    } catch {
      return null;
    }
  }

  buildMcpConfigSnippet(override?: { command: string; args: string[] }): string {
    const st = this.status();
    const command = override?.command ?? st?.mcpCommand ?? 'spritarium';
    const args = override?.args ?? st?.mcpArgs ?? ['--mcp'];
    return JSON.stringify(
      {
        mcpServers: {
          spritarium: {
            command,
            args,
          },
        },
      },
      null,
      2
    );
  }
}
