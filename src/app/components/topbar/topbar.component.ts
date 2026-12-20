import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { FileIoService } from '../../core/services/file-io.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="topbar">
      <div class="section brand-section">
        <div class="brand-mark" aria-hidden="true">
          <span class="px a"></span><span class="px b"></span>
          <span class="px c"></span><span class="px a"></span>
        </div>
        <span class="brand-name">Spritarium</span>

        <div class="sep"></div>

        <input
          class="project-name-input"
          type="text"
          [value]="store.project().name"
          aria-label="Nombre del proyecto"
          (change)="onRenameProject($event)"
        />
        <span class="dim-pill">
          {{ store.activeCanvasWidth() }}×{{ store.activeCanvasHeight() }}
        </span>
      </div>

      <div class="section file-actions">
        <button type="button" class="btn-ghost" title="Nuevo proyecto" (click)="openNewProject.emit()">
          <app-icon name="filePlus" [size]="15" />
          <span>Nuevo</span>
        </button>
        <button type="button" class="btn-ghost" title="Abrir proyecto (.spritarium.json)" (click)="onOpen()">
          <app-icon name="folder" [size]="15" />
          <span>Abrir</span>
        </button>
        <button type="button" class="btn-ghost" title="Guardar proyecto (Ctrl+S)" (click)="onSave()">
          <app-icon name="save" [size]="15" />
          <span>Guardar</span>
        </button>
        <button type="button" class="btn-accent" title="Exportar Sprite Sheet / JSON / GIF" (click)="openExport.emit()">
          <app-icon name="export" [size]="15" />
          <span>Exportar</span>
        </button>
      </div>

      <div class="section tool-options">
        <div class="opt-group">
          <button
            type="button"
            class="icon-btn"
            [disabled]="!store.canUndo()"
            title="Deshacer (Ctrl+Z)"
            aria-label="Deshacer"
            (click)="store.undo()"
          >
            <app-icon name="undo" [size]="15" />
          </button>
          <button
            type="button"
            class="icon-btn"
            [disabled]="!store.canRedo()"
            title="Rehacer (Ctrl+Y)"
            aria-label="Rehacer"
            (click)="store.redo()"
          >
            <app-icon name="redo" [size]="15" />
          </button>
        </div>

        <div class="sep"></div>

        @if (store.activeTool() === 'pencil' || store.activeTool() === 'eraser') {
          <label class="opt-inline" title="Tamaño de pincel">
            <span class="opt-label">Px</span>
            <input
              type="range"
              min="1"
              max="8"
              [value]="store.brushSize()"
              (input)="onBrushSize($event)"
            />
            <span class="mono-val">{{ store.brushSize() }}</span>
          </label>
        }

        @if (store.activeTool() === 'pencil') {
          <button
            type="button"
            class="toggle-chip"
            [class.active]="store.pixelPerfect()"
            title="Línea Pixel-Perfect (elimina dobles esquinas)"
            (click)="store.pixelPerfect.update(v => !v)"
          >
            Pixel-Perfect
          </button>
        }

        @if (store.activeTool() === 'rect' || store.activeTool() === 'ellipse') {
          <button
            type="button"
            class="toggle-chip"
            [class.active]="store.shapeFilled()"
            title="Alternar relleno de forma"
            (click)="store.shapeFilled.update(v => !v)"
          >
            {{ store.shapeFilled() ? 'Relleno' : 'Contorno' }}
          </button>
        }

        @if (store.activeTool() === 'select') {
          <button
            type="button"
            class="toggle-chip"
            title="Voltear horizontal"
            (click)="store.flipSelection('h')"
          >
            <app-icon name="flipH" [size]="14" />
          </button>
          <button
            type="button"
            class="toggle-chip"
            title="Voltear vertical"
            (click)="store.flipSelection('v')"
          >
            <app-icon name="flipV" [size]="14" />
          </button>
          <button
            type="button"
            class="toggle-chip accent-chip"
            title="Convertir selección/capa en Componente Reutilizable"
            (click)="store.createComponentFromSelectionOrLayer()"
          >
            <app-icon name="component" [size]="14" />
            <span>Crear componente</span>
          </button>
        }

        <div class="sep"></div>

        <button
          type="button"
          class="icon-btn"
          [class.active]="store.mirrorX()"
          title="Simetría horizontal"
          aria-label="Simetría horizontal"
          (click)="store.mirrorX.update(v => !v)"
        >
          <app-icon name="mirrorX" [size]="15" />
        </button>
        <button
          type="button"
          class="icon-btn"
          [class.active]="store.mirrorY()"
          title="Simetría vertical"
          aria-label="Simetría vertical"
          (click)="store.mirrorY.update(v => !v)"
        >
          <app-icon name="mirrorY" [size]="15" />
        </button>
        <button
          type="button"
          class="icon-btn"
          [class.active]="store.showGrid()"
          title="Mostrar cuadrícula de píxeles"
          aria-label="Mostrar cuadrícula"
          (click)="store.showGrid.update(v => !v)"
        >
          <app-icon name="grid" [size]="15" />
        </button>
        <button
          type="button"
          class="icon-btn"
          [class.active]="store.onionSkin().enabled"
          title="Papel cebolla (Onion Skinning)"
          aria-label="Papel cebolla"
          (click)="toggleOnion()"
        >
          <app-icon name="onion" [size]="15" />
        </button>
      </div>

      <div class="section right-actions">
        <div class="zoom-controls">
          <button type="button" class="icon-btn" title="Alejar (-)" aria-label="Alejar" (click)="adjustZoom(-2)">
            <app-icon name="zoomOut" [size]="15" />
          </button>
          <span class="zoom-label">{{ Math.round(store.zoom() * 100) }}%</span>
          <button type="button" class="icon-btn" title="Acercar (+)" aria-label="Acercar" (click)="adjustZoom(2)">
            <app-icon name="zoomIn" [size]="15" />
          </button>
          <button type="button" class="icon-btn" title="Centrar lienzo (0)" aria-label="Centrar lienzo" (click)="resetView()">
            <app-icon name="fit" [size]="15" />
          </button>
        </div>

        <button
          type="button"
          class="icon-btn"
          title="Atajos de teclado (?)"
          aria-label="Atajos de teclado"
          (click)="openShortcuts.emit()"
        >
          <app-icon name="keyboard" [size]="16" />
        </button>
      </div>
    </header>
  `,
  styles: [`
    :host {
      display: block;
      flex-shrink: 0;
    }

    .topbar {
      height: 46px;
      background: var(--bg-panel);
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 12px;
      gap: 12px;
      z-index: 10;
    }

    .section {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .brand-mark {
      width: 22px;
      height: 22px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 2px;
      padding: 3px;
      background: var(--bg-surface);
      border-radius: 5px;
      border: 1px solid var(--border-strong);
      flex-shrink: 0;
    }

    .brand-mark .px {
      border-radius: 1px;
    }
    .brand-mark .px.a { background: var(--accent); }
    .brand-mark .px.b { background: var(--amber); }
    .brand-mark .px.c { background: var(--info); }

    .brand-name {
      font-weight: 700;
      font-size: 14px;
      letter-spacing: -0.02em;
      color: var(--text-primary);
    }

    .project-name-input {
      background: transparent;
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
      padding: 3px 6px;
      font-size: 13px;
      font-weight: 500;
      width: 128px;
      color: var(--text-primary);
    }

    .project-name-input:hover {
      border-color: var(--border-subtle);
      background: var(--bg-input);
    }

    .project-name-input:focus {
      border-color: var(--accent);
      background: var(--bg-input);
      outline: none;
    }

    .dim-pill {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-secondary);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-sm);
      padding: 2px 6px;
      white-space: nowrap;
    }

    .sep {
      width: 1px;
      height: 20px;
      background: var(--border-subtle);
      margin: 0 2px;
      flex-shrink: 0;
    }

    .btn-ghost,
    .btn-accent {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 30px;
      padding: 0 9px;
      border-radius: var(--radius-md);
      font-size: 12px;
      font-weight: 500;
      border: 1px solid transparent;
      transition: background 120ms ease, color 120ms ease;
      white-space: nowrap;
    }

    .btn-ghost {
      background: transparent;
      color: var(--text-secondary);
    }

    .btn-ghost:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .btn-accent {
      background: var(--accent);
      color: var(--accent-text);
      font-weight: 600;
    }

    .btn-accent:hover {
      background: var(--accent-hover);
    }

    .tool-options {
      flex: 1;
      justify-content: center;
      overflow-x: auto;
    }

    .opt-group,
    .zoom-controls {
      display: flex;
      align-items: center;
      gap: 2px;
    }

    .icon-btn {
      width: 30px;
      height: 30px;
      border-radius: var(--radius-md);
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
    }

    .icon-btn:hover:not(:disabled) {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .icon-btn:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }

    .icon-btn.active {
      background: var(--accent-dim);
      border-color: var(--accent);
      color: var(--accent);
    }

    .opt-inline {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      padding: 3px 8px;
      height: 30px;
    }

    .opt-inline input[type="range"] {
      width: 64px;
      margin: 0;
    }

    .opt-label {
      font-size: 11px;
      color: var(--text-secondary);
    }

    .mono-val,
    .zoom-label {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-primary);
      min-width: 14px;
      text-align: center;
    }

    .zoom-label {
      min-width: 44px;
      color: var(--text-secondary);
    }

    .toggle-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 28px;
      padding: 0 8px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 12px;
      white-space: nowrap;
    }

    .toggle-chip:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .toggle-chip.active {
      background: var(--accent-dim);
      border-color: var(--accent);
      color: var(--accent);
    }

    .toggle-chip.accent-chip {
      border-color: rgba(255, 179, 71, 0.45);
      background: var(--amber-dim);
      color: var(--amber);
    }

    .toggle-chip.accent-chip:hover {
      background: rgba(255, 179, 71, 0.25);
    }
  `],
})
export class TopbarComponent {
  readonly store = inject(EditorStoreService);
  private readonly fileIo = inject(FileIoService);
  protected readonly Math = Math;

  readonly openNewProject = output<void>();
  readonly openExport = output<void>();
  readonly openShortcuts = output<void>();

  onRenameProject(ev: Event): void {
    const val = (ev.target as HTMLInputElement).value;
    this.store.renameProject(val);
  }

  onBrushSize(ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.brushSize.set(Math.max(1, Math.min(8, val)));
  }

  toggleOnion(): void {
    this.store.onionSkin.update((o) => ({ ...o, enabled: !o.enabled }));
  }

  adjustZoom(delta: number): void {
    const next = Math.max(1, Math.min(40, this.store.zoom() + delta));
    this.store.zoom.set(next);
  }

  resetView(): void {
    this.store.pan.set({ x: 0, y: 0 });
    this.store.zoom.set(
      this.store.computeIdealZoom(this.store.activeCanvasWidth(), this.store.activeCanvasHeight())
    );
  }

  async onSave(): Promise<void> {
    this.store.commitFloatingSelection(true);
    const saved = await this.fileIo.saveProjectFile(this.store.project());
    if (saved) {
      this.store.statusMessage.set(`Proyecto "${this.store.project().name}" guardado`);
    }
  }

  async onOpen(): Promise<void> {
    const loaded = await this.fileIo.openProjectFile();
    if (loaded) {
      this.store.loadProject(loaded);
    }
  }
}
