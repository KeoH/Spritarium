import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ExportOptions } from '../../core/models/project.models';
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
        <h1 id="export-title" class="dlg-title">Exportar asset para videojuego</h1>
        <form method="dialog">
          <button type="submit" class="close-btn" aria-label="Cerrar">
            <app-icon name="close" [size]="16" />
          </button>
        </form>
      </header>

      <div class="dlg-body">
        <div class="format-tabs">
          <button
            type="button"
            class="fmt-btn"
            [class.active]="options.format === 'spritesheet'"
            (click)="setFormat('spritesheet')"
          >
            <strong>Sprite Sheet + JSON</strong>
            <small>Atlas PNG + metadatos</small>
          </button>
          <button
            type="button"
            class="fmt-btn"
            [class.active]="options.format === 'gif'"
            (click)="setFormat('gif')"
          >
            <strong>GIF Animado</strong>
            <small>Bucle con transparencia</small>
          </button>
          <button
            type="button"
            class="fmt-btn"
            [class.active]="options.format === 'png'"
            (click)="setFormat('png')"
          >
            <strong>PNG (Fotograma)</strong>
            <small>Imagen estática actual</small>
          </button>
        </div>

        <div class="options-grid">
          <label class="field">
            <span>Escala entera</span>
            <select [ngModel]="options.scale" (ngModelChange)="onScaleChange($event)">
              <option [value]="1">1x (Original)</option>
              <option [value]="2">2x</option>
              <option [value]="4">4x</option>
              <option [value]="8">8x</option>
            </select>
          </label>

          @if (options.format !== 'png') {
            <label class="field">
              <span>Rango / Etiqueta</span>
              <select [ngModel]="options.tagId ?? ''" (ngModelChange)="options.tagId = $event || null; refreshPreview()">
                <option value="">Todos los fotogramas ({{ store.project().frames.length }})</option>
                @for (tag of store.project().tags; track tag.id) {
                  <option [value]="tag.id">{{ tag.name }} (F{{ tag.fromFrame + 1 }}–F{{ tag.toFrame + 1 }})</option>
                }
              </select>
            </label>
          }

          @if (options.format === 'spritesheet') {
            <label class="field">
              <span>Disposición del atlas</span>
              <select [ngModel]="options.layout" (ngModelChange)="options.layout = $event; refreshPreview()">
                <option value="horizontal">Tira horizontal</option>
                <option value="vertical">Tira vertical</option>
                <option value="grid">Cuadrícula compacta</option>
              </select>
            </label>

            <label class="field">
              <span>Margen / Padding (px)</span>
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

        @if (options.format === 'spritesheet') {
          <label class="check-row">
            <input type="checkbox" [(ngModel)]="options.includeJson" />
            <span>Exportar metadatos JSON (coordenadas, tiempos y tags compatibles con Godot/Unity/Aseprite)</span>
          </label>

          <div class="sheet-preview-box">
            <div class="sheet-preview-meta mono">
              <span>Vista previa del Sprite Sheet</span>
              <span>{{ previewDims() }}</span>
            </div>
            <div class="sheet-preview-stage pixel-checker studio-scroll">
              @if (previewDataUrl()) {
                <img [src]="previewDataUrl()" alt="Vista previa del sprite sheet" class="pixelated" />
              }
            </div>
          </div>
        }
      </div>

      <footer class="dlg-footer">
        <form method="dialog">
          <button type="submit" class="btn-secondary">Cancelar</button>
        </form>
        <button type="button" class="btn-primary" [disabled]="exporting()" (click)="runExport()">
          <app-icon name="export" [size]="14" />
          <span>{{ exporting() ? 'Exportando…' : 'Exportar ahora' }}</span>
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
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }

    .fmt-btn {
      padding: 10px 8px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      text-align: left;
    }

    .fmt-btn strong {
      font-size: 12px;
    }

    .fmt-btn small {
      font-size: 10px;
      color: var(--text-muted);
    }

    .fmt-btn.active {
      border-color: var(--accent);
      background: var(--accent-dim);
      color: var(--accent);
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

    .check-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: var(--text-secondary);
      cursor: pointer;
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
    tagId: null,
  };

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
        this.options
      );
      if (ok) {
        this.store.statusMessage.set(`Exportación (${this.options.format.toUpperCase()}) completada`);
        this.dialogRef().nativeElement.close();
      }
    } finally {
      this.exporting.set(false);
    }
  }

  onBackdropPointerDown(e: PointerEvent): void {
    const d = this.dialogRef().nativeElement;
    const r = d.getBoundingClientRect();
    this.pressedOutside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  }

  onBackdropPointerUp(e: PointerEvent): void {
    const d = this.dialogRef().nativeElement;
    const r = d.getBoundingClientRect();
    const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (this.pressedOutside && outside) {
      d.close();
    }
    this.pressedOutside = false;
  }
}
