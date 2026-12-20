import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { IconComponent } from '../icon/icon.component';

export type UnsavedChangesChoice = 'save' | 'discard' | 'cancel';

export interface UnsavedChangesPrompt {
  projectName: string;
  actionLabel: string;
}

@Component({
  selector: 'app-unsaved-changes-modal',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="studio-dialog unsaved-dialog"
      aria-labelledby="unsaved-title"
      aria-describedby="unsaved-desc"
      (close)="onDialogClose()"
    >
      <header class="dlg-header">
        <div class="dlg-title-row">
          <span class="warn-dot" aria-hidden="true"></span>
          <h1 id="unsaved-title" class="dlg-title">{{ i18n.t('modals.unsaved.title') }}</h1>
        </div>
        <form method="dialog">
          <button
            type="submit"
            value="cancel"
            class="close-btn"
            [attr.aria-label]="i18n.t('common.cancel')"
          >
            <app-icon name="close" [size]="16" />
          </button>
        </form>
      </header>

      <div class="dlg-body">
        <p id="unsaved-desc" class="dlg-message">
          {{ i18n.t('modals.unsaved.message', { name: projectName() }) }}
        </p>
        @if (actionLabel()) {
          <p class="dlg-action-context">{{ actionContextText() }}</p>
        }
      </div>

      <footer class="dlg-footer">
        <form method="dialog" class="footer-form">
          <button type="submit" value="discard" class="btn-danger">
            {{ i18n.t('modals.unsaved.discard') }}
          </button>
          <div class="footer-right">
            <button type="submit" value="cancel" class="btn-secondary" autofocus>
              {{ i18n.t('common.cancel') }}
            </button>
            <button type="submit" value="save" class="btn-primary">
              {{ i18n.t('modals.unsaved.saveAndContinue') }}
            </button>
          </div>
        </form>
      </footer>
    </dialog>
  `,
  styles: [`
    .unsaved-dialog {
      max-inline-size: min(92vw, 468px);
    }

    .dlg-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px;
      border-block-end: 1px solid var(--border-subtle);
    }

    .dlg-title-row {
      display: flex;
      align-items: center;
      gap: 9px;
    }

    .warn-dot {
      inline-size: 9px;
      block-size: 9px;
      border-radius: 999px;
      background: var(--amber);
      box-shadow: 0 0 0 3px var(--amber-dim);
      flex-shrink: 0;
    }

    .dlg-title {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
      color: var(--text-primary);
    }

    .close-btn {
      min-inline-size: 28px;
      min-block-size: 28px;
      border-radius: var(--radius-sm);
      border: none;
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    @media (hover: hover) {
      .close-btn:hover {
        background: var(--bg-surface-hover);
        color: var(--text-primary);
      }
    }

    .dlg-body {
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .dlg-message {
      margin: 0;
      font-size: 13.5px;
      line-height: 1.5;
      color: var(--text-primary);
    }

    .dlg-action-context {
      margin: 0;
      font-size: 12.5px;
      line-height: 1.45;
      color: var(--text-secondary);
    }

    .dlg-footer {
      padding: 12px 18px;
      border-block-start: 1px solid var(--border-subtle);
      background: var(--bg-surface);
    }

    .footer-form {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }

    .footer-right {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-inline-start: auto;
    }

    .btn-danger,
    .btn-secondary,
    .btn-primary {
      min-block-size: 32px;
      padding: 0 14px;
      border-radius: var(--radius-md);
      font-size: 12.5px;
      font-weight: 600;
      border: 1px solid transparent;
    }

    .btn-danger {
      background: var(--danger-dim);
      border-color: rgba(239, 68, 68, 0.38);
      color: #fca5a5;
    }

    .btn-secondary {
      background: var(--bg-panel);
      border-color: var(--border-strong);
      color: var(--text-secondary);
    }

    .btn-primary {
      background: var(--accent);
      color: var(--accent-text);
    }

    @media (hover: hover) {
      .btn-danger:hover {
        background: rgba(239, 68, 68, 0.28);
        border-color: rgba(239, 68, 68, 0.6);
        color: #fee2e2;
      }

      .btn-secondary:hover {
        background: var(--bg-surface-hover);
        color: var(--text-primary);
      }

      .btn-primary:hover {
        background: var(--accent-hover);
      }
    }
  `],
})
export class UnsavedChangesModalComponent {
  readonly i18n = inject(I18nService);
  private readonly dialogRef = viewChild.required<ElementRef<HTMLDialogElement>>('dialogEl');

  readonly projectName = signal('');
  readonly actionLabel = signal('');

  private pendingResolve: ((choice: UnsavedChangesChoice) => void) | null = null;
  private pendingPromise: Promise<UnsavedChangesChoice> | null = null;

  actionContextText(): string {
    const action = this.actionLabel().trim();
    if (this.i18n.language() === 'es') {
      return action
        ? `Si descartas los cambios antes de ${action}, perderás todas las modificaciones desde el último guardado.`
        : 'Si no guardas, se perderán todas las modificaciones realizadas desde el último guardado.';
    }
    return action
      ? `Discarding changes before "${action}" will permanently lose all edits made since the last save.`
      : 'If you do not save, all changes made since the last save will be lost.';
  }

  confirm(prompt: UnsavedChangesPrompt): Promise<UnsavedChangesChoice> {
    if (this.pendingPromise) {
      return this.pendingPromise;
    }

    this.projectName.set(prompt.projectName);
    this.actionLabel.set(prompt.actionLabel);

    const dlg = this.dialogRef().nativeElement;
    dlg.returnValue = '';

    this.pendingPromise = new Promise<UnsavedChangesChoice>((resolve) => {
      this.pendingResolve = resolve;
    });

    if (!dlg.open) {
      dlg.showModal();
    }

    return this.pendingPromise;
  }

  onDialogClose(): void {
    const dlg = this.dialogRef().nativeElement;
    const raw = dlg.returnValue;
    // Reset returnValue so Esc or future dismissals never read a stale choice
    dlg.returnValue = '';

    const choice: UnsavedChangesChoice =
      raw === 'save' || raw === 'discard' ? raw : 'cancel';

    const resolve = this.pendingResolve;
    this.pendingResolve = null;
    this.pendingPromise = null;
    resolve?.(choice);
  }
}
