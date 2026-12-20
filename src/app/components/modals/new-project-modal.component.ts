import { ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18nService } from '../../core/i18n/i18n.service';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { IconComponent } from '../icon/icon.component';

interface SizePreset {
  label: string;
  hintEn: string;
  hintEs: string;
  w: number;
  h: number;
}

@Component({
  selector: 'app-new-project-modal',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="studio-dialog"
      aria-labelledby="new-project-title"
      (pointerdown)="onBackdropPointerDown($event)"
      (pointerup)="onBackdropPointerUp($event)"
    >
      <header class="dlg-header">
        <h1 id="new-project-title" class="dlg-title">{{ i18n.t('modals.newProject.title') }}</h1>
        <form method="dialog">
          <button type="submit" class="close-btn" [attr.aria-label]="i18n.t('common.close')">
            <app-icon name="close" [size]="16" />
          </button>
        </form>
      </header>

      <div class="dlg-body">
        <label class="field">
          <span>{{ i18n.t('modals.newProject.name') }}</span>
          <input type="text" [(ngModel)]="name" autofocus />
        </label>

        <div class="presets-block">
          <span class="presets-label">{{ i18n.t('modals.newProject.presets') }}</span>
          <div class="presets-row">
            @for (p of presets; track p.label) {
              <button
                type="button"
                class="preset-btn"
                [class.active]="width === p.w && height === p.h"
                (click)="applyPreset(p.w, p.h)"
              >
                <span class="mono">{{ p.label }}</span>
                <small>{{ i18n.language() === 'es' ? p.hintEs : p.hintEn }}</small>
              </button>
            }
          </div>
        </div>

        <div class="dims-grid">
          <label class="field">
            <span>{{ i18n.t('modals.newProject.width') }}</span>
            <input type="number" min="4" max="256" [(ngModel)]="width" />
          </label>
          <label class="field">
            <span>{{ i18n.t('modals.newProject.height') }}</span>
            <input type="number" min="4" max="256" [(ngModel)]="height" />
          </label>
        </div>
      </div>

      <footer class="dlg-footer">
        <form method="dialog">
          <button type="submit" class="btn-secondary">{{ i18n.t('common.cancel') }}</button>
        </form>
        <button type="button" class="btn-primary" (click)="create()">
          {{ i18n.t('common.create') }}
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

    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 12px;
      color: var(--text-secondary);
    }

    .field input {
      height: 34px;
      padding: 0 10px;
      background: var(--bg-input);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      font-size: 13px;
    }

    .presets-block {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .presets-label {
      font-size: 12px;
      color: var(--text-secondary);
    }

    .presets-row {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 6px;
    }

    .preset-btn {
      padding: 8px 4px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
    }

    .preset-btn small {
      font-size: 10px;
      color: var(--text-muted);
    }

    .preset-btn.active {
      border-color: var(--accent);
      background: var(--accent-dim);
      color: var(--accent);
    }

    .dims-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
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
      font-size: 12px;
      font-weight: 600;
    }
  `],
})
export class NewProjectModalComponent {
  private readonly store = inject(EditorStoreService);
  readonly i18n = inject(I18nService);
  private readonly dialogRef = viewChild.required<ElementRef<HTMLDialogElement>>('dialogEl');
  private pressedOutside = false;

  name = 'Sprite_01';
  width = 32;
  height = 32;

  readonly presets: readonly SizePreset[] = [
    { label: '16×16', hintEn: 'Icon/Tile', hintEs: 'Ícono/Tile', w: 16, h: 16 },
    { label: '32×32', hintEn: 'Classic', hintEs: 'Clásico', w: 32, h: 32 },
    { label: '48×48', hintEn: 'RPG', hintEs: 'RPG', w: 48, h: 48 },
    { label: '64×64', hintEn: 'Detailed', hintEs: 'Detalle', w: 64, h: 64 },
    { label: '128×128', hintEn: 'Boss/HD', hintEs: 'Boss/HD', w: 128, h: 128 },
  ];

  open(): void {
    this.dialogRef().nativeElement.showModal();
  }

  applyPreset(w: number, h: number): void {
    this.width = w;
    this.height = h;
  }

  create(): void {
    const w = Math.max(4, Math.min(256, Math.round(this.width)));
    const h = Math.max(4, Math.min(256, Math.round(this.height)));
    this.store.newProject(this.name, w, h);
    this.dialogRef().nativeElement.close();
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
