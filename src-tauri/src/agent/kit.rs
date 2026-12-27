//! The person's own files for agents (instructions, skills, commands), kept in the data of the program, and the place of the agent files of a project.
//!
//! The person's own files are global: they stay in `library/.claude` of the data of the program, never in a project, and the agent reads them from
//! there in every project. A project keeps its own agent files (`CLAUDE.md`, `.claude/`, …) in one of two ways. "Outside of the repository": they
//! live in the data of the program under `projects/<key>`, and nothing of them reaches the repository. "In the repository": they are in the project
//! and go into git with the code. All of it can be exported to a folder (a pen drive) and imported on another computer, where a project is found
//! again by its remote or its name.

use super::shown;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

static BASE: OnceLock<PathBuf> = OnceLock::new();
/// One change of the settings at a time.
pub(super) static WRITING: Mutex<()> = Mutex::new(());

pub const LIBRARY: &str = "library";
pub const PROJECTS: &str = "projects";
const SETTINGS: &str = "settings.json";
/// What the person took away, kept for a while instead of being deleted.
pub const REMOVED: &str = ".removed";
/// The agent files of every project; the person may name more.
pub const KINDS: [&str; 3] = ["rules", "skills", "commands"];
const MAX_FILES: usize = 5000;
const HEAD_CHARS: usize = 4000;

/// Set once when the program starts.
pub fn set_base(path: PathBuf) { let _ = BASE.set(path); }
pub fn base() -> Option<&'static Path> { BASE.get().map(PathBuf::as_path) }

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(rename_all = "lowercase")]
/// A project is kept in the repository until the person chooses otherwise, as it was before there was a choice.
pub enum Mode { Outside, #[default] Repo }

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Project {
  pub folder: String,
  pub name: String,
  pub remote: String,
  pub mode: Mode,
  /// Copies of the person's files that earlier versions put into the project, with the hash they had then: those not changed there are taken away.
  pub copied: BTreeMap<String, String>,
  /// The agent is also given the skills in `skills/` at the top of the project and is told of the instructions of its folders (off until the person turns it on).
  pub more: bool,
}

#[derive(Serialize, Deserialize, Default, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
  pub new_projects: Mode,
  /// More agent files, as paths from the folder of a project.
  pub extra: Vec<String>,
  pub projects: BTreeMap<String, Project>,
}

pub fn read_settings(base: &Path) -> Settings {
  std::fs::read_to_string(base.join(SETTINGS)).ok().and_then(|text| serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()).unwrap_or_default()
}

pub fn write_settings(base: &Path, settings: &Settings) -> Result<(), String> {
  super::files::save(&base.join(SETTINGS), &(serde_json::to_string_pretty(settings).map_err(|error| error.to_string())? + "\n"))
}

pub fn plain(path: &str) -> String { path.replace('\\', "/").trim_end_matches('/').to_lowercase() }
fn plain_path(path: &Path) -> String { plain(&shown(path)) }

pub fn hash_of(file: &Path) -> Option<String> { std::fs::read(file).ok().map(|bytes| Sha256::digest(bytes).iter().take(16).map(|byte| format!("{byte:02x}")).collect()) }

/// The folder a copy of a repository (a worktree of git) was made from; the folder itself when it is not one.
pub fn main_of(root: &Path) -> PathBuf {
  let pointer = std::fs::read_to_string(root.join(".git")).ok();
  let git = pointer.as_deref().and_then(|text| text.trim().strip_prefix("gitdir:")).map(|place| root.join(place.trim()));
  match git.as_deref().and_then(|place| place.canonicalize().ok()) {
    Some(place) if place.parent().and_then(Path::file_name).is_some_and(|name| name == "worktrees") => place.parent().and_then(Path::parent).and_then(Path::parent).map(Path::to_path_buf).unwrap_or_else(|| root.to_path_buf()),
    _ => root.to_path_buf(),
  }
}

fn remote_of(root: &Path) -> String { crate::git::run_git(&shown(root), &["config", "--get", "remote.origin.url"]).map(|url| url.trim().to_string()).unwrap_or_default() }

fn name_of(root: &Path) -> String { root.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_else(|| "project".into()) }

fn key_for(settings: &Settings, name: &str) -> String {
  let slug: String = name.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '-' }).collect();
  let slug = slug.trim_matches(['-', '.']).to_string();
  let slug = if slug.is_empty() { "project".to_string() } else { slug };
  (1..).map(|n| if n == 1 { slug.clone() } else { format!("{slug}-{n}") }).find(|key| !settings.projects.keys().any(|known| known.eq_ignore_ascii_case(key))).unwrap_or(slug)
}

/// The key of the project of a folder. One brought from another computer is found by its remote, or by its name when it has none, and from then on
/// belongs to this folder. With `create`, a folder that is not known yet is added, kept the way new projects are.
pub fn find(settings: &mut Settings, root: &Path, create: bool) -> Option<String> {
  let main = main_of(root);
  let wanted = plain_path(&main);
  if let Some(key) = settings.projects.iter().find(|(_, project)| plain(&project.folder) == wanted).map(|(key, _)| key.clone()) { return Some(key); }
  let (remote, name) = (remote_of(&main), name_of(&main));
  let brought = settings.projects.iter().find(|(_, project)| !Path::new(&project.folder).is_dir() && if remote.is_empty() { project.remote.is_empty() && project.name.eq_ignore_ascii_case(&name) } else { project.remote == remote }).map(|(key, _)| key.clone());
  if let Some(key) = brought {
    if let Some(project) = settings.projects.get_mut(&key) { project.folder = shown(&main); }
    return Some(key);
  }
  if !create { return None; }
  let key = key_for(settings, &name);
  settings.projects.insert(key.clone(), Project { folder: shown(&main), name, remote, mode: settings.new_projects, copied: BTreeMap::new(), more: false });
  Some(key)
}

/// How a folder is kept, as the agent needs to know it to read and write.
#[derive(Debug, Clone)]
pub struct View {
  pub mode: Mode,
  /// The agent files of the project in the data of the program; set when it is kept outside of the repository.
  pub stealth: Option<PathBuf>,
  /// The `.claude` folder of the person's own files in the data of the program, read in every project.
  pub library: Option<PathBuf>,
  pub extra: Vec<String>,
  /// The skills in `skills/` and the instructions of folders reach the agent (`Project::more`).
  pub more: bool,
}

pub fn view_in(base: &Path, root: &Path) -> View {
  let mut settings = read_settings(base);
  let key = find(&mut settings, root, false);
  let mode = key.as_ref().and_then(|key| settings.projects.get(key)).map_or(settings.new_projects, |project| project.mode);
  let outside = mode == Mode::Outside;
  let more = key.as_ref().and_then(|key| settings.projects.get(key)).is_some_and(|project| project.more);
  View {
    mode,
    stealth: key.filter(|_| outside).map(|key| base.join(PROJECTS).join(key)),
    library: Some(base.join(LIBRARY).join(".claude")),
    more,
    extra: settings.extra,
  }
}

/// How a folder is kept; outside of the repository when the program has no place for its data.
pub fn view(root: &Path) -> Option<View> { base().map(|base| view_in(base, root)) }

/// Whether a path from the folder of a project names an agent file (`kit_files::kind_of`); a skill in `skills/` is one where its folder has SKILL.md
/// in the project or in the data.
pub fn is_agent_file_in(root: &Path, stealth: Option<&Path>, relative: &str, extra: &[String]) -> bool {
  let has_skill = |folder: &str| root.join(folder).join("SKILL.md").is_file() || stealth.is_some_and(|place| place.join(folder).join("SKILL.md").is_file());
  super::kit_files::kind_of(relative, extra, &has_skill).is_some()
}

/// Where an agent file of a project kept outside of the repository is really written and read: in the data of the program, unless the project has it
/// itself (committed) and the data does not. None for any other file.
pub fn redirect_in(base: &Path, root: &Path, full: &Path) -> Option<PathBuf> {
  let relative = full.strip_prefix(root).ok()?;
  if relative.as_os_str().is_empty() { return None; }
  let view = view_in(base, root);
  if view.mode != Mode::Outside || !is_agent_file_in(root, view.stealth.as_deref(), &relative.to_string_lossy(), &view.extra) { return None; }
  let folder = match view.stealth {
    Some(folder) => folder,
    None => {
      let _writing = WRITING.lock().ok()?;
      let mut settings = read_settings(base);
      let key = find(&mut settings, root, true)?;
      write_settings(base, &settings).ok()?;
      base.join(PROJECTS).join(key)
    }
  };
  let target = folder.join(relative);
  (target.exists() || !full.exists()).then_some(target)
}

pub fn redirect(root: &Path, full: &Path) -> Option<PathBuf> { base().and_then(|base| redirect_in(base, root, full)) }

// ---- Files

/// The files in a folder and below it, without links.
pub fn files_under(folder: &Path) -> Vec<PathBuf> {
  let mut found = Vec::new();
  let mut waiting = vec![folder.to_path_buf()];
  while let Some(next) = waiting.pop() {
    let Ok(entries) = std::fs::read_dir(&next) else { continue };
    for entry in entries.flatten() {
      let Ok(kind) = entry.file_type() else { continue };
      if kind.is_symlink() { continue; }
      if kind.is_dir() { waiting.push(entry.path()); } else if kind.is_file() { found.push(entry.path()); }
      if found.len() >= MAX_FILES { return found; }
    }
  }
  found.sort();
  found
}

pub fn copy_file(from: &Path, to: &Path) -> Result<(), String> {
  if let Some(folder) = to.parent() { std::fs::create_dir_all(folder).map_err(|error| format!("{}: {error}", shown(folder)))?; }
  std::fs::copy(from, to).map(|_| ()).map_err(|error| format!("{}: {error}", shown(to)))
}

/// Copies a folder; what is in the target already is replaced.
pub fn copy_folder(from: &Path, to: &Path) -> Result<usize, String> {
  let files = files_under(from);
  for file in &files { copy_file(file, &to.join(file.strip_prefix(from).map_err(|error| error.to_string())?))?; }
  Ok(files.len())
}

/// Takes empty folders away, from the deepest up to `stop`, which stays.
pub fn tidy_up(from: &Path, stop: &Path) {
  let mut folder = from.to_path_buf();
  while folder != stop && folder.starts_with(stop) {
    if std::fs::remove_dir(&folder).is_err() { break; }
    if !folder.pop() { break; }
  }
}

/// Moves something of the data of the program into its bin, from where it can be taken back. Returns its place there.
pub fn to_bin(base: &Path, path: &Path) -> Result<PathBuf, String> {
  let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|time| time.as_millis()).unwrap_or_default();
  let target = base.join(REMOVED).join(stamp.to_string()).join(path.strip_prefix(base).unwrap_or(path));
  if let Some(folder) = target.parent() { std::fs::create_dir_all(folder).map_err(|error| error.to_string())?; }
  std::fs::rename(path, &target).map_err(|error| format!("{}: {error}", shown(path)))?;
  if let Some(folder) = path.parent() { tidy_up(folder, &base.join(LIBRARY).join(".claude")); }
  Ok(target)
}

// ---- The person's own files

#[derive(Serialize, Debug)]
pub struct Item { pub kind: String, pub name: String, pub path: String, pub head: String }

/// The rules, skills and commands of the person, as they are listed.
pub fn library_items(base: &Path) -> Vec<Item> {
  let top = base.join(LIBRARY).join(".claude");
  let head = |file: &Path| std::fs::read_to_string(file).map(|text| text.chars().take(HEAD_CHARS).collect()).unwrap_or_default();
  let mut items = Vec::new();
  for kind in ["rules", "commands"] {
    let folder = top.join(kind);
    for file in files_under(&folder).into_iter().filter(|file| file.extension().is_some_and(|ending| ending.eq_ignore_ascii_case("md"))) {
      let name = file.strip_prefix(&folder).map(|rest| rest.with_extension("").to_string_lossy().replace('\\', "/")).unwrap_or_default();
      items.push(Item { kind: kind.into(), name, head: head(&file), path: shown(&file) });
    }
  }
  if let Ok(entries) = std::fs::read_dir(top.join("skills")) {
    for entry in entries.flatten() {
      let file = entry.path().join("SKILL.md");
      if file.is_file() { items.push(Item { kind: "skills".into(), name: entry.file_name().to_string_lossy().into_owned(), head: head(&file), path: shown(&file) }); }
    }
  }
  items.sort_by(|a, b| a.kind.cmp(&b.kind).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
  items
}

/// A name that can be a file name everywhere.
pub fn file_name_of(name: &str) -> Result<String, String> {
  let clean: String = name.trim().chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' || c == ' ' { c } else { '-' }).collect();
  let clean = clean.trim_matches(['.', ' ', '-']).to_string();
  if clean.is_empty() || clean.len() > 80 { Err("Give a name of letters and digits.".into()) } else { Ok(clean) }
}

/// Takes a file or a folder into the person's own files. A skill is a folder with `SKILL.md` (or that file, or any Markdown file, which becomes one);
/// an instruction and a command are a Markdown file. What has the same name is replaced and the old one goes to the bin. Returns the name.
pub fn add_to_library(base: &Path, kind: &str, from: &Path) -> Result<String, String> {
  let top = base.join(LIBRARY).join(".claude").join(kind);
  let markdown = from.is_file() && from.extension().is_some_and(|ending| ending.eq_ignore_ascii_case("md"));
  match kind {
    "skills" => {
      let folder = if from.is_dir() { from.to_path_buf() } else if from.file_name().is_some_and(|name| name.eq_ignore_ascii_case("SKILL.md")) { from.parent().ok_or("No folder")?.to_path_buf() } else { PathBuf::new() };
      if folder.as_os_str().is_empty() {
        if !markdown { return Err("A skill is a folder with SKILL.md or a Markdown file.".into()); }
        let name = file_name_of(&from.file_stem().unwrap_or_default().to_string_lossy())?;
        let target = top.join(&name);
        if target.exists() { to_bin(base, &target)?; }
        copy_file(from, &target.join("SKILL.md"))?;
        return Ok(name);
      }
      if !folder.join("SKILL.md").is_file() { return Err("There is no SKILL.md in this folder.".into()); }
      let name = file_name_of(&folder.file_name().unwrap_or_default().to_string_lossy())?;
      let target = top.join(&name);
      if target.starts_with(&folder) || folder.starts_with(&target) { return Err("This is a skill of the program already.".into()); }
      if target.exists() { to_bin(base, &target)?; }
      copy_folder(&folder, &target)?;
      Ok(name)
    }
    "rules" | "commands" => {
      if !markdown { return Err("Choose a Markdown file (.md).".into()); }
      let name = file_name_of(&from.file_stem().unwrap_or_default().to_string_lossy())?;
      let target = top.join(format!("{name}.md"));
      if target == from { return Ok(name); }
      if target.exists() { to_bin(base, &target)?; }
      copy_file(from, &target)?;
      Ok(name)
    }
    _ => Err("Unknown kind.".into()),
  }
}

/// A new file of the person's own, with a beginning to fill in. Returns its path.
pub fn new_in_library(base: &Path, kind: &str, name: &str) -> Result<PathBuf, String> {
  let name = file_name_of(name)?;
  let top = base.join(LIBRARY).join(".claude").join(kind);
  let (file, text) = match kind {
    "rules" => (top.join(format!("{name}.md")), format!("# {name}\n\n")),
    "commands" => (top.join(format!("{name}.md")), "---\ndescription: \n---\n\n$ARGUMENTS\n".to_string()),
    "skills" => (top.join(&name).join("SKILL.md"), format!("---\nname: {}\ndescription: \n---\n\n# {name}\n\n", name.replace(' ', "-").to_lowercase())),
    _ => return Err("Unknown kind.".into()),
  };
  if file.exists() { return Err("There is one with this name already.".into()); }
  super::files::save(&file, &text)?;
  Ok(file)
}

/// Returns where it is kept now, so that it can be added again.
pub fn remove_from_library(base: &Path, kind: &str, name: &str) -> Result<PathBuf, String> {
  if !KINDS.contains(&kind) || name.is_empty() || name.contains("..") { return Err("Unknown item.".into()); }
  let top = base.join(LIBRARY).join(".claude").join(kind);
  let target = if kind == "skills" { top.join(name) } else { top.join(format!("{name}.md")) };
  if !target.exists() { return Err("It is not there any more.".into()); }
  to_bin(base, &target)
}

#[cfg(test)]
mod tests {
  use super::super::test_support::Folder;
  use super::*;

  #[test]
  fn agent_files_are_known_by_their_paths() {
    let extra = vec![".tool/".to_string()];
    for yes in ["CLAUDE.md", "claude.md", ".claude/skills/a/SKILL.md", ".mcp.json", "AGENTS.md", ".tool/x.md", r".claude\rules\a.md", "src/CLAUDE.md"] { assert!(is_agent_file_in(Path::new("."), None, yes, &extra), "{yes}"); }
    for no in [".claudex/a", "README.md", ".tools/a", "", ".claude/worktrees/a/CLAUDE.md", ".claude/launch.json"] { assert!(!is_agent_file_in(Path::new("."), None, no, &extra), "{no}"); }
  }

  #[test]
  fn a_project_outside_of_the_repository_writes_its_agent_files_into_the_data() {
    let (data, project) = (Folder::new("kit-data"), Folder::new("kit-project"));
    project.write("CLAUDE.md", "committed\n");
    project.write("src/a.ts", "a");
    let root = project.0.canonicalize().unwrap();
    write_settings(&data.0, &Settings { new_projects: Mode::Outside, ..Default::default() }).unwrap();
    // The project's own file stays where it is until there is one in the data; a new one goes into the data.
    assert_eq!(redirect_in(&data.0, &root, &root.join("CLAUDE.md")), None);
    assert_eq!(redirect_in(&data.0, &root, &root.join("src/a.ts")), None);
    let skill = redirect_in(&data.0, &root, &root.join(".claude/skills/x/SKILL.md")).unwrap();
    assert!(skill.starts_with(data.0.join(PROJECTS)) && skill.ends_with(".claude/skills/x/SKILL.md"));
    let settings = read_settings(&data.0);
    assert_eq!(settings.projects.values().next().unwrap().mode, Mode::Outside);
    // A project in the repository is left alone.
    let mut settings = settings;
    settings.projects.values_mut().for_each(|project| project.mode = Mode::Repo);
    write_settings(&data.0, &settings).unwrap();
    assert_eq!(redirect_in(&data.0, &root, &root.join("AGENTS.md")), None);
    // The person's own files are read from the data in either way.
    assert_eq!(view_in(&data.0, &root).library, Some(data.0.join(LIBRARY).join(".claude")));
  }

  #[test]
  fn a_project_brought_from_another_computer_is_found_by_its_name() {
    let (data, project) = (Folder::new("kit-brought"), Folder::new("kit-brought-app"));
    let mut settings = Settings::default();
    settings.projects.insert("app".into(), Project { folder: "Z:/elsewhere/kit-brought-app".into(), name: format!("typenova-agent-kit-brought-app-{}", std::process::id()), mode: Mode::Outside, ..Default::default() });
    write_settings(&data.0, &settings).unwrap();
    let root = project.0.canonicalize().unwrap();
    assert!(view_in(&data.0, &root).stealth.is_some_and(|folder| folder.ends_with("app")));
  }

  #[test]
  fn the_persons_files_are_added_listed_replaced_and_removed() {
    let (data, from) = (Folder::new("kit-library"), Folder::new("kit-from"));
    from.write("review/SKILL.md", "---\nname: review\ndescription: Reviews\n---\nSteps\n");
    from.write("review/check.sh", "echo\n");
    from.write("style.md", "Use tabs.\n");
    from.write("notes.txt", "x");
    assert_eq!(add_to_library(&data.0, "skills", &from.0.join("review")).unwrap(), "review");
    assert_eq!(add_to_library(&data.0, "rules", &from.0.join("style.md")).unwrap(), "style");
    assert!(add_to_library(&data.0, "rules", &from.0.join("notes.txt")).is_err());
    assert!(add_to_library(&data.0, "skills", &from.0).is_err());
    new_in_library(&data.0, "commands", "deploy").unwrap();
    assert!(new_in_library(&data.0, "commands", "deploy").is_err());
    let names: Vec<String> = library_items(&data.0).iter().map(|item| format!("{}:{}", item.kind, item.name)).collect();
    assert_eq!(names, ["commands:deploy", "rules:style", "skills:review"]);
    assert!(data.0.join("library/.claude/skills/review/check.sh").is_file());
    from.write("style.md", "Use spaces.\n");
    add_to_library(&data.0, "rules", &from.0.join("style.md")).unwrap();
    assert_eq!(data.read("library/.claude/rules/style.md"), "Use spaces.\n");
    remove_from_library(&data.0, "skills", "review").unwrap();
    assert!(!data.0.join("library/.claude/skills/review").exists());
    assert_eq!(files_under(&data.0.join(REMOVED)).len(), 3, "the old rule and the skill are in the bin");
  }
}
