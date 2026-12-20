import { ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-shortcuts-modal',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="studio-dialog shortcuts-dialog"
      aria-labelledby="shortcuts-title"
      (pointerdown)="onBackdropPointerDown($event)"
      (pointerup)="onBackdropPointerUp($event)"
    >
      <header class="dlg-header">
        <h1 id="shortcuts-title" class="dlg-title">{{ i18n.t('shortcuts.title') }}</h1>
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

      <div class="dlg-body studio-scroll">
        <div class="shortcuts-grid">
          <div class="group">
            <h2>{{ i18n.t('shortcuts.tools') }}</h2>
            <dl>
              <div><dt>B</dt><dd>{{ i18n.t('tools.pencil') }}</dd></div>
              <div><dt>E</dt><dd>{{ i18n.t('tools.eraser') }}</dd></div>
              <div><dt>G</dt><dd>{{ i18n.t('tools.bucket') }}</dd></div>
              <div><dt>I / Alt+Click</dt><dd>{{ i18n.t('tools.eyedropper') }}</dd></div>
              <div><dt>L</dt><dd>{{ i18n.t('tools.line') }}</dd></div>
              <div><dt>R / O</dt><dd>{{ i18n.t('tools.rect') }} / {{ i18n.t('tools.ellipse') }}</dd></div>
              <div><dt>M</dt><dd>{{ i18n.t('tools.select') }}</dd></div>
              <div><dt>Q</dt><dd>{{ i18n.t('tools.lasso') }}</dd></div>
              <div><dt>W</dt><dd>{{ i18n.t('tools.wand') }}</dd></div>
              <div><dt>D</dt><dd>{{ i18n.t('tools.dither') }}</dd></div>
              <div><dt>S</dt><dd>{{ i18n.t('tools.shading') }}</dd></div>
              <div><dt>U</dt><dd>{{ i18n.t('tools.customBrush') }}</dd></div>
              <div><dt>K</dt><dd>{{ i18n.t('tools.collision') }}</dd></div>
              <div><dt>H / Space</dt><dd>{{ i18n.t('tools.pan') }}</dd></div>
              <div><dt>X</dt><dd>{{ i18n.t('palette.swapColors') }}</dd></div>
            </dl>
          </div>

          <div class="col-stack">
            <div class="group">
              <h2>{{ i18n.t('shortcuts.edit') }}</h2>
              <dl>
                <div><dt>Ctrl + Z</dt><dd>{{ i18n.t('menu.undo') }}</dd></div>
                <div><dt>Ctrl + Y</dt><dd>{{ i18n.t('menu.redo') }}</dd></div>
                <div><dt>Ctrl + C / V</dt><dd>{{ i18n.t('menu.copy') }} / {{ i18n.t('menu.paste') }}</dd></div>
                <div><dt>Del</dt><dd>{{ i18n.t('menu.delete') }}</dd></div>
                <div><dt>Esc</dt><dd>{{ i18n.t('common.clear') }} / {{ i18n.t('canvas.exitComponentEdit') }}</dd></div>
              </dl>
            </div>

            <div class="group">
              <h2>{{ i18n.t('shortcuts.animation') }}</h2>
              <dl>
                <div><dt>Enter</dt><dd>{{ i18n.t('menu.playPause') }}</dd></div>
                <div><dt>, / .</dt><dd>{{ i18n.t('timeline.onionPrev') }} / {{ i18n.t('timeline.onionNext') }}</dd></div>
                <div><dt>+ / - / 0</dt><dd>{{ i18n.t('canvas.zoom') }} / {{ i18n.t('canvas.fit') }}</dd></div>
              </dl>
            </div>

            <div class="group">
              <h2>{{ i18n.t('shortcuts.general') }}</h2>
              <dl>
                <div><dt>Ctrl + S</dt><dd>{{ i18n.t('menu.saveProject') }}</dd></div>
                <div><dt>Ctrl + E</dt><dd>{{ i18n.t('menu.export') }}</dd></div>
                <div><dt>Ctrl + ,</dt><dd>{{ i18n.t('settings.title') }}</dd></div>
                <div><dt>F1</dt><dd>{{ i18n.t('menu.userGuide') }}</dd></div>
                <div><dt>?</dt><dd>{{ i18n.t('menu.shortcuts') }}</dd></div>
              </dl>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  `,
  styles: [`
    .shortcuts-dialog {
      max-width: min(94vw, 680px);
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
      padding: 16px 18px 20px;
      max-height: min(76vh, 560px);
      overflow-y: auto;
    }

    .shortcuts-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 22px;
    }

    .col-stack {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .group h2 {
      margin: 0 0 10px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--accent);
    }

    dl {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    dl > div {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 12px;
    }

    dt {
      font-family: var(--font-mono);
      font-size: 11px;
      padding: 2px 6px;
      border-radius: 4px;
      background: var(--bg-surface);
      border: 1px solid var(--border-strong);
      color: var(--text-primary);
      white-space: nowrap;
    }

    dd {
      margin: 0;
      color: var(--text-secondary);
      text-align: right;
    }
  `],
})
export class ShortcutsModalComponent {
  readonly i18n = inject(I18nService);
  private readonly dialogRef = viewChild.required<ElementRef<HTMLDialogElement>>('dialogEl');
  private pressedOutside = false;

  open(): void {
    this.dialogRef().nativeElement.showModal();
  }

  onBackdropPointerDown(e: PointerEvent): void {
    const d = this.dialogRef().nativeElement;
    const r = d.getBoundingClientRect();
    this.pressedOutside =
      e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  }

  onBackdropPointerUp(e: PointerEvent): void {
    const d = this.dialogRef().nativeElement;
    const r = d.getBoundingClientRect();
    const outside =
      e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (this.pressedOutside && outside) {
      d.close();
    }
    this.pressedOutside = false;
  }
}
