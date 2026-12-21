import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { EditorStoreService } from '../../core/services/editor-store.service';
import {
  RecentProjectEntry,
  RecentProjectsService,
} from '../../core/services/recent-projects.service';
import { IconComponent } from '../icon/icon.component';

const DEFAULT_VISIBLE_RECENTS = 10;

@Component({
  selector: 'app-welcome-screen',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="welcome-host studio-scroll">
      <div class="welcome-container">
        <header class="welcome-header">
          <img
            src="icon.svg"
            class="welcome-logo"
            width="40"
            height="40"
            alt=""
            aria-hidden="true"
          />
          <div class="welcome-heading-group">
            <h1 class="welcome-title">Spritarium</h1>
            <p class="welcome-subtitle">{{ i18n.t('welcome.subtitle') }}</p>
          </div>
        </header>

        <!-- Crash Recovery Card when an autosave snapshot is pending -->
        @if (store.pendingRecovery(); as recovery) {
          <section class="recovery-card" role="status" aria-live="polite">
            <div class="recovery-info">
              <div class="recovery-badge-row">
                <span class="recovery-dot" aria-hidden="true"></span>
                <span class="recovery-badge">{{ i18n.t('modals.unsavedChangesBadge') }}</span>
                <span class="recovery-time mono">
                  {{ i18n.t('modals.autosavedAt', { time: formatSavedTime(recovery.savedAt) }) }}
                </span>
              </div>
              <p class="recovery-title">
                {{
                  i18n.t('modals.recoveryBanner', {
                    name: recovery.projectName,
                    width: recovery.width,
                    height: recovery.height
                  })
                }}
              </p>
            </div>
            <div class="recovery-actions">
              <button
                type="button"
                class="recovery-btn-primary"
                [disabled]="recovering()"
                (click)="onRestoreRecovery()"
              >
                <app-icon name="history" [size]="14" />
                <span>{{ i18n.t('modals.restore') }}</span>
              </button>
              <button
                type="button"
                class="recovery-btn-secondary"
                [disabled]="recovering()"
                (click)="onDismissRecovery()"
              >
                {{ i18n.t('modals.discard') }}
              </button>
            </div>
          </section>
        }

        <div class="welcome-grid">
          <!-- Left column: Start actions (VS Code-style) -->
          <section class="welcome-col" aria-labelledby="welcome-start-heading">
            <h2 id="welcome-start-heading" class="section-heading">
              {{ i18n.language() === 'es' ? 'Iniciar' : 'Start' }}
            </h2>
            <ul class="action-list" role="list">
              <li>
                <button
                  type="button"
                  class="start-action"
                  (click)="openNewProject.emit()"
                >
                  <app-icon name="filePlus" [size]="17" class="action-icon" />
                  <span>{{ i18n.t('welcome.newProject') }}…</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  class="start-action"
                  [attr.aria-disabled]="opening()"
                  (click)="onOpenProject()"
                >
                  <app-icon name="folder" [size]="17" class="action-icon" />
                  <span>{{ i18n.t('welcome.openProject') }}…</span>
                </button>
              </li>
              <li class="action-divider-item">
                <button
                  type="button"
                  class="start-action secondary"
                  (click)="onOpenDemo()"
                >
                  <app-icon name="sparkles" [size]="17" class="action-icon" />
                  <span>{{ i18n.t('welcome.openDemo') }}</span>
                </button>
              </li>
            </ul>
          </section>

          <!-- Right column: Recent projects list -->
          <section class="welcome-col recent-col" aria-labelledby="welcome-recent-heading">
            <div class="recent-header">
              <h2 id="welcome-recent-heading" class="section-heading">
                {{ i18n.t('welcome.recentProjects') }}
              </h2>
              @if (entries().length > 0) {
                <button
                  type="button"
                  class="clear-btn"
                  [title]="i18n.t('common.clear')"
                  (click)="onClearRecents()"
                >
                  {{ i18n.t('common.clear') }}
                </button>
              }
            </div>

            @if (errorState(); as err) {
              <div class="error-banner" role="alert">
                <p class="error-text">{{ err.message }}</p>
                <div class="error-actions">
                  @if (err.entryKey) {
                    <button
                      type="button"
                      class="error-action-btn"
                      (click)="removeFailedEntry(err.entryKey)"
                    >
                      {{ i18n.t('welcome.removeRecent') }}
                    </button>
                  }
                  <button
                    type="button"
                    class="error-dismiss-btn"
                    [attr.aria-label]="i18n.t('common.close')"
                    (click)="errorState.set(null)"
                  >
                    <app-icon name="close" [size]="14" />
                  </button>
                </div>
              </div>
            }

            @if (entries().length === 0) {
              <div class="empty-recents">
                <p class="empty-primary">{{ i18n.t('welcome.noRecent') }}</p>
                <p class="empty-hint">
                  @if (i18n.language() === 'es') {
                    Crea un nuevo lienzo o abre un archivo <code>.spritarium</code> o <code>.spritarium.json</code> para empezar.
                  } @else {
                    Create a new canvas or open a <code>.spritarium</code> or <code>.spritarium.json</code> file to get started.
                  }
                </p>
              </div>
            } @else {
              <ul class="recent-list" role="list">
                @for (entry of visibleEntries(); track entry.key) {
                  <li class="recent-row">
                    <button
                      type="button"
                      class="recent-item-btn"
                      [title]="buildTooltip(entry)"
                      [attr.aria-disabled]="opening()"
                      (click)="onOpenRecent(entry)"
                    >
                      <span class="recent-name">{{ entry.name }}</span>
                      <span class="recent-path">{{ formatLocation(entry) }}</span>
                      <span class="recent-dims">{{ entry.width }}×{{ entry.height }}</span>
                    </button>
                    <button
                      type="button"
                      class="recent-remove-btn"
                      [attr.aria-label]="i18n.t('welcome.removeRecent') + ': ' + entry.name"
                      [title]="i18n.t('welcome.removeRecent')"
                      (click)="onRemoveEntry(entry.key)"
                    >
                      <app-icon name="close" [size]="13" />
                    </button>
                  </li>
                }
              </ul>

              @if (entries().length > defaultLimit) {
                <button
                  type="button"
                  class="more-btn"
                  (click)="showAll.update(v => !v)"
                >
                  @if (showAll()) {
                    {{ i18n.language() === 'es' ? 'Mostrar menos' : 'Show less' }}
                  } @else {
                    {{ i18n.language() === 'es' ? 'Más…' : 'More…' }} ({{ entries().length - defaultLimit }})
                  }
                </button>
              }
            }
          </section>
        </div>
      </div>
    </main>
  `,
  styles: [`
    :host {
      display: flex;
      flex: 1 1 auto;
      min-block-size: 0;
      min-inline-size: 0;
      background: var(--bg-app);
    }

    .welcome-host {
      flex: 1 1 auto;
      min-block-size: 0;
      inline-size: 100%;
      overflow-y: auto;
      scrollbar-gutter: stable;
      overscroll-behavior: contain;
      display: flex;
      justify-content: center;
      align-items: safe flex-start;
      padding-block: clamp(2.5rem, 9dvh, 6.5rem) 3rem;
      padding-inline: clamp(1.5rem, 6vw, 4rem);
      container: welcome / inline-size;
    }

    .welcome-container {
      inline-size: 100%;
      max-inline-size: 880px;
      display: flex;
      flex-direction: column;
      gap: 2rem;
    }

    .welcome-header {
      display: flex;
      align-items: center;
      gap: 14px;
    }

    .welcome-logo {
      display: block;
      inline-size: 40px;
      block-size: 40px;
      border-radius: 10px;
      flex-shrink: 0;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    }

    .welcome-heading-group {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-inline-size: 0;
    }

    .welcome-title {
      margin: 0;
      font-size: clamp(1.65rem, 3cqi, 2.05rem);
      font-weight: 500;
      letter-spacing: -0.02em;
      color: var(--text-primary);
      line-height: 1.15;
    }

    .welcome-subtitle {
      margin: 0;
      font-size: 0.9rem;
      color: var(--text-secondary);
    }

    /* ========== CRASH RECOVERY CARD ========== */
    .recovery-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      padding: 14px 16px;
      border-radius: var(--radius-lg);
      background: linear-gradient(135deg, rgba(245, 158, 11, 0.14), rgba(56, 217, 169, 0.08));
      border: 1px solid rgba(245, 158, 11, 0.42);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
    }

    .recovery-info {
      display: flex;
      flex-direction: column;
      gap: 5px;
      min-inline-size: 0;
      flex: 1 1 280px;
    }

    .recovery-badge-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .recovery-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--amber);
      box-shadow: 0 0 0 3px var(--amber-dim);
      flex-shrink: 0;
    }

    .recovery-badge {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--amber);
    }

    .recovery-time {
      font-size: 11px;
      color: var(--text-secondary);
    }

    .recovery-title {
      margin: 0;
      font-size: 13.5px;
      font-weight: 500;
      color: var(--text-primary);
      line-height: 1.4;
    }

    .recovery-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }

    .recovery-btn-primary,
    .recovery-btn-secondary {
      height: 32px;
      padding: 0 13px;
      border-radius: var(--radius-md);
      font-size: 12.5px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 1px solid transparent;
    }

    .recovery-btn-primary {
      background: var(--accent);
      color: var(--accent-text);
    }

    .recovery-btn-primary:hover:not(:disabled) {
      background: var(--accent-hover);
    }

    .recovery-btn-secondary {
      background: var(--bg-panel);
      border-color: var(--border-strong);
      color: var(--text-secondary);
    }

    .recovery-btn-secondary:hover:not(:disabled) {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .recovery-btn-primary:disabled,
    .recovery-btn-secondary:disabled {
      opacity: 0.55;
      cursor: progress;
    }

    .welcome-grid {
      display: grid;
      grid-template-columns: minmax(210px, 270px) minmax(0, 1fr);
      gap: clamp(2rem, 6cqi, 4.75rem);
      align-items: start;
    }

    @container welcome (inline-size < 640px) {
      .welcome-grid {
        grid-template-columns: minmax(0, 1fr);
        gap: 2rem;
      }
    }

    .welcome-col {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      min-inline-size: 0;
    }

    .section-heading {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 500;
      color: var(--text-primary);
      letter-spacing: -0.01em;
    }

    /* ========== LEFT COLUMN: START ACTIONS ========== */
    .action-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .action-divider-item {
      margin-block-start: 10px;
      padding-block-start: 10px;
      border-block-start: 1px solid var(--border-subtle);
    }

    .start-action {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      min-block-size: 32px;
      padding-block: 4px;
      padding-inline: 8px;
      margin-inline-start: -8px;
      border: 1px solid transparent;
      border-radius: var(--radius-md);
      background: transparent;
      color: var(--accent);
      font-size: 13.5px;
      font-weight: 450;
      text-align: start;
    }

    .start-action.secondary {
      color: var(--text-secondary);
      font-size: 13px;
    }

    .action-icon {
      flex-shrink: 0;
      opacity: 0.92;
    }

    @media (hover: hover) {
      .start-action:hover {
        background: var(--bg-surface);
        color: var(--accent-hover);
      }

      .start-action.secondary:hover {
        background: var(--bg-surface);
        color: var(--text-primary);
      }
    }

    .start-action:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    .start-action[aria-disabled='true'],
    .recent-item-btn[aria-disabled='true'] {
      opacity: 0.55;
      cursor: progress;
    }

    /* ========== RIGHT COLUMN: RECENT PROJECTS ========== */
    .recent-header {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
    }

    .clear-btn {
      min-block-size: 24px;
      padding: 2px 8px;
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--text-muted);
      font-size: 12px;
    }

    @media (hover: hover) {
      .clear-btn:hover {
        color: var(--text-secondary);
        background: var(--bg-surface);
      }
    }

    .error-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 12px;
      border-radius: var(--radius-md);
      background: var(--danger-dim);
      border: 1px solid rgba(239, 68, 68, 0.35);
      color: #fecaca;
      font-size: 12.5px;
    }

    .error-text {
      margin: 0;
      line-height: 1.4;
    }

    .error-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .error-action-btn {
      min-block-size: 26px;
      padding: 0 9px;
      border-radius: var(--radius-sm);
      border: 1px solid rgba(252, 165, 165, 0.35);
      background: rgba(15, 23, 42, 0.45);
      color: #fecaca;
      font-size: 12px;
      white-space: nowrap;
    }

    .error-dismiss-btn {
      min-inline-size: 24px;
      min-block-size: 24px;
      padding: 0;
      border: none;
      border-radius: var(--radius-sm);
      background: transparent;
      color: #fecaca;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    @media (hover: hover) {
      .error-action-btn:hover,
      .error-dismiss-btn:hover {
        background: rgba(239, 68, 68, 0.28);
      }
    }

    .empty-recents {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-block: 6px;
    }

    .empty-primary {
      margin: 0;
      color: var(--text-secondary);
      font-size: 13.5px;
    }

    .empty-hint {
      margin: 0;
      color: var(--text-muted);
      font-size: 12.5px;
      line-height: 1.5;
    }

    .empty-hint code {
      font-family: var(--font-mono);
      font-size: 11.5px;
      padding: 1px 5px;
      border-radius: var(--radius-sm);
      background: var(--bg-surface);
      color: var(--text-secondary);
    }

    .recent-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .recent-row {
      display: flex;
      align-items: center;
      gap: 4px;
      border-radius: var(--radius-md);
      margin-inline-start: -8px;
      padding-inline-end: 4px;
    }

    @media (hover: hover) {
      .recent-row:hover {
        background: var(--bg-surface);
      }
    }

    .recent-item-btn {
      flex: 1 1 auto;
      min-inline-size: 0;
      min-block-size: 30px;
      padding-block: 4px;
      padding-inline: 8px;
      border: none;
      border-radius: var(--radius-md);
      background: transparent;
      display: flex;
      align-items: baseline;
      gap: 12px;
      text-align: start;
    }

    .recent-name {
      color: var(--accent);
      font-size: 13.5px;
      font-weight: 450;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-inline-size: 48%;
      flex-shrink: 0;
    }

    @media (hover: hover) {
      .recent-item-btn:hover .recent-name {
        color: var(--accent-hover);
        text-decoration: underline;
        text-underline-offset: 2px;
      }
    }

    .recent-path {
      flex: 1 1 auto;
      min-inline-size: 0;
      color: var(--text-secondary);
      font-size: 12.5px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .recent-dims {
      flex-shrink: 0;
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-muted);
      white-space: nowrap;
    }

    .recent-remove-btn {
      flex-shrink: 0;
      min-inline-size: 24px;
      min-block-size: 24px;
      padding: 0;
      border: none;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--text-muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
    }

    .recent-row:hover .recent-remove-btn,
    .recent-row:focus-within .recent-remove-btn,
    .recent-remove-btn:focus-visible {
      opacity: 1;
    }

    @media (hover: none) {
      .recent-remove-btn {
        opacity: 0.8;
      }
    }

    @media (hover: hover) {
      .recent-remove-btn:hover {
        background: var(--bg-surface-hover);
        color: var(--text-primary);
      }
    }

    .more-btn {
      align-self: flex-start;
      min-block-size: 28px;
      margin-block-start: 4px;
      margin-inline-start: -8px;
      padding: 2px 8px;
      border: none;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--accent);
      font-size: 13px;
    }

    @media (hover: hover) {
      .more-btn:hover {
        color: var(--accent-hover);
        text-decoration: underline;
        text-underline-offset: 2px;
      }
    }

    .mono {
      font-family: var(--font-mono);
    }

    @media (prefers-reduced-motion: no-preference) {
      .start-action,
      .recent-row,
      .recent-remove-btn,
      .clear-btn {
        transition: background-color 110ms ease, color 110ms ease, opacity 110ms ease;
      }
    }
  `],
})
export class WelcomeScreenComponent {
  readonly store = inject(EditorStoreService);
  readonly i18n = inject(I18nService);
  private readonly recentProjects = inject(RecentProjectsService);

  readonly openNewProject = output<void>();

  readonly defaultLimit = DEFAULT_VISIBLE_RECENTS;
  readonly entries = this.recentProjects.entries;
  readonly showAll = signal(false);
  readonly opening = signal(false);
  readonly recovering = signal(false);
  readonly errorState = signal<{ message: string; entryKey?: string } | null>(null);

  readonly visibleEntries = computed(() => {
    const all = this.entries();
    return this.showAll() ? all : all.slice(0, this.defaultLimit);
  });

  formatSavedTime(timestamp: number): string {
    try {
      const locale = this.i18n.language() === 'es' ? 'es' : 'en';
      return new Date(timestamp).toLocaleTimeString(locale, {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  formatLocation(entry: RecentProjectEntry): string {
    if (entry.filePath) {
      return this.recentProjects.formatDirectory(entry.filePath);
    }
    if (this.i18n.language() === 'es') {
      const framesLabel = entry.frameCount === 1 ? '1 fotograma' : `${entry.frameCount} fotogramas`;
      return `Proyecto local · ${framesLabel}`;
    }
    const framesLabel = entry.frameCount === 1 ? '1 frame' : `${entry.frameCount} frames`;
    return `Local draft · ${framesLabel}`;
  }

  buildTooltip(entry: RecentProjectEntry): string {
    if (entry.filePath) {
      return `${entry.name} (${entry.width}×${entry.height})\n${entry.filePath}`;
    }
    return this.i18n.language() === 'es'
      ? `${entry.name} (${entry.width}×${entry.height}) — guardado localmente en la app`
      : `${entry.name} (${entry.width}×${entry.height}) — stored locally in app`;
  }

  async onRestoreRecovery(): Promise<void> {
    if (this.recovering()) return;
    this.errorState.set(null);
    this.recovering.set(true);
    try {
      const ok = await this.store.restoreAutosaveRecovery();
      if (!ok) {
        this.errorState.set({
          message:
            this.i18n.language() === 'es'
              ? 'No se pudo restaurar la sesión autoguardada.'
              : 'Could not restore the autosaved session.',
        });
      }
    } finally {
      this.recovering.set(false);
    }
  }

  async onDismissRecovery(): Promise<void> {
    if (this.recovering()) return;
    await this.store.dismissAutosaveRecovery();
  }

  async onOpenProject(): Promise<void> {
    if (this.opening()) return;
    this.errorState.set(null);
    this.opening.set(true);
    try {
      await this.store.openProjectViaDialog();
    } finally {
      this.opening.set(false);
    }
  }

  onOpenDemo(): void {
    this.errorState.set(null);
    this.store.loadDemoProject();
  }

  async onOpenRecent(entry: RecentProjectEntry): Promise<void> {
    if (this.opening()) return;
    this.errorState.set(null);
    this.opening.set(true);
    try {
      const res = await this.store.openRecentProject(entry);
      if (!res.ok) {
        this.errorState.set({
          message:
            res.error ??
            (this.i18n.language() === 'es'
              ? `No se pudo abrir "${entry.name}".`
              : `Could not open "${entry.name}".`),
          entryKey: entry.key,
        });
      }
    } finally {
      this.opening.set(false);
    }
  }

  onRemoveEntry(key: string): void {
    this.recentProjects.removeEntry(key);
    if (this.errorState()?.entryKey === key) {
      this.errorState.set(null);
    }
  }

  removeFailedEntry(key: string): void {
    this.recentProjects.removeEntry(key);
    this.errorState.set(null);
  }

  onClearRecents(): void {
    this.recentProjects.clearAll();
    this.errorState.set(null);
    this.showAll.set(false);
  }
}
