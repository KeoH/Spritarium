import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  HostListener,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { CanvasViewportComponent } from './components/canvas-viewport/canvas-viewport.component';
import { IconComponent } from './components/icon/icon.component';
import { AboutModalComponent } from './components/modals/about-modal.component';
import { ExportModalComponent } from './components/modals/export-modal.component';
import { HelpGuideModalComponent } from './components/modals/help-guide-modal.component';
import { NewProjectModalComponent } from './components/modals/new-project-modal.component';
import { SettingsModalComponent } from './components/modals/settings-modal.component';
import { ShortcutsModalComponent } from './components/modals/shortcuts-modal.component';
import { UnsavedChangesModalComponent } from './components/modals/unsaved-changes-modal.component';
import { RightDockComponent } from './components/right-dock/right-dock.component';
import { TimelineComponent } from './components/timeline/timeline.component';
import { ToolbarComponent } from './components/toolbar/toolbar.component';
import { TopbarComponent } from './components/topbar/topbar.component';
import { WelcomeScreenComponent } from './components/welcome-screen/welcome-screen.component';
import { I18nService } from './core/i18n/i18n.service';
import { AgentBridgeService } from './core/agent/agent-bridge.service';
import { AgentControllerService } from './core/agent/agent-controller.service';
import { AgentModalName } from './core/agent/agent-protocol';
import { EditorStoreService } from './core/services/editor-store.service';

const RIGHT_DOCK_MIN = 240;
const RIGHT_DOCK_MAX = 480;
const RIGHT_DOCK_DEFAULT = 308;

const TIMELINE_MIN = 150;
const TIMELINE_MAX = 420;
const TIMELINE_DEFAULT = 228;

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    IconComponent,
    TopbarComponent,
    ToolbarComponent,
    CanvasViewportComponent,
    RightDockComponent,
    TimelineComponent,
    WelcomeScreenComponent,
    NewProjectModalComponent,
    ExportModalComponent,
    ShortcutsModalComponent,
    AboutModalComponent,
    UnsavedChangesModalComponent,
    SettingsModalComponent,
    HelpGuideModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly store = inject(EditorStoreService);
  readonly i18n = inject(I18nService);
  private readonly agentController = inject(AgentControllerService);
  private readonly agentBridge = inject(AgentBridgeService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly newModal = viewChild.required(NewProjectModalComponent);
  private readonly exportModal = viewChild.required(ExportModalComponent);
  private readonly shortcutsModal = viewChild.required(ShortcutsModalComponent);
  private readonly aboutModal = viewChild.required(AboutModalComponent);
  private readonly unsavedModal = viewChild.required(UnsavedChangesModalComponent);
  private readonly settingsModal = viewChild.required(SettingsModalComponent);
  private readonly helpGuideModal = viewChild.required(HelpGuideModalComponent);

  readonly resizingPanel = signal<'right-dock' | 'timeline' | null>(null);
  private resizeAbortController: AbortController | null = null;
  private handlingCloseRequest = false;

  constructor() {
    effect(() => {
      if (typeof document === 'undefined') return;
      // Track language so document.title updates immediately when switching language
      this.i18n.language();
      if (!this.store.hasActiveProject()) {
        document.title = `Spritarium — ${this.i18n.t('menu.welcome')}`;
        return;
      }
      const prefix = this.store.hasUnsavedChanges() ? '● ' : '';
      document.title = `${prefix}${this.store.project().name} — Spritarium`;
    });

    this.destroyRef.onDestroy(() => {
      this.stopPanelResize();
    });

    if (isTauriRuntime()) {
      void this.registerTauriCloseGuard();
    }

    // Touch bridge service & register UI modal callbacks for AI agent control
    this.agentBridge.init();
    this.agentController.registerUiActions({
      openModal: (modal: AgentModalName, sectionId?: string) => {
        switch (modal) {
          case 'new-project':
            this.newModal().open();
            break;
          case 'export':
            this.openExport();
            break;
          case 'shortcuts':
            this.openShortcuts();
            break;
          case 'about':
            this.openAbout();
            break;
          case 'settings':
            this.openSettings();
            break;
          case 'help':
            this.openHelpGuide(sectionId);
            break;
        }
      },
      closeModals: () => {
        if (typeof document === 'undefined') return;
        document.querySelectorAll('dialog[open]').forEach((el) => {
          if (el instanceof HTMLDialogElement) {
            el.close();
          }
        });
      },
    });
  }

  private async registerTauriCloseGuard(): Promise<void> {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      const unlisten = await win.onCloseRequested(async (event) => {
        if (!this.store.hasActiveProject() || !this.store.hasUnsavedChanges()) {
          return;
        }
        event.preventDefault();
        if (this.handlingCloseRequest) return;
        this.handlingCloseRequest = true;
        try {
          const choice = await this.unsavedModal().confirm({
            projectName: this.store.project().name,
            actionLabel: this.i18n.t('menu.exit').toLowerCase(),
          });
          if (choice === 'save') {
            const saved = await this.store.saveCurrentProject(false);
            if (saved) {
              await win.destroy();
            }
          } else if (choice === 'discard') {
            await win.destroy();
          }
        } finally {
          this.handlingCloseRequest = false;
        }
      });
      this.destroyRef.onDestroy(() => unlisten());
    } catch {
      // Ignore outside Tauri runtime
    }
  }

  private async confirmUnsavedChangesIfNeeded(actionLabel: string): Promise<boolean> {
    if (!this.store.hasActiveProject() || !this.store.hasUnsavedChanges()) {
      return true;
    }
    const choice = await this.unsavedModal().confirm({
      projectName: this.store.project().name,
      actionLabel,
    });
    if (choice === 'save') {
      return this.store.saveCurrentProject(false);
    }
    return choice === 'discard';
  }

  async openNewProject(): Promise<void> {
    const ok = await this.confirmUnsavedChangesIfNeeded(
      this.i18n.t('menu.newProject').replace(/\.+$/, '').toLowerCase()
    );
    if (!ok) return;
    this.newModal().open();
  }

  async requestOpenProject(): Promise<void> {
    const ok = await this.confirmUnsavedChangesIfNeeded(
      this.i18n.t('menu.openProject').replace(/\.+$/, '').toLowerCase()
    );
    if (!ok) return;
    await this.store.openProjectViaDialog();
  }

  async requestGoWelcome(): Promise<void> {
    const ok = await this.confirmUnsavedChangesIfNeeded(
      this.i18n.t('menu.welcome').toLowerCase()
    );
    if (!ok) return;
    this.store.closeProjectToWelcome();
  }

  openExport(): void {
    if (!this.store.hasActiveProject()) return;
    this.exportModal().open();
  }

  openShortcuts(): void {
    this.shortcutsModal().open();
  }

  openAbout(): void {
    this.aboutModal().open();
  }

  openSettings(): void {
    this.settingsModal().open();
  }

  openHelpGuide(sectionId?: string): void {
    this.helpGuideModal().open(sectionId);
  }

  formatRecoveryTime(timestamp: number): string {
    try {
      const locale = this.i18n.language() === 'es' ? 'es-ES' : 'en-US';
      return new Date(timestamp).toLocaleTimeString(locale, {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return new Date(timestamp).toISOString();
    }
  }

  // ==================== RESIZABLE PANEL SPLITTERS ====================

  startRightDockResize(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    ev.preventDefault();
    this.stopPanelResize();

    const startX = ev.clientX;
    const startWidth = this.store.rightDockWidth();
    this.resizingPanel.set('right-dock');

    const ac = new AbortController();
    this.resizeAbortController = ac;

    window.addEventListener(
      'pointermove',
      (moveEv: PointerEvent) => {
        const delta = startX - moveEv.clientX;
        const clamped = Math.max(RIGHT_DOCK_MIN, Math.min(RIGHT_DOCK_MAX, Math.round(startWidth + delta)));
        this.store.rightDockWidth.set(clamped);
      },
      { signal: ac.signal }
    );

    const finish = (): void => this.stopPanelResize();
    window.addEventListener('pointerup', finish, { signal: ac.signal });
    window.addEventListener('pointercancel', finish, { signal: ac.signal });
  }

  resetRightDockWidth(): void {
    this.store.rightDockWidth.set(RIGHT_DOCK_DEFAULT);
  }

  onRightDockSplitterKeyDown(ev: KeyboardEvent): void {
    if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      this.store.rightDockWidth.update((w) => Math.min(RIGHT_DOCK_MAX, w + 16));
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      this.store.rightDockWidth.update((w) => Math.max(RIGHT_DOCK_MIN, w - 16));
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      this.resetRightDockWidth();
    }
  }

  startTimelineResize(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    ev.preventDefault();
    this.stopPanelResize();

    const startY = ev.clientY;
    const startHeight = this.store.timelineHeight();
    this.resizingPanel.set('timeline');

    const ac = new AbortController();
    this.resizeAbortController = ac;

    window.addEventListener(
      'pointermove',
      (moveEv: PointerEvent) => {
        const delta = startY - moveEv.clientY;
        const clamped = Math.max(TIMELINE_MIN, Math.min(TIMELINE_MAX, Math.round(startHeight + delta)));
        this.store.timelineHeight.set(clamped);
      },
      { signal: ac.signal }
    );

    const finish = (): void => this.stopPanelResize();
    window.addEventListener('pointerup', finish, { signal: ac.signal });
    window.addEventListener('pointercancel', finish, { signal: ac.signal });
  }

  resetTimelineHeight(): void {
    this.store.timelineHeight.set(TIMELINE_DEFAULT);
  }

  onTimelineSplitterKeyDown(ev: KeyboardEvent): void {
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.store.timelineHeight.update((h) => Math.min(TIMELINE_MAX, h + 16));
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      this.store.timelineHeight.update((h) => Math.max(TIMELINE_MIN, h - 16));
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      this.resetTimelineHeight();
    }
  }

  private stopPanelResize(): void {
    if (this.resizeAbortController) {
      this.resizeAbortController.abort();
      this.resizeAbortController = null;
    }
    this.resizingPanel.set(null);
  }

  // ==================== WINDOW EVENTS & SHORTCUTS ====================

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(ev: BeforeUnloadEvent): void {
    if (isTauriRuntime()) return;
    if (this.store.hasActiveProject() && this.store.hasUnsavedChanges()) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(ev: KeyboardEvent): void {
    const target = ev.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      return;
    }

    // Do not intercept shortcuts while a modal dialog is open
    if (document.querySelector('dialog[open]')) return;

    const ctrl = ev.ctrlKey || ev.metaKey;
    const key = ev.key.toLowerCase();

    // Global shortcuts available on both Welcome screen and Editor
    if (ctrl && key === ',') {
      ev.preventDefault();
      this.openSettings();
      return;
    }
    if (!ctrl && key === 'f1') {
      ev.preventDefault();
      this.openHelpGuide();
      return;
    }
    if (ctrl && ev.shiftKey && key === 'n') {
      ev.preventDefault();
      void this.openNewProject();
      return;
    }
    if (ctrl && key === 'o') {
      ev.preventDefault();
      void this.requestOpenProject();
      return;
    }
    if (ctrl && key === 'q' && isTauriRuntime()) {
      ev.preventDefault();
      void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
        getCurrentWindow().close()
      );
      return;
    }
    if (!ctrl && key === '?') {
      this.openShortcuts();
      return;
    }

    // Remaining shortcuts require an active project in the editor
    if (!this.store.hasActiveProject()) return;

    if (ctrl && key === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) this.store.redo();
      else this.store.undo();
      return;
    }
    if (ctrl && key === 'y') {
      ev.preventDefault();
      this.store.redo();
      return;
    }
    if (ctrl && key === 'c') {
      ev.preventDefault();
      this.store.copySelection();
      return;
    }
    if (ctrl && key === 'v') {
      ev.preventDefault();
      this.store.pasteClipboard();
      return;
    }
    if (ctrl && key === 's') {
      ev.preventDefault();
      void this.store.saveCurrentProject(ev.shiftKey);
      return;
    }
    if (ctrl && key === 'e') {
      ev.preventDefault();
      this.openExport();
      return;
    }

    if (ctrl) return;

    switch (key) {
      case 'b':
        this.store.activeTool.set('pencil');
        break;
      case 'e':
        this.store.activeTool.set('eraser');
        break;
      case 'g':
        this.store.activeTool.set('bucket');
        break;
      case 'i':
        this.store.activeTool.set('eyedropper');
        break;
      case 'l':
        this.store.activeTool.set('line');
        break;
      case 'r':
        this.store.activeTool.set('rect');
        break;
      case 'o':
        this.store.activeTool.set('ellipse');
        break;
      case 'm':
        this.store.activeTool.set('select');
        break;
      case 'q':
        this.store.activeTool.set('lasso');
        break;
      case 'w':
        this.store.activeTool.set('wand');
        break;
      case 'd':
        this.store.activeTool.set('dither');
        break;
      case 's':
        this.store.activeTool.set('shading');
        break;
      case 'u':
        this.store.activeTool.set('custom-brush');
        break;
      case 'k':
        this.store.activeTool.set('collision');
        break;
      case 'h':
        this.store.activeTool.set('pan');
        break;
      case 'x':
        this.store.swapColors();
        break;
      case ',':
        this.store.stepFrame(-1);
        break;
      case '.':
        this.store.stepFrame(1);
        break;
      case 'enter':
        ev.preventDefault();
        this.store.togglePlayback();
        break;
      case 'delete':
      case 'backspace':
        if (this.store.selectionRect() || this.store.floatingSelection()) {
          ev.preventDefault();
          this.store.deleteSelection();
        } else if (this.store.selectedInstanceId()) {
          ev.preventDefault();
          this.store.deleteInstance(this.store.selectedInstanceId()!);
        }
        break;
      case 'escape':
        if (this.store.selectionRect() || this.store.floatingSelection()) {
          this.store.clearSelection();
        } else if (this.store.selectedInstanceId()) {
          this.store.selectedInstanceId.set(null);
        } else if (this.store.editingComponentId()) {
          this.store.exitComponentEditMode();
        }
        break;
      case '+':
      case '=':
        this.store.zoom.update((z) => Math.min(40, z + 2));
        break;
      case '-':
        this.store.zoom.update((z) => Math.max(1, z - 2));
        break;
      case '0':
        this.store.pan.set({ x: 0, y: 0 });
        this.store.zoom.set(
          this.store.computeIdealZoom(this.store.activeCanvasWidth(), this.store.activeCanvasHeight())
        );
        break;
    }
  }
}
