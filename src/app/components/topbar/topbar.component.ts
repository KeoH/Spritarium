import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  DitherPattern,
  MetadataToolSubmode,
  ShadingMode,
  TiledMode,
} from '../../core/models/project.models';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { IconComponent } from '../icon/icon.component';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const TILED_CYCLE: readonly TiledMode[] = ['none', 'x', 'y', 'both'];

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="topbar-shell">
      <div
        class="title-bar"
        data-tauri-drag-region
        (mousedown)="onDragRegionMouseDown($event)"
        (dblclick)="onTitlebarDoubleClick($event)"
      >
        <!-- Far left: App icon (without app name) -->
        @if (store.hasActiveProject()) {
          <button
            type="button"
            class="brand-icon-btn"
            [title]="i18n.t('menu.welcome')"
            [attr.aria-label]="i18n.t('menu.welcome')"
            (click)="onGoWelcome()"
          >
            <img src="icon.svg" class="brand-icon" width="22" height="22" alt="" aria-hidden="true" />
          </button>
        } @else {
          <span class="brand-icon-static" aria-hidden="true">
            <img src="icon.svg" class="brand-icon" width="22" height="22" alt="" />
          </span>
        }

        <!-- Application menubar immediately after the icon -->
        <div
          #menubarEl
          class="menubar"
          role="menubar"
          aria-label="Main menu"
        >
        <!-- FILE -->
        <button
          id="menu-trigger-file"
          type="button"
          class="menu-trigger"
          role="menuitem"
          aria-haspopup="menu"
          [attr.aria-expanded]="openMenuId() === 'menu-file'"
          popovertarget="menu-file"
          tabindex="0"
          style="anchor-name: --menu-file"
        >
          {{ i18n.t('menu.file') }}
        </button>
        <div
          id="menu-file"
          popover="auto"
          class="app-menu-popover"
          style="position-anchor: --menu-file"
        >
          <div focusgroup="menu nomemory" aria-labelledby="menu-trigger-file" class="menu-list">
            <button type="button" class="menu-item" (click)="runMenuAction('menu-file', onNewProject)">
              <span class="menu-item-label">{{ i18n.t('menu.newProject') }}</span>
              <span class="menu-shortcut">Ctrl+Shift+N</span>
            </button>
            <button type="button" class="menu-item" (click)="runMenuAction('menu-file', onOpen)">
              <span class="menu-item-label">{{ i18n.t('menu.openProject') }}</span>
              <span class="menu-shortcut">Ctrl+O</span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-file', onGoWelcome)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.welcome') }}</span>
              <span class="menu-shortcut"></span>
            </button>
            <hr class="menu-sep" />
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-file', onSave)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.saveProject') }}</span>
              <span class="menu-shortcut">Ctrl+S</span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-file', onSaveAs)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.saveAs') }}</span>
              <span class="menu-shortcut">Ctrl+Shift+S</span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-file', onExport)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.export') }}</span>
              <span class="menu-shortcut">Ctrl+E</span>
            </button>
            <hr class="menu-sep" />
            <button type="button" class="menu-item" (click)="runMenuAction('menu-file', onSettings)">
              <span class="menu-item-label">{{ i18n.t('menu.settings') }}</span>
              <span class="menu-shortcut">Ctrl+,</span>
            </button>
            @if (isTauri) {
              <hr class="menu-sep" />
              <button type="button" class="menu-item danger" (click)="runMenuAction('menu-file', onCloseWindow)">
                <span class="menu-item-label">{{ i18n.t('menu.exit') }}</span>
                <span class="menu-shortcut">Ctrl+Q</span>
              </button>
            }
          </div>
        </div>

        <!-- EDIT -->
        <button
          id="menu-trigger-edit"
          type="button"
          class="menu-trigger"
          role="menuitem"
          aria-haspopup="menu"
          [attr.aria-expanded]="openMenuId() === 'menu-edit'"
          popovertarget="menu-edit"
          tabindex="-1"
          style="anchor-name: --menu-edit"
        >
          {{ i18n.t('menu.edit') }}
        </button>
        <div
          id="menu-edit"
          popover="auto"
          class="app-menu-popover"
          style="position-anchor: --menu-edit"
        >
          <div focusgroup="menu nomemory" aria-labelledby="menu-trigger-edit" class="menu-list">
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject() || !store.canUndo()"
              (click)="store.hasActiveProject() && store.canUndo() && runMenuAction('menu-edit', onUndo)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.undo') }}</span>
              <span class="menu-shortcut">Ctrl+Z</span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject() || !store.canRedo()"
              (click)="store.hasActiveProject() && store.canRedo() && runMenuAction('menu-edit', onRedo)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.redo') }}</span>
              <span class="menu-shortcut">Ctrl+Y</span>
            </button>
            <hr class="menu-sep" />
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject() || !hasSelection()"
              (click)="store.hasActiveProject() && hasSelection() && runMenuAction('menu-edit', onCopy)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.copy') }}</span>
              <span class="menu-shortcut">Ctrl+C</span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-edit', onPaste)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.paste') }}</span>
              <span class="menu-shortcut">Ctrl+V</span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject() || !hasSelection()"
              (click)="store.hasActiveProject() && hasSelection() && runMenuAction('menu-edit', onDeleteSelection)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.delete') }}</span>
              <span class="menu-shortcut">Del</span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject() || !hasSelection()"
              (click)="store.hasActiveProject() && hasSelection() && runMenuAction('menu-edit', onClearSelection)"
            >
              <span class="menu-item-label">{{ i18n.t('common.clear') }}</span>
              <span class="menu-shortcut">Esc</span>
            </button>
            <hr class="menu-sep" />
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-edit', onFlipH)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.flipH') }}</span>
              <span class="menu-shortcut"></span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-edit', onFlipV)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.flipV') }}</span>
              <span class="menu-shortcut"></span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-edit', onCaptureBrush)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.captureBrush') }}</span>
              <span class="menu-shortcut"></span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-edit', onCreateComponent)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.createComponent') }}</span>
              <span class="menu-shortcut"></span>
            </button>
          </div>
        </div>

        <!-- ANIMATION -->
        <button
          id="menu-trigger-animation"
          type="button"
          class="menu-trigger"
          role="menuitem"
          aria-haspopup="menu"
          [attr.aria-expanded]="openMenuId() === 'menu-animation'"
          popovertarget="menu-animation"
          tabindex="-1"
          style="anchor-name: --menu-animation"
        >
          {{ i18n.t('menu.animation') }}
        </button>
        <div
          id="menu-animation"
          popover="auto"
          class="app-menu-popover"
          style="position-anchor: --menu-animation"
        >
          <div focusgroup="menu nomemory" aria-labelledby="menu-trigger-animation" class="menu-list">
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-animation', onAddAnimation)"
            >
              <span class="menu-item-label">+ {{ i18n.t('timeline.newAnimation') }}</span>
              <span class="menu-shortcut"></span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-animation', onAddFrame)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.addFrame') }}</span>
              <span class="menu-shortcut"></span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-animation', onDuplicateFrame)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.duplicateFrame') }}</span>
              <span class="menu-shortcut"></span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-animation', onAddLayer)"
            >
              <span class="menu-item-label">{{ i18n.t('layers.addPixel') }}</span>
              <span class="menu-shortcut"></span>
            </button>
            <hr class="menu-sep" />
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="store.mirrorX()"
              (click)="store.hasActiveProject() && store.mirrorX.update(v => !v)"
            >
              <span class="menu-check" aria-hidden="true">{{ store.mirrorX() ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('menu.toggleMirrorX') }}</span>
            </button>
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="store.mirrorY()"
              (click)="store.hasActiveProject() && store.mirrorY.update(v => !v)"
            >
              <span class="menu-check" aria-hidden="true">{{ store.mirrorY() ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('menu.toggleMirrorY') }}</span>
            </button>
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="store.pixelPerfect()"
              (click)="store.hasActiveProject() && store.pixelPerfect.update(v => !v)"
            >
              <span class="menu-check" aria-hidden="true">{{ store.pixelPerfect() ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('tools.pixelPerfect') }}</span>
            </button>
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="store.shapeFilled()"
              (click)="store.hasActiveProject() && store.shapeFilled.update(v => !v)"
            >
              <span class="menu-check" aria-hidden="true">{{ store.shapeFilled() ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('tools.filled') }}</span>
            </button>
            <hr class="menu-sep" />
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-animation', onTogglePlay)"
            >
              <span class="menu-item-label">{{ i18n.t('menu.playPause') }}</span>
              <span class="menu-shortcut">Enter</span>
            </button>
          </div>
        </div>

        <!-- VIEW -->
        <button
          id="menu-trigger-view"
          type="button"
          class="menu-trigger"
          role="menuitem"
          aria-haspopup="menu"
          [attr.aria-expanded]="openMenuId() === 'menu-view'"
          popovertarget="menu-view"
          tabindex="-1"
          style="anchor-name: --menu-view"
        >
          {{ i18n.t('menu.view') }}
        </button>
        <div
          id="menu-view"
          popover="auto"
          class="app-menu-popover"
          style="position-anchor: --menu-view"
        >
          <div focusgroup="menu nomemory" aria-labelledby="menu-trigger-view" class="menu-list">
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-view', onZoomIn)"
            >
              <span class="menu-item-label">{{ i18n.t('canvas.zoom') }} +</span>
              <span class="menu-shortcut">+</span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-view', onZoomOut)"
            >
              <span class="menu-item-label">{{ i18n.t('canvas.zoom') }} −</span>
              <span class="menu-shortcut">-</span>
            </button>
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && runMenuAction('menu-view', resetView)"
            >
              <span class="menu-item-label">{{ i18n.t('canvas.fit') }}</span>
              <span class="menu-shortcut">0</span>
            </button>
            <hr class="menu-sep" />
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="store.showGrid()"
              (click)="store.hasActiveProject() && store.showGrid.update(v => !v)"
            >
              <span class="menu-check" aria-hidden="true">{{ store.showGrid() ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('menu.toggleGrid') }}</span>
            </button>
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="store.onionSkin().enabled"
              (click)="store.hasActiveProject() && toggleOnion()"
            >
              <span class="menu-check" aria-hidden="true">{{ store.onionSkin().enabled ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('menu.onionSkin') }}</span>
            </button>
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="store.showPreviewWindow()"
              (click)="store.hasActiveProject() && store.showPreviewWindow.update(v => !v)"
            >
              <span class="menu-check" aria-hidden="true">{{ store.showPreviewWindow() ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('menu.togglePreview') }}</span>
            </button>
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="store.showMetadataOverlay()"
              (click)="store.hasActiveProject() && store.showMetadataOverlay.update(v => !v)"
            >
              <span class="menu-check" aria-hidden="true">{{ store.showMetadataOverlay() ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('metadata.showOverlay') }}</span>
            </button>
            <hr class="menu-sep" />
            <button
              type="button"
              class="menu-item"
              [attr.aria-disabled]="!store.hasActiveProject()"
              (click)="store.hasActiveProject() && cycleTiledMode()"
            >
              <span class="menu-check" aria-hidden="true">{{ currentTiledMode() !== 'none' ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('menu.tiledMode') }}</span>
              <span class="menu-shortcut">{{ tiledModeLabel() }}</span>
            </button>
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="store.project().colorMode === 'indexed'"
              (click)="store.hasActiveProject() && toggleIndexedMode()"
            >
              <span class="menu-check" aria-hidden="true">{{ store.project().colorMode === 'indexed' ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('menu.indexedMode') }}</span>
            </button>
            <hr class="menu-sep" />
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="!store.rightDockCollapsed()"
              (click)="store.hasActiveProject() && store.rightDockCollapsed.update(v => !v)"
            >
              <span class="menu-check" aria-hidden="true">{{ !store.rightDockCollapsed() ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('menu.toggleRightDock') }}</span>
            </button>
            <button
              type="button"
              class="menu-item"
              role="menuitemcheckbox"
              [attr.aria-disabled]="!store.hasActiveProject()"
              [attr.aria-checked]="!store.timelineCollapsed()"
              (click)="store.hasActiveProject() && store.timelineCollapsed.update(v => !v)"
            >
              <span class="menu-check" aria-hidden="true">{{ !store.timelineCollapsed() ? '✓' : '' }}</span>
              <span class="menu-item-label">{{ i18n.t('menu.toggleTimeline') }}</span>
            </button>
          </div>
        </div>

        <!-- HELP -->
        <button
          id="menu-trigger-help"
          type="button"
          class="menu-trigger"
          role="menuitem"
          aria-haspopup="menu"
          [attr.aria-expanded]="openMenuId() === 'menu-help'"
          popovertarget="menu-help"
          tabindex="-1"
          style="anchor-name: --menu-help"
        >
          {{ i18n.t('menu.help') }}
        </button>
        <div
          id="menu-help"
          popover="auto"
          class="app-menu-popover"
          style="position-anchor: --menu-help"
        >
          <div focusgroup="menu nomemory" aria-labelledby="menu-trigger-help" class="menu-list">
            <button type="button" class="menu-item" (click)="runMenuAction('menu-help', onHelpGuide)">
              <span class="menu-item-label">{{ i18n.t('menu.userGuide') }}</span>
              <span class="menu-shortcut">F1</span>
            </button>
            <button type="button" class="menu-item" (click)="runMenuAction('menu-help', onShortcuts)">
              <span class="menu-item-label">{{ i18n.t('menu.shortcuts') }}</span>
              <span class="menu-shortcut">?</span>
            </button>
            <hr class="menu-sep" />
            <button type="button" class="menu-item" (click)="runMenuAction('menu-help', onAbout)">
              <span class="menu-item-label">{{ i18n.t('menu.about') }}</span>
              <span class="menu-shortcut"></span>
            </button>
          </div>
        </div>
      </div>

      <div class="window-drag-region" data-tauri-drag-region></div>

      @if (store.hasActiveProject()) {
        <div class="header-section project-meta" data-tauri-drag-region>
          <input
            class="project-name-input"
            type="text"
            [value]="store.project().name"
            [attr.aria-label]="i18n.t('modals.newProject.name')"
            (change)="onRenameProject($event)"
          />
          @if (store.hasUnsavedChanges()) {
            <span
              class="unsaved-dot"
              [title]="i18n.t('modals.unsavedChangesBadge')"
              role="status"
              [attr.aria-label]="i18n.t('modals.unsavedChangesBadge')"
            ></span>
          }
          <span
            class="dim-badge"
            data-tauri-drag-region
            [title]="store.activeCanvasWidth() + '×' + store.activeCanvasHeight()"
          >
            {{ store.activeCanvasWidth() }}×{{ store.activeCanvasHeight() }}
          </span>
        </div>

        <div class="window-drag-region" data-tauri-drag-region></div>
      }

      <!-- Single quick Settings (gear) button -->
      <div class="header-section quick-utility-actions">
        <button
          type="button"
          class="icon-btn"
          [title]="i18n.t('settings.title') + ' (Ctrl+,)'"
          [attr.aria-label]="i18n.t('settings.title')"
          (click)="openSettings.emit()"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="2.7" />
            <path
              d="M10 3.2v1.6M10 15.2v1.6M3.2 10h1.6M15.2 10h1.6M5.2 5.2l1.1 1.1M13.7 13.7l1.1 1.1M14.8 5.2l-1.1 1.1M6.3 13.7l-1.1 1.1"
            />
          </svg>
        </button>
      </div>

      <!-- Circular window controls -->
      @if (isTauri) {
        <span class="sep" role="separator" aria-orientation="vertical"></span>
        <div class="window-controls" aria-label="Window controls">
          <button
            type="button"
            class="win-btn"
            title="Minimize"
            aria-label="Minimize window"
            (click)="onMinimizeWindow()"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <line x1="1" y1="6" x2="9" y2="6" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
            </svg>
          </button>
          <button
            type="button"
            class="win-btn"
            [title]="isMaximized() ? 'Restore' : 'Maximize'"
            [attr.aria-label]="isMaximized() ? 'Restore window' : 'Maximize window'"
            (click)="onToggleMaximize()"
          >
            @if (isMaximized()) {
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <rect x="2.8" y="1" width="6.2" height="6.2" rx="1" fill="none" stroke="currentColor" stroke-width="1.25" />
                <rect x="1" y="2.8" width="6.2" height="6.2" rx="1" fill="var(--win-btn-bg, #1b202d)" stroke="currentColor" stroke-width="1.25" />
              </svg>
            } @else {
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <rect x="1.2" y="1.2" width="7.6" height="7.6" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.3" />
              </svg>
            }
          </button>
          <button
            type="button"
            class="win-btn win-close"
            [title]="i18n.t('common.close')"
            [attr.aria-label]="i18n.t('common.close')"
            (click)="onCloseWindow()"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <line x1="1.6" y1="1.6" x2="8.4" y2="8.4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
              <line x1="8.4" y1="1.6" x2="1.6" y2="8.4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
            </svg>
          </button>
        </div>
      }
      </div>

      @if (store.hasActiveProject()) {
        <div
          #toolbarEl
          class="options-bar"
          role="toolbar"
          focusgroup="toolbar wrap"
          aria-label="Tool options and guides"
        >
          <!-- Undo / Redo -->
          <div class="opt-group" role="group" [attr.aria-label]="i18n.t('history.title')">
            <button
              type="button"
              class="icon-btn"
              [attr.aria-disabled]="!store.canUndo()"
              [title]="i18n.t('menu.undo') + ' (Ctrl+Z)'"
              [attr.aria-label]="i18n.t('menu.undo')"
              (click)="onUndo()"
            >
              <app-icon name="undo" [size]="15" />
            </button>
            <button
              type="button"
              class="icon-btn"
              [attr.aria-disabled]="!store.canRedo()"
              [title]="i18n.t('menu.redo') + ' (Ctrl+Y)'"
              [attr.aria-label]="i18n.t('menu.redo')"
              (click)="onRedo()"
            >
              <app-icon name="redo" [size]="15" />
            </button>
          </div>

          @if (hasContextualOptions()) {
            <span class="sep" role="separator" aria-orientation="vertical"></span>
          }

          <!-- Brush size for pencil / eraser / dither / shading -->
          @if (
            store.activeTool() === 'pencil' ||
            store.activeTool() === 'eraser' ||
            store.activeTool() === 'dither' ||
            store.activeTool() === 'shading'
          ) {
            <label class="opt-inline" [title]="i18n.t('tools.size')">
              <span class="opt-label">{{ i18n.t('tools.size') }}</span>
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

          <!-- Pencil: Pixel-Perfect -->
          @if (store.activeTool() === 'pencil') {
            <button
              type="button"
              class="toggle-chip"
              [attr.aria-pressed]="store.pixelPerfect()"
              [title]="i18n.t('settings.pixelPerfectDesc')"
              (click)="store.pixelPerfect.update(v => !v)"
            >
              {{ i18n.t('tools.pixelPerfect') }}
            </button>
          }

          <!-- Rect / Ellipse: Filled vs Outline -->
          @if (store.activeTool() === 'rect' || store.activeTool() === 'ellipse') {
            <button
              type="button"
              class="toggle-chip"
              [attr.aria-pressed]="store.shapeFilled()"
              [title]="store.shapeFilled() ? i18n.t('tools.filled') : i18n.t('tools.outline')"
              (click)="store.shapeFilled.update(v => !v)"
            >
              {{ store.shapeFilled() ? i18n.t('tools.filled') : i18n.t('tools.outline') }}
            </button>
          }

          <!-- Bucket: Contiguous / Global -->
          @if (store.activeTool() === 'bucket') {
            <div class="seg-mini" role="group" [attr.aria-label]="i18n.t('tools.bucket')">
              <button
                type="button"
                class="seg-mini-btn"
                [attr.aria-pressed]="store.bucketContiguous()"
                (click)="store.bucketContiguous.set(true)"
              >
                {{ i18n.t('tools.contiguous') }}
              </button>
              <button
                type="button"
                class="seg-mini-btn"
                [attr.aria-pressed]="!store.bucketContiguous()"
                (click)="store.bucketContiguous.set(false)"
              >
                {{ i18n.t('tools.global') }}
              </button>
            </div>
          }

          <!-- Magic Wand: Contiguous / Global -->
          @if (store.activeTool() === 'wand') {
            <div class="seg-mini" role="group" [attr.aria-label]="i18n.t('tools.wand')">
              <button
                type="button"
                class="seg-mini-btn"
                [attr.aria-pressed]="store.wandContiguous()"
                (click)="store.wandContiguous.set(true)"
              >
                {{ i18n.t('tools.contiguous') }}
              </button>
              <button
                type="button"
                class="seg-mini-btn"
                [attr.aria-pressed]="!store.wandContiguous()"
                (click)="store.wandContiguous.set(false)"
              >
                {{ i18n.t('tools.global') }}
              </button>
            </div>
          }

          <!-- Dither: Pattern selector -->
          @if (store.activeTool() === 'dither') {
            <div class="seg-mini" role="group" [attr.aria-label]="i18n.t('tools.dither')">
              @for (pat of ditherPatterns; track pat.value) {
                <button
                  type="button"
                  class="seg-mini-btn"
                  [attr.aria-pressed]="store.ditherPattern() === pat.value"
                  (click)="store.ditherPattern.set(pat.value)"
                >
                  {{ i18n.t(pat.labelKey) }}
                </button>
              }
            </div>
          }

          <!-- Shading: Lighten / Darken -->
          @if (store.activeTool() === 'shading') {
            <div class="seg-mini" role="group" [attr.aria-label]="i18n.t('tools.shading')">
              @for (mode of shadingModes; track mode.value) {
                <button
                  type="button"
                  class="seg-mini-btn"
                  [attr.aria-pressed]="store.shadingMode() === mode.value"
                  (click)="store.shadingMode.set(mode.value)"
                >
                  {{ i18n.t(mode.labelKey) }}
                </button>
              }
            </div>
          }

          <!-- Custom Brush: Capture + Size Badge -->
          @if (store.activeTool() === 'custom-brush') {
            <div class="opt-group" role="group" [attr.aria-label]="i18n.t('tools.customBrush')">
              <button
                type="button"
                class="toggle-chip accent-chip"
                [title]="i18n.t('menu.captureBrush')"
                (click)="store.captureCustomBrushFromSelection()"
              >
                <app-icon name="stamp" [size]="13" />
                <span>{{ i18n.t('tools.captureBrush') }}</span>
              </button>
              @if (store.customBrush(); as brush) {
                <span class="brush-badge mono-val" [title]="brush.name">
                  {{ brush.width }}×{{ brush.height }}
                </span>
              } @else {
                <span class="brush-badge empty">
                  {{ i18n.t('tools.noCustomBrush') }}
                </span>
              }
            </div>
          }

          <!-- Collision / Metadata: Submode + Overlay toggle -->
          @if (store.activeTool() === 'collision') {
            <div class="seg-mini" role="group" [attr.aria-label]="i18n.t('tools.collision')">
              @for (sub of metadataSubmodes; track sub.value) {
                <button
                  type="button"
                  class="seg-mini-btn"
                  [attr.aria-pressed]="store.metadataSubmode() === sub.value"
                  (click)="store.metadataSubmode.set(sub.value)"
                >
                  {{ i18n.t(sub.labelKey) }}
                </button>
              }
            </div>
          }

          <!-- Select: Flip H/V & Create Component -->
          @if (store.activeTool() === 'select') {
            <div class="opt-group" role="group" [attr.aria-label]="i18n.t('tools.select')">
              <button
                type="button"
                class="toggle-chip"
                [title]="i18n.t('menu.flipH')"
                [attr.aria-label]="i18n.t('menu.flipH')"
                (click)="store.flipSelection('h')"
              >
                <app-icon name="flipH" [size]="14" />
              </button>
              <button
                type="button"
                class="toggle-chip"
                [title]="i18n.t('menu.flipV')"
                [attr.aria-label]="i18n.t('menu.flipV')"
                (click)="store.flipSelection('v')"
              >
                <app-icon name="flipV" [size]="14" />
              </button>
              <button
                type="button"
                class="toggle-chip accent-chip"
                [title]="i18n.t('menu.createComponent')"
                (click)="store.createComponentFromSelectionOrLayer()"
              >
                <app-icon name="component" [size]="14" />
                <span>{{ i18n.t('components.title') }}</span>
              </button>
            </div>
          }

          <div class="options-spacer" aria-hidden="true"></div>

          <!-- Always-accessible compact view chips -->
          <div class="opt-group" role="group" [attr.aria-label]="i18n.t('menu.view')">
            <button
              type="button"
              class="icon-btn"
              [attr.aria-pressed]="store.mirrorX()"
              [title]="i18n.t('menu.toggleMirrorX')"
              [attr.aria-label]="i18n.t('menu.toggleMirrorX')"
              (click)="store.mirrorX.update(v => !v)"
            >
              <app-icon name="mirrorX" [size]="15" />
            </button>
            <button
              type="button"
              class="icon-btn"
              [attr.aria-pressed]="store.mirrorY()"
              [title]="i18n.t('menu.toggleMirrorY')"
              [attr.aria-label]="i18n.t('menu.toggleMirrorY')"
              (click)="store.mirrorY.update(v => !v)"
            >
              <app-icon name="mirrorY" [size]="15" />
            </button>
            <button
              type="button"
              class="icon-btn"
              [attr.aria-pressed]="store.showGrid()"
              [title]="i18n.t('menu.toggleGrid')"
              [attr.aria-label]="i18n.t('menu.toggleGrid')"
              (click)="store.showGrid.update(v => !v)"
            >
              <app-icon name="grid" [size]="15" />
            </button>
            <button
              type="button"
              class="toggle-chip compact-chip"
              [attr.aria-pressed]="currentTiledMode() !== 'none'"
              [title]="i18n.t('menu.tiledMode') + ': ' + tiledModeLabel()"
              [attr.aria-label]="i18n.t('menu.tiledMode')"
              (click)="cycleTiledMode()"
            >
              <app-icon name="tiled" [size]="14" />
              @if (currentTiledMode() !== 'none') {
                <span class="chip-tag">{{ tiledShortBadge() }}</span>
              }
            </button>
            <button
              type="button"
              class="icon-btn"
              [attr.aria-pressed]="store.showMetadataOverlay()"
              [title]="i18n.t('metadata.showOverlay')"
              [attr.aria-label]="i18n.t('metadata.showOverlay')"
              (click)="store.showMetadataOverlay.update(v => !v)"
            >
              <app-icon name="collision" [size]="15" />
            </button>
          </div>

          <span class="sep" role="separator" aria-orientation="vertical"></span>

          <div class="zoom-capsule" role="group" [attr.aria-label]="i18n.t('canvas.zoom')">
            <button
              type="button"
              class="icon-btn sm"
              [title]="i18n.t('canvas.zoom') + ' − (-)'"
              [attr.aria-label]="i18n.t('canvas.zoom') + ' -'"
              (click)="adjustZoom(-2)"
            >
              <app-icon name="zoomOut" [size]="14" />
            </button>
            <span class="zoom-label">{{ Math.round(store.zoom() * 100) }}%</span>
            <button
              type="button"
              class="icon-btn sm"
              [title]="i18n.t('canvas.zoom') + ' + (+)'"
              [attr.aria-label]="i18n.t('canvas.zoom') + ' +'"
              (click)="adjustZoom(2)"
            >
              <app-icon name="zoomIn" [size]="14" />
            </button>
            <button
              type="button"
              class="icon-btn sm"
              [title]="i18n.t('canvas.fit') + ' (0)'"
              [attr.aria-label]="i18n.t('canvas.fit')"
              (click)="resetView()"
            >
              <app-icon name="fit" [size]="14" />
            </button>
          </div>

          <span class="sep" role="separator" aria-orientation="vertical"></span>

          <!-- Panel collapse toggles -->
          <div class="opt-group" role="group" aria-label="Panels">
            <button
              type="button"
              class="icon-btn"
              [attr.aria-pressed]="!store.rightDockCollapsed()"
              [title]="i18n.t('menu.toggleRightDock')"
              [attr.aria-label]="i18n.t('menu.toggleRightDock')"
              (click)="store.rightDockCollapsed.update(v => !v)"
            >
              <app-icon name="panelCollapse" [size]="15" />
            </button>
            <button
              type="button"
              class="icon-btn"
              [attr.aria-pressed]="!store.timelineCollapsed()"
              [title]="i18n.t('menu.toggleTimeline')"
              [attr.aria-label]="i18n.t('menu.toggleTimeline')"
              (click)="store.timelineCollapsed.update(v => !v)"
            >
              <app-icon name="panelCollapse" [size]="15" class="rotate-timeline-icon" />
            </button>
          </div>
        </div>
      }
    </header>
  `,
  styles: [`
    :host {
      display: block;
      flex-shrink: 0;
      z-index: 20;
    }

    /* ========== TWO-ROW TOP BAR (TITLEBAR + OPTIONS ROW) ========== */
    .topbar-shell {
      display: flex;
      flex-direction: column;
      background: var(--bg-panel);
      user-select: none;
    }

    .title-bar {
      block-size: 36px;
      display: flex;
      align-items: center;
      padding-inline: 8px 10px;
      gap: 6px;
      border-block-end: 1px solid var(--border-subtle);
      cursor: default;
    }

    .options-bar {
      block-size: 34px;
      display: flex;
      align-items: center;
      padding-inline: 8px 10px;
      gap: 6px;
      background: color-mix(in srgb, var(--bg-panel) 58%, var(--bg-app));
      border-block-end: 1px solid var(--border-subtle);
      overflow-x: auto;
      scrollbar-width: none;
    }

    .options-spacer {
      flex: 1 1 8px;
      min-inline-size: 8px;
    }

    .brand-icon-btn,
    .brand-icon-static {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-inline-size: 28px;
      min-block-size: 28px;
      padding: 2px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      flex-shrink: 0;
    }

    @media (hover: hover) {
      .brand-icon-btn:hover {
        background: var(--bg-surface);
        border-color: var(--border-subtle);
      }
    }

    .brand-icon {
      inline-size: 22px;
      block-size: 22px;
      border-radius: 5px;
      flex-shrink: 0;
      display: block;
    }

    .menubar {
      display: flex;
      align-items: center;
      gap: 1px;
      flex-shrink: 0;
    }

    .menu-trigger {
      min-block-size: 26px;
      padding-inline: 8px;
      border-radius: 4px;
      border: 1px solid transparent;
      background: transparent;
      color: #c9d1d9;
      font-size: 13px;
      font-weight: 450;
      line-height: 1;
      display: inline-flex;
      align-items: center;
    }

    @media (hover: hover) {
      .menu-trigger:hover {
        background: var(--bg-surface);
        color: var(--text-primary);
      }
    }

    .menu-trigger[aria-expanded='true'] {
      background: var(--bg-surface-hover);
      border-color: var(--border-strong);
      color: var(--text-primary);
    }

    .menu-list {
      display: flex;
      flex-direction: column;
      gap: 1px;
    }

    .menu-item {
      width: 100%;
      min-height: 28px;
      padding: 4px 10px;
      border: 1px solid transparent;
      border-radius: 4px;
      background: transparent;
      color: var(--text-primary);
      font-size: 12.5px;
      display: flex;
      align-items: center;
      gap: 8px;
      text-align: left;
    }

    .menu-item-label {
      flex: 1;
      white-space: nowrap;
    }

    .menu-check {
      width: 14px;
      flex-shrink: 0;
      color: var(--accent);
      font-size: 12px;
      font-weight: 700;
      text-align: center;
    }

    .menu-shortcut {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-muted);
      margin-left: 16px;
      white-space: nowrap;
    }

    @media (hover: hover) {
      .menu-item:hover:not([aria-disabled='true']),
      .menu-item:focus-visible:not([aria-disabled='true']) {
        background: var(--bg-surface-hover);
        border-color: var(--border-strong);
      }

      .menu-item.danger:hover:not([aria-disabled='true']) {
        background: var(--danger-dim);
        border-color: rgba(239, 68, 68, 0.45);
        color: #fca5a5;
      }
    }

    .menu-item[aria-disabled='true'] {
      opacity: 0.4;
      cursor: not-allowed;
    }

    .menu-sep {
      border: none;
      border-top: 1px solid var(--border-subtle);
      margin: 4px 6px;
    }

    .window-drag-region {
      flex: 1 1 24px;
      align-self: stretch;
      min-inline-size: 24px;
    }

    /* Circular window controls */
    .window-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .win-btn {
      --win-btn-bg: #1b202d;
      width: 24px;
      height: 24px;
      border-radius: 999px;
      border: none;
      background: var(--win-btn-bg);
      color: #a6b0c0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
    }

    @media (prefers-reduced-motion: no-preference) {
      .win-btn,
      .brand-icon-btn,
      .icon-btn,
      .toggle-chip,
      .seg-mini-btn {
        transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
      }
    }

    @media (hover: hover) {
      .win-btn:hover {
        --win-btn-bg: #283042;
        background: #283042;
        color: var(--text-primary);
      }

      .win-btn:active {
        --win-btn-bg: #333b4e;
        background: #333b4e;
      }

      .win-btn.win-close:hover {
        background: #e5484d;
        color: #ffffff;
      }

      .win-btn.win-close:active {
        background: #c83238;
        color: #ffffff;
      }
    }

    .header-section {
      display: flex;
      align-items: center;
      gap: 5px;
      min-inline-size: 0;
    }

    .project-meta {
      flex-shrink: 0;
    }

    .project-name-input {
      background: transparent;
      border: 1px solid transparent;
      border-radius: 4px;
      padding: 2px 6px;
      font-size: 12.5px;
      font-weight: 500;
      inline-size: 124px;
      text-align: center;
      color: var(--text-primary);
    }

    @media (hover: hover) {
      .project-name-input:hover {
        border-color: var(--border-subtle);
        background: var(--bg-input);
      }
    }

    .project-name-input:focus {
      border-color: var(--accent);
      background: var(--bg-input);
      text-align: left;
      outline: none;
    }

    .unsaved-dot {
      inline-size: 7px;
      block-size: 7px;
      border-radius: 999px;
      background: var(--amber);
      flex-shrink: 0;
    }

    .dim-badge {
      display: inline-flex;
      align-items: center;
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
      color: var(--info);
      background: var(--info-dim);
      border: 1px solid var(--info-border);
      border-radius: 10px;
      padding: 1px 6px;
      white-space: nowrap;
    }

    .sep {
      display: inline-block;
      width: 0;
      height: 18px;
      border-inline-start: 1px solid var(--border-subtle);
      margin: 0 2px;
      flex-shrink: 0;
    }

    .opt-group {
      display: flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }

    .icon-btn {
      min-inline-size: 26px;
      min-block-size: 26px;
      border-radius: 5px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
    }

    .icon-btn.sm {
      min-inline-size: 24px;
      min-block-size: 24px;
    }

    @media (hover: hover) {
      .icon-btn:hover:not([aria-disabled='true']) {
        background: var(--bg-surface-hover);
        border-color: var(--border-strong);
        color: var(--text-primary);
      }
    }

    .icon-btn[aria-disabled='true'] {
      opacity: 0.35;
      cursor: not-allowed;
    }

    .icon-btn[aria-pressed='true'] {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--accent-hover);
    }

    .rotate-timeline-icon {
      transform: rotate(-90deg);
    }

    .opt-inline {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 6px;
      padding: 2px 7px;
      block-size: 26px;
      flex-shrink: 0;
    }

    .opt-inline input[type='range'] {
      inline-size: 48px;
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

    .toggle-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-block-size: 26px;
      padding: 0 8px;
      border-radius: 6px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 11.5px;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .toggle-chip.compact-chip {
      padding: 0 6px;
      gap: 4px;
      min-block-size: 26px;
      background: transparent;
      border-color: transparent;
    }

    .chip-tag {
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 700;
    }

    @media (hover: hover) {
      .toggle-chip:hover {
        background: var(--bg-surface-hover);
        border-color: var(--border-strong);
        color: var(--text-primary);
      }
    }

    .toggle-chip[aria-pressed='true'] {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--accent-hover);
    }

    .toggle-chip.accent-chip {
      border-color: rgba(245, 158, 11, 0.45);
      background: var(--amber-dim);
      color: var(--amber);
    }

    .seg-mini {
      display: inline-flex;
      align-items: center;
      padding: 2px;
      gap: 2px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      border-radius: 6px;
      flex-shrink: 0;
    }

    .seg-mini-btn {
      height: 22px;
      padding: 0 7px;
      border-radius: 4px;
      border: none;
      background: transparent;
      color: var(--text-secondary);
      font-size: 11px;
      font-weight: 500;
      white-space: nowrap;
    }

    @media (hover: hover) {
      .seg-mini-btn:hover {
        background: var(--bg-surface-hover);
        color: var(--text-primary);
      }
    }

    .seg-mini-btn[aria-pressed='true'] {
      background: var(--accent-dim);
      color: var(--accent-hover);
      font-weight: 600;
    }

    .brush-badge {
      display: inline-flex;
      align-items: center;
      height: 24px;
      padding: 0 7px;
      border-radius: 5px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      font-size: 11px;
      color: var(--text-primary);
      white-space: nowrap;
    }

    .brush-badge.empty {
      font-family: var(--font-sans);
      color: var(--text-muted);
    }

    /* Right utility action */
    .quick-utility-actions {
      flex-shrink: 0;
    }

    .zoom-capsule {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px 4px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      border-radius: 7px;
    }

    .zoom-label {
      min-width: 38px;
      color: var(--text-secondary);
    }

    @media (forced-colors: active) {
      .icon-btn[aria-pressed='true'],
      .toggle-chip[aria-pressed='true'],
      .seg-mini-btn[aria-pressed='true'],
      .menu-trigger[aria-expanded='true'] {
        background: Highlight;
        color: HighlightText;
        border-color: ButtonText;
      }
    }
  `],
})
export class TopbarComponent implements AfterViewInit {
  readonly store = inject(EditorStoreService);
  readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly Math = Math;

  readonly isTauri = isTauriRuntime();
  readonly isMaximized = signal(false);
  readonly openMenuId = signal<string | null>(null);

  readonly openNewProject = output<void>();
  readonly openProject = output<void>();
  readonly goWelcome = output<void>();
  readonly openExport = output<void>();
  readonly openShortcuts = output<void>();
  readonly openAbout = output<void>();
  readonly openSettings = output<void>();
  readonly openHelpGuide = output<void>();

  readonly ditherPatterns: ReadonlyArray<{ value: DitherPattern; labelKey: string }> = [
    { value: 'bayer2', labelKey: 'tools.bayer2' },
    { value: 'bayer4', labelKey: 'tools.bayer4' },
    { value: 'checker', labelKey: 'tools.checker' },
  ];

  readonly shadingModes: ReadonlyArray<{ value: ShadingMode; labelKey: string }> = [
    { value: 'lighten', labelKey: 'tools.lighten' },
    { value: 'darken', labelKey: 'tools.darken' },
  ];

  readonly metadataSubmodes: ReadonlyArray<{ value: MetadataToolSubmode; labelKey: string }> = [
    { value: 'hitbox', labelKey: 'tools.hitbox' },
    { value: 'hurtbox', labelKey: 'tools.hurtbox' },
    { value: 'socket', labelKey: 'tools.socket' },
    { value: 'pivot', labelKey: 'tools.pivot' },
    { value: 'slice', labelKey: 'tools.slice' },
  ];

  private readonly menubarEl = viewChild<ElementRef<HTMLElement>>('menubarEl');
  private readonly toolbarEl = viewChild<ElementRef<HTMLElement>>('toolbarEl');

  private windowBlurred = false;

  constructor() {
    effect((onCleanup) => {
      const bar = this.toolbarEl()?.nativeElement;
      if (!bar) return;
      const cleanup = this.setupToolbarFocusgroupFallback(bar);
      onCleanup(() => cleanup?.());
    });
  }

  ngAfterViewInit(): void {
    this.setupMenubarBehavior();
    if (this.isTauri) {
      void this.initTauriWindowState();
    }
  }

  hasSelection(): boolean {
    return Boolean(this.store.selectionRect() || this.store.floatingSelection());
  }

  hasContextualOptions(): boolean {
    const t = this.store.activeTool();
    return (
      t === 'pencil' ||
      t === 'eraser' ||
      t === 'rect' ||
      t === 'ellipse' ||
      t === 'bucket' ||
      t === 'wand' ||
      t === 'dither' ||
      t === 'shading' ||
      t === 'custom-brush' ||
      t === 'collision' ||
      t === 'select'
    );
  }

  currentTiledMode(): TiledMode {
    return this.store.project().tiledMode ?? 'none';
  }

  tiledModeLabel(): string {
    switch (this.currentTiledMode()) {
      case 'x':
        return this.i18n.t('canvas.tiledX');
      case 'y':
        return this.i18n.t('canvas.tiledY');
      case 'both':
        return this.i18n.t('canvas.tiledBoth');
      default:
        return this.i18n.t('canvas.tiledNone');
    }
  }

  tiledShortBadge(): string {
    switch (this.currentTiledMode()) {
      case 'x':
        return 'X';
      case 'y':
        return 'Y';
      case 'both':
        return 'XY';
      default:
        return '';
    }
  }

  cycleTiledMode(): void {
    const curr = this.currentTiledMode();
    const next = TILED_CYCLE[(TILED_CYCLE.indexOf(curr) + 1) % TILED_CYCLE.length];
    this.store.setTiledMode(next);
  }

  toggleIndexedMode(): void {
    const next = this.store.project().colorMode === 'indexed' ? 'rgba' : 'indexed';
    this.store.setColorMode(next);
  }

  // Bound menu callbacks
  readonly onNewProject = (): void => this.openNewProject.emit();
  readonly onExport = (): void => this.openExport.emit();
  readonly onShortcuts = (): void => this.openShortcuts.emit();
  readonly onAbout = (): void => this.openAbout.emit();
  readonly onSettings = (): void => this.openSettings.emit();
  readonly onHelpGuide = (): void => this.openHelpGuide.emit();
  readonly onUndo = (): void => {
    if (this.store.canUndo()) this.store.undo();
  };
  readonly onRedo = (): void => {
    if (this.store.canRedo()) this.store.redo();
  };
  readonly onCopy = (): void => this.store.copySelection();
  readonly onPaste = (): void => this.store.pasteClipboard();
  readonly onDeleteSelection = (): void => this.store.deleteSelection();
  readonly onClearSelection = (): void => this.store.clearSelection();
  readonly onFlipH = (): void => this.store.flipSelection('h');
  readonly onFlipV = (): void => this.store.flipSelection('v');
  readonly onCaptureBrush = (): void => {
    this.store.captureCustomBrushFromSelection();
  };
  readonly onCreateComponent = (): void => {
    this.store.createComponentFromSelectionOrLayer();
  };
  readonly onAddAnimation = (): void => {
    this.store.addAnimation();
  };
  readonly onAddFrame = (): void => this.store.addFrame(false);
  readonly onDuplicateFrame = (): void => this.store.addFrame(true);
  readonly onAddLayer = (): void => this.store.addLayer();
  readonly onTogglePlay = (): void => this.store.togglePlayback();
  readonly onZoomIn = (): void => this.adjustZoom(2);
  readonly onZoomOut = (): void => this.adjustZoom(-2);

  runMenuAction(menuId: string, action: () => void | Promise<void>): void {
    this.closeMenuById(menuId);
    void action();
  }

  private closeMenuById(menuId: string): void {
    const el = document.getElementById(menuId) as HTMLElement | null;
    if (el && typeof el.hidePopover === 'function') {
      try {
        el.hidePopover();
      } catch {
        // Already closed
      }
    }
    if (this.openMenuId() === menuId) {
      this.openMenuId.set(null);
    }
  }

  onRenameProject(ev: Event): void {
    const val = (ev.target as HTMLInputElement).value;
    this.store.renameProject(val);
  }

  onBrushSize(ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.brushSize.set(Math.max(1, Math.min(8, val)));
  }

  toggleOnion(): void {
    this.store.toggleOnionSkin();
  }

  adjustZoom(delta: number): void {
    const next = Math.max(1, Math.min(40, this.store.zoom() + delta));
    this.store.zoom.set(next);
  }

  readonly resetView = (): void => {
    this.store.pan.set({ x: 0, y: 0 });
    this.store.zoom.set(
      this.store.computeIdealZoom(this.store.activeCanvasWidth(), this.store.activeCanvasHeight())
    );
  };

  readonly onGoWelcome = (): void => {
    this.goWelcome.emit();
  };

  readonly onSave = async (): Promise<void> => {
    await this.store.saveCurrentProject(false);
  };

  readonly onSaveAs = async (): Promise<void> => {
    await this.store.saveCurrentProject(true);
  };

  readonly onOpen = (): void => {
    this.openProject.emit();
  };

  // ========== Tauri Window Controls ==========
  private async initTauriWindowState(): Promise<void> {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      this.isMaximized.set(await win.isMaximized());
      const unlisten = await win.onResized(async () => {
        this.isMaximized.set(await win.isMaximized());
      });
      this.destroyRef.onDestroy(() => unlisten());
    } catch {
      // Ignore outside Tauri
    }
  }

  private isInteractiveTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest('button, input, select, textarea, a, [role="menuitem"], [popover]')
    );
  }

  onDragRegionMouseDown(ev: MouseEvent): void {
    if (!this.isTauri || ev.button !== 0 || ev.detail >= 2) return;
    if (this.isInteractiveTarget(ev.target)) return;
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
      getCurrentWindow().startDragging()
    );
  }

  onTitlebarDoubleClick(ev: MouseEvent): void {
    if (this.isInteractiveTarget(ev.target)) return;
    this.onToggleMaximize();
  }

  onMinimizeWindow(): void {
    if (!this.isTauri) return;
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
      getCurrentWindow().minimize()
    );
  }

  onToggleMaximize(): void {
    if (!this.isTauri) return;
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      this.isMaximized.set(await win.isMaximized());
    });
  }

  readonly onCloseWindow = (): void => {
    if (!this.isTauri) return;
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
      getCurrentWindow().close()
    );
  };

  // ========== Modern Web Guidance: Application Menubar & Fallbacks ==========
  private setupMenubarBehavior(): void {
    const bar = this.menubarEl()?.nativeElement;
    if (!bar) return;

    const ac = new AbortController();
    const { signal } = ac;
    this.destroyRef.onDestroy(() => ac.abort());

    const triggers = Array.from(
      bar.querySelectorAll<HTMLButtonElement>(':scope > button[popovertarget]')
    );
    const menuFor = (trigger: HTMLButtonElement): HTMLElement | null => {
      const id = trigger.getAttribute('popovertarget');
      return id ? document.getElementById(id) : null;
    };
    const isMenuOpen = (menu: HTMLElement | null): boolean =>
      Boolean(menu && menu.matches(':popover-open'));

    const positionFallback = (trigger: HTMLButtonElement, menu: HTMLElement): void => {
      if (typeof CSS !== 'undefined' && CSS.supports('position-area', 'block-end')) return;
      const t = trigger.getBoundingClientRect();
      const m = menu.getBoundingClientRect();
      const below = t.bottom + 4 + m.height <= window.innerHeight;
      const top = below ? t.bottom + 4 : Math.max(4, t.top - m.height - 4);
      const left = Math.max(4, Math.min(t.left, window.innerWidth - m.width - 4));
      menu.style.top = `${top}px`;
      menu.style.left = `${left}px`;
    };

    const closeAllMenus = (): void => {
      for (const t of triggers) {
        const m = menuFor(t);
        if (m && isMenuOpen(m)) {
          try {
            m.hidePopover();
          } catch {
            // ignore
          }
        }
      }
      this.openMenuId.set(null);
    };

    const focusMenuItem = (menu: HTMLElement, which: 'first' | 'last'): void => {
      const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('button')).filter(
        (b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true'
      );
      if (!items.length) return;
      const target = which === 'first' ? items[0] : items[items.length - 1];
      target.focus({ preventScroll: true });
    };

    const moveToTrigger = (from: HTMLButtonElement, delta: number): void => {
      const idx = triggers.indexOf(from);
      if (idx < 0) return;
      const next = triggers[(idx + delta + triggers.length) % triggers.length];
      for (const t of triggers) {
        t.tabIndex = t === next ? 0 : -1;
      }
      closeAllMenus();
      next.focus({ preventScroll: true });
      const nextMenu = menuFor(next);
      if (nextMenu && typeof nextMenu.showPopover === 'function') {
        try {
          nextMenu.showPopover();
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener(
      'blur',
      () => {
        this.windowBlurred = true;
      },
      { signal }
    );
    window.addEventListener(
      'focus',
      () => {
        setTimeout(() => {
          this.windowBlurred = false;
        }, 0);
      },
      { signal }
    );

    for (const trigger of triggers) {
      const menu = menuFor(trigger);
      if (!menu) continue;

      menu.addEventListener(
        'toggle',
        (ev: Event) => {
          const toggleEv = ev as ToggleEvent;
          if (toggleEv.newState === 'open') {
            this.openMenuId.set(menu.id);
            for (const t of triggers) {
              t.tabIndex = t === trigger ? 0 : -1;
            }
            positionFallback(trigger, menu);
          } else if (this.openMenuId() === menu.id) {
            this.openMenuId.set(null);
          }
        },
        { signal }
      );

      trigger.addEventListener(
        'pointerenter',
        () => {
          const currentlyOpen = this.openMenuId();
          if (currentlyOpen && currentlyOpen !== menu.id) {
            closeAllMenus();
            trigger.focus({ preventScroll: true });
            try {
              menu.showPopover();
            } catch {
              // ignore
            }
          }
        },
        { signal }
      );

      trigger.addEventListener(
        'keydown',
        (ev: KeyboardEvent) => {
          if (this.windowBlurred) return;
          if (ev.key === 'ArrowRight') {
            ev.preventDefault();
            moveToTrigger(trigger, 1);
          } else if (ev.key === 'ArrowLeft') {
            ev.preventDefault();
            moveToTrigger(trigger, -1);
          } else if (ev.key === 'ArrowDown' || ev.key === 'Home') {
            ev.preventDefault();
            if (!isMenuOpen(menu)) {
              try {
                menu.showPopover();
              } catch {
                // ignore
              }
            }
            focusMenuItem(menu, 'first');
          } else if (ev.key === 'End') {
            ev.preventDefault();
            if (!isMenuOpen(menu)) {
              try {
                menu.showPopover();
              } catch {
                // ignore
              }
            }
            focusMenuItem(menu, 'last');
          } else if (ev.key === 'Tab') {
            closeAllMenus();
          }
        },
        { signal }
      );

      const list = menu.querySelector<HTMLElement>('[focusgroup~="menu"]');
      if (list) {
        const nativeFocusgroup = 'focusGroup' in HTMLElement.prototype;
        if (!nativeFocusgroup) {
          list.setAttribute('role', 'menu');
          list.querySelectorAll<HTMLButtonElement>('button:not([role])').forEach((item) => {
            item.setAttribute('role', 'menuitem');
          });
        }

        list.addEventListener(
          'keydown',
          (ev: KeyboardEvent) => {
            if (ev.key === 'ArrowRight') {
              ev.preventDefault();
              moveToTrigger(trigger, 1);
              return;
            }
            if (ev.key === 'ArrowLeft') {
              ev.preventDefault();
              moveToTrigger(trigger, -1);
              return;
            }
            if (ev.key === 'Tab') {
              closeAllMenus();
              return;
            }
            if (!nativeFocusgroup && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key)) {
              const items = Array.from(list.querySelectorAll<HTMLButtonElement>('button')).filter(
                (item) => !item.disabled && item.getAttribute('aria-disabled') !== 'true'
              );
              const current = items.indexOf(document.activeElement as HTMLButtonElement);
              if (current < 0 || !items.length) return;
              const nextIdx =
                ev.key === 'Home'
                  ? 0
                  : ev.key === 'End'
                    ? items.length - 1
                    : (current + (ev.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
              ev.preventDefault();
              items[nextIdx].focus({ preventScroll: true });
            }
          },
          { signal }
        );
      }
    }
  }

  private setupToolbarFocusgroupFallback(bar: HTMLElement): (() => void) | undefined {
    if ('focusGroup' in HTMLElement.prototype) return undefined;

    const ac = new AbortController();
    const { signal } = ac;

    const getItems = (): HTMLElement[] =>
      Array.from(bar.querySelectorAll<HTMLElement>('button, input[type="range"]'));

    const syncTabindex = (active?: HTMLElement): void => {
      const items = getItems();
      const target = active && items.includes(active) ? active : items[0];
      for (const el of items) {
        el.tabIndex = el === target ? 0 : -1;
      }
    };

    syncTabindex();

    bar.addEventListener(
      'focusin',
      (ev: FocusEvent) => {
        const target = ev.target as HTMLElement | null;
        if (target && getItems().includes(target)) {
          syncTabindex(target);
        }
      },
      { signal }
    );

    bar.addEventListener(
      'keydown',
      (ev: KeyboardEvent) => {
        if ((ev.target as HTMLElement)?.tagName === 'INPUT') return;
        const items = getItems();
        const current = items.indexOf(document.activeElement as HTMLElement);
        if (current < 0 || !items.length) return;

        const rtl = getComputedStyle(bar).direction === 'rtl';
        let nextIdx = -1;
        if (ev.key === 'ArrowRight') nextIdx = (current + (rtl ? -1 : 1) + items.length) % items.length;
        else if (ev.key === 'ArrowLeft') nextIdx = (current + (rtl ? 1 : -1) + items.length) % items.length;
        else if (ev.key === 'Home') nextIdx = 0;
        else if (ev.key === 'End') nextIdx = items.length - 1;
        else return;

        ev.preventDefault();
        syncTabindex(items[nextIdx]);
        items[nextIdx].focus({ preventScroll: true });
      },
      { signal }
    );

    return () => ac.abort();
  }
}
