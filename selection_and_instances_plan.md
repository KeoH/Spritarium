# Plan de Implementación: UX de Selecciones Booleanas, Movimiento y Manipulación de Instancias de Componentes

Este documento detalla el plan técnico para resolver las fricciones detectadas al usar las herramientas de selección (**Rectángulo**, **Lazo**, **Varita mágica**) y al mover **instancias de componentes reutilizables** en Spritarium.

---

## Diagnóstico del estado actual

1. **Cancelar selección poco intuitivo:**
   - Al hacer clic simple fuera de la selección con `select` (`M`), [canvas-viewport.component.ts](src/app/components/canvas-viewport/canvas-viewport.component.ts) crea una selección nueva de `1×1` píxel en lugar de deseleccionar.
   - Falta el atajo estándar `Ctrl+D` (*Deselect*) y un botón visible **Deseleccionar** en la barra flotante de selección y en el menú *Edit*.
2. **Mover lo seleccionado bloqueado en Lazo (`Q`) y Varita (`W`):**
   - Solo la herramienta `select` (`M`) detecta si el clic cae dentro de la selección para levantarla (`liftSelection`) y arrastrarla. Con `lasso` o `wand`, arrastrar dentro de la selección la reemplaza por una nueva.
   - No hay cursor visual (`cursor: move`) al pasar sobre una selección activa ni movimiento con teclas de flecha (`↑ ↓ ← →`).
3. **Sin operaciones booleanas de selección (añadir / restar / intersectar):**
   - `select`, `lasso` y `wand` siempre sobreescriben `selectionRect` y `selectionMask`.
4. **Mover instancias de componentes es poco descubrible:**
   - Al pulsar `+ Instance` en el panel derecho, el editor sigue en la herramienta activa (ej. Lápiz), por lo que intentar arrastrar la instancia recién creada pinta encima en lugar de moverla.
   - Solo se pueden arrastrar instancias estando en `select` (`M`), sin cambio de cursor al hacer *hover*, sin barra flotante contextual para la instancia seleccionada y sin movimiento con flechas.

---

## Plan por módulos (orden recomendado de implementación)

### 1. Motor de máscaras booleanas (`src/app/core/utils/advanced-pixel-algorithms.ts`)
- Exportar `export type SelectionCombineMode = 'replace' | 'add' | 'subtract' | 'intersect'`.
- Implementar `combineSelectionMasks(currentMask: Uint8Array | null, incomingMask: Uint8Array, mode: SelectionCombineMode, width: number, height: number): SelectionMaskResult | null`:
  - `replace`: devuelve `incomingMask` con su `rect` ajustado.
  - `add` (unión): `out[i] = current[i] | incoming[i]`.
  - `subtract` (resta): `out[i] = current[i] & ~incoming[i]`.
  - `intersect` (intersección): `out[i] = current[i] & incoming[i]`.
  - Recalcular siempre el `Rect` mínimo ajustado a los píxeles seleccionados; si queda vacío, devolver `null`.
- Implementar `invertSelectionMask(currentMask: Uint8Array | null, width: number, height: number): SelectionMaskResult | null`.
- Añadir tests unitarios en `src/app/core/utils/advanced-pixel-algorithms.spec.ts` cubriendo unión (rect + lazo, rect + varita), resta, intersección, inversión y resultado vacío.

### 2. Estado y acciones en el Store (`src/app/core/services/editor-store.service.ts`)
- Añadir signal `selectionMode = signal<SelectionCombineMode>('replace')`.
- Añadir método `applySelectionMask(incomingRect: Rect, incomingMask: Uint8Array, modeOverride?: SelectionCombineMode)`:
  - Si el modo efectivo es `'replace'`, reemplaza directamente.
  - Si es `'add' | 'subtract' | 'intersect'`, convierte `selectionRect` a máscara si `selectionMask` era `null` (`rectToMask`), combina con `combineSelectionMasks` y actualiza `selectionRect` + `selectionMask` (o limpia selección si queda vacía).
- Añadir utilidades de selección:
  - `selectAll()`: selecciona el lienzo completo (`0, 0, w, h`).
  - `invertSelection()`: invierte la selección actual.
  - `nudgeSelection(dx: number, dy: number)`: levanta la selección si aún no es flotante (`liftSelection()`) y la desplaza `(dx, dy)` píxeles.
  - `nudgeSelectedInstance(dx: number, dy: number)`: desplaza la instancia seleccionada `(dx, dy)` píxeles (con snapshot de Undo agrupado/limpio).
- Mejorar `instantiateComponent(compId, allFrames)`:
  - Al crear una instancia, cambiar automáticamente a la herramienta de movimiento/selección (`move` o `select`) y dejar la instancia seleccionada para poder arrastrarla al instante.
- Añadir tests unitarios en `src/app/core/services/editor-store.service.spec.ts`.

### 3. Herramienta Move dedicada + Interacción fluida en el Lienzo (`toolbar.component.ts` y `canvas-viewport.component.ts`)
- **Opción recomendada (estándar Aseprite / Photoshop):** Añadir herramienta dedicada **`Move` (`V`)** en `ToolType` y en `ToolbarComponent` (junto a `Select`, `Lasso`, `Wand`) para mover:
  - Selecciones activas / flotantes.
  - Instancias de componentes (con prioridad al hacer clic sobre una instancia o arrastrar la seleccionada).
  - Contenido de la capa activa si no hay selección ni instancia bajo el cursor.
- **Cancelar selección de forma natural:**
  - En `select` (`M`): si el usuario hace clic sin arrastrar fuera de la selección (distancia `< 1` píxel y sin modificador `Ctrl`/`Shift`), **deselecciona** (`clearSelection()`) en lugar de crear una selección `1×1`.
  - Si había una selección flotante activa, clic fuera la confirma (*commit*) y deselecciona limpiamente.
  - En `lasso` (`Q`): si el trazo tiene `< 3` puntos (clic simple fuera), deselecciona.
  - Añadir botón visible **Deselect (`Esc` / `Ctrl+D`)** en la barra flotante de selección del lienzo.
- **Mover selección desde cualquiera de las 3 herramientas (`M`, `Q`, `W`) y con `Move` (`V`):**
  - Al pasar el ratón por encima de una selección activa (sin pulsar modificadores booleanos), mostrar `cursor: move`.
  - Al arrastrar desde dentro de la selección (con `select`, `lasso`, `wand` o `move` y sin `Ctrl`/`Shift`), levantar automáticamente (`liftSelection()`) y mover la selección flotante.
- **Aumentar / Restar / Intersectar selección:**
  - En `select`, `lasso` y `wand`:
    - **`Ctrl` o `Shift` + trazar/clic** → modo temporal **Añadir (`add`)** (suma el nuevo rectángulo, lazo o varita a la selección actual).
    - **`Ctrl+Shift`** o botón en barra superior → **Restar (`subtract`)** / **Intersectar (`intersect`)** (evitando colisión con `Alt` que es el cuentagotas rápido).
    - Mostrar feedback visual en el cursor/HUD (`+ Add`, `- Subtract`, `∩ Intersect`) mientras se mantiene el modificador.
    - Al arrastrar un rectángulo en modo `add`/`subtract`, mostrar una vista previa punteada del rectángulo nuevo sin destruir la selección previa hasta soltar (`pointerup`).
- **Mover y manipular instancias de componentes con claridad:**
  - Corregir `findInstanceAt` para comprobar visibilidad/bloqueo heredado de grupos padre y orden de capas correcto.
  - Mostrar contorno *hover* sutil + `cursor: move` al pasar sobre una instancia con `Move` (`V`) o `Select` (`M`).
  - Cuando hay una instancia seleccionada (`store.selectedInstance()`), renderizar marco destacado con manijas en esquinas y una **barra flotante contextual de instancia** en el lienzo con: nombre, `(X, Y)`, `Flip H/V`, `Edit Master`, `Rasterize`, `Delete` y `Done (Esc)`.
  - Al hacer clic en una instancia en la lista del Right Dock (`selectInstanceOnCanvas`), activar la herramienta `Move` (`V`) para poder arrastrarla o moverla con flechas inmediatamente.

### 4. Controles en Topbar, Menús, Atajos, i18n y Manual de Usuario
- **`topbar.component.ts`:**
  - Cuando la herramienta activa sea `select`, `lasso` o `wand`, mostrar selector compacto de modo booleano: **Replace / Add (+) / Subtract (−) / Intersect (∩)**, más botones rápidos **All (`Ctrl+A`)**, **Invert (`Ctrl+Shift+I`)** y **Deselect (`Ctrl+D`)**.
  - En el menú **Edit**: añadir *Select All (`Ctrl+A`)*, *Deselect (`Ctrl+D`)* e *Invert Selection (`Ctrl+Shift+I`)*.
- **`app.ts` (atajos de teclado):**
  - `V` → herramienta `Move`.
  - `Ctrl+D` → `clearSelection()` (previniendo el diálogo de marcadores del navegador).
  - `Ctrl+A` → `selectAll()`.
  - `Ctrl+Shift+I` → `invertSelection()`.
  - `Escape` → cancela selección activa **o** deselecciona instancia activa (`selectedInstanceId.set(null)`).
  - `ArrowUp / ArrowDown / ArrowLeft / ArrowRight` (y `+ Shift` para saltos de `4px` u `8px`) → mueve la selección activa (`nudgeSelection`) o la instancia seleccionada (`nudgeSelectedInstance`).
- **`translations.en.ts` y `translations.es.ts`:** añadir claves nuevas en ambos idiomas con paridad 1:1.
- **`shortcuts-modal.component.ts`, `help-guide-modal.component.ts` y `README.md`:** documentar los nuevos atajos (`V`, `Ctrl+D`, `Ctrl+A`, `Ctrl+Shift+I`, `Ctrl`/`Shift` para sumar selección, flechas para mover selección/instancias).

---

## Criterios de verificación (para la próxima sesión)
1. Trazar un rectángulo → pulsar `Ctrl` (o `Shift`) y trazar un lazo o hacer clic con varita → ambos se unen en una sola máscara continua.
2. Arrastrar desde dentro de la selección (incluso estando en Lazo o Varita) → levanta y mueve los píxeles seleccionados; las flechas los desplazan píxel a píxel.
3. Clic fuera sin arrastrar, `Esc`, `Ctrl+D` o botón *Deselect* → cancela la selección limpiamente sin dejar un píxel `1×1`.
4. Crear o seleccionar una instancia de componente → queda lista para arrastrar en el lienzo (con *hover*, cursor `move`, flechas y barra flotante de instancia).
5. `npm run test:ci` y `npm run build` pasan con 0 errores y 0 advertencias.
