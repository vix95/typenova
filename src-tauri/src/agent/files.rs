//! Reading and changing files for the agent. A file is changed only in the state the model has seen it in (`seen`), keeps its line endings and its byte order mark,
//! and what it held before goes back to the window, which shows the difference and can undo it.

use super::{blocking, place, shown};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::Path;

const MAX_TEXT_BYTES: u64 = 20 * 1024 * 1024;
const MAX_MEDIA_BYTES: u64 = 5 * 1024 * 1024;
const MAX_PDF_BYTES: u64 = 20 * 1024 * 1024;
const MAX_LINE_CHARS: usize = 2000;
/// What one reading gives at most: enough for nearly every file, and little enough not to fill the context by mistake.
const MAX_READ_CHARS: usize = 120_000;
const DEFAULT_LINES: usize = 2000;

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ReadResult {
  #[serde(rename_all = "camelCase")]
  Text { path: String, text: String, stamp: String, from: usize, to: usize, total: usize },
  #[serde(rename_all = "camelCase")]
  Media { path: String, media_type: String, data: String },
  Folder { path: String, names: Vec<String> },
}

fn stamp(bytes: &[u8]) -> String { Sha256::digest(bytes).iter().take(12).map(|byte| format!("{byte:02x}")).collect() }

fn media_type(path: &Path) -> Option<&'static str> {
  match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
    "png" => Some("image/png"),
    "jpg" | "jpeg" => Some("image/jpeg"),
    "gif" => Some("image/gif"),
    "webp" => Some("image/webp"),
    "pdf" => Some("application/pdf"),
    _ => None,
  }
}

fn size_of(path: &Path) -> Result<u64, String> { path.metadata().map(|data| data.len()).map_err(|error| told(path, &error)) }

fn told(path: &Path, error: &std::io::Error) -> String {
  if error.kind() == std::io::ErrorKind::NotFound { format!("The file does not exist: {}", shown(path)) } else { format!("{}: {error}", shown(path)) }
}

fn cut_line(line: &str) -> String {
  if line.chars().count() <= MAX_LINE_CHARS { line.to_string() } else { format!("{}… [line cut]", line.chars().take(MAX_LINE_CHARS).collect::<String>()) }
}

/// A text file as bytes and as text; what is not UTF-8 is not touched.
fn text_of(path: &Path) -> Result<(Vec<u8>, String), String> {
  if size_of(path)? > MAX_TEXT_BYTES { return Err(format!("The file is too large: {}", shown(path))); }
  let bytes = std::fs::read(path).map_err(|error| told(path, &error))?;
  let text = String::from_utf8(bytes.clone()).map_err(|_| format!("Not a text file in UTF-8: {}", shown(path)))?;
  if text.contains('\0') { return Err(format!("Not a text file: {}", shown(path))); }
  Ok((bytes, text))
}

fn read(root: &str, path: &str, offset: Option<usize>, limit: Option<usize>, outside: bool) -> Result<ReadResult, String> {
  let file = place(root, path, outside)?;
  if file.is_dir() {
    let mut names: Vec<String> = std::fs::read_dir(&file).map_err(|error| told(&file, &error))?.flatten()
      .map(|entry| format!("{}{}", entry.file_name().to_string_lossy(), if entry.path().is_dir() { "/" } else { "" })).collect();
    names.sort();
    names.truncate(1000);
    return Ok(ReadResult::Folder { path: shown(&file), names });
  }
  if let Some(media_type) = media_type(&file) {
    let most = if media_type == "application/pdf" { MAX_PDF_BYTES } else { MAX_MEDIA_BYTES };
    if size_of(&file)? > most { return Err(format!("The file is too large to look at: {}", shown(&file))); }
    let data = STANDARD.encode(std::fs::read(&file).map_err(|error| told(&file, &error))?);
    return Ok(ReadResult::Media { path: shown(&file), media_type: media_type.into(), data });
  }
  let (bytes, text) = text_of(&file)?;
  let lines: Vec<&str> = text.strip_prefix('\u{feff}').unwrap_or(&text).lines().collect();
  let from = offset.unwrap_or(1).max(1);
  let mut out = String::new();
  let mut to = from - 1;
  for (index, line) in lines.iter().enumerate().skip(from - 1).take(limit.unwrap_or(DEFAULT_LINES)) {
    let row = format!("{}\t{}\n", index + 1, cut_line(line));
    if out.len() + row.len() > MAX_READ_CHARS && !out.is_empty() { break; }
    out.push_str(&row);
    to = index + 1;
  }
  Ok(ReadResult::Text { path: shown(&file), text: out, stamp: stamp(&bytes), from, to, total: lines.len() })
}

#[derive(Serialize, Debug)]
pub struct Change {
  pub path: String,
  /// What the file held before (null when there was none).
  pub before: Option<String>,
  pub after: String,
  pub stamp: String,
}

/// Line endings as the file has them: the model writes `\n` only.
fn with_endings_of(before: &str, text: &str) -> String {
  let plain = text.replace("\r\n", "\n");
  let crlf = before.matches("\r\n").count();
  if crlf * 2 > before.matches('\n').count() { plain.replace('\n', "\r\n") } else { plain }
}

fn check_seen(bytes: &[u8], seen: Option<&str>) -> Result<(), String> {
  match seen {
    None => Err("The file was not read yet. Read it first.".into()),
    Some(seen) if seen != stamp(bytes) => Err("The file has changed since it was read. Read it again.".into()),
    _ => Ok(()),
  }
}

/// Written beside the file and moved into its place, so that a file is never left half written.
pub fn save(file: &Path, text: &str) -> Result<(), String> {
  let folder = file.parent().ok_or("Not a file")?;
  std::fs::create_dir_all(folder).map_err(|error| told(folder, &error))?;
  let beside = folder.join(format!(".{}.{}.tmp", file.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default(), std::process::id()));
  if let Ok(data) = file.metadata() { if data.permissions().readonly() { return Err(format!("The file is read-only: {}", shown(file))); } }
  std::fs::write(&beside, text).map_err(|error| told(&beside, &error))?;
  #[cfg(unix)]
  if let Ok(data) = file.metadata() { let _ = std::fs::set_permissions(&beside, data.permissions()); }
  std::fs::rename(&beside, file).map_err(|error| { let _ = std::fs::remove_file(&beside); told(file, &error) })
}

/// `try_only` works the change out without writing it, for the question to the person.
fn write(root: &str, path: &str, text: &str, seen: Option<&str>, outside: bool, try_only: bool) -> Result<Change, String> {
  let file = place(root, path, outside)?;
  if file.is_dir() { return Err(format!("This is a folder: {}", shown(&file))); }
  let before = if file.exists() { let (bytes, before) = text_of(&file)?; check_seen(&bytes, seen)?; Some(before) } else { None };
  let mut after = before.as_deref().map_or_else(|| text.to_string(), |old| with_endings_of(old, text));
  if before.as_deref().is_some_and(|old| old.starts_with('\u{feff}')) && !after.starts_with('\u{feff}') { after.insert(0, '\u{feff}'); }
  if !try_only { save(&file, &after)?; }
  Ok(Change { path: shown(&file), before, stamp: stamp(after.as_bytes()), after })
}

struct Edit<'a> { old: &'a str, new: &'a str, all: bool }

fn edit(root: &str, path: &str, change: Edit, seen: Option<&str>, outside: bool, try_only: bool) -> Result<Change, String> {
  let file = place(root, path, outside)?;
  let (bytes, before) = text_of(&file)?;
  check_seen(&bytes, seen)?;
  let (old, new) = (change.old.replace("\r\n", "\n"), change.new.replace("\r\n", "\n"));
  if old.is_empty() { return Err("old_text is empty.".into()); }
  if old == new { return Err("old_text and new_text are the same.".into()); }
  let plain = before.replace("\r\n", "\n");
  let found = plain.matches(&old).count();
  if found == 0 { return Err("old_text was not found in the file. It must match exactly, with its indentation.".into()); }
  if found > 1 && !change.all { return Err(format!("old_text was found {found} times. Give more of the text around it, or set replace_all.")); }
  let after = with_endings_of(&before, &plain.replace(&old, &new));
  if !try_only { save(&file, &after)?; }
  Ok(Change { path: shown(&file), before: Some(before), stamp: stamp(after.as_bytes()), after })
}

/// Puts a file back to what it held before the agent changed it (none: the agent had made it, so it goes away).
fn restore(root: &str, path: &str, text: Option<&str>) -> Result<(), String> {
  let file = place(root, path, true)?;
  match text {
    Some(text) => save(&file, text),
    None if file.is_file() => std::fs::remove_file(&file).map_err(|error| told(&file, &error)),
    None => Ok(()),
  }
}

#[tauri::command]
pub async fn agent_read(root: String, path: String, offset: Option<usize>, limit: Option<usize>, outside: bool) -> Result<ReadResult, String> {
  blocking(move || read(&root, &path, offset, limit, outside)).await
}

#[tauri::command]
pub async fn agent_write(root: String, path: String, text: String, seen: Option<String>, outside: bool, try_only: bool) -> Result<Change, String> {
  blocking(move || write(&root, &path, &text, seen.as_deref(), outside, try_only)).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn agent_edit(root: String, path: String, old: String, new: String, all: bool, seen: Option<String>, outside: bool, try_only: bool) -> Result<Change, String> {
  blocking(move || edit(&root, &path, Edit { old: &old, new: &new, all }, seen.as_deref(), outside, try_only)).await
}

/// The text of a file as it is now, for the list of changes (null when it is gone or is not a text).
#[tauri::command]
pub async fn agent_text_now(root: String, path: String) -> Result<Option<String>, String> {
  blocking(move || Ok(text_of(&place(&root, &path, true)?).ok().map(|(_, text)| text))).await
}

#[tauri::command]
pub async fn agent_restore(root: String, path: String, text: Option<String>) -> Result<(), String> { blocking(move || restore(&root, &path, text.as_deref())).await }

#[cfg(test)]
mod tests {
  use super::super::test_support::Folder;
  use super::*;

  fn seen(folder: &Folder, name: &str) -> String {
    match read(&folder.path(), name, None, None, false).unwrap() { ReadResult::Text { stamp, .. } => stamp, other => panic!("{other:?}") }
  }

  #[test]
  fn a_part_of_a_file_is_read_with_the_numbers_of_its_lines() {
    let folder = Folder::new("read");
    folder.write("a.txt", "one\ntwo\nthree\nfour\n");
    match read(&folder.path(), "a.txt", Some(2), Some(2), false).unwrap() {
      ReadResult::Text { text, from, to, total, .. } => assert_eq!((text.as_str(), from, to, total), ("2\ttwo\n3\tthree\n", 2, 3, 4)),
      other => panic!("{other:?}"),
    }
    assert!(read(&folder.path(), "none.txt", None, None, false).unwrap_err().contains("does not exist"));
    std::fs::write(folder.0.join("b.bin"), [0u8, 159, 146, 150]).unwrap();
    assert!(read(&folder.path(), "b.bin", None, None, false).is_err());
    assert!(matches!(read(&folder.path(), ".", None, None, false).unwrap(), ReadResult::Folder { names, .. } if names == ["a.txt", "b.bin"]));
  }

  #[test]
  fn an_edit_needs_one_place_and_a_file_that_was_read() {
    let folder = Folder::new("edit");
    folder.write("a.txt", "x = 1\r\ny = 1\r\n");
    let root = folder.path();
    let one = |old, new| Edit { old, new, all: false };
    assert!(edit(&root, "a.txt", one("x = 1", "x = 2"), None, false, false).unwrap_err().contains("not read yet"));
    let stamp = seen(&folder, "a.txt");
    assert!(edit(&root, "a.txt", one("= 1", "= 2"), Some(&stamp), false, false).unwrap_err().contains("2 times"));
    assert!(edit(&root, "a.txt", one("z", "q"), Some(&stamp), false, false).unwrap_err().contains("not found"));
    // Tried only: nothing is written.
    let tried = edit(&root, "a.txt", one("x = 1\ny", "x = 2\ny"), Some(&stamp), false, true).unwrap();
    assert_eq!(tried.after, "x = 2\r\ny = 1\r\n");
    assert_eq!(folder.read("a.txt"), "x = 1\r\ny = 1\r\n");
    let done = edit(&root, "a.txt", one("x = 1\ny", "x = 2\ny"), Some(&stamp), false, false).unwrap();
    assert_eq!(folder.read("a.txt"), "x = 2\r\ny = 1\r\n", "the line endings stay");
    assert!(edit(&root, "a.txt", one("x = 2", "x = 3"), Some(&stamp), false, false).unwrap_err().contains("has changed"), "the old state is not enough");
    assert!(edit(&root, "a.txt", one("x = 2", "x = 3"), Some(&done.stamp), false, false).is_ok(), "the state after the own change is");
  }

  #[test]
  fn a_file_is_written_whole_and_can_be_put_back() {
    let folder = Folder::new("write");
    let root = folder.path();
    let made = write(&root, "new/b.txt", "hello\n", None, false, false).unwrap();
    assert_eq!((made.before, folder.read("new/b.txt").as_str()), (None, "hello\n"));
    assert!(write(&root, "new/b.txt", "again\n", None, false, false).is_err(), "a file that is there must have been read");
    let changed = write(&root, "new/b.txt", "again\n", Some(&made.stamp), false, false).unwrap();
    restore(&root, "new/b.txt", changed.before.as_deref()).unwrap();
    assert_eq!(folder.read("new/b.txt"), "hello\n");
    restore(&root, "new/b.txt", None).unwrap();
    assert!(!folder.0.join("new/b.txt").exists());
    assert_eq!(write(&root, "../out.txt", "x", None, false, false).unwrap_err(), super::super::OUTSIDE);
    assert_eq!(std::fs::read_dir(folder.0.join("new")).unwrap().count(), 0, "nothing is left beside the file");
  }
}
