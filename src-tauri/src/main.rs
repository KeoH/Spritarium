// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  if spritarium_lib::should_run_mcp_mode(std::env::args()) {
    spritarium_lib::run_mcp_stdio();
    return;
  }
  spritarium_lib::run();
}
