import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ColorMode, TiledMode } from '../../core/models/project.models';
import { AgentBridgeService } from '../../core/agent/agent-bridge.service';
import { AppLanguage, I18nService } from '../../core/i18n/i18n.service';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-settings-modal',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="studio-dialog settings-dialog"
      aria-labelledby="settings-title"
      (pointerdown)="onBackdropPointerDown($event)"
      (pointerup)="onBackdropPointerUp($event)"
    >
      <header class="dlg-header">
        <div class="dlg-title-group">
          <app-icon name="globe" [size]="17" />
          <h1 id="settings-title" class="dlg-title">{{ i18n.t('settings.title') }}</h1>
        </div>
        <button
          type="button"
          class="close-btn"
          [attr.aria-label]="i18n.t('common.close')"
          (click)="close()"
        >
          <app-icon name="close" [size]="16" />
        </button>
      </header>

      <div class="dlg-body">
        <!-- Language / Idioma -->
        <section class="settings-section">
          <div class="section-head">
            <h2 class="section-title">{{ i18n.t('settings.language') }}</h2>
            <p class="section-desc">{{ i18n.t('settings.languageDesc') }}</p>
          </div>
          <div class="lang-grid" role="radiogroup" [attr.aria-label]="i18n.t('settings.language')">
            <button
              type="button"
              role="radio"
              class="lang-card"
              [class.active]="i18n.language() === 'en'"
              [attr.aria-checked]="i18n.language() === 'en'"
              (click)="selectLanguage('en')"
            >
              <span class="lang-code">EN</span>
              <span class="lang-meta">
                <span class="lang-name">{{ i18n.t('settings.english') }}</span>
                <span class="lang-tag">{{ i18n.t('settings.englishTag') }}</span>
              </span>
              <span class="lang-dot" aria-hidden="true"></span>
            </button>

            <button
              type="button"
              role="radio"
              class="lang-card"
              [class.active]="i18n.language() === 'es'"
              [attr.aria-checked]="i18n.language() === 'es'"
              (click)="selectLanguage('es')"
            >
              <span class="lang-code">ES</span>
              <span class="lang-meta">
                <span class="lang-name">{{ i18n.t('settings.spanish') }}</span>
                <span class="lang-tag">{{ i18n.t('settings.spanishTag') }}</span>
              </span>
              <span class="lang-dot" aria-hidden="true"></span>
            </button>
          </div>
        </section>

        <!-- Workspace & Defaults -->
        <section class="settings-section">
          <div class="section-head">
            <h2 class="section-title">{{ i18n.t('settings.editorPrefs') }}</h2>
          </div>

          <div class="prefs-list">
            <label class="toggle-row">
              <span class="toggle-copy">
                <span class="toggle-label">
                  <app-icon name="sparkles" [size]="14" />
                  {{ i18n.t('settings.pixelPerfectDefault') }}
                </span>
                <span class="toggle-desc">{{ i18n.t('settings.pixelPerfectDesc') }}</span>
              </span>
              <input
                type="checkbox"
                class="studio-switch"
                [checked]="store.pixelPerfect()"
                (change)="onTogglePixelPerfect($event)"
              />
            </label>

            <label class="toggle-row">
              <span class="toggle-copy">
                <span class="toggle-label">
                  <app-icon name="grid" [size]="14" />
                  {{ i18n.t('settings.showGridDefault') }}
                </span>
                <span class="toggle-desc">{{ i18n.t('settings.showGridDesc') }}</span>
              </span>
              <input
                type="checkbox"
                class="studio-switch"
                [checked]="store.showGrid()"
                (change)="onToggleShowGrid($event)"
              />
            </label>

            <label class="toggle-row">
              <span class="toggle-copy">
                <span class="toggle-label">
                  <app-icon name="collision" [size]="14" />
                  {{ i18n.t('settings.showMetadataDefault') }}
                </span>
                <span class="toggle-desc">{{ i18n.t('settings.showMetadataDesc') }}</span>
              </span>
              <input
                type="checkbox"
                class="studio-switch"
                [checked]="store.showMetadataOverlay()"
                (change)="onToggleMetadataOverlay($event)"
              />
            </label>

            <div class="segment-row">
              <span class="segment-label">
                <app-icon name="palette" [size]="14" />
                {{ i18n.t('settings.colorMode') }}
              </span>
              <div class="segment-group" role="group">
                <button
                  type="button"
                  class="segment-btn"
                  [class.active]="(store.project().colorMode ?? 'rgba') === 'rgba'"
                  (click)="setColorMode('rgba')"
                >
                  {{ i18n.t('settings.colorModeRgba') }}
                </button>
                <button
                  type="button"
                  class="segment-btn"
                  [class.active]="store.project().colorMode === 'indexed'"
                  (click)="setColorMode('indexed')"
                >
                  {{ i18n.t('settings.colorModeIndexed') }}
                </button>
              </div>
            </div>

            <div class="segment-row">
              <span class="segment-label">
                <app-icon name="tiled" [size]="14" />
                {{ i18n.t('settings.tiledMode') }}
              </span>
              <div class="segment-group" role="group">
                @for (opt of tiledOptions; track opt.value) {
                  <button
                    type="button"
                    class="segment-btn"
                    [class.active]="(store.project().tiledMode ?? 'none') === opt.value"
                    (click)="setTiledMode(opt.value)"
                  >
                    {{ i18n.t(opt.labelKey) }}
                  </button>
                }
              </div>
            </div>
          </div>
        </section>

        <!-- Layout & Autosave -->
        <section class="settings-section">
          <div class="section-head">
            <h2 class="section-title">{{ i18n.t('settings.autosaveSection') }}</h2>
            <p class="section-desc">
              @if (store.lastAutosaveAt(); as ts) {
                {{ i18n.t('settings.lastAutosave', { time: formatTime(ts) }) }}
              } @else {
                {{ i18n.t('settings.noAutosaveYet') }}
              }
            </p>
          </div>

          <div class="mcp-config-box">
            <div class="mcp-config-head">
              <span class="mcp-config-title">{{ i18n.t('settings.agentConfigTitle') }}</span>
              <span class="mcp-config-hint">{{ i18n.t('settings.agentConfigHint') }}</span>
            </div>
            <pre class="mcp-config-preview mono">{{ agentBridge.buildMcpConfigSnippet() }}</pre>
          </div>

          <div class="actions-row">
            <button type="button" class="action-btn" (click)="resetPanelLayout()">
              <app-icon name="panelCollapse" [size]="14" />
              {{ i18n.t('settings.resetLayout') }}
            </button>
            <button type="button" class="action-btn danger" (click)="clearRecovery()">
              <app-icon name="trash" [size]="14" />
              {{ i18n.t('settings.clearRecovery') }}
            </button>
          </div>

          @if (feedbackKey(); as key) {
            <p class="feedback-note" role="status">{{ i18n.t(key) }}</p>
          }
        </section>

        <!-- AI Agent Control (MCP Bridge) -->
        <section class="settings-section">
          <div class="section-head">
            <h2 class="section-title">{{ i18n.t('settings.agentSection') }}</h2>
            <p class="section-desc">{{ i18n.t('settings.agentSectionDesc') }}</p>
          </div>

          <label class="toggle-row">
            <span class="toggle-copy">
              <span class="toggle-label">
                <app-icon name="sparkles" [size]="14" />
                {{ i18n.t('settings.agentBridgeToggle') }}
              </span>
              <span class="toggle-desc">{{ i18n.t('settings.agentBridgeToggleDesc') }}</span>
            </span>
            <input
              type="checkbox"
              class="studio-switch"
              [checked]="agentBridge.status()?.enabled ?? false"
              [disabled]="!agentBridge.isTauri()"
              (change)="onToggleAgentBridge($event)"
            />
          </label>

          <div class="agent-status-card">
            <div class="agent-status-row">
              <span
                class="agent-dot"
                [class.online]="!agentBridge.isTauri() || (agentBridge.status()?.running ?? false)"
                aria-hidden="true"
              ></span>
              <span class="agent-status-text mono">
                @if (!agentBridge.isTauri()) {
                  {{ i18n.t('settings.agentStatusWebMode') }}
                } @else if (agentBridge.status()?.running && agentBridge.status()?.url) {
                  {{ i18n.t('settings.agentStatusRunning', { url: agentBridge.status()!.url! }) }}
                } @else {
                  {{ i18n.t('settings.agentStatusDisabled') }}
                }
              </span>
              <span class="agent-count mono">
                {{
                  i18n.t('settings.agentRequestsCount', {
                    count: agentBridge.isTauri()
                      ? (agentBridge.status()?.requestCount ?? 0)
                      : agentBridge.recentActivity().length,
                  })
                }}
              </span>
            </div>
            @if (agentBridge.isTauri() && agentBridge.status()?.discoveryPath) {
              <div class="agent-meta mono">
                {{ i18n.t('settings.agentDiscoveryPath') }}: {{ agentBridge.status()!.discoveryPath }}
              </div>
            }
          </div>

          <div class="mcp-config-box">
            <div class="mcp-config-head">
              <span class="mcp-config-title">{{ i18n.t('settings.agentConfigTitle') }}</span>
              <span class="mcp-config-hint">{{ i18n.t('settings.agentConfigHint') }}</span>
            </div>
            <pre class="mcp-config-preview mono">{{ agentBridge.buildMcpConfigSnippet() }}</pre>
          </div>

          <div class="actions-row">
            <button type="button" class="action-btn" (click)="copyMcpConfig()">
              <app-icon name="copy" [size]="14" />
              {{ i18n.t('settings.agentCopyMcpConfig') }}
            </button>
            @if (agentBridge.isTauri()) {
              <button type="button" class="action-btn" (click)="regenerateAgentToken()">
                <app-icon name="rotate" [size]="14" />
                {{ i18n.t('settings.agentRegenerateToken') }}
              </button>
            }
          </div>

          @if (agentFeedbackKey(); as aKey) {
            <p class="feedback-note" role="status">{{ i18n.t(aKey) }}</p>
          }
        </section>
      </div>

      <footer class="dlg-footer">
        <button type="button" class="btn-close-footer" (click)="close()">
          {{ i18n.t('common.done') }}
        </button>
      </footer>
    </dialog>
  `,
  styles: [
    `
      .settings-dialog {
        width: min(92vw, 560px);
        max-width: 560px;
      }

      .dlg-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 18px;
        border-bottom: 1px solid var(--border-subtle);
      }

      .dlg-title-group {
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--accent-hover);
      }

      .dlg-title {
        margin: 0;
        font-size: 15px;
        font-weight: 600;
        color: var(--text-primary);
      }

      .close-btn {
        width: 28px;
        height: 28px;
        border-radius: var(--radius-sm);
        border: none;
        background: transparent;
        color: var(--text-secondary);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .close-btn:hover {
        background: var(--bg-surface-hover);
        color: var(--text-primary);
      }

      .dlg-body {
        padding: 18px;
        display: flex;
        flex-direction: column;
        gap: 18px;
        max-height: min(72vh, 580px);
        overflow-y: auto;
      }

      .settings-section {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .settings-section + .settings-section {
        padding-top: 14px;
        border-top: 1px solid var(--border-subtle);
      }

      .section-head {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }

      .section-title {
        margin: 0;
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--text-secondary);
      }

      .section-desc {
        margin: 0;
        font-size: 12px;
        color: var(--text-muted);
        line-height: 1.4;
      }

      .lang-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }

      .lang-card {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 8px;
        border: 1px solid var(--border-strong);
        background: var(--bg-surface);
        color: var(--text-primary);
        text-align: left;
        cursor: pointer;
        transition: border-color 0.14s ease, background 0.14s ease;
      }

      .lang-card:hover {
        background: var(--bg-surface-hover);
      }

      .lang-card.active {
        border-color: var(--accent-border);
        background: var(--accent-dim);
      }

      .lang-code {
        width: 32px;
        height: 32px;
        border-radius: 7px;
        background: var(--bg-app);
        border: 1px solid var(--border-subtle);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-family: var(--font-mono);
        font-size: 11px;
        font-weight: 700;
        color: var(--text-secondary);
        flex-shrink: 0;
      }

      .lang-card.active .lang-code {
        border-color: var(--accent-border);
        color: var(--accent-hover);
      }

      .lang-meta {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        flex: 1;
      }

      .lang-name {
        font-size: 13px;
        font-weight: 600;
        color: var(--text-primary);
      }

      .lang-tag {
        font-size: 11px;
        color: var(--text-muted);
      }

      .lang-dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        border: 2px solid var(--border-strong);
        flex-shrink: 0;
      }

      .lang-card.active .lang-dot {
        border-color: var(--accent-hover);
        background: var(--accent-hover);
      }

      .prefs-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .toggle-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 9px 11px;
        border-radius: 8px;
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);
        cursor: pointer;
      }

      .toggle-row:hover {
        border-color: var(--border-strong);
      }

      .toggle-copy {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }

      .toggle-label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        font-weight: 500;
        color: var(--text-primary);
      }

      .toggle-desc {
        font-size: 11.5px;
        color: var(--text-muted);
        line-height: 1.35;
      }

      .studio-switch {
        width: 16px;
        height: 16px;
        accent-color: var(--accent);
        cursor: pointer;
        flex-shrink: 0;
      }

      .segment-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 9px 11px;
        border-radius: 8px;
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);
        flex-wrap: wrap;
      }

      .segment-label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        font-weight: 500;
        color: var(--text-primary);
      }

      .segment-group {
        display: inline-flex;
        padding: 2px;
        border-radius: 7px;
        background: var(--bg-app);
        border: 1px solid var(--border-subtle);
        gap: 2px;
      }

      .segment-btn {
        height: 26px;
        padding: 0 10px;
        border: none;
        border-radius: 5px;
        background: transparent;
        color: var(--text-secondary);
        font-size: 11.5px;
        font-weight: 500;
        cursor: pointer;
      }

      .segment-btn:hover {
        color: var(--text-primary);
        background: var(--bg-surface-hover);
      }

      .segment-btn.active {
        background: var(--accent-dim);
        color: var(--accent-hover);
        font-weight: 600;
      }

      .actions-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .action-btn {
        height: 30px;
        padding: 0 12px;
        border-radius: 6px;
        border: 1px solid var(--border-strong);
        background: var(--bg-surface);
        color: var(--text-primary);
        font-size: 12px;
        font-weight: 500;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
      }

      .action-btn:hover {
        background: var(--bg-surface-hover);
      }

      .action-btn.danger:hover {
        border-color: var(--danger, #ef4444);
        color: var(--danger, #ef4444);
      }

      .feedback-note {
        margin: 0;
        font-size: 12px;
        color: var(--accent-hover);
      }

      .agent-status-card {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 9px 11px;
        border-radius: 8px;
        background: var(--bg-app);
        border: 1px solid var(--border-subtle);
      }

      .agent-status-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .agent-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--text-muted);
        flex-shrink: 0;
      }

      .agent-dot.online {
        background: #38d9a9;
        box-shadow: 0 0 8px rgba(56, 217, 169, 0.55);
      }

      .agent-status-text {
        font-size: 11.5px;
        color: var(--text-primary);
        flex: 1;
        min-width: 140px;
      }

      .agent-count {
        font-size: 11px;
        color: var(--text-muted);
      }

      .agent-meta {
        font-size: 11px;
        color: var(--text-muted);
        word-break: break-all;
      }

      .mcp-config-box {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 9px 11px;
        border-radius: 8px;
        background: var(--bg-app);
        border: 1px solid var(--border-subtle);
      }

      .mcp-config-head {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .mcp-config-title {
        font-size: 11.5px;
        font-weight: 600;
        color: var(--text-primary);
      }

      .mcp-config-hint {
        font-size: 11px;
        color: var(--text-muted);
        line-height: 1.35;
      }

      .mcp-config-preview {
        margin: 0;
        padding: 8px 10px;
        border-radius: 6px;
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);
        font-size: 11px;
        line-height: 1.45;
        color: var(--accent-hover);
        overflow-x: auto;
        user-select: all;
      }

      .dlg-footer {
        display: flex;
        justify-content: flex-end;
        padding: 12px 18px;
        border-top: 1px solid var(--border-subtle);
        background: var(--bg-app);
      }

      .btn-close-footer {
        height: 30px;
        padding: 0 16px;
        border-radius: 6px;
        border: 1px solid var(--accent-border);
        background: var(--accent-dim);
        color: var(--accent-hover);
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
      }

      .btn-close-footer:hover {
        background: var(--accent);
        color: #0b1215;
      }
    `,
  ],
})
export class SettingsModalComponent {
  readonly i18n = inject(I18nService);
  readonly store = inject(EditorStoreService);
  readonly agentBridge = inject(AgentBridgeService);

  private readonly dialogEl = viewChild.required<ElementRef<HTMLDialogElement>>('dialogEl');
  private pointerDownOnBackdrop = false;

  readonly feedbackKey = signal<string | null>(null);
  readonly agentFeedbackKey = signal<string | null>(null);

  readonly tiledOptions: ReadonlyArray<{ value: TiledMode; labelKey: string }> = [
    { value: 'none', labelKey: 'canvas.tiledNone' },
    { value: 'x', labelKey: 'canvas.tiledX' },
    { value: 'y', labelKey: 'canvas.tiledY' },
    { value: 'both', labelKey: 'canvas.tiledBoth' },
  ];

  open(): void {
    this.feedbackKey.set(null);
    this.agentFeedbackKey.set(null);
    void this.agentBridge.refreshStatus();
    const dlg = this.dialogEl().nativeElement;
    if (!dlg.open) {
      dlg.showModal();
    }
  }

  close(): void {
    const dlg = this.dialogEl().nativeElement;
    if (dlg.open) {
      dlg.close();
    }
  }

  selectLanguage(lang: AppLanguage): void {
    this.i18n.setLanguage(lang);
  }

  onTogglePixelPerfect(ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    this.store.pixelPerfect.set(checked);
  }

  onToggleShowGrid(ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    this.store.showGrid.set(checked);
  }

  onToggleMetadataOverlay(ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    this.store.showMetadataOverlay.set(checked);
  }

  setColorMode(mode: ColorMode): void {
    this.store.setColorMode(mode);
  }

  setTiledMode(mode: TiledMode): void {
    this.store.setTiledMode(mode);
  }

  resetPanelLayout(): void {
    this.store.rightDockWidth.set(308);
    this.store.rightDockCollapsed.set(false);
    this.store.timelineHeight.set(228);
    this.store.timelineCollapsed.set(false);
    this.feedbackKey.set('settings.layoutResetDone');
  }

  async clearRecovery(): Promise<void> {
    await this.store.dismissAutosaveRecovery();
    this.feedbackKey.set('settings.recoveryCleared');
  }

  async onToggleAgentBridge(ev: Event): Promise<void> {
    const checked = (ev.target as HTMLInputElement).checked;
    await this.agentBridge.setEnabled(checked);
    this.agentFeedbackKey.set(
      checked ? 'settings.agentBridgeEnabledMsg' : 'settings.agentBridgeDisabledMsg'
    );
  }

  async copyMcpConfig(): Promise<void> {
    const snippet = this.agentBridge.buildMcpConfigSnippet();
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(snippet);
      }
      this.agentFeedbackKey.set('settings.agentConfigCopied');
    } catch {
      this.agentFeedbackKey.set('settings.agentConfigCopied');
    }
  }

  async regenerateAgentToken(): Promise<void> {
    await this.agentBridge.regenerateToken();
    this.agentFeedbackKey.set('settings.agentTokenRegenerated');
  }

  formatTime(timestamp: number): string {
    try {
      const locale = this.i18n.language() === 'es' ? 'es-ES' : 'en-US';
      return new Date(timestamp).toLocaleTimeString(locale, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return new Date(timestamp).toISOString();
    }
  }

  onBackdropPointerDown(ev: PointerEvent): void {
    this.pointerDownOnBackdrop = ev.target === this.dialogEl().nativeElement;
  }

  onBackdropPointerUp(ev: PointerEvent): void {
    if (this.pointerDownOnBackdrop && ev.target === this.dialogEl().nativeElement) {
      this.close();
    }
    this.pointerDownOnBackdrop = false;
  }
}
