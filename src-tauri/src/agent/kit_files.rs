//! Which files of a project are agent files: what an agent is told to follow or may use (instructions, rules, skills, commands, subagents, their
//! settings), and nothing else. The `.claude` folder also holds copies of the repository (`worktrees`), locks and the settings of other programs:
//! those are not agent files, they are never listed and never moved.
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum FileKind {
  /// CLAUDE.md, AGENTS.md, CLAUDE.local.md (also those of folders of the project), `.claude/CLAUDE.md` and the rules in `.claude/rules`.
  Instructions,
  /// A folder with SKILL.md in `.claude/skills` or in `skills` at the top of the project, with every file of it.
  Skill,
  /// `.claude/commands`, called as /name.
  Command,
  /// `.claude/agents`: subagents.
  Agent,
  /// `.claude/settings.json`, `.claude/settings.local.json` and `.mcp.json`: hooks, permissions, servers.
  Settings,
  /// One of the paths the person added as agent files.
  Other,
}

const INSTRUCTION_NAMES: [&str; 3] = ["claude.md", "claude.local.md", "agents.md"];
/// Folders whose files are never agent files: dependencies, the repository itself and its copies.
const NEVER: [&str; 3] = ["node_modules", ".git", "worktrees"];
/// Folders that are not looked into when a project is searched: those, builds and environments (a skill may still be called "build").
const SKIPPED: [&str; 11] = ["node_modules", ".git", "target", "dist", "build", "vendor", "__pycache__", "venv", ".venv", "site-packages", "worktrees"];
const MAX_DEPTH: usize = 8;
const MAX_FOUND: usize = 3000;

fn matches_extra(relative: &str, extra: &[String]) -> bool {
  extra.iter().map(|name| name.replace('\\', "/").trim_matches('/').to_lowercase()).filter(|name| !name.is_empty()).any(|name| relative == name || relative.starts_with(&format!("{name}/")))
}

/// What a path from the top of a project is, as an agent file; None for any other file. `has_skill` says whether a folder (a path from the top) holds
/// SKILL.md, for the skills in `skills/`, which is an ordinary name a project may use for something else.
pub fn kind_of(relative: &str, extra: &[String], has_skill: &dyn Fn(&str) -> bool) -> Option<FileKind> {
  let relative = relative.replace('\\', "/").trim_matches('/').to_lowercase();
  if relative.is_empty() { return None; }
  let parts: Vec<&str> = relative.split('/').collect();
  if parts.iter().any(|part| NEVER.contains(part)) { return matches_extra(&relative, extra).then_some(FileKind::Other); }
  let name = parts[parts.len() - 1];
  let found = match (parts[0], parts.len()) {
    (".mcp.json", 1) => Some(FileKind::Settings),
    (".claude", 2) => match name {
      "claude.md" => Some(FileKind::Instructions),
      "settings.json" | "settings.local.json" => Some(FileKind::Settings),
      _ => None,
    },
    (".claude", _) => match (parts[1], name.ends_with(".md")) {
      ("rules", true) => Some(FileKind::Instructions),
      ("skills", _) if parts.len() >= 4 => Some(FileKind::Skill),
      ("commands", true) => Some(FileKind::Command),
      ("agents", true) => Some(FileKind::Agent),
      _ => None,
    },
    ("skills", count) if count >= 3 && has_skill(&parts[..2].join("/")) => Some(FileKind::Skill),
    // Instructions of the project and of its folders (an agent reads those of a folder when it works there); not inside a hidden folder.
    _ if INSTRUCTION_NAMES.contains(&name) && !parts[..parts.len() - 1].iter().any(|part| part.starts_with('.')) => Some(FileKind::Instructions),
    _ => None,
  };
  found.or_else(|| matches_extra(&relative, extra).then_some(FileKind::Other))
}

fn relative_text(path: &Path) -> String { path.to_string_lossy().replace('\\', "/") }

/// The agent files in the folder of a project, as paths from it with their kinds, in the order of their paths.
pub fn agent_files_in(root: &Path, extra: &[String]) -> Vec<(PathBuf, FileKind)> {
  let has_skill = |folder: &str| root.join(folder).join("SKILL.md").is_file();
  let mut found: Vec<(PathBuf, FileKind)> = Vec::new();
  let mut waiting: Vec<(PathBuf, usize)> = vec![(root.to_path_buf(), 0)];
  while let Some((folder, depth)) = waiting.pop() {
    let Ok(entries) = std::fs::read_dir(&folder) else { continue };
    for entry in entries.flatten() {
      let Ok(kind) = entry.file_type() else { continue };
      if kind.is_symlink() { continue; }
      let path = entry.path();
      let Ok(relative) = path.strip_prefix(root) else { continue };
      let text = relative_text(relative);
      if kind.is_dir() {
        let name = entry.file_name().to_string_lossy().to_lowercase();
        let wanted_extra = matches_extra(&text.to_lowercase(), extra) || extra.iter().any(|item| item.replace('\\', "/").to_lowercase().starts_with(&format!("{}/", text.to_lowercase())));
        // Into .claude only where agent files are; into no other hidden folder, nor dependencies and builds (unless the person named them).
        let inside_claude = text.to_lowercase().starts_with(".claude/");
        let allowed = if name == ".claude" && depth == 0 { true }
          else if inside_claude { name != "worktrees" && ["rules", "skills", "commands", "agents"].iter().any(|kept| text.to_lowercase().starts_with(&format!(".claude/{kept}"))) }
          else if text.to_lowercase().starts_with("skills/") { !NEVER.contains(&name.as_str()) }
          else { !name.starts_with('.') && !SKIPPED.contains(&name.as_str()) };
        if (allowed || wanted_extra) && depth < MAX_DEPTH { waiting.push((path, depth + 1)); }
      } else if kind.is_file() {
        if let Some(found_kind) = kind_of(&text, extra, &has_skill) { found.push((relative.to_path_buf(), found_kind)); }
      }
      if found.len() >= MAX_FOUND { break; }
    }
    if found.len() >= MAX_FOUND { break; }
  }
  found.sort_by(|a, b| a.0.cmp(&b.0));
  found
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn only_what_an_agent_follows_or_uses_is_an_agent_file() {
    let skill = |folder: &str| folder == "skills/release";
    let kind = |path: &str| kind_of(path, &[".tool".to_string()], &skill);
    for (path, expected) in [
      ("CLAUDE.md", Some(FileKind::Instructions)), ("AGENTS.md", Some(FileKind::Instructions)), ("app/CLAUDE.md", Some(FileKind::Instructions)),
      (".claude/CLAUDE.md", Some(FileKind::Instructions)), (r".claude\rules\style.md", Some(FileKind::Instructions)),
      (".claude/skills/a/SKILL.md", Some(FileKind::Skill)), (".claude/skills/a/notes/x.py", Some(FileKind::Skill)),
      ("skills/release/SKILL.md", Some(FileKind::Skill)), ("skills/release/steps.md", Some(FileKind::Skill)), ("skills/other/x.md", None),
      (".claude/commands/git/sync.md", Some(FileKind::Command)), (".claude/agents/review.md", Some(FileKind::Agent)),
      (".claude/settings.json", Some(FileKind::Settings)), (".mcp.json", Some(FileKind::Settings)), (".tool/x.md", Some(FileKind::Other)),
      (".claude/worktrees/a/CLAUDE.md", None), (".claude/worktrees/a/src/x.php", None), (".claude/launch.json", None), (".claude/scheduled_tasks.lock", None),
      ("node_modules/pkg/CLAUDE.md", None), (".github/CLAUDE.md", None), ("README.md", None), ("src/a.ts", None), ("", None),
    ] { assert_eq!(kind(path), expected, "{path}"); }
  }

  #[test]
  fn a_project_is_searched_without_its_copies_dependencies_and_builds() {
    let root = std::env::temp_dir().join(format!("typenova-kit-files-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    for (path, text) in [
      ("app/CLAUDE.md", "app"), ("skills/release/SKILL.md", "s"), ("skills/release/steps.md", "s"), ("skills/readme.md", "x"),
      (".claude/skills/build/SKILL.md", "b"), (".claude/settings.local.json", "{}"), (".claude/launch.json", "{}"),
      (".claude/worktrees/w/CLAUDE.md", "copy"), ("node_modules/x/CLAUDE.md", "dep"), ("src/index.ts", "code"),
    ] {
      let file = root.join(path);
      std::fs::create_dir_all(file.parent().unwrap()).unwrap();
      std::fs::write(file, text).unwrap();
    }
    let found: Vec<(String, FileKind)> = agent_files_in(&root, &[]).into_iter().map(|(path, kind)| (relative_text(&path), kind)).collect();
    assert_eq!(found, [
      (".claude/settings.local.json".to_string(), FileKind::Settings), (".claude/skills/build/SKILL.md".to_string(), FileKind::Skill),
      ("app/CLAUDE.md".to_string(), FileKind::Instructions), ("skills/release/SKILL.md".to_string(), FileKind::Skill), ("skills/release/steps.md".to_string(), FileKind::Skill),
    ]);
    let _ = std::fs::remove_dir_all(&root);
  }
}
