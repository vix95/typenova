//! Moves files and folders of the open projects to the trash of the system (the Recycle Bin of Windows, the freedesktop trash of Linux).
//!
//! Where there is no trash (a network folder) or the item is too large for it, the answer is an error and the item stays where it is:
//! it is never deleted for good from here.

use std::path::{Component, Path, PathBuf};
use tauri::AppHandle;
use tauri_plugin_fs::FsExt;

fn checked(app: &AppHandle, path: String) -> Result<PathBuf, String> {
  let path = PathBuf::from(path);
  if !path.is_absolute() || path.components().any(|part| part == Component::ParentDir) { return Err("the path is not a full one".into()); }
  if !app.fs_scope().is_allowed(&path) { return Err("the file is not in a folder open in TypeNova".into()); }
  // Not `exists`, which follows a link: a link whose target is gone can be thrown away too.
  std::fs::symlink_metadata(&path).map_err(|error| error.to_string())?;
  Ok(path)
}

fn throw_away(path: &Path) -> Result<(), String> {
  // For the end-to-end tests only (a debug build): while the file named here is there, the system has no trash.
  #[cfg(debug_assertions)]
  if std::env::var_os("TYPENOVA_E2E_NO_TRASH").is_some_and(|sign| Path::new(&sign).exists()) { return Err("no trash here".into()); }
  trash::delete(path).map_err(|error| match error { trash::Error::Os { description, .. } => description, other => other.to_string() })
}

#[tauri::command]
pub async fn move_to_trash(app: AppHandle, path: String) -> Result<(), String> {
  let path = checked(&app, path)?;
  // A thread of its own: the shell of Windows wants to set up COM its way, and the threads of the pool are used by others.
  let (to, answer) = std::sync::mpsc::channel();
  std::thread::spawn(move || { let _ = to.send(throw_away(&path)); });
  tauri::async_runtime::spawn_blocking(move || answer.recv().map_err(|error| error.to_string())?).await.map_err(|error| error.to_string())?
}

#[cfg(all(test, any(windows, target_os = "linux")))]
mod tests {
  use super::*;

  #[test]
  fn a_file_and_a_folder_go_to_the_trash_and_can_come_back() {
    let folder = std::env::temp_dir().join(format!("typenova-trash-{}", std::process::id()));
    std::fs::create_dir_all(folder.join("notes")).unwrap();
    std::fs::write(folder.join("note.md"), "kept").unwrap();
    std::fs::write(folder.join("notes").join("inner.md"), "kept too").unwrap();
    throw_away(&folder.join("note.md")).unwrap();
    throw_away(&folder.join("notes")).unwrap();
    assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 0);
    let folder_name = folder.file_name().unwrap().to_owned();
    let mine: Vec<_> = trash::os_limited::list().unwrap().into_iter().filter(|item| item.original_parent.file_name() == Some(&folder_name)).collect();
    assert_eq!(mine.len(), 2, "both are in the trash");
    trash::os_limited::restore_all(mine).unwrap();
    assert_eq!(std::fs::read_to_string(folder.join("note.md")).unwrap(), "kept");
    assert_eq!(std::fs::read_to_string(folder.join("notes").join("inner.md")).unwrap(), "kept too");
    assert!(throw_away(&folder.join("missing.md")).is_err());
    std::fs::remove_dir_all(&folder).unwrap();
  }
}
