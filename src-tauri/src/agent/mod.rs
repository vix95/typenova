//! The hands of the coding agent (the "Code" page): requests to the Claude API with the conversation the window keeps, and the tools the model can ask for
//! (files, search, commands) in the folder of a session.
//!
//! The window decides what may be done: it asks the person and only then calls a command here. Two limits hold here whatever the window says: a path
//! outside the folder of the session is refused unless the call says that the person allowed it, and the API key never leaves this side.

pub mod api;
pub mod aws;
pub mod command;
pub mod context;
pub mod files;
pub mod hooks;
pub mod kit;
pub mod kit_files;
pub mod kit_move;
pub mod mcp;
pub mod providers;
pub mod screen;
pub mod search;

use std::path::{Component, Path, PathBuf};

/// Said to the window when a path is not in the folder of the session; it asks the person and calls again with `outside`.
pub const OUTSIDE: &str = "outside";

/// The path without `.` and `..`, worked out from the names alone.
fn tidy(path: &Path) -> PathBuf {
  let mut result = PathBuf::new();
  for part in path.components() {
    match part {
      Component::CurDir => {}
      Component::ParentDir => { result.pop(); }
      other => result.push(other),
    }
  }
  result
}

/// The real place of a path: links are followed as far as the path exists, so that a link inside the folder cannot lead out of it unseen.
fn real(path: &Path) -> PathBuf {
  let path = tidy(path);
  let mut missing = Vec::new();
  let mut there = path.as_path();
  loop {
    if let Ok(found) = there.canonicalize() { return missing.iter().rev().fold(found, |place, name| place.join(name)); }
    match (there.parent(), there.file_name()) {
      (Some(parent), Some(name)) => { missing.push(name.to_owned()); there = parent; }
      _ => return path,
    }
  }
}

/// A path without the `\\?\` that Windows puts in front of a canonical one.
pub fn shown(path: &Path) -> String {
  let text = path.to_string_lossy();
  text.strip_prefix(r"\\?\UNC\").map(|rest| format!(r"\\{rest}")).unwrap_or_else(|| text.strip_prefix(r"\\?\").unwrap_or(&text).to_string())
}

pub fn root_of(root: &str) -> Result<PathBuf, String> {
  let found = Path::new(root).canonicalize().map_err(|_| format!("The folder does not exist: {root}"))?;
  if found.is_dir() { Ok(found) } else { Err(format!("Not a folder: {root}")) }
}

/// Where a path the model gave is: relative to the folder of the session, or absolute. Refused outside of the folder unless the person allowed it.
pub fn place(root: &str, path: &str, outside: bool) -> Result<PathBuf, String> {
  let root = root_of(root)?;
  if path.contains('\0') { return Err("Not a path".into()); }
  let wanted = Path::new(path.trim());
  let full = real(&if wanted.is_absolute() { wanted.to_path_buf() } else { root.join(wanted) });
  // The agent files of a project kept outside of the repository are in the data of the program.
  if let Some(kept) = kit::redirect(&root, &full) { return Ok(kept); }
  if kit::view(&root).is_some_and(|view| [view.stealth, view.library].iter().flatten().any(|folder| full.starts_with(real(folder)))) { return Ok(full); }
  if !outside && !full.starts_with(&root) { return Err(OUTSIDE.into()); }
  Ok(full)
}

/// Runs work that waits for the disk or a program away from the thread of the window.
pub async fn blocking<T: Send + 'static>(job: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
  tauri::async_runtime::spawn_blocking(job).await.map_err(|error| error.to_string())?
}

#[cfg(test)]
pub mod test_support {
  use std::path::PathBuf;

  /// A folder of its own for a test, removed at the end.
  pub struct Folder(pub PathBuf);
  impl Folder {
    pub fn new(name: &str) -> Self {
      let path = std::env::temp_dir().join(format!("typenova-agent-{name}-{}", std::process::id()));
      let _ = std::fs::remove_dir_all(&path);
      std::fs::create_dir_all(&path).unwrap();
      Folder(path)
    }
    pub fn path(&self) -> String { self.0.to_string_lossy().into_owned() }
    pub fn write(&self, name: &str, text: &str) {
      let file = self.0.join(name);
      std::fs::create_dir_all(file.parent().unwrap()).unwrap();
      std::fs::write(file, text).unwrap();
    }
    pub fn read(&self, name: &str) -> String { std::fs::read_to_string(self.0.join(name)).unwrap() }
  }
  impl Drop for Folder { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }
}

#[cfg(test)]
mod tests {
  use super::test_support::Folder;
  use super::*;

  #[test]
  fn a_path_stays_in_the_folder_unless_allowed() {
    let folder = Folder::new("place");
    folder.write("inner/a.txt", "a");
    let root = folder.path();
    assert!(place(&root, "inner/a.txt", false).unwrap().ends_with("a.txt"));
    assert!(place(&root, "new/not/there.txt", false).unwrap().ends_with("there.txt"));
    assert!(place(&root, "inner/../inner/a.txt", false).is_ok());
    for bad in ["../x.txt", "inner/../../x.txt", if cfg!(windows) { r"C:\Windows\win.ini" } else { "/etc/passwd" }] {
      assert_eq!(place(&root, bad, false).unwrap_err(), OUTSIDE, "{bad}");
      assert!(place(&root, bad, true).is_ok(), "{bad}");
    }
    // A folder whose name only begins the same is another folder.
    let beside = format!("{root}-beside/x.txt");
    assert_eq!(place(&root, &beside, false).unwrap_err(), OUTSIDE);
  }
}
