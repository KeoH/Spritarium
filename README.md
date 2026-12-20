# Spritarium

**Pixel Art & Sprite Animation Studio built for Game Development** — powered by **Angular 22** and **Tauri 2**.

Spritarium combines pixel-perfect drawing tools, non-destructive layer compositing, matrix timeline animation, reusable animated components with a cross-project global library, a PureRef-style reference board, and a full game-dev export pipeline (hitboxes, hurtboxes, sockets, pivots, 9-slice, Sprite Sheet + JSON, Animated GIF, PNG & PNG Sequence) in a fast, dark-themed native desktop & web studio.

![Spritarium Main Studio](docs/screenshots/editor-overview.png)

---

## Screenshot Gallery

| Welcome Screen | Reusable & Animated Components Library |
| :---: | :---: |
| ![Welcome Screen](docs/screenshots/welcome.png) | ![Components & Global Library](docs/screenshots/components-library.png) |

| Game Dev Export Pipeline (`Ctrl+E`) | Built-In Searchable User Guide (`F1`) |
| :---: | :---: |
| ![Export Modal](docs/screenshots/export-modal.png) | ![User Guide](docs/screenshots/help-guide.png) |

| Bilingual Settings & Workspace Preferences (`Ctrl+,`) |
| :---: |
| ![Settings Modal](docs/screenshots/settings-i18n.png) |

---

## Features

### 1. Canvas & 15 Pixel Art Tools
- **Core Drawing**: **Pencil** (`B`) with **Pixel-Perfect** corner cleanup, **Eraser** (`E`), **Paint Bucket** (`G`) with **Contiguous** and **Global** color-replace modes, **Eyedropper** (`I` or `Alt+Click`), and pixel-accurate **Line** (`L`), **Rectangle** (`R`), and **Ellipse** (`O`) shapes (outline or filled).
- **Precision Selections**: **Rect Select** (`M`), **Polygon Lasso** (`Q`) with live polyline preview, and **Magic Wand** (`W`, contiguous or global) with accurate pixel-mask perimeter rendering and floating selections.
- **Artistic Brushes**:
  - **Dither Brush** (`D`) with canvas-aligned **Bayer 2×2**, **Bayer 4×4**, and **Checker** patterns.
  - **Shading Brush** (`S`) with **Lighten** and **Darken** modes that step along palette luminance (or hue-shifted fallback) with per-stroke deduplication.
  - **Custom Brush** (`U`) captured from any selection or layer with ghost hover preview and size badge.
- **Transformations & Symmetry**:
  - **RotSprite Rotation** (`-90°`, `-45°`, `-15°`, `+15°`, `+45°`, `+90°`, or custom angle) using EPX/Scale2x clean rotation.
  - Real-time **Horizontal (X)** and **Vertical (Y) Symmetry**.
  - **Tiled Wrap Mode** (`Off`, `Tile X`, `Tile Y`, `Tile XY`) with faint neighbor previews and seamless edge-wrapping strokes.
- **Navigation**: **Pan / Hand** (`H` or hold `Space`), pixel grid overlay, and crisp integer zoom controls (`+`, `-`, `0` fit).

### 2. Layers & Non-Destructive Composition
- **Layer Hierarchy**: Pixel layers, collapsible **Layer Groups / Folders**, and dedicated **Metadata Layers** (excluded from pixel export).
- **Drag & Drop Reordering** across the layer stack with nested group indentation and cycle-safe parent assignment.
- **7 Blend Modes**: `Normal`, `Multiply`, `Screen`, `Overlay`, `Add`, `Darken`, and `Lighten`.
- **Clipping Masks** and **Alpha Lock** for clean non-destructive shading and highlights.
- Per-layer opacity, visibility, lock, duplicate, and merge-down operations.

### 3. Animation & Matrix Timeline
- **Layers × Frames Matrix**: Inspect and jump to any layer/frame intersection, reorder frames via **Drag & Drop**, and set per-frame durations (ms) or apply timing across all frames.
- **Linked Cels**: Link cels across frames on a layer with color-coded chain badges so edits propagate automatically; unlink any cel when introducing a variation.
- **Frame Range Selection & Batch Actions**: `Shift+Click` frame headers to select ranges and run **Link Cels**, **Reverse Frames**, **Scale Timing** (`0.5×`, `1.5×`, `2×`), **Duplicate Range**, or **Clear Cels**.
- **Animation Tags & Playback**: Define named, color-coded animation loops (e.g. `Idle`, `Walk`, `Jump`, `Attack`), preview with **Forward**, **Reverse**, or **Ping-Pong** modes, **Onion Skinning** (configurable prev/next frames, opacity, tint, loop), and a live **Animation Preview Window**.

### 4. Reusable & Animated Components + Global Library
- **Component Masters & Live Instances**: Turn any selection or layer into a reusable master component and place live instances across frames with independent position, `flipX`/`flipY`, opacity, `frameOffset`, and `animated` toggles — or rasterize back to pixels.
- **Animated Components & Mini-Timeline**: Double-click or edit a component master to animate multi-frame props/VFX (sparkles, flames, weapons) in a dedicated **Component Animation Timeline**.
- **Cross-Project Global Library**: Organize components by **folders** and **tags**, filter instantly, and save/import components across projects via IndexedDB-backed persistent storage.

### 5. Reference Board & Floating PureRef Window
- Load external reference images (PNG/JPG/WebP) or snapshot the active canvas frame.
- Inspect with independent zoom, horizontal flip, and **direct click-to-eyedropper** color picking.
- Toggle **Canvas Reference Overlay** with customizable opacity, scale, and X/Y offsets, or pop out a draggable **Floating Reference Window** right over the viewport.

### 6. Color & Palettes
- Built-in presets (**Sweetie 16**, **PICO-8**, **Endesga 32**, **Game Boy**, **Spritarium 16**), primary/secondary color swap (`X`), and **Drag & Drop swatch reordering**.
- **Import & Export Palettes**: Read `.gpl` (GIMP/Aseprite), `.pal` (JASC-PAL), and `.hex` (Lospec) palettes; export `.gpl` and `.hex`.
- **Extract Palette from Image** and one-click **Hue-Shifted Ramp Generator** for vibrant shadows and highlights.
- **Indexed Color Mode**: Live-recolor matching pixels across all frames and components when editing a palette swatch.

### 7. Game Dev Pipeline & Multi-Format Export
- **In-Canvas Game Metadata Tool (`K`) & Inspector**:
  - **Pivot / Origin** anchor point (cyan crosshair).
  - Per-frame **Hitboxes** (red) and **Hurtboxes** (green) with names, bounds, and interactive drag creation/repositioning.
  - Per-frame **Sockets** (amber attachment points for weapons, muzzles, VFX).
  - Project-level **9-Slice** guides (violet) for scalable pixel-art UI panels.
- **Export Asset Modal (`Ctrl+E`)**:
  - **Sprite Sheet (PNG + JSON)** with Horizontal, Vertical, or Compact Grid layouts, integer scale (`1×`, `2×`, `4×`, `8×`), padding, and optional Aseprite/Godot/Unity-compatible JSON metadata including durations, tags, pivot, hitboxes, hurtboxes, sockets, and 9-slices.
  - **PNG Sequence** (numbered frame files).
  - **Animated GIF** (GIF89a with per-frame timing and transparency).
  - **Single PNG** (active frame).
  - **Batch Splitting**: Export separate files **by Animation Tag** (`splitByTag`) and/or **by visible Pixel Layer** (`splitByLayer`).

### 8. Productivity, i18n & Desktop Experience
- **Resizable & Collapsible Workspace**: Drag splitters between the canvas, right dock (`240–480px`), and timeline (`150–420px`) or collapse panels for maximum drawing space.
- **100-Step Visual Undo/Redo History**: Browse labeled snapshots in the History dock tab and jump directly to any state.
- **Autosave & Crash Recovery**: Debounced IndexedDB recovery snapshots with automatic `localStorage` fallback and a one-click Restore / Discard recovery banner & welcome card.
- **Bilingual UI (English / Español)**: English by default with instant live language switching in **Settings** (`Ctrl+,`), including a complete bilingual **10-topic Searchable User Guide** (`F1`).
- **Native Desktop Integration (Tauri 2)**: Frameless custom titlebar, native file dialogs, direct save/save-as, recent projects tracking, and unsaved-changes close guard.

### 9. AI Agent Control (Native `spritarium --mcp` + Live Bridge)
- Connect external AI agents (Antigravity, Claude Code, Cursor, Claude Desktop, Gemini CLI) directly with the installed app — **no Node.js required**: `spritarium --mcp`.
- An optional standalone Node.js MCP server is also included in `mcp-server/`.
- Secured localhost-only JSON-RPC bridge (`127.0.0.1`) with automatic Bearer token auth (`~/.spritarium/bridge.json`, `0600`), live on/off toggle, and auto-detected config preview/copy in **Settings (`Ctrl+,`)**.
- **26 hybrid MCP tools** covering every studio capability, atomic `batch` undo, direct-to-disk exports, and native PNG `image/png` visual feedback via `spritarium_render_preview`.
- See [docs/ai-agent-mcp.md](docs/ai-agent-mcp.md) for setup instructions and full tool documentation.

---

## Keyboard Shortcuts

| Category | Shortcut | Action |
| :--- | :--- | :--- |
| **Drawing Tools** | `B` / `E` / `G` / `I` | Pencil / Eraser / Paint Bucket / Eyedropper (`Alt+Click`) |
| **Shapes** | `L` / `R` / `O` | Line / Rectangle / Ellipse |
| **Selections** | `M` / `Q` / `W` | Rect Select / Polygon Lasso / Magic Wand |
| **Artistic & Pipeline** | `D` / `S` / `U` / `K` | Dither / Shading / Custom Brush / Game Metadata |
| **Navigation & Color** | `H` or `Space` / `X` | Pan canvas / Swap primary & secondary colors |
| **Zoom** | `+` / `-` / `0` | Zoom in / Zoom out / Fit to canvas |
| **Edit** | `Ctrl+Z` / `Ctrl+Y` | Undo / Redo (`Ctrl+Shift+Z`) |
| **Clipboard** | `Ctrl+C` / `Ctrl+V` / `Del` / `Esc` | Copy / Paste / Delete selection / Clear or exit component edit |
| **Animation** | `Enter` / `,` / `.` | Play-Pause / Previous frame / Next frame |
| **File & Studio** | `Ctrl+Shift+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+E` | New / Open / Save (`Ctrl+Shift+S` Save As) / Export |
| **Help & Settings** | `Ctrl+,` / `F1` / `?` | Settings / User Guide / Keyboard Shortcuts |

---

## Getting Started

### Prerequisites
- **Node.js** `22+` and `npm`
- **Rust toolchain** (only required for building/running the native Tauri desktop app)

### Install Dependencies

```bash
npm install
```

### Run Web Development Server

```bash
npm start
```

Open `http://localhost:4200/` in your browser.

### Run Native Desktop App (Tauri)

```bash
npm run tauri:dev
```

### Run Tests & Typecheck

```bash
# Run full unit test suite (Vitest + coverage)
npm run test:ci

# Typecheck Angular templates & TypeScript
npx ngc --noEmit -p tsconfig.app.json
```

### Build for Production

```bash
# Production web bundle (outputs to dist/spritarium/)
npm run build

# Native desktop installer/binary (Tauri)
npm run tauri:build
```

---

## Tech Stack
- **Frontend**: Angular 22 (standalone components, Signals, OnPush), TypeScript 6, SCSS
- **Desktop**: Tauri 2 (`@tauri-apps/api`, `plugin-dialog`, `plugin-fs`)
- **Testing**: Vitest + jsdom (`@angular/build:unit-test`)
