//! Reads every Markdown file of a project folder in one call, for the map of links. A call per file from the page costs a few
//! milliseconds each, which for a few thousand notes was most of the time the map took to open. The answer is packed as bytes
//! (`pack`, read by `src/filesystem/markdown-scan-format.ts`): as JSON, megabytes of text took longer to pass than to read.
use serde::Serialize;
use std::collections::HashSet;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use tauri::AppHandle;
use tauri_plugin_fs::FsExt;

/// How many files are read at once.
const READERS: usize = 8;

#[derive(Default)]
pub struct ScannedFile {
  pub path: String,
  pub name: String,
  /// The text, when the file is UTF-8 (without its byte order mark).
  pub text: Option<String>,
  /// The bytes, when the file is in another encoding; the page decodes them as it decodes any file it opens.
  pub raw: Option<Vec<u8>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanIssue { pub path: String, pub operation: &'static str, pub message: String }

#[derive(Default)]
pub struct Scan { pub files: Vec<ScannedFile>, pub issues: Vec<ScanIssue> }

fn put(out: &mut Vec<u8>, bytes: &[u8]) {
  out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
  out.extend_from_slice(bytes);
}

/// The scan as bytes: the issues as JSON, then for every file its path, its name, a kind (0 UTF-8 text, 1 bytes in another
/// encoding) and its contents, each one after its length (four bytes, little end first).
pub fn pack(scan: &Scan) -> Vec<u8> {
  let size: usize = scan.files.iter().map(|file| file.path.len() + file.name.len() + file.text.as_ref().map_or(0, String::len) + file.raw.as_ref().map_or(0, Vec::len) + 13).sum();
  let mut out = Vec::with_capacity(size + 64);
  put(&mut out, &serde_json::to_vec(&scan.issues).unwrap_or_else(|_| b"[]".to_vec()));
  for file in &scan.files {
    put(&mut out, file.path.as_bytes());
    put(&mut out, file.name.as_bytes());
    match (&file.text, &file.raw) {
      (Some(text), _) => { out.push(0); put(&mut out, text.as_bytes()); }
      (None, raw) => { out.push(1); put(&mut out, raw.as_deref().unwrap_or_default()); }
    }
  }
  out
}

/// The same joining as the page's `joinLocal`, so a path here is the very string the project tree has.
fn join(folder: &str, name: &str) -> String {
  if folder.ends_with('/') || folder.ends_with('\\') { return format!("{folder}{name}"); }
  let separator = if folder.contains('\\') || !folder.contains('/') { '\\' } else { '/' };
  format!("{folder}{separator}{name}")
}

/// The same test as the page's `looksBinary`.
fn looks_binary(bytes: &[u8]) -> bool {
  if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) { return false; }
  let sample = &bytes[..bytes.len().min(8192)];
  let mut control = 0usize;
  for &value in sample {
    if value == 0 { return true; }
    if value < 32 && !matches!(value, 9 | 10 | 12 | 13 | 27) { control += 1; }
  }
  !sample.is_empty() && control as f64 / sample.len() as f64 > 0.3
}

/// The Markdown files under a folder, in the order the page's scan walked them (a subfolder where it stands among the entries).
fn walk(folder: &str, rules: (&HashSet<String>, &HashSet<String>), found: &mut Vec<(String, String)>, issues: &mut Vec<ScanIssue>) {
  let (extensions, skipped) = rules;
  let entries: Vec<(String, bool)> = match std::fs::read_dir(folder) {
    Ok(list) => list.filter_map(Result::ok).map(|entry| {
      let directory = entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
      (entry.file_name().to_string_lossy().into_owned(), directory)
    }).collect(),
    Err(error) => { issues.push(ScanIssue { path: folder.to_string(), operation: "read-directory", message: error.to_string() }); return; }
  };
  // A Python virtual environment (it has pyvenv.cfg) holds tens of thousands of files and no notes.
  if entries.iter().any(|(name, directory)| !directory && name == "pyvenv.cfg") { return; }
  for (name, directory) in entries {
    if name.starts_with('.') || skipped.contains(&name) { continue; }
    let path = join(folder, &name);
    if directory { walk(&path, rules, found, issues); continue; }
    let extension = name.rsplit('.').next().unwrap_or("").to_lowercase();
    if name.contains('.') && extensions.contains(&extension) { found.push((path, name)); }
  }
}

fn read(path: String, name: String) -> Result<Option<ScannedFile>, ScanIssue> {
  let bytes = std::fs::read(&path).map_err(|error| ScanIssue { path: path.clone(), operation: "read-file", message: error.to_string() })?;
  if looks_binary(&bytes) { return Ok(None); }
  let body = bytes.strip_prefix(&[0xef, 0xbb, 0xbf][..]).unwrap_or(&bytes);
  let utf16 = bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]);
  let mut file = ScannedFile { path, name, ..Default::default() };
  match std::str::from_utf8(body) {
    Ok(text) if !utf16 => file.text = Some(text.to_string()),
    _ => file.raw = Some(bytes),
  }
  Ok(Some(file))
}

pub fn scan(root: &str, extensions: &HashSet<String>, skipped: &HashSet<String>) -> Scan {
  let (mut issues, mut found) = (Vec::new(), Vec::new());
  walk(root, (extensions, skipped), &mut found, &mut issues);
  let next = AtomicUsize::new(0);
  let slots: Vec<Mutex<Option<Result<Option<ScannedFile>, ScanIssue>>>> = found.iter().map(|_| Mutex::new(None)).collect();
  std::thread::scope(|scope| {
    for _ in 0..READERS.min(found.len()) {
      scope.spawn(|| loop {
        let index = next.fetch_add(1, Ordering::Relaxed);
        let Some((path, name)) = found.get(index) else { break };
        *slots[index].lock().unwrap() = Some(read(path.clone(), name.clone()));
      });
    }
  });
  let mut files = Vec::with_capacity(found.len());
  for slot in slots {
    match slot.into_inner().unwrap() {
      Some(Ok(Some(file))) => files.push(file),
      Some(Err(issue)) => issues.push(issue),
      _ => {}
    }
  }
  Scan { files, issues }
}

/// Only a folder the person opened in the app (the file system scope) is read.
#[tauri::command]
pub async fn markdown_scan(app: AppHandle, root: String, extensions: Vec<String>, skipped: Vec<String>) -> Result<tauri::ipc::Response, String> {
  if !app.fs_scope().is_allowed(&root) { return Err("the folder is not open in TypeNova".into()); }
  let extensions: HashSet<String> = extensions.into_iter().map(|value| value.to_lowercase()).collect();
  let skipped: HashSet<String> = skipped.into_iter().collect();
  let packed = tauri::async_runtime::spawn_blocking(move || pack(&scan(&root, &extensions, &skipped))).await.map_err(|error| error.to_string())?;
  Ok(tauri::ipc::Response::new(packed))
}

#[cfg(test)]
mod tests {
  use super::*;

  fn set(values: &[&str]) -> HashSet<String> { values.iter().map(|value| value.to_string()).collect() }

  #[test]
  fn reads_the_notes_and_leaves_out_what_the_page_leaves_out() {
    let root = std::env::temp_dir().join(format!("typenova-scan-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    for folder in ["a/b", ".hidden", "node_modules", "venv-like"] { std::fs::create_dir_all(root.join(folder)).unwrap(); }
    std::fs::write(root.join("one.md"), "\u{feff}# One\r\n").unwrap();
    std::fs::write(root.join("a/b/two.MARKDOWN"), "# Two").unwrap();
    std::fs::write(root.join("a/legacy.md"), [b'#', b' ', 0xb9]).unwrap();
    std::fs::write(root.join("a/picture.md"), [0u8, 1, 2]).unwrap();
    std::fs::write(root.join("a/text.txt"), "no").unwrap();
    std::fs::write(root.join(".hidden/three.md"), "# no").unwrap();
    std::fs::write(root.join("node_modules/four.md"), "# no").unwrap();
    std::fs::write(root.join("venv-like/pyvenv.cfg"), "").unwrap();
    std::fs::write(root.join("venv-like/five.md"), "# no").unwrap();
    let scan = scan(&root.to_string_lossy(), &set(&["md", "markdown"]), &set(&["node_modules"]));
    let mut names: Vec<&str> = scan.files.iter().map(|file| file.name.as_str()).collect();
    names.sort();
    assert_eq!(names, ["legacy.md", "one.md", "two.MARKDOWN"]);
    let one = scan.files.iter().find(|file| file.name == "one.md").unwrap();
    assert_eq!(one.text.as_deref(), Some("# One\r\n"));
    let legacy = scan.files.iter().find(|file| file.name == "legacy.md").unwrap();
    assert!(legacy.text.is_none() && legacy.raw.is_some());
    assert!(scan.files.iter().all(|file| file.path.starts_with(&*root.to_string_lossy())));
    let _ = std::fs::remove_dir_all(&root);
  }

  #[test]
  fn packs_every_file_after_its_length() {
    let scan = Scan { files: vec![
      ScannedFile { path: "ł.md".into(), name: "ł.md".into(), text: Some("# Ł".into()), raw: None },
      ScannedFile { path: "b.md".into(), name: "b.md".into(), text: None, raw: Some(vec![0xb9]) },
    ], issues: vec![ScanIssue { path: "x".into(), operation: "read-file", message: "no".into() }] };
    let packed = pack(&scan);
    let issues = br#"[{"path":"x","operation":"read-file","message":"no"}]"#;
    assert_eq!(&packed[..4], &(issues.len() as u32).to_le_bytes());
    assert_eq!(&packed[4..4 + issues.len()], issues);
    let rest = &packed[4 + issues.len()..];
    assert_eq!(&rest[..4], &5u32.to_le_bytes());
    assert_eq!(&rest[4..9], "ł.md".as_bytes());
    assert_eq!(*packed.last().unwrap(), 0xb9);
    assert_eq!(packed.len(), 4 + issues.len() + (4 + 5 + 4 + 5 + 1 + 4 + 4) + (4 + 4 + 4 + 4 + 1 + 4 + 1));
  }

  #[test]
  fn joins_paths_as_the_page_does() {
    assert_eq!(join(r"D:\notes", "a.md"), r"D:\notes\a.md");
    assert_eq!(join("D:/notes", "a.md"), "D:/notes/a.md");
    assert_eq!(join("D:/notes/", "a.md"), "D:/notes/a.md");
  }
}
