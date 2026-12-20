use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Mutex, RwLock, oneshot, watch};

pub const DEFAULT_PREFERRED_PORT: u16 = 42891;
pub const DISCOVERY_VERSION: u32 = 1;
const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 32 * 1024 * 1024;
const DEFAULT_RPC_TIMEOUT_MS: u64 = 30_000;
const MIN_RPC_TIMEOUT_MS: u64 = 1_000;
const MAX_RPC_TIMEOUT_MS: u64 = 120_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentConfig {
  pub enabled: bool,
  pub preferred_port: u16,
}

impl Default for AgentConfig {
  fn default() -> Self {
    Self {
      enabled: true,
      preferred_port: DEFAULT_PREFERRED_PORT,
    }
  }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BridgeDiscovery {
  pub version: u32,
  pub pid: u32,
  pub host: String,
  pub port: u16,
  pub url: String,
  pub token: String,
  pub started_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentBridgeStatus {
  pub enabled: bool,
  pub running: bool,
  pub webview_ready: bool,
  pub host: String,
  pub port: Option<u16>,
  pub url: Option<String>,
  pub discovery_path: String,
  pub token: Option<String>,
  pub token_preview: Option<String>,
  pub request_count: u64,
  pub last_request_at: Option<u64>,
  pub mcp_command: String,
  pub mcp_args: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RpcRequestEnvelope {
  #[serde(default)]
  id: Option<String>,
  method: String,
  #[serde(default)]
  params: serde_json::Value,
  #[serde(default)]
  timeout_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RpcEventPayload {
  pub request_id: String,
  pub method: String,
  pub params: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RpcResponsePayload {
  pub ok: bool,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub result: Option<serde_json::Value>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub error: Option<serde_json::Value>,
}

pub trait RpcDispatcher: Send + Sync + 'static {
  fn dispatch(&self, payload: RpcEventPayload) -> Result<(), String>;
}

struct TauriRpcDispatcher {
  app: AppHandle,
}

impl RpcDispatcher for TauriRpcDispatcher {
  fn dispatch(&self, payload: RpcEventPayload) -> Result<(), String> {
    self
      .app
      .emit_to("main", "agent:rpc-request", payload)
      .map_err(|err| format!("Failed to emit agent RPC request to webview: {err}"))
  }
}

struct BridgeRuntime {
  port: u16,
  url: String,
  started_at: u64,
  shutdown_tx: watch::Sender<bool>,
}

#[derive(Clone)]
pub struct AgentBridgeState {
  inner: Arc<AgentBridgeInner>,
}

struct AgentBridgeInner {
  discovery_path: PathBuf,
  config_path: PathBuf,
  config: Mutex<AgentConfig>,
  token: RwLock<String>,
  webview_ready: AtomicBool,
  request_count: AtomicU64,
  last_request_at: AtomicU64,
  request_seq: AtomicU64,
  pending: Mutex<HashMap<String, oneshot::Sender<RpcResponsePayload>>>,
  runtime: Mutex<Option<BridgeRuntime>>,
  /// Cached snapshot of running flag / port / url for synchronous exit cleanup checks.
  discovery_path_sync: PathBuf,
  is_running_sync: AtomicBool,
}

fn now_millis() -> u64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_millis() as u64)
    .unwrap_or(0)
}

pub fn resolve_mcp_command_from(
  appimage: Option<std::ffi::OsString>,
  current_exe: Option<PathBuf>,
) -> (String, Vec<String>) {
  let args = vec!["--mcp".to_string()];
  if let Some(appimg) = appimage {
    let s = appimg.to_string_lossy();
    if !s.trim().is_empty() {
      return (s.into_owned(), args);
    }
  }
  if let Some(exe) = current_exe {
    let exe_str = exe.to_string_lossy();
    if exe_str == "/usr/bin/spritarium" || exe_str == "/usr/local/bin/spritarium" {
      return ("spritarium".to_string(), args);
    }
    return (exe_str.into_owned(), args);
  }
  ("spritarium".to_string(), args)
}

pub fn resolve_mcp_command() -> (String, Vec<String>) {
  resolve_mcp_command_from(
    std::env::var_os("APPIMAGE"),
    std::env::current_exe().ok(),
  )
}

pub fn resolve_default_spritarium_dir() -> PathBuf {
  #[cfg(windows)]
  {
    if let Some(profile) = std::env::var_os("USERPROFILE") {
      return PathBuf::from(profile).join(".spritarium");
    }
  }
  if let Some(home) = std::env::var_os("HOME") {
    return PathBuf::from(home).join(".spritarium");
  }
  std::env::temp_dir().join("spritarium")
}

pub fn resolve_discovery_path() -> PathBuf {
  if let Some(override_path) = std::env::var_os("SPRITARIUM_BRIDGE_FILE") {
    let p = PathBuf::from(override_path);
    if !p.as_os_str().is_empty() {
      return p;
    }
  }
  resolve_default_spritarium_dir().join("bridge.json")
}

pub fn resolve_config_path(discovery_path: &Path) -> PathBuf {
  discovery_path
    .parent()
    .map(|dir| dir.join("agent-config.json"))
    .unwrap_or_else(|| resolve_default_spritarium_dir().join("agent-config.json"))
}

pub fn generate_token() -> String {
  let mut buf = [0u8; 32];
  getrandom::fill(&mut buf).expect("OS CSPRNG should succeed");
  let mut out = String::with_capacity(64);
  for byte in buf {
    use std::fmt::Write as _;
    let _ = write!(&mut out, "{byte:02x}");
  }
  out
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
  if a.len() != b.len() {
    return false;
  }
  let mut diff: u8 = 0;
  for (x, y) in a.iter().zip(b.iter()) {
    diff |= x ^ y;
  }
  diff == 0
}

fn token_preview(token: &str) -> String {
  if token.len() <= 10 {
    return "****".to_string();
  }
  format!("{}...{}", &token[..6], &token[token.len() - 4..])
}

pub fn load_config(path: &Path) -> AgentConfig {
  match std::fs::read_to_string(path) {
    Ok(text) => serde_json::from_str::<AgentConfig>(&text).unwrap_or_default(),
    Err(_) => AgentConfig::default(),
  }
}

pub fn save_config(path: &Path, cfg: &AgentConfig) -> Result<(), String> {
  if let Some(parent) = path.parent()
    && !parent.as_os_str().is_empty()
  {
    std::fs::create_dir_all(parent)
      .map_err(|err| format!("Failed to create config dir '{}': {err}", parent.display()))?;
  }
  let json = serde_json::to_string_pretty(cfg)
    .map_err(|err| format!("Failed to serialize agent config: {err}"))?;
  std::fs::write(path, json)
    .map_err(|err| format!("Failed to write agent config '{}': {err}", path.display()))
}

pub fn write_discovery_file(path: &Path, discovery: &BridgeDiscovery) -> Result<(), String> {
  let parent = path.parent().unwrap_or_else(|| Path::new("."));
  if !parent.as_os_str().is_empty() {
    std::fs::create_dir_all(parent)
      .map_err(|err| format!("Failed to create bridge dir '{}': {err}", parent.display()))?;
  }

  let tmp_path = parent.join(format!(".bridge.{}.tmp", std::process::id()));
  let payload = serde_json::to_string_pretty(discovery)
    .map_err(|err| format!("Failed to serialize bridge discovery: {err}"))?;

  std::fs::write(&tmp_path, payload)
    .map_err(|err| format!("Failed to write temp discovery file: {err}"))?;

  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt as _;
    let perms = std::fs::Permissions::from_mode(0o600);
    let _ = std::fs::set_permissions(&tmp_path, perms);
  }

  std::fs::rename(&tmp_path, path)
    .map_err(|err| format!("Failed to finalize bridge discovery file: {err}"))?;

  Ok(())
}

pub fn remove_discovery_file(path: &Path) {
  if let Err(err) = std::fs::remove_file(path)
    && err.kind() != std::io::ErrorKind::NotFound
  {
    log::warn!("Could not remove discovery file '{}': {err}", path.display());
  }
}

fn ensure_parent_dir(path: &Path) -> Result<(), String> {
  if let Some(parent) = path.parent()
    && !parent.as_os_str().is_empty()
  {
    std::fs::create_dir_all(parent)
      .map_err(|err| format!("Failed to create directory '{}': {err}", parent.display()))?;
  }
  Ok(())
}

impl Default for AgentBridgeState {
  fn default() -> Self {
    Self::new()
  }
}

impl AgentBridgeState {
  pub fn new() -> Self {
    let discovery_path = resolve_discovery_path();
    let config_path = resolve_config_path(&discovery_path);
    Self::with_paths(discovery_path, config_path)
  }

  pub fn with_paths(discovery_path: PathBuf, config_path: PathBuf) -> Self {
    let mut cfg = load_config(&config_path);
    if let Ok(port_str) = std::env::var("SPRITARIUM_AGENT_PORT")
      && let Ok(parsed) = port_str.trim().parse::<u16>()
    {
      cfg.preferred_port = parsed;
    }
    let token = generate_token();
    let discovery_path_sync = discovery_path.clone();

    Self {
      inner: Arc::new(AgentBridgeInner {
        discovery_path,
        config_path,
        config: Mutex::new(cfg),
        token: RwLock::new(token),
        webview_ready: AtomicBool::new(false),
        request_count: AtomicU64::new(0),
        last_request_at: AtomicU64::new(0),
        request_seq: AtomicU64::new(1),
        pending: Mutex::new(HashMap::new()),
        runtime: Mutex::new(None),
        discovery_path_sync,
        is_running_sync: AtomicBool::new(false),
      }),
    }
  }

  pub async fn start_if_enabled<D: RpcDispatcher>(&self, dispatcher: Arc<D>) -> Result<(), String> {
    let enabled = self.inner.config.lock().await.enabled;
    if enabled {
      self.start(dispatcher).await?;
    }
    Ok(())
  }

  pub async fn start<D: RpcDispatcher>(&self, dispatcher: Arc<D>) -> Result<u16, String> {
    {
      let rt_guard = self.inner.runtime.lock().await;
      if let Some(rt) = rt_guard.as_ref() {
        return Ok(rt.port);
      }
    }

    let preferred_port = self.inner.config.lock().await.preferred_port;
    let listener = match TcpListener::bind(("127.0.0.1", preferred_port)).await {
      Ok(l) => l,
      Err(_) => TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|err| format!("Failed to bind localhost agent bridge: {err}"))?,
    };

    let port = listener
      .local_addr()
      .map_err(|err| format!("Failed to read bridge local address: {err}"))?
      .port();
    let url = format!("http://127.0.0.1:{port}");
    let started_at = now_millis();
    let token = self.inner.token.read().await.clone();

    let discovery = BridgeDiscovery {
      version: DISCOVERY_VERSION,
      pid: std::process::id(),
      host: "127.0.0.1".to_string(),
      port,
      url: url.clone(),
      token,
      started_at,
    };
    write_discovery_file(&self.inner.discovery_path, &discovery)?;

    let (shutdown_tx, shutdown_rx) = watch::channel(false);
    {
      let mut rt_guard = self.inner.runtime.lock().await;
      *rt_guard = Some(BridgeRuntime {
        port,
        url,
        started_at,
        shutdown_tx,
      });
    }
    self.inner.is_running_sync.store(true, Ordering::SeqCst);

    let state = self.clone();
    tokio::spawn(async move {
      run_accept_loop(state, listener, dispatcher, shutdown_rx).await;
    });

    log::info!(
      "Spritarium AI Agent bridge listening on 127.0.0.1:{port} (discovery: {})",
      self.inner.discovery_path.display()
    );
    Ok(port)
  }

  pub async fn stop(&self) {
    let rt_opt = self.inner.runtime.lock().await.take();
    if let Some(rt) = rt_opt {
      let _ = rt.shutdown_tx.send(true);
    }
    self.inner.is_running_sync.store(false, Ordering::SeqCst);
    remove_discovery_file(&self.inner.discovery_path);

    let mut pending = self.inner.pending.lock().await;
    for (_, tx) in pending.drain() {
      let _ = tx.send(RpcResponsePayload {
        ok: false,
        result: None,
        error: Some(serde_json::json!({
          "code": "BRIDGE_STOPPED",
          "message": "Agent bridge was stopped while request was pending."
        })),
      });
    }
  }

  pub fn shutdown_sync(&self) {
    if self.inner.is_running_sync.swap(false, Ordering::SeqCst) {
      remove_discovery_file(&self.inner.discovery_path_sync);
    }
  }

  pub fn set_webview_ready(&self, ready: bool) {
    self.inner.webview_ready.store(ready, Ordering::SeqCst);
  }

  pub async fn respond(&self, request_id: &str, payload: RpcResponsePayload) -> bool {
    let tx_opt = self.inner.pending.lock().await.remove(request_id);
    if let Some(tx) = tx_opt {
      let _ = tx.send(payload);
      true
    } else {
      false
    }
  }

  pub async fn status(&self) -> AgentBridgeStatus {
    let cfg = self.inner.config.lock().await.clone();
    let rt_guard = self.inner.runtime.lock().await;
    let token = self.inner.token.read().await.clone();
    let running = rt_guard.is_some();
    let last_ts = self.inner.last_request_at.load(Ordering::Relaxed);

    let (mcp_command, mcp_args) = resolve_mcp_command();

    AgentBridgeStatus {
      enabled: cfg.enabled,
      running,
      webview_ready: self.inner.webview_ready.load(Ordering::SeqCst),
      host: "127.0.0.1".to_string(),
      port: rt_guard.as_ref().map(|r| r.port),
      url: rt_guard.as_ref().map(|r| r.url.clone()),
      discovery_path: self.inner.discovery_path.to_string_lossy().into_owned(),
      token: if running { Some(token.clone()) } else { None },
      token_preview: if running {
        Some(token_preview(&token))
      } else {
        None
      },
      request_count: self.inner.request_count.load(Ordering::Relaxed),
      last_request_at: if last_ts > 0 { Some(last_ts) } else { None },
      mcp_command,
      mcp_args,
    }
  }

  pub async fn set_enabled<D: RpcDispatcher>(
    &self,
    enabled: bool,
    dispatcher: Arc<D>,
  ) -> Result<AgentBridgeStatus, String> {
    let cfg = {
      let mut guard = self.inner.config.lock().await;
      guard.enabled = enabled;
      guard.clone()
    };
    let _ = save_config(&self.inner.config_path, &cfg);

    if enabled {
      self.start(dispatcher).await?;
    } else {
      self.stop().await;
    }

    Ok(self.status().await)
  }

  pub async fn regenerate_token(&self) -> Result<AgentBridgeStatus, String> {
    let next_token = generate_token();
    {
      let mut guard = self.inner.token.write().await;
      *guard = next_token.clone();
    }

    let rt_snapshot = {
      let rt_guard = self.inner.runtime.lock().await;
      rt_guard
        .as_ref()
        .map(|rt| (rt.port, rt.url.clone(), rt.started_at))
    };

    if let Some((port, url, started_at)) = rt_snapshot {
      let discovery = BridgeDiscovery {
        version: DISCOVERY_VERSION,
        pid: std::process::id(),
        host: "127.0.0.1".to_string(),
        port,
        url,
        token: next_token,
        started_at,
      };
      write_discovery_file(&self.inner.discovery_path, &discovery)?;
    }

    Ok(self.status().await)
  }
}

async fn run_accept_loop<D: RpcDispatcher>(
  state: AgentBridgeState,
  listener: TcpListener,
  dispatcher: Arc<D>,
  mut shutdown_rx: watch::Receiver<bool>,
) {
  loop {
    tokio::select! {
      changed = shutdown_rx.changed() => {
        if changed.is_err() || *shutdown_rx.borrow() {
          break;
        }
      }
      accepted = listener.accept() => {
        match accepted {
          Ok((stream, _)) => {
            let st = state.clone();
            let disp = dispatcher.clone();
            tokio::spawn(async move {
              let _ = handle_connection(stream, st, disp).await;
            });
          }
          Err(err) => {
            log::warn!("Agent bridge accept error: {err}");
            tokio::time::sleep(Duration::from_millis(50)).await;
          }
        }
      }
    }
  }
}

struct ParsedHttpRequest {
  method: String,
  path: String,
  authorization: Option<String>,
  body: Vec<u8>,
}

async fn read_http_request(stream: &mut TcpStream) -> Result<ParsedHttpRequest, (u16, String)> {
  let mut buf = Vec::with_capacity(2048);
  let mut temp = [0u8; 4096];

  let header_end = loop {
    if let Some(pos) = find_header_end(&buf) {
      break pos;
    }
    if buf.len() >= MAX_HEADER_BYTES {
      return Err((431, "HTTP headers too large".to_string()));
    }
    let read = tokio::time::timeout(Duration::from_secs(10), stream.read(&mut temp))
      .await
      .map_err(|_| (408, "Timed out reading HTTP request headers".to_string()))?
      .map_err(|err| (400, format!("Socket read error: {err}")))?;
    if read == 0 {
      return Err((400, "Connection closed before HTTP headers completed".to_string()));
    }
    buf.extend_from_slice(&temp[..read]);
  };

  let header_bytes = &buf[..header_end];
  let body_start = header_end + 4;
  let header_text = std::str::from_utf8(header_bytes)
    .map_err(|_| (400, "Invalid UTF-8 in HTTP headers".to_string()))?;

  let mut lines = header_text.split("\r\n");
  let request_line = lines
    .next()
    .ok_or_else(|| (400, "Missing HTTP request line".to_string()))?;
  let mut parts = request_line.split_whitespace();
  let method = parts
    .next()
    .ok_or_else(|| (400, "Missing HTTP method".to_string()))?
    .to_uppercase();
  let raw_target = parts
    .next()
    .ok_or_else(|| (400, "Missing HTTP target path".to_string()))?;
  let path = raw_target
    .split('?')
    .next()
    .unwrap_or(raw_target)
    .to_string();

  let mut content_length: usize = 0;
  let mut authorization: Option<String> = None;

  for line in lines {
    if let Some((name, val)) = line.split_once(':') {
      let lower = name.trim().to_ascii_lowercase();
      let trimmed = val.trim();
      if lower == "content-length" {
        content_length = trimmed
          .parse::<usize>()
          .map_err(|_| (400, "Invalid Content-Length header".to_string()))?;
      } else if lower == "authorization" {
        authorization = Some(trimmed.to_string());
      }
    }
  }

  if content_length > MAX_BODY_BYTES {
    return Err((413, format!("Request body exceeds {MAX_BODY_BYTES} bytes")));
  }

  let mut body = Vec::with_capacity(content_length);
  if buf.len() > body_start {
    let available = &buf[body_start..];
    let take = available.len().min(content_length);
    body.extend_from_slice(&available[..take]);
  }

  while body.len() < content_length {
    let remaining = content_length - body.len();
    let chunk_max = remaining.min(temp.len());
    let read = tokio::time::timeout(Duration::from_secs(30), stream.read(&mut temp[..chunk_max]))
      .await
      .map_err(|_| (408, "Timed out reading HTTP request body".to_string()))?
      .map_err(|err| (400, format!("Socket read error: {err}")))?;
    if read == 0 {
      return Err((400, "Connection closed before body finished".to_string()));
    }
    body.extend_from_slice(&temp[..read]);
  }

  Ok(ParsedHttpRequest {
    method,
    path,
    authorization,
    body,
  })
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
  buf.windows(4).position(|w| w == b"\r\n\r\n")
}

fn status_reason(code: u16) -> &'static str {
  match code {
    200 => "OK",
    400 => "Bad Request",
    401 => "Unauthorized",
    404 => "Not Found",
    408 => "Request Timeout",
    413 => "Payload Too Large",
    431 => "Request Header Fields Too Large",
    500 => "Internal Server Error",
    503 => "Service Unavailable",
    504 => "Gateway Timeout",
    _ => "Error",
  }
}

async fn write_json_response(
  stream: &mut TcpStream,
  code: u16,
  value: &serde_json::Value,
) -> std::io::Result<()> {
  let body = serde_json::to_vec(value).unwrap_or_else(|_| b"{}".to_vec());
  let header = format!(
    "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
    code,
    status_reason(code),
    body.len()
  );
  stream.write_all(header.as_bytes()).await?;
  stream.write_all(&body).await?;
  stream.flush().await
}

fn extract_bearer_token(header: Option<&str>) -> Option<&str> {
  let raw = header?.trim();
  let (scheme, token) = raw.split_once(' ')?;
  if !scheme.eq_ignore_ascii_case("bearer") {
    return None;
  }
  let trimmed = token.trim();
  if trimmed.is_empty() {
    None
  } else {
    Some(trimmed)
  }
}

async fn handle_connection<D: RpcDispatcher>(
  mut stream: TcpStream,
  state: AgentBridgeState,
  dispatcher: Arc<D>,
) -> std::io::Result<()> {
  let req = match read_http_request(&mut stream).await {
    Ok(r) => r,
    Err((code, msg)) => {
      return write_json_response(
        &mut stream,
        code,
        &serde_json::json!({
          "ok": false,
          "error": { "code": "HTTP_ERROR", "message": msg }
        }),
      )
      .await;
    }
  };

  let expected_token = state.inner.token.read().await.clone();
  let supplied = extract_bearer_token(req.authorization.as_deref());
  let authorized = supplied
    .map(|t| constant_time_eq(t.as_bytes(), expected_token.as_bytes()))
    .unwrap_or(false);

  if !authorized {
    return write_json_response(
      &mut stream,
      401,
      &serde_json::json!({
        "ok": false,
        "error": {
          "code": "UNAUTHORIZED",
          "message": "Invalid or missing Bearer token. Reload ~/.spritarium/bridge.json."
        }
      }),
    )
    .await;
  }

  match (req.method.as_str(), req.path.as_str()) {
    ("GET", "/health") => {
      let port = state
        .inner
        .runtime
        .lock()
        .await
        .as_ref()
        .map(|rt| rt.port);
      write_json_response(
        &mut stream,
        200,
        &serde_json::json!({
          "ok": true,
          "app": "spritarium",
          "version": env!("CARGO_PKG_VERSION"),
          "webviewReady": state.inner.webview_ready.load(Ordering::SeqCst),
          "port": port,
        }),
      )
      .await
    }
    ("POST", "/rpc") => {
      let env: RpcRequestEnvelope = match serde_json::from_slice(&req.body) {
        Ok(parsed) => parsed,
        Err(err) => {
          return write_json_response(
            &mut stream,
            400,
            &serde_json::json!({
              "ok": false,
              "error": { "code": "INVALID_JSON", "message": format!("Invalid RPC JSON body: {err}") }
            }),
          )
          .await;
        }
      };

      if env.method.trim().is_empty() {
        return write_json_response(
          &mut stream,
          400,
          &serde_json::json!({
            "ok": false,
            "error": { "code": "INVALID_PARAMS", "message": "RPC 'method' must be a non-empty string." }
          }),
        )
        .await;
      }

      if !state.inner.webview_ready.load(Ordering::SeqCst) {
        return write_json_response(
          &mut stream,
          503,
          &serde_json::json!({
            "ok": false,
            "error": {
              "code": "WEBVIEW_NOT_READY",
              "message": "Spritarium UI is still initializing. Retry shortly."
            }
          }),
        )
        .await;
      }

      let seq = state.inner.request_seq.fetch_add(1, Ordering::Relaxed);
      let req_id = env
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("rpc_{seq}_{}", now_millis()));
      let timeout_ms = env
        .timeout_ms
        .unwrap_or(DEFAULT_RPC_TIMEOUT_MS)
        .clamp(MIN_RPC_TIMEOUT_MS, MAX_RPC_TIMEOUT_MS);

      let (tx, rx) = oneshot::channel::<RpcResponsePayload>();
      {
        let mut pending = state.inner.pending.lock().await;
        pending.insert(req_id.clone(), tx);
      }

      state.inner.request_count.fetch_add(1, Ordering::Relaxed);
      state.inner.last_request_at.store(now_millis(), Ordering::Relaxed);

      let event_payload = RpcEventPayload {
        request_id: req_id.clone(),
        method: env.method,
        params: if env.params.is_null() {
          serde_json::json!({})
        } else {
          env.params
        },
      };

      if let Err(err) = dispatcher.dispatch(event_payload) {
        state.inner.pending.lock().await.remove(&req_id);
        return write_json_response(
          &mut stream,
          503,
          &serde_json::json!({
            "id": req_id,
            "ok": false,
            "error": { "code": "DISPATCH_ERROR", "message": err }
          }),
        )
        .await;
      }

      match tokio::time::timeout(Duration::from_millis(timeout_ms), rx).await {
        Ok(Ok(resp)) => {
          let mut out = serde_json::json!({
            "id": req_id,
            "ok": resp.ok,
          });
          if let Some(result) = resp.result {
            out["result"] = result;
          }
          if let Some(error) = resp.error {
            out["error"] = error;
          }
          write_json_response(&mut stream, 200, &out).await
        }
        Ok(Err(_)) => {
          write_json_response(
            &mut stream,
            500,
            &serde_json::json!({
              "id": req_id,
              "ok": false,
              "error": { "code": "CHANNEL_CLOSED", "message": "Response channel closed unexpectedly." }
            }),
          )
          .await
        }
        Err(_) => {
          state.inner.pending.lock().await.remove(&req_id);
          write_json_response(
            &mut stream,
            504,
            &serde_json::json!({
              "id": req_id,
              "ok": false,
              "error": {
                "code": "TIMEOUT",
                "message": format!("Timed out waiting for Spritarium UI after {timeout_ms}ms.")
              }
            }),
          )
          .await
        }
      }
    }
    _ => {
      write_json_response(
        &mut stream,
        404,
        &serde_json::json!({
          "ok": false,
          "error": { "code": "NOT_FOUND", "message": format!("Unknown endpoint: {} {}", req.method, req.path) }
        }),
      )
      .await
    }
  }
}

// ==================== TAURI COMMANDS ====================

#[tauri::command]
pub fn agent_bridge_set_ready(state: State<'_, AgentBridgeState>) -> Result<(), String> {
  state.set_webview_ready(true);
  Ok(())
}

#[tauri::command]
pub async fn agent_bridge_respond(
  state: State<'_, AgentBridgeState>,
  request_id: String,
  ok: bool,
  result: Option<serde_json::Value>,
  error: Option<serde_json::Value>,
) -> Result<(), String> {
  let _ = state
    .respond(&request_id, RpcResponsePayload { ok, result, error })
    .await;
  Ok(())
}

#[tauri::command]
pub async fn agent_bridge_get_status(
  state: State<'_, AgentBridgeState>,
) -> Result<AgentBridgeStatus, String> {
  Ok(state.status().await)
}

#[tauri::command]
pub async fn agent_bridge_set_enabled(
  app: AppHandle,
  state: State<'_, AgentBridgeState>,
  enabled: bool,
) -> Result<AgentBridgeStatus, String> {
  let dispatcher = Arc::new(TauriRpcDispatcher { app });
  state.set_enabled(enabled, dispatcher).await
}

#[tauri::command]
pub async fn agent_bridge_regenerate_token(
  state: State<'_, AgentBridgeState>,
) -> Result<AgentBridgeStatus, String> {
  state.regenerate_token().await
}

pub fn start_bridge_for_app(app: AppHandle, state: AgentBridgeState) {
  let dispatcher = Arc::new(TauriRpcDispatcher { app });
  tauri::async_runtime::spawn(async move {
    if let Err(err) = state.start_if_enabled(dispatcher).await {
      log::error!("Failed to start Spritarium AI agent bridge: {err}");
    }
  });
}

// ==================== DIRECT DISK I/O COMMANDS (NO DIALOGS) ====================

#[tauri::command]
pub fn write_text_file_direct(path: String, content: String) -> Result<(), String> {
  let target = Path::new(&path);
  ensure_parent_dir(target)?;
  std::fs::write(target, content)
    .map_err(|err| format!("Failed to write text file '{path}': {err}"))
}

#[tauri::command]
pub fn read_binary_file_b64(path: String) -> Result<String, String> {
  let bytes = std::fs::read(&path)
    .map_err(|err| format!("Failed to read binary file '{path}': {err}"))?;
  Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
}

#[tauri::command]
pub fn write_binary_file_b64(path: String, data_b64: String) -> Result<(), String> {
  let bytes = base64::engine::general_purpose::STANDARD
    .decode(data_b64.trim())
    .map_err(|err| format!("Invalid base64 payload for '{path}': {err}"))?;
  let target = Path::new(&path);
  ensure_parent_dir(target)?;
  std::fs::write(target, bytes)
    .map_err(|err| format!("Failed to write binary file '{path}': {err}"))
}

#[tauri::command]
pub fn ensure_directory(path: String) -> Result<(), String> {
  std::fs::create_dir_all(&path)
    .map_err(|err| format!("Failed to create directory '{path}': {err}"))
}

// ==================== UNIT TESTS ====================

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::atomic::AtomicUsize;

  static TEST_SEQ: AtomicUsize = AtomicUsize::new(0);

  fn temp_dir(name: &str) -> PathBuf {
    let seq = TEST_SEQ.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap()
      .as_nanos();
    std::env::temp_dir().join(format!(
      "spritarium_bridge_test_{name}_{}_{nanos}_{seq}",
      std::process::id()
    ))
  }

  struct MockDispatcher {
    state: AgentBridgeState,
    auto_respond: bool,
  }

  impl RpcDispatcher for MockDispatcher {
    fn dispatch(&self, payload: RpcEventPayload) -> Result<(), String> {
      if !self.auto_respond {
        return Ok(());
      }
      let state = self.state.clone();
      tokio::spawn(async move {
        state
          .respond(
            &payload.request_id,
            RpcResponsePayload {
              ok: true,
              result: Some(serde_json::json!({
                "echoMethod": payload.method,
                "echoParams": payload.params,
              })),
              error: None,
            },
          )
          .await;
      });
      Ok(())
    }
  }

  async fn send_raw_http(port: u16, request: &str) -> (u16, serde_json::Value) {
    let mut stream = TcpStream::connect(("127.0.0.1", port))
      .await
      .expect("connect should succeed");
    stream
      .write_all(request.as_bytes())
      .await
      .expect("write should succeed");
    stream.flush().await.expect("flush should succeed");

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).await.expect("read should succeed");
    let text = String::from_utf8(raw).expect("valid utf8 response");
    let (head, body) = text.split_once("\r\n\r\n").expect("http response split");
    let status_code = head
      .lines()
      .next()
      .unwrap()
      .split_whitespace()
      .nth(1)
      .unwrap()
      .parse::<u16>()
      .unwrap();
    let json = serde_json::from_str::<serde_json::Value>(body).unwrap();
    (status_code, json)
  }

  #[test]
  fn token_generation_and_constant_time_eq_work() {
    let t1 = generate_token();
    let t2 = generate_token();
    assert_eq!(t1.len(), 64);
    assert_eq!(t2.len(), 64);
    assert_ne!(t1, t2);
    assert!(t1.chars().all(|c| c.is_ascii_hexdigit()));
    assert!(constant_time_eq(t1.as_bytes(), t1.as_bytes()));
    assert!(!constant_time_eq(t1.as_bytes(), t2.as_bytes()));
    assert!(!constant_time_eq(b"short", b"longer"));
  }

  #[test]
  fn config_and_discovery_file_round_trip_with_permissions() {
    let root = temp_dir("files");
    let cfg_path = root.join("agent-config.json");
    let disc_path = root.join("bridge.json");

    // Default when missing
    assert_eq!(load_config(&cfg_path), AgentConfig::default());

    let custom_cfg = AgentConfig {
      enabled: false,
      preferred_port: 49999,
    };
    save_config(&cfg_path, &custom_cfg).unwrap();
    assert_eq!(load_config(&cfg_path), custom_cfg);

    let disc = BridgeDiscovery {
      version: 1,
      pid: 42,
      host: "127.0.0.1".to_string(),
      port: 42891,
      url: "http://127.0.0.1:42891".to_string(),
      token: "abc123".to_string(),
      started_at: 1000,
    };
    write_discovery_file(&disc_path, &disc).unwrap();
    assert!(disc_path.exists());

    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt as _;
      let mode = std::fs::metadata(&disc_path).unwrap().permissions().mode() & 0o777;
      assert_eq!(mode, 0o600);
    }

    let read_back: BridgeDiscovery =
      serde_json::from_str(&std::fs::read_to_string(&disc_path).unwrap()).unwrap();
    assert_eq!(read_back, disc);

    remove_discovery_file(&disc_path);
    assert!(!disc_path.exists());
    // Removing again is a no-op
    remove_discovery_file(&disc_path);

    let _ = std::fs::remove_dir_all(&root);
  }

  #[test]
  fn direct_disk_io_commands_create_parents_and_handle_binary() {
    let root = temp_dir("io");
    let nested_txt = root.join("a").join("b").join("hello.txt");
    let nested_bin = root.join("x").join("y").join("data.bin");
    let sub_dir = root.join("exports").join("sprites");

    ensure_directory(sub_dir.to_string_lossy().into_owned()).unwrap();
    assert!(sub_dir.is_dir());

    write_text_file_direct(
      nested_txt.to_string_lossy().into_owned(),
      "pixel-art".to_string(),
    )
    .unwrap();
    assert_eq!(std::fs::read_to_string(&nested_txt).unwrap(), "pixel-art");

    let sample = vec![137u8, 80, 78, 71, 13, 10, 26, 10, 0, 255];
    let b64 = base64::engine::general_purpose::STANDARD.encode(&sample);
    write_binary_file_b64(nested_bin.to_string_lossy().into_owned(), b64.clone()).unwrap();
    let read_b64 = read_binary_file_b64(nested_bin.to_string_lossy().into_owned()).unwrap();
    assert_eq!(read_b64, b64);

    let err = write_binary_file_b64(
      nested_bin.to_string_lossy().into_owned(),
      "!!!not-base64!!!".to_string(),
    )
    .expect_err("invalid base64 must error");
    assert!(err.contains("Invalid base64"));

    let _ = std::fs::remove_dir_all(&root);
  }

  #[tokio::test]
  async fn http_bridge_auth_health_rpc_and_token_rotation() {
    let root = temp_dir("http");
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
    let dispatcher = Arc::new(MockDispatcher {
      state: state.clone(),
      auto_respond: true,
    });
    let port = state.start(dispatcher.clone()).await.unwrap();
    let st = state.status().await;
    let token = st.token.clone().unwrap();

    // Missing token -> 401
    let (code, _) = send_raw_http(port, "GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
    assert_eq!(code, 401);

    // Wrong token -> 401
    let (code, _) = send_raw_http(
      port,
      "GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer wrong\r\n\r\n",
    )
    .await;
    assert_eq!(code, 401);

    // Valid token -> health 200 (webviewReady false initially)
    let (code, body) = send_raw_http(
      port,
      &format!("GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\n\r\n"),
    )
    .await;
    assert_eq!(code, 200);
    assert_eq!(body["ok"], true);
    assert_eq!(body["webviewReady"], false);

    // RPC before webview ready -> 503
    let rpc_body = r#"{"id":"req1","method":"state.get","params":{}}"#;
    let rpc_req = format!(
      "POST /rpc HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{rpc_body}",
      rpc_body.len()
    );
    let (code, body) = send_raw_http(port, &rpc_req).await;
    assert_eq!(code, 503);
    assert_eq!(body["error"]["code"], "WEBVIEW_NOT_READY");

    // Mark webview ready -> RPC round trip succeeds
    state.set_webview_ready(true);
    let (code, body) = send_raw_http(port, &rpc_req).await;
    assert_eq!(code, 200);
    assert_eq!(body["ok"], true);
    assert_eq!(body["id"], "req1");
    assert_eq!(body["result"]["echoMethod"], "state.get");

    // Regenerate token -> old token rejected, new token accepted
    let rotated = state.regenerate_token().await.unwrap();
    let new_token = rotated.token.unwrap();
    assert_ne!(new_token, token);

    let (code, _) = send_raw_http(
      port,
      &format!("GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\n\r\n"),
    )
    .await;
    assert_eq!(code, 401);

    let (code, _) = send_raw_http(
      port,
      &format!(
        "GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {new_token}\r\n\r\n"
      ),
    )
    .await;
    assert_eq!(code, 200);

    // Unknown route -> 404
    let (code, _) = send_raw_http(
      port,
      &format!(
        "GET /nope HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {new_token}\r\n\r\n"
      ),
    )
    .await;
    assert_eq!(code, 404);

    // Stop cleans up discovery file
    state.stop().await;
    assert!(!disc_path.exists());
    let _ = std::fs::remove_dir_all(&root);
  }

  #[tokio::test]
  async fn http_bridge_times_out_when_no_response() {
    let root = temp_dir("timeout");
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
    let dispatcher = Arc::new(MockDispatcher {
      state: state.clone(),
      auto_respond: false,
    });
    let port = state.start(dispatcher).await.unwrap();
    state.set_webview_ready(true);
    let token = state.status().await.token.unwrap();

    let rpc_body = r#"{"method":"state.get","params":{},"timeoutMs":1000}"#;
    let rpc_req = format!(
      "POST /rpc HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{rpc_body}",
      rpc_body.len()
    );
    let (code, body) = send_raw_http(port, &rpc_req).await;
    assert_eq!(code, 504);
    assert_eq!(body["error"]["code"], "TIMEOUT");

    state.stop().await;
    let _ = std::fs::remove_dir_all(&root);
  }

  #[test]
  fn resolves_mcp_command_for_installed_appimage_dev_and_fallback() {
    use std::ffi::OsString;

    assert_eq!(
      resolve_mcp_command_from(
        Some(OsString::from("/opt/Spritarium.AppImage")),
        Some(PathBuf::from("/tmp/.mount_abc/usr/bin/spritarium")),
      ),
      ("/opt/Spritarium.AppImage".to_string(), vec!["--mcp".to_string()])
    );
    assert_eq!(
      resolve_mcp_command_from(None, Some(PathBuf::from("/usr/bin/spritarium"))),
      ("spritarium".to_string(), vec!["--mcp".to_string()])
    );
    assert_eq!(
      resolve_mcp_command_from(None, Some(PathBuf::from("/usr/local/bin/spritarium"))),
      ("spritarium".to_string(), vec!["--mcp".to_string()])
    );
    assert_eq!(
      resolve_mcp_command_from(None, Some(PathBuf::from("/home/u/src-tauri/target/debug/spritarium"))),
      (
        "/home/u/src-tauri/target/debug/spritarium".to_string(),
        vec!["--mcp".to_string()]
      )
    );
    assert_eq!(
      resolve_mcp_command_from(None, None),
      ("spritarium".to_string(), vec!["--mcp".to_string()])
    );
  }
}
