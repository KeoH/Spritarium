import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  ANIMATION_COLOR_PALETTE,
  AnimationClip,
  ComponentFrame,
  Layer,
  PlaybackMode,
} from '../../core/models/project.models';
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
                  <span class="comp-base-tag">Base</span>
                }
              </button>
            }
          </div>
        </div>
      } @else {
        <!-- Animation Clips Strip (always visible) -->
        <div class="animations-strip">
          <span class="anims-label">{{ i18n.t('timeline.animations') }}</span>
          <div class="anims-scroll studio-scroll">
            @for (anim of animations(); track anim.id; let aIdx = $index) {
              <div
                class="anim-tab"
                draggable="true"
                [class.selected]="anim.id === store.activeAnimationId()"
                [class.dragging]="dragAnimIndex() === aIdx"
                [class.drop-target]="dropTargetAnimIndex() === aIdx && dragAnimIndex() !== aIdx"
                [style.--anim-color]="anim.color"
                (dragstart)="onAnimDragStart($event, aIdx)"
                (dragover)="onAnimDragOver($event, aIdx)"
                (dragleave)="onAnimDragLeave(aIdx)"
                (drop)="onAnimDrop($event, aIdx)"
                (dragend)="onAnimDragEnd()"
              >
                <button
                  type="button"
                  class="anim-tab-main"
                  [title]="animTabTooltip(anim)"
                  (click)="selectAnimation(anim.id)"
                  (dblclick)="openEditAnimation(anim)"
                >
                  <span class="dot"></span>
                  <span class="anim-name">{{ anim.name }}</span>
                  @if (anim.playbackMode === 'pingpong') {
                    <span class="anim-mode" aria-hidden="true">↔</span>
                  } @else if (anim.playbackMode === 'reverse') {
                    <span class="anim-mode" aria-hidden="true">←</span>
                  }
                  <span class="anim-count mono">{{ anim.frames.length }}</span>
                </button>
                <div class="anim-tab-actions">
                  <button
                    type="button"
                    class="anim-icon-btn"
                    [title]="i18n.t('timeline.editAnimation')"
                    [attr.aria-label]="i18n.t('timeline.editAnimation')"
                    (click)="$event.stopPropagation(); openEditAnimation(anim)"
                  >
                    <app-icon name="edit" [size]="11" />
                  </button>
                  <button
                    type="button"
                    class="anim-icon-btn"
                    [title]="i18n.t('timeline.duplicateAnimation')"
                    [attr.aria-label]="i18n.t('timeline.duplicateAnimation')"
                    (click)="$event.stopPropagation(); store.duplicateAnimation(anim.id)"
                  >
                    <app-icon name="copy" [size]="11" />
                  </button>
                  <button
                    type="button"
                    class="anim-icon-btn danger"
                    [title]="i18n.t('timeline.deleteAnimation')"
                    [attr.aria-label]="i18n.t('timeline.deleteAnimation')"
                    [disabled]="animations().length <= 1"
                    (click)="$event.stopPropagation(); onDeleteAnimation(anim.id)"
                  >
                    <app-icon name="close" [size]="11" />
                  </button>
                </div>
              </div>
            }
          </div>
          <button
            type="button"
            class="t-chip accent new-anim-btn"
            [class.active]="animEditorMode() === 'create'"
            [title]="i18n.t('timeline.newAnimation')"
            (click)="toggleCreateAnimation()"
          >
            <app-icon name="plus" [size]="12" />
            <span>{{ i18n.t('timeline.newAnimation') }}</span>
          </button>
        </div>

        <!-- Inline Create / Edit Animation Form -->
        @if (animEditorMode(); as mode) {
          <div class="anim-editor-bar">
            <span class="anim-editor-title">
              {{
                mode === 'create'
                  ? i18n.t('timeline.newAnimation')
                  : i18n.t('timeline.editAnimation')
              }}
            </span>
            <input
              type="text"
              class="anim-name-input"
              [placeholder]="i18n.language() === 'es' ? 'Nombre (ej. Attack)' : 'Name (e.g. Attack)'"
              [(ngModel)]="animFormName"
              (keydown.enter)="submitAnimationForm()"
              (keydown.escape)="closeAnimationForm()"
            />
            <div class="swatch-row">
              @for (swatch of colorPalette; track swatch) {
                <button
                  type="button"
                  class="color-swatch"
                  [class.selected]="animFormColor.toLowerCase() === swatch.toLowerCase()"
                  [style.background]="swatch"
                  [attr.aria-label]="swatch"
                  (click)="animFormColor = swatch"
                ></button>
              }
              <input
                type="color"
                [(ngModel)]="animFormColor"
                class="anim-color-input"
                [attr.aria-label]="i18n.t('timeline.animations')"
              />
            </div>
            <select
              class="mode-select"
              [(ngModel)]="animFormPlaybackMode"
              [attr.aria-label]="i18n.t('menu.animation')"
            >
              <option value="forward">{{ i18n.t('timeline.playbackForward') }} →</option>
              <option value="pingpong">{{ i18n.t('timeline.playbackPingPong') }} ↔</option>
              <option value="reverse">{{ i18n.t('timeline.playbackReverse') }} ←</option>
            </select>
            @if (mode === 'create') {
              <label class="copy-frame-check">
                <input type="checkbox" [(ngModel)]="animFormCopyCurrentFrame" />
                <span>{{ i18n.t('timeline.copyCurrentFrame') }}</span>
              </label>
            }
            <button type="button" class="t-chip accent" (click)="submitAnimationForm()">
              {{ mode === 'create' ? i18n.t('common.create') : i18n.t('common.save') }}
            </button>
            <button type="button" class="t-chip" (click)="closeAnimationForm()">
              {{ i18n.t('common.cancel') }}
            </button>
          </div>
        }

        <!-- Transport & Frame Tools Bar -->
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
              (click)="selectSingleFrame(frames().length - 1)"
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
              [class.active]="showThumbnails()"
              [title]="i18n.t('timeline.thumbnails')"
              (click)="toggleThumbnails()"
            >
              <app-icon name="reference" [size]="13" />
              <span>{{ i18n.t('timeline.thumbnails') }}</span>
            </button>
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
              [disabled]="store.activeFrameIndex() >= frames().length - 1"
              (click)="store.moveFrame(store.activeFrameIndex(), 'right')"
            >
              →
            </button>
            <button
              type="button"
              class="t-btn danger"
              [title]="i18n.t('common.delete')"
              [disabled]="frames().length <= 1"
              (click)="store.deleteFrame(store.activeFrameIndex())"
            >
              <app-icon name="trash" [size]="13" />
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

            @if (otherAnimations().length > 0) {
              <div class="bar-sep"></div>
              <div class="transfer-group">
                <select
                  class="mode-select transfer-select"
                  [ngModel]="resolvedTransferTargetId()"
                  (ngModelChange)="transferTargetId.set($event)"
                  [attr.aria-label]="i18n.t('timeline.animations')"
                >
                  @for (target of otherAnimations(); track target.id) {
                    <option [value]="target.id">{{ target.name }}</option>
                  }
                </select>
                <button
                  type="button"
                  class="t-chip"
                  [title]="i18n.t('timeline.copyToAnimation')"
                  (click)="transferSelectedRange(false)"
                >
                  {{ i18n.t('timeline.copyToAnimation') }}
                </button>
                <button
                  type="button"
                  class="t-chip"
                  [disabled]="!canMoveSelectedRange()"
                  [title]="i18n.t('timeline.moveToAnimation')"
                  (click)="transferSelectedRange(true)"
                >
                  {{ i18n.t('timeline.moveToAnimation') }}
                </button>
              </div>
            }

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

        <!-- Matrix: Layers (rows) x Frames (columns) for active animation -->
        <div class="matrix-scroll studio-scroll">
          <table class="cel-matrix" role="grid">
            <thead>
              <tr>
                <th class="layer-col-header" [title]="i18n.t('timeline.dragHint')">
                  <span class="active-anim-indicator">
                    <span
                      class="dot"
                      [style.background]="store.activeAnimation().color"
                    ></span>
                    <span>{{ store.activeAnimation().name }}</span>
                  </span>
                </th>
                @for (frame of frames(); track frame.id; let fIdx = $index) {
                  <th
                    class="frame-col-header"
                    draggable="true"
                    [class.active-frame]="fIdx === store.activeFrameIndex()"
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
                    @if (showThumbnails()) {
                      <div class="frame-thumb pixel-checker">
                        @if (frameThumbnail(fIdx); as thumbUrl) {
                          <img [src]="thumbUrl" alt="" class="pixelated" draggable="false" />
                        }
                      </div>
                    }
                    <div class="frame-meta">
                      <span class="frame-num mono">{{ fIdx + 1 }}</span>
                      <span class="frame-ms mono">{{ frame.durationMs }}</span>
                    </div>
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

    /* Animation Clips Strip */
    .animations-strip {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 5px 10px;
      border-bottom: 1px solid var(--border-subtle);
      background: rgba(15, 17, 23, 0.55);
      flex-shrink: 0;
    }

    .anims-label {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
      font-weight: 600;
      flex-shrink: 0;
    }

    .anims-scroll {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
      flex: 1;
      min-width: 0;
      padding-bottom: 1px;
    }

    .anim-tab {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      border-bottom: 2px solid transparent;
      background: var(--bg-surface);
      color: var(--text-secondary);
      padding: 2px 4px 2px 8px;
      flex-shrink: 0;
      user-select: none;
      cursor: grab;
      transition: background 120ms ease, border-color 120ms ease;
    }

    .anim-tab:active {
      cursor: grabbing;
    }

    .anim-tab:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .anim-tab.selected {
      background: var(--bg-surface-active);
      border-color: var(--border-strong);
      border-bottom-color: var(--anim-color, var(--accent));
      color: var(--text-primary);
    }

    .anim-tab.dragging {
      opacity: 0.45;
    }

    .anim-tab.drop-target {
      box-shadow: inset 2px 0 0 var(--accent), inset 0 0 0 1px var(--accent);
    }

    .anim-tab-main {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: transparent;
      border: none;
      color: inherit;
      padding: 2px 2px;
      font-size: 11.5px;
      font-weight: 500;
      white-space: nowrap;
    }

    .anim-tab.selected .anim-tab-main {
      font-weight: 600;
    }

    .anim-tab .dot,
    .active-anim-indicator .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--anim-color, var(--accent));
      flex-shrink: 0;
    }

    .anim-mode {
      font-size: 10px;
      opacity: 0.7;
    }

    .anim-count {
      font-size: 10px;
      padding: 0 5px;
      border-radius: 999px;
      background: var(--bg-app);
      color: var(--text-muted);
      line-height: 16px;
    }

    .anim-tab.selected .anim-count {
      color: var(--text-primary);
    }

    .anim-tab-actions {
      display: inline-flex;
      align-items: center;
      gap: 1px;
      margin-left: 2px;
      opacity: 0.55;
      transition: opacity 120ms ease;
    }

    .anim-tab:hover .anim-tab-actions,
    .anim-tab.selected .anim-tab-actions,
    .anim-tab:focus-within .anim-tab-actions {
      opacity: 1;
    }

    .anim-icon-btn {
      width: 20px;
      height: 20px;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--text-muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
    }

    .anim-icon-btn:hover:not(:disabled) {
      background: var(--bg-panel);
      color: var(--text-primary);
    }

    .anim-icon-btn.danger:hover:not(:disabled) {
      color: var(--danger);
      background: var(--danger-dim);
    }

    .anim-icon-btn:disabled {
      opacity: 0.25;
      cursor: not-allowed;
    }

    .new-anim-btn {
      flex-shrink: 0;
    }

    /* Inline Create / Edit Animation Form */
    .anim-editor-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      background: rgba(56, 217, 169, 0.08);
      border-bottom: 1px solid var(--border-subtle);
      overflow-x: auto;
      flex-shrink: 0;
    }

    .anim-editor-title {
      font-size: 11px;
      font-weight: 600;
      color: var(--accent);
      white-space: nowrap;
    }

    .anim-name-input {
      height: 26px;
      width: 150px;
      padding: 0 8px;
      background: var(--bg-input);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      font-size: 12px;
      color: var(--text-primary);
    }

    .swatch-row {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    .color-swatch {
      width: 16px;
      height: 16px;
      border-radius: 50%;
      border: 2px solid transparent;
      padding: 0;
      cursor: pointer;
    }

    .color-swatch.selected {
      border-color: #ffffff;
      box-shadow: 0 0 0 1px var(--bg-app);
    }

    .anim-color-input {
      width: 24px;
      height: 22px;
      border: 1px solid var(--border-strong);
      border-radius: 4px;
      background: transparent;
      padding: 1px;
      margin-left: 2px;
    }

    .copy-frame-check {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      color: var(--text-secondary);
      white-space: nowrap;
      cursor: pointer;
    }

    /* Transport Bar */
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

    .scale-group,
    .transfer-group {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    .transfer-select {
      max-width: 124px;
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
      color: var(--text-primary);
      background: var(--bg-panel);
      border-right: 1px solid var(--border-strong);
      border-bottom: 1px solid var(--border-subtle);
      vertical-align: bottom;
    }

    .active-anim-indicator {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      max-width: 152px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .frame-col-header {
      position: sticky;
      top: 0;
      z-index: 2;
      width: 48px;
      min-width: 48px;
      padding: 3px 4px;
      background: var(--bg-panel);
      border-right: 1px solid var(--border-subtle);
      border-bottom: 1px solid var(--border-subtle);
      cursor: grab;
      text-align: center;
      user-select: none;
      vertical-align: bottom;
    }

    .frame-col-header:active {
      cursor: grabbing;
    }

    .frame-col-header:hover {
      background: var(--bg-surface-hover);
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

    .frame-thumb {
      width: 34px;
      height: 34px;
      margin: 0 auto 3px;
      border-radius: 3px;
      border: 1px solid var(--border-subtle);
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .frame-col-header.active-frame .frame-thumb {
      border-color: var(--accent);
    }

    .frame-thumb img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }

    .frame-meta {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: 4px;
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
      width: 48px;
      min-width: 48px;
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
  readonly colorPalette = ANIMATION_COLOR_PALETTE;

  readonly animEditorMode = signal<'create' | 'edit' | null>(null);
  readonly editingAnimId = signal<string | null>(null);
  readonly showBatchBar = signal(false);
  readonly showThumbnails = signal(true);
  readonly rangeAnchor = signal<number | null>(null);
  readonly rangeEnd = signal<number | null>(null);
  readonly dragFrameIndex = signal<number | null>(null);
  readonly dropTargetFrameIndex = signal<number | null>(null);
  readonly dragAnimIndex = signal<number | null>(null);
  readonly dropTargetAnimIndex = signal<number | null>(null);
  readonly transferTargetId = signal<string>('');

  animFormName = '';
  animFormColor: string = ANIMATION_COLOR_PALETTE[0];
  animFormPlaybackMode: PlaybackMode = 'forward';
  animFormCopyCurrentFrame = false;

  private thumbCanvas: HTMLCanvasElement | null = null;
  private thumbCtx: CanvasRenderingContext2D | null = null;
  private thumbCanvasUnavailable = false;

  readonly animations = computed<AnimationClip[]>(() => {
    this.store.revision();
    return this.store.project().animations;
  });

  readonly otherAnimations = computed<AnimationClip[]>(() => {
    const activeId = this.store.activeAnimationId();
    return this.animations().filter((a) => a.id !== activeId);
  });

  readonly resolvedTransferTargetId = computed<string>(() => {
    const others = this.otherAnimations();
    const chosen = this.transferTargetId();
    if (others.some((a) => a.id === chosen)) return chosen;
    return others[0]?.id ?? '';
  });

  readonly frames = computed(() => {
    this.store.revision();
    return this.store.activeFrames();
  });

  readonly frameThumbnails = computed<Array<string | null>>(() => {
    if (!this.showThumbnails() || this.thumbCanvasUnavailable) return [];
    this.store.revision();
    this.store.activeAnimationId();
    const proj = this.store.project();
    const list = this.store.activeFrames();
    const ctx = this.ensureThumbContext(proj.width, proj.height);
    if (!ctx || !this.thumbCanvas || typeof ImageData === 'undefined') {
      return [];
    }
    return list.map((_, fIdx) => {
      try {
        const composed = this.store.compositeProjectFrame(fIdx);
        ctx.clearRect(0, 0, proj.width, proj.height);
        ctx.putImageData(
          new ImageData(new Uint8ClampedArray(composed), proj.width, proj.height),
          0,
          0
        );
        return this.thumbCanvas!.toDataURL('image/png');
      } catch {
        return null;
      }
    });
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

  readonly canMoveSelectedRange = computed(() => {
    const r = this.selectedRange();
    const count = r.to - r.from + 1;
    return count < this.frames().length && this.otherAnimations().length > 0;
  });

  readonly activeCelIsLinked = computed(() => {
    this.store.revision();
    const frame = this.store.activeFrame();
    const layerId = this.store.activeLayerId();
    return Boolean(frame?.celLinks?.[layerId]);
  });

  private ensureThumbContext(w: number, h: number): CanvasRenderingContext2D | null {
    if (this.thumbCanvasUnavailable) return null;
    if (typeof document === 'undefined') {
      this.thumbCanvasUnavailable = true;
      return null;
    }
    if (!this.thumbCanvas) {
      this.thumbCanvas = document.createElement('canvas');
      try {
        this.thumbCtx = this.thumbCanvas.getContext('2d');
      } catch {
        this.thumbCtx = null;
      }
      if (!this.thumbCtx) {
        this.thumbCanvasUnavailable = true;
        return null;
      }
    }
    if (this.thumbCanvas.width !== w || this.thumbCanvas.height !== h) {
      this.thumbCanvas.width = Math.max(1, w);
      this.thumbCanvas.height = Math.max(1, h);
    }
    return this.thumbCtx;
  }

  frameThumbnail(fIdx: number): string | null {
    return this.frameThumbnails()[fIdx] ?? null;
  }

  // ==================== ANIMATION CLIP CONTROLS ====================

  selectAnimation(animationId: string): void {
    this.rangeAnchor.set(0);
    this.rangeEnd.set(0);
    this.store.selectAnimation(animationId);
  }

  toggleCreateAnimation(): void {
    if (this.animEditorMode() === 'create') {
      this.closeAnimationForm();
      return;
    }
    const count = this.animations().length;
    this.animFormName = this.i18n.language() === 'es' ? `Animación ${count + 1}` : `Animation ${count + 1}`;
    this.animFormColor = ANIMATION_COLOR_PALETTE[count % ANIMATION_COLOR_PALETTE.length];
    this.animFormPlaybackMode = 'forward';
    this.animFormCopyCurrentFrame = false;
    this.editingAnimId.set(null);
    this.animEditorMode.set('create');
  }

  openEditAnimation(anim: AnimationClip): void {
    this.selectAnimation(anim.id);
    this.animFormName = anim.name;
    this.animFormColor = anim.color;
    this.animFormPlaybackMode = anim.playbackMode;
    this.editingAnimId.set(anim.id);
    this.animEditorMode.set('edit');
  }

  closeAnimationForm(): void {
    this.animEditorMode.set(null);
    this.editingAnimId.set(null);
  }

  submitAnimationForm(): void {
    const mode = this.animEditorMode();
    if (!mode) return;
    if (mode === 'create') {
      this.store.addAnimation({
        name: this.animFormName,
        color: this.animFormColor,
        playbackMode: this.animFormPlaybackMode,
        duplicateCurrentFrame: this.animFormCopyCurrentFrame,
      });
      this.rangeAnchor.set(0);
      this.rangeEnd.set(0);
    } else {
      const targetId = this.editingAnimId();
      if (targetId) {
        this.store.updateAnimation(targetId, {
          name: this.animFormName,
          color: this.animFormColor,
          playbackMode: this.animFormPlaybackMode,
        });
      }
    }
    this.closeAnimationForm();
  }

  onDeleteAnimation(animationId: string): void {
    if (this.editingAnimId() === animationId) {
      this.closeAnimationForm();
    }
    this.store.deleteAnimation(animationId);
    this.rangeAnchor.set(0);
    this.rangeEnd.set(0);
  }

  onAnimDragStart(ev: DragEvent, aIdx: number): void {
    this.dragAnimIndex.set(aIdx);
    this.dropTargetAnimIndex.set(aIdx);
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `anim:${aIdx}`);
    }
  }

  onAnimDragOver(ev: DragEvent, aIdx: number): void {
    if (this.dragAnimIndex() === null) return;
    ev.preventDefault();
    if (ev.dataTransfer) {
      ev.dataTransfer.dropEffect = 'move';
    }
    this.dropTargetAnimIndex.set(aIdx);
  }

  onAnimDragLeave(aIdx: number): void {
    if (this.dropTargetAnimIndex() === aIdx) {
      this.dropTargetAnimIndex.set(null);
    }
  }

  onAnimDrop(ev: DragEvent, toIdx: number): void {
    ev.preventDefault();
    const fromIdx = this.dragAnimIndex();
    this.dragAnimIndex.set(null);
    this.dropTargetAnimIndex.set(null);
    if (fromIdx === null || fromIdx === toIdx) return;
    this.store.reorderAnimation(fromIdx, toIdx);
  }

  onAnimDragEnd(): void {
    this.dragAnimIndex.set(null);
    this.dropTargetAnimIndex.set(null);
  }

  animTabTooltip(anim: AnimationClip): string {
    if (this.i18n.language() === 'es') {
      return `${anim.name} (${anim.frames.length} fotogramas) · Doble clic para editar · Arrastra para reordenar`;
    }
    return `${anim.name} (${anim.frames.length} frames) · Double-click to edit · Drag to reorder`;
  }

  // ==================== PLAYBACK & TIMELINE CONTROLS ====================

  onPlaybackMode(mode: PlaybackMode): void {
    this.store.setPlaybackMode(mode);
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

  toggleThumbnails(): void {
    this.showThumbnails.update((v) => !v);
  }

  toggleBatchBar(): void {
    this.showBatchBar.update((v) => !v);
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

  transferSelectedRange(move: boolean): void {
    const targetId = this.resolvedTransferTargetId();
    if (!targetId) return;
    const range = this.selectedRange();
    const ok = this.store.transferFramesToAnimation(range.from, range.to, targetId, move);
    if (ok && move) {
      this.clearFrameRange();
    }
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
    const frame = this.store.activeFrames()[frameIndex];
    return hasNonEmptyPixels(frame?.cels[layerId]);
  }

  celHasInstances(frameIndex: number, layerId: string): boolean {
    this.store.revision();
    const frame = this.store.activeFrames()[frameIndex];
    return !!frame?.instances.some((i) => i.layerId === layerId);
  }

  celLinkId(frameIndex: number, layerId: string): string | null {
    this.store.revision();
    const frame = this.store.activeFrames()[frameIndex];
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
