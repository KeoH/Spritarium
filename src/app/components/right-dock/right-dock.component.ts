import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ReferenceItem, RightDockTab } from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { FileIoService } from '../../core/services/file-io.service';
import { PALETTE_PRESETS } from '../../core/utils/palettes';
import { pixelsToDataUrl, rgbaToHex } from '../../core/utils/pixel-algorithms';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-right-dock',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="right-dock" aria-label="Paneles de color, capas, componentes y referencias">
      <!-- Palette & Color Section -->
      <section class="palette-section">
        <header class="sec-header">
          <span class="sec-title">Color y Paleta</span>
          <select
            class="preset-select"
            aria-label="Cargar paleta predefinida"
            (change)="onPresetChange($event)"
          >
            <option value="">Presets…</option>
            @for (preset of presets; track preset.id) {
              <option [value]="preset.id">{{ preset.name }}</option>
            }
          </select>
        </header>

        <div class="color-controls">
          <input
            type="color"
            class="color-well"
            [value]="store.primaryColor()"
            aria-label="Selector de color primario"
            (input)="onColorInput($event)"
          />
          <input
            type="text"
            class="hex-input mono"
            [value]="store.primaryColor()"
            aria-label="Código hexadecimal de color"
            (change)="onHexChange($event)"
          />
          <button
            type="button"
            class="small-btn"
            title="Añadir color actual a la paleta"
            (click)="store.addColorToPalette(store.primaryColor())"
          >
            <app-icon name="plus" [size]="13" />
          </button>
        </div>

        <div class="swatch-grid studio-scroll" title="Clic: primario · Clic derecho: secundario · Shift+clic: quitar">
          @for (hex of paletteColors(); track hex) {
            <button
              type="button"
              class="pal-swatch"
              [class.active-primary]="hex === store.primaryColor()"
              [class.active-secondary]="hex === store.secondaryColor()"
              [style.background]="hex"
              [title]="hex"
              [attr.aria-label]="'Color ' + hex"
              (click)="onSwatchClick($event, hex)"
              (contextmenu)="onSwatchRightClick($event, hex)"
            ></button>
          }
        </div>
      </section>

      <!-- Dock Segmented Tabs -->
      <nav class="dock-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="dock-tab"
          [class.active]="store.rightDockTab() === 'layers'"
          [attr.aria-selected]="store.rightDockTab() === 'layers'"
          (click)="setTab('layers')"
        >
          <app-icon name="layers" [size]="14" />
          <span>Capas</span>
        </button>
        <button
          type="button"
          role="tab"
          class="dock-tab"
          [class.active]="store.rightDockTab() === 'components'"
          [attr.aria-selected]="store.rightDockTab() === 'components'"
          (click)="setTab('components')"
        >
          <app-icon name="component" [size]="14" />
          <span>Librería</span>
          <span class="tab-count">{{ componentCards().length }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="dock-tab"
          [class.active]="store.rightDockTab() === 'references'"
          [attr.aria-selected]="store.rightDockTab() === 'references'"
          (click)="setTab('references')"
        >
          <app-icon name="reference" [size]="14" />
          <span>Refs</span>
          <span class="tab-count">{{ references().length }}</span>
        </button>
      </nav>

      <!-- TAB 1: LAYERS -->
      @if (store.rightDockTab() === 'layers') {
        <section class="tab-body">
          <div class="panel-actions">
            <button type="button" class="small-btn accent" title="Nueva capa" (click)="store.addLayer()">
              <app-icon name="plus" [size]="13" />
              <span>Capa</span>
            </button>
            <button type="button" class="small-btn" title="Duplicar capa" (click)="store.duplicateLayer(store.activeLayerId())">
              <app-icon name="copy" [size]="13" />
            </button>
            <button type="button" class="small-btn" title="Subir capa" (click)="store.moveLayer(store.activeLayerId(), 'up')">
              <app-icon name="arrowUp" [size]="13" />
            </button>
            <button type="button" class="small-btn" title="Bajar capa" (click)="store.moveLayer(store.activeLayerId(), 'down')">
              <app-icon name="arrowDown" [size]="13" />
            </button>
            <button type="button" class="small-btn" title="Combinar con la capa inferior" (click)="store.mergeLayerDown(store.activeLayerId())">
              <app-icon name="merge" [size]="13" />
            </button>
            <button
              type="button"
              class="small-btn danger"
              title="Eliminar capa"
              [disabled]="store.project().layers.length <= 1"
              (click)="store.deleteLayer(store.activeLayerId())"
            >
              <app-icon name="trash" [size]="13" />
            </button>
          </div>

          @if (store.activeLayer(); as layer) {
            <div class="layer-props">
              <label class="opacity-control">
                <span>Opacidad</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  [value]="Math.round(layer.opacity * 100)"
                  (input)="onLayerOpacity(layer.id, $event)"
                />
                <span class="mono">{{ Math.round(layer.opacity * 100) }}%</span>
              </label>
              <button
                type="button"
                class="alpha-btn"
                [class.active]="layer.alphaLock"
                title="Bloqueo de transparencia (Alpha Lock): pinta solo sobre píxeles existentes"
                (click)="store.updateLayer(layer.id, { alphaLock: !layer.alphaLock })"
              >
                α Lock
              </button>
            </div>
          }

          <div class="list-scroll studio-scroll">
            @for (layer of store.layersTopFirst(); track layer.id) {
              <div
                class="layer-item"
                [class.active]="layer.id === store.activeLayerId()"
                (click)="store.selectLayer(layer.id)"
              >
                <button
                  type="button"
                  class="icon-mini"
                  [class.off]="!layer.visible"
                  title="Visibilidad"
                  (click)="$event.stopPropagation(); store.updateLayer(layer.id, { visible: !layer.visible })"
                >
                  <app-icon [name]="layer.visible ? 'eye' : 'eyeOff'" [size]="13" />
                </button>
                <button
                  type="button"
                  class="icon-mini"
                  [class.warn]="layer.locked"
                  title="Bloquear edición"
                  (click)="$event.stopPropagation(); store.updateLayer(layer.id, { locked: !layer.locked })"
                >
                  <app-icon [name]="layer.locked ? 'lock' : 'unlock'" [size]="13" />
                </button>

                @if (renamingLayerId() === layer.id) {
                  <input
                    class="inline-rename"
                    type="text"
                    [value]="layer.name"
                    (blur)="finishRenameLayer(layer.id, $event)"
                    (keydown.enter)="finishRenameLayer(layer.id, $event)"
                    (click)="$event.stopPropagation()"
                  />
                } @else {
                  <span
                    class="layer-item-name"
                    title="Doble clic para renombrar"
                    (dblclick)="renamingLayerId.set(layer.id)"
                  >
                    {{ layer.name }}
                  </span>
                }

                @if (layer.alphaLock) {
                  <span class="alpha-badge" title="Alpha Lock activo">α</span>
                }
                <span class="op-badge mono">{{ Math.round(layer.opacity * 100) }}%</span>
              </div>
            }
          </div>
        </section>
      }

      <!-- TAB 2: REUSABLE COMPONENTS LIBRARY -->
      @if (store.rightDockTab() === 'components') {
        <section class="tab-body">
          <div class="panel-actions">
            <button
              type="button"
              class="small-btn accent"
              title="Guardar selección o capa actual como componente reutilizable"
              (click)="store.createComponentFromSelectionOrLayer()"
            >
              <app-icon name="plus" [size]="13" />
              <span>Desde capa/sel.</span>
            </button>
            <button
              type="button"
              class="small-btn"
              title="Crear nuevo componente vacío de 16×16 para dibujar"
              (click)="store.createBlankComponent('Pieza_' + (componentCards().length + 1), 16, 16)"
            >
              <app-icon name="sparkles" [size]="13" />
              <span>Vacío 16×16</span>
            </button>
          </div>

          <div class="list-scroll studio-scroll">
            @if (componentCards().length === 0) {
              <div class="empty-hint">
                Crea componentes reutilizables (cabezas, armas, partículas, ojos) para instanciarlos en cualquier fotograma y editarlos una sola vez.
              </div>
            }

            @for (item of componentCards(); track item.id) {
              <div class="comp-card" [class.editing]="store.editingComponentId() === item.id">
                <div class="comp-top">
                  <div class="comp-thumb pixel-checker">
                    <img [src]="item.thumbUrl" [alt]="item.name" class="pixelated" />
                  </div>
                  <div class="comp-meta">
                    <input
                      class="comp-name-input"
                      type="text"
                      [value]="item.name"
                      aria-label="Nombre del componente"
                      (change)="onRenameComponent(item.id, $event)"
                    />
                    <div class="comp-sub mono">
                      {{ item.width }}×{{ item.height }} · {{ item.instanceCount }} inst.
                    </div>
                  </div>
                  <button
                    type="button"
                    class="icon-mini danger"
                    title="Eliminar componente"
                    (click)="store.deleteComponent(item.id)"
                  >
                    <app-icon name="trash" [size]="12" />
                  </button>
                </div>

                <div class="comp-actions">
                  <button
                    type="button"
                    class="mini-action"
                    title="Añadir instancia en el fotograma actual"
                    (click)="store.instantiateComponent(item.id, false)"
                  >
                    + Instanciar
                  </button>
                  <button
                    type="button"
                    class="mini-action"
                    title="Instanciar en todos los fotogramas"
                    (click)="store.instantiateComponent(item.id, true)"
                  >
                    En todos
                  </button>
                  <button
                    type="button"
                    class="mini-action amber"
                    title="Editar componente maestro (actualiza todas sus instancias)"
                    (click)="store.enterComponentEditMode(item.id)"
                  >
                    <app-icon name="edit" [size]="11" />
                    <span>Editar</span>
                  </button>
                </div>
              </div>
            }

            <!-- Instances on current frame inspector -->
            @if (frameInstances().length > 0 && !store.editingComponent()) {
              <div class="sub-header">Instancias en F{{ store.activeFrameIndex() + 1 }}</div>
              @for (inst of frameInstances(); track inst.id) {
                <div
                  class="inst-row"
                  [class.selected]="store.selectedInstanceId() === inst.id"
                  (click)="selectInstanceOnCanvas(inst.id)"
                >
                  <span class="inst-name">◆ {{ inst.componentName }}</span>
                  <span class="mono inst-pos">({{ inst.x }}, {{ inst.y }})</span>
                </div>
              }
            }

            @if (store.selectedInstance(); as selInst) {
              <div class="inst-inspector">
                <div class="sub-header">Propiedades de instancia</div>
                <div class="inst-grid">
                  <label>
                    <span>X</span>
                    <input
                      type="number"
                      [ngModel]="selInst.x"
                      (ngModelChange)="store.updateInstance(selInst.id, { x: +$event })"
                    />
                  </label>
                  <label>
                    <span>Y</span>
                    <input
                      type="number"
                      [ngModel]="selInst.y"
                      (ngModelChange)="store.updateInstance(selInst.id, { y: +$event })"
                    />
                  </label>
                </div>
                <div class="comp-actions">
                  <button
                    type="button"
                    class="mini-action"
                    [class.active]="selInst.flipX"
                    (click)="store.updateInstance(selInst.id, { flipX: !selInst.flipX }, true)"
                  >
                    Flip H
                  </button>
                  <button
                    type="button"
                    class="mini-action"
                    [class.active]="selInst.flipY"
                    (click)="store.updateInstance(selInst.id, { flipY: !selInst.flipY }, true)"
                  >
                    Flip V
                  </button>
                  <button
                    type="button"
                    class="mini-action"
                    title="Convertir esta instancia en píxeles editables en la capa"
                    (click)="store.rasterizeInstance(selInst.id)"
                  >
                    Rasterizar
                  </button>
                  <button
                    type="button"
                    class="mini-action danger"
                    (click)="store.deleteInstance(selInst.id)"
                  >
                    Quitar
                  </button>
                </div>
              </div>
            }
          </div>
        </section>
      }

      <!-- TAB 3: REFERENCE BOARD -->
      @if (store.rightDockTab() === 'references') {
        <section class="tab-body">
          <div class="panel-actions">
            <button type="button" class="small-btn accent" (click)="onImportReference()">
              <app-icon name="plus" [size]="13" />
              <span>Cargar imagen</span>
            </button>
            <button
              type="button"
              class="small-btn"
              title="Guardar el fotograma actual como referencia para comparar proporciones"
              (click)="store.snapshotCurrentFrameAsReference()"
            >
              <app-icon name="copy" [size]="13" />
              <span>Capturar frame</span>
            </button>
          </div>

          <div class="list-scroll studio-scroll">
            @if (references().length === 0) {
              <div class="empty-hint">
                Carga bocetos, otros sprites o paletas visuales como referencia. Haz clic sobre la imagen para tomar colores directamente con el cuentagotas, o superponla en el lienzo.
              </div>
            } @else {
              @if (activeReference(); as ref) {
                <div class="ref-viewer-card">
                  <div class="ref-viewer-bar">
                    <span class="ref-title">{{ ref.name }}</span>
                    <div class="ref-viewer-btns">
                      <button type="button" class="icon-mini" title="Alejar" (click)="adjustRefZoom(-1)">-</button>
                      <span class="mono">{{ refZoom() }}x</span>
                      <button type="button" class="icon-mini" title="Acercar" (click)="adjustRefZoom(1)">+</button>
                      <button
                        type="button"
                        class="icon-mini"
                        [class.active]="ref.flipX"
                        title="Espejo horizontal"
                        (click)="store.updateReference(ref.id, { flipX: !ref.flipX })"
                      >
                        <app-icon name="flipH" [size]="12" />
                      </button>
                    </div>
                  </div>
                  <div class="ref-canvas-wrap pixel-checker studio-scroll" title="Clic en cualquier píxel para tomar su color">
                    <canvas
                      #refCanvas
                      class="ref-canvas pixelated"
                      (click)="pickColorFromRef($event)"
                    ></canvas>
                  </div>
                  <div class="ref-overlay-controls">
                    <label class="ref-check">
                      <input
                        type="checkbox"
                        [checked]="ref.showOnCanvas"
                        (change)="store.updateReference(ref.id, { showOnCanvas: !ref.showOnCanvas })"
                      />
                      <span>Superponer en lienzo</span>
                    </label>
                    @if (ref.showOnCanvas) {
                      <input
                        type="range"
                        min="10"
                        max="90"
                        [value]="Math.round(ref.opacity * 100)"
                        aria-label="Opacidad de referencia en lienzo"
                        (input)="onRefOpacity(ref.id, $event)"
                      />
                    }
                  </div>
                </div>
              }

              <div class="ref-list">
                @for (ref of references(); track ref.id) {
                  <div
                    class="ref-item"
                    [class.active]="selectedRefId() === ref.id"
                    (click)="selectedRefId.set(ref.id)"
                  >
                    <img [src]="ref.dataUrl" [alt]="ref.name" class="ref-mini-thumb pixelated" />
                    <div class="ref-item-info">
                      <span class="ref-item-name">{{ ref.name }}</span>
                      <span class="mono ref-item-dim">{{ ref.width }}×{{ ref.height }}</span>
                    </div>
                    <button
                      type="button"
                      class="icon-mini danger"
                      title="Eliminar referencia"
                      (click)="$event.stopPropagation(); store.deleteReference(ref.id)"
                    >
                      <app-icon name="trash" [size]="12" />
                    </button>
                  </div>
                }
              </div>
            }
          </div>
        </section>
      }
    </aside>
  `,
  styles: [`
    :host {
      display: flex;
      flex-shrink: 0;
      min-height: 0;
    }

    .right-dock {
      width: 296px;
      background: var(--bg-panel);
      border-left: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      min-height: 0;
      z-index: 5;
    }

    .palette-section {
      padding: 10px;
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      gap: 8px;
      flex-shrink: 0;
    }

    .sec-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .sec-title {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-secondary);
    }

    .preset-select {
      height: 24px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-sm);
      font-size: 11px;
      padding: 0 5px;
      color: var(--text-secondary);
    }

    .color-controls {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .color-well {
      width: 34px;
      height: 28px;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: transparent;
      padding: 1px;
      cursor: pointer;
    }

    .hex-input {
      flex: 1;
      height: 28px;
      padding: 0 8px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-sm);
      font-size: 12px;
    }

    .swatch-grid {
      display: grid;
      grid-template-columns: repeat(8, 1fr);
      gap: 4px;
      max-height: 92px;
      overflow-y: auto;
      padding: 2px;
    }

    .pal-swatch {
      aspect-ratio: 1;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      padding: 0;
      transition: transform 90ms ease;
    }

    .pal-swatch:hover {
      transform: scale(1.1);
      z-index: 2;
    }

    .pal-swatch.active-primary {
      box-shadow: 0 0 0 2px var(--bg-panel), 0 0 0 3.5px var(--accent);
      z-index: 3;
    }

    .pal-swatch.active-secondary {
      box-shadow: 0 0 0 2px var(--bg-panel), 0 0 0 3px var(--amber);
    }

    .dock-tabs {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      border-bottom: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      flex-shrink: 0;
    }

    .dock-tab {
      height: 34px;
      border: none;
      border-bottom: 2px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      font-size: 12px;
      font-weight: 500;
    }

    .dock-tab:hover {
      color: var(--text-primary);
      background: var(--bg-surface-hover);
    }

    .dock-tab.active {
      color: var(--accent);
      border-bottom-color: var(--accent);
      background: var(--bg-panel);
    }

    .tab-count {
      font-family: var(--font-mono);
      font-size: 10px;
      padding: 0 4px;
      border-radius: 999px;
      background: var(--bg-surface-active);
      color: var(--text-secondary);
    }

    .tab-body {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }

    .panel-actions {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border-subtle);
      flex-wrap: wrap;
      flex-shrink: 0;
    }

    .small-btn {
      height: 26px;
      padding: 0 7px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
    }

    .small-btn:hover:not(:disabled) {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .small-btn:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }

    .small-btn.accent {
      background: var(--accent-dim);
      border-color: var(--accent);
      color: var(--accent);
      font-weight: 600;
    }

    .small-btn.danger:hover:not(:disabled) {
      border-color: var(--danger);
      color: var(--danger);
    }

    .layer-props {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 10px;
      border-bottom: 1px solid var(--border-subtle);
      background: rgba(15, 17, 23, 0.35);
      flex-shrink: 0;
    }

    .opacity-control {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      color: var(--text-secondary);
      flex: 1;
    }

    .opacity-control input[type="range"] {
      flex: 1;
      min-width: 60px;
    }

    .alpha-btn {
      height: 24px;
      padding: 0 7px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 11px;
      font-weight: 600;
    }

    .alpha-btn.active {
      background: var(--accent-dim);
      border-color: var(--accent);
      color: var(--accent);
    }

    .list-scroll {
      flex: 1;
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .layer-item {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      cursor: pointer;
    }

    .layer-item:hover {
      background: var(--bg-surface-hover);
    }

    .layer-item.active {
      background: var(--accent-dim);
      border-color: var(--accent);
    }

    .layer-item-name {
      flex: 1;
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .inline-rename {
      flex: 1;
      height: 22px;
      background: var(--bg-input);
      border: 1px solid var(--accent);
      border-radius: 3px;
      padding: 0 5px;
      font-size: 12px;
    }

    .icon-mini {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      padding: 2px;
      border-radius: 4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .icon-mini:hover {
      background: var(--bg-surface-active);
      color: var(--text-primary);
    }

    .icon-mini.off {
      opacity: 0.35;
    }

    .icon-mini.warn {
      color: var(--amber);
    }

    .icon-mini.active {
      color: var(--accent);
    }

    .icon-mini.danger:hover {
      color: var(--danger);
    }

    .alpha-badge {
      font-size: 10px;
      font-weight: 700;
      color: var(--accent);
      background: var(--accent-dim);
      padding: 0 4px;
      border-radius: 3px;
    }

    .op-badge {
      font-size: 10px;
      color: var(--text-muted);
    }

    .empty-hint {
      padding: 14px 10px;
      font-size: 12px;
      color: var(--text-muted);
      text-align: center;
      line-height: 1.5;
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius-md);
    }

    .comp-card {
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      border-radius: var(--radius-md);
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }

    .comp-card.editing {
      border-color: var(--amber);
      background: rgba(255, 179, 71, 0.08);
    }

    .comp-top {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .comp-thumb {
      width: 40px;
      height: 40px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      flex-shrink: 0;
    }

    .comp-thumb img {
      max-width: 36px;
      max-height: 36px;
      object-fit: contain;
    }

    .comp-meta {
      flex: 1;
      min-width: 0;
    }

    .comp-name-input {
      width: 100%;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 3px;
      padding: 1px 4px;
      font-size: 12px;
      font-weight: 600;
    }

    .comp-name-input:hover,
    .comp-name-input:focus {
      background: var(--bg-input);
      border-color: var(--border-strong);
    }

    .comp-sub {
      font-size: 10px;
      color: var(--text-muted);
      padding-left: 4px;
    }

    .comp-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .mini-action {
      flex: 1;
      min-width: 60px;
      height: 24px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-panel);
      color: var(--text-secondary);
      font-size: 11px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      padding: 0 6px;
    }

    .mini-action:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .mini-action.active {
      border-color: var(--accent);
      color: var(--accent);
      background: var(--accent-dim);
    }

    .mini-action.amber {
      border-color: rgba(255, 179, 71, 0.45);
      color: var(--amber);
      background: var(--amber-dim);
    }

    .mini-action.danger:hover {
      border-color: var(--danger);
      color: var(--danger);
    }

    .sub-header {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
      margin-top: 6px;
    }

    .inst-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 5px 8px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      font-size: 11px;
      cursor: pointer;
    }

    .inst-row.selected {
      border-color: var(--amber);
      background: var(--amber-dim);
      color: #ffdfa8;
    }

    .inst-inspector {
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      padding: 8px;
      background: rgba(15, 17, 23, 0.5);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .inst-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }

    .inst-grid label {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      color: var(--text-secondary);
    }

    .inst-grid input {
      width: 100%;
      height: 24px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      border-radius: 4px;
      padding: 0 6px;
      font-family: var(--font-mono);
      font-size: 11px;
    }

    .ref-viewer-card {
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      background: var(--bg-surface);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }

    .ref-viewer-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 5px 8px;
      border-bottom: 1px solid var(--border-subtle);
      font-size: 11px;
    }

    .ref-title {
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .ref-viewer-btns {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
    }

    .ref-canvas-wrap {
      height: 170px;
      overflow: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 8px;
    }

    .ref-canvas {
      cursor: copy;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.4);
    }

    .ref-overlay-controls {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      border-top: 1px solid var(--border-subtle);
      font-size: 11px;
    }

    .ref-check {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
    }

    .ref-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .ref-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 5px 7px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      cursor: pointer;
    }

    .ref-item.active {
      border-color: var(--accent);
      background: var(--accent-dim);
    }

    .ref-mini-thumb {
      width: 28px;
      height: 28px;
      object-fit: contain;
      border-radius: 3px;
      background: var(--bg-input);
    }

    .ref-item-info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }

    .ref-item-name {
      font-size: 11px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .ref-item-dim {
      font-size: 10px;
      color: var(--text-muted);
    }

    .mono {
      font-family: var(--font-mono);
    }
  `],
})
export class RightDockComponent {
  readonly store = inject(EditorStoreService);
  private readonly fileIo = inject(FileIoService);
  protected readonly Math = Math;
  readonly presets = PALETTE_PRESETS;

  readonly renamingLayerId = signal<string | null>(null);
  readonly selectedRefId = signal<string | null>(null);
  readonly refZoom = signal<number>(3);
  private readonly refCanvasRef = viewChild<ElementRef<HTMLCanvasElement>>('refCanvas');

  readonly paletteColors = computed(() => {
    this.store.revision();
    return this.store.project().palette;
  });

  readonly componentCards = computed(() => {
    this.store.revision();
    const proj = this.store.project();
    return proj.components.map((c) => ({
      id: c.id,
      name: c.name,
      width: c.width,
      height: c.height,
      instanceCount: this.store.countComponentInstances(c.id),
      thumbUrl: pixelsToDataUrl(c.pixels, c.width, c.height, 2),
    }));
  });

  readonly frameInstances = computed(() => {
    this.store.revision();
    const proj = this.store.project();
    const frame = this.store.activeFrame();
    const compMap = new Map(proj.components.map((c) => [c.id, c.name]));
    return (frame?.instances ?? []).map((inst) => ({
      ...inst,
      componentName: compMap.get(inst.componentId) ?? 'Componente',
    }));
  });

  readonly references = computed(() => {
    this.store.revision();
    return this.store.project().references;
  });

  readonly activeReference = computed<ReferenceItem | null>(() => {
    const refs = this.references();
    if (refs.length === 0) return null;
    const id = this.selectedRefId();
    return refs.find((r) => r.id === id) ?? refs[refs.length - 1];
  });

  constructor() {
    effect(() => {
      const ref = this.activeReference();
      const zoom = this.refZoom();
      const tab = this.store.rightDockTab();
      const canvasEl = this.refCanvasRef()?.nativeElement;
      if (tab !== 'references' || !ref || !canvasEl) return;
      this.drawReferencePreview(canvasEl, ref, zoom);
    });
  }

  setTab(tab: RightDockTab): void {
    this.store.rightDockTab.set(tab);
  }

  onPresetChange(ev: Event): void {
    const id = (ev.target as HTMLSelectElement).value;
    const preset = this.presets.find((p) => p.id === id);
    if (preset) {
      this.store.setPaletteColors(preset.colors);
      (ev.target as HTMLSelectElement).value = '';
    }
  }

  onColorInput(ev: Event): void {
    this.store.primaryColor.set((ev.target as HTMLInputElement).value.toLowerCase());
  }

  onHexChange(ev: Event): void {
    const raw = (ev.target as HTMLInputElement).value.trim();
    if (/^#?[0-9a-fA-F]{6}$/.test(raw)) {
      const hex = raw.startsWith('#') ? raw.toLowerCase() : `#${raw.toLowerCase()}`;
      this.store.primaryColor.set(hex);
    }
  }

  onSwatchClick(ev: MouseEvent, hex: string): void {
    if (ev.shiftKey) {
      this.store.removeColorFromPalette(hex);
      return;
    }
    this.store.primaryColor.set(hex);
  }

  onSwatchRightClick(ev: MouseEvent, hex: string): void {
    ev.preventDefault();
    this.store.secondaryColor.set(hex);
  }

  onLayerOpacity(layerId: string, ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.updateLayer(layerId, { opacity: Math.max(0, Math.min(1, val / 100)) });
  }

  finishRenameLayer(layerId: string, ev: Event): void {
    const name = (ev.target as HTMLInputElement).value.trim();
    if (name) {
      this.store.updateLayer(layerId, { name });
    }
    this.renamingLayerId.set(null);
  }

  onRenameComponent(compId: string, ev: Event): void {
    this.store.renameComponent(compId, (ev.target as HTMLInputElement).value);
  }

  selectInstanceOnCanvas(instId: string): void {
    this.store.selectedInstanceId.set(instId);
    this.store.activeTool.set('select');
  }

  async onImportReference(): Promise<void> {
    const picked = await this.fileIo.pickReferenceImage();
    if (picked) {
      this.store.addReference(picked.name, picked.dataUrl, picked.width, picked.height);
      const refs = this.store.project().references;
      this.selectedRefId.set(refs[refs.length - 1]?.id ?? null);
    }
  }

  adjustRefZoom(delta: number): void {
    this.refZoom.update((z) => Math.max(1, Math.min(8, z + delta)));
  }

  onRefOpacity(refId: string, ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.updateReference(refId, { opacity: val / 100 });
  }

  private drawReferencePreview(canvas: HTMLCanvasElement, ref: ReferenceItem, zoom: number): void {
    const img = new Image();
    img.onload = () => {
      canvas.width = ref.width;
      canvas.height = ref.height;
      canvas.style.width = `${Math.min(480, ref.width * zoom)}px`;
      canvas.style.height = `${Math.min(480, ref.height * zoom)}px`;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      if (ref.flipX) {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    };
    img.src = ref.dataUrl;
  }

  pickColorFromRef(ev: MouseEvent): void {
    const canvas = this.refCanvasRef()?.nativeElement;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((ev.clientX - rect.left) / rect.width) * canvas.width);
    const y = Math.floor(((ev.clientY - rect.top) / rect.height) * canvas.height);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const data = ctx.getImageData(x, y, 1, 1).data;
    if (data[3] > 0) {
      const hex = rgbaToHex(data[0], data[1], data[2]);
      this.store.primaryColor.set(hex);
      this.store.statusMessage.set(`Color tomado de referencia: ${hex}`);
    }
  }
}
