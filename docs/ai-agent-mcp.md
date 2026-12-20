# AI Agent Control for Spritarium (MCP Server + Live Bridge)

Spritarium exposes a **100% real-time, localhost-only control interface** for external AI agents (Antigravity, Claude Code, Cursor, Claude Desktop, Gemini CLI, etc.) via the **Model Context Protocol (MCP)**.

## Architecture

1. **Tauri Local Bridge (`src-tauri/src/agent_bridge.rs`)**:
   - Binds strictly to `127.0.0.1` (preferred port `42891`, automatic ephemeral fallback if busy).
   - Protected by a cryptographically random **Bearer token** generated on startup (constant-time verification).
   - Writes atomic discovery metadata to `~/.spritarium/bridge.json` (`0600` permissions on Unix) and deletes it cleanly on disable or exit.
   - Controlled live from **Settings (`Ctrl+,`) → AI Agent Control (MCP Bridge)**.
2. **Angular Command Dispatcher (`src/app/core/agent/`)**:
   - Routes all 26 command domains into `EditorStoreService`, `FileIoService`, `GlobalLibraryService`, and `I18nService`.
   - Supports atomic `batch` operations collapsed into a **single `Ctrl+Z` undo step**.
   - Also exposed in web mode (`npm start`) as `window.__SPRITARIUM_AGENT__`.
3. **Standalone MCP Server (`mcp-server/`)**:
   - Communicates via `stdio` with any MCP-compatible client.
   - Auto-discovers `~/.spritarium/bridge.json` and transparently retries if Spritarium restarts or rotates the token.
   - Returns **native PNG `image/png` blocks** from `spritarium_render_preview` so multimodal models can visually inspect their pixel art.

## Configure Your AI Client

### Installed Desktop App (Recommended — zero dependencies, no Node.js needed)

The installed `spritarium` binary includes a native MCP `stdio` server via `--mcp`.
Open **Settings (`Ctrl+,`) → AI Agent Control (MCP Bridge)** to preview and copy the exact configuration for your installation (it automatically detects `.deb`/`.rpm` system installs, `.AppImage`, or dev binaries):

```json
{
  "mcpServers": {
    "spritarium": {
      "command": "spritarium",
      "args": ["--mcp"]
    }
  }
}
```

### Optional Node.js Standalone Server (`mcp-server/`)

If you prefer running the standalone Node/TypeScript MCP server from this repository:

```bash
npm run mcp:install
npm run mcp:build
```

```json
{
  "mcpServers": {
    "spritarium": {
      "command": "node",
      "args": ["/absolute/path/to/spritarium/mcp-server/dist/index.js"]
    }
  }
}
```

### Environment Variables (optional)

| Variable | Description |
| :--- | :--- |
| `SPRITARIUM_BRIDGE_FILE` | Override path to `bridge.json` discovery file |
| `SPRITARIUM_AGENT_PORT` | Override preferred localhost port in Spritarium |
| `SPRITARIUM_BRIDGE_URL` | Direct bridge URL (bypasses discovery file in MCP server) |
| `SPRITARIUM_BRIDGE_TOKEN` | Direct Bearer token (used with `SPRITARIUM_BRIDGE_URL`) |

## MCP Tools (26 Hybrid Tools)

| Category | Tool | Description |
| :--- | :--- | :--- |
| **Inspection** | `spritarium_get_state` | Full studio & project snapshot |
| **Visual Feedback** | `spritarium_render_preview` | Returns PNG `image/png` preview (frame, component, or spritesheet) |
| **Pixels** | `spritarium_read_pixels` | ASCII grid, sparse pixels, base64 RGBA, bounds & histogram |
| **Project** | `spritarium_project` | New, demo, open, save (no dialog), close, rename, resize, configure |
| **Drawing** | `spritarium_draw_grid` | Paint 2D ASCII/token grid with `paletteMap` in one call |
| | `spritarium_draw_pixels` | Set/erase explicit pixel coordinates |
| | `spritarium_draw_shape` | Line, rect, ellipse, polygon (outline/filled) |
| | `spritarium_draw_stroke` | Pencil, eraser, dither, shading, custom brush |
| | `spritarium_draw_fill` | Contiguous flood fill or global color replace |
| | `spritarium_draw_transform_cel` | Shift, outline, replace color, clear, import image |
| **Selection** | `spritarium_selection` | Rect, lasso, wand, all, lift, move, commit, copy, paste, flip, RotSprite |
| **Brushes** | `spritarium_custom_brush` | Capture from selection/layer, define from grid, or clear |
| **Layers** | `spritarium_layer` | Pixel/group/metadata layers, blend modes, clipping, reorder, merge, flatten |
| **Timeline** | `spritarium_frame` | Select, add, delete, reorder, durations, reverse, scale, duplicate range |
| | `spritarium_cel_link` | Link/unlink cels across frames |
| | `spritarium_tag` | Add/update/delete/select animation tags |
| | `spritarium_playback` | Play/pause/step/mode & onion skinning |
| **Color** | `spritarium_palette` | Presets, eyedropper, hue-shifted ramps, extract, indexed live recolor, GPL/HEX I/O |
| **Components** | `spritarium_component` | Create, edit, animate & sync with cross-project Global Library |
| | `spritarium_instance` | Place, select, update, delete, or rasterize instances |
| **Game Metadata** | `spritarium_metadata` | Pivot, hitboxes, hurtboxes, sockets, 9-slices |
| **References** | `spritarium_reference` | Load image, snapshot frame, overlay & floating window |
| **History** | `spritarium_history` | List, undo, redo, jump to step |
| **Export** | `spritarium_export` | Direct-to-disk Sprite Sheet (+JSON), GIF, PNG, PNG Sequence |
| **UI** | `spritarium_ui` | Active tool/options, zoom/pan/grid, panels, language (en/es), modals |
| **Batch** | `spritarium_batch` | Atomic multi-command execution collapsed into 1 undo step |
