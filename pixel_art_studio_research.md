# Investigación y Especificación: Editor de Animación Pixel Art para Videojuegos

Este documento recoge una investigación de las aplicaciones líderes en creación y animación de pixel art para videojuegos, las carencias más repetidas por la comunidad, una lista detallada de funcionalidades por módulos y propuestas de nombres para el proyecto.

---

## 1. Investigación de Mercado: Aplicaciones Referentes

El ecosistema de herramientas de pixel art abarca desde editores ligeros en navegador hasta suites profesionales de escritorio y tablet. A continuación se comparan los principales referentes:

| Aplicación | Plataforma | Modelo | Fortaleza Principal | Limitación Notable |
| :--- | :--- | :--- | :--- | :--- |
| **Aseprite** | Win / macOS / Linux | Pago (~20 USD, código disponible) | Estándar de la industria: línea de tiempo excelente, *linked cels*, tags de animación, scripting en Lua e integración directa con motores (`.aseprite`). | Sin componentes/símbolos instanciables libres (fuera de tilemaps en rejilla), sin hitboxes nativas ni máscaras de recorte completas. |
| **Pixelorama** | Win / macOS / Linux / Web | Gratis y Open Source (Godot) | Alternativa moderna muy completa: efectos no destructivos, capas 3D, tilemaps (ortogonal/isométrico/hex), audio en timeline y compatibilidad `.aseprite`. | Curva de interfaz algo densa; tampoco cuenta con un sistema de componentes reutilizables tipo "prefabs" multi-sprite. |
| **Pyxel Edit** | Win / macOS | Pago | El rey del flujo de **tiles instanciados**: editar un tile actualiza al instante todas sus copias en el mapa. | Desarrollo muy lento/estancado; línea de tiempo de animación básica sin tags avanzados. |
| **Piskel** | Web / Escritorio | Gratis y Open Source | Cero fricción para empezar, vista previa en vivo, exportación rápida a GIF/Sprite Sheet. | Muy limitado en capas, timeline y proyectos complejos de videojuegos. |
| **Pro Motion NG** | Windows | Pago | Precisión profesional para restricciones retro (8/16-bit), paletas indexadas estrictas, mapas de tiles y movimiento de cámara. | Solo Windows; interfaz clásica y curva de aprendizaje elevada. |
| **Pixaki / Pixquare / Resprite** | iPad / Móvil (+ escritorio en Resprite) | Pago / Freemium | Experiencia táctil/lápiz sobresaliente, gestos rápidos, pinceles de *dithering* y UI limpia. | Menos orientados a pipelines técnicos de motores de videojuegos. |
| **GraphicsGale** | Windows | Gratis (Freeware) | Clásico muy ligero para animación tradicional cuadro a cuadro y vista previa en vivo. | Solo Windows, interfaz anticuada y sin ecosistema moderno. |
| **Pixel Composer** | Windows | Gratis / Pago | Flujo basado en nodos para VFX procedurales, partículas, viento e iluminación sobre sprites. | No sustituye a un editor de dibujo tradicional cuadro a cuadro. |

### Oportunidades claras de diferenciación (lo que los artistas piden)

Al revisar peticiones recurrentes de usuarios de Aseprite y desarrolladores indie, surgen huecos que encajan exactamente con tu visión:

> [!TIP]
> **Tu mayor diferenciador potencial** está en combinar la fluidez de un editor clásico de animación con una **librería real de componentes reutilizables (Símbolos/Instancias)** y un **tablero de referencias integrado**, más exportación lista para motores de juego.

1. **Componentes / Símbolos reutilizables (tipo Figma/Flash en pixel art):** En casi todos los editores actuales, si animas una cabeza, un arma, un ojo o un efecto y quieres reutilizarlo en distintos frames o poses, tienes que copiar píxeles (perdiendo el vínculo) o usar *linked cels* muy rígidos. Tener componentes maestros (estáticos o animados) que al editarse actualicen todas sus instancias en cualquier posición/rotación/volteo es una petición masiva.
2. **Tablero de referencias nativo (estilo PureRef integrado):** Poder fijar otros dibujos propios, hojas de personaje, paletas o imágenes externas en paneles flotantes o capas de referencia no exportables, con cuentagotas directo.
3. **Metadatos de juego nativos:** Dibujar *hitboxes*, *hurtboxes*, puntos de anclaje (*sockets* para armas o partículas) y pivotes directamente sobre los fotogramas, exportados junto al JSON del sprite sheet.
4. **Composición moderna no destructiva:** Máscaras de recorte (*clipping masks*), opacidad por grupo de capas y efectos de capa (contorno automático, sombra, *palette swap*) que no destruyan el dibujo original.

---

## 2. Lista Completa de Funcionalidades

Organizada por módulos y etiquetada por prioridad:
- **`MVP`**: Imprescindible para la primera versión funcional.
- **`Core`**: Necesario para que sea competitivo en producción real de videojuegos.
- **`Pro`**: Diferenciadores avanzados para fases posteriores.

### A. Lienzo y Herramientas de Dibujo
- **`MVP`** Lienzo de píxeles con zoom nítido (*nearest-neighbor* sin difuminado), pan fluido y rejilla de píxeles configurable (visible a partir de cierto zoom).
- **`MVP`** Herramientas esenciales: Lápiz (1px y tamaños configurables), Borrador, Bote de pintura (relleno contiguo y global), Cuentagotas, Línea, Rectángulo y Elipse (*pixel-perfect*).
- **`MVP`** Modo **Pixel-Perfect** al dibujar a mano alzada (elimina píxeles dobles/esquinas indeseadas automáticamente).
- **`MVP`** Selecciones: Rectangular, Lazo, Varita mágica (por color), mover/cortar/pegar selección y volteo horizontal/vertical.
- **`MVP`** Deshacer/Rehacer ilimitado (*Undo/Redo*) con historial visible.
- **`Core`** Dibujo en simetría (espejo horizontal, vertical y radial con eje desplazable).
- **`Core`** Pinceles de sombreado (*shading* inteligente por rampa de color), *dithering* (tramado Bayer/personalizado) y pinceles personalizados (capturar cualquier selección como sello/pincel).
- **`Core`** Rotación amigable con pixel art (algoritmo *RotSprite* / *CleanEdge* para evitar deformaciones bruscas).
- **`Core`** Modo *Tiled* (mosaico infinito en X, Y o ambos) para pintar texturas y fondos repetibles sin costuras.
- **`Pro`** Modos de contorno automático en tiempo real y corrección de *jaggies*.

### B. Sistema de Capas y Composición
- **`MVP`** Lista de capas con ordenamiento arrastrando, visibilidad (ojo), bloqueo (candado), renombrado y opacidad por capa.
- **`MVP`** Bloqueo de píxeles transparentes (*Alpha Lock*) para sombrear dentro de la silueta sin salirse.
- **`Core`** Grupos/Carpetas de capas (con visibilidad, bloqueo y opacidad grupal).
- **`Core`** Modos de fusión (*Normal, Multiply, Screen, Overlay, Add, Darken, Lighten*).
- **`Core`** Máscaras de recorte (*Clipping Masks*) para sombrear o aplicar texturas sobre una capa base sin destruirla.
- **`Core`** Capas de tipo especial:
  - **Capa de Referencia** (alta resolución opcional, no se exporta en el sprite final).
  - **Capa de Componente** (contiene instancias de la librería reutilizable).
  - **Capa de Metadatos/Colisiones** (hitboxes, hurtboxes, puntos de anclaje).
- **`Pro`** Efectos de capa no destructivos: Contorno automático (*Outline* interior/exterior), Sombra paralela (*Drop Shadow*), Remapeo de paleta (*Palette Swap* para crear skins/enemigos alternativos).

### C. Fotogramas y Línea de Tiempo (Timeline)
- **`MVP`** Matriz clásica **Capas (filas) × Fotogramas (columnas)** con celdas (*cels*) claras para ver dónde hay contenido, celdas vacías o copias.
- **`MVP`** Operaciones de fotogramas: Añadir, duplicar, eliminar, reordenar arrastrando e insertar fotograma vacío.
- **`MVP`** Duración individual por fotograma (en milisegundos o FPS base con multiplicadores de exposición *1s / 2s / 3s*).
- **`MVP`** Controles de reproducción: Play/Pause, avanzar/retroceder fotograma, bucle normal, bucle *ping-pong* (ida y vuelta) y marcha atrás, con ventana de vista previa flotante a escala real (1x, 2x, 4x) mientras dibujas.
- **`MVP`** **Papel cebolla (Onion Skinning)**: Ver fotogramas anteriores y siguientes con opacidad decreciente y tinte configurable (ej. rojo atrás, azul delante), tanto en capa actual como en todas las capas.
- **`Core`** **Etiquetas de Animación (Tags)**: Agrupar rangos de fotogramas con nombre y color (ej. `Idle` 1–4, `Run` 5–12, `Attack` 13–18), pudiendo reproducir en bucle solo la etiqueta activa.
- **`Core`** **Celdas Enlazadas (Linked Cels)**: Reutilizar exactamente el mismo dibujo a lo largo de varios fotogramas; editar una celda actualiza todas las enlazadas.
- **`Core`** Acciones en lote sobre la línea de tiempo: mover varias celdas a la vez, escalar tiempos de una animación, invertir orden de fotogramas.
- **`Pro`** Pista de audio en la línea de tiempo (para sincronizar ataques, pasos o efectos de sonido con los fotogramas).
- **`Pro`** Interpolación ligera de transformación (mover/rotar una capa o componente entre fotogramas clave manteniendo el ajuste a la cuadrícula de píxeles).

### D. Librería de Componentes Reutilizables y Referencias
- **`MVP`** **Panel de Librería de Proyecto**: Guardar cualquier selección, capa o animación corta como un **Componente Reutilizable** (ej. cabeza, espada, nube, moneda, ojo, partícula).
- **`MVP`** **Panel de Referencias**: Cargar imágenes externas u otros sprites/dibujos del proyecto en un visor acoplable o flotante (con zoom, pan, opacidad, volteo espejo y cuentagotas directo para tomar colores).
- **`Core`** **Instancias Vivas (Símbolos)**: Arrastrar un componente desde la librería al lienzo crea una instancia con posición `(x, y)`, volteo y offset de fotograma propios. Al editar el componente maestro, todas las instancias se actualizan automáticamente (con opción de "desvincular/rasterizar" para hacer variaciones locales).
- **`Core`** **Componentes Animados**: Un componente puede tener su propia mini-línea de tiempo (ej. una antorcha parpadeando en 4 frames o unos ojos parpadeando) que se reproduce dentro de la animación principal.
- **`Core`** **Organización de la Librería**: Carpetas, etiquetas, buscador y librerías globales compartidas entre distintos proyectos (ej. una librería personal de efectos, armas o paletas del mismo juego).
- **`Pro`** **Variantes de Componentes (Paper-Doll / Modular)**: Definir variantes de un componente (ej. `Casco_Hierro`, `Casco_Oro`, `Sin_Casco`) para previsualizar y exportar combinaciones de equipamiento sobre la misma animación base.

### E. Gestión de Color y Paletas
- **`MVP`** Selector de color (HSV/HSL/RGB + código Hex) y paleta de colores del proyecto (añadir, reordenar, eliminar colores).
- **`MVP`** Importación de paletas estándar (`.gpl`, `.pal`, `.hex`, extracción automática desde imagen o integración de presets populares estilo Lospec).
- **`Core`** Modo **Color Indexado** (cambiar un color en la paleta actualiza todos los píxeles de ese índice en todo el proyecto, ideal para iterar paletas y hacer *recolors*).
- **`Core`** Generador de rampas de color (*Hue Shifting* automático hacia tonos fríos en sombras y cálidos en luces).
- **`Pro`** Múltiples paletas por proyecto (*Palette Swaps*) para previsualizar skins de personajes o estados (normal, envenenado, golpeado/flash blanco) en un clic.

### F. Exportación y Flujo para Videojuegos
- **`MVP`** Formato de proyecto propio (abierto/legible, por ejemplo ZIP con JSON + PNGs o formato binario compacto) para guardar capas, timeline, componentes y referencias.
- **`MVP`** Exportador de **Sprite Sheet** (tira horizontal, vertical o empaquetado compacto en rejilla/atlas, con padding/márgenes opcionales).
- **`MVP`** Exportación de **metadatos JSON** (coordenadas de cada frame, duración, tags de animación, pivote) compatible con formatos estándar (Aseprite JSON / TexturePacker / genérico).
- **`MVP`** Exportación a **GIF animado**, **PNG individuales** (secuencia numerada) y escalado entero limpio (1x, 2x, 4x, 8x) para compartir en redes/portfolios.
- **`Core`** **Puntos de pivote/origen** (ej. pies del personaje) y **slices** (recortes para UI 9-slice).
- **`Core`** Exportación de **Hitboxes, Hurtboxes y Sockets** dentro del JSON por fotograma.
- **`Core`** Exportación separada por etiquetas (`personaje_idle.png`, `personaje_run.png`) o por capas (para montar personajes modulares en el motor).
- **`Pro`** Exportadores directos / plugins para **Godot** (`.tres` `SpriteFrames`), **Unity** y **GameMaker**, además de CLI para automatizar la exportación en pipelines de CI/build.

### G. Interfaz y Productividad
- **`MVP`** Tema oscuro cómodo para largas sesiones, lienzo protagonista y paneles plegables/redimensionables (Herramientas, Capas, Paleta, Librería/Referencias, Timeline).
- **`MVP`** Atajos de teclado configurables y ergonómicos (inspirados en estándares de la industria: `B` lápiz, `E` goma, `G` bote, `Alt` cuentagotas, `Espacio` mover lienzo, `,`/`.` cambiar frame, `Enter` reproducir).
- **`Core`** Múltiples pestañas abiertas a la vez (para copiar/referenciar entre varios assets del mismo juego).
- **`Core`** Vista dividida (*Split View*): trabajar con zoom 1600% en un lado mientras ves el sprite al 100% o en contexto de fondo en el otro.
- **`Core`** Autoguardado y recuperación ante cierres inesperados.

---

## 3. Propuestas de Nombres para el Proyecto

Los nombres siguientes buscan ser memorables, fáciles de pronunciar en español e inglés, y distintos a los referentes ya existentes (Aseprite, Pixelorama, Pyxel Edit, Piskel, Pixaki, Pixquare, Resprite).

### Estilo 1: Cortos, modernos y memorables (tipo herramienta indie)
- **Pixloom** *(Pixel + Loom / telar)* — Evoca tejer fotogramas, capas y componentes en un mismo tejido animado. Muy original y fácil de recordar.
- **Celbit** *(Cel de animación + Bit)* — Directo a la esencia: animación por celdas en pixel art.
- **Kroma** / **Kromacel** — Suena a estudio creativo profesional, con foco en color y celdas de animación.
- **Spritly** / **Spritix** — Cercano a *sprite*, ligero y amigable.
- **Pixora** — Suave, moderno y con aire de suite creativa.

### Estilo 2: Orientados a animación, fotogramas y composición
- **Framebit** — Claro al instante: fotogramas + píxeles.
- **Flipdot** *(Flipbook + Dot/Pixel)* — Evoca la sensación táctil de un cuaderno de animación (*flipbook*) en píxeles.
- **OnionBit** — Guiño divertido al *onion skinning* (papel cebolla) y al mundo retro de los bits.
- **ReelPix** — Carrete de animación + píxeles.

### Estilo 3: Enfocados a modularidad, librería y desarrollo de videojuegos
- **SpriteForge** — Fuerte, muy orientado a forjar assets de videojuegos (componentes, sprites, hojas).
- **AtlasPix** — Referencia directa a los *texture atlas* y librerías de assets de videojuegos.
- **ModuPix** — Destaca el enfoque modular y de componentes reutilizables.
- **PixelDeck** — Sugiere tener tu mesa de dibujo + baraja/librería de piezas y referencias a mano.

> [!NOTE]
> **Top 3 recomendados por equilibrio entre identidad, sonoridad y encaje con tu idea:**
> 1. **Pixloom** (el más distintivo y con mejor marca)
> 2. **Celbit** (el más preciso para animación pixel art por capas y cels)
> 3. **SpriteForge** (el más directo para desarrollo de videojuegos)

---

## 4. Enfoque Recomendado por Fases (Roadmap Inicial)

Para que el proyecto avance con solidez sin atascarse por exceso de alcance:

1. **Fase 1 — Motor de Lienzo y Dibujo (MVP Core):** Lienzo nítido con zoom/pan, capas básicas, herramientas esenciales (lápiz pixel-perfect, borrador, bote, selección, cuentagotas), paleta y Undo/Redo.
2. **Fase 2 — Animación y Línea de Tiempo:** Fotogramas, matriz capas × frames, duración por frame, reproducción con vista previa en vivo, *onion skinning* y tags de animación.
3. **Fase 3 — Diferenciador (Librería y Referencias):** Panel de referencias flotante/acoplable + sistema de Componentes Reutilizables (crear, instanciar, editar maestro y actualizar instancias).
4. **Fase 4 — Pipeline de Videojuegos:** Exportación de Sprite Sheet + JSON con metadatos, GIF/PNG, hitboxes/pivotes y guardado/carga completo de proyectos.
