export type AgentErrorCode =
  | 'UNKNOWN_COMMAND'
  | 'INVALID_PARAMS'
  | 'NO_ACTIVE_PROJECT'
  | 'LAYER_LOCKED'
  | 'NOT_FOUND'
  | 'IO_ERROR'
  | 'INTERNAL_ERROR';

export interface AgentError {
  code: AgentErrorCode;
  message: string;
  details?: unknown;
}

export class AgentCommandError extends Error {
  constructor(
    public readonly code: AgentErrorCode,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'AgentCommandError';
  }

  toPayload(): AgentError {
    const out: AgentError = {
      code: this.code,
      message: this.message,
    };
    if (this.details !== undefined) {
      out.details = this.details;
    }
    return out;
  }
}

export interface AgentRpcRequest {
  requestId: string;
  method: string;
  params?: Record<string, unknown>;
}

export interface AgentRpcResult {
  ok: boolean;
  result?: unknown;
  error?: AgentError;
}

export interface AgentBridgeStatus {
  enabled: boolean;
  running: boolean;
  webviewReady: boolean;
  host: string;
  port: number | null;
  url: string | null;
  discoveryPath: string;
  token: string | null;
  tokenPreview: string | null;
  requestCount: number;
  lastRequestAt: number | null;
  mcpCommand?: string;
  mcpArgs?: string[];
}

export interface AgentActivityEntry {
  id: string;
  method: string;
  ok: boolean;
  durationMs: number;
  timestamp: number;
  errorMessage?: string;
}

export type AgentModalName =
  | 'new-project'
  | 'export'
  | 'shortcuts'
  | 'about'
  | 'settings'
  | 'help';

export interface AgentUiActions {
  openModal: (modal: AgentModalName, sectionId?: string) => void;
  closeModals: () => void;
}

export type ResizeAnchor =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right';
