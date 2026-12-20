import { ChangeDetectionStrategy, Component, ElementRef, viewChild } from '@angular/core';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-shortcuts-modal',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="studio-dialog"
      aria-labelledby="shortcuts-title"
      (pointerdown)="onBackdropPointerDown($event)"
      (pointerup)="onBackdropPointerUp($event)"
    >
      <header class="dlg-header">
        <h1 id="shortcuts-title" class="dlg-title">Atajos de teclado — Spritarium</h1>
        <form method="dialog">
          <button type="submit" class="close-btn" aria-label="Cerrar" autofocus>
            <app-icon name="close" [size]="16" />
          </button>
        </form>
      </header>

      <div class="dlg-body">
        <div class="shortcuts-grid">
          <div class="group">
            <h2>Herramientas</h2>
            <dl>
              <div><dt>B</dt><dd>Lápiz</dd></div>
              <div><dt>E</dt><dd>Borrador</dd></div>
              <div><dt>G</dt><dd>Bote de pintura</dd></div>
              <div><dt>I / Alt+clic</dt><dd>Cuentagotas</dd></div>
              <div><dt>L</dt><dd>Línea pixel-perfect</dd></div>
              <div><dt>R / O</dt><dd>Rectángulo / Elipse</dd></div>
              <div><dt>M</dt><dd>Selección y mover instancias</dd></div>
              <div><dt>H / Espacio</dt><dd>Mover lienzo (Pan)</dd></div>
              <div><dt>X</dt><dd>Intercambiar color primario/secundario</dd></div>
            </dl>
          </div>

          <div class="group">
            <h2>Animación y Edición</h2>
            <dl>
              <div><dt>Enter</dt><dd>Reproducir / Pausar animación</dd></div>
              <div><dt>, / .</dt><dd>Fotograma anterior / siguiente</dd></div>
              <div><dt>Ctrl + Z</dt><dd>Deshacer</dd></div>
              <div><dt>Ctrl + Y</dt><dd>Rehacer</dd></div>
              <div><dt>Ctrl + C / V</dt><dd>Copiar / Pegar selección</dd></div>
              <div><dt>Supr</dt><dd>Borrar selección</dd></div>
              <div><dt>Esc</dt><dd>Deseleccionar / Salir de edición de componente</dd></div>
              <div><dt>+ / - / 0</dt><dd>Zoom acercar / alejar / centrar</dd></div>
              <div><dt>Ctrl + S</dt><dd>Guardar proyecto</dd></div>
            </dl>
          </div>
        </div>
      </div>
    </dialog>
  `,
  styles: [`
    .dlg-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px;
      border-bottom: 1px solid var(--border-subtle);
    }

    .dlg-title {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
    }

    .close-btn {
      width: 28px;
      height: 28px;
      border-radius: var(--radius-sm);
      border: none;
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .close-btn:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .dlg-body {
      padding: 16px 18px 20px;
    }

    .shortcuts-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
    }

    .group h2 {
      margin: 0 0 10px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--accent);
    }

    dl {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    dl > div {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 12px;
    }

    dt {
      font-family: var(--font-mono);
      font-size: 11px;
      padding: 2px 6px;
      border-radius: 4px;
      background: var(--bg-surface);
      border: 1px solid var(--border-strong);
      color: var(--text-primary);
      white-space: nowrap;
    }

    dd {
      margin: 0;
      color: var(--text-secondary);
      text-align: right;
    }
  `],
})
export class ShortcutsModalComponent {
  private readonly dialogRef = viewChild.required<ElementRef<HTMLDialogElement>>('dialogEl');
  private pressedOutside = false;

  open(): void {
    this.dialogRef().nativeElement.showModal();
  }

  onBackdropPointerDown(e: PointerEvent): void {
    const d = this.dialogRef().nativeElement;
    const r = d.getBoundingClientRect();
    this.pressedOutside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  }

  onBackdropPointerUp(e: PointerEvent): void {
    const d = this.dialogRef().nativeElement;
    const r = d.getBoundingClientRect();
    const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (this.pressedOutside && outside) {
      d.close();
    }
    this.pressedOutside = false;
  }
}
