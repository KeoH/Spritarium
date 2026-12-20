import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToolType } from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { IconComponent, IconName } from '../icon/icon.component';

interface ToolItem {
  id: ToolType;
  label: string;
  shortcut: string;
  icon: IconName;
}

@Component({
  selector: 'app-toolbar',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="toolbar" aria-label="Herramientas de dibujo">
      <div class="tool-group">
        @for (tool of tools; track tool.id) {
          <button
            type="button"
            class="tool-btn"
            [class.active]="store.activeTool() === tool.id"
            [title]="tool.label + ' (' + tool.shortcut + ')'"
            [attr.aria-label]="tool.label"
            [attr.aria-pressed]="store.activeTool() === tool.id"
            (click)="selectTool(tool.id)"
          >
            <app-icon [name]="tool.icon" [size]="18" />
            <span class="shortcut-badge">{{ tool.shortcut }}</span>
          </button>
        }
      </div>

      <div class="divider"></div>

      <div class="color-stack" title="Color primario / secundario (X para intercambiar)">
        <button
          type="button"
          class="swatch secondary"
          [style.background]="store.secondaryColor()"
          aria-label="Color secundario"
          (click)="store.swapColors()"
        ></button>
        <button
          type="button"
          class="swatch primary"
          [style.background]="store.primaryColor()"
          aria-label="Color primario"
          (click)="store.swapColors()"
        ></button>
        <button
          type="button"
          class="swap-btn"
          title="Intercambiar colores (X)"
          aria-label="Intercambiar colores"
          (click)="store.swapColors()"
        >
          <app-icon name="swap" [size]="12" />
        </button>
      </div>
    </aside>
  `,
  styles: [`
    :host {
      display: flex;
      flex-shrink: 0;
    }

    .toolbar {
      width: 54px;
      background: var(--bg-panel);
      border-right: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 8px 6px;
      gap: 6px;
      z-index: 5;
    }

    .tool-group {
      display: flex;
      flex-direction: column;
      gap: 4px;
      width: 100%;
      align-items: center;
    }

    .tool-btn {
      position: relative;
      width: 40px;
      height: 38px;
      border-radius: var(--radius-md);
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
    }

    .tool-btn:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .tool-btn.active {
      background: var(--accent-dim);
      border-color: var(--accent);
      color: var(--accent);
    }

    .shortcut-badge {
      position: absolute;
      right: 3px;
      bottom: 2px;
      font-family: var(--font-mono);
      font-size: 9px;
      opacity: 0.65;
      line-height: 1;
    }

    .divider {
      width: 28px;
      height: 1px;
      background: var(--border-subtle);
      margin: 4px 0;
    }

    .color-stack {
      position: relative;
      width: 38px;
      height: 44px;
      margin-top: auto;
      margin-bottom: 4px;
    }

    .swatch {
      position: absolute;
      width: 24px;
      height: 24px;
      border-radius: 5px;
      border: 2px solid var(--bg-panel);
      box-shadow: 0 0 0 1px var(--border-strong);
      padding: 0;
    }

    .swatch.primary {
      top: 0;
      left: 0;
      z-index: 2;
    }

    .swatch.secondary {
      bottom: 4px;
      right: 0;
      z-index: 1;
    }

    .swap-btn {
      position: absolute;
      top: -2px;
      right: -2px;
      width: 16px;
      height: 16px;
      border-radius: 4px;
      border: none;
      background: var(--bg-surface);
      color: var(--text-secondary);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0;
    }

    .swap-btn:hover {
      color: var(--text-primary);
      background: var(--bg-surface-active);
    }
  `],
})
export class ToolbarComponent {
  readonly store = inject(EditorStoreService);

  readonly tools: ToolItem[] = [
    { id: 'pencil', label: 'Lápiz', shortcut: 'B', icon: 'pencil' },
    { id: 'eraser', label: 'Borrador', shortcut: 'E', icon: 'eraser' },
    { id: 'bucket', label: 'Bote de pintura', shortcut: 'G', icon: 'bucket' },
    { id: 'eyedropper', label: 'Cuentagotas', shortcut: 'I', icon: 'eyedropper' },
    { id: 'line', label: 'Línea pixel-perfect', shortcut: 'L', icon: 'line' },
    { id: 'rect', label: 'Rectángulo', shortcut: 'R', icon: 'rect' },
    { id: 'ellipse', label: 'Elipse', shortcut: 'O', icon: 'ellipse' },
    { id: 'select', label: 'Selección / Mover', shortcut: 'M', icon: 'select' },
    { id: 'pan', label: 'Mover lienzo', shortcut: 'H', icon: 'pan' },
  ];

  selectTool(tool: ToolType): void {
    if (tool !== 'select') {
      this.store.commitFloatingSelection(true);
    }
    this.store.activeTool.set(tool);
  }
}
