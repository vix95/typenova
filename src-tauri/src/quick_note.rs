//! The quick note: a shortcut that works in every program opens a small window over the others, and what is written there goes to the main window, which keeps it.
//! Also the icon beside the clock, with which the program can stay when its window is closed, and the messages of the system.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;

const LABEL: &str = "quick";
const TRAY: &str = "tray";

/// Closing the main window only hides it (the icon beside the clock is there).
static STAYS: AtomicBool = AtomicBool::new(false);
static CURRENT: Mutex<Option<Shortcut>> = Mutex::new(None);

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
  tauri_plugin_global_shortcut::Builder::new()
    .with_handler(|app, _shortcut, event| {
      if event.state() == ShortcutState::Pressed {
        let app = app.clone();
        // A window cannot be made from inside the handler: it waits for the thread the handler is on.
        tauri::async_runtime::spawn(async move { let _ = show(&app); });
      }
    })
    .build()
}

/// Whether a request to close the main window should only hide it.
pub fn hides_instead(app: &AppHandle) -> bool { STAYS.load(Ordering::SeqCst) && app.tray_by_id(TRAY).is_some() }

fn show(app: &AppHandle) -> Result<(), String> {
  let window = match app.get_webview_window(LABEL) {
    Some(window) => window,
    None => {
      let mut window = tauri::WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::App("quick.html".into()));
      // The windows of one profile must have the same arguments of the browser, or the system refuses the second one.
      if let Some(arguments) = app.config().app.windows.first().and_then(|main| main.additional_browser_args.clone()) { window = window.additional_browser_args(&arguments); }
      let window = window
        .title("TypeNova")
        .inner_size(520.0, 236.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .map_err(|error| error.to_string())?;
      crate::harden_webview(&window);
      window
    }
  };
  let _ = window.eval("window.quickShown && window.quickShown()");
  #[cfg(debug_assertions)]
  if std::env::var_os("TYPENOVA_E2E_BACKGROUND").is_some() {
    let _ = window.set_position(tauri::PhysicalPosition::new(-30_000, 100));
    return window.show().map_err(|error| error.to_string());
  }
  let _ = window.center();
  window.show().map_err(|error| error.to_string())?;
  window.set_focus().map_err(|error| error.to_string())
}

fn show_main(app: &AppHandle) {
  if let Some(window) = app.get_webview_window("main") {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
  }
}

#[tauri::command]
pub async fn quick_show(app: AppHandle) -> Result<(), String> { show(&app) }

#[tauri::command]
pub fn quick_hide(app: AppHandle) { if let Some(window) = app.get_webview_window(LABEL) { let _ = window.hide(); } }

#[derive(serde::Serialize, Clone)]
struct QuickNote { text: String, target: String }

/// From the small window to the main one.
#[tauri::command]
pub fn quick_save(app: AppHandle, text: String, target: String) -> Result<(), String> {
  app.emit_to("main", "quick-note", QuickNote { text, target }).map_err(|error| error.to_string())
}

/// The answer of the main window: the note is kept (the small window closes), or why it could not be.
#[tauri::command]
pub fn quick_done(app: AppHandle, problem: Option<String>) -> Result<(), String> {
  let Some(window) = app.get_webview_window(LABEL) else { return Ok(()) };
  if problem.is_none() { let _ = window.hide(); }
  let literal = serde_json::to_string(&problem).map_err(|error| error.to_string())?;
  window.eval(format!("window.quickDone && window.quickDone({literal})")).map_err(|error| error.to_string())
}

/// Sets the shortcut (none switches it off). The one that worked before stays when the new one is taken by another program.
#[tauri::command]
pub fn quick_shortcut(app: AppHandle, shortcut: Option<String>) -> Result<(), String> {
  let wanted = match shortcut.as_deref() {
    Some(text) => Some(text.parse::<Shortcut>().map_err(|error| error.to_string())?),
    None => None,
  };
  let mut current = CURRENT.lock().map_err(|error| error.to_string())?;
  if *current == wanted { return Ok(()); }
  // A test must not take keys from the person at the computer.
  #[cfg(debug_assertions)]
  if std::env::var_os("TYPENOVA_E2E_BACKGROUND").is_some() { *current = wanted; return Ok(()); }
  if let Some(new) = wanted { app.global_shortcut().register(new).map_err(|error| error.to_string())?; }
  if let Some(old) = current.take() { let _ = app.global_shortcut().unregister(old); }
  *current = wanted;
  Ok(())
}

/// Puts the icon beside the clock (or takes it away); the words of its menu come in the language of the program.
#[tauri::command]
pub fn tray_set(app: AppHandle, on: bool, open: String, note: String, quit: String) -> Result<(), String> {
  STAYS.store(on, Ordering::SeqCst);
  let _ = app.remove_tray_by_id(TRAY);
  if !on { show_hidden(&app); return Ok(()); }
  build_tray(&app, &open, &note, &quit).map_err(|error| { STAYS.store(false, Ordering::SeqCst); error.to_string() })
}

/// Without the icon a hidden window could not be brought back.
fn show_hidden(app: &AppHandle) {
  if app.get_webview_window("main").is_some_and(|window| !window.is_visible().unwrap_or(true)) { show_main(app); }
}

fn build_tray(app: &AppHandle, open: &str, note: &str, quit: &str) -> tauri::Result<()> {
  let menu = Menu::with_items(app, &[&MenuItem::with_id(app, "open", open, true, None::<&str>)?, &MenuItem::with_id(app, "note", note, true, None::<&str>)?, &MenuItem::with_id(app, "quit", quit, true, None::<&str>)?])?;
  let mut tray = TrayIconBuilder::with_id(TRAY).tooltip("TypeNova").menu(&menu).show_menu_on_left_click(false);
  if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
  tray
    .on_menu_event(|app, event| match event.id().as_ref() {
      "open" => show_main(app),
      "note" => { let app = app.clone(); tauri::async_runtime::spawn(async move { let _ = show(&app); }); }
      "quit" => {
        STAYS.store(false, Ordering::SeqCst);
        // Closed like by its own button, so that everything is written first.
        if let Some(window) = app.get_webview_window("main") { let _ = window.close(); } else { app.exit(0); }
      }
      _ => {}
    })
    .on_tray_icon_event(|tray, event| {
      if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event { show_main(tray.app_handle()); }
    })
    .build(app)?;
  Ok(())
}

/// A message of the system.
#[tauri::command]
pub fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
  #[cfg(debug_assertions)]
  if let Some(file) = std::env::var_os("TYPENOVA_E2E_NOTICES") {
    use std::io::Write;
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(file).map_err(|error| error.to_string())?;
    return writeln!(file, "{title}|{body}").map_err(|error| error.to_string());
  }
  app.notification().builder().title(title).body(body).show().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_shortcuts_of_the_page_are_understood() {
    for text in ["Ctrl+Alt+Space", "Ctrl+Shift+KeyK", "Super+Alt+KeyN", "Ctrl+Alt+F9", "Ctrl+Shift+Digit1"] { assert!(text.parse::<Shortcut>().is_ok(), "{text}"); }
    assert!("Ctrl+".parse::<Shortcut>().is_err());
  }
}
