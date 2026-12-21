//! The change of one file of the work not yet committed, for the Git window. The sizes are checked and the first bytes looked at before anything is read
//! in full, so a binary or a huge file is reported as such (with its sizes) instead of being sent to the page, where comparing it would stop the window.

use crate::git::{run_git, safe_relative_path};
use serde::Serialize;
use std::fs::File;
use std::io::Read;
use std::path::Path;

/// A side bigger than this is not shown unless asked for.
const SHOWN_BYTES: u64 = 1_000_000;
/// A side bigger than this is never shown.
const FORCED_BYTES: u64 = 20_000_000;
/// A zero byte among the first bytes marks a binary file.
const SNIFF_BYTES: usize = 8000;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WorkChange {
  /// `text` (both texts given), `binary`, `large` (can be shown when asked for) or `tooLarge`.
  pub kind: String,
  pub before: String,
  pub after: String,
  pub before_size: u64,
  pub after_size: u64,
}

fn looks_binary(bytes: &[u8]) -> bool { bytes[..bytes.len().min(SNIFF_BYTES)].contains(&0) }

fn first_bytes(path: &Path) -> Vec<u8> {
  let mut bytes = Vec::with_capacity(SNIFF_BYTES);
  if let Ok(file) = File::open(path) {
    let _ = file.take(SNIFF_BYTES as u64).read_to_end(&mut bytes);
  }
  bytes
}

fn change(repo: &str, path: &str, old_path: Option<&str>, force: bool) -> Result<WorkChange, String> {
  if !safe_relative_path(path) || old_path.is_some_and(|old| !safe_relative_path(old)) {
    return Err("invalid path".into());
  }
  let spec = format!("HEAD:{}", old_path.unwrap_or(path));
  let committed = run_git(repo, &["cat-file", "-e", &spec]).is_ok();
  let before_size = if committed { run_git(repo, &["cat-file", "-s", &spec])?.trim().parse::<u64>().unwrap_or(u64::MAX) } else { 0 };
  let file = Path::new(repo).join(path);
  let on_disk = file.is_file();
  let after_size = if on_disk { file.metadata().map(|meta| meta.len()).unwrap_or(0) } else { 0 };
  let report = |kind: &str| WorkChange { kind: kind.into(), before: String::new(), after: String::new(), before_size, after_size };
  if on_disk && looks_binary(&first_bytes(&file)) {
    return Ok(report("binary"));
  }
  let biggest = before_size.max(after_size);
  if biggest > FORCED_BYTES {
    return Ok(report("tooLarge"));
  }
  if biggest > SHOWN_BYTES && !force {
    return Ok(report("large"));
  }
  let before = if committed { run_git(repo, &["show", &spec])? } else { String::new() };
  let after = if on_disk { String::from_utf8_lossy(&std::fs::read(&file).map_err(|error| error.to_string())?).into_owned() } else { String::new() };
  if before.contains('\0') || after.contains('\0') {
    return Ok(report("binary"));
  }
  Ok(WorkChange { kind: "text".into(), before, after, before_size, after_size })
}

#[tauri::command]
pub async fn git_work_change(repo: String, path: String, old_path: Option<String>, force: bool) -> Result<WorkChange, String> {
  tauri::async_runtime::spawn_blocking(move || change(&repo, &path, old_path.as_deref(), force)).await.map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::fs;
  use std::process::Command;

  fn repo(name: &str) -> String {
    let dir = std::env::temp_dir().join(format!("typenova-git-review-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let git = |args: &[&str]| assert!(Command::new("git").arg("-C").arg(&dir).args(args).status().unwrap().success());
    git(&["init", "-q"]);
    fs::write(dir.join("note.md"), "one\ntwo\n").unwrap();
    fs::write(dir.join("picture.bin"), [1u8, 0, 2, 3]).unwrap();
    git(&["add", "-A"]);
    git(&["-c", "user.name=T", "-c", "user.email=t@example.org", "commit", "-q", "-m", "first"]);
    dir.to_string_lossy().into_owned()
  }

  #[test]
  fn a_text_a_binary_and_a_large_file() {
    let dir = repo("kinds");
    fs::write(Path::new(&dir).join("note.md"), "one\nthree\n").unwrap();
    let text = change(&dir, "note.md", None, false).unwrap();
    assert_eq!((text.kind.as_str(), text.before.as_str(), text.after.as_str()), ("text", "one\ntwo\n", "one\nthree\n"));
    fs::write(Path::new(&dir).join("picture.bin"), [9u8, 0, 9]).unwrap();
    let binary = change(&dir, "picture.bin", None, false).unwrap();
    assert_eq!((binary.kind.as_str(), binary.before_size, binary.after_size, binary.after.len()), ("binary", 4, 3, 0));
    let big = "x".repeat(SHOWN_BYTES as usize + 10);
    fs::write(Path::new(&dir).join("big.txt"), &big).unwrap();
    let large = change(&dir, "big.txt", None, false).unwrap();
    assert_eq!((large.kind.as_str(), large.after.len()), ("large", 0));
    assert_eq!(change(&dir, "big.txt", None, true).unwrap().after.len(), big.len());
    fs::remove_file(Path::new(&dir).join("note.md")).unwrap();
    let gone = change(&dir, "note.md", None, false).unwrap();
    assert_eq!((gone.kind.as_str(), gone.after.as_str(), gone.after_size), ("text", "", 0));
    assert!(change(&dir, "../x", None, false).is_err());
    let _ = fs::remove_dir_all(&dir);
  }
}
