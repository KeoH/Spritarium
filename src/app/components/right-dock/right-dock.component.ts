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
import { I18nService } from '../../core/i18n/i18n.service';
import {
  BlendMode,
  ColorMode,
  Layer,
  MetadataBox,
  MetadataBoxKind,
  MetadataSocket,
  NineSlice,
  ReferenceItem,
  RightDockTab,
} from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { FileIoService } from '../../core/services/file-io.service';
import { GlobalLibraryItem } from '../../core/services/global-library.service';
import { PALETTE_PRESETS } from '../../core/utils/palettes';
import { pixelsToDataUrl, rgbaToHex } from '../../core/utils/pixel-algorithms';
import { IconComponent } from '../icon/icon.component';

interface VisibleLayerEntry {
  layer: Layer;
  topIndex: number;
  depth: number;
}

interface GlobalComponentCard {
  item: GlobalLibraryItem;
  thumbUrl: string;
  frameCount: number;
}

function decodeBase64ToClamped(b64: string): Uint8ClampedArray {
  const binary = atob(b64);
  const out = new Uint8ClampedArray(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

@Component({
  selector: 'app-right-dock',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="right-dock" [attr.aria-label]="i18n.t('layers.title')">
      <!-- Palette & Color Section -->
      <section class="palette-section">
        <header class="sec-header">
          <span class="sec-title">{{ i18n.t('palette.title') }}</span>
          <div class="sec-header-right">
            <div class="mode-pill" role="group" [attr.aria-label]="i18n.t('palette.indexedMode')">
              <button
                type="button"
                class="pill-opt"
                [class.active]="colorMode() === 'rgba'"
                (click)="setColorMode('rgba')"
              >
                {{ i18n.t('settings.colorModeRgba') }}
              </button>
              <button
                type="button"
                class="pill-opt"
                [class.active]="colorMode() === 'indexed'"
                [title]="i18n.t('palette.indexedHint')"
                (click)="setColorMode('indexed')"
              >
                {{ i18n.t('settings.colorModeIndexed') }}
              </button>
            </div>
            <select
              class="preset-select"
              [attr.aria-label]="i18n.t('palette.presets')"
              (change)="onPresetChange($event)"
            >
              <option value="">{{ i18n.t('palette.presets') }}…</option>
              @for (preset of presets; track preset.id) {
                <option [value]="preset.id">{{ preset.name }}</option>
              }
            </select>
          </div>
        </header>

        <div class="color-controls">
          <input
            type="color"
            class="color-well"
            [value]="store.primaryColor()"
            [attr.aria-label]="i18n.t('palette.primary')"
            (input)="onColorInput($event)"
          />
          <input
            type="text"
            class="hex-input mono"
            [value]="store.primaryColor()"
            [attr.aria-label]="i18n.t('palette.primary')"
            (change)="onHexChange($event)"
          />
          <button
            type="button"
            class="small-btn"
            [title]="i18n.t('palette.addColor')"
            (click)="store.addColorToPalette(store.primaryColor())"
          >
            <app-icon name="plus" [size]="13" />
          </button>
        </div>

        <div class="palette-toolbar">
          <button
            type="button"
            class="tiny-btn"
            [title]="i18n.t('palette.import')"
            (click)="onImportPalette()"
          >
            <app-icon name="import" [size]="12" />
            <span>{{ i18n.t('palette.import') }}</span>
          </button>
          <button
            type="button"
            class="tiny-btn"
            [title]="i18n.t('palette.extractFromImage')"
            (click)="onExtractPaletteFromImage()"
          >
            <app-icon name="reference" [size]="12" />
          </button>
          <button
            type="button"
            class="tiny-btn"
            [title]="i18n.t('palette.exportGpl')"
            (click)="onExportPaletteGpl()"
          >
            <app-icon name="export" [size]="12" />
          </button>
          <button
            type="button"
            class="tiny-btn accent-tint"
            [title]="i18n.t('palette.hueShift')"
            (click)="store.addHueShiftedRamp(store.primaryColor(), 2, 2)"
          >
            <app-icon name="palette" [size]="12" />
            <span>Ramp</span>
          </button>
        </div>

        <div class="swatch-grid studio-scroll" [title]="i18n.t('palette.dragReorderHint')">
          @for (hex of paletteColors(); track $index; let idx = $index) {
            <button
              type="button"
              class="pal-swatch"
              draggable="true"
              [class.active-primary]="hex === store.primaryColor()"
              [class.active-secondary]="hex === store.secondaryColor()"
              [class.drag-over]="dragOverSwatchIdx() === idx"
              [style.background]="hex"
              [title]="hex"
              [attr.aria-label]="hex"
              (click)="onSwatchClick($event, hex, idx)"
              (dblclick)="onSwatchDblClick(idx)"
              (contextmenu)="onSwatchRightClick($event, hex)"
              (dragstart)="onSwatchDragStart(idx, $event)"
              (dragover)="onSwatchDragOver(idx, $event)"
              (dragleave)="onSwatchDragLeave(idx)"
              (drop)="onSwatchDrop(idx, $event)"
              (dragend)="onSwatchDragEnd()"
            ></button>
          }
        </div>

        @if (colorMode() === 'indexed' && activeIndexedSwatchIndex() >= 0) {
          <div class="indexed-recolor-bar">
            <span class="indexed-badge mono">#{{ activeIndexedSwatchIndex() + 1 }}</span>
            <span class="indexed-label">{{ i18n.t('palette.editColor') }}</span>
            <input
              #indexedColorInput
              type="color"
              class="indexed-picker"
              [value]="paletteColors()[activeIndexedSwatchIndex()]"
              [title]="i18n.t('palette.indexedHint')"
              (change)="onIndexedRecolor(activeIndexedSwatchIndex(), $event)"
            />
          </div>
        }
      </section>

      <!-- Dock Segmented Tabs (4 tabs) -->
      <nav class="dock-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="dock-tab"
          [class.active]="store.rightDockTab() === 'layers'"
          [attr.aria-selected]="store.rightDockTab() === 'layers'"
          [title]="i18n.t('layers.title')"
          (click)="setTab('layers')"
        >
          <app-icon name="layers" [size]="13" />
          <span>{{ i18n.t('layers.title') }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="dock-tab"
          [class.active]="store.rightDockTab() === 'components'"
          [attr.aria-selected]="store.rightDockTab() === 'components'"
          [title]="i18n.t('components.title')"
          (click)="setTab('components')"
        >
          <app-icon name="component" [size]="13" />
          <span class="tab-count">{{ componentCards().length }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="dock-tab"
          [class.active]="store.rightDockTab() === 'references'"
          [attr.aria-selected]="store.rightDockTab() === 'references'"
          [title]="i18n.t('references.title')"
          (click)="setTab('references')"
        >
          <app-icon name="reference" [size]="13" />
          <span class="tab-count">{{ references().length }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="dock-tab"
          [class.active]="store.rightDockTab() === 'history'"
          [attr.aria-selected]="store.rightDockTab() === 'history'"
          [title]="i18n.t('history.title')"
          (click)="setTab('history')"
        >
          <app-icon name="history" [size]="13" />
          <span class="tab-count">{{ store.historyEntries().length }}</span>
        </button>
      </nav>

      <!-- TAB 1: ADVANCED LAYERS + GAME METADATA INSPECTOR -->
      @if (store.rightDockTab() === 'layers') {
        <section class="tab-body">
          <div class="panel-actions">
            <button
              type="button"
              class="small-btn accent"
              [title]="i18n.t('layers.addPixel')"
              (click)="store.addLayer()"
            >
              <app-icon name="plus" [size]="13" />
            </button>
            <button
              type="button"
              class="small-btn"
              [title]="i18n.t('layers.addGroup')"
              (click)="store.addGroupLayer()"
            >
              <app-icon name="folder" [size]="13" />
            </button>
            <button
              type="button"
              class="small-btn"
              [title]="i18n.t('layers.addMetadata')"
              (click)="store.addMetadataLayer()"
            >
              <app-icon name="collision" [size]="13" />
            </button>
            <button
              type="button"
              class="small-btn"
              [title]="i18n.t('common.duplicate')"
              (click)="store.duplicateLayer(store.activeLayerId())"
            >
              <app-icon name="copy" [size]="13" />
            </button>
            <button
              type="button"
              class="small-btn"
              [title]="i18n.t('layers.moveUp')"
              (click)="store.moveLayer(store.activeLayerId(), 'up')"
            >
              <app-icon name="arrowUp" [size]="13" />
            </button>
            <button
              type="button"
              class="small-btn"
              [title]="i18n.t('layers.moveDown')"
              (click)="store.moveLayer(store.activeLayerId(), 'down')"
            >
              <app-icon name="arrowDown" [size]="13" />
            </button>
            <button
              type="button"
              class="small-btn"
              [title]="i18n.t('layers.mergeDown')"
              (click)="store.mergeLayerDown(store.activeLayerId())"
            >
              <app-icon name="merge" [size]="13" />
            </button>
            <button
              type="button"
              class="small-btn danger"
              [title]="i18n.t('common.delete')"
              [disabled]="store.project().layers.length <= 1"
              (click)="store.deleteLayer(store.activeLayerId())"
            >
              <app-icon name="trash" [size]="13" />
            </button>
          </div>

          @if (store.activeLayer(); as layer) {
            <div class="layer-props">
              <div class="layer-props-row">
                <label class="opacity-control">
                  <span>{{ i18n.t('layers.opacity') }}</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    [value]="Math.round(layer.opacity * 100)"
                    (input)="onLayerOpacity(layer.id, $event)"
                  />
                  <span class="mono">{{ Math.round(layer.opacity * 100) }}%</span>
                </label>
                @if ((layer.type ?? 'pixel') === 'pixel') {
                  <button
                    type="button"
                    class="alpha-btn"
                    [class.active]="layer.alphaLock"
                    [title]="i18n.t('layers.alphaLock')"
                    (click)="store.updateLayer(layer.id, { alphaLock: !layer.alphaLock })"
                  >
                    α
                  </button>
                  <button
                    type="button"
                    class="alpha-btn"
                    [class.active]="layer.clippingMask"
                    [title]="i18n.t('layers.clippingMask')"
                    (click)="store.toggleLayerClippingMask(layer.id)"
                  >
                    <app-icon name="clipMask" [size]="12" />
                  </button>
                }
              </div>

              <div class="layer-props-row">
                @if ((layer.type ?? 'pixel') === 'pixel') {
                  <select
                    class="compact-select"
                    [attr.aria-label]="i18n.t('layers.blendMode')"
                    [value]="layer.blendMode ?? 'normal'"
                    (change)="onLayerBlendMode(layer.id, $event)"
                  >
                    @for (mode of blendModes; track mode) {
                      <option [value]="mode">{{ i18n.t('layers.blend.' + mode) }}</option>
                    }
                  </select>
                }
                <select
                  class="compact-select"
                  [attr.aria-label]="i18n.t('layers.groups')"
                  [value]="layer.parentId ?? ''"
                  (change)="onLayerParentChange(layer.id, $event)"
                >
                  <option value="">{{ i18n.t('common.none') }}</option>
                  @for (grp of availableParentGroups(layer.id); track grp.id) {
                    <option [value]="grp.id">{{ grp.name }}</option>
                  }
                </select>
              </div>
            </div>
          }

          <div class="list-scroll studio-scroll" [title]="i18n.t('layers.dragHint')">
            @for (entry of visibleLayersTopFirst(); track entry.layer.id) {
              <div
                class="layer-item"
                draggable="true"
                [class.active]="entry.layer.id === store.activeLayerId()"
                [class.is-group]="entry.layer.type === 'group'"
                [class.is-metadata]="entry.layer.type === 'metadata'"
                [class.drag-over]="dragOverLayerTopIdx() === entry.topIndex"
                [style.padding-left.px]="8 + entry.depth * 14"
                (click)="store.selectLayer(entry.layer.id)"
                (dragstart)="onLayerDragStart(entry.topIndex, $event)"
                (dragover)="onLayerDragOver(entry.topIndex, $event)"
                (dragleave)="onLayerDragLeave(entry.topIndex)"
                (drop)="onLayerDrop(entry.topIndex, $event)"
                (dragend)="onLayerDragEnd()"
              >
                <button
                  type="button"
                  class="icon-mini"
                  [class.off]="!entry.layer.visible"
                  [title]="i18n.t('layers.visibility')"
                  (click)="$event.stopPropagation(); store.updateLayer(entry.layer.id, { visible: !entry.layer.visible })"
                >
                  <app-icon [name]="entry.layer.visible ? 'eye' : 'eyeOff'" [size]="12" />
                </button>
                <button
                  type="button"
                  class="icon-mini"
                  [class.warn]="entry.layer.locked"
                  [title]="i18n.t('layers.lock')"
                  (click)="$event.stopPropagation(); store.updateLayer(entry.layer.id, { locked: !entry.layer.locked })"
                >
                  <app-icon [name]="entry.layer.locked ? 'lock' : 'unlock'" [size]="12" />
                </button>

                @if (entry.layer.type === 'group') {
                  <button
                    type="button"
                    class="icon-mini group-toggle"
                    (click)="$event.stopPropagation(); store.toggleLayerCollapsed(entry.layer.id)"
                  >
                    <app-icon [name]="entry.layer.collapsed ? 'folder' : 'folderOpen'" [size]="13" />
                  </button>
                } @else if (entry.layer.type === 'metadata') {
                  <span class="meta-icon-badge" [title]="i18n.t('layers.metadataLayer')">
                    <app-icon name="collision" [size]="12" />
                  </span>
                } @else if (entry.layer.clippingMask) {
                  <span class="clip-badge" [title]="i18n.t('layers.clippingMask')">
                    <app-icon name="clipMask" [size]="11" />
                  </span>
                }

                @if (renamingLayerId() === entry.layer.id) {
                  <input
                    class="inline-rename"
                    type="text"
                    [value]="entry.layer.name"
                    (blur)="finishRenameLayer(entry.layer.id, $event)"
                    (keydown.enter)="finishRenameLayer(entry.layer.id, $event)"
                    (click)="$event.stopPropagation()"
                  />
                } @else {
                  <span
                    class="layer-item-name"
                    (dblclick)="renamingLayerId.set(entry.layer.id)"
                  >
                    {{ entry.layer.name }}
                  </span>
                }

                @if (entry.layer.blendMode && entry.layer.blendMode !== 'normal') {
                  <span class="blend-badge">{{ entry.layer.blendMode.slice(0, 3).toUpperCase() }}</span>
                }
                @if (entry.layer.alphaLock) {
                  <span class="alpha-badge" [title]="i18n.t('layers.alphaLock')">α</span>
                }
                <span class="op-badge mono">{{ Math.round(entry.layer.opacity * 100) }}%</span>
              </div>
            }

            <!-- Collapsible Game Metadata Inspector -->
            <div class="meta-inspector">
              <button
                type="button"
                class="meta-inspector-head"
                (click)="toggleMetadataInspector()"
              >
                <span class="meta-head-left">
                  <app-icon name="collision" [size]="12" />
                  <span>{{ i18n.t('metadata.title') }}</span>
                </span>
                <span class="mono meta-chevron">{{ metadataExpanded() ? '▾' : '▸' }}</span>
              </button>

              @if (metadataExpanded()) {
                <div class="meta-inspector-body">
                  <!-- Pivot -->
                  <div class="meta-group">
                    <div class="meta-group-bar">
                      <span class="meta-label">{{ i18n.t('metadata.pivot') }}</span>
                      <div class="meta-mini-btns">
                        <button type="button" class="tiny-btn" (click)="setPivotBottomCenter()">
                          {{ i18n.t('metadata.setBottomCenter') }}
                        </button>
                        <button type="button" class="tiny-btn" (click)="setPivotCenter()">
                          {{ i18n.t('metadata.setCenter') }}
                        </button>
                        @if (projectPivot()) {
                          <button type="button" class="tiny-btn danger-tint" (click)="store.setProjectPivot(null)">
                            <app-icon name="close" [size]="10" />
                          </button>
                        }
                      </div>
                    </div>
                    @if (projectPivot(); as piv) {
                      <div class="meta-num-grid cols-2">
                        <label>
                          <span>X</span>
                          <input
                            type="number"
                            [ngModel]="piv.x"
                            (ngModelChange)="store.setProjectPivot({ x: +$event, y: piv.y })"
                          />
                        </label>
                        <label>
                          <span>Y</span>
                          <input
                            type="number"
                            [ngModel]="piv.y"
                            (ngModelChange)="store.setProjectPivot({ x: piv.x, y: +$event })"
                          />
                        </label>
                      </div>
                    }
                  </div>

                  <!-- Hitboxes & Hurtboxes -->
                  <div class="meta-group">
                    <div class="meta-group-bar">
                      <span class="meta-label">
                        {{ i18n.t('metadata.hitboxes') }} / {{ i18n.t('metadata.hurtboxes') }}
                      </span>
                      <div class="meta-mini-btns">
                        <button type="button" class="tiny-btn" (click)="quickAddBox('hitbox')">+Hit</button>
                        <button type="button" class="tiny-btn" (click)="quickAddBox('hurtbox')">+Hurt</button>
                      </div>
                    </div>
                    @for (box of frameBoxes(); track box.id) {
                      <div class="meta-item-card">
                        <div class="meta-item-top">
                          <span class="meta-dot" [class.hitbox]="box.kind === 'hitbox'" [class.hurtbox]="box.kind === 'hurtbox'"></span>
                          <input
                            type="text"
                            class="meta-name-input"
                            [value]="box.name"
                            (change)="onBoxNameChange(box, $event)"
                          />
                          <button
                            type="button"
                            class="icon-mini danger"
                            (click)="store.deleteMetadataBox(box.kind, box.id)"
                          >
                            <app-icon name="trash" [size]="11" />
                          </button>
                        </div>
                        <div class="meta-num-grid cols-4">
                          <label>
                            <span>X</span>
                            <input type="number" [ngModel]="box.x" (ngModelChange)="store.updateMetadataBox(box.kind, box.id, { x: +$event })" />
                          </label>
                          <label>
                            <span>Y</span>
                            <input type="number" [ngModel]="box.y" (ngModelChange)="store.updateMetadataBox(box.kind, box.id, { y: +$event })" />
                          </label>
                          <label>
                            <span>W</span>
                            <input type="number" min="1" [ngModel]="box.w" (ngModelChange)="store.updateMetadataBox(box.kind, box.id, { w: Math.max(1, +$event) })" />
                          </label>
                          <label>
                            <span>H</span>
                            <input type="number" min="1" [ngModel]="box.h" (ngModelChange)="store.updateMetadataBox(box.kind, box.id, { h: Math.max(1, +$event) })" />
                          </label>
                        </div>
                      </div>
                    }
                  </div>

                  <!-- Sockets -->
                  <div class="meta-group">
                    <div class="meta-group-bar">
                      <span class="meta-label">{{ i18n.t('metadata.sockets') }}</span>
                      <button type="button" class="tiny-btn" (click)="quickAddSocket()">+Socket</button>
                    </div>
                    @for (sock of frameSockets(); track sock.id) {
                      <div class="meta-item-card">
                        <div class="meta-item-top">
                          <span class="meta-dot socket"></span>
                          <input
                            type="text"
                            class="meta-name-input"
                            [value]="sock.name"
                            (change)="onSocketNameChange(sock, $event)"
                          />
                          <button
                            type="button"
                            class="icon-mini danger"
                            (click)="store.deleteSocket(sock.id)"
                          >
                            <app-icon name="trash" [size]="11" />
                          </button>
                        </div>
                        <div class="meta-num-grid cols-2">
                          <label>
                            <span>X</span>
                            <input type="number" [ngModel]="sock.x" (ngModelChange)="store.updateSocket(sock.id, { x: +$event })" />
                          </label>
                          <label>
                            <span>Y</span>
                            <input type="number" [ngModel]="sock.y" (ngModelChange)="store.updateSocket(sock.id, { y: +$event })" />
                          </label>
                        </div>
                      </div>
                    }
                  </div>

                  <!-- 9-Slices -->
                  <div class="meta-group">
                    <div class="meta-group-bar">
                      <span class="meta-label">{{ i18n.t('metadata.nineSlice') }}</span>
                      <button type="button" class="tiny-btn" (click)="quickAddNineSlice()">+9-Slice</button>
                    </div>
                    @for (sl of projectSlices(); track sl.id) {
                      <div class="meta-item-card">
                        <div class="meta-item-top">
                          <span class="meta-dot slice"></span>
                          <input
                            type="text"
                            class="meta-name-input"
                            [value]="sl.name"
                            (change)="onSliceNameChange(sl, $event)"
                          />
                          <button
                            type="button"
                            class="icon-mini danger"
                            (click)="store.deleteNineSlice(sl.id)"
                          >
                            <app-icon name="trash" [size]="11" />
                          </button>
                        </div>
                        <div class="meta-num-grid cols-4">
                          <label><span>X</span><input type="number" [ngModel]="sl.x" (ngModelChange)="store.updateNineSlice(sl.id, { x: +$event })" /></label>
                          <label><span>Y</span><input type="number" [ngModel]="sl.y" (ngModelChange)="store.updateNineSlice(sl.id, { y: +$event })" /></label>
                          <label><span>W</span><input type="number" min="1" [ngModel]="sl.w" (ngModelChange)="store.updateNineSlice(sl.id, { w: Math.max(1, +$event) })" /></label>
                          <label><span>H</span><input type="number" min="1" [ngModel]="sl.h" (ngModelChange)="store.updateNineSlice(sl.id, { h: Math.max(1, +$event) })" /></label>
                        </div>
                        <div class="meta-num-grid cols-4">
                          <label><span>L</span><input type="number" min="0" [ngModel]="sl.left" (ngModelChange)="store.updateNineSlice(sl.id, { left: Math.max(0, +$event) })" /></label>
                          <label><span>R</span><input type="number" min="0" [ngModel]="sl.right" (ngModelChange)="store.updateNineSlice(sl.id, { right: Math.max(0, +$event) })" /></label>
                          <label><span>T</span><input type="number" min="0" [ngModel]="sl.top" (ngModelChange)="store.updateNineSlice(sl.id, { top: Math.max(0, +$event) })" /></label>
                          <label><span>B</span><input type="number" min="0" [ngModel]="sl.bottom" (ngModelChange)="store.updateNineSlice(sl.id, { bottom: Math.max(0, +$event) })" /></label>
                        </div>
                      </div>
                    }
                  </div>
                </div>
              }
            </div>
          </div>
        </section>
      }

      <!-- TAB 2: REUSABLE & ANIMATED COMPONENTS + GLOBAL LIBRARY -->
      @if (store.rightDockTab() === 'components') {
        <section class="tab-body">
          <div class="comp-subtabs">
            <button
              type="button"
              class="subtab-btn"
              [class.active]="compSubTab() === 'project'"
              (click)="setCompSubTab('project')"
            >
              <app-icon name="component" [size]="12" />
              <span>{{ i18n.t('components.projectLibrary') }}</span>
            </button>
            <button
              type="button"
              class="subtab-btn"
              [class.active]="compSubTab() === 'global'"
              (click)="setCompSubTab('global')"
            >
              <app-icon name="globe" [size]="12" />
              <span>{{ i18n.t('components.globalLibrary') }}</span>
            </button>
          </div>

          @if (compSubTab() === 'project') {
            <div class="panel-actions">
              <button
                type="button"
                class="small-btn accent"
                [title]="i18n.t('components.createFromSelection')"
                (click)="store.createComponentFromSelectionOrLayer()"
              >
                <app-icon name="plus" [size]="13" />
                <span>{{ i18n.t('common.create') }}</span>
              </button>
              <button
                type="button"
                class="small-btn"
                (click)="store.createBlankComponent('Part_' + (componentCards().length + 1), 16, 16)"
              >
                <app-icon name="sparkles" [size]="13" />
                <span>16×16</span>
              </button>
            </div>
          }

          <div class="comp-filter-bar">
            <input
              type="search"
              class="search-input"
              [placeholder]="i18n.t('components.searchPlaceholder')"
              [ngModel]="compSearch()"
              (ngModelChange)="compSearch.set($event)"
            />
            @if (activeFolderList().length > 0) {
              <div class="folder-chips studio-scroll">
                <button
                  type="button"
                  class="folder-chip"
                  [class.active]="compFolderFilter() === null"
                  (click)="compFolderFilter.set(null)"
                >
                  {{ i18n.t('common.all') }}
                </button>
                @for (folder of activeFolderList(); track folder) {
                  <button
                    type="button"
                    class="folder-chip"
                    [class.active]="compFolderFilter() === folder"
                    (click)="compFolderFilter.set(folder)"
                  >
                    {{ folder }}
                  </button>
                }
              </div>
            }
          </div>

          <div class="list-scroll studio-scroll">
            @if (compSubTab() === 'project') {
              @if (filteredProjectComponents().length === 0) {
                <div class="empty-hint">{{ i18n.t('components.emptyProject') }}</div>
              }

              @for (item of filteredProjectComponents(); track item.id) {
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
                        [attr.aria-label]="item.name"
                        (change)="onRenameComponent(item.id, $event)"
                      />
                      <div class="comp-sub mono">
                        {{ item.width }}×{{ item.height }} · {{ item.instanceCount }} inst.
                        @if (item.frameCount > 1) {
                          <span class="anim-badge">{{ item.frameCount }}f</span>
                        }
                      </div>
                    </div>
                    <button
                      type="button"
                      class="icon-mini danger"
                      [title]="i18n.t('common.delete')"
                      (click)="store.deleteComponent(item.id)"
                    >
                      <app-icon name="trash" [size]="12" />
                    </button>
                  </div>

                  <div class="comp-meta-inputs">
                    <input
                      type="text"
                      class="comp-tag-input"
                      [placeholder]="i18n.t('components.folder')"
                      [value]="item.folder"
                      (change)="onComponentFolderChange(item.id, $event)"
                    />
                    <input
                      type="text"
                      class="comp-tag-input"
                      [placeholder]="i18n.t('components.tags')"
                      [value]="item.tagsText"
                      (change)="onComponentTagsChange(item.id, $event)"
                    />
                  </div>

                  <div class="comp-actions">
                    <button
                      type="button"
                      class="mini-action"
                      [title]="i18n.t('components.instantiate')"
                      (click)="store.instantiateComponent(item.id, false)"
                    >
                      + {{ i18n.t('common.add') }}
                    </button>
                    <button
                      type="button"
                      class="mini-action"
                      [title]="i18n.t('components.instantiateAll')"
                      (click)="store.instantiateComponent(item.id, true)"
                    >
                      {{ i18n.t('common.all') }}
                    </button>
                    <button
                      type="button"
                      class="mini-action amber"
                      [title]="i18n.t('components.editMaster')"
                      (click)="store.enterComponentEditMode(item.id)"
                    >
                      <app-icon name="edit" [size]="11" />
                      <span>{{ i18n.t('common.edit') }}</span>
                    </button>
                    <button
                      type="button"
                      class="mini-action"
                      [title]="i18n.t('components.saveToGlobal')"
                      (click)="onSaveToGlobal(item.id)"
                    >
                      <app-icon name="globe" [size]="11" />
                    </button>
                  </div>
                </div>
              }

              <!-- Instances on current frame inspector -->
              @if (frameInstances().length > 0 && !store.editingComponent()) {
                <div class="sub-header">
                  {{ i18n.t('components.instancesTitle') }} (F{{ store.activeFrameIndex() + 1 }})
                </div>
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
                    <label>
                      <span>{{ i18n.t('components.frameOffset') }}</span>
                      <input
                        type="number"
                        [ngModel]="selInst.frameOffset ?? 0"
                        (ngModelChange)="store.updateInstance(selInst.id, { frameOffset: +$event }, true)"
                      />
                    </label>
                    <label class="inst-check-label">
                      <input
                        type="checkbox"
                        [checked]="selInst.animated !== false"
                        (change)="store.updateInstance(selInst.id, { animated: !(selInst.animated !== false) }, true)"
                      />
                      <span>{{ i18n.t('components.animated') }}</span>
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
                      (click)="store.rasterizeInstance(selInst.id)"
                    >
                      {{ i18n.t('components.rasterize') }}
                    </button>
                    <button
                      type="button"
                      class="mini-action danger"
                      (click)="store.deleteInstance(selInst.id)"
                    >
                      {{ i18n.t('common.delete') }}
                    </button>
                  </div>
                </div>
              }
            } @else {
              <!-- Global Library Sub-Tab -->
              @if (filteredGlobalComponents().length === 0) {
                <div class="empty-hint">{{ i18n.t('components.emptyGlobal') }}</div>
              }

              @for (gCard of filteredGlobalComponents(); track gCard.item.id) {
                <div class="comp-card">
                  <div class="comp-top">
                    <div class="comp-thumb pixel-checker">
                      @if (gCard.thumbUrl) {
                        <img [src]="gCard.thumbUrl" [alt]="gCard.item.name" class="pixelated" />
                      }
                    </div>
                    <div class="comp-meta">
                      <div class="global-comp-name">{{ gCard.item.name }}</div>
                      <div class="comp-sub mono">
                        {{ gCard.item.width }}×{{ gCard.item.height }}
                        @if (gCard.frameCount > 1) {
                          <span class="anim-badge">{{ gCard.frameCount }}f</span>
                        }
                      </div>
                      @if (gCard.item.folder || gCard.item.tags.length > 0) {
                        <div class="global-tags">
                          @if (gCard.item.folder) {
                            <span class="tag-pill folder">{{ gCard.item.folder }}</span>
                          }
                          @for (tag of gCard.item.tags; track tag) {
                            <span class="tag-pill">{{ tag }}</span>
                          }
                        </div>
                      }
                    </div>
                    <button
                      type="button"
                      class="icon-mini danger"
                      [title]="i18n.t('common.delete')"
                      (click)="store.deleteFromGlobalLibrary(gCard.item.id)"
                    >
                      <app-icon name="trash" [size]="12" />
                    </button>
                  </div>
                  <div class="comp-actions">
                    <button
                      type="button"
                      class="mini-action active"
                      (click)="onImportFromGlobal(gCard.item.id)"
                    >
                      <app-icon name="import" [size]="11" />
                      <span>{{ i18n.t('components.importToProject') }}</span>
                    </button>
                  </div>
                </div>
              }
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
              <span>{{ i18n.t('references.loadImage') }}</span>
            </button>
            <button
              type="button"
              class="small-btn"
              (click)="store.snapshotCurrentFrameAsReference()"
            >
              <app-icon name="copy" [size]="13" />
              <span>{{ i18n.t('references.captureFrame') }}</span>
            </button>
          </div>

          <div class="list-scroll studio-scroll">
            @if (references().length === 0) {
              <div class="empty-hint">{{ i18n.t('references.empty') }}</div>
            } @else {
              @if (activeReference(); as ref) {
                <div class="ref-viewer-card">
                  <div class="ref-viewer-bar">
                    <span class="ref-title">{{ ref.name }}</span>
                    <div class="ref-viewer-btns">
                      <button type="button" class="icon-mini" (click)="adjustRefZoom(-1)">-</button>
                      <span class="mono">{{ refZoom() }}x</span>
                      <button type="button" class="icon-mini" (click)="adjustRefZoom(1)">+</button>
                      <button
                        type="button"
                        class="icon-mini"
                        [class.active]="ref.flipX"
                        [title]="i18n.t('references.flipH')"
                        (click)="store.updateReference(ref.id, { flipX: !ref.flipX })"
                      >
                        <app-icon name="flipH" [size]="12" />
                      </button>
                      <button
                        type="button"
                        class="icon-mini"
                        [class.active]="store.floatingReferenceId() === ref.id"
                        [title]="i18n.t('references.floatingWindow')"
                        (click)="toggleFloatingReference(ref.id)"
                      >
                        <app-icon name="windowFloat" [size]="12" />
                      </button>
                    </div>
                  </div>
                  <div
                    class="ref-canvas-wrap pixel-checker studio-scroll"
                    [title]="i18n.t('references.eyedropperHint')"
                  >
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
                      <span>{{ i18n.t('references.overlayOnCanvas') }}</span>
                    </label>
                    @if (ref.showOnCanvas) {
                      <div class="ref-overlay-grid">
                        <label class="ref-slider-row">
                          <span>{{ i18n.t('references.opacity') }}</span>
                          <input
                            type="range"
                            min="10"
                            max="90"
                            [value]="Math.round(ref.opacity * 100)"
                            (input)="onRefOpacity(ref.id, $event)"
                          />
                          <span class="mono">{{ Math.round(ref.opacity * 100) }}%</span>
                        </label>
                        <div class="meta-num-grid cols-3">
                          <label>
                            <span>{{ i18n.t('references.scale') }}</span>
                            <input
                              type="number"
                              step="0.1"
                              min="0.1"
                              max="8"
                              [ngModel]="ref.canvasScale"
                              (ngModelChange)="store.updateReference(ref.id, { canvasScale: Math.max(0.1, +$event) })"
                            />
                          </label>
                          <label>
                            <span>X</span>
                            <input
                              type="number"
                              [ngModel]="ref.canvasOffsetX"
                              (ngModelChange)="store.updateReference(ref.id, { canvasOffsetX: +$event })"
                            />
                          </label>
                          <label>
                            <span>Y</span>
                            <input
                              type="number"
                              [ngModel]="ref.canvasOffsetY"
                              (ngModelChange)="store.updateReference(ref.id, { canvasOffsetY: +$event })"
                            />
                          </label>
                        </div>
                      </div>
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
                      [title]="i18n.t('common.delete')"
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

      <!-- TAB 4: VISUAL UNDO / REDO HISTORY -->
      @if (store.rightDockTab() === 'history') {
        <section class="tab-body">
          <div class="panel-actions history-bar">
            <button
              type="button"
              class="small-btn"
              [disabled]="!store.canUndo()"
              [title]="i18n.t('menu.undo')"
              (click)="store.undo()"
            >
              <app-icon name="undo" [size]="13" />
              <span>{{ i18n.t('menu.undo') }}</span>
            </button>
            <button
              type="button"
              class="small-btn"
              [disabled]="!store.canRedo()"
              [title]="i18n.t('menu.redo')"
              (click)="store.redo()"
            >
              <app-icon name="redo" [size]="13" />
              <span>{{ i18n.t('menu.redo') }}</span>
            </button>
            <span class="history-count mono">
              {{ i18n.t('history.steps', { count: store.historyEntries().length }) }}
            </span>
          </div>

          <div class="list-scroll studio-scroll" [title]="i18n.t('history.jumpHint')">
            @if (historyEntriesReversed().length === 0) {
              <div class="empty-hint">{{ i18n.t('history.empty') }}</div>
            } @else {
              @for (entry of historyEntriesReversed(); track entry.index) {
                <button
                  type="button"
                  class="history-row"
                  [class.current]="entry.current"
                  [class.future]="entry.index > currentHistoryIndex()"
                  (click)="store.jumpToHistory(entry.index)"
                >
                  <span class="history-idx mono">#{{ entry.index + 1 }}</span>
                  <span class="history-label">{{ entry.label }}</span>
                  @if (entry.current) {
                    <span class="history-current-badge">{{ i18n.t('history.current') }}</span>
                  } @else {
                    <span class="history-time mono">{{ formatHistoryTime(entry.timestamp) }}</span>
                  }
                </button>
              }
            }
          </div>
        </section>
      }
    </aside>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-shrink: 0;
        min-height: 0;
      }

      .right-dock {
        width: var(--right-dock-width, 308px);
        background: var(--bg-panel);
        border-left: 1px solid var(--border-subtle);
        display: flex;
        flex-direction: column;
        min-height: 0;
        z-index: 5;
      }

      .palette-section {
        padding: 9px 10px;
        border-bottom: 1px solid var(--border-subtle);
        display: flex;
        flex-direction: column;
        gap: 7px;
        flex-shrink: 0;
      }

      .sec-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }

      .sec-header-right {
        display: flex;
        align-items: center;
        gap: 4px;
      }

      .sec-title {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--text-secondary);
        white-space: nowrap;
      }

      .mode-pill {
        display: inline-flex;
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-sm);
        background: var(--bg-input);
        overflow: hidden;
      }

      .pill-opt {
        height: 22px;
        padding: 0 6px;
        border: none;
        background: transparent;
        color: var(--text-muted);
        font-size: 10px;
        font-weight: 600;
        cursor: pointer;
      }

      .pill-opt.active {
        background: var(--accent-dim);
        color: var(--accent);
      }

      .preset-select {
        height: 22px;
        max-width: 96px;
        background: var(--bg-input);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-sm);
        font-size: 10.5px;
        padding: 0 4px;
        color: var(--text-secondary);
      }

      .color-controls {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .color-well {
        width: 32px;
        height: 26px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-sm);
        background: transparent;
        padding: 1px;
        cursor: pointer;
      }

      .hex-input {
        flex: 1;
        min-width: 0;
        height: 26px;
        padding: 0 7px;
        background: var(--bg-input);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-sm);
        font-size: 12px;
      }

      .palette-toolbar {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
      }

      .tiny-btn {
        height: 22px;
        padding: 0 6px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface);
        color: var(--text-secondary);
        font-size: 10.5px;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        cursor: pointer;
      }

      .tiny-btn:hover {
        background: var(--bg-surface-hover);
        color: var(--text-primary);
      }

      .tiny-btn.accent-tint {
        border-color: var(--accent-border, var(--accent));
        color: var(--accent);
        background: var(--accent-dim);
      }

      .tiny-btn.danger-tint:hover {
        border-color: var(--danger);
        color: var(--danger);
      }

      .swatch-grid {
        display: grid;
        grid-template-columns: repeat(8, 1fr);
        gap: 4px;
        max-height: 86px;
        overflow-y: auto;
        padding: 2px;
      }

      .pal-swatch {
        aspect-ratio: 1;
        border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        padding: 0;
        cursor: grab;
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

      .pal-swatch.drag-over {
        outline: 2px solid #ffffff;
        transform: scale(1.15);
      }

      .indexed-recolor-bar {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 7px;
        border-radius: var(--radius-sm);
        background: var(--accent-dim);
        border: 1px solid var(--accent-border, var(--accent));
        font-size: 11px;
      }

      .indexed-badge {
        font-size: 10px;
        font-weight: 700;
        color: var(--accent);
      }

      .indexed-label {
        flex: 1;
        color: var(--text-primary);
        font-size: 11px;
      }

      .indexed-picker {
        width: 24px;
        height: 20px;
        padding: 0;
        border: 1px solid var(--border-strong);
        border-radius: 3px;
        background: transparent;
        cursor: pointer;
      }

      .dock-tabs {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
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
        gap: 4px;
        font-size: 11px;
        font-weight: 500;
        padding: 0 4px;
        min-width: 0;
        cursor: pointer;
      }

      .dock-tab span:not(.tab-count) {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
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
        flex-shrink: 0;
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
        padding: 7px 9px;
        border-bottom: 1px solid var(--border-subtle);
        flex-wrap: wrap;
        flex-shrink: 0;
      }

      .small-btn {
        height: 25px;
        padding: 0 7px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface);
        color: var(--text-secondary);
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 11px;
        cursor: pointer;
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
        flex-direction: column;
        gap: 6px;
        padding: 6px 9px;
        border-bottom: 1px solid var(--border-subtle);
        background: rgba(15, 17, 23, 0.35);
        flex-shrink: 0;
      }

      .layer-props-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .opacity-control {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 11px;
        color: var(--text-secondary);
        flex: 1;
        min-width: 0;
      }

      .opacity-control input[type='range'] {
        flex: 1;
        min-width: 48px;
      }

      .compact-select {
        flex: 1;
        min-width: 0;
        height: 24px;
        padding: 0 5px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-subtle);
        background: var(--bg-input);
        color: var(--text-primary);
        font-size: 11px;
      }

      .alpha-btn {
        height: 24px;
        min-width: 26px;
        padding: 0 6px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface);
        color: var(--text-secondary);
        font-size: 11px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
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
        gap: 5px;
      }

      .layer-item {
        display: flex;
        align-items: center;
        gap: 5px;
        padding: 5px 8px;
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

      .layer-item.is-group {
        background: rgba(56, 189, 248, 0.08);
      }

      .layer-item.is-metadata {
        border-style: dashed;
      }

      .layer-item.drag-over {
        border-top: 2px solid var(--accent);
      }

      .layer-item-name {
        flex: 1;
        font-size: 12px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .group-toggle {
        color: var(--info, #38bdf8);
      }

      .meta-icon-badge {
        color: #f97316;
        display: inline-flex;
      }

      .clip-badge {
        color: var(--amber);
        display: inline-flex;
      }

      .blend-badge {
        font-family: var(--font-mono);
        font-size: 9px;
        font-weight: 700;
        padding: 1px 4px;
        border-radius: 3px;
        background: rgba(168, 85, 247, 0.18);
        color: #d8b4fe;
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
        cursor: pointer;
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

      /* Game Metadata Inspector */
      .meta-inspector {
        margin-top: 8px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-md);
        background: rgba(15, 17, 23, 0.45);
        overflow: hidden;
      }

      .meta-inspector-head {
        width: 100%;
        padding: 7px 9px;
        border: none;
        background: var(--bg-surface);
        color: var(--text-primary);
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
      }

      .meta-head-left {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--accent);
      }

      .meta-chevron {
        color: var(--text-muted);
      }

      .meta-inspector-body {
        padding: 8px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        border-top: 1px solid var(--border-subtle);
      }

      .meta-group {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }

      .meta-group-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
      }

      .meta-label {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-secondary);
      }

      .meta-mini-btns {
        display: inline-flex;
        gap: 3px;
      }

      .meta-item-card {
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-sm);
        background: var(--bg-surface);
        padding: 5px 6px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }

      .meta-item-top {
        display: flex;
        align-items: center;
        gap: 5px;
      }

      .meta-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        flex-shrink: 0;
      }

      .meta-dot.hitbox {
        background: #ef4444;
      }

      .meta-dot.hurtbox {
        background: #22c55e;
      }

      .meta-dot.socket {
        background: #f59e0b;
      }

      .meta-dot.slice {
        background: #a855f7;
      }

      .meta-name-input {
        flex: 1;
        min-width: 0;
        height: 20px;
        background: transparent;
        border: 1px solid transparent;
        border-radius: 3px;
        padding: 0 4px;
        font-size: 11px;
        color: var(--text-primary);
      }

      .meta-name-input:hover,
      .meta-name-input:focus {
        background: var(--bg-input);
        border-color: var(--border-strong);
      }

      .meta-num-grid {
        display: grid;
        gap: 4px;
      }

      .meta-num-grid.cols-2 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .meta-num-grid.cols-3 {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }

      .meta-num-grid.cols-4 {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }

      .meta-num-grid label {
        display: flex;
        align-items: center;
        gap: 3px;
        font-size: 10px;
        color: var(--text-muted);
      }

      .meta-num-grid input {
        width: 100%;
        min-width: 0;
        height: 21px;
        background: var(--bg-input);
        border: 1px solid var(--border-subtle);
        border-radius: 3px;
        padding: 0 4px;
        font-family: var(--font-mono);
        font-size: 10.5px;
        color: var(--text-primary);
      }

      /* Components & Global Library */
      .comp-subtabs {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 4px;
        padding: 6px 8px 0;
        flex-shrink: 0;
      }

      .subtab-btn {
        height: 26px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface);
        color: var(--text-secondary);
        font-size: 11px;
        font-weight: 500;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        cursor: pointer;
      }

      .subtab-btn.active {
        border-color: var(--accent);
        background: var(--accent-dim);
        color: var(--accent);
        font-weight: 600;
      }

      .comp-filter-bar {
        padding: 6px 8px;
        border-bottom: 1px solid var(--border-subtle);
        display: flex;
        flex-direction: column;
        gap: 5px;
        flex-shrink: 0;
      }

      .search-input {
        width: 100%;
        height: 25px;
        padding: 0 8px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-subtle);
        background: var(--bg-input);
        color: var(--text-primary);
        font-size: 11.5px;
      }

      .folder-chips {
        display: flex;
        gap: 4px;
        overflow-x: auto;
        padding-bottom: 2px;
      }

      .folder-chip {
        height: 20px;
        padding: 0 7px;
        border-radius: 999px;
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface);
        color: var(--text-secondary);
        font-size: 10px;
        white-space: nowrap;
        cursor: pointer;
      }

      .folder-chip.active {
        border-color: var(--accent);
        background: var(--accent-dim);
        color: var(--accent);
      }

      .empty-hint {
        padding: 14px 10px;
        font-size: 11.5px;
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
        gap: 6px;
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
        width: 38px;
        height: 38px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-strong);
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        flex-shrink: 0;
      }

      .comp-thumb img {
        max-width: 34px;
        max-height: 34px;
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

      .global-comp-name {
        font-size: 12px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .comp-sub {
        font-size: 10px;
        color: var(--text-muted);
        padding-left: 4px;
        display: flex;
        align-items: center;
        gap: 5px;
      }

      .anim-badge {
        padding: 0 4px;
        border-radius: 3px;
        background: rgba(56, 189, 248, 0.16);
        color: #7dd3fc;
        font-weight: 700;
      }

      .comp-meta-inputs {
        display: grid;
        grid-template-columns: 1fr 1.3fr;
        gap: 4px;
      }

      .comp-tag-input {
        height: 21px;
        padding: 0 6px;
        border-radius: 3px;
        border: 1px solid var(--border-subtle);
        background: var(--bg-input);
        color: var(--text-secondary);
        font-size: 10.5px;
      }

      .global-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 3px;
        margin-top: 3px;
      }

      .tag-pill {
        font-size: 9.5px;
        padding: 1px 5px;
        border-radius: 999px;
        background: var(--bg-input);
        color: var(--text-secondary);
      }

      .tag-pill.folder {
        background: var(--accent-dim);
        color: var(--accent);
      }

      .comp-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }

      .mini-action {
        flex: 1;
        min-width: 44px;
        height: 23px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-subtle);
        background: var(--bg-panel);
        color: var(--text-secondary);
        font-size: 10.5px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 3px;
        padding: 0 5px;
        cursor: pointer;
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
        gap: 5px;
        font-size: 10.5px;
        color: var(--text-secondary);
      }

      .inst-grid input[type='number'] {
        width: 100%;
        min-width: 0;
        height: 23px;
        background: var(--bg-input);
        border: 1px solid var(--border-subtle);
        border-radius: 4px;
        padding: 0 5px;
        font-family: var(--font-mono);
        font-size: 11px;
      }

      .inst-check-label {
        cursor: pointer;
      }

      /* References */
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
        height: 160px;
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
        flex-direction: column;
        gap: 6px;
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

      .ref-overlay-grid {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }

      .ref-slider-row {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 10.5px;
        color: var(--text-secondary);
      }

      .ref-slider-row input[type='range'] {
        flex: 1;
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

      /* History Tab */
      .history-bar {
        justify-content: space-between;
      }

      .history-count {
        margin-left: auto;
        font-size: 10.5px;
        color: var(--text-muted);
      }

      .history-row {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 8px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface);
        color: var(--text-primary);
        font-size: 11.5px;
        text-align: left;
        cursor: pointer;
      }

      .history-row:hover {
        background: var(--bg-surface-hover);
      }

      .history-row.current {
        border-color: var(--accent);
        background: var(--accent-dim);
      }

      .history-row.future {
        opacity: 0.55;
      }

      .history-idx {
        font-size: 10px;
        color: var(--text-muted);
        min-width: 24px;
      }

      .history-label {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .history-current-badge {
        font-size: 9.5px;
        font-weight: 700;
        padding: 1px 5px;
        border-radius: 999px;
        background: var(--accent);
        color: #091315;
      }

      .history-time {
        font-size: 10px;
        color: var(--text-muted);
      }

      .mono {
        font-family: var(--font-mono);
      }
    `,
  ],
})
export class RightDockComponent {
  readonly store = inject(EditorStoreService);
  readonly i18n = inject(I18nService);
  private readonly fileIo = inject(FileIoService);
  protected readonly Math = Math;
  readonly presets = PALETTE_PRESETS;

  readonly blendModes: ReadonlyArray<BlendMode> = [
    'normal',
    'multiply',
    'screen',
    'overlay',
    'add',
    'darken',
    'lighten',
  ];

  readonly renamingLayerId = signal<string | null>(null);
  readonly selectedRefId = signal<string | null>(null);
  readonly refZoom = signal<number>(3);

  // Palette drag & drop + indexed recolor
  private dragSwatchFromIdx: number | null = null;
  readonly dragOverSwatchIdx = signal<number | null>(null);
  private readonly indexedColorInputRef =
    viewChild<ElementRef<HTMLInputElement>>('indexedColorInput');

  // Layer drag & drop
  private dragLayerFromTopIdx: number | null = null;
  readonly dragOverLayerTopIdx = signal<number | null>(null);

  // Metadata inspector collapse toggle (null = auto based on active tool/layer)
  private readonly metadataManualExpand = signal<boolean | null>(null);
  readonly metadataExpanded = computed(() => {
    const manual = this.metadataManualExpand();
    if (manual !== null) return manual;
    return (
      this.store.activeLayer()?.type === 'metadata' ||
      this.store.activeTool() === 'collision'
    );
  });

  // Component library state
  readonly compSubTab = signal<'project' | 'global'>('project');
  readonly compSearch = signal<string>('');
  readonly compFolderFilter = signal<string | null>(null);

  private readonly refCanvasRef = viewChild<ElementRef<HTMLCanvasElement>>('refCanvas');

  readonly paletteColors = computed(() => {
    this.store.revision();
    return this.store.project().palette;
  });

  readonly colorMode = computed<ColorMode>(() => {
    this.store.revision();
    return this.store.project().colorMode ?? 'rgba';
  });

  readonly activeIndexedSwatchIndex = computed(() => {
    const primary = this.store.primaryColor().toLowerCase();
    return this.paletteColors().findIndex((c) => c.toLowerCase() === primary);
  });

  readonly visibleLayersTopFirst = computed<VisibleLayerEntry[]>(() => {
    this.store.revision();
    const layersTop = this.store.layersTopFirst();
    const byId = new Map(layersTop.map((l) => [l.id, l]));
    const out: VisibleLayerEntry[] = [];

    for (let topIndex = 0; topIndex < layersTop.length; topIndex++) {
      const layer = layersTop[topIndex];
      let depth = 0;
      let hiddenByCollapsedParent = false;
      const seen = new Set<string>([layer.id]);
      let parentId = layer.parentId;
      while (parentId) {
        if (seen.has(parentId)) break;
        seen.add(parentId);
        const parent = byId.get(parentId);
        if (!parent) break;
        if (parent.collapsed) {
          hiddenByCollapsedParent = true;
          break;
        }
        depth++;
        parentId = parent.parentId;
      }
      if (!hiddenByCollapsedParent) {
        out.push({ layer, topIndex, depth });
      }
    }

    return out;
  });

  readonly projectPivot = computed(() => {
    this.store.revision();
    return this.store.project().pivot ?? null;
  });

  readonly frameBoxes = computed<MetadataBox[]>(() => {
    this.store.revision();
    const frame = this.store.activeFrame();
    return [...(frame?.hitboxes ?? []), ...(frame?.hurtboxes ?? [])];
  });

  readonly frameSockets = computed<MetadataSocket[]>(() => {
    this.store.revision();
    return this.store.activeFrame()?.sockets ?? [];
  });

  readonly projectSlices = computed<NineSlice[]>(() => {
    this.store.revision();
    return this.store.project().slices ?? [];
  });

  readonly componentCards = computed(() => {
    this.store.revision();
    const proj = this.store.project();
    return proj.components.map((c) => ({
      id: c.id,
      name: c.name,
      width: c.width,
      height: c.height,
      folder: c.folder ?? '',
      tags: c.tags ?? [],
      tagsText: (c.tags ?? []).join(', '),
      frameCount: c.frames?.length ?? 1,
      instanceCount: this.store.countComponentInstances(c.id),
      thumbUrl: pixelsToDataUrl(c.pixels, c.width, c.height, 2),
    }));
  });

  readonly globalComponentCards = computed<GlobalComponentCard[]>(() => {
    return this.store.globalLibraryItems().map((item) => {
      let thumbUrl = '';
      const firstFrame = item.framesB64[0];
      if (firstFrame?.pixelsB64) {
        try {
          const pixels = decodeBase64ToClamped(firstFrame.pixelsB64);
          thumbUrl = pixelsToDataUrl(pixels, item.width, item.height, 2);
        } catch {
          thumbUrl = '';
        }
      }
      return {
        item,
        thumbUrl,
        frameCount: item.framesB64.length || 1,
      };
    });
  });

  readonly activeFolderList = computed<string[]>(() => {
    const folders = new Set<string>();
    if (this.compSubTab() === 'project') {
      for (const c of this.componentCards()) {
        if (c.folder.trim()) folders.add(c.folder.trim());
      }
    } else {
      for (const g of this.store.globalLibraryItems()) {
        if (g.folder.trim()) folders.add(g.folder.trim());
      }
    }
    return Array.from(folders).sort((a, b) => a.localeCompare(b));
  });

  readonly filteredProjectComponents = computed(() => {
    const q = this.compSearch().trim().toLowerCase();
    const folder = this.compFolderFilter();
    return this.componentCards().filter((c) => {
      if (folder && c.folder.trim() !== folder) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.folder.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  });

  readonly filteredGlobalComponents = computed(() => {
    const q = this.compSearch().trim().toLowerCase();
    const folder = this.compFolderFilter();
    return this.globalComponentCards().filter(({ item }) => {
      if (folder && item.folder.trim() !== folder) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.folder.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  });

  readonly frameInstances = computed(() => {
    this.store.revision();
    const proj = this.store.project();
    const frame = this.store.activeFrame();
    const compMap = new Map(proj.components.map((c) => [c.id, c.name]));
    return (frame?.instances ?? []).map((inst) => ({
      ...inst,
      componentName: compMap.get(inst.componentId) ?? 'Component',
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

  readonly historyEntriesReversed = computed(() => {
    return [...this.store.historyEntries()].reverse();
  });

  readonly currentHistoryIndex = computed(() => {
    const cur = this.store.historyEntries().find((e) => e.current);
    return cur ? cur.index : -1;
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
    if (tab === 'components' && this.compSubTab() === 'global') {
      void this.store.loadGlobalLibrary();
    }
  }

  setCompSubTab(sub: 'project' | 'global'): void {
    this.compSubTab.set(sub);
    this.compFolderFilter.set(null);
    if (sub === 'global') {
      void this.store.loadGlobalLibrary();
    }
  }

  // ---- Palette ----

  setColorMode(mode: ColorMode): void {
    this.store.setColorMode(mode);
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

  onSwatchClick(ev: MouseEvent, hex: string, _idx: number): void {
    if (ev.shiftKey) {
      this.store.removeColorFromPalette(hex);
      return;
    }
    this.store.primaryColor.set(hex);
  }

  onSwatchDblClick(_idx: number): void {
    if (this.colorMode() === 'indexed') {
      this.indexedColorInputRef()?.nativeElement.click();
    }
  }

  onSwatchRightClick(ev: MouseEvent, hex: string): void {
    ev.preventDefault();
    this.store.secondaryColor.set(hex);
  }

  onSwatchDragStart(idx: number, ev: DragEvent): void {
    this.dragSwatchFromIdx = idx;
    ev.dataTransfer?.setData('text/plain', String(idx));
  }

  onSwatchDragOver(idx: number, ev: DragEvent): void {
    if (this.dragSwatchFromIdx === null) return;
    ev.preventDefault();
    this.dragOverSwatchIdx.set(idx);
  }

  onSwatchDragLeave(idx: number): void {
    if (this.dragOverSwatchIdx() === idx) {
      this.dragOverSwatchIdx.set(null);
    }
  }

  onSwatchDrop(toIdx: number, ev: DragEvent): void {
    ev.preventDefault();
    const fromIdx = this.dragSwatchFromIdx;
    this.dragSwatchFromIdx = null;
    this.dragOverSwatchIdx.set(null);
    if (fromIdx !== null && fromIdx !== toIdx) {
      this.store.reorderPaletteColor(fromIdx, toIdx);
    }
  }

  onSwatchDragEnd(): void {
    this.dragSwatchFromIdx = null;
    this.dragOverSwatchIdx.set(null);
  }

  onIndexedRecolor(index: number, ev: Event): void {
    const newHex = (ev.target as HTMLInputElement).value.toLowerCase();
    this.store.replacePaletteColor(index, newHex);
    this.store.primaryColor.set(newHex);
  }

  async onImportPalette(): Promise<void> {
    const res = await this.fileIo.pickPaletteFile();
    if (res && res.colors.length > 0) {
      this.store.importPaletteColors(res.colors, true);
    }
  }

  async onExtractPaletteFromImage(): Promise<void> {
    const res = await this.fileIo.pickImageAndExtractPalette(16);
    if (res && res.colors.length > 0) {
      this.store.importPaletteColors(res.colors, true);
    }
  }

  async onExportPaletteGpl(): Promise<void> {
    const proj = this.store.project();
    await this.fileIo.exportPaletteFile(proj.name, proj.palette, 'gpl');
  }

  // ---- Layers ----

  availableParentGroups(layerId: string): Layer[] {
    const layers = this.store.project().layers;
    const byId = new Map(layers.map((l) => [l.id, l]));
    return layers.filter((candidate) => {
      if (candidate.type !== 'group' || candidate.id === layerId) return false;
      // Exclude descendants of layerId to prevent cycles
      let cur: string | null | undefined = candidate.parentId;
      const seen = new Set<string>([candidate.id]);
      while (cur) {
        if (cur === layerId) return false;
        if (seen.has(cur)) break;
        seen.add(cur);
        cur = byId.get(cur)?.parentId;
      }
      return true;
    });
  }

  onLayerOpacity(layerId: string, ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.updateLayer(layerId, { opacity: Math.max(0, Math.min(1, val / 100)) });
  }

  onLayerBlendMode(layerId: string, ev: Event): void {
    const mode = (ev.target as HTMLSelectElement).value as BlendMode;
    this.store.setLayerBlendMode(layerId, mode);
  }

  onLayerParentChange(layerId: string, ev: Event): void {
    const val = (ev.target as HTMLSelectElement).value;
    this.store.setLayerParent(layerId, val || null);
  }

  finishRenameLayer(layerId: string, ev: Event): void {
    const name = (ev.target as HTMLInputElement).value.trim();
    if (name) {
      this.store.updateLayer(layerId, { name });
    }
    this.renamingLayerId.set(null);
  }

  onLayerDragStart(topIdx: number, ev: DragEvent): void {
    this.dragLayerFromTopIdx = topIdx;
    ev.dataTransfer?.setData('text/plain', String(topIdx));
  }

  onLayerDragOver(topIdx: number, ev: DragEvent): void {
    if (this.dragLayerFromTopIdx === null) return;
    ev.preventDefault();
    this.dragOverLayerTopIdx.set(topIdx);
  }

  onLayerDragLeave(topIdx: number): void {
    if (this.dragOverLayerTopIdx() === topIdx) {
      this.dragOverLayerTopIdx.set(null);
    }
  }

  onLayerDrop(toTopIdx: number, ev: DragEvent): void {
    ev.preventDefault();
    const fromTopIdx = this.dragLayerFromTopIdx;
    this.dragLayerFromTopIdx = null;
    this.dragOverLayerTopIdx.set(null);
    if (fromTopIdx !== null && fromTopIdx !== toTopIdx) {
      this.store.reorderLayerByTopIndex(fromTopIdx, toTopIdx);
    }
  }

  onLayerDragEnd(): void {
    this.dragLayerFromTopIdx = null;
    this.dragOverLayerTopIdx.set(null);
  }

  // ---- Metadata Inspector ----

  toggleMetadataInspector(): void {
    this.metadataManualExpand.set(!this.metadataExpanded());
  }

  setPivotBottomCenter(): void {
    const proj = this.store.project();
    this.store.setProjectPivot({ x: Math.floor(proj.width / 2), y: proj.height });
  }

  setPivotCenter(): void {
    const proj = this.store.project();
    this.store.setProjectPivot({
      x: Math.floor(proj.width / 2),
      y: Math.floor(proj.height / 2),
    });
  }

  quickAddBox(kind: MetadataBoxKind): void {
    const proj = this.store.project();
    const w = Math.max(2, Math.floor(proj.width / 3));
    const h = Math.max(2, Math.floor(proj.height / 3));
    const x = Math.floor((proj.width - w) / 2);
    const y = Math.floor((proj.height - h) / 2);
    const count = this.frameBoxes().filter((b) => b.kind === kind).length + 1;
    this.store.addMetadataBox(kind, {
      name: `${kind === 'hitbox' ? 'Hitbox' : 'Hurtbox'}_${count}`,
      x,
      y,
      w,
      h,
    });
  }

  onBoxNameChange(box: MetadataBox, ev: Event): void {
    const name = (ev.target as HTMLInputElement).value.trim();
    if (name) {
      this.store.updateMetadataBox(box.kind, box.id, { name });
    }
  }

  quickAddSocket(): void {
    const proj = this.store.project();
    const count = this.frameSockets().length + 1;
    this.store.addSocket({
      name: `Socket_${count}`,
      x: Math.floor(proj.width / 2),
      y: Math.floor(proj.height / 2),
    });
  }

  onSocketNameChange(sock: MetadataSocket, ev: Event): void {
    const name = (ev.target as HTMLInputElement).value.trim();
    if (name) {
      this.store.updateSocket(sock.id, { name });
    }
  }

  quickAddNineSlice(): void {
    const proj = this.store.project();
    const inset = Math.max(1, Math.floor(Math.min(proj.width, proj.height) / 4));
    const count = this.projectSlices().length + 1;
    this.store.addNineSlice({
      name: `Slice_${count}`,
      x: 0,
      y: 0,
      w: proj.width,
      h: proj.height,
      left: inset,
      right: inset,
      top: inset,
      bottom: inset,
    });
  }

  onSliceNameChange(sl: NineSlice, ev: Event): void {
    const name = (ev.target as HTMLInputElement).value.trim();
    if (name) {
      this.store.updateNineSlice(sl.id, { name });
    }
  }

  // ---- Components & Global Library ----

  onRenameComponent(compId: string, ev: Event): void {
    this.store.renameComponent(compId, (ev.target as HTMLInputElement).value);
  }

  onComponentFolderChange(compId: string, ev: Event): void {
    const folder = (ev.target as HTMLInputElement).value.trim();
    this.store.updateComponentMeta(compId, { folder });
  }

  onComponentTagsChange(compId: string, ev: Event): void {
    const raw = (ev.target as HTMLInputElement).value;
    const tags = raw
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0);
    this.store.updateComponentMeta(compId, { tags });
  }

  async onSaveToGlobal(compId: string): Promise<void> {
    await this.store.saveComponentToGlobalLibrary(compId);
  }

  async onImportFromGlobal(globalId: string): Promise<void> {
    await this.store.importComponentFromGlobalLibrary(globalId);
    this.compSubTab.set('project');
  }

  selectInstanceOnCanvas(instId: string): void {
    this.store.selectedInstanceId.set(instId);
    this.store.activeTool.set('select');
  }

  // ---- References ----

  async onImportReference(): Promise<void> {
    const picked = await this.fileIo.pickReferenceImage();
    if (picked) {
      this.store.addReference(picked.name, picked.dataUrl, picked.width, picked.height);
      const refs = this.store.project().references;
      this.selectedRefId.set(refs[refs.length - 1]?.id ?? null);
    }
  }

  toggleFloatingReference(refId: string): void {
    if (this.store.floatingReferenceId() === refId) {
      this.store.floatingReferenceId.set(null);
    } else {
      this.store.floatingReferenceId.set(refId);
    }
  }

  adjustRefZoom(delta: number): void {
    this.refZoom.update((z) => Math.max(1, Math.min(8, z + delta)));
  }

  onRefOpacity(refId: string, ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.updateReference(refId, { opacity: val / 100 });
  }

  private drawReferencePreview(
    canvas: HTMLCanvasElement,
    ref: ReferenceItem,
    zoom: number
  ): void {
    const img = new Image();
    img.onload = () => {
      canvas.width = ref.width;
      canvas.height = ref.height;
      canvas.style.width = `${Math.min(480, ref.width * zoom)}px`;
      canvas.style.height = `${Math.min(480, ref.height * zoom)}px`;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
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
      this.store.statusMessage.set(`${hex}`);
    }
  }

  // ---- History ----

  formatHistoryTime(timestamp: number): string {
    try {
      const locale = this.i18n.language() === 'es' ? 'es-ES' : 'en-US';
      return new Date(timestamp).toLocaleTimeString(locale, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return '';
    }
  }
}
