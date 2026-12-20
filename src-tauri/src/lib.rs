#[cfg(target_os = "linux")]
const APP_ID: &str = "com.spritarium.studio";
#[cfg(target_os = "linux")]
const APP_ICON_PNG: &[u8] = include_bytes!("../icons/icon.png");

#[cfg(target_os = "linux")]
fn resolve_xdg_data_home() -> Option<std::path::PathBuf> {
  if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
    let trimmed = xdg.trim();
    if !trimmed.is_empty() {
      return Some(std::path::PathBuf::from(trimmed));
    }
  }
  std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".local").join("share"))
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

/// Ensures GNOME/Wayland can resolve Spritarium's dock icon when launched via `tauri dev`
/// or a portable binary/AppImage without a system-wide `/usr/share/applications/` entry.
#[cfg(target_os = "linux")]
fn ensure_linux_desktop_entry() {
  let system_apps = std::path::Path::new("/usr/share/applications");
  if system_apps.join(format!("{APP_ID}.desktop")).exists()
    || system_apps.join("Spritarium.desktop").exists()
  {
    return;
  }

  let Some(data_home) = resolve_xdg_data_home() else {
    return;
  };
  let exe_path = std::env::var_os("APPIMAGE")
    .map(std::path::PathBuf::from)
    .or_else(|| std::env::current_exe().ok());
  let Some(exe_path) = exe_path else {
    return;
  };

  let _ = install_linux_desktop_entry_in(&data_home, &exe_path);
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

  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .invoke_handler(tauri::generate_handler![read_project_file, write_project_file])
    .setup(|app| {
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

      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::time::{SystemTime, UNIX_EPOCH};

  fn temp_test_path(name: &str) -> String {
    let nanos = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap()
      .as_nanos();
    std::env::temp_dir()
      .join(format!("spritarium_test_{}_{}.json", name, nanos))
      .to_string_lossy()
      .into_owned()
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
  fn returns_error_when_reading_missing_file() {
    let path = temp_test_path("missing");
    let res = read_project_file(path);
    assert!(res.is_err());
  }

  #[cfg(target_os = "linux")]
  #[test]
  fn installs_linux_desktop_entry_and_icon_with_matching_app_id() {
    let nanos = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap()
      .as_nanos();
    let root = std::env::temp_dir().join(format!("spritarium_xdg_test_{nanos}"));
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
    let desktop = std::fs::read_to_string(&desktop_path).expect("desktop file should exist");
    assert!(desktop.contains("Name=Spritarium"));
    assert!(desktop.contains(&format!("StartupWMClass={APP_ID}")));
    assert!(desktop.contains(&icon_path.to_string_lossy().into_owned()));

    let _ = std::fs::remove_dir_all(&root);
  }
}
