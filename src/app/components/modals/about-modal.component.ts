import { ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-about-modal',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="studio-dialog about-dialog"
      aria-labelledby="about-title"
      (pointerdown)="onBackdropPointerDown($event)"
      (pointerup)="onBackdropPointerUp($event)"
    >
      <header class="dlg-header">
        <h1 id="about-title" class="dlg-title">{{ i18n.t('about.title') }}</h1>
        <form method="dialog">
          <button
            type="submit"
            class="close-btn"
            [attr.aria-label]="i18n.t('common.close')"
            autofocus
          >
            <app-icon name="close" [size]="16" />
          </button>
        </form>
      </header>

      <div class="dlg-body">
        <div class="about-hero">
          <img
            src="icon.svg"
            class="about-icon"
            width="72"
            height="72"
            alt="Spritarium"
          />
          <div class="about-meta">
            <div class="about-name-row">
              <span class="about-badge">SPRITARIUM</span>
              <span class="about-studio">STUDIO</span>
              <span class="about-version">{{ i18n.t('about.version') }}</span>
            </div>
            <p class="about-desc">{{ i18n.t('about.description') }}</p>
          </div>
        </div>
      </div>

      <footer class="dlg-footer">
        <form method="dialog">
          <button type="submit" class="btn-close-footer">{{ i18n.t('common.close') }}</button>
        </form>
      </footer>
    </dialog>
  `,
  styles: [`
    .about-dialog {
      max-width: min(92vw, 440px);
    }

    .dlg-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px;
      border-bottom: 1px solid var(--border-subtle);
    }

    .dlg-title {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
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
    }

    .close-btn:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .dlg-body {
      padding: 20px 18px;
    }

    .about-hero {
      display: flex;
      align-items: flex-start;
      gap: 16px;
    }

    .about-icon {
      width: 72px;
      height: 72px;
      border-radius: 16px;
      flex-shrink: 0;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
    }

    .about-meta {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
    }

    .about-name-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .about-badge {
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--accent-dim);
      border: 1px solid var(--accent-border);
      color: var(--accent-hover);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
    }

    .about-studio {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--text-secondary);
    }

    .about-version {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--info);
      background: var(--info-dim);
      border: 1px solid var(--info-border);
      border-radius: 10px;
      padding: 1px 7px;
    }

    .about-desc {
      margin: 0;
      font-size: 12.5px;
      line-height: 1.5;
      color: var(--text-secondary);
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
      padding: 0 14px;
      border-radius: 6px;
      border: 1px solid var(--border-strong);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 12.5px;
      font-weight: 500;
    }

    .btn-close-footer:hover {
      background: var(--bg-surface-hover);
    }
  `],
})
export class AboutModalComponent {
  readonly i18n = inject(I18nService);
  private readonly dialogEl = viewChild.required<ElementRef<HTMLDialogElement>>('dialogEl');
  private pointerDownOnBackdrop = false;

  open(): void {
    const dlg = this.dialogEl().nativeElement;
    if (!dlg.open) {
      dlg.showModal();
    }
  }

  onBackdropPointerDown(ev: PointerEvent): void {
    this.pointerDownOnBackdrop = ev.target === this.dialogEl().nativeElement;
  }

  onBackdropPointerUp(ev: PointerEvent): void {
    if (this.pointerDownOnBackdrop && ev.target === this.dialogEl().nativeElement) {
      this.dialogEl().nativeElement.close();
    }
    this.pointerDownOnBackdrop = false;
  }
}
