mod agent_bridge;
mod mcp_stdio;

pub fn should_run_mcp_mode<I, S>(args: I) -> bool
where
  I: IntoIterator<Item = S>,
  S: AsRef<str>,
{
  args
    .into_iter()
    .skip(1)
    .any(|arg| arg.as_ref() == "--mcp" || arg.as_ref() == "mcp")
}

pub fn run_mcp_stdio() {
  mcp_stdio::run_mcp_stdio();
}

#[cfg(target_os = "linux")]
const APP_ID: &str = "com.spritarium.studio";
#[cfg(target_os = "linux")]
const APP_ICON_PNG: &[u8] = include_bytes!("../icons/icon.png");

#[cfg(target_os = "linux")]
fn resolve_xdg_data_home_from(
  xdg: Option<&str>,
  home: Option<&std::ffi::OsStr>,
) -> Option<std::path::PathBuf> {
  if let Some(xdg) = xdg {
    let trimmed = xdg.trim();
    if !trimmed.is_empty() {
      return Some(std::path::PathBuf::from(trimmed));
    }
  }
  home.map(|h| std::path::PathBuf::from(h).join(".local").join("share"))
}

#[cfg(target_os = "linux")]
fn resolve_xdg_data_home() -> Option<std::path::PathBuf> {
  let xdg = std::env::var("XDG_DATA_HOME").ok();
  let home = std::env::var_os("HOME");
  resolve_xdg_data_home_from(xdg.as_deref(), home.as_deref())
}

#[cfg(target_os = "linux")]
fn resolve_exe_path_from(
  appimage: Option<std::ffi::OsString>,
  current_exe: Option<std::path::PathBuf>,
) -> Option<std::path::PathBuf> {
  appimage.map(std::path::PathBuf::from).or(current_exe)
}

#[cfg(target_os = "linux")]
fn install_linux_desktop_entry_in(
  data_home: &std::path::Path,
  exe_path: &std::path::Path,
) -> std::io::Result<()> {
  let icon_dir = data_home
    .join("icons")
    .join("hicolor")
    .join("512x512")
    .join("apps");
  let apps_dir = data_home.join("applications");

  std::fs::create_dir_all(&icon_dir)?;
  std::fs::create_dir_all(&apps_dir)?;

  let icon_path = icon_dir.join(format!("{APP_ID}.png"));
  let should_write_icon = match std::fs::read(&icon_path) {
    Ok(existing) => existing != APP_ICON_PNG,
    Err(_) => true,
  };
  if should_write_icon {
    std::fs::write(&icon_path, APP_ICON_PNG)?;
  }

  let exe_escaped = exe_path.to_string_lossy().replace('"', "\\\"");
  let icon_str = icon_path.to_string_lossy();
  let desktop_content = format!(
    "[Desktop Entry]\n\
     Type=Application\n\
     Name=Spritarium\n\
     Comment=Pixel Art Animation Studio for Game Assets\n\
     Exec=\"{exe_escaped}\"\n\
     Icon={icon_str}\n\
     Terminal=false\n\
     Categories=Graphics;2DGraphics;\n\
     StartupWMClass={APP_ID}\n"
  );

  let desktop_path = apps_dir.join(format!("{APP_ID}.desktop"));
  let should_write_desktop = match std::fs::read_to_string(&desktop_path) {
    Ok(existing) => existing != desktop_content,
    Err(_) => true,
  };
  if should_write_desktop {
    std::fs::write(&desktop_path, desktop_content)?;
  }

  Ok(())
}

#[cfg(target_os = "linux")]
fn ensure_linux_desktop_entry_with(
  system_apps: &std::path::Path,
  data_home: Option<std::path::PathBuf>,
  exe_path: Option<std::path::PathBuf>,
) {
  if system_apps.join(format!("{APP_ID}.desktop")).exists()
    || system_apps.join("Spritarium.desktop").exists()
  {
    return;
  }

  let Some(data_home) = data_home else {
    return;
  };
  let Some(exe_path) = exe_path else {
    return;
  };

  let _ = install_linux_desktop_entry_in(&data_home, &exe_path);
}

/// Ensures GNOME/Wayland can resolve Spritarium's dock icon when launched via `tauri dev`
/// or a portable binary/AppImage without a system-wide `/usr/share/applications/` entry.
#[cfg(target_os = "linux")]
fn ensure_linux_desktop_entry() {
  let system_apps = std::path::Path::new("/usr/share/applications");
  let data_home = resolve_xdg_data_home();
  let exe_path = resolve_exe_path_from(
    std::env::var_os("APPIMAGE"),
    std::env::current_exe().ok(),
  );
  ensure_linux_desktop_entry_with(system_apps, data_home, exe_path);
}

#[tauri::command]
fn read_project_file(path: String) -> Result<String, String> {
  std::fs::read_to_string(&path)
    .map_err(|err| format!("No se pudo leer el archivo '{}': {}", path, err))
}

#[tauri::command]
fn write_project_file(path: String, content: String) -> Result<(), String> {
  std::fs::write(&path, content)
    .map_err(|err| format!("No se pudo guardar el archivo '{}': {}", path, err))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  #[cfg(target_os = "linux")]
  ensure_linux_desktop_entry();

  let bridge_state = agent_bridge::AgentBridgeState::new();

  tauri::Builder::default()
    .manage(bridge_state.clone())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .invoke_handler(tauri::generate_handler![
      read_project_file,
      write_project_file,
      agent_bridge::agent_bridge_set_ready,
      agent_bridge::agent_bridge_respond,
      agent_bridge::agent_bridge_get_status,
      agent_bridge::agent_bridge_set_enabled,
      agent_bridge::agent_bridge_regenerate_token,
      agent_bridge::write_text_file_direct,
      agent_bridge::read_binary_file_b64,
      agent_bridge::write_binary_file_b64,
      agent_bridge::ensure_directory,
    ])
    .setup(move |app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      #[cfg(target_os = "linux")]
      {
        use tauri::Manager;
        if let (Some(window), Some(icon)) = (
          app.get_webview_window("main"),
          app.default_window_icon().cloned(),
        ) {
          let _ = window.set_icon(icon);
        }
      }

      agent_bridge::start_bridge_for_app(app.handle().clone(), bridge_state.clone());

      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app_handle, event| {
      if let tauri::RunEvent::Exit = event {
        use tauri::Manager;
        app_handle
          .state::<agent_bridge::AgentBridgeState>()
          .shutdown_sync();
      }
    });
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::atomic::{AtomicU64, Ordering};
  use std::time::{SystemTime, UNIX_EPOCH};

  static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

  fn unique_suffix() -> String {
    let nanos = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap()
      .as_nanos();
    let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    format!("{pid}_{nanos}_{seq}")
  }

  fn temp_test_path(name: &str) -> String {
    std::env::temp_dir()
      .join(format!("spritarium_test_{}_{}.json", name, unique_suffix()))
      .to_string_lossy()
      .into_owned()
  }

  fn temp_test_dir(name: &str) -> std::path::PathBuf {
    std::env::temp_dir().join(format!("spritarium_dir_{}_{}", name, unique_suffix()))
  }

  #[test]
  fn writes_and_reads_project_file_round_trip() {
    let path = temp_test_path("round_trip");
    let payload = r#"{"format":"spritarium-project","version":1}"#.to_string();

    write_project_file(path.clone(), payload.clone()).expect("write should succeed");
    let loaded = read_project_file(path.clone()).expect("read should succeed");
    assert_eq!(loaded, payload);

    let _ = std::fs::remove_file(&path);
  }

  #[test]
  fn overwrites_existing_file_and_handles_utf8_and_empty_content() {
    let path = temp_test_path("overwrite_utf8");

    write_project_file(path.clone(), "".to_string()).expect("empty write should succeed");
    assert_eq!(read_project_file(path.clone()).unwrap(), "");

    let utf8_payload = r#"{"name":"Héroe_Slime","note":"áéíóú 🎮"}"#.to_string();
    write_project_file(path.clone(), utf8_payload.clone()).expect("utf8 overwrite should succeed");
    assert_eq!(read_project_file(path.clone()).unwrap(), utf8_payload);

    let _ = std::fs::remove_file(&path);
  }

  #[test]
  fn returns_error_when_reading_missing_file() {
    let path = temp_test_path("missing");
    let err = read_project_file(path.clone()).expect_err("missing file should return error");
    assert!(err.contains("No se pudo leer el archivo"));
    assert!(err.contains(&path));
  }

  #[test]
  fn returns_error_when_writing_to_missing_parent_directory() {
    let missing_dir = temp_test_dir("no_parent");
    let path = missing_dir
      .join("project.json")
      .to_string_lossy()
      .into_owned();
    let err = write_project_file(path.clone(), "{}".to_string())
      .expect_err("write to missing dir should return error");
    assert!(err.contains("No se pudo guardar el archivo"));
    assert!(err.contains(&path));
  }

  #[cfg(target_os = "linux")]
  #[test]
  fn resolves_xdg_data_home_from_env_values() {
    use std::ffi::OsStr;
    use std::path::PathBuf;

    assert_eq!(
      resolve_xdg_data_home_from(Some("/custom/data"), Some(OsStr::new("/home/u"))),
      Some(PathBuf::from("/custom/data"))
    );
    assert_eq!(
      resolve_xdg_data_home_from(Some("  /trimmed/data  "), Some(OsStr::new("/home/u"))),
      Some(PathBuf::from("/trimmed/data"))
    );
    assert_eq!(
      resolve_xdg_data_home_from(Some("   "), Some(OsStr::new("/home/u"))),
      Some(PathBuf::from("/home/u/.local/share"))
    );
    assert_eq!(
      resolve_xdg_data_home_from(None, Some(OsStr::new("/home/u"))),
      Some(PathBuf::from("/home/u/.local/share"))
    );
    assert_eq!(resolve_xdg_data_home_from(Some(""), None), None);
    assert_eq!(resolve_xdg_data_home_from(None, None), None);

    // Smoke call to ensure the live env wrapper runs cleanly
    let _ = resolve_xdg_data_home();
  }

  #[cfg(target_os = "linux")]
  #[test]
  fn resolves_exe_path_preferring_appimage() {
    use std::ffi::OsString;
    use std::path::PathBuf;

    assert_eq!(
      resolve_exe_path_from(
        Some(OsString::from("/opt/Spritarium.AppImage")),
        Some(PathBuf::from("/tmp/bin/spritarium"))
      ),
      Some(PathBuf::from("/opt/Spritarium.AppImage"))
    );
    assert_eq!(
      resolve_exe_path_from(None, Some(PathBuf::from("/tmp/bin/spritarium"))),
      Some(PathBuf::from("/tmp/bin/spritarium"))
    );
    assert_eq!(resolve_exe_path_from(None, None), None);
  }

  #[cfg(target_os = "linux")]
  #[test]
  fn installs_linux_desktop_entry_and_icon_with_matching_app_id() {
    let root = temp_test_dir("xdg_install");
    let fake_exe = root.join("spritarium");

    install_linux_desktop_entry_in(&root, &fake_exe).expect("install should succeed");

    let icon_path = root
      .join("icons")
      .join("hicolor")
      .join("512x512")
      .join("apps")
      .join(format!("{APP_ID}.png"));
    let desktop_path = root.join("applications").join(format!("{APP_ID}.desktop"));

    assert!(icon_path.exists());
    assert_eq!(std::fs::read(&icon_path).unwrap(), APP_ICON_PNG);
    let desktop = std::fs::read_to_string(&desktop_path).expect("desktop file should exist");
    assert!(desktop.contains("Name=Spritarium"));
    assert!(desktop.contains(&format!("StartupWMClass={APP_ID}")));
    assert!(desktop.contains(&icon_path.to_string_lossy().into_owned()));

    // Second run with identical contents is idempotent (hits Ok(existing) == ... branches)
    install_linux_desktop_entry_in(&root, &fake_exe).expect("idempotent reinstall should succeed");
    assert_eq!(std::fs::read(&icon_path).unwrap(), APP_ICON_PNG);
    assert_eq!(std::fs::read_to_string(&desktop_path).unwrap(), desktop);

    // Overwrites stale icon and desktop entry when contents differ
    std::fs::write(&icon_path, b"stale-icon").unwrap();
    std::fs::write(&desktop_path, "stale-desktop").unwrap();
    let quoted_exe = root.join("my\"spritarium");
    install_linux_desktop_entry_in(&root, &quoted_exe).expect("overwrite should succeed");
    assert_eq!(std::fs::read(&icon_path).unwrap(), APP_ICON_PNG);
    let updated = std::fs::read_to_string(&desktop_path).unwrap();
    assert!(updated.contains(r#"Exec=""#));
    assert!(updated.contains(r#"my\"spritarium"#));

    let _ = std::fs::remove_dir_all(&root);
  }

  #[cfg(target_os = "linux")]
  #[test]
  fn install_linux_desktop_entry_propagates_io_errors() {
    let root = temp_test_dir("xdg_errors");
    let blocker_file = root.join("file_not_dir");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(&blocker_file, b"not a directory").unwrap();

    // data_home is a regular file -> create_dir_all(&icon_dir) fails
    assert!(install_linux_desktop_entry_in(&blocker_file, std::path::Path::new("/bin/app")).is_err());

    // icon path is a directory -> fs::write(&icon_path) fails
    let icon_root = temp_test_dir("xdg_icon_dir");
    let icon_as_dir = icon_root
      .join("icons")
      .join("hicolor")
      .join("512x512")
      .join("apps")
      .join(format!("{APP_ID}.png"));
    std::fs::create_dir_all(&icon_as_dir).unwrap();
    assert!(install_linux_desktop_entry_in(&icon_root, std::path::Path::new("/bin/app")).is_err());

    // desktop path is a directory -> fs::write(&desktop_path) fails
    let desk_root = temp_test_dir("xdg_desk_dir");
    let desk_as_dir = desk_root.join("applications").join(format!("{APP_ID}.desktop"));
    std::fs::create_dir_all(&desk_as_dir).unwrap();
    assert!(install_linux_desktop_entry_in(&desk_root, std::path::Path::new("/bin/app")).is_err());

    // apps_dir is a regular file -> create_dir_all(&apps_dir) fails
    let apps_root = temp_test_dir("xdg_apps_file");
    std::fs::create_dir_all(&apps_root).unwrap();
    std::fs::write(apps_root.join("applications"), b"not a dir").unwrap();
    assert!(install_linux_desktop_entry_in(&apps_root, std::path::Path::new("/bin/app")).is_err());

    let _ = std::fs::remove_dir_all(&root);
    let _ = std::fs::remove_dir_all(&icon_root);
    let _ = std::fs::remove_dir_all(&desk_root);
    let _ = std::fs::remove_dir_all(&apps_root);
  }

  #[cfg(target_os = "linux")]
  #[test]
  fn ensure_linux_desktop_entry_respects_system_entries_and_missing_inputs() {
    let sys_apps = temp_test_dir("sys_apps");
    let data_home = temp_test_dir("ensure_data");
    std::fs::create_dir_all(&sys_apps).unwrap();
    let exe = std::path::PathBuf::from("/opt/spritarium");
    let desktop_out = data_home.join("applications").join(format!("{APP_ID}.desktop"));

    // Skips when {APP_ID}.desktop exists in system_apps
    let sys_id_file = sys_apps.join(format!("{APP_ID}.desktop"));
    std::fs::write(&sys_id_file, "").unwrap();
    ensure_linux_desktop_entry_with(&sys_apps, Some(data_home.clone()), Some(exe.clone()));
    assert!(!desktop_out.exists());
    std::fs::remove_file(&sys_id_file).unwrap();

    // Skips when Spritarium.desktop exists in system_apps
    let sys_name_file = sys_apps.join("Spritarium.desktop");
    std::fs::write(&sys_name_file, "").unwrap();
    ensure_linux_desktop_entry_with(&sys_apps, Some(data_home.clone()), Some(exe.clone()));
    assert!(!desktop_out.exists());
    std::fs::remove_file(&sys_name_file).unwrap();

    // No-op when data_home is None
    ensure_linux_desktop_entry_with(&sys_apps, None, Some(exe.clone()));
    assert!(!desktop_out.exists());

    // No-op when exe_path is None
    ensure_linux_desktop_entry_with(&sys_apps, Some(data_home.clone()), None);
    assert!(!desktop_out.exists());

    // Installs when no system entry exists and both paths are present
    ensure_linux_desktop_entry_with(&sys_apps, Some(data_home.clone()), Some(exe));
    assert!(desktop_out.exists());

    let _ = std::fs::remove_dir_all(&sys_apps);
    let _ = std::fs::remove_dir_all(&data_home);
  }

  #[test]
  fn detects_mcp_cli_flag() {
    assert!(!should_run_mcp_mode(["spritarium"]));
    assert!(!should_run_mcp_mode(["spritarium", "--other"]));
    assert!(should_run_mcp_mode(["spritarium", "--mcp"]));
    assert!(should_run_mcp_mode(["spritarium", "mcp"]));
  }
}
