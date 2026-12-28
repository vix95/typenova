mod agent;
mod ai;
mod cache_cleanup;
mod clipboard_files;
mod ftp;
mod git;
mod git_sync;
mod git_ops;
mod git_remote;
mod git_work;
mod git_review;
mod markdown_scan;
mod notebook;
mod repo_dictionary;
mod page_server;
mod quick_note;
mod remote_image;
mod secrets;
mod dictation;
mod engine;
mod semantic;
mod spell;
mod sqlite_view;
mod terminal;
mod terminal_marks;
mod trash_bin;
mod updates;
mod window_fit;
mod window_show;
mod window_state;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

/// Files the preview and the viewers may load from outside the pre-granted folders: images, PDF, audio and video.
const PREVIEW_IMAGE_EXTENSIONS: [&str; 29] = [
  "png", "jpg", "jpeg", "jfif", "gif", "webp", "svg", "bmp", "ico", "avif", "apng", "tif", "tiff", "pdf",
  "mp3", "wav", "ogg", "oga", "m4a", "flac", "aac", "opus", "weba", "mp4", "m4v", "webm", "ogv", "mov", "mkv",
];

/// Validates a path referenced by an image in an opened Markdown document and returns its canonical,
/// symlink-resolved form without the Windows verbatim (`\?\`) prefix.
///
/// Only existing regular files with an image extension are accepted, so the grant can never widen
/// to a directory, to a non-image file, or to a path that does not exist.
fn preview_image_grant_path(path: &str) -> Result<PathBuf, String> {
  grant_path(path, &PREVIEW_IMAGE_EXTENSIONS)
}

fn grant_path(path: &str, allowed: &[&str]) -> Result<PathBuf, String> {
  let canonical = std::fs::canonicalize(Path::new(path)).map_err(|error| format!("cannot resolve image path: {error}"))?;
  let extension = canonical
    .extension()
    .and_then(|value| value.to_str())
    .map(|value| value.to_ascii_lowercase())
    .unwrap_or_default();
  if !allowed.contains(&extension.as_str()) {
    return Err("this kind of file cannot be granted to the preview".into());
  }
  if !canonical.is_file() {
    return Err("not a file".into());
  }
  let text = canonical.to_string_lossy();
  Ok(match text.strip_prefix(r"\\?\") {
    Some(stripped) if !stripped.starts_with("UNC\\") => PathBuf::from(stripped),
    _ => canonical,
  })
}

/// Lets the preview display one local image that a document the user opened refers to.
///
/// The asset protocol scope stays limited to the home and app-data folders and to folders the user
/// picked in native dialogs; this grants read access to exactly one image file, on demand.
fn grant_preview_image<R: tauri::Runtime>(app: &impl Manager<R>, path: &str) -> Result<(), String> {
  let granted = preview_image_grant_path(path)?;
  app.asset_protocol_scope().allow_file(&granted).map_err(|error| error.to_string())
}

/// Files named on the command line (a double click in the file manager passes the path): existing regular files only.
fn launch_paths(args: &[String]) -> Vec<String> {
  args
    .iter()
    .skip(1)
    .filter(|argument| !argument.starts_with('-'))
    .filter_map(|argument| {
      let path = Path::new(argument);
      if !path.is_file() {
        return None;
      }
      let canonical = std::fs::canonicalize(path).ok()?;
      let text = canonical.to_string_lossy();
      Some(text.strip_prefix(r"\\?\").map(str::to_owned).unwrap_or_else(|| text.into_owned()))
    })
    .collect()
}

/// Lets the app read the files it was asked to open from outside (the file system scope only covers what the user picked in the app).
fn grant_launch_files<R: tauri::Runtime>(app: &impl Manager<R>, paths: &[String]) {
  use tauri_plugin_fs::FsExt;
  for path in paths {
    let _ = app.fs_scope().allow_file(path);
    let _ = app.asset_protocol_scope().allow_file(path);
  }
}

/// For the end-to-end tests only (a debug build): folders named in `TYPENOVA_E2E_FOLDERS` are granted to the file system scope at start, as if the user had picked them
/// in the folder dialog, which a test cannot drive. It does not exist in a release build.
#[cfg(debug_assertions)]
fn grant_e2e_folders<R: tauri::Runtime>(app: &impl Manager<R>) {
  use tauri_plugin_fs::FsExt;
  if let Some(list) = std::env::var_os("TYPENOVA_E2E_FOLDERS") {
    for folder in std::env::split_paths(&list) {
      // An empty entry would be the empty path, which as a recursive scope means everything.
      if folder.as_os_str().is_empty() { continue; }
      let _ = app.fs_scope().allow_directory(&folder, true);
    }
  }
}

/// Paths given on the command line at startup, until the page asks for them.
static PENDING_LAUNCH_PATHS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// For the end-to-end tests only (a debug build): the answer a test prepared for the next file dialog of a kind ("save", "open"), taken from
/// the file named in `TYPENOVA_E2E_DIALOGS` (one "kind<TAB>path" a line). A release build always answers nothing, and the real dialog opens.
#[tauri::command]
fn test_dialog_answer(kind: String) -> Option<String> {
  if !cfg!(debug_assertions) { return None; }
  let file = std::env::var_os("TYPENOVA_E2E_DIALOGS")?;
  let text = std::fs::read_to_string(&file).ok()?;
  let mut lines: Vec<&str> = text.lines().collect();
  let at = lines.iter().position(|line| line.split('\t').next() == Some(kind.as_str()))?;
  let answer = lines.remove(at).split_once('\t')?.1.to_string();
  std::fs::write(&file, lines.join("\n")).ok()?;
  Some(answer)
}

#[tauri::command(async)]
fn take_launch_paths() -> Vec<String> {
  PENDING_LAUNCH_PATHS.lock().map(|mut paths| std::mem::take(&mut *paths)).unwrap_or_default()
}

/// Registers the folder of an HTML page for the `tnpage` scheme and returns the URL path to load it from; its relative
/// links then resolve inside `root` (a project folder holding the page) or the page's own folder.
#[tauri::command(async)]
fn open_page(path: String, root: Option<String>) -> Result<String, String> {
  let file = grant_path(&path, &page_server::PAGE_EXTENSIONS)?;
  page_server::register_page(&file, root.as_deref())
}

#[tauri::command]
fn allow_preview_image(app: AppHandle, path: String) -> Result<(), String> {
  grant_preview_image(&app, &path)
}

/// Number used to give every extra document window its own label (`doc-1`, `doc-2`, ...).
static DOCUMENT_WINDOWS: AtomicU32 = AtomicU32::new(1);

/// In-app URL of a document window. The token only names a hand-off entry the frontend staged for the new window, so
/// anything but a short plain token is refused.
fn document_window_url(token: &str) -> Result<String, String> {
  let plain = !token.is_empty() && token.len() <= 64 && token.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
  if !plain {
    return Err("invalid document hand-off token".to_string());
  }
  Ok(format!("index.html?detach={token}"))
}

/// Opens an additional editor window for a document torn off a tab. Async on purpose: creating a window from a
/// synchronous command can deadlock on Windows.
#[tauri::command]
async fn open_document_window(app: AppHandle, token: String) -> Result<(), String> {
  let url = document_window_url(&token)?;
  let label = format!("doc-{}", DOCUMENT_WINDOWS.fetch_add(1, Ordering::Relaxed));
  tauri::WebviewWindowBuilder::new(&app, label, tauri::WebviewUrl::App(url.into()))
    .title("TypeNova")
    .inner_size(1200.0, 800.0)
    .min_inner_size(900.0, 500.0)
    .decorations(false)
    .visible(false)
    .build()
    .map(|window| { harden_webview(&window); window_fit::fit_to_work_area(&window); window_show::show_prepared(&window); })
    .map_err(|error| error.to_string())
}

/// Turns off the browser features of the webview that make no sense in a desktop application: developer tools (F12,
/// Ctrl+Shift+I), the browser accelerator keys (reload, view source, print, find, zoom, history navigation ...), the
/// link status bar, zoom and swipe navigation, and form autofill. Editing keys (copy, paste, undo) are not affected.
#[cfg(windows)]
fn harden_webview(window: &tauri::WebviewWindow) {
  let _ = window.with_webview(|webview| unsafe {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Settings3, ICoreWebView2Settings4, ICoreWebView2Settings5, ICoreWebView2Settings6};
    use windows_core::Interface;
    let Ok(core) = webview.controller().CoreWebView2() else { return };
    let Ok(settings) = core.Settings() else { return };
    // Reading the clipboard (the Paste of a context menu, of the terminal) must not ask the person for permission, as a web page would: this is the program's own window.
    {
      use webview2_com::Microsoft::Web::WebView2::Win32::{COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ, COREWEBVIEW2_PERMISSION_STATE_ALLOW};
      let mut token = 0i64;
      let handler = webview2_com::PermissionRequestedEventHandler::create(Box::new(|_, args| {
        let Some(args) = args else { return Ok(()) };
        let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
        args.PermissionKind(&mut kind)?;
        if kind == COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ {
          args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
        }
        Ok(())
      }));
      let _ = core.add_PermissionRequested(&handler, &mut token);
    }
    let _ = settings.SetAreDevToolsEnabled(false);
    let _ = settings.SetIsStatusBarEnabled(false);
    let _ = settings.SetIsZoomControlEnabled(false);
    if let Ok(settings3) = settings.cast::<ICoreWebView2Settings3>() {
      let _ = settings3.SetAreBrowserAcceleratorKeysEnabled(false);
    }
    if let Ok(settings4) = settings.cast::<ICoreWebView2Settings4>() {
      let _ = settings4.SetIsGeneralAutofillEnabled(false);
      let _ = settings4.SetIsPasswordAutosaveEnabled(false);
    }
    if let Ok(settings5) = settings.cast::<ICoreWebView2Settings5>() {
      let _ = settings5.SetIsPinchZoomEnabled(false);
    }
    if let Ok(settings6) = settings.cast::<ICoreWebView2Settings6>() {
      let _ = settings6.SetIsSwipeNavigationEnabled(false);
    }
    #[cfg(debug_assertions)]
    {
      let mut devtools = windows_core::BOOL(0);
      let mut accelerators = windows_core::BOOL(0);
      let devtools_read = settings.AreDevToolsEnabled(&mut devtools).is_ok();
      let accelerators_read = settings.cast::<ICoreWebView2Settings3>().map(|value| value.AreBrowserAcceleratorKeysEnabled(&mut accelerators).is_ok()).unwrap_or(false);
      eprintln!(
        "webview hardened: devtools enabled = {} (read: {devtools_read}), browser accelerator keys enabled = {} (read: {accelerators_read})",
        devtools.as_bool(),
        accelerators.as_bool()
      );
    }
  });
}

#[cfg(not(windows))]
fn harden_webview(_window: &tauri::WebviewWindow) {}

/// Editor windows are the main window and the document windows; helper windows (the drag ghost) never take drops.
fn is_editor_window_label(label: &str) -> bool {
  label == "main" || label.starts_with("doc-")
}

/// Label of the small click-through window that follows the cursor while a tab is dragged outside its window.
const DRAG_GHOST_LABEL: &str = "drag-ghost";

/// Percent-encodes text for use in a URL fragment.
fn percent_encode(text: &str) -> String {
  let mut out = String::with_capacity(text.len());
  for byte in text.bytes() {
    if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
      out.push(byte as char);
    } else {
      out.push_str(&format!("%{byte:02X}"));
    }
  }
  out
}

/// Whether the drag ghost should be on screen: set when a drag asks for it, cleared when the drag ends. Creating the ghost window takes a while (it is a web view),
/// and the drag may be over before that: the ghost must then stay hidden once it exists, or it would hang on the screen for good.
static GHOST_WANTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Shows (creating it on first use) the drag ghost: a transparent, borderless, always-on-top window that ignores the
/// mouse, so the dragged tab stays visible above any other window, including other TypeNova windows. `payload` is a JSON
/// object with the texts and colours the page `ghost.html` displays.
#[tauri::command]
async fn drag_ghost_show(app: AppHandle, payload: String) -> Result<(), String> {
  GHOST_WANTED.store(true, std::sync::atomic::Ordering::SeqCst);
  if let Some(ghost) = app.get_webview_window(DRAG_GHOST_LABEL) {
    let literal = serde_json::to_string(&payload).map_err(|error| error.to_string())?;
    let _ = ghost.eval(format!("window.setGhost && window.setGhost(JSON.parse({literal}))"));
    drag_ghost_follow(&app);
    if GHOST_WANTED.load(std::sync::atomic::Ordering::SeqCst) { let _ = ghost.show(); }
    return Ok(());
  }
  let url = format!("ghost.html#{}", percent_encode(&payload));
  let ghost = tauri::WebviewWindowBuilder::new(&app, DRAG_GHOST_LABEL, tauri::WebviewUrl::App(url.into()))
    .title("")
    .inner_size(300.0, 72.0)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .visible(false)
    .build()
    .map_err(|error| error.to_string())?;
  harden_webview(&ghost);
  let _ = ghost.set_ignore_cursor_events(true);
  drag_ghost_follow(&app);
  if GHOST_WANTED.load(std::sync::atomic::Ordering::SeqCst) { let _ = ghost.show(); }
  Ok(())
}

/// Puts the drag ghost next to the real cursor position.
fn drag_ghost_follow(app: &AppHandle) {
  if let (Some(ghost), Ok(cursor)) = (app.get_webview_window(DRAG_GHOST_LABEL), app.cursor_position()) {
    let _ = ghost.set_position(tauri::PhysicalPosition::new(cursor.x as i32 + 16, cursor.y as i32 + 16));
  }
}

#[tauri::command]
fn drag_ghost_move(app: AppHandle) {
  drag_ghost_follow(&app);
}

#[tauri::command]
fn drag_ghost_hide(app: AppHandle) {
  GHOST_WANTED.store(false, std::sync::atomic::Ordering::SeqCst);
  if let Some(ghost) = app.get_webview_window(DRAG_GHOST_LABEL) {
    let _ = ghost.hide();
  }
}

/// A window's outer rectangle in physical screen pixels: x, y, width, height.
type WindowRect = (i32, i32, u32, u32);

/// The label of the first candidate window whose rectangle contains the point (physical screen pixels).
fn window_at_point(cursor: (f64, f64), windows: &[(String, WindowRect)]) -> Option<String> {
  windows
    .iter()
    .find(|(_, (x, y, width, height))| {
      cursor.0 >= f64::from(*x) && cursor.0 < f64::from(*x) + f64::from(*width) && cursor.1 >= f64::from(*y) && cursor.1 < f64::from(*y) + f64::from(*height)
    })
    .map(|(label, _)| label.clone())
}

/// Another visible TypeNova window under the mouse cursor, if any.
fn other_window_under_cursor(app: &AppHandle, exclude: &str) -> Option<String> {
  let cursor = app.cursor_position().ok()?;
  let candidates: Vec<(String, WindowRect)> = app
    .webview_windows()
    .into_iter()
    .filter(|(label, window)| label != exclude && is_editor_window_label(label) && window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false))
    .filter_map(|(label, window)| {
      let position = window.outer_position().ok()?;
      let size = window.outer_size().ok()?;
      Some((label, (position.x, position.y, size.width, size.height)))
    })
    .collect();
  window_at_point((cursor.x, cursor.y), &candidates)
}

/// The mouse cursor in the client coordinates (CSS pixels) of the window with this label.
fn cursor_in_window(app: &AppHandle, label: &str) -> Option<(f64, f64)> {
  let cursor = app.cursor_position().ok()?;
  let window = app.get_webview_window(label)?;
  let origin = window.inner_position().ok()?;
  let scale = window.scale_factor().ok()?;
  Some(((cursor.x - f64::from(origin.x)) / scale, (cursor.y - f64::from(origin.y)) / scale))
}

/// Window that currently shows the drop placeholder for a dragged tab (so it can be told when the tab leaves).
static HOVER_TARGET: Mutex<Option<String>> = Mutex::new(None);

#[derive(Clone, serde::Serialize)]
struct TabHoverPayload {
  title: String,
  x: f64,
  y: f64,
}

#[derive(Clone, serde::Serialize)]
struct TabDropPayload {
  token: String,
  x: f64,
  y: f64,
}

/// Tells the window that lost the dragged tab that it is gone (so it removes its drop placeholder).
fn leave_hover_target(app: &AppHandle) {
  let previous = HOVER_TARGET.lock().ok().and_then(|mut guard| guard.take());
  if let Some(label) = previous {
    let _ = app.emit_to(label.as_str(), "tab-drag-leave", ());
  }
}

/// Called repeatedly while a tab is dragged outside its window: returns the other TypeNova window under the cursor and
/// tells that window where the cursor is (`tab-drag-over`) so it can show a placeholder tab; the window the tab left is
/// told with `tab-drag-leave`.
#[tauri::command]
fn drag_hover(app: AppHandle, window: tauri::WebviewWindow, title: String) -> Option<String> {
  let target = other_window_under_cursor(&app, window.label());
  let changed = HOVER_TARGET.lock().map(|guard| *guard != target).unwrap_or(true);
  if changed {
    leave_hover_target(&app);
    if let Ok(mut guard) = HOVER_TARGET.lock() {
      *guard = target.clone();
    }
  }
  if let Some(label) = &target {
    if let Some((x, y)) = cursor_in_window(&app, label) {
      let _ = app.emit_to(label.as_str(), "tab-drag-over", TabHoverPayload { title, x, y });
    }
  }
  target
}

/// The dragged tab no longer hovers another window (it came back or was released).
#[tauri::command]
fn drag_hover_end(app: AppHandle) {
  leave_hover_target(&app);
}

/// Label of another TypeNova window under the cursor; used while a tab is being dragged to tell where it would land.
#[tauri::command]
fn window_under_cursor(app: AppHandle, window: tauri::WebviewWindow) -> Option<String> {
  other_window_under_cursor(&app, window.label())
}

/// Hands a staged document to the other window under the cursor, together with where the cursor is in that window
/// (so it can open the tab at the drop position), and brings that window forward. Returns false when no other window
/// is there (nothing was sent).
#[tauri::command]
fn deliver_tab(app: AppHandle, window: tauri::WebviewWindow, token: String) -> Result<bool, String> {
  document_window_url(&token)?;
  let Some(target) = other_window_under_cursor(&app, window.label()) else { return Ok(false) };
  if let Ok(mut guard) = HOVER_TARGET.lock() {
    *guard = None;
  }
  let (x, y) = cursor_in_window(&app, &target).unwrap_or((-1.0, -1.0));
  app.emit_to(target.as_str(), "tab-dropped", TabDropPayload { token, x, y }).map_err(|error| error.to_string())?;
  if let Some(window) = app.get_webview_window(&target) {
    let _ = window.unminimize();
    let _ = window.set_focus();
  }
  Ok(true)
}

/// Closes the calling window without any close prompt; used by a document window whose only document moved elsewhere.
#[tauri::command]
fn close_current_window(window: tauri::WebviewWindow) -> Result<(), String> {
  window.destroy().map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .register_uri_scheme_protocol("tnpage", |_context, request| page_server::handle(request))
    // Register first: a second launch forwards to this instance instead of
    // creating a second application process/window.
    .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
      }
      // A second launch with files (double click in the file manager) hands them to this instance.
      let paths = launch_paths(&argv);
      if !paths.is_empty() {
        grant_launch_files(app, &paths);
        let _ = app.emit_to("main", "open-paths", paths);
      }
    }))
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    // Persist filesystem grants created when users choose files or folders in native dialogs.
    .plugin(tauri_plugin_persisted_scope::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_notification::init())
    .plugin(quick_note::plugin())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .setup(|app| {
      cache_cleanup::claim_profile();
      if let Some(window) = app.get_webview_window("main") {
        harden_webview(&window);
        window_state::restore(app.handle(), &window);
        window_fit::fit_to_work_area(&window);
        // The window is created hidden (tauri.conf.json) and shown only now, so that it appears once, in its final place and mode.
        window_show::show_prepared(&window);
      }
      let paths = launch_paths(&std::env::args().collect::<Vec<_>>());
      grant_launch_files(app, &paths);
      // The person's own files for agents, which are opened in the editor like any other.
      use tauri_plugin_fs::FsExt;
      if let Ok(data) = app.path().app_data_dir() {
        let kit = data.join("agent-files");
        let _ = std::fs::create_dir_all(&kit);
        let _ = app.fs_scope().allow_directory(&kit, true);
        agent::kit::set_base(kit);
      }
      #[cfg(debug_assertions)]
      grant_e2e_folders(app);
      if let Ok(mut pending) = PENDING_LAUNCH_PATHS.lock() {
        *pending = paths;
      }
      Ok(())
    })
    // The hidden drag-ghost window must not keep the process alive: when the last editor window is gone the app ends.
    // Otherwise an invisible instance would remain and the single-instance guard would swallow the next launch.
    .manage(terminal::Terminals::default())
    .manage(updates::PendingUpdate::default())
    .on_window_event(|window, event| {
      if window.label() == "main" {
        let app = window.app_handle();
        match event {
          tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => { if let Some(main) = app.get_webview_window("main") { window_state::track(&main); } }
          tauri::WindowEvent::CloseRequested { api, .. } => {
            if let Some(main) = app.get_webview_window("main") { window_state::track(&main); }
            window_state::save(app);
            if quick_note::hides_instead(app) { api.prevent_close(); let _ = window.hide(); }
          }
          _ => {}
        }
      }
      if let tauri::WindowEvent::Destroyed = event {
        dictation::window_gone(window.label());
        let app = window.app_handle();
        let another_editor_left = app.webview_windows().keys().any(|label| label != window.label() && is_editor_window_label(label));
        if is_editor_window_label(window.label()) && !another_editor_left {
          terminal::kill_all(app);
          agent::command::end_all();
          engine::end_all();
          app.exit(0);
        }
      }
    })
    .invoke_handler(tauri::generate_handler![take_launch_paths, test_dialog_answer, window_state::earlier_session, updates::update_check, updates::update_install, clipboard_files::clipboard_file_list, clipboard_files::paste_clipboard_files, trash_bin::move_to_trash, quick_note::quick_show, quick_note::quick_hide, quick_note::quick_save, quick_note::quick_done, quick_note::quick_shortcut, quick_note::tray_set, quick_note::notify, git::git_repo_root, git::git_overview, git::git_log, git::git_commit_detail, git::git_file_diff, git_work::git_work_state, git_work::git_stage, git_work::git_unstage, git_work::git_commit_staged, git_work::git_push, git_work::git_switch, git_work::git_head_text, git_review::git_work_change, git_ops::git_fetch, git_ops::git_branch_create, git_ops::git_branch_delete, git_ops::git_branch_rename, git_ops::git_remote_branch_delete, git_ops::git_merge, git_ops::git_rebase, git_ops::git_cherry_pick, git_ops::git_revert, git_ops::git_reset, git_ops::git_checkout_commit, git_ops::git_tag_create, git_ops::git_tag_delete, git_ops::git_operation, git_ops::git_stash_push, git_ops::git_stash_list, git_ops::git_stash_action, git_remote::git_init, git_remote::git_clone, git_remote::git_pull, markdown_scan::markdown_scan, notebook::python::notebook_pythons, notebook::python::notebook_python_download, notebook::python::notebook_venv_create, notebook::python::notebook_pip_install, notebook::kernel::notebook_kernel_start, notebook::kernel::notebook_kernel_run, notebook::kernel::notebook_kernel_interrupt, notebook::kernel::notebook_kernel_stop, dictation::dictation_state, dictation::dictation_download, dictation::dictation_download_cancel, dictation::dictation_remove, dictation::dictation_start, dictation::dictation_stop, engine::engine_state, engine::engine_hardware, engine::engine_install, engine::engine_remove, engine::engine_hub_search, engine::engine_hub_files, engine::engine_folders, engine::engine_set_folders, engine::engine_model_download, engine::engine_download_cancel, engine::engine_model_remove, engine::engine_model_settings, engine::engine_load, engine::engine_unload, semantic::semantic_ready, semantic::semantic_index, semantic::semantic_forget, semantic::semantic_search, sqlite_view::sqlite_tables, sqlite_view::sqlite_query, remote_image::fetch_remote_image, repo_dictionary::repo_dictionary_read, repo_dictionary::repo_dictionary_write, spell::spell_check, terminal::terminal_shells, terminal::terminal_has_program, terminal::terminal_spawn, terminal::terminal_write, terminal::terminal_resize, terminal::terminal_kill, spell::spell_suggest, ai::ai_chat, ai::ai_cancel, ai::ai_list_models, agent::api::agent_stream, agent::api::agent_models, agent::files::agent_read, agent::files::agent_write, agent::files::agent_edit, agent::files::agent_text_now, agent::files::agent_restore, agent::search::agent_glob, agent::search::agent_grep, agent::search::agent_list, agent::command::agent_run, agent::command::agent_run_output, agent::command::agent_run_stop, agent::command::agent_shell, agent::context::agent_context, agent::context::agent_written, agent::screen::agent_screenshot, agent::mcp::agent_servers, agent::mcp::agent_server_start, agent::mcp::agent_server_call, agent::mcp::agent_server_stop, agent::mcp::agent_server_add, agent::hooks::agent_hooks, agent::hooks::agent_hook_run, agent::hooks::agent_worktree_add, agent::hooks::agent_worktree_remove, agent::kit_move::agent_kit_state, agent::kit_move::agent_kit_mode, agent::kit_move::agent_kit_plan, agent::kit_move::agent_kit_more, agent::kit_move::agent_kit_prepare, agent::kit_move::agent_kit_defaults, agent::kit_move::agent_kit_add, agent::kit_move::agent_kit_new, agent::kit_move::agent_kit_remove, agent::kit_move::agent_kit_export, agent::kit_move::agent_kit_import, ftp::ftp_connect, ftp::ftp_disconnect, ftp::ftp_list, ftp::ftp_mkdir, ftp::ftp_rename, ftp::ftp_remove, ftp::ftp_transfer, ftp::ftp_cancel, ftp::ftp_edit_copy, ftp::host::ftp_host_start, ftp::host::ftp_host_stop, secrets::secret_store, secrets::secret_info, secrets::secret_delete, allow_preview_image, open_page, open_document_window, window_under_cursor, deliver_tab, close_current_window, drag_ghost_show, drag_ghost_move, drag_ghost_hide, drag_hover, drag_hover_end])
    .build(tauri::generate_context!())
    .expect("error while building TypeNova")
    .run(|app, event| {
      if let tauri::RunEvent::Exit = event { notebook::kernel::stop_all(); engine::end_all(); ftp::clean_edit_copies(app); cache_cleanup::clean_on_exit(app); }
    });
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::fs;

  fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("typenova-test-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
  }

  #[test]
  fn accepts_existing_image_through_parent_segments() {
    let root = temp_dir("accept");
    fs::create_dir_all(root.join("docs")).unwrap();
    fs::create_dir_all(root.join("assets/algorithms")).unwrap();
    fs::write(root.join("assets/algorithms/absolute-value.PNG"), b"png").unwrap();
    let reference = root.join("docs/../assets/algorithms/absolute-value.PNG");
    let granted = preview_image_grant_path(reference.to_str().unwrap()).unwrap();
    assert!(granted.ends_with("assets/algorithms/absolute-value.PNG") || granted.ends_with(r"assets\algorithms\absolute-value.PNG"));
    assert!(!granted.to_string_lossy().starts_with(r"\?\"));
    let _ = fs::remove_dir_all(&root);
  }

  #[test]
  fn only_existing_files_on_the_command_line_are_opened() {
    let root = temp_dir("launch");
    let file = root.join("note.md");
    fs::write(&file, b"x").unwrap();
    fs::create_dir_all(root.join("folder")).unwrap();
    let args = vec![
      "typenova".to_string(),
      file.to_string_lossy().into_owned(),
      "--flag".to_string(),
      root.join("missing.md").to_string_lossy().into_owned(),
      root.join("folder").to_string_lossy().into_owned(),
    ];
    let paths = launch_paths(&args);
    assert_eq!(paths.len(), 1);
    assert!(paths[0].ends_with("note.md"));
    assert!(launch_paths(&["typenova".to_string()]).is_empty());
    let _ = fs::remove_dir_all(&root);
  }

  #[test]
  fn accepts_pdf_audio_and_video_files() {
    let root = temp_dir("media");
    for name in ["doc.pdf", "song.MP3", "clip.webm", "scan.tiff"] {
      fs::write(root.join(name), b"x").unwrap();
      assert!(preview_image_grant_path(root.join(name).to_str().unwrap()).is_ok(), "{name}");
    }
    fs::write(root.join("program.exe"), b"x").unwrap();
    assert!(preview_image_grant_path(root.join("program.exe").to_str().unwrap()).is_err());
    let _ = fs::remove_dir_all(&root);
  }

  #[test]
  fn rejects_non_images_directories_and_missing_files() {
    let root = temp_dir("reject");
    fs::write(root.join("secret.txt"), b"x").unwrap();
    fs::write(root.join("noextension"), b"x").unwrap();
    fs::create_dir_all(root.join("folder.png")).unwrap();
    assert!(preview_image_grant_path(root.join("secret.txt").to_str().unwrap()).is_err());
    assert!(preview_image_grant_path(root.join("noextension").to_str().unwrap()).is_err());
    assert!(preview_image_grant_path(root.join("folder.png").to_str().unwrap()).is_err());
    assert!(preview_image_grant_path(root.join("missing.png").to_str().unwrap()).is_err());
    let _ = fs::remove_dir_all(&root);
  }

  #[test]
  fn document_window_url_accepts_plain_tokens_only() {
    assert_eq!(document_window_url("lx3k-a9f2q1").unwrap(), "index.html?detach=lx3k-a9f2q1");
    assert!(document_window_url("").is_err());
    assert!(document_window_url("a/b").is_err());
    assert!(document_window_url("a&b=1").is_err());
    assert!(document_window_url("../x").is_err());
    assert!(document_window_url(&"a".repeat(65)).is_err());
  }

  #[test]
  fn window_at_point_picks_the_window_containing_the_cursor() {
    let windows = vec![
      ("main".to_string(), (0, 0, 1000, 800)),
      ("doc-1".to_string(), (1200, 100, 600, 500)),
    ];
    assert_eq!(window_at_point((10.0, 10.0), &windows).as_deref(), Some("main"));
    assert_eq!(window_at_point((1500.0, 300.0), &windows).as_deref(), Some("doc-1"));
    assert_eq!(window_at_point((1100.0, 300.0), &windows), None);
    assert_eq!(window_at_point((1000.0, 10.0), &windows), None);
    assert_eq!(window_at_point((-5.0, 10.0), &windows), None);
    assert_eq!(window_at_point((10.0, 10.0), &[]), None);
  }

  #[test]
  fn percent_encode_keeps_unreserved_and_escapes_the_rest() {
    assert_eq!(percent_encode("a-Z_0.~"), "a-Z_0.~");
    assert_eq!(percent_encode("{\"t\":\"ł x\"}"), "%7B%22t%22%3A%22%C5%82%20x%22%7D");
  }

  #[test]
  fn only_editor_windows_take_drops() {
    assert!(is_editor_window_label("main"));
    assert!(is_editor_window_label("doc-3"));
    assert!(!is_editor_window_label("drag-ghost"));
  }
}
