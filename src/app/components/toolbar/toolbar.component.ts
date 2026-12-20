import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { ToolType } from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { IconComponent, IconName } from '../icon/icon.component';

interface ToolItem {
  id: ToolType;
  labelKey: string;
  shortcut: string;
  icon: IconName;
}

@Component({
  selector: 'app-toolbar',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="toolbar" [attr.aria-label]="i18n.t('shortcuts.tools')">
      <div class="tool-scroll">
        @for (group of toolGroups; track $index; let last = $last) {
          <div class="tool-group">
            @for (tool of group; track tool.id) {
              <button
                type="button"
                class="tool-btn"
                [class.active]="store.activeTool() === tool.id"
                [title]="i18n.t(tool.labelKey) + ' (' + tool.shortcut + ')'"
                [attr.aria-label]="i18n.t(tool.labelKey)"
                [attr.aria-pressed]="store.activeTool() === tool.id"
                (click)="selectTool(tool.id)"
              >
                <app-icon [name]="tool.icon" [size]="17" />
                <span class="shortcut-badge">{{ tool.shortcut }}</span>
              </button>
            }
          </div>
          @if (!last) {
            <div class="group-divider"></div>
          }
        }
      </div>

      <div class="divider"></div>

      <div class="color-stack" [title]="i18n.t('palette.swapColors') + ' (X)'">
        <button
          type="button"
          class="swatch secondary"
          [style.background]="store.secondaryColor()"
          [attr.aria-label]="i18n.t('palette.secondary')"
          [title]="i18n.t('palette.secondary') + ': ' + store.secondaryColor()"
          (click)="store.swapColors()"
        ></button>
        <button
          type="button"
          class="swatch primary"
          [style.background]="store.primaryColor()"
          [attr.aria-label]="i18n.t('palette.primary')"
          [title]="i18n.t('palette.primary') + ': ' + store.primaryColor()"
          (click)="store.swapColors()"
        ></button>
        <button
          type="button"
          class="swap-btn"
          [title]="i18n.t('palette.swapColors') + ' (X)'"
          [attr.aria-label]="i18n.t('palette.swapColors')"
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
      min-height: 0;
    }

    .toolbar {
      width: 54px;
      height: 100%;
      min-height: 0;
      background: var(--bg-panel);
      border-right: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 6px 5px 8px;
      gap: 4px;
      z-index: 5;
      overflow: hidden;
    }

    .tool-scroll {
      flex: 1;
      min-height: 0;
      width: 100%;
      overflow-y: auto;
      overflow-x: hidden;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      scrollbar-width: none;
    }

    .tool-scroll::-webkit-scrollbar {
      display: none;
    }

    .tool-group {
      display: flex;
      flex-direction: column;
      gap: 3px;
      width: 100%;
      align-items: center;
    }

    .group-divider {
      width: 24px;
      height: 1px;
      background: var(--border-subtle);
      margin: 2px 0;
      flex-shrink: 0;
    }

    .tool-btn {
      position: relative;
      width: 40px;
      height: 32px;
      flex-shrink: 0;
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
      bottom: 1px;
      font-family: var(--font-mono);
      font-size: 8.5px;
      opacity: 0.65;
      line-height: 1;
    }

    .divider {
      width: 28px;
      height: 1px;
      background: var(--border-subtle);
      margin: 2px 0;
      flex-shrink: 0;
    }

    .color-stack {
      position: relative;
      width: 38px;
      height: 44px;
      flex-shrink: 0;
      margin-bottom: 2px;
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
  readonly i18n = inject(I18nService);

  readonly toolGroups: ToolItem[][] = [
    [
      { id: 'pencil', labelKey: 'tools.pencil', shortcut: 'B', icon: 'pencil' },
      { id: 'eraser', labelKey: 'tools.eraser', shortcut: 'E', icon: 'eraser' },
      { id: 'bucket', labelKey: 'tools.bucket', shortcut: 'G', icon: 'bucket' },
      { id: 'eyedropper', labelKey: 'tools.eyedropper', shortcut: 'I', icon: 'eyedropper' },
      { id: 'line', labelKey: 'tools.line', shortcut: 'L', icon: 'line' },
      { id: 'rect', labelKey: 'tools.rect', shortcut: 'R', icon: 'rect' },
      { id: 'ellipse', labelKey: 'tools.ellipse', shortcut: 'O', icon: 'ellipse' },
    ],
    [
      { id: 'select', labelKey: 'tools.select', shortcut: 'M', icon: 'select' },
      { id: 'lasso', labelKey: 'tools.lasso', shortcut: 'Q', icon: 'lasso' },
      { id: 'wand', labelKey: 'tools.wand', shortcut: 'W', icon: 'wand' },
    ],
    [
      { id: 'dither', labelKey: 'tools.dither', shortcut: 'D', icon: 'dither' },
      { id: 'shading', labelKey: 'tools.shading', shortcut: 'S', icon: 'shading' },
      { id: 'custom-brush', labelKey: 'tools.customBrush', shortcut: 'U', icon: 'stamp' },
    ],
    [
      { id: 'collision', labelKey: 'tools.collision', shortcut: 'K', icon: 'collision' },
      { id: 'pan', labelKey: 'tools.pan', shortcut: 'H', icon: 'pan' },
    ],
  ];

  selectTool(tool: ToolType): void {
    if (tool !== 'select') {
      this.store.commitFloatingSelection(true);
    }
    this.store.activeTool.set(tool);
  }
}
