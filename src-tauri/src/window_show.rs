//! Shows a window that was created hidden and prepared (its place, size and mode), so that it appears once, in its final state.
//!
//! On Windows, showing a maximized window through the window library makes it visible, hidden and visible again, which is seen as a blink.
//! The window is therefore cloaked (kept off the screen by the desktop compositor) for the moment it is shown.

use tauri::WebviewWindow;

/// Shows `window` and gives it the focus. The cloak is always taken off again, whatever the showing gave.
pub fn show_prepared(window: &WebviewWindow) {
  #[cfg(debug_assertions)]
  if in_background() {
    let _ = window.set_skip_taskbar(true);
    let _ = window.set_focusable(false);
    let _ = window.set_position(tauri::PhysicalPosition::new(-30_000, 100));
    let _ = window.show();
    return;
  }
  set_cloak(window, true);
  let _ = window.show();
  set_cloak(window, false);
  let _ = window.set_focus();
}

/// The end-to-end tests (debug build only) keep their windows beside the screens, out of the taskbar and without the focus, so that they do not get in the way
/// of the person at the computer. The window is not focused when shown because their configuration says so (`e2e/tauri.e2e.conf.json`).
#[cfg(debug_assertions)]
fn in_background() -> bool {
  std::env::var_os("TYPENOVA_E2E_BACKGROUND").is_some()
}

#[cfg(windows)]
fn set_cloak(window: &WebviewWindow, cloaked: bool) {
  use std::ffi::c_void;
  #[link(name = "dwmapi")]
  extern "system" {
    fn DwmSetWindowAttribute(window: *mut c_void, attribute: u32, value: *const c_void, size: u32) -> i32;
  }
  const DWMWA_CLOAK: u32 = 13;
  let Ok(handle) = window.hwnd() else { return };
  let value = i32::from(cloaked);
  // SAFETY: the handle belongs to a living window of this program, and the attribute takes a 4-byte BOOL, which outlives the call.
  unsafe { DwmSetWindowAttribute(handle.0, DWMWA_CLOAK, std::ptr::from_ref(&value).cast(), 4); }
}

#[cfg(not(windows))]
fn set_cloak(_window: &WebviewWindow, _cloaked: bool) {}
