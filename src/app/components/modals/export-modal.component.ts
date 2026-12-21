import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18nService } from '../../core/i18n/i18n.service';
import { ExportOptions, getTotalFrameCount } from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { FileIoService } from '../../core/services/file-io.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-export-modal',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="studio-dialog"
      aria-labelledby="export-title"
      (pointerdown)="onBackdropPointerDown($event)"
      (pointerup)="onBackdropPointerUp($event)"
    >
      <header class="dlg-header">
        <h1 id="export-title" class="dlg-title">{{ i18n.t('export.title') }}</h1>
        <form method="dialog">
          <button type="submit" class="close-btn" [attr.aria-label]="i18n.t('common.close')">
            <app-icon name="close" [size]="16" />
          </button>
        </form>
      </header>

      <div class="dlg-body">
        <div class="format-tabs" role="radiogroup" [attr.aria-label]="i18n.t('export.format')">
          <button
            type="button"
            role="radio"
            class="fmt-btn"
            [class.active]="options.format === 'spritesheet'"
            [attr.aria-checked]="options.format === 'spritesheet'"
            (click)="setFormat('spritesheet')"
          >
            <strong>{{ i18n.t('export.spritesheet') }}</strong>
          </button>
          <button
            type="button"
            role="radio"
            class="fmt-btn"
            [class.active]="options.format === 'png-sequence'"
            [attr.aria-checked]="options.format === 'png-sequence'"
            (click)="setFormat('png-sequence')"
          >
            <strong>{{ i18n.t('export.pngSequence') }}</strong>
          </button>
          <button
            type="button"
            role="radio"
            class="fmt-btn"
            [class.active]="options.format === 'gif'"
            [attr.aria-checked]="options.format === 'gif'"
            (click)="setFormat('gif')"
          >
            <strong>{{ i18n.t('export.gif') }}</strong>
          </button>
          <button
            type="button"
            role="radio"
            class="fmt-btn"
            [class.active]="options.format === 'png'"
            [attr.aria-checked]="options.format === 'png'"
            (click)="setFormat('png')"
          >
            <strong>{{ i18n.t('export.png') }}</strong>
          </button>
        </div>

        <div class="options-grid">
          <label class="field">
            <span>{{ i18n.t('export.scale') }}</span>
            <select [ngModel]="options.scale" (ngModelChange)="onScaleChange($event)">
              <option [value]="1">1x</option>
              <option [value]="2">2x</option>
              <option [value]="4">4x</option>
              <option [value]="8">8x</option>
            </select>
          </label>

          @if (options.format !== 'png') {
            <label class="field">
              <span>{{ i18n.t('export.animationScope') }}</span>
              <select
                [disabled]="!!options.splitByAnimation && store.project().animations.length > 0"
                [ngModel]="options.animationId ?? ''"
                (ngModelChange)="options.animationId = $event || null; refreshPreview()"
              >
                <option value="">
                  {{ i18n.t('export.allAnimations') }} ({{ totalFrames() }})
                </option>
                @for (anim of store.project().animations; track anim.id) {
                  <option [value]="anim.id">
                    {{ anim.name }} ({{ anim.frames.length }})
                  </option>
                }
              </select>
            </label>
          }

          @if (options.format === 'spritesheet') {
            <label class="field">
              <span>{{ i18n.t('export.layout') }}</span>
              <select
                [ngModel]="options.layout"
                (ngModelChange)="options.layout = $event; refreshPreview()"
              >
                <option value="horizontal">{{ i18n.t('export.layoutHorizontal') }}</option>
                <option value="vertical">{{ i18n.t('export.layoutVertical') }}</option>
                <option value="grid">{{ i18n.t('export.layoutGrid') }}</option>
              </select>
            </label>

            <label class="field">
              <span>{{ i18n.t('export.padding') }}</span>
              <input
                type="number"
                min="0"
                max="16"
                [ngModel]="options.padding"
                (ngModelChange)="options.padding = +$event; refreshPreview()"
              />
            </label>
          }
        </div>

        @if (options.format !== 'png') {
          <div class="checks-stack">
            @if (options.format === 'spritesheet') {
              <label class="check-row">
                <input type="checkbox" [(ngModel)]="options.includeJson" />
                <span>{{ i18n.t('export.includeJson') }}</span>
              </label>

              <label class="check-row" [class.disabled]="!options.includeJson">
                <input
                  type="checkbox"
                  [disabled]="!options.includeJson"
                  [(ngModel)]="options.includeMetadata"
                />
                <span>{{ i18n.t('export.includeMetadata') }}</span>
              </label>
            }

            @if (
              options.format === 'spritesheet' ||
              options.format === 'png-sequence' ||
              options.format === 'gif'
            ) {
              <label class="check-row">
                <input type="checkbox" [(ngModel)]="options.splitByAnimation" />
                <span>{{ i18n.t('export.splitByAnimation') }}</span>
              </label>
            }

            @if (options.format === 'spritesheet' || options.format === 'png-sequence') {
              <label class="check-row">
                <input type="checkbox" [(ngModel)]="options.splitByLayer" />
                <span>{{ i18n.t('export.splitByLayer') }}</span>
              </label>
            }
          </div>
        }

        @if (options.format === 'spritesheet') {
          <div class="sheet-preview-box">
            <div class="sheet-preview-meta mono">
              <span>{{ i18n.t('export.preview') }}</span>
              <span>{{ previewDims() }}</span>
            </div>
            <div class="sheet-preview-stage pixel-checker studio-scroll">
              @if (previewDataUrl()) {
                <img
                  [src]="previewDataUrl()"
                  [alt]="i18n.t('export.preview')"
                  class="pixelated"
                />
              }
            </div>
          </div>
        }
      </div>

      <footer class="dlg-footer">
        <form method="dialog">
          <button type="submit" class="btn-secondary">{{ i18n.t('common.cancel') }}</button>
        </form>
        <button type="button" class="btn-primary" [disabled]="exporting()" (click)="runExport()">
          <app-icon name="export" [size]="14" />
          <span>{{ exporting() ? i18n.t('export.exporting') : i18n.t('export.exportNow') }}</span>
        </button>
      </footer>
    </dialog>
  `,
  styles: [`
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
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .format-tabs {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }

    .fmt-btn {
      padding: 9px 10px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      text-align: left;
      color: var(--text-primary);
    }

    .fmt-btn:hover {
      background: var(--bg-surface-hover);
      border-color: var(--border-strong);
    }

    .fmt-btn strong {
      font-size: 12px;
      font-weight: 600;
    }

    .fmt-btn.active {
      border-color: var(--accent);
      background: var(--accent-dim);
      color: var(--accent-hover);
    }

    .options-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
      color: var(--text-secondary);
    }

    .field select,
    .field input {
      height: 32px;
      padding: 0 8px;
      background: var(--bg-input);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      font-size: 12px;
    }

    .field select:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .checks-stack {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .check-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: var(--text-secondary);
      cursor: pointer;
    }

    .check-row.disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .sheet-preview-box {
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--bg-surface);
    }

    .sheet-preview-meta {
      display: flex;
      justify-content: space-between;
      padding: 6px 10px;
      font-size: 11px;
      color: var(--text-secondary);
      border-bottom: 1px solid var(--border-subtle);
    }

    .sheet-preview-stage {
      padding: 12px;
      max-height: 150px;
      overflow: auto;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .sheet-preview-stage img {
      max-height: 120px;
      max-width: 100%;
      object-fit: contain;
    }

    .dlg-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding: 12px 18px;
      border-top: 1px solid var(--border-subtle);
      background: var(--bg-surface);
    }

    .btn-secondary,
    .btn-primary {
      height: 32px;
      padding: 0 14px;
      border-radius: var(--radius-md);
      font-size: 12px;
      font-weight: 600;
      border: 1px solid transparent;
      display: inline-flex;
      align-items: center;
      gap: 6px;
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

    .mono {
      font-family: var(--font-mono);
    }
  `],
})
export class ExportModalComponent {
  readonly store = inject(EditorStoreService);
  readonly i18n = inject(I18nService);
  private readonly fileIo = inject(FileIoService);
  private readonly dialogRef = viewChild.required<ElementRef<HTMLDialogElement>>('dialogEl');
  private pressedOutside = false;

  readonly exporting = signal(false);
  readonly previewDataUrl = signal<string>('');
  readonly previewDims = signal<string>('');

  options: ExportOptions = {
    format: 'spritesheet',
    layout: 'horizontal',
    scale: 2,
    padding: 0,
    includeJson: true,
    includeMetadata: true,
    splitByAnimation: false,
    splitByLayer: false,
    animationId: null,
  };

  totalFrames(): number {
    return getTotalFrameCount(this.store.project());
  }

  open(): void {
    this.store.commitFloatingSelection(true);
    this.refreshPreview();
    this.dialogRef().nativeElement.showModal();
  }

  setFormat(fmt: ExportOptions['format']): void {
    this.options.format = fmt;
    this.refreshPreview();
  }

  onScaleChange(val: unknown): void {
    const n = Number(val);
    if (n === 1 || n === 2 || n === 4 || n === 8) {
      this.options.scale = n;
      this.refreshPreview();
    }
  }

  refreshPreview(): void {
    if (this.options.format !== 'spritesheet') return;
    const { canvas } = this.fileIo.buildSpriteSheet(this.store.project(), this.options);
    this.previewDataUrl.set(canvas.toDataURL('image/png'));
    this.previewDims.set(`${canvas.width} × ${canvas.height} px`);
  }

  async runExport(): Promise<void> {
    this.exporting.set(true);
    try {
      const ok = await this.fileIo.exportAsset(
        this.store.project(),
        this.store.activeFrameIndex(),
        this.options,
        this.store.activeAnimationId()
      );
      if (ok) {
        this.store.statusMessage.set(
          `${this.i18n.t('export.exportNow')} (${this.options.format.toUpperCase()}) — ${this.i18n.t('common.done')}`
        );
        this.dialogRef().nativeElement.close();
      }
    } finally {
      this.exporting.set(false);
    }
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
