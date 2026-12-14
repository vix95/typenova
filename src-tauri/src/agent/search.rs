//! Finding files by name and text in files, for the agent and for the `@` of the message field. What `.gitignore` leaves out is left out here too.

use super::{blocking, place, root_of, shown};
use ignore::{overrides::OverrideBuilder, WalkBuilder};
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::SystemTime;

const MAX_FILES: usize = 300;
const MAX_LISTED: usize = 30_000;
const MAX_SEARCHED_BYTES: u64 = 4 * 1024 * 1024;
const MAX_LINE_CHARS: usize = 400;

/// The files under a folder, without those of `.git` and those that are ignored; `pattern` narrows them down by name.
fn walk(base: &Path, pattern: Option<&str>) -> Result<ignore::Walk, String> {
  let mut walker = WalkBuilder::new(base);
  walker.hidden(false).require_git(false).filter_entry(|entry| entry.file_name() != ".git");
  if let Some(pattern) = pattern {
    let mut only = OverrideBuilder::new(base);
    // A pattern that begins with "!" would turn the choice round.
    only.add(pattern.trim_start_matches('!')).map_err(|error| format!("Not a pattern: {error}"))?;
    walker.overrides(only.build().map_err(|error| format!("Not a pattern: {error}"))?);
  }
  Ok(walker.build())
}

fn is_file(entry: &ignore::DirEntry) -> bool { entry.file_type().is_some_and(|kind| kind.is_file()) }

fn relative(root: &Path, path: &Path) -> String {
  path.strip_prefix(root).map(|rest| rest.to_string_lossy().replace('\\', "/")).unwrap_or_else(|_| shown(path))
}

#[derive(Serialize, Debug)]
pub struct Found {
  pub files: Vec<String>,
  pub total: usize,
}

/// Files whose path fits a pattern such as `src/**/*.ts`, the newest first.
fn glob(root: &str, pattern: &str, path: Option<&str>, outside: bool) -> Result<Found, String> {
  let top = root_of(root)?;
  let base = place(root, path.unwrap_or("."), outside)?;
  let changed = |entry: &ignore::DirEntry| entry.metadata().ok().and_then(|data| data.modified().ok()).unwrap_or(SystemTime::UNIX_EPOCH);
  let mut files: Vec<(SystemTime, String)> = walk(&base, Some(pattern))?.flatten().filter(is_file).map(|entry| (changed(&entry), relative(&top, entry.path()))).collect();
  files.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
  let total = files.len();
  Ok(Found { files: files.into_iter().take(MAX_FILES).map(|(_, name)| name).collect(), total })
}

#[derive(Deserialize, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GrepRequest {
  pub pattern: String,
  pub path: Option<String>,
  pub glob: Option<String>,
  pub ignore_case: bool,
  /// Only the names of the files.
  pub names_only: bool,
  /// Lines shown before and after each one that fits.
  pub context: usize,
  pub limit: Option<usize>,
}

#[derive(Serialize, Debug)]
pub struct GrepResult {
  pub text: String,
  pub files: usize,
  pub matches: usize,
  pub cut: bool,
}

fn short(line: &str) -> String {
  if line.chars().count() <= MAX_LINE_CHARS { line.to_string() } else { format!("{}…", line.chars().take(MAX_LINE_CHARS).collect::<String>()) }
}

/// The lines of one file that fit, with those around them, as `12:text` and `11-text`.
fn lines_of(text: &str, regex: &regex::Regex, context: usize, left: usize) -> (Vec<String>, usize) {
  let lines: Vec<&str> = text.lines().collect();
  let hits: Vec<usize> = lines.iter().enumerate().filter(|(_, line)| regex.is_match(line)).map(|(index, _)| index).take(left).collect();
  let mut out = Vec::new();
  let mut next = 0;
  for (order, &hit) in hits.iter().enumerate() {
    let from = hit.saturating_sub(context).max(next);
    if context > 0 && order > 0 && from > next { out.push("--".into()); }
    for index in from..=(hit + context).min(lines.len() - 1) {
      out.push(format!("{}{}{}", index + 1, if hits.binary_search(&index).is_ok() { ':' } else { '-' }, short(lines[index])));
      next = index + 1;
    }
  }
  (out, hits.len())
}

/// The text of a file that is searched, or none for one that is too large or is not a text.
fn searched(entry: &ignore::DirEntry) -> Option<String> {
  if !is_file(entry) || entry.metadata().ok()?.len() > MAX_SEARCHED_BYTES { return None; }
  let bytes = std::fs::read(entry.path()).ok()?;
  if bytes.iter().take(8000).any(|byte| *byte == 0) { return None; }
  Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn grep(root: &str, request: &GrepRequest, outside: bool) -> Result<GrepResult, String> {
  let top = root_of(root)?;
  let base = place(root, request.path.as_deref().unwrap_or("."), outside)?;
  let regex = RegexBuilder::new(&request.pattern).case_insensitive(request.ignore_case).multi_line(true).size_limit(4 << 20).build().map_err(|error| format!("Not a regular expression: {error}"))?;
  let limit = request.limit.unwrap_or(200).clamp(1, 1000);
  let mut result = GrepResult { text: String::new(), files: 0, matches: 0, cut: false };
  for entry in walk(&base, request.glob.as_deref())?.flatten() {
    let Some(text) = searched(&entry) else { continue };
    if !regex.is_match(&text) { continue; }
    let name = relative(&top, entry.path());
    if request.names_only {
      result.text.push_str(&name);
      result.text.push('\n');
      result.matches += 1;
    } else {
      let (lines, hits) = lines_of(&text, &regex, request.context.min(10), limit - result.matches);
      if hits == 0 { continue; }
      result.text.push_str(&format!("{name}\n{}\n\n", lines.join("\n")));
      result.matches += hits;
    }
    result.files += 1;
    if result.matches >= limit { result.cut = true; break; }
  }
  Ok(result)
}

fn list(root: &str) -> Result<Vec<String>, String> {
  let top = root_of(root)?;
  Ok(walk(&top, None)?.flatten().filter(is_file).take(MAX_LISTED).map(|entry| relative(&top, entry.path())).collect())
}

#[tauri::command]
pub async fn agent_glob(root: String, pattern: String, path: Option<String>, outside: bool) -> Result<Found, String> {
  blocking(move || glob(&root, &pattern, path.as_deref(), outside)).await
}

#[tauri::command]
pub async fn agent_grep(root: String, request: GrepRequest, outside: bool) -> Result<GrepResult, String> { blocking(move || grep(&root, &request, outside)).await }

/// The files of the folder, for choosing one with `@`.
#[tauri::command]
pub async fn agent_list(root: String) -> Result<Vec<String>, String> { blocking(move || list(&root)).await }

#[cfg(test)]
mod tests {
  use super::super::test_support::Folder;
  use super::*;

  fn sample(name: &str) -> Folder {
    let folder = Folder::new(name);
    folder.write(".gitignore", "out/\n");
    folder.write("src/a.ts", "const one = 1;\nconst two = 2;\n// end\n");
    folder.write("src/deep/b.ts", "let ONE;\n");
    folder.write("readme.md", "one\n");
    folder.write("out/c.ts", "const one = 1;\n");
    folder.write(".git/config", "one\n");
    folder
  }

  #[test]
  fn files_are_found_by_pattern_without_the_ignored_ones() {
    let folder = sample("glob");
    let mut found = glob(&folder.path(), "**/*.ts", None, false).unwrap().files;
    found.sort();
    assert_eq!(found, ["src/a.ts", "src/deep/b.ts"]);
    assert_eq!(glob(&folder.path(), "*.ts", Some("src/deep"), false).unwrap().files, ["src/deep/b.ts"]);
    let mut all = list(&folder.path()).unwrap();
    all.sort();
    assert_eq!(all, [".gitignore", "readme.md", "src/a.ts", "src/deep/b.ts"]);
  }

  #[test]
  fn text_is_found_with_the_lines_around_it() {
    let folder = sample("grep");
    let ask = |request: GrepRequest| grep(&folder.path(), &request, false).unwrap();
    let plain = ask(GrepRequest { pattern: "const two".into(), context: 1, ..Default::default() });
    assert_eq!(plain.text, "src/a.ts\n1-const one = 1;\n2:const two = 2;\n3-// end\n\n");
    let names = ask(GrepRequest { pattern: "one".into(), ignore_case: true, names_only: true, glob: Some("*.ts".into()), ..Default::default() });
    let mut files: Vec<&str> = names.text.lines().collect();
    files.sort();
    assert_eq!(files, ["src/a.ts", "src/deep/b.ts"]);
    assert!(ask(GrepRequest { pattern: "const".into(), limit: Some(1), ..Default::default() }).cut);
    assert_eq!(ask(GrepRequest { pattern: "^let".into(), ..Default::default() }).matches, 1);
    assert!(grep(&folder.path(), &GrepRequest { pattern: "(".into(), ..Default::default() }, false).is_err());
  }
}
