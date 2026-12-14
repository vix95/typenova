//! What a project and a person have written down for an agent: instructions (`CLAUDE.md`, or `AGENTS.md` where there is none), rules, skills and commands.
//! The text of a project can come from anywhere, so what it pulls in with `@file` must lie in the project; the person's own files may pull in from their own folder.

use super::{blocking, root_of, shown};
use serde::Serialize;
use std::path::{Path, PathBuf};

const MAX_FILE_BYTES: u64 = 200 * 1024;
const MAX_DEPTH: usize = 5;
const MAX_ENTRIES: usize = 200;
/// The beginning of a skill is enough to list it; the agent reads the rest when it needs it.
const HEAD_CHARS: usize = 4000;

#[derive(Serialize, Debug, PartialEq)]
pub struct Written {
  pub path: String,
  /// "project" or "user".
  pub source: String,
  pub name: String,
  pub text: String,
}

#[derive(Serialize, Debug)]
pub struct ProjectContext {
  pub root: String,
  pub instructions: Vec<Written>,
  pub skills: Vec<Written>,
  pub commands: Vec<Written>,
}

fn text_of(path: &Path) -> Option<String> {
  let data = path.metadata().ok()?;
  if !data.is_file() || data.len() > MAX_FILE_BYTES { return None; }
  String::from_utf8(std::fs::read(path).ok()?).ok()
}

/// The files a text names with `@path` at the beginning of a word, outside of code.
fn named(text: &str) -> Vec<String> {
  let mut found = Vec::new();
  let mut fenced = false;
  for line in text.lines() {
    if line.trim_start().starts_with("```") { fenced = !fenced; continue; }
    if fenced { continue; }
    // Every second part between two backticks is code.
    for part in line.split('`').step_by(2) {
      for word in part.split_whitespace() {
        let Some(path) = word.strip_prefix('@') else { continue };
        let path = path.trim_end_matches([',', '.', ';', ':', ')']);
        if path.contains('.') || path.contains('/') { found.push(path.to_string()); }
      }
    }
  }
  found
}

struct Collector<'a> {
  /// Nothing outside of this folder is read.
  limit: &'a Path,
  home: &'a Path,
  source: &'a str,
  seen: &'a mut Vec<PathBuf>,
  out: &'a mut Vec<Written>,
}

impl Collector<'_> {
  fn add(&mut self, path: &Path, depth: usize) {
    let Ok(file) = path.canonicalize() else { return };
    if depth > MAX_DEPTH || self.seen.contains(&file) || !file.starts_with(self.limit) { return; }
    let Some(text) = text_of(&file) else { return };
    self.seen.push(file.clone());
    let inner = named(&text);
    let name = file.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    self.out.push(Written { path: shown(&file), source: self.source.into(), name, text });
    for name in inner {
      let next = match name.strip_prefix("~/") { Some(rest) => self.home.join(rest), None => file.parent().unwrap_or(self.limit).join(&name) };
      self.add(&next, depth + 1);
    }
  }
}

fn sorted(folder: &Path) -> Vec<PathBuf> {
  let mut paths: Vec<PathBuf> = std::fs::read_dir(folder).map(|entries| entries.flatten().map(|entry| entry.path()).collect()).unwrap_or_default();
  paths.sort();
  paths.truncate(MAX_ENTRIES);
  paths
}

fn markdown_in(folder: &Path, depth: usize) -> Vec<PathBuf> {
  let mut found = Vec::new();
  for path in sorted(folder) {
    if path.is_dir() { if depth < 3 { found.extend(markdown_in(&path, depth + 1)); } }
    else if path.extension().is_some_and(|ending| ending == "md") { found.push(path); }
  }
  found
}

fn skills(base: &Path, source: &str) -> Vec<Written> {
  sorted(&base.join("skills")).into_iter().filter_map(|folder| {
    let file = folder.join("SKILL.md");
    let text = text_of(&file)?.chars().take(HEAD_CHARS).collect();
    Some(Written { path: shown(&file), source: source.into(), name: folder.file_name()?.to_string_lossy().into_owned(), text })
  }).collect()
}

fn commands(base: &Path, source: &str) -> Vec<Written> {
  let top = base.join("commands");
  markdown_in(&top, 0).into_iter().filter_map(|file| {
    let name = file.strip_prefix(&top).ok()?.with_extension("").to_string_lossy().replace(['\\', '/'], ":");
    Some(Written { text: text_of(&file)?, path: shown(&file), source: source.into(), name })
  }).collect()
}

fn collect(root: &Path, home: &Path) -> ProjectContext {
  let home = home.canonicalize().unwrap_or_else(|_| home.to_path_buf());
  let (own, project) = (home.join(".claude"), root.join(".claude"));
  let mut instructions = Vec::new();
  let mut seen = Vec::new();
  Collector { limit: &home, home: &home, source: "user", seen: &mut seen, out: &mut instructions }.add(&own.join("CLAUDE.md"), 0);
  let before = instructions.len();
  let mut of_project = Collector { limit: root, home: &home, source: "project", seen: &mut seen, out: &mut instructions };
  for name in ["CLAUDE.md", ".claude/CLAUDE.md"] { of_project.add(&root.join(name), 0); }
  if of_project.out.len() == before { of_project.add(&root.join("AGENTS.md"), 0); }
  for file in markdown_in(&project.join("rules"), 0) { of_project.add(&file, 0); }
  of_project.add(&root.join("CLAUDE.local.md"), 0);
  // The home folder itself may be the folder of the session.
  let same = own.canonicalize().ok().is_some_and(|own| project.canonicalize().ok() == Some(own));
  let both = |read: fn(&Path, &str) -> Vec<Written>| {
    let mut list = if same { Vec::new() } else { read(&project, "project") };
    list.extend(read(&own, "user"));
    list
  };
  ProjectContext { root: shown(root), instructions, skills: both(skills), commands: both(commands) }
}

pub fn home() -> PathBuf { std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_else(std::env::temp_dir) }

#[tauri::command]
pub async fn agent_context(root: String) -> Result<ProjectContext, String> { blocking(move || Ok(collect(&root_of(&root)?, &home()))).await }

/// The whole text of a skill or a command that was listed: only a Markdown file in a `.claude` folder of the project or of the person.
fn written(root: &Path, home: &Path, path: &str) -> Result<String, String> {
  let file = Path::new(path).canonicalize().map_err(|_| "The file does not exist.".to_string())?;
  let allowed = [root.join(".claude"), home.join(".claude")].iter().any(|base| base.canonicalize().is_ok_and(|base| file.starts_with(base)));
  if !allowed || file.extension().is_none_or(|ending| ending != "md") { return Err("Not a skill or a command.".into()); }
  text_of(&file).ok_or_else(|| "The file could not be read.".into())
}

#[tauri::command]
pub async fn agent_written(root: String, path: String) -> Result<String, String> { blocking(move || written(&root_of(&root)?, &home(), &path)).await }

#[cfg(test)]
mod tests {
  use super::super::test_support::Folder;
  use super::*;

  #[test]
  fn instructions_pull_in_files_of_the_project_only() {
    let (project, home) = (Folder::new("context"), Folder::new("context-home"));
    home.write(".claude/CLAUDE.md", "Be brief. @style.md\n");
    home.write(".claude/style.md", "My style.\n");
    home.write("secret.md", "secret\n");
    project.write("CLAUDE.md", "Use tabs, see @docs/rules.md and @~/secret.md or `@docs/not-this.md`\n```\n@docs/not-this.md\n```\n");
    project.write("docs/rules.md", "Rules. @../CLAUDE.md\n");
    project.write("docs/not-this.md", "no\n");
    project.write("AGENTS.md", "for others\n");
    project.write(".claude/rules/one.md", "Rule one.\n");
    project.write(".claude/skills/release/SKILL.md", "---\nname: release\ndescription: Makes a release\n---\nSteps\n");
    project.write(".claude/commands/git/sync.md", "Sync $ARGUMENTS\n");
    let root = project.0.canonicalize().unwrap();
    let found = collect(&root, &home.0);
    let begins: Vec<&str> = found.instructions.iter().map(|item| item.text.split([',', '.']).next().unwrap()).collect();
    assert_eq!(begins, ["Be brief", "My style", "Use tabs", "Rules", "Rule one"]);
    assert_eq!(found.skills.iter().map(|item| item.name.as_str()).collect::<Vec<_>>(), ["release"]);
    assert_eq!(found.commands.iter().map(|item| item.name.as_str()).collect::<Vec<_>>(), ["git:sync"]);
    assert!(written(&root, &home.0, &found.skills[0].path).unwrap().contains("Steps"));
    assert!(written(&root, &home.0, &home.0.join("secret.md").to_string_lossy()).is_err());
  }

  #[test]
  fn the_instructions_for_any_agent_are_read_when_there_are_no_others() {
    let (project, home) = (Folder::new("context-agents"), Folder::new("context-agents-home"));
    project.write("AGENTS.md", "for any\n");
    let found = collect(&project.0.canonicalize().unwrap(), &home.0);
    assert_eq!(found.instructions.iter().map(|item| item.name.as_str()).collect::<Vec<_>>(), ["AGENTS.md"]);
  }
}
