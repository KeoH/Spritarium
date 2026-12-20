import { ChangeDetectionStrategy, Component, HostListener, inject, viewChild } from '@angular/core';
import { CanvasViewportComponent } from './components/canvas-viewport/canvas-viewport.component';
import { ExportModalComponent } from './components/modals/export-modal.component';
import { NewProjectModalComponent } from './components/modals/new-project-modal.component';
import { ShortcutsModalComponent } from './components/modals/shortcuts-modal.component';
import { RightDockComponent } from './components/right-dock/right-dock.component';
import { TimelineComponent } from './components/timeline/timeline.component';
import { ToolbarComponent } from './components/toolbar/toolbar.component';
import { TopbarComponent } from './components/topbar/topbar.component';
import { EditorStoreService } from './core/services/editor-store.service';
import { FileIoService } from './core/services/file-io.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    TopbarComponent,
    ToolbarComponent,
    CanvasViewportComponent,
    RightDockComponent,
    TimelineComponent,
    NewProjectModalComponent,
    ExportModalComponent,
    ShortcutsModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly store = inject(EditorStoreService);
  private readonly fileIo = inject(FileIoService);

  private readonly newModal = viewChild.required(NewProjectModalComponent);
  private readonly exportModal = viewChild.required(ExportModalComponent);
  private readonly shortcutsModal = viewChild.required(ShortcutsModalComponent);

  openNewProject(): void {
    this.newModal().open();
  }

  openExport(): void {
    this.exportModal().open();
  }

  openShortcuts(): void {
    this.shortcutsModal().open();
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(ev: KeyboardEvent): void {
    const target = ev.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      return;
    }

    // Do not intercept shortcuts while a modal dialog is open
    if (document.querySelector('dialog[open]')) return;

    const ctrl = ev.ctrlKey || ev.metaKey;
    const key = ev.key.toLowerCase();

    if (ctrl && key === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) this.store.redo();
      else this.store.undo();
      return;
    }
    if (ctrl && key === 'y') {
      ev.preventDefault();
      this.store.redo();
      return;
    }
    if (ctrl && key === 'c') {
      ev.preventDefault();
      this.store.copySelection();
      return;
    }
    if (ctrl && key === 'v') {
      ev.preventDefault();
      this.store.pasteClipboard();
      return;
    }
    if (ctrl && key === 's') {
      ev.preventDefault();
      this.store.commitFloatingSelection(true);
      void this.fileIo.saveProjectFile(this.store.project()).then((ok) => {
        if (ok) this.store.statusMessage.set(`Proyecto "${this.store.project().name}" guardado`);
      });
      return;
    }

    if (ctrl) return;

    switch (key) {
      case 'b':
        this.store.activeTool.set('pencil');
        break;
      case 'e':
        this.store.activeTool.set('eraser');
        break;
      case 'g':
        this.store.activeTool.set('bucket');
        break;
      case 'i':
        this.store.activeTool.set('eyedropper');
        break;
      case 'l':
        this.store.activeTool.set('line');
        break;
      case 'r':
        this.store.activeTool.set('rect');
        break;
      case 'o':
        this.store.activeTool.set('ellipse');
        break;
      case 'm':
        this.store.activeTool.set('select');
        break;
      case 'h':
        this.store.activeTool.set('pan');
        break;
      case 'x':
        this.store.swapColors();
        break;
      case ',':
        this.store.stepFrame(-1);
        break;
      case '.':
        this.store.stepFrame(1);
        break;
      case 'enter':
        ev.preventDefault();
        this.store.togglePlayback();
        break;
      case 'delete':
      case 'backspace':
        if (this.store.selectionRect() || this.store.floatingSelection()) {
          ev.preventDefault();
          this.store.deleteSelection();
        } else if (this.store.selectedInstanceId()) {
          ev.preventDefault();
          this.store.deleteInstance(this.store.selectedInstanceId()!);
        }
        break;
      case 'escape':
        if (this.store.selectionRect() || this.store.floatingSelection()) {
          this.store.clearSelection();
        } else if (this.store.selectedInstanceId()) {
          this.store.selectedInstanceId.set(null);
        } else if (this.store.editingComponentId()) {
          this.store.exitComponentEditMode();
        }
        break;
      case '+':
      case '=':
        this.store.zoom.update((z) => Math.min(40, z + 2));
        break;
      case '-':
        this.store.zoom.update((z) => Math.max(1, z - 2));
        break;
      case '0':
        this.store.pan.set({ x: 0, y: 0 });
        this.store.zoom.set(
          this.store.computeIdealZoom(this.store.activeCanvasWidth(), this.store.activeCanvasHeight())
        );
        break;
      case '?':
        this.openShortcuts();
        break;
    }
  }
}
