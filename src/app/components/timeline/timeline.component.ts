import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18nService } from '../../core/i18n/i18n.service';
import { ComponentFrame, Layer, PlaybackMode } from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { hasNonEmptyPixels } from '../../core/utils/pixel-algorithms';
import { IconComponent } from '../icon/icon.component';

const LINK_GROUP_COLORS = [
  '#38bdf8',
  '#a78bfa',
  '#f472b6',
  '#fbbf24',
  '#34d399',
  '#fb7185',
];

function hashLinkColor(linkId: string): string {
  let hash = 0;
  for (let i = 0; i < linkId.length; i++) {
    hash = (hash * 31 + linkId.charCodeAt(i)) | 0;
  }
  return LINK_GROUP_COLORS[Math.abs(hash) % LINK_GROUP_COLORS.length];
}

@Component({
  selector: 'app-timeline',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="timeline-dock" [attr.aria-label]="i18n.t('timeline.title')">
      @if (editingComp(); as comp) {
        <!-- Dedicated Animated Component Mini-Timeline -->
        <header class="timeline-bar comp-bar">
          <div class="bar-group">
            <span class="comp-badge">
              <app-icon name="component" [size]="13" />
              <span>{{ i18n.t('timeline.componentTimeline', { name: comp.name }) }}</span>
            </span>
            <span class="fps-badge mono">
              {{
                i18n.t('timeline.frameCount', {
                  current: activeCompFrameIndex() + 1,
                  total: editingCompFrames().length
                })
              }}
            </span>
          </div>

          <div class="bar-sep"></div>

          <div class="bar-group">
            <label class="ms-field" [title]="i18n.t('timeline.duration')">
              <span>{{ i18n.t('timeline.duration') }}</span>
              <input
                type="number"
                min="20"
                max="5000"
                step="10"
                [ngModel]="activeCompFrame()?.durationMs ?? 120"
                (ngModelChange)="onCompDurationChange(comp.id, $event)"
              />
              <span class="unit">ms</span>
            </label>
            <span class="fps-badge mono">~{{ compCurrentFps() }} FPS</span>
          </div>

          <div class="bar-group right-group">
            <button
              type="button"
              class="t-chip accent"
              [title]="i18n.t('timeline.addComponentFrame')"
              (click)="store.addComponentFrame(comp.id, false)"
            >
              <app-icon name="plus" [size]="13" />
              <span>{{ i18n.t('menu.addFrame') }}</span>
            </button>
            <button
              type="button"
              class="t-chip"
              [title]="i18n.t('menu.duplicateFrame')"
              (click)="store.addComponentFrame(comp.id, true)"
            >
              <app-icon name="copy" [size]="13" />
              <span>{{ i18n.t('common.duplicate') }}</span>
            </button>
            <button
              type="button"
              class="t-btn danger"
              [title]="i18n.t('common.delete')"
              [disabled]="editingCompFrames().length <= 1"
              (click)="store.deleteComponentFrame(comp.id, activeCompFrameIndex())"
            >
              <app-icon name="trash" [size]="13" />
            </button>
            <div class="bar-sep"></div>
            <button
              type="button"
              class="t-chip active"
              (click)="store.exitComponentEditMode()"
            >
              <span>{{ i18n.t('canvas.exitComponentEdit') }}</span>
            </button>
          </div>
        </header>

        <div class="comp-frames-scroll studio-scroll">
          <div class="comp-frames-strip">
            @for (cFrame of editingCompFrames(); track cFrame.id; let idx = $index) {
              <button
                type="button"
                class="comp-frame-card"
                [class.active]="idx === activeCompFrameIndex()"
                (click)="store.selectComponentFrame(idx)"
              >
                <div class="comp-card-top">
                  <span class="mono comp-card-num">F{{ idx + 1 }}</span>
                  <span
                    class="cel-dot"
                    [class.filled]="compFrameHasPixels(cFrame)"
                    [class.empty]="!compFrameHasPixels(cFrame)"
                  ></span>
                </div>
                <div class="comp-card-ms mono">{{ cFrame.durationMs }} ms</div>
                @if (idx === 0) {
                  <span class="comp-base-tag">
                    {{ i18n.language() === 'es' ? 'Base' : 'Base' }}
                  </span>
                }
              </button>
            }
          </div>
        </div>
      } @else {
        <!-- Top Transport & Frame Tools Bar -->
        <header class="timeline-bar">
          <div class="bar-group">
            <button
              type="button"
              class="t-btn"
              [title]="i18n.language() === 'es' ? 'Primer fotograma' : 'First frame'"
              (click)="selectSingleFrame(0)"
            >
              <app-icon name="first" [size]="14" />
            </button>
            <button
              type="button"
              class="t-btn"
              [title]="i18n.language() === 'es' ? 'Fotograma anterior (,)' : 'Previous frame (,)'"
              (click)="store.stepFrame(-1)"
            >
              <app-icon name="prev" [size]="14" />
            </button>
            <button
              type="button"
              class="t-btn play-btn"
              [class.playing]="store.isPlaying()"
              [title]="i18n.t('menu.playPause') + ' (Enter)'"
              (click)="store.togglePlayback()"
            >
              <app-icon [name]="store.isPlaying() ? 'pause' : 'play'" [size]="14" />
            </button>
            <button
              type="button"
              class="t-btn"
              [title]="i18n.language() === 'es' ? 'Fotograma siguiente (.)' : 'Next frame (.)'"
              (click)="store.stepFrame(1)"
            >
              <app-icon name="next" [size]="14" />
            </button>
            <button
              type="button"
              class="t-btn"
              [title]="i18n.language() === 'es' ? 'Último fotograma' : 'Last frame'"
              (click)="selectSingleFrame(store.project().frames.length - 1)"
            >
              <app-icon name="last" [size]="14" />
            </button>

            <select
              class="mode-select"
              [attr.aria-label]="i18n.t('menu.animation')"
              [ngModel]="store.playbackMode()"
              (ngModelChange)="onPlaybackMode($event)"
            >
              <option value="forward">{{ i18n.t('timeline.playbackForward') }} →</option>
              <option value="pingpong">{{ i18n.t('timeline.playbackPingPong') }} ↔</option>
              <option value="reverse">{{ i18n.t('timeline.playbackReverse') }} ←</option>
            </select>
          </div>

          <div class="bar-sep"></div>

          <div class="bar-group">
            <label class="ms-field" [title]="i18n.t('timeline.duration')">
              <span>{{ i18n.t('timeline.duration') }}</span>
              <input
                type="number"
                min="20"
                max="5000"
                step="10"
                [ngModel]="store.activeFrame().durationMs"
                (ngModelChange)="onDurationChange($event)"
              />
              <span class="unit">ms</span>
            </label>
            <span class="fps-badge mono">~{{ currentFps() }} FPS</span>
            <button
              type="button"
              class="t-chip"
              [title]="i18n.t('timeline.applyAll')"
              (click)="store.applyDurationToAllFrames(store.activeFrame().durationMs)"
            >
              {{ i18n.t('timeline.applyAll') }}
            </button>
          </div>

          <div class="bar-sep"></div>

          <div class="bar-group">
            <button
              type="button"
              class="t-chip"
              [class.active]="store.onionSkin().enabled"
              [title]="i18n.t('timeline.onionSkin')"
              (click)="toggleOnion()"
            >
              <app-icon name="onion" [size]="13" />
              <span>{{ i18n.t('timeline.onionSkin') }}</span>
            </button>
            @if (store.onionSkin().enabled) {
              <div
                class="onion-mini"
                role="group"
                [attr.aria-label]="i18n.t('timeline.onionSkin')"
              >
                <span aria-hidden="true">-</span>
                <input
                  type="number"
                  min="0"
                  max="5"
                  [attr.aria-label]="i18n.t('timeline.onionPrev')"
                  [title]="i18n.t('timeline.onionPrev')"
                  [ngModel]="store.onionSkin().prevFrames"
                  (ngModelChange)="updateOnionPrev($event)"
                />
                <span aria-hidden="true">/+</span>
                <input
                  type="number"
                  min="0"
                  max="5"
                  [attr.aria-label]="i18n.t('timeline.onionNext')"
                  [title]="i18n.t('timeline.onionNext')"
                  [ngModel]="store.onionSkin().nextFrames"
                  (ngModelChange)="updateOnionNext($event)"
                />
                <input
                  type="range"
                  class="onion-opacity"
                  min="15"
                  max="85"
                  [attr.aria-label]="i18n.t('timeline.onionOpacity')"
                  [title]="i18n.t('timeline.onionOpacity')"
                  [ngModel]="onionOpacityPercent()"
                  (ngModelChange)="updateOnionOpacity($event)"
                />
                <button
                  type="button"
                  class="onion-sub-btn"
                  [class.active]="store.onionSkin().inFront"
                  (click)="toggleOnionInFront()"
                >
                  {{
                    store.onionSkin().inFront
                      ? i18n.language() === 'es'
                        ? 'Encima'
                        : 'Front'
                      : i18n.language() === 'es'
                        ? 'Detrás'
                        : 'Behind'
                  }}
                </button>
                <button
                  type="button"
                  class="onion-sub-btn"
                  [class.active]="store.onionSkin().loop"
                  [title]="i18n.t('timeline.onionLoop')"
                  (click)="toggleOnionLoop()"
                >
                  {{ i18n.t('timeline.onionLoop') }}
                </button>
              </div>
            }
          </div>

          <div class="bar-group right-group">
            <button
              type="button"
              class="t-chip"
              [class.active]="showBatchBar() || hasMultiRange()"
              [title]="i18n.t('timeline.batchActions')"
              (click)="toggleBatchBar()"
            >
              <app-icon name="link" [size]="13" />
              <span>{{ i18n.t('timeline.batchActions') }}</span>
              @if (hasMultiRange()) {
                <span class="range-pill mono">
                  F{{ selectedRange().from + 1 }}–{{ selectedRange().to + 1 }}
                </span>
              }
            </button>
            <button
              type="button"
              class="t-chip accent"
              [title]="i18n.t('menu.addFrame')"
              (click)="store.addFrame(false)"
            >
              <app-icon name="plus" [size]="13" />
              <span>{{ i18n.t('menu.addFrame') }}</span>
            </button>
            <button
              type="button"
              class="t-chip"
              [title]="i18n.t('menu.duplicateFrame')"
              (click)="store.addFrame(true)"
            >
              <app-icon name="copy" [size]="13" />
              <span>{{ i18n.t('common.duplicate') }}</span>
            </button>
            <button
              type="button"
              class="t-btn"
              [title]="i18n.language() === 'es' ? 'Mover fotograma a la izquierda' : 'Move frame left'"
              [disabled]="store.activeFrameIndex() === 0"
              (click)="store.moveFrame(store.activeFrameIndex(), 'left')"
            >
              ←
            </button>
            <button
              type="button"
              class="t-btn"
              [title]="i18n.language() === 'es' ? 'Mover fotograma a la derecha' : 'Move frame right'"
              [disabled]="store.activeFrameIndex() >= store.project().frames.length - 1"
              (click)="store.moveFrame(store.activeFrameIndex(), 'right')"
            >
              →
            </button>
            <button
              type="button"
              class="t-btn danger"
              [title]="i18n.t('common.delete')"
              [disabled]="store.project().frames.length <= 1"
              (click)="store.deleteFrame(store.activeFrameIndex())"
            >
              <app-icon name="trash" [size]="13" />
            </button>
            <button
              type="button"
              class="t-chip"
              [class.active]="showTagCreator()"
              [title]="i18n.t('timeline.addTag')"
              (click)="toggleTagCreator()"
            >
              <app-icon name="tag" [size]="13" />
              <span>+ {{ i18n.t('timeline.tags') }}</span>
            </button>
          </div>
        </header>

        <!-- Batch Actions & Linked Cels Bar -->
        @if (showBatchBar() || hasMultiRange()) {
          <div class="batch-strip">
            <span class="batch-range mono">
              F{{ selectedRange().from + 1 }}–F{{ selectedRange().to + 1 }}
            </span>
            @if (!hasMultiRange()) {
              <span class="batch-hint">
                {{
                  i18n.language() === 'es'
                    ? 'Shift+clic en encabezados para rango'
                    : 'Shift+click frame headers for range'
                }}
              </span>
            }

            <div class="bar-sep"></div>

            <button
              type="button"
              class="t-chip"
              [disabled]="!hasMultiRange()"
              [title]="i18n.t('timeline.linkSelected')"
              (click)="linkSelectedRange()"
            >
              <app-icon name="link" [size]="12" />
              <span>{{ i18n.t('timeline.linkSelected') }}</span>
            </button>
            <button
              type="button"
              class="t-chip"
              [disabled]="!activeCelIsLinked()"
              [title]="i18n.t('timeline.unlink')"
              (click)="unlinkActiveCel()"
            >
              <app-icon name="unlink" [size]="12" />
              <span>{{ i18n.t('timeline.unlink') }}</span>
            </button>

            <div class="bar-sep"></div>

            <button
              type="button"
              class="t-chip"
              [disabled]="!hasMultiRange()"
              [title]="i18n.t('timeline.reverseRange')"
              (click)="reverseSelectedRange()"
            >
              <app-icon name="reverse" [size]="12" />
              <span>{{ i18n.t('timeline.reverseRange') }}</span>
            </button>

            <div class="scale-group" [title]="i18n.t('timeline.scaleTiming')">
              <span class="scale-label">{{ i18n.t('timeline.scaleTiming') }}:</span>
              <button type="button" class="t-mini-btn mono" (click)="scaleSelectedTiming(0.5)">
                0.5×
              </button>
              <button type="button" class="t-mini-btn mono" (click)="scaleSelectedTiming(1.5)">
                1.5×
              </button>
              <button type="button" class="t-mini-btn mono" (click)="scaleSelectedTiming(2)">
                2×
              </button>
            </div>

            <button
              type="button"
              class="t-chip"
              [title]="i18n.t('timeline.duplicateRange')"
              (click)="duplicateSelectedRange()"
            >
              <app-icon name="copy" [size]="12" />
              <span>{{ i18n.t('timeline.duplicateRange') }}</span>
            </button>
            <button
              type="button"
              class="t-chip danger-chip"
              [title]="i18n.t('timeline.clearRange')"
              (click)="clearSelectedRange()"
            >
              <app-icon name="trash" [size]="12" />
              <span>{{ i18n.t('timeline.clearRange') }}</span>
            </button>

            @if (hasMultiRange()) {
              <button
                type="button"
                class="t-mini-btn clear-range-btn"
                [title]="i18n.t('common.clear')"
                (click)="clearFrameRange()"
              >
                <app-icon name="close" [size]="11" />
              </button>
            }
          </div>
        }

        <!-- Optional inline Animation Tag Creator -->
        @if (showTagCreator()) {
          <div class="tag-creator">
            <input
              type="text"
              [placeholder]="i18n.language() === 'es' ? 'Nombre (ej. Attack)' : 'Name (e.g. Attack)'"
              [(ngModel)]="newTagName"
              class="tag-input"
            />
            <label class="tag-range">
              <span>{{ i18n.language() === 'es' ? 'Desde F' : 'From F' }}</span>
              <input
                type="number"
                min="1"
                [max]="store.project().frames.length"
                [(ngModel)]="newTagFrom"
              />
            </label>
            <label class="tag-range">
              <span>{{ i18n.language() === 'es' ? 'Hasta F' : 'To F' }}</span>
              <input
                type="number"
                min="1"
                [max]="store.project().frames.length"
                [(ngModel)]="newTagTo"
              />
            </label>
            <input
              type="color"
              [(ngModel)]="newTagColor"
              class="tag-color"
              [attr.aria-label]="i18n.t('timeline.tags')"
            />
            <button type="button" class="t-chip accent" (click)="createTag()">
              {{ i18n.t('common.create') }}
            </button>
            <button type="button" class="t-chip" (click)="showTagCreator.set(false)">
              {{ i18n.t('common.cancel') }}
            </button>
          </div>
        }

        <!-- Animation Tags Strip -->
        @if (store.project().tags.length > 0) {
          <div class="tags-strip">
            <span class="tags-label">{{ i18n.t('timeline.tags') }}:</span>
            <button
              type="button"
              class="tag-pill"
              [class.selected]="store.activeTagId() === null"
              (click)="store.toggleActiveTag(null)"
            >
              {{ i18n.t('common.all') }} (1–{{ store.project().frames.length }})
            </button>
            @for (tag of store.project().tags; track tag.id) {
              <div
                class="tag-pill"
                [class.selected]="store.activeTagId() === tag.id"
                [style.--tag-color]="tag.color"
              >
                <button
                  type="button"
                  class="tag-pill-main"
                  (click)="store.toggleActiveTag(tag.id)"
                >
                  <span class="dot"></span>
                  <span>{{ tag.name }}</span>
                  <span class="mono range">{{ tag.fromFrame + 1 }}–{{ tag.toFrame + 1 }}</span>
                </button>
                <button
                  type="button"
                  class="tag-del"
                  [title]="i18n.t('common.delete')"
                  [attr.aria-label]="i18n.t('common.delete')"
                  (click)="store.deleteTag(tag.id)"
                >
                  ×
                </button>
              </div>
            }
          </div>
        }

        <!-- Matrix: Layers (rows) x Frames (columns) -->
        <div class="matrix-scroll studio-scroll">
          <table class="cel-matrix" role="grid">
            <thead>
              <tr>
                <th class="layer-col-header" [title]="i18n.t('timeline.dragHint')">
                  {{ i18n.t('layers.title') }} / {{ i18n.t('timeline.frames') }}
                </th>
                @for (frame of frames(); track frame.id; let fIdx = $index) {
                  <th
                    class="frame-col-header"
                    draggable="true"
                    [class.active-frame]="fIdx === store.activeFrameIndex()"
                    [class.in-tag]="isFrameInActiveTag(fIdx)"
                    [class.in-range]="isFrameInSelectedRange(fIdx)"
                    [class.dragging]="dragFrameIndex() === fIdx"
                    [class.drop-target]="dropTargetFrameIndex() === fIdx && dragFrameIndex() !== fIdx"
                    [title]="frameHeaderTooltip(fIdx)"
                    (click)="onFrameHeaderClick($event, fIdx)"
                    (dragstart)="onFrameDragStart($event, fIdx)"
                    (dragover)="onFrameDragOver($event, fIdx)"
                    (dragleave)="onFrameDragLeave(fIdx)"
                    (drop)="onFrameDrop($event, fIdx)"
                    (dragend)="onFrameDragEnd()"
                  >
                    <div class="frame-num mono">{{ fIdx + 1 }}</div>
                    <div class="frame-ms mono">{{ frame.durationMs }}</div>
                  </th>
                }
              </tr>
            </thead>
            <tbody>
              @for (layer of store.layersTopFirst(); track layer.id) {
                <tr [class.active-layer-row]="layer.id === store.activeLayerId()">
                  <td class="layer-cell" (click)="store.selectLayer(layer.id)">
                    <button
                      type="button"
                      class="row-eye"
                      [class.dimmed]="!layer.visible"
                      [title]="i18n.t('layers.visibility')"
                      (click)="$event.stopPropagation(); store.updateLayer(layer.id, { visible: !layer.visible })"
                    >
                      <app-icon [name]="layer.visible ? 'eye' : 'eyeOff'" [size]="12" />
                    </button>
                    @if (layer.type === 'group') {
                      <app-icon name="folder" [size]="12" class="layer-kind-icon" />
                    } @else if (layer.type === 'metadata') {
                      <app-icon name="collision" [size]="12" class="layer-kind-icon meta" />
                    }
                    <span class="layer-name" [class.dimmed]="!layer.visible">{{ layer.name }}</span>
                  </td>

                  @for (frame of frames(); track frame.id; let fIdx = $index) {
                    @let linkId = celLinkId(fIdx, layer.id);
                    <td
                      class="cel-cell"
                      [class.active-frame]="fIdx === store.activeFrameIndex()"
                      [class.in-range]="isFrameInSelectedRange(fIdx)"
                      [class.active-cel]="fIdx === store.activeFrameIndex() && layer.id === store.activeLayerId()"
                      [class.linked-cel]="!!linkId"
                      [style.--link-color]="linkId ? celLinkColor(linkId) : null"
                      [title]="celTooltip(layer, fIdx, linkId)"
                      (click)="selectCel($event, fIdx, layer.id)"
                      (contextmenu)="onCelContextMenu($event, fIdx, layer.id)"
                    >
                      <div class="cel-indicators">
                        @if (celHasPixels(fIdx, layer.id)) {
                          <span class="cel-dot filled"></span>
                        } @else {
                          <span class="cel-dot empty"></span>
                        }
                        @if (linkId) {
                          <span class="cel-link-badge" [title]="i18n.t('timeline.linkedCels')">
                            <app-icon name="link" [size]="10" />
                          </span>
                        }
                        @if (celHasInstances(fIdx, layer.id)) {
                          <span class="cel-comp" [title]="i18n.t('components.title')">◆</span>
                        }
                      </div>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: [`
    :host {
      display: flex;
      flex-direction: column;
      flex-shrink: 0;
    }

    .timeline-dock {
      height: var(--timeline-height, 228px);
      background: var(--bg-panel);
      border-top: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      min-height: 150px;
      z-index: 6;
    }

    .timeline-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-bottom: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      overflow-x: auto;
      flex-shrink: 0;
    }

    .comp-bar {
      background: linear-gradient(90deg, rgba(99, 102, 241, 0.16), var(--bg-surface) 55%);
    }

    .comp-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 9px;
      border-radius: var(--radius-sm);
      background: rgba(99, 102, 241, 0.22);
      border: 1px solid rgba(129, 140, 248, 0.45);
      color: #c7d2fe;
      font-size: 11.5px;
      font-weight: 600;
    }

    .comp-frames-scroll {
      flex: 1;
      overflow: auto;
      padding: 12px 14px;
    }

    .comp-frames-strip {
      display: flex;
      align-items: stretch;
      gap: 10px;
      min-height: 84px;
    }

    .comp-frame-card {
      position: relative;
      min-width: 92px;
      padding: 10px 12px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-secondary);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
      text-align: left;
    }

    .comp-frame-card:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .comp-frame-card.active {
      border-color: var(--accent);
      background: var(--accent-dim);
      color: var(--text-primary);
      box-shadow: inset 0 0 0 1px var(--accent);
    }

    .comp-card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .comp-card-num {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-primary);
    }

    .comp-card-ms {
      font-size: 11px;
      color: var(--text-muted);
    }

    .comp-base-tag {
      align-self: flex-start;
      font-size: 9.5px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--info-dim);
      color: var(--info);
      border: 1px solid var(--info-border);
    }

    .bar-group {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    .right-group {
      margin-left: auto;
    }

    .bar-sep {
      width: 1px;
      height: 18px;
      background: var(--border-strong);
      flex-shrink: 0;
    }

    .t-btn {
      height: 26px;
      min-width: 26px;
      padding: 0 5px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-panel);
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
    }

    .t-btn:hover:not(:disabled) {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .t-btn:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }

    .t-btn.play-btn {
      background: var(--accent-dim);
      border-color: var(--accent);
      color: var(--accent);
      min-width: 32px;
    }

    .t-btn.play-btn.playing {
      background: var(--accent);
      color: var(--accent-text);
    }

    .t-btn.danger:hover:not(:disabled) {
      border-color: var(--danger);
      color: var(--danger);
      background: var(--danger-dim);
    }

    .t-chip {
      height: 26px;
      padding: 0 8px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-panel);
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      white-space: nowrap;
    }

    .t-chip:hover:not(:disabled) {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .t-chip:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }

    .t-chip.active {
      background: var(--accent-dim);
      border-color: var(--accent);
      color: var(--accent);
    }

    .t-chip.accent {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-text);
      font-weight: 600;
    }

    .t-chip.danger-chip:hover:not(:disabled) {
      border-color: var(--danger);
      color: var(--danger);
      background: var(--danger-dim);
    }

    .range-pill {
      font-size: 10px;
      padding: 1px 4px;
      border-radius: 3px;
      background: var(--bg-app);
      color: var(--accent-hover);
    }

    .batch-strip {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-bottom: 1px solid var(--border-subtle);
      background: rgba(56, 189, 248, 0.08);
      overflow-x: auto;
      flex-shrink: 0;
    }

    .batch-range {
      font-size: 11px;
      font-weight: 600;
      color: var(--info);
      padding: 2px 6px;
      border-radius: 4px;
      background: var(--info-dim);
      border: 1px solid var(--info-border);
      white-space: nowrap;
    }

    .batch-hint {
      font-size: 11px;
      color: var(--text-muted);
      white-space: nowrap;
    }

    .scale-group {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      flex-shrink: 0;
    }

    .scale-label {
      font-size: 11px;
      color: var(--text-secondary);
      margin-right: 2px;
      white-space: nowrap;
    }

    .t-mini-btn {
      height: 24px;
      padding: 0 6px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-panel);
      color: var(--text-secondary);
      font-size: 10.5px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .t-mini-btn:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .clear-range-btn {
      margin-left: auto;
    }

    .mode-select {
      height: 26px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-sm);
      font-size: 11px;
      padding: 0 6px;
      color: var(--text-primary);
    }

    .ms-field {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      color: var(--text-secondary);
    }

    .ms-field input {
      width: 56px;
      height: 26px;
      padding: 0 5px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-sm);
      font-family: var(--font-mono);
      font-size: 11px;
    }

    .fps-badge {
      font-size: 10px;
      color: var(--text-muted);
      padding: 2px 5px;
      background: var(--bg-panel);
      border-radius: var(--radius-sm);
      white-space: nowrap;
    }

    .onion-mini {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      color: var(--text-secondary);
    }

    .onion-mini input[type='number'] {
      width: 34px;
      height: 24px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      border-radius: 4px;
      text-align: center;
      font-family: var(--font-mono);
      font-size: 11px;
    }

    .onion-opacity {
      inline-size: 52px;
      margin: 0 2px;
    }

    .onion-sub-btn {
      height: 24px;
      padding: 0 7px;
      border-radius: 4px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 11px;
      line-height: 1;
      white-space: nowrap;
    }

    .onion-sub-btn.active {
      border-color: var(--accent-border);
      background: var(--accent-dim);
      color: var(--accent-hover);
    }

    .tag-creator {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      background: rgba(56, 217, 169, 0.08);
      border-bottom: 1px solid var(--border-subtle);
      flex-shrink: 0;
    }

    .tag-input {
      height: 26px;
      width: 150px;
      padding: 0 8px;
      background: var(--bg-input);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      font-size: 12px;
    }

    .tag-range {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      color: var(--text-secondary);
    }

    .tag-range input {
      width: 46px;
      height: 26px;
      padding: 0 5px;
      background: var(--bg-input);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      font-family: var(--font-mono);
      font-size: 11px;
    }

    .tag-color {
      width: 28px;
      height: 26px;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: transparent;
      padding: 1px;
    }

    .tags-strip {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-bottom: 1px solid var(--border-subtle);
      background: rgba(15, 17, 23, 0.45);
      overflow-x: auto;
      flex-shrink: 0;
    }

    .tags-label {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }

    .tag-pill {
      display: inline-flex;
      align-items: center;
      border-radius: 999px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      font-size: 11px;
      color: var(--text-secondary);
      padding: 2px 8px;
      gap: 4px;
    }

    .tag-pill.selected {
      border-color: var(--tag-color, var(--accent));
      color: var(--text-primary);
      background: var(--bg-surface-active);
    }

    .tag-pill-main {
      background: transparent;
      border: none;
      padding: 0;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
    }

    .tag-pill .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--tag-color, var(--accent));
    }

    .tag-pill .range {
      font-size: 10px;
      opacity: 0.7;
    }

    .tag-del {
      border: none;
      background: transparent;
      color: var(--text-muted);
      padding: 0 2px;
      font-size: 13px;
      line-height: 1;
    }

    .tag-del:hover {
      color: var(--danger);
    }

    .matrix-scroll {
      flex: 1;
      overflow: auto;
    }

    .cel-matrix {
      border-collapse: separate;
      border-spacing: 0;
      width: max-content;
    }

    .layer-col-header {
      position: sticky;
      left: 0;
      top: 0;
      z-index: 4;
      width: 174px;
      min-width: 174px;
      text-align: left;
      padding: 5px 10px;
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted);
      background: var(--bg-panel);
      border-right: 1px solid var(--border-strong);
      border-bottom: 1px solid var(--border-subtle);
    }

    .frame-col-header {
      position: sticky;
      top: 0;
      z-index: 2;
      width: 46px;
      min-width: 46px;
      padding: 3px 4px;
      background: var(--bg-panel);
      border-right: 1px solid var(--border-subtle);
      border-bottom: 1px solid var(--border-subtle);
      cursor: grab;
      text-align: center;
      user-select: none;
    }

    .frame-col-header:active {
      cursor: grabbing;
    }

    .frame-col-header:hover {
      background: var(--bg-surface-hover);
    }

    .frame-col-header.in-tag {
      border-top: 2px solid var(--accent);
    }

    .frame-col-header.in-range {
      background: var(--info-dim);
      box-shadow: inset 0 -2px 0 var(--info);
    }

    .frame-col-header.active-frame {
      background: var(--accent-dim);
      color: var(--accent);
    }

    .frame-col-header.dragging {
      opacity: 0.4;
    }

    .frame-col-header.drop-target {
      box-shadow: inset 2px 0 0 var(--accent), inset 0 0 0 1px var(--accent);
      background: rgba(56, 217, 169, 0.22);
    }

    .frame-num {
      font-size: 11px;
      font-weight: 600;
      line-height: 1.1;
    }

    .frame-ms {
      font-size: 9px;
      color: var(--text-muted);
    }

    .layer-cell {
      position: sticky;
      left: 0;
      z-index: 3;
      width: 174px;
      min-width: 174px;
      padding: 5px 8px;
      background: var(--bg-panel);
      border-right: 1px solid var(--border-strong);
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
    }

    .active-layer-row .layer-cell {
      background: var(--bg-surface-active);
      color: var(--text-primary);
    }

    .layer-kind-icon {
      color: var(--text-muted);
      flex-shrink: 0;
    }

    .layer-kind-icon.meta {
      color: var(--amber);
    }

    .row-eye {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      padding: 2px;
      display: inline-flex;
      flex-shrink: 0;
    }

    .row-eye.dimmed,
    .layer-name.dimmed {
      opacity: 0.4;
    }

    .layer-name {
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .cel-cell {
      width: 46px;
      min-width: 46px;
      height: 28px;
      text-align: center;
      border-right: 1px solid var(--border-subtle);
      border-bottom: 1px solid var(--border-subtle);
      cursor: pointer;
      background: rgba(15, 17, 23, 0.3);
    }

    .cel-cell:hover {
      background: var(--bg-surface-hover);
    }

    .cel-cell.in-range {
      background: rgba(56, 189, 248, 0.08);
    }

    .cel-cell.active-frame {
      background: rgba(56, 217, 169, 0.07);
    }

    .cel-cell.linked-cel {
      box-shadow: inset 0 -2px 0 var(--link-color, var(--info));
    }

    .cel-cell.active-cel {
      background: var(--accent-dim);
      box-shadow: inset 0 0 0 1.5px var(--accent);
    }

    .cel-indicators {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 3px;
    }

    .cel-dot {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }

    .cel-dot.filled {
      background: var(--text-primary);
    }

    .cel-dot.empty {
      border: 1.5px solid var(--border-strong);
    }

    .cel-link-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--link-color, var(--info));
      line-height: 1;
    }

    .cel-comp {
      font-size: 9px;
      color: var(--amber);
      line-height: 1;
    }

    .mono {
      font-family: var(--font-mono);
    }
  `],
})
export class TimelineComponent {
  readonly store = inject(EditorStoreService);
  readonly i18n = inject(I18nService);

  readonly showTagCreator = signal(false);
  readonly showBatchBar = signal(false);
  readonly rangeAnchor = signal<number | null>(null);
  readonly rangeEnd = signal<number | null>(null);
  readonly dragFrameIndex = signal<number | null>(null);
  readonly dropTargetFrameIndex = signal<number | null>(null);

  newTagName = 'Run';
  newTagFrom = 1;
  newTagTo = 4;
  newTagColor = '#5c9dff';

  readonly frames = computed(() => {
    this.store.revision();
    return this.store.project().frames;
  });

  readonly editingComp = computed(() => {
    this.store.revision();
    return this.store.editingComponent();
  });

  readonly editingCompFrames = computed<ComponentFrame[]>(() => {
    const comp = this.editingComp();
    if (!comp) return [];
    if (comp.frames && comp.frames.length > 0) return comp.frames;
    return [{ id: `${comp.id}_f0`, durationMs: 120, pixels: comp.pixels }];
  });

  readonly activeCompFrameIndex = computed(() => {
    const len = this.editingCompFrames().length;
    if (len === 0) return 0;
    return Math.max(0, Math.min(this.store.editingComponentFrameIndex(), len - 1));
  });

  readonly activeCompFrame = computed<ComponentFrame | null>(() => {
    const list = this.editingCompFrames();
    return list[this.activeCompFrameIndex()] ?? null;
  });

  readonly compCurrentFps = computed(() => {
    const ms = this.activeCompFrame()?.durationMs ?? 120;
    return Math.round((1000 / Math.max(1, ms)) * 10) / 10;
  });

  readonly currentFps = computed(() => {
    this.store.revision();
    const ms = this.store.activeFrame()?.durationMs ?? 120;
    return Math.round((1000 / Math.max(1, ms)) * 10) / 10;
  });

  readonly onionOpacityPercent = computed(() =>
    Math.round(this.store.onionSkin().opacity * 100)
  );

  readonly selectedRange = computed(() => {
    const total = this.frames().length;
    const maxIdx = Math.max(0, total - 1);
    const active = Math.max(0, Math.min(this.store.activeFrameIndex(), maxIdx));
    const anchor = this.rangeAnchor();
    const end = this.rangeEnd();
    if (anchor === null || end === null) {
      return { from: active, to: active };
    }
    const clampedAnchor = Math.max(0, Math.min(anchor, maxIdx));
    const clampedEnd = Math.max(0, Math.min(end, maxIdx));
    return {
      from: Math.min(clampedAnchor, clampedEnd),
      to: Math.max(clampedAnchor, clampedEnd),
    };
  });

  readonly hasMultiRange = computed(() => this.selectedRange().to > this.selectedRange().from);

  readonly activeCelIsLinked = computed(() => {
    this.store.revision();
    const frame = this.store.activeFrame();
    const layerId = this.store.activeLayerId();
    return Boolean(frame?.celLinks?.[layerId]);
  });

  onPlaybackMode(mode: PlaybackMode): void {
    this.store.playbackMode.set(mode);
  }

  onDurationChange(val: number): void {
    const num = Number(val);
    if (!Number.isNaN(num)) {
      this.store.setFrameDuration(this.store.activeFrameIndex(), num);
    }
  }

  onCompDurationChange(compId: string, val: number): void {
    const num = Number(val);
    if (!Number.isNaN(num)) {
      this.store.setComponentFrameDuration(compId, this.activeCompFrameIndex(), num);
    }
  }

  compFrameHasPixels(frame: ComponentFrame): boolean {
    return hasNonEmptyPixels(frame.pixels);
  }

  toggleOnion(): void {
    this.store.toggleOnionSkin();
  }

  updateOnionPrev(v: number): void {
    this.store.onionSkin.update((o) => ({
      ...o,
      prevFrames: Math.max(0, Math.min(5, Number(v) || 0)),
    }));
  }

  updateOnionNext(v: number): void {
    this.store.onionSkin.update((o) => ({
      ...o,
      nextFrames: Math.max(0, Math.min(5, Number(v) || 0)),
    }));
  }

  updateOnionOpacity(percent: number): void {
    const clamped = Math.max(15, Math.min(85, Number(percent) || 45));
    this.store.onionSkin.update((o) => ({ ...o, opacity: clamped / 100 }));
  }

  toggleOnionInFront(): void {
    this.store.onionSkin.update((o) => ({ ...o, inFront: !o.inFront }));
  }

  toggleOnionLoop(): void {
    this.store.onionSkin.update((o) => ({ ...o, loop: !o.loop }));
  }

  toggleBatchBar(): void {
    this.showBatchBar.update((v) => !v);
  }

  toggleTagCreator(): void {
    const open = !this.showTagCreator();
    if (open) {
      const range = this.selectedRange();
      this.newTagFrom = range.from + 1;
      this.newTagTo = this.hasMultiRange()
        ? range.to + 1
        : Math.min(this.store.project().frames.length, range.from + 3);
    }
    this.showTagCreator.set(open);
  }

  createTag(): void {
    this.store.addTag(this.newTagName, this.newTagFrom - 1, this.newTagTo - 1, this.newTagColor);
    this.showTagCreator.set(false);
  }

  selectSingleFrame(fIdx: number): void {
    this.rangeAnchor.set(fIdx);
    this.rangeEnd.set(fIdx);
    this.store.selectFrame(fIdx);
  }

  onFrameHeaderClick(ev: MouseEvent, fIdx: number): void {
    if (ev.shiftKey) {
      const anchor = this.rangeAnchor() ?? this.store.activeFrameIndex();
      this.rangeAnchor.set(anchor);
      this.rangeEnd.set(fIdx);
      this.store.selectFrame(fIdx);
      return;
    }
    this.selectSingleFrame(fIdx);
  }

  clearFrameRange(): void {
    const active = this.store.activeFrameIndex();
    this.rangeAnchor.set(active);
    this.rangeEnd.set(active);
  }

  isFrameInSelectedRange(fIdx: number): boolean {
    if (!this.hasMultiRange()) return false;
    const range = this.selectedRange();
    return fIdx >= range.from && fIdx <= range.to;
  }

  linkSelectedRange(): void {
    const range = this.selectedRange();
    if (range.to <= range.from) return;
    const indices: number[] = [];
    for (let i = range.from; i <= range.to; i++) {
      indices.push(i);
    }
    this.store.linkCels(this.store.activeLayerId(), indices);
  }

  unlinkActiveCel(): void {
    this.store.unlinkCel(this.store.activeLayerId(), this.store.activeFrameIndex());
  }

  reverseSelectedRange(): void {
    const range = this.selectedRange();
    if (range.to <= range.from) return;
    this.store.reverseFrameRange(range.from, range.to);
  }

  scaleSelectedTiming(factor: number): void {
    const range = this.selectedRange();
    this.store.scaleFrameDurations(range.from, range.to, factor);
  }

  duplicateSelectedRange(): void {
    const range = this.selectedRange();
    this.store.duplicateFrameRange(range.from, range.to);
  }

  clearSelectedRange(): void {
    const range = this.selectedRange();
    this.store.clearCelRange(this.store.activeLayerId(), range.from, range.to);
  }

  onFrameDragStart(ev: DragEvent, fIdx: number): void {
    this.dragFrameIndex.set(fIdx);
    this.dropTargetFrameIndex.set(fIdx);
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', String(fIdx));
    }
  }

  onFrameDragOver(ev: DragEvent, fIdx: number): void {
    if (this.dragFrameIndex() === null) return;
    ev.preventDefault();
    if (ev.dataTransfer) {
      ev.dataTransfer.dropEffect = 'move';
    }
    this.dropTargetFrameIndex.set(fIdx);
  }

  onFrameDragLeave(fIdx: number): void {
    if (this.dropTargetFrameIndex() === fIdx) {
      this.dropTargetFrameIndex.set(null);
    }
  }

  onFrameDrop(ev: DragEvent, toIdx: number): void {
    ev.preventDefault();
    const fromIdx = this.dragFrameIndex();
    this.dragFrameIndex.set(null);
    this.dropTargetFrameIndex.set(null);
    if (fromIdx === null || fromIdx === toIdx) return;
    this.store.reorderFrame(fromIdx, toIdx);
    this.rangeAnchor.set(toIdx);
    this.rangeEnd.set(toIdx);
  }

  onFrameDragEnd(): void {
    this.dragFrameIndex.set(null);
    this.dropTargetFrameIndex.set(null);
  }

  isFrameInActiveTag(fIdx: number): boolean {
    const tag = this.store.activeTag();
    return !!tag && fIdx >= tag.fromFrame && fIdx <= tag.toFrame;
  }

  selectCel(ev: MouseEvent, frameIndex: number, layerId: string): void {
    if (ev.shiftKey) {
      const anchor = this.rangeAnchor() ?? this.store.activeFrameIndex();
      this.rangeAnchor.set(anchor);
      this.rangeEnd.set(frameIndex);
    } else {
      this.rangeAnchor.set(frameIndex);
      this.rangeEnd.set(frameIndex);
    }
    this.store.selectFrame(frameIndex);
    this.store.selectLayer(layerId);
  }

  onCelContextMenu(ev: MouseEvent, frameIndex: number, layerId: string): void {
    ev.preventDefault();
    this.store.clearCel(frameIndex, layerId);
  }

  celHasPixels(frameIndex: number, layerId: string): boolean {
    this.store.revision();
    const frame = this.store.project().frames[frameIndex];
    return hasNonEmptyPixels(frame?.cels[layerId]);
  }

  celHasInstances(frameIndex: number, layerId: string): boolean {
    this.store.revision();
    const frame = this.store.project().frames[frameIndex];
    return !!frame?.instances.some((i) => i.layerId === layerId);
  }

  celLinkId(frameIndex: number, layerId: string): string | null {
    this.store.revision();
    const frame = this.store.project().frames[frameIndex];
    return frame?.celLinks?.[layerId] ?? null;
  }

  celLinkColor(linkId: string): string {
    return hashLinkColor(linkId);
  }

  frameHeaderTooltip(fIdx: number): string {
    const dragHint = this.i18n.t('timeline.dragHint');
    return this.i18n.language() === 'es'
      ? `Fotograma ${fIdx + 1} · ${dragHint} · Shift+clic para seleccionar rango`
      : `Frame ${fIdx + 1} · ${dragHint} · Shift+click to select range`;
  }

  celTooltip(layer: Layer, fIdx: number, linkId: string | null): string {
    if (this.i18n.language() === 'es') {
      const linked = linkId ? ' · Celda enlazada' : '';
      return `Capa ${layer.name} · Fotograma ${fIdx + 1}${linked} (clic derecho para limpiar)`;
    }
    const linked = linkId ? ' · Linked cel' : '';
    return `Layer ${layer.name} · Frame ${fIdx + 1}${linked} (right-click to clear)`;
  }
}
