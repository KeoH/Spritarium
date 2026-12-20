use std::io::{BufRead, Write};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::Mutex;

use crate::agent_bridge::{BridgeDiscovery, resolve_discovery_path};

const MCP_PROTOCOL_VERSION: &str = "2024-11-05";
const DEFAULT_RPC_TIMEOUT_MS: u64 = 30_000;

const AGENT_WORKFLOW_GUIDE: &str = r#"# Spritarium AI Agent Workflow Guide

Spritarium is a live pixel art & sprite animation studio controlled via MCP.

## Recommended Workflow
1. **Inspect**: Call `spritarium_get_state` to see the current project, layers, frames, palette, and active selection.
2. **Plan & Batch**: Group related edits into `spritarium_batch` (e.g. create layers, draw art, add outline, set pivot/hitboxes) with `singleUndo: true` so the user can revert your entire step with a single Ctrl+Z.
3. **Draw with Grids**: Prefer `spritarium_draw_grid` for characters, props, and icons — author clean 2D ASCII rows paired with a `paletteMap`, using `.` for transparent pixels.
4. **Add Polish**: Use `spritarium_draw_transform_cel` (`action: "outline"`) for crisp 1px outlines, `spritarium_palette` (`generate_hue_ramp`) for vibrant shadows/highlights, and `spritarium_draw_stroke` (`tool: "shading"` or `"dither"`) for texture.
5. **Animate**: Use `spritarium_frame` (`duplicateCurrent: true`) + `spritarium_draw_transform_cel` (`shift`) or localized `draw_grid` edits. Organize loops with `spritarium_tag`.
6. **Visual Verification**: Call `spritarium_render_preview` (with `includeMetadata: true` when placing hitboxes/hurtboxes/sockets/pivot) to inspect the actual rendered PNG and iterate if anything looks off.
7. **Export**: Use `spritarium_export` with `outputPath` or `outputDir` to write Sprite Sheets (+ JSON), GIFs, PNGs, or PNG sequences directly to disk with no blocking dialogs.

## Raw RPC Method Names (for `spritarium_batch`)
`state.get`, `preview.render`, `pixels.read`, `project.action`, `draw.grid`, `draw.pixels`, `draw.shape`, `draw.stroke`, `draw.fill`, `draw.transform_cel`, `selection.action`, `custom_brush.action`, `layer.action`, `frame.action`, `cel_link.action`, `tag.action`, `playback.action`, `palette.action`, `component.action`, `instance.action`, `metadata.action`, `reference.action`, `history.action`, `export.asset`, `ui.action`.
"#;

#[derive(Debug, Clone)]
pub struct BridgeClientError {
  pub code: String,
  pub message: String,
}

impl BridgeClientError {
  fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
    Self {
      code: code.into(),
      message: message.into(),
    }
  }
}

#[derive(Debug, Clone)]
struct ConnectionInfo {
  url: String,
  token: String,
}

#[derive(Debug, Deserialize)]
struct RpcHttpEnvelope {
  ok: bool,
  #[serde(default)]
  result: Option<Value>,
  #[serde(default)]
  error: Option<Value>,
}

pub struct BridgeHttpClient {
  discovery_path: PathBuf,
  fixed_url: Option<String>,
  fixed_token: Option<String>,
  cached: Mutex<Option<ConnectionInfo>>,
  timeout_ms: u64,
}

impl BridgeHttpClient {
  pub fn from_env() -> Self {
    let url = std::env::var("SPRITARIUM_BRIDGE_URL")
      .ok()
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty());
    let token = std::env::var("SPRITARIUM_BRIDGE_TOKEN")
      .ok()
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty());
    Self {
      discovery_path: resolve_discovery_path(),
      fixed_url: url,
      fixed_token: token,
      cached: Mutex::new(None),
      timeout_ms: DEFAULT_RPC_TIMEOUT_MS,
    }
  }

  #[cfg(test)]
  pub fn with_discovery_path(discovery_path: PathBuf) -> Self {
    Self {
      discovery_path,
      fixed_url: None,
      fixed_token: None,
      cached: Mutex::new(None),
      timeout_ms: 5_000,
    }
  }

  async fn resolve_connection(&self, force_reload: bool) -> Result<ConnectionInfo, BridgeClientError> {
    if let (Some(url), Some(token)) = (&self.fixed_url, &self.fixed_token) {
      return Ok(ConnectionInfo {
        url: url.trim_end_matches('/').to_string(),
        token: token.clone(),
      });
    }

    if !force_reload
      && let Some(cached) = self.cached.lock().await.clone()
    {
      return Ok(cached);
    }

    let raw = std::fs::read_to_string(&self.discovery_path).map_err(|_| {
      BridgeClientError::new(
        "BRIDGE_NOT_FOUND",
        format!(
          "Spritarium bridge is not running or disabled (could not read '{}'). Open Spritarium and verify \"Enable local agent bridge\" is turned on in Settings.",
          self.discovery_path.display()
        ),
      )
    })?;

    let parsed: BridgeDiscovery = serde_json::from_str(&raw).map_err(|err| {
      BridgeClientError::new(
        "INVALID_DISCOVERY",
        format!(
          "Bridge discovery file '{}' is invalid JSON: {err}",
          self.discovery_path.display()
        ),
      )
    })?;

    let info = ConnectionInfo {
      url: parsed.url.trim_end_matches('/').to_string(),
      token: parsed.token,
    };
    *self.cached.lock().await = Some(info.clone());
    Ok(info)
  }

  fn parse_host_port(url: &str) -> Result<(String, u16), BridgeClientError> {
    let stripped = url
      .strip_prefix("http://")
      .ok_or_else(|| BridgeClientError::new("INVALID_URL", format!("Only http:// bridge URLs are supported, got '{url}'.")))?;
    let authority = stripped.split('/').next().unwrap_or(stripped);
    let (host, port_str) = authority
      .rsplit_once(':')
      .ok_or_else(|| BridgeClientError::new("INVALID_URL", format!("Missing port in bridge URL '{url}'.")))?;
    let port = port_str
      .parse::<u16>()
      .map_err(|_| BridgeClientError::new("INVALID_URL", format!("Invalid port in bridge URL '{url}'.")))?;
    Ok((host.to_string(), port))
  }

  async fn post_rpc_once(
    &self,
    conn: &ConnectionInfo,
    method: &str,
    params: &Value,
  ) -> Result<(u16, String), std::io::Error> {
    let (host, port) = Self::parse_host_port(&conn.url)
      .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidInput, e.message))?;

    let body = serde_json::to_vec(&json!({
      "method": method,
      "params": params,
      "timeoutMs": self.timeout_ms,
    }))
    .unwrap_or_else(|_| b"{}".to_vec());

    let mut stream = tokio::time::timeout(
      Duration::from_secs(5),
      TcpStream::connect((host.as_str(), port)),
    )
    .await
    .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "connect timeout"))??;

    let req_head = format!(
      "POST /rpc HTTP/1.1\r\nHost: {host}:{port}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
      conn.token,
      body.len()
    );
    stream.write_all(req_head.as_bytes()).await?;
    stream.write_all(&body).await?;
    stream.flush().await?;

    let mut raw = Vec::new();
    tokio::time::timeout(
      Duration::from_millis(self.timeout_ms + 5_000),
      stream.read_to_end(&mut raw),
    )
    .await
    .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "read timeout"))??;

    let text = String::from_utf8_lossy(&raw).into_owned();
    let Some((head, resp_body)) = text.split_once("\r\n\r\n") else {
      return Err(std::io::Error::new(
        std::io::ErrorKind::InvalidData,
        "Malformed HTTP response from Spritarium bridge",
      ));
    };

    let status_code = head
      .lines()
      .next()
      .and_then(|line| line.split_whitespace().nth(1))
      .and_then(|code| code.parse::<u16>().ok())
      .unwrap_or(500);

    let body_slice = if let Some(cl) = head.lines().find_map(|line| {
      let (k, v) = line.split_once(':')?;
      if k.trim().eq_ignore_ascii_case("content-length") {
        v.trim().parse::<usize>().ok()
      } else {
        None
      }
    }) {
      resp_body.chars().take(cl).collect::<String>()
    } else {
      resp_body.to_string()
    };

    Ok((status_code, body_slice))
  }

  pub async fn call(&self, method: &str, params: Value) -> Result<Value, BridgeClientError> {
    let mut retried = false;
    let can_reload = self.fixed_url.is_none() || self.fixed_token.is_none();

    loop {
      let conn = self.resolve_connection(retried).await?;
      let (status, body) = match self.post_rpc_once(&conn, method, &params).await {
        Ok(res) => res,
        Err(err) => {
          if !retried && can_reload {
            retried = true;
            *self.cached.lock().await = None;
            continue;
          }
          return Err(BridgeClientError::new(
            "BRIDGE_UNREACHABLE",
            format!(
              "Could not connect to Spritarium bridge at {} ({err}). Make sure Spritarium is running and the AI Agent Bridge is enabled in Settings.",
              conn.url
            ),
          ));
        }
      };

      if status == 401 && !retried && self.fixed_token.is_none() {
        retried = true;
        *self.cached.lock().await = None;
        continue;
      }

      let parsed: RpcHttpEnvelope = serde_json::from_str(&body).map_err(|_| {
        BridgeClientError::new(
          "INVALID_RESPONSE",
          format!("Invalid JSON response from Spritarium bridge (HTTP {status})."),
        )
      })?;

      if status >= 400 || !parsed.ok {
        let code = parsed
          .error
          .as_ref()
          .and_then(|e| e.get("code"))
          .and_then(|c| c.as_str())
          .map(|s| s.to_string())
          .unwrap_or_else(|| format!("HTTP_{status}"));
        let message = parsed
          .error
          .as_ref()
          .and_then(|e| e.get("message"))
          .and_then(|m| m.as_str())
          .map(|s| s.to_string())
          .unwrap_or_else(|| format!("Spritarium command '{method}' failed (HTTP {status})."));
        return Err(BridgeClientError::new(code, message));
      }

      return Ok(parsed.result.unwrap_or(Value::Null));
    }
  }
}

struct ToolSpec {
  name: &'static str,
  rpc_method: &'static str,
  description: &'static str,
  schema: fn() -> Value,
}

fn point_schema() -> Value {
  json!({
    "type": "object",
    "properties": {
      "x": { "type": "number" },
      "y": { "type": "number" }
    },
    "required": ["x", "y"]
  })
}

fn rect_schema() -> Value {
  json!({
    "type": "object",
    "properties": {
      "x": { "type": "number" },
      "y": { "type": "number" },
      "w": { "type": "number" },
      "h": { "type": "number" }
    },
    "required": ["x", "y", "w", "h"]
  })
}

fn tool_specs() -> &'static [ToolSpec] {
  static SPECS: &[ToolSpec] = &[
    ToolSpec {
      name: "spritarium_get_state",
      rpc_method: "state.get",
      description: "Inspect the full current Spritarium studio state: active project dimensions, layers, frames, tags, palette, components, instances, game metadata (pivot/hitboxes/hurtboxes/sockets/9-slices), references, active tool, selection, viewport, and history.",
      schema: || json!({ "type": "object", "properties": {} }),
    },
    ToolSpec {
      name: "spritarium_render_preview",
      rpc_method: "preview.render",
      description: "Render a crisp nearest-neighbor PNG preview of a frame, component, or sprite sheet so you can visually inspect your pixel art.",
      schema: || json!({
        "type": "object",
        "properties": {
          "target": { "type": "string", "enum": ["frame", "component", "spritesheet"] },
          "frameIndex": { "type": "integer", "minimum": 0 },
          "onlyLayerId": { "type": "string" },
          "componentId": { "type": "string" },
          "componentFrameIndex": { "type": "integer", "minimum": 0 },
          "scale": { "type": "integer", "minimum": 1, "maximum": 32 },
          "background": { "type": "string", "description": "\"checker\" (default), \"transparent\", or hex color like \"#1a1c2c\"" },
          "includeGrid": { "type": "boolean" },
          "includeMetadata": { "type": "boolean", "description": "Overlay pivot, hitboxes, hurtboxes, sockets & 9-slices" },
          "layout": { "type": "string", "enum": ["horizontal", "vertical", "grid"] },
          "padding": { "type": "integer", "minimum": 0 },
          "tagId": { "type": ["string", "null"] }
        }
      }),
    },
    ToolSpec {
      name: "spritarium_read_pixels",
      rpc_method: "pixels.read",
      description: "Read pixel data from a composed frame, specific layer cel, or component in compact ASCII grid, sparse pixel list, or base64 RGBA format, along with opaque bounds and color histogram.",
      schema: || json!({
        "type": "object",
        "properties": {
          "target": { "type": "string", "enum": ["frame", "layer", "component"] },
          "frameIndex": { "type": "integer", "minimum": 0 },
          "layerId": { "type": "string" },
          "componentId": { "type": "string" },
          "componentFrameIndex": { "type": "integer", "minimum": 0 },
          "rect": rect_schema(),
          "format": { "type": "string", "enum": ["ascii", "sparse", "rgba_b64"] },
          "maxPixels": { "type": "integer", "minimum": 1, "maximum": 20000 }
        }
      }),
    },
    ToolSpec {
      name: "spritarium_project",
      rpc_method: "project.action",
      description: "Manage Spritarium project lifecycle: new, load_demo, open, save (dialog-free when path provided), close, rename, resize, configure (colorMode/tiledMode), recovery, or list_recent.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["new", "load_demo", "open", "save", "close", "rename", "resize", "configure", "recovery", "list_recent"] },
          "name": { "type": "string" },
          "width": { "type": "integer", "minimum": 1, "maximum": 1024 },
          "height": { "type": "integer", "minimum": 1, "maximum": 1024 },
          "path": { "type": "string" },
          "saveAs": { "type": "boolean" },
          "palettePreset": { "type": "string" },
          "palette": { "type": "array", "items": { "type": "string" } },
          "colorMode": { "type": "string", "enum": ["rgba", "indexed"] },
          "tiledMode": { "type": "string", "enum": ["none", "x", "y", "both"] },
          "mode": { "type": "string", "enum": ["canvas", "scale"] },
          "anchor": { "type": "string", "enum": ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"] },
          "subAction": { "type": "string", "enum": ["status", "restore", "dismiss"] }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_draw_grid",
      rpc_method: "draw.grid",
      description: "Paint an entire 2D pixel grid in one call using rows of characters/tokens and a paletteMap (e.g. {\".\":null,\"o\":\"#1a1c2c\",\"g\":\"#38d9a9\"}). \".\" defaults to transparent. Best tool for authoring crisp pixel art sprites.",
      schema: || json!({
        "type": "object",
        "properties": {
          "frameIndex": { "type": "integer", "minimum": 0 },
          "layerId": { "type": "string" },
          "x": { "type": "integer" },
          "y": { "type": "integer" },
          "rows": { "type": "array", "items": { "type": "string" }, "minItems": 1 },
          "paletteMap": { "type": "object", "additionalProperties": { "type": ["string", "null"] } },
          "delimiter": { "type": "string", "enum": ["char", "whitespace"] },
          "clearFirst": { "type": "boolean" },
          "replaceMode": { "type": "string", "enum": ["over", "replace"] },
          "mirrorX": { "type": "boolean" },
          "mirrorY": { "type": "boolean" },
          "tiledMode": { "type": "string", "enum": ["none", "x", "y", "both"] }
        },
        "required": ["rows", "paletteMap"]
      }),
    },
    ToolSpec {
      name: "spritarium_draw_pixels",
      rpc_method: "draw.pixels",
      description: "Set or erase an explicit list of pixels [{ x, y, color, alpha? }]. Pass color: null or \"transparent\" to erase.",
      schema: || json!({
        "type": "object",
        "properties": {
          "frameIndex": { "type": "integer", "minimum": 0 },
          "layerId": { "type": "string" },
          "pixels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "x": { "type": "integer" },
                "y": { "type": "integer" },
                "color": { "type": ["string", "null"] },
                "alpha": { "type": "number", "minimum": 0, "maximum": 255 }
              },
              "required": ["x", "y", "color"]
            }
          },
          "mirrorX": { "type": "boolean" },
          "mirrorY": { "type": "boolean" },
          "tiledMode": { "type": "string", "enum": ["none", "x", "y", "both"] }
        },
        "required": ["pixels"]
      }),
    },
    ToolSpec {
      name: "spritarium_draw_shape",
      rpc_method: "draw.shape",
      description: "Draw a pixel-accurate geometric shape: line, rect, ellipse, or polygon (outline or filled).",
      schema: || json!({
        "type": "object",
        "properties": {
          "frameIndex": { "type": "integer", "minimum": 0 },
          "layerId": { "type": "string" },
          "shape": { "type": "string", "enum": ["line", "rect", "ellipse", "polygon"] },
          "x0": { "type": "number" },
          "y0": { "type": "number" },
          "x1": { "type": "number" },
          "y1": { "type": "number" },
          "points": { "type": "array", "items": point_schema() },
          "color": { "type": ["string", "null"] },
          "filled": { "type": "boolean" },
          "brushSize": { "type": "integer", "minimum": 1, "maximum": 32 },
          "mirrorX": { "type": "boolean" },
          "mirrorY": { "type": "boolean" },
          "tiledMode": { "type": "string", "enum": ["none", "x", "y", "both"] }
        },
        "required": ["shape", "color"]
      }),
    },
    ToolSpec {
      name: "spritarium_draw_stroke",
      rpc_method: "draw.stroke",
      description: "Apply a freehand interpolated stroke using pencil, eraser, dither (bayer2/bayer4/checker), shading (lighten/darken along palette ramp), or custom-brush.",
      schema: || json!({
        "type": "object",
        "properties": {
          "frameIndex": { "type": "integer", "minimum": 0 },
          "layerId": { "type": "string" },
          "tool": { "type": "string", "enum": ["pencil", "eraser", "dither", "shading", "custom-brush"] },
          "points": { "type": "array", "items": point_schema(), "minItems": 1 },
          "color": { "type": ["string", "null"] },
          "secondaryColor": { "type": ["string", "null"] },
          "brushSize": { "type": "integer", "minimum": 1, "maximum": 32 },
          "pixelPerfect": { "type": "boolean" },
          "ditherPattern": { "type": "string", "enum": ["bayer2", "bayer4", "checker"] },
          "shadingMode": { "type": "string", "enum": ["lighten", "darken"] },
          "mirrorX": { "type": "boolean" },
          "mirrorY": { "type": "boolean" },
          "tiledMode": { "type": "string", "enum": ["none", "x", "y", "both"] }
        },
        "required": ["tool", "points"]
      }),
    },
    ToolSpec {
      name: "spritarium_draw_fill",
      rpc_method: "draw.fill",
      description: "Flood fill (contiguous) or global color replace at (x, y). Pass color: null to erase matching region.",
      schema: || json!({
        "type": "object",
        "properties": {
          "frameIndex": { "type": "integer", "minimum": 0 },
          "layerId": { "type": "string" },
          "x": { "type": "integer" },
          "y": { "type": "integer" },
          "color": { "type": ["string", "null"] },
          "contiguous": { "type": "boolean" }
        },
        "required": ["x", "y", "color"]
      }),
    },
    ToolSpec {
      name: "spritarium_draw_transform_cel",
      rpc_method: "draw.transform_cel",
      description: "High-level cel pixel operations: shift (move pixels with optional wrap), outline (1px 4/8-conn outside/inside outline), replace_color (cel/layer/project scope), clear, or import_image (from disk path or dataUrl).",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["shift", "outline", "replace_color", "clear", "import_image"] },
          "frameIndex": { "type": "integer", "minimum": 0 },
          "layerId": { "type": "string" },
          "dx": { "type": "integer" },
          "dy": { "type": "integer" },
          "wrap": { "type": "boolean" },
          "color": { "type": "string" },
          "connectivity": { "type": "integer", "enum": [4, 8] },
          "inside": { "type": "boolean" },
          "oldColor": { "type": "string" },
          "newColor": { "type": "string" },
          "scope": { "type": "string", "enum": ["cel", "layer", "project"] },
          "path": { "type": "string" },
          "dataUrl": { "type": "string" },
          "x": { "type": "integer" },
          "y": { "type": "integer" },
          "width": { "type": "integer" },
          "height": { "type": "integer" },
          "createLayer": { "type": "boolean" },
          "layerName": { "type": "string" }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_selection",
      rpc_method: "selection.action",
      description: "Create, manipulate, copy/paste, flip, or RotSprite-rotate selections.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["rect", "lasso", "wand", "all", "clear", "lift", "move", "commit", "delete", "copy", "paste", "flip", "rotate"] },
          "x": { "type": "integer" },
          "y": { "type": "integer" },
          "w": { "type": "integer" },
          "h": { "type": "integer" },
          "dx": { "type": "integer" },
          "dy": { "type": "integer" },
          "points": { "type": "array", "items": point_schema() },
          "contiguous": { "type": "boolean" },
          "tolerance": { "type": "number", "minimum": 0, "maximum": 255 },
          "axis": { "type": "string", "enum": ["h", "v"] },
          "angleDeg": { "type": "number" }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_custom_brush",
      rpc_method: "custom_brush.action",
      description: "Capture a custom brush from the active selection/layer, define one directly from a pixel grid, or clear it.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["capture", "set", "clear"] },
          "name": { "type": "string" },
          "rows": { "type": "array", "items": { "type": "string" } },
          "paletteMap": { "type": "object", "additionalProperties": { "type": ["string", "null"] } }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_layer",
      rpc_method: "layer.action",
      description: "Manage layers, groups, and metadata layers: create, update, select, duplicate, delete, move, reorder, merge_down, flatten.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["create", "update", "select", "duplicate", "delete", "move", "reorder", "merge_down", "flatten"] },
          "layerId": { "type": "string" },
          "type": { "type": "string", "enum": ["pixel", "group", "metadata"] },
          "name": { "type": "string" },
          "visible": { "type": "boolean" },
          "locked": { "type": "boolean" },
          "alphaLock": { "type": "boolean" },
          "opacity": { "type": "number", "minimum": 0, "maximum": 1 },
          "parentId": { "type": ["string", "null"] },
          "collapsed": { "type": "boolean" },
          "blendMode": { "type": "string", "enum": ["normal", "multiply", "screen", "overlay", "add", "darken", "lighten"] },
          "clippingMask": { "type": "boolean" },
          "direction": { "type": "string", "enum": ["up", "down"] },
          "fromTopIndex": { "type": "integer", "minimum": 0 },
          "toTopIndex": { "type": "integer", "minimum": 0 }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_frame",
      rpc_method: "frame.action",
      description: "Manage animation frames and timeline batch operations.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["select", "add", "delete", "reorder", "set_duration", "apply_duration_all", "clear_cel", "reverse_range", "scale_durations", "clear_cel_range", "duplicate_range"] },
          "frameIndex": { "type": "integer", "minimum": 0 },
          "layerId": { "type": "string" },
          "duplicateCurrent": { "type": "boolean" },
          "count": { "type": "integer", "minimum": 1, "maximum": 64 },
          "durationMs": { "type": "number", "minimum": 20, "maximum": 5000 },
          "fromIndex": { "type": "integer", "minimum": 0 },
          "toIndex": { "type": "integer", "minimum": 0 },
          "factor": { "type": "number", "exclusiveMinimum": 0 }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_cel_link",
      rpc_method: "cel_link.action",
      description: "Link or unlink cels across multiple frames on a layer so pixel edits automatically propagate.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["link", "unlink"] },
          "layerId": { "type": "string" },
          "frameIndices": { "type": "array", "items": { "type": "integer", "minimum": 0 } },
          "frameIndex": { "type": "integer", "minimum": 0 }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_tag",
      rpc_method: "tag.action",
      description: "Manage named animation tags (e.g. Idle, Walk, Attack): add, update, delete, or set_active.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["add", "update", "delete", "set_active"] },
          "tagId": { "type": ["string", "null"] },
          "name": { "type": "string" },
          "fromFrame": { "type": "integer", "minimum": 0 },
          "toFrame": { "type": "integer", "minimum": 0 },
          "color": { "type": "string" }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_playback",
      rpc_method: "playback.action",
      description: "Control animation playback (play, pause, toggle, step, set_mode) and configure onion skinning.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["play", "pause", "toggle", "step", "set_mode", "configure_onion_skin"] },
          "delta": { "type": "integer" },
          "mode": { "type": "string", "enum": ["forward", "reverse", "pingpong"] },
          "enabled": { "type": "boolean" },
          "prevFrames": { "type": "integer", "minimum": 0, "maximum": 8 },
          "nextFrames": { "type": "integer", "minimum": 0, "maximum": 8 },
          "opacity": { "type": "number", "minimum": 0.05, "maximum": 1 },
          "tint": { "type": "boolean" },
          "allLayers": { "type": "boolean" },
          "inFront": { "type": "boolean" },
          "loop": { "type": "boolean" }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_palette",
      rpc_method: "palette.action",
      description: "Manage active colors and project palette (presets, eyedropper, hue ramps, extract, indexed live recolor, .gpl/.pal/.hex I/O).",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["set_colors", "swap", "eyedropper", "add", "remove", "set", "reorder", "replace", "apply_preset", "list_presets", "generate_hue_ramp", "extract_from_frame", "import_file", "export_file"] },
          "primary": { "type": "string" },
          "secondary": { "type": ["string", "boolean"] },
          "color": { "type": "string" },
          "colors": { "type": "array", "items": { "type": "string" } },
          "index": { "type": "integer", "minimum": 0 },
          "fromIndex": { "type": "integer", "minimum": 0 },
          "toIndex": { "type": "integer", "minimum": 0 },
          "presetId": { "type": "string" },
          "baseColor": { "type": "string" },
          "darkSteps": { "type": "integer", "minimum": 0, "maximum": 8 },
          "lightSteps": { "type": "integer", "minimum": 0, "maximum": 8 },
          "frameIndex": { "type": "integer", "minimum": 0 },
          "maxColors": { "type": "integer", "minimum": 1, "maximum": 64 },
          "apply": { "type": "boolean" },
          "replace": { "type": "boolean" },
          "x": { "type": "integer" },
          "y": { "type": "integer" },
          "path": { "type": "string" },
          "format": { "type": "string", "enum": ["gpl", "hex"] }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_component",
      rpc_method: "component.action",
      description: "Create, edit, animate, and organize reusable components & the cross-project Global Library.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["create_from_selection", "create_blank", "update_meta", "delete", "enter_edit", "exit_edit", "select_frame", "add_frame", "delete_frame", "set_frame_duration", "save_to_global", "import_from_global", "delete_from_global", "list_global"] },
          "componentId": { "type": "string" },
          "globalId": { "type": "string" },
          "name": { "type": "string" },
          "width": { "type": "integer", "minimum": 1, "maximum": 128 },
          "height": { "type": "integer", "minimum": 1, "maximum": 128 },
          "folder": { "type": "string" },
          "tags": { "type": "array", "items": { "type": "string" } },
          "frameIndex": { "type": "integer", "minimum": 0 },
          "duplicateCurrent": { "type": "boolean" },
          "durationMs": { "type": "number", "minimum": 20, "maximum": 5000 }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_instance",
      rpc_method: "instance.action",
      description: "Place, select, transform, delete, or rasterize live component instances on frames.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["instantiate", "select", "update", "delete", "rasterize"] },
          "componentId": { "type": "string" },
          "instanceId": { "type": ["string", "null"] },
          "layerId": { "type": "string" },
          "allFrames": { "type": "boolean" },
          "x": { "type": "integer" },
          "y": { "type": "integer" },
          "flipX": { "type": "boolean" },
          "flipY": { "type": "boolean" },
          "opacity": { "type": "number", "minimum": 0, "maximum": 1 },
          "frameOffset": { "type": "integer" },
          "animated": { "type": "boolean" }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_metadata",
      rpc_method: "metadata.action",
      description: "Manage game-dev metadata: project pivot, per-frame hitboxes & hurtboxes, sockets, and 9-slice guides.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["set_pivot", "add_box", "update_box", "delete_box", "add_socket", "update_socket", "delete_socket", "add_slice", "update_slice", "delete_slice", "set_overlay", "set_submode", "select"] },
          "frameIndex": { "type": "integer", "minimum": 0 },
          "kind": { "type": "string", "enum": ["hitbox", "hurtbox"] },
          "id": { "type": ["string", "null"] },
          "name": { "type": "string" },
          "x": { "type": "integer" },
          "y": { "type": "integer" },
          "w": { "type": "integer", "minimum": 1 },
          "h": { "type": "integer", "minimum": 1 },
          "left": { "type": "integer", "minimum": 0 },
          "right": { "type": "integer", "minimum": 0 },
          "top": { "type": "integer", "minimum": 0 },
          "bottom": { "type": "integer", "minimum": 0 },
          "color": { "type": "string" },
          "preset": { "type": "string", "enum": ["center", "bottom-center"] },
          "clear": { "type": "boolean" },
          "visible": { "type": "boolean" },
          "submode": { "type": "string", "enum": ["hitbox", "hurtbox", "socket", "pivot", "slice"] }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_reference",
      rpc_method: "reference.action",
      description: "Manage reference images & PureRef-style floating reference window.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["add_from_file", "add_from_data_url", "snapshot_frame", "update", "delete", "set_floating"] },
          "referenceId": { "type": ["string", "null"] },
          "path": { "type": "string" },
          "dataUrl": { "type": "string" },
          "name": { "type": "string" },
          "width": { "type": "integer" },
          "height": { "type": "integer" },
          "opacity": { "type": "number", "minimum": 0.05, "maximum": 1 },
          "flipX": { "type": "boolean" },
          "showOnCanvas": { "type": "boolean" },
          "canvasOffsetX": { "type": "integer" },
          "canvasOffsetY": { "type": "integer" },
          "canvasScale": { "type": "number", "minimum": 0.1, "maximum": 10 }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_history",
      rpc_method: "history.action",
      description: "Inspect undo/redo history or perform undo, redo, or jump directly to any history snapshot index.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["list", "undo", "redo", "jump"] },
          "steps": { "type": "integer", "minimum": 1, "maximum": 100 },
          "index": { "type": "integer", "minimum": 0 }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_export",
      rpc_method: "export.asset",
      description: "Export Sprite Sheet (PNG + JSON), Animated GIF, single PNG, or PNG Sequence directly to disk (no OS dialogs) or return base64.",
      schema: || json!({
        "type": "object",
        "properties": {
          "format": { "type": "string", "enum": ["spritesheet", "gif", "png", "png-sequence"] },
          "outputPath": { "type": "string" },
          "outputDir": { "type": "string" },
          "returnBase64": { "type": "boolean" },
          "layout": { "type": "string", "enum": ["horizontal", "vertical", "grid"] },
          "scale": { "type": "integer", "enum": [1, 2, 4, 8] },
          "padding": { "type": "integer", "minimum": 0 },
          "includeJson": { "type": "boolean" },
          "tagId": { "type": ["string", "null"] },
          "splitByTag": { "type": "boolean" },
          "splitByLayer": { "type": "boolean" },
          "includeMetadata": { "type": "boolean" }
        },
        "required": ["format"]
      }),
    },
    ToolSpec {
      name: "spritarium_ui",
      rpc_method: "ui.action",
      description: "Control the Spritarium UI: active tool, tool options, zoom/pan/grid/preview viewport, right dock/timeline layout, language (en/es), and modals.",
      schema: || json!({
        "type": "object",
        "properties": {
          "action": { "type": "string", "enum": ["set_tool", "set_tool_options", "set_viewport", "set_layout", "set_language", "open_modal", "close_modals"] },
          "tool": { "type": "string", "enum": ["pencil", "eraser", "bucket", "eyedropper", "line", "rect", "ellipse", "select", "lasso", "wand", "dither", "shading", "custom-brush", "collision", "pan"] },
          "brushSize": { "type": "integer", "minimum": 1, "maximum": 32 },
          "pixelPerfect": { "type": "boolean" },
          "shapeFilled": { "type": "boolean" },
          "mirrorX": { "type": "boolean" },
          "mirrorY": { "type": "boolean" },
          "bucketContiguous": { "type": "boolean" },
          "wandContiguous": { "type": "boolean" },
          "ditherPattern": { "type": "string", "enum": ["bayer2", "bayer4", "checker"] },
          "shadingMode": { "type": "string", "enum": ["lighten", "darken"] },
          "metadataSubmode": { "type": "string", "enum": ["hitbox", "hurtbox", "socket", "pivot", "slice"] },
          "showMetadataOverlay": { "type": "boolean" },
          "zoom": { "type": "number", "minimum": 1, "maximum": 40 },
          "panX": { "type": "number" },
          "panY": { "type": "number" },
          "fit": { "type": "boolean" },
          "showGrid": { "type": "boolean" },
          "showPreviewWindow": { "type": "boolean" },
          "previewScale": { "type": "integer", "minimum": 1, "maximum": 12 },
          "rightDockTab": { "type": "string", "enum": ["layers", "components", "references", "history"] },
          "rightDockCollapsed": { "type": "boolean" },
          "rightDockWidth": { "type": "integer", "minimum": 240, "maximum": 480 },
          "timelineCollapsed": { "type": "boolean" },
          "timelineHeight": { "type": "integer", "minimum": 150, "maximum": 420 },
          "reset": { "type": "boolean" },
          "language": { "type": "string", "enum": ["en", "es"] },
          "modal": { "type": "string", "enum": ["new-project", "export", "shortcuts", "about", "settings", "help"] },
          "sectionId": { "type": "string" }
        },
        "required": ["action"]
      }),
    },
    ToolSpec {
      name: "spritarium_batch",
      rpc_method: "batch",
      description: "Execute multiple Spritarium RPC commands in sequence. By default wraps the entire batch into a SINGLE undo step (singleUndo: true) so Ctrl+Z reverts the whole batch cleanly.",
      schema: || json!({
        "type": "object",
        "properties": {
          "commands": {
            "type": "array",
            "minItems": 1,
            "items": {
              "type": "object",
              "properties": {
                "method": { "type": "string" },
                "params": { "type": "object" }
              },
              "required": ["method"]
            }
          },
          "singleUndo": { "type": "boolean" },
          "undoLabel": { "type": "string" },
          "stopOnError": { "type": "boolean" }
        },
        "required": ["commands"]
      }),
    },
  ];
  SPECS
}

fn jsonrpc_ok(id: Value, result: Value) -> Value {
  json!({
    "jsonrpc": "2.0",
    "id": id,
    "result": result,
  })
}

fn jsonrpc_error(id: Value, code: i64, message: impl Into<String>) -> Value {
  json!({
    "jsonrpc": "2.0",
    "id": id,
    "error": {
      "code": code,
      "message": message.into(),
    },
  })
}

fn tool_error_result(err: &BridgeClientError) -> Value {
  let payload = serde_json::to_string_pretty(&json!({
    "ok": false,
    "code": err.code,
    "message": err.message,
  }))
  .unwrap_or_else(|_| err.message.clone());

  json!({
    "isError": true,
    "content": [
      { "type": "text", "text": payload }
    ]
  })
}

fn resources_list() -> Value {
  json!({
    "resources": [
      {
        "uri": "spritarium://state",
        "name": "state",
        "description": "Live JSON snapshot of the open Spritarium project, layers, frames, tags, palette, components, and metadata.",
        "mimeType": "application/json"
      },
      {
        "uri": "spritarium://palettes/presets",
        "name": "palette-presets",
        "description": "Built-in pixel art palette presets available in Spritarium (Sweetie 16, PICO-8, Endesga 32, Game Boy, Spritarium 16).",
        "mimeType": "application/json"
      },
      {
        "uri": "spritarium://guide/agent-workflow",
        "name": "agent-workflow-guide",
        "description": "Concise best-practices guide for AI agents authoring pixel art and animations in Spritarium.",
        "mimeType": "text/markdown"
      }
    ]
  })
}

fn prompts_list() -> Value {
  json!({
    "prompts": [
      {
        "name": "create_sprite_asset",
        "description": "Create a complete game-ready pixel art sprite asset with layered art, outline, pivot, hitboxes, and visual inspection.",
        "arguments": [
          { "name": "subject", "required": true },
          { "name": "width", "required": false },
          { "name": "height", "required": false },
          { "name": "palettePreset", "required": false },
          { "name": "animations", "required": false }
        ]
      },
      {
        "name": "animate_character_cycle",
        "description": "Animate a multi-frame sprite cycle on the currently open Spritarium project and verify it with preview renders.",
        "arguments": [
          { "name": "cycleName", "required": true },
          { "name": "frameCount", "required": false },
          { "name": "durationMs", "required": false }
        ]
      }
    ]
  })
}

pub async fn handle_jsonrpc_message(msg: Value, client: &BridgeHttpClient) -> Option<Value> {
  let id = msg.get("id").cloned();
  let method = msg.get("method").and_then(|m| m.as_str()).unwrap_or("");
  let params = msg.get("params").cloned().unwrap_or_else(|| json!({}));

  // Notifications have no id and expect no response
  let Some(id) = id else {
    return None;
  };

  let response = match method {
    "initialize" => {
      let requested_ver = params
        .get("protocolVersion")
        .and_then(|v| v.as_str())
        .unwrap_or(MCP_PROTOCOL_VERSION);
      jsonrpc_ok(
        id,
        json!({
          "protocolVersion": if requested_ver.is_empty() { MCP_PROTOCOL_VERSION } else { requested_ver },
          "capabilities": {
            "tools": { "listChanged": false },
            "resources": { "listChanged": false },
            "prompts": { "listChanged": false }
          },
          "serverInfo": {
            "name": "spritarium",
            "version": env!("CARGO_PKG_VERSION")
          }
        }),
      )
    }
    "ping" => jsonrpc_ok(id, json!({})),
    "tools/list" => {
      let tools: Vec<Value> = tool_specs()
        .iter()
        .map(|spec| {
          json!({
            "name": spec.name,
            "description": spec.description,
            "inputSchema": (spec.schema)(),
          })
        })
        .collect();
      jsonrpc_ok(id, json!({ "tools": tools }))
    }
    "tools/call" => {
      let Some(tool_name) = params.get("name").and_then(|v| v.as_str()) else {
        return Some(jsonrpc_error(id, -32602, "Missing tool 'name'."));
      };
      let Some(spec) = tool_specs().iter().find(|s| s.name == tool_name) else {
        return Some(jsonrpc_error(id, -32602, format!("Unknown tool: '{tool_name}'.")));
      };
      let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));

      match client.call(spec.rpc_method, args).await {
        Ok(res) => {
          if spec.name == "spritarium_render_preview" {
            let b64 = res.get("base64").and_then(|v| v.as_str()).unwrap_or("");
            let src_w = res.get("sourceWidth").and_then(|v| v.as_u64()).unwrap_or(0);
            let src_h = res.get("sourceHeight").and_then(|v| v.as_u64()).unwrap_or(0);
            let w = res.get("width").and_then(|v| v.as_u64()).unwrap_or(0);
            let h = res.get("height").and_then(|v| v.as_u64()).unwrap_or(0);
            let mut info = json!({
              "target": res.get("target").cloned().unwrap_or(json!("frame")),
              "sourceSize": format!("{src_w}x{src_h}"),
              "renderedSize": format!("{w}x{h}"),
              "scale": res.get("scale").cloned().unwrap_or(json!(1)),
            });
            if let Some(meta) = res.get("metadata") {
              info["metadata"] = meta.clone();
            }
            jsonrpc_ok(
              id,
              json!({
                "content": [
                  { "type": "image", "data": b64, "mimeType": "image/png" },
                  { "type": "text", "text": serde_json::to_string_pretty(&info).unwrap_or_default() }
                ]
              }),
            )
          } else {
            let text = serde_json::to_string_pretty(&res).unwrap_or_else(|_| res.to_string());
            jsonrpc_ok(
              id,
              json!({
                "content": [
                  { "type": "text", "text": text }
                ]
              }),
            )
          }
        }
        Err(err) => jsonrpc_ok(id, tool_error_result(&err)),
      }
    }
    "resources/list" => jsonrpc_ok(id, resources_list()),
    "resources/read" => {
      let uri = params.get("uri").and_then(|u| u.as_str()).unwrap_or("");
      match uri {
        "spritarium://guide/agent-workflow" => jsonrpc_ok(
          id,
          json!({
            "contents": [
              {
                "uri": uri,
                "mimeType": "text/markdown",
                "text": AGENT_WORKFLOW_GUIDE
              }
            ]
          }),
        ),
        "spritarium://state" => match client.call("state.get", json!({})).await {
          Ok(state) => jsonrpc_ok(
            id,
            json!({
              "contents": [
                {
                  "uri": uri,
                  "mimeType": "application/json",
                  "text": serde_json::to_string_pretty(&state).unwrap_or_default()
                }
              ]
            }),
          ),
          Err(err) => jsonrpc_error(id, -32000, err.message),
        },
        "spritarium://palettes/presets" => {
          match client.call("palette.action", json!({ "action": "list_presets" })).await {
            Ok(presets) => jsonrpc_ok(
              id,
              json!({
                "contents": [
                  {
                    "uri": uri,
                    "mimeType": "application/json",
                    "text": serde_json::to_string_pretty(&presets).unwrap_or_default()
                  }
                ]
              }),
            ),
            Err(err) => jsonrpc_error(id, -32000, err.message),
          }
        }
        _ => jsonrpc_error(id, -32002, format!("Unknown resource URI: '{uri}'.")),
      }
    }
    "prompts/list" => jsonrpc_ok(id, prompts_list()),
    "prompts/get" => {
      let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
      let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
      match name {
        "create_sprite_asset" => {
          let subject = args.get("subject").and_then(|v| v.as_str()).unwrap_or("sprite");
          let width = args.get("width").and_then(|v| v.as_str()).unwrap_or("32");
          let height = args.get("height").and_then(|v| v.as_str()).unwrap_or("32");
          let palette_line = match args.get("palettePreset").and_then(|v| v.as_str()) {
            Some(p) if !p.is_empty() => format!("Use palette preset: \"{p}\"."),
            _ => "Choose a cohesive limited pixel art palette (e.g. sweetie-16 or pico-8).".to_string(),
          };
          let anim_line = match args.get("animations").and_then(|v| v.as_str()) {
            Some(a) if !a.is_empty() => format!("Include animation tags/cycles: {a}."),
            _ => "Include at least a clean Idle pose (or 2-4 frame Idle bob).".to_string(),
          };
          let text = [
            format!("Create a polished pixel art sprite asset for: \"{subject}\"."),
            format!("Canvas size: {width}x{height} px."),
            palette_line,
            anim_line,
            "Use separate layers (e.g. Body, Details/Highlights, Shadow), draw crisp art with spritarium_draw_grid, apply a clean 1px outline, configure pivot (bottom-center) and hurtbox metadata, then call spritarium_render_preview with includeMetadata: true to visually inspect and refine the result.".to_string(),
          ]
          .join("\n");
          jsonrpc_ok(
            id,
            json!({
              "messages": [
                { "role": "user", "content": { "type": "text", "text": text } }
              ]
            }),
          )
        }
        "animate_character_cycle" => {
          let cycle = args.get("cycleName").and_then(|v| v.as_str()).unwrap_or("Idle");
          let count = args.get("frameCount").and_then(|v| v.as_str()).unwrap_or("4");
          let duration = args.get("durationMs").and_then(|v| v.as_str()).unwrap_or("120");
          let text = [
            "Inspect the current Spritarium project using spritarium_get_state and spritarium_render_preview.".to_string(),
            format!("Create a \"{cycle}\" animation cycle with {count} frames at {duration}ms per frame."),
            "Use spritarium_frame (duplicateCurrent: true), adjust silhouettes/limbs cleanly per frame, add an animation tag for the new range, and inspect each frame + a horizontal spritesheet via spritarium_render_preview.".to_string(),
          ]
          .join("\n");
          jsonrpc_ok(
            id,
            json!({
              "messages": [
                { "role": "user", "content": { "type": "text", "text": text } }
              ]
            }),
          )
        }
        _ => jsonrpc_error(id, -32602, format!("Unknown prompt: '{name}'.")),
      }
    }
    _ => jsonrpc_error(id, -32601, format!("Method not found: '{method}'.")),
  };

  Some(response)
}

pub fn run_mcp_stdio() {
  let rt = tokio::runtime::Builder::new_current_thread()
    .enable_all()
    .build()
    .expect("Failed to initialize Tokio runtime for Spritarium MCP mode");

  let client = Arc::new(BridgeHttpClient::from_env());
  eprintln!("[spritarium --mcp] Ready on stdio.");

  rt.block_on(async move {
    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    let mut reader = std::io::BufReader::new(stdin.lock());
    let mut line = String::new();

    loop {
      line.clear();
      let bytes = match reader.read_line(&mut line) {
        Ok(n) => n,
        Err(err) => {
          eprintln!("[spritarium --mcp] stdin read error: {err}");
          break;
        }
      };
      if bytes == 0 {
        break;
      }

      let trimmed = line.trim();
      if trimmed.is_empty() {
        continue;
      }

      let msg: Value = match serde_json::from_str(trimmed) {
        Ok(v) => v,
        Err(err) => {
          let err_resp = jsonrpc_error(Value::Null, -32700, format!("Parse error: {err}"));
          let mut out = stdout.lock();
          let _ = writeln!(out, "{err_resp}");
          let _ = out.flush();
          continue;
        }
      };

      if let Some(resp) = handle_jsonrpc_message(msg, &client).await {
        let mut out = stdout.lock();
        if let Ok(serialized) = serde_json::to_string(&resp) {
          let _ = writeln!(out, "{serialized}");
          let _ = out.flush();
        }
      }
    }
  });
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::atomic::{AtomicUsize, Ordering};
  use std::time::{SystemTime, UNIX_EPOCH};

  use crate::agent_bridge::{
    AgentBridgeState, AgentConfig, RpcDispatcher, RpcEventPayload, RpcResponsePayload, save_config,
  };

  static SEQ: AtomicUsize = AtomicUsize::new(0);

  fn temp_dir(name: &str) -> PathBuf {
    let s = SEQ.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
    std::env::temp_dir().join(format!(
      "spritarium_mcp_stdio_{name}_{}_{nanos}_{s}",
      std::process::id()
    ))
  }

  struct TestDispatcher {
    state: AgentBridgeState,
  }

  impl RpcDispatcher for TestDispatcher {
    fn dispatch(&self, payload: RpcEventPayload) -> Result<(), String> {
      let state = self.state.clone();
      tokio::spawn(async move {
        let result = if payload.method == "preview.render" {
          json!({
            "mimeType": "image/png",
            "base64": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
            "width": 16,
            "height": 16,
            "sourceWidth": 1,
            "sourceHeight": 1,
            "scale": 16,
            "target": "frame"
          })
        } else {
          json!({
            "ok": true,
            "echoMethod": payload.method,
            "echoParams": payload.params,
          })
        };

        state
          .respond(
            &payload.request_id,
            RpcResponsePayload {
              ok: true,
              result: Some(result),
              error: None,
            },
          )
          .await;
      });
      Ok(())
    }
  }

  #[tokio::test]
  async fn handles_mcp_protocol_lifecycle_lists_and_prompts() {
    let client = BridgeHttpClient::with_discovery_path(PathBuf::from("/tmp/missing-bridge.json"));

    let init = handle_jsonrpc_message(
      json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": { "protocolVersion": "2024-11-05" }
      }),
      &client,
    )
    .await
    .unwrap();
    assert_eq!(init["result"]["serverInfo"]["name"], "spritarium");

    // Notification returns None
    assert!(
      handle_jsonrpc_message(
        json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
        &client
      )
      .await
      .is_none()
    );

    let ping = handle_jsonrpc_message(json!({ "jsonrpc": "2.0", "id": 2, "method": "ping" }), &client)
      .await
      .unwrap();
    assert_eq!(ping["id"], 2);

    let tools = handle_jsonrpc_message(
      json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/list" }),
      &client,
    )
    .await
    .unwrap();
    assert_eq!(tools["result"]["tools"].as_array().unwrap().len(), 26);

    let resources = handle_jsonrpc_message(
      json!({ "jsonrpc": "2.0", "id": 4, "method": "resources/list" }),
      &client,
    )
    .await
    .unwrap();
    assert_eq!(resources["result"]["resources"].as_array().unwrap().len(), 3);

    let guide = handle_jsonrpc_message(
      json!({
        "jsonrpc": "2.0",
        "id": 5,
        "method": "resources/read",
        "params": { "uri": "spritarium://guide/agent-workflow" }
      }),
      &client,
    )
    .await
    .unwrap();
    assert!(
      guide["result"]["contents"][0]["text"]
        .as_str()
        .unwrap()
        .contains("Spritarium AI Agent Workflow Guide")
    );

    let prompts = handle_jsonrpc_message(
      json!({ "jsonrpc": "2.0", "id": 6, "method": "prompts/list" }),
      &client,
    )
    .await
    .unwrap();
    assert_eq!(prompts["result"]["prompts"].as_array().unwrap().len(), 2);

    let prompt = handle_jsonrpc_message(
      json!({
        "jsonrpc": "2.0",
        "id": 7,
        "method": "prompts/get",
        "params": {
          "name": "create_sprite_asset",
          "arguments": { "subject": "Knight", "width": "16", "height": "16" }
        }
      }),
      &client,
    )
    .await
    .unwrap();
    assert!(
      prompt["result"]["messages"][0]["content"]["text"]
        .as_str()
        .unwrap()
        .contains("Knight")
    );

    let unknown = handle_jsonrpc_message(
      json!({ "jsonrpc": "2.0", "id": 8, "method": "unknown/method" }),
      &client,
    )
    .await
    .unwrap();
    assert_eq!(unknown["error"]["code"], -32601);
  }

  #[tokio::test]
  async fn end_to_end_mcp_calls_live_bridge_returns_png_and_retries_token_rotation() {
    let root = temp_dir("e2e");
    let disc_path = root.join("bridge.json");
    let cfg_path = root.join("agent-config.json");
    save_config(
      &cfg_path,
      &AgentConfig {
        enabled: true,
        preferred_port: 0,
      },
    )
    .unwrap();

    let state = AgentBridgeState::with_paths(disc_path.clone(), cfg_path);
    let dispatcher = Arc::new(TestDispatcher { state: state.clone() });
    let _port = state.start(dispatcher).await.unwrap();
    state.set_webview_ready(true);

    let client = BridgeHttpClient::with_discovery_path(disc_path.clone());

    let draw = handle_jsonrpc_message(
      json!({
        "jsonrpc": "2.0",
        "id": 10,
        "method": "tools/call",
        "params": {
          "name": "spritarium_draw_grid",
          "arguments": {
            "rows": [".g.", "ggg"],
            "paletteMap": { "g": "#38d9a9" }
          }
        }
      }),
      &client,
    )
    .await
    .unwrap();
    let draw_text = draw["result"]["content"][0]["text"].as_str().unwrap();
    assert!(draw_text.contains("draw.grid"));

    // Rotate token -> client transparently reloads bridge.json and retries
    let _ = state.regenerate_token().await.unwrap();

    let preview = handle_jsonrpc_message(
      json!({
        "jsonrpc": "2.0",
        "id": 11,
        "method": "tools/call",
        "params": {
          "name": "spritarium_render_preview",
          "arguments": { "target": "frame", "scale": 16 }
        }
      }),
      &client,
    )
    .await
    .unwrap();
    assert_eq!(preview["result"]["content"][0]["type"], "image");
    assert_eq!(preview["result"]["content"][0]["mimeType"], "image/png");
    assert!(preview["result"]["content"][1]["text"].as_str().unwrap().contains("16x16"));

    state.stop().await;
    let _ = std::fs::remove_dir_all(&root);
  }
}
