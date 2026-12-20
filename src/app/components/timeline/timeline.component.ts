import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PlaybackMode } from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { hasNonEmptyPixels } from '../../core/utils/pixel-algorithms';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-timeline',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="timeline-dock" aria-label="Línea de tiempo de animación">
      <!-- Top Transport & Frame Tools Bar -->
      <header class="timeline-bar">
        <div class="bar-group">
          <button type="button" class="t-btn" title="Primer fotograma" (click)="store.selectFrame(0)">
            <app-icon name="first" [size]="14" />
          </button>
          <button type="button" class="t-btn" title="Fotograma anterior (,)" (click)="store.stepFrame(-1)">
            <app-icon name="prev" [size]="14" />
          </button>
          <button
            type="button"
            class="t-btn play-btn"
            [class.playing]="store.isPlaying()"
            title="Reproducir / Pausar (Enter)"
            (click)="store.togglePlayback()"
          >
            <app-icon [name]="store.isPlaying() ? 'pause' : 'play'" [size]="14" />
          </button>
          <button type="button" class="t-btn" title="Fotograma siguiente (.)" (click)="store.stepFrame(1)">
            <app-icon name="next" [size]="14" />
          </button>
          <button
            type="button"
            class="t-btn"
            title="Último fotograma"
            (click)="store.selectFrame(store.project().frames.length - 1)"
          >
            <app-icon name="last" [size]="14" />
          </button>

          <select
            class="mode-select"
            aria-label="Modo de reproducción"
            [ngModel]="store.playbackMode()"
            (ngModelChange)="onPlaybackMode($event)"
          >
            <option value="forward">Bucle →</option>
            <option value="pingpong">Ping-Pong ↔</option>
            <option value="reverse">Reversa ←</option>
          </select>
        </div>

        <div class="bar-sep"></div>

        <div class="bar-group">
          <label class="ms-field" title="Duración del fotograma actual en milisegundos">
            <span>Duración</span>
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
            title="Aplicar esta duración a todos los fotogramas"
            (click)="store.applyDurationToAllFrames(store.activeFrame().durationMs)"
          >
            Aplicar a todos
          </button>
        </div>

        <div class="bar-sep"></div>

        <div class="bar-group">
          <button
            type="button"
            class="t-chip"
            [class.active]="store.onionSkin().enabled"
            title="Activar/Desactivar papel cebolla"
            (click)="toggleOnion()"
          >
            <app-icon name="onion" [size]="13" />
            <span>Cebolla</span>
          </button>
          @if (store.onionSkin().enabled) {
            <label class="onion-mini" title="Fotogramas anteriores / siguientes">
              <span>-</span>
              <input
                type="number"
                min="0"
                max="5"
                [ngModel]="store.onionSkin().prevFrames"
                (ngModelChange)="updateOnionPrev($event)"
              />
              <span>/+</span>
              <input
                type="number"
                min="0"
                max="5"
                [ngModel]="store.onionSkin().nextFrames"
                (ngModelChange)="updateOnionNext($event)"
              />
            </label>
          }
        </div>

        <div class="bar-group right-group">
          <button type="button" class="t-chip accent" title="Añadir fotograma vacío" (click)="store.addFrame(false)">
            <app-icon name="plus" [size]="13" />
            <span>Fotograma</span>
          </button>
          <button type="button" class="t-chip" title="Duplicar fotograma actual" (click)="store.addFrame(true)">
            <app-icon name="copy" [size]="13" />
            <span>Duplicar</span>
          </button>
          <button
            type="button"
            class="t-btn"
            title="Mover fotograma a la izquierda"
            [disabled]="store.activeFrameIndex() === 0"
            (click)="store.moveFrame(store.activeFrameIndex(), 'left')"
          >
            ←
          </button>
          <button
            type="button"
            class="t-btn"
            title="Mover fotograma a la derecha"
            [disabled]="store.activeFrameIndex() >= store.project().frames.length - 1"
            (click)="store.moveFrame(store.activeFrameIndex(), 'right')"
          >
            →
          </button>
          <button
            type="button"
            class="t-btn danger"
            title="Eliminar fotograma actual"
            [disabled]="store.project().frames.length <= 1"
            (click)="store.deleteFrame(store.activeFrameIndex())"
          >
            <app-icon name="trash" [size]="13" />
          </button>
          <button
            type="button"
            class="t-chip"
            [class.active]="showTagCreator()"
            title="Crear etiqueta de animación (ej. Idle, Run, Attack)"
            (click)="toggleTagCreator()"
          >
            <app-icon name="tag" [size]="13" />
            <span>+ Tag</span>
          </button>
        </div>
      </header>

      <!-- Optional inline Animation Tag Creator -->
      @if (showTagCreator()) {
        <div class="tag-creator">
          <input
            type="text"
            placeholder="Nombre (ej. Attack)"
            [(ngModel)]="newTagName"
            class="tag-input"
          />
          <label class="tag-range">
            <span>Desde F</span>
            <input type="number" min="1" [max]="store.project().frames.length" [(ngModel)]="newTagFrom" />
          </label>
          <label class="tag-range">
            <span>Hasta F</span>
            <input type="number" min="1" [max]="store.project().frames.length" [(ngModel)]="newTagTo" />
          </label>
          <input type="color" [(ngModel)]="newTagColor" class="tag-color" aria-label="Color de etiqueta" />
          <button type="button" class="t-chip accent" (click)="createTag()">Crear</button>
          <button type="button" class="t-chip" (click)="showTagCreator.set(false)">Cancelar</button>
        </div>
      }

      <!-- Animation Tags Strip -->
      @if (store.project().tags.length > 0) {
        <div class="tags-strip">
          <span class="tags-label">Etiquetas:</span>
          <button
            type="button"
            class="tag-pill"
            [class.selected]="store.activeTagId() === null"
            (click)="store.toggleActiveTag(null)"
          >
            Todas (1–{{ store.project().frames.length }})
          </button>
          @for (tag of store.project().tags; track tag.id) {
            <div
              class="tag-pill"
              [class.selected]="store.activeTagId() === tag.id"
              [style.--tag-color]="tag.color"
            >
              <button type="button" class="tag-pill-main" (click)="store.toggleActiveTag(tag.id)">
                <span class="dot"></span>
                <span>{{ tag.name }}</span>
                <span class="mono range">{{ tag.fromFrame + 1 }}–{{ tag.toFrame + 1 }}</span>
              </button>
              <button
                type="button"
                class="tag-del"
                title="Eliminar etiqueta"
                aria-label="Eliminar etiqueta"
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
              <th class="layer-col-header">Capas / Fotogramas</th>
              @for (frame of frames(); track frame.id; let fIdx = $index) {
                <th
                  class="frame-col-header"
                  [class.active-frame]="fIdx === store.activeFrameIndex()"
                  [class.in-tag]="isFrameInActiveTag(fIdx)"
                  (click)="store.selectFrame(fIdx)"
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
                    title="Mostrar/Ocultar capa"
                    (click)="$event.stopPropagation(); store.updateLayer(layer.id, { visible: !layer.visible })"
                  >
                    <app-icon [name]="layer.visible ? 'eye' : 'eyeOff'" [size]="12" />
                  </button>
                  <span class="layer-name" [class.dimmed]="!layer.visible">{{ layer.name }}</span>
                </td>

                @for (frame of frames(); track frame.id; let fIdx = $index) {
                  <td
                    class="cel-cell"
                    [class.active-frame]="fIdx === store.activeFrameIndex()"
                    [class.active-cel]="fIdx === store.activeFrameIndex() && layer.id === store.activeLayerId()"
                    [title]="'Capa ' + layer.name + ' · Fotograma ' + (fIdx + 1) + ' (clic derecho para limpiar)'"
                    (click)="selectCel(fIdx, layer.id)"
                    (contextmenu)="onCelContextMenu($event, fIdx, layer.id)"
                  >
                    <div class="cel-indicators">
                      @if (celHasPixels(fIdx, layer.id)) {
                        <span class="cel-dot filled"></span>
                      } @else {
                        <span class="cel-dot empty"></span>
                      }
                      @if (celHasInstances(fIdx, layer.id)) {
                        <span class="cel-comp" title="Contiene componente(s) vivo(s)">◆</span>
                      }
                    </div>
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
  styles: [`
    :host {
      display: flex;
      flex-direction: column;
      flex-shrink: 0;
    }

    .timeline-dock {
      height: 224px;
      background: var(--bg-panel);
      border-top: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      min-height: 170px;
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

    .t-chip:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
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
    }

    .onion-mini {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      font-size: 11px;
      color: var(--text-secondary);
    }

    .onion-mini input {
      width: 34px;
      height: 24px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      border-radius: 4px;
      text-align: center;
      font-family: var(--font-mono);
      font-size: 11px;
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
      width: 170px;
      min-width: 170px;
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
      width: 44px;
      min-width: 44px;
      padding: 3px 4px;
      background: var(--bg-panel);
      border-right: 1px solid var(--border-subtle);
      border-bottom: 1px solid var(--border-subtle);
      cursor: pointer;
      text-align: center;
    }

    .frame-col-header:hover {
      background: var(--bg-surface-hover);
    }

    .frame-col-header.in-tag {
      border-top: 2px solid var(--accent);
    }

    .frame-col-header.active-frame {
      background: var(--accent-dim);
      color: var(--accent);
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
      width: 170px;
      min-width: 170px;
      padding: 5px 8px;
      background: var(--bg-panel);
      border-right: 1px solid var(--border-strong);
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
    }

    .active-layer-row .layer-cell {
      background: var(--bg-surface-active);
      color: var(--text-primary);
    }

    .row-eye {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      padding: 2px;
      display: inline-flex;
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
      width: 44px;
      min-width: 44px;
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

    .cel-cell.active-frame {
      background: rgba(56, 217, 169, 0.07);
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

  readonly showTagCreator = signal(false);
  newTagName = 'Run';
  newTagFrom = 1;
  newTagTo = 4;
  newTagColor = '#5c9dff';

  readonly frames = computed(() => {
    this.store.revision();
    return this.store.project().frames;
  });

  readonly currentFps = computed(() => {
    this.store.revision();
    const ms = this.store.activeFrame()?.durationMs ?? 120;
    return Math.round((1000 / Math.max(1, ms)) * 10) / 10;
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

  toggleOnion(): void {
    this.store.onionSkin.update((o) => ({ ...o, enabled: !o.enabled }));
  }

  updateOnionPrev(v: number): void {
    this.store.onionSkin.update((o) => ({ ...o, prevFrames: Math.max(0, Math.min(5, Number(v) || 0)) }));
  }

  updateOnionNext(v: number): void {
    this.store.onionSkin.update((o) => ({ ...o, nextFrames: Math.max(0, Math.min(5, Number(v) || 0)) }));
  }

  toggleTagCreator(): void {
    const open = !this.showTagCreator();
    if (open) {
      const f = this.store.activeFrameIndex() + 1;
      this.newTagFrom = f;
      this.newTagTo = Math.min(this.store.project().frames.length, f + 2);
    }
    this.showTagCreator.set(open);
  }

  createTag(): void {
    this.store.addTag(this.newTagName, this.newTagFrom - 1, this.newTagTo - 1, this.newTagColor);
    this.showTagCreator.set(false);
  }

  isFrameInActiveTag(fIdx: number): boolean {
    const tag = this.store.activeTag();
    return !!tag && fIdx >= tag.fromFrame && fIdx <= tag.toFrame;
  }

  selectCel(frameIndex: number, layerId: string): void {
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
}
