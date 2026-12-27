//! Moving the agent files of a project between the repository and the data of the program, taking away the copies of the person's own files that
//! earlier versions put into projects, and taking all of it to another computer. Nothing committed is touched: what git keeps stays where it is and
//! is named in the report.

use super::kit::{self, Mode, LIBRARY, PROJECTS};
use super::kit_files::{self, FileKind};
use super::{blocking, root_of, shown};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Report {
  /// Files taken from one place to the other.
  pub moved: usize,
  /// Files brought by an import.
  pub copied: usize,
  /// Files left where they were because the other place has another one of that name.
  pub kept: Vec<String>,
  /// Files git keeps, which stay in the repository.
  pub committed: Vec<String>,
}

fn relative_text(path: &Path) -> String { path.to_string_lossy().replace('\\', "/") }

/// The files of a folder git keeps, as paths from it; none when it is not in a repository.
fn tracked(root: &Path) -> Vec<String> {
  crate::git::run_git(&shown(root), &["ls-files", "-z"]).map(|text| text.split('\0').filter(|name| !name.is_empty()).map(str::to_lowercase).collect()).unwrap_or_default()
}

/// The agent files in the folder of a project, as paths from it (`kit_files`: instructions, skills, commands, subagents, settings; not the rest of `.claude`).
fn agent_files_in(root: &Path, extra: &[String]) -> Vec<PathBuf> { kit_files::agent_files_in(root, extra).into_iter().map(|(path, _)| path).collect() }

/// Moves one file unless the target has another one; the same one there only takes the source away.
fn move_file(from: &Path, to: &Path) -> Result<bool, String> {
  if to.exists() {
    if kit::hash_of(from) != kit::hash_of(to) { return Ok(false); }
  } else { kit::copy_file(from, to)?; }
  if kit::hash_of(from) != kit::hash_of(to) { return Err(format!("The copy is not the same: {}", shown(to))); }
  std::fs::remove_file(from).map_err(|error| format!("{}: {error}", shown(from)))?;
  Ok(true)
}

/// The agent files of the project that git does not keep go into the data of the program.
fn to_data(root: &Path, stealth: &Path, extra: &[String], report: &mut Report, tick: &mut dyn FnMut(usize, usize, &str)) -> Result<(), String> {
  let kept_by_git = tracked(root);
  let files = agent_files_in(root, extra);
  for (index, relative) in files.iter().enumerate() {
    let (text, file) = (relative_text(relative), root.join(relative));
    tick(index, files.len(), &text);
    if kept_by_git.contains(&text.to_lowercase()) { report.committed.push(text); continue; }
    if move_file(&file, &stealth.join(relative))? { report.moved += 1; } else { report.kept.push(text); continue; }
    if let Some(folder) = file.parent() { kit::tidy_up(folder, root); }
  }
  Ok(())
}

/// The files kept in the data go into the project.
fn to_repository(root: &Path, stealth: &Path, report: &mut Report, tick: &mut dyn FnMut(usize, usize, &str)) -> Result<(), String> {
  let files = kit::files_under(stealth);
  for (index, file) in files.iter().enumerate() {
    let Ok(relative) = file.strip_prefix(stealth) else { continue };
    tick(index, files.len(), &relative_text(relative));
    if move_file(file, &root.join(relative))? { report.moved += 1; } else { report.kept.push(relative_text(relative)); }
    if let Some(folder) = file.parent() { kit::tidy_up(folder, stealth); }
  }
  let _ = std::fs::remove_dir(stealth);
  Ok(())
}

/// Takes away the copies of the person's files that earlier versions put into the project, as the agent reads those files from the data of the
/// program. A copy that was changed in the project, or that git keeps, is the project's own now and stays.
fn take_back_copies(root: &Path, copied: &mut BTreeMap<String, String>) -> Result<(), String> {
  let kept_by_git = tracked(root);
  for (key, hash) in std::mem::take(copied) {
    if kept_by_git.contains(&key.to_lowercase()) { continue; }
    let file = root.join(&key);
    if kit::hash_of(&file).as_ref() != Some(&hash) { continue; }
    std::fs::remove_file(&file).map_err(|error| format!("{}: {error}", shown(&file)))?;
    if let Some(folder) = file.parent() { kit::tidy_up(folder, root); }
  }
  Ok(())
}

/// Keeps a project in a way and moves its files there. The same way again tidies up: files that came into the project go into the data, or the
/// files kept in the data come back into the project.
pub fn set_mode_in(base: &Path, root: &Path, mode: Mode) -> Result<Report, String> { set_mode_with(base, root, mode, &mut |_, _, _| {}) }

/// `set_mode_in`, telling each file before it is moved (its number, how many there are, its path in the project).
pub fn set_mode_with(base: &Path, root: &Path, mode: Mode, tick: &mut dyn FnMut(usize, usize, &str)) -> Result<Report, String> {
  let _writing = kit::WRITING.lock().map_err(|error| error.to_string())?;
  let mut settings = kit::read_settings(base);
  let key = kit::find(&mut settings, root, true).ok_or("The project could not be found.")?;
  let extra = settings.extra.clone();
  let project = settings.projects.get_mut(&key).ok_or("The project could not be found.")?;
  let (main, stealth) = (PathBuf::from(&project.folder), base.join(PROJECTS).join(&key));
  let mut report = Report::default();
  project.mode = mode;
  let result = take_back_copies(&main, &mut project.copied).and_then(|_| match mode {
    Mode::Outside => to_data(&main, &stealth, &extra, &mut report, tick),
    Mode::Repo => to_repository(&main, &stealth, &mut report, tick),
  });
  kit::write_settings(base, &settings)?;
  result.map(|_| report)
}

/// For a folder the agent begins to work in: copies of the person's files left in the project by earlier versions are taken away, and a project kept
/// outside gets its folder in the data, so that the `claude` program can be given it. The person's own folder is made too.
pub fn prepare_in(base: &Path, root: &Path) -> Result<Report, String> {
  let library = base.join(LIBRARY).join(".claude");
  std::fs::create_dir_all(&library).map_err(|error| format!("{}: {error}", shown(&library)))?;
  if kit::view_in(base, root).mode == Mode::Repo { return set_mode_in(base, root, Mode::Repo); }
  let _writing = kit::WRITING.lock().map_err(|error| error.to_string())?;
  let mut settings = kit::read_settings(base);
  let key = kit::find(&mut settings, root, true).ok_or("The project could not be found.")?;
  kit::write_settings(base, &settings)?;
  let folder = base.join(PROJECTS).join(key);
  std::fs::create_dir_all(&folder).map_err(|error| format!("{}: {error}", shown(&folder)))?;
  Ok(Report::default())
}

// ---- Another computer

fn free_name(path: &Path) -> PathBuf {
  if !path.exists() { return path.to_path_buf(); }
  (2..).map(|n| PathBuf::from(format!("{} ({n})", path.display()))).find(|next| !next.exists()).unwrap_or_else(|| path.to_path_buf())
}

/// Copies all of it into a new folder there; returns that folder.
pub fn export_in(base: &Path, target: &Path) -> Result<PathBuf, String> {
  let target = free_name(target);
  std::fs::create_dir_all(&target).map_err(|error| format!("{}: {error}", shown(&target)))?;
  for name in [LIBRARY, PROJECTS] { kit::copy_folder(&base.join(name), &target.join(name))?; }
  if base.join("settings.json").is_file() { kit::copy_file(&base.join("settings.json"), &target.join("settings.json"))?; }
  Ok(target)
}

/// Takes in what was exported: files of the same name are replaced (what was there goes to the bin first), projects not known here are added, and
/// the way each known project is kept stays as it is here.
pub fn import_in(base: &Path, from: &Path) -> Result<Report, String> {
  if !from.join(LIBRARY).is_dir() && !from.join(PROJECTS).is_dir() { return Err("This is not a folder exported from TypeNova.".into()); }
  if from.starts_with(base) || base.starts_with(from) { return Err("This is the folder of the program itself.".into()); }
  let _writing = kit::WRITING.lock().map_err(|error| error.to_string())?;
  let mut report = Report::default();
  for name in [LIBRARY, PROJECTS] {
    let top = from.join(name);
    for file in kit::files_under(&top) {
      let Ok(relative) = file.strip_prefix(&top) else { continue };
      let target = base.join(name).join(relative);
      if kit::hash_of(&target) == kit::hash_of(&file) { continue; }
      if target.exists() { kit::to_bin(base, &target)?; }
      kit::copy_file(&file, &target)?;
      report.copied += 1;
    }
  }
  let brought = kit::read_settings(from);
  let mut settings = kit::read_settings(base);
  for (key, project) in brought.projects { settings.projects.entry(key).or_insert(Project { copied: BTreeMap::new(), ..project }); }
  for name in brought.extra { if !settings.extra.contains(&name) { settings.extra.push(name); } }
  kit::write_settings(base, &settings)?;
  Ok(report)
}

use kit::Project;

// ---- Commands of the window

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
  pub data: String,
  pub new_projects: Mode,
  pub extra: Vec<String>,
  pub items: Vec<kit::Item>,
  /// The folder asked about, how it is kept and how many of its agent files are in the data.
  pub project: Option<ProjectState>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectState { pub folder: String, pub mode: Mode, pub stored: usize, pub stealth: String, pub waiting: usize, pub files: Vec<ProjectFile>, pub more: bool }

/// An agent file of a project, as the window lists it.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFile {
  /// The path in the project ("CLAUDE.md", ".claude/skills/x/SKILL.md").
  pub path: String,
  /// Where it is on the disk.
  pub full: String,
  /// "repo": in the folder of the project; "data": kept outside of it, in TypeNova.
  pub place: String,
  /// git keeps it: it stays in the repository whatever the way.
  pub committed: bool,
  /// What it is for: instructions, a skill, a command, a subagent, settings, or one of the paths the person added.
  pub kind: FileKind,
}

/// The agent files of a project, in the project and in the data.
fn project_files(main: &Path, stealth: Option<&Path>, extra: &[String]) -> Vec<ProjectFile> {
  let kept_by_git = tracked(main);
  let mut files: Vec<ProjectFile> = kit_files::agent_files_in(main, extra).into_iter().map(|(relative, kind)| {
    let path = relative_text(&relative);
    ProjectFile { committed: kept_by_git.contains(&path.to_lowercase()), full: shown(&main.join(&relative)), path, place: "repo".into(), kind }
  }).collect();
  if let Some(stealth) = stealth {
    let has_skill = |folder: &str| stealth.join(folder).join("SKILL.md").is_file();
    for file in kit::files_under(stealth) {
      let Ok(relative) = file.strip_prefix(stealth) else { continue };
      let path = relative_text(relative);
      let kind = kit_files::kind_of(&path, extra, &has_skill).unwrap_or(FileKind::Other);
      files.push(ProjectFile { path, full: shown(&file), place: "data".into(), committed: false, kind });
    }
  }
  files.sort_by(|a, b| a.path.cmp(&b.path));
  files
}

/// What a change of the way would do, before it is done: the files that would move, and those git keeps, which would stay.
#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Plan { pub moving: Vec<String>, pub staying: Vec<String> }

pub fn plan_in(base: &Path, root: &Path, mode: Mode) -> Plan {
  let view = kit::view_in(base, root);
  let main = kit::main_of(root);
  let mut plan = Plan::default();
  match mode {
    Mode::Outside => {
      let kept_by_git = tracked(&main);
      for relative in agent_files_in(&main, &view.extra) {
        let path = relative_text(&relative);
        if kept_by_git.contains(&path.to_lowercase()) { plan.staying.push(path); } else { plan.moving.push(path); }
      }
    }
    Mode::Repo => if let Some(stealth) = view.stealth.as_deref() {
      plan.moving = kit::files_under(stealth).iter().filter_map(|file| file.strip_prefix(stealth).ok().map(relative_text)).collect();
    },
  }
  plan
}

fn base() -> Result<&'static Path, String> { kit::base().ok_or_else(|| "The program has no folder for its data.".into()) }

fn state(base: &Path, root: Option<&Path>) -> State {
  let settings = kit::read_settings(base);
  let project = root.map(|root| {
    let view = kit::view_in(base, root);
    let stored = view.stealth.as_deref().map_or(0, |folder| kit::files_under(folder).len());
    let main = kit::main_of(root);
    let kept_by_git = tracked(&main);
    // Agent files that came into a project kept outside, such as those other programs write.
    let waiting = if view.mode == Mode::Outside { agent_files_in(&main, &view.extra).iter().filter(|file| !kept_by_git.contains(&relative_text(file).to_lowercase())).count() } else { 0 };
    let files = project_files(&main, view.stealth.as_deref(), &view.extra);
    ProjectState { folder: shown(&main), mode: view.mode, stored, stealth: view.stealth.map(|folder| shown(&folder)).unwrap_or_default(), waiting, files, more: view.more }
  });
  State { data: shown(base), new_projects: settings.new_projects, extra: settings.extra, items: kit::library_items(base), project }
}

#[tauri::command]
pub async fn agent_kit_state(root: Option<String>) -> Result<State, String> {
  blocking(move || { let base = base()?; let root = root.map(|root| root_of(&root)).transpose()?; Ok(state(base, root.as_deref())) }).await
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MoveProgress { pub done: usize, pub total: usize, pub file: String }

#[tauri::command]
pub async fn agent_kit_plan(root: String, mode: Mode) -> Result<Plan, String> { blocking(move || Ok(plan_in(base()?, &root_of(&root)?, mode))).await }

#[tauri::command]
pub async fn agent_kit_mode(root: String, mode: Mode, on_progress: tauri::ipc::Channel<MoveProgress>) -> Result<Report, String> {
  blocking(move || set_mode_with(base()?, &root_of(&root)?, mode, &mut |done, total, file| { let _ = on_progress.send(MoveProgress { done, total, file: file.to_string() }); })).await
}

#[tauri::command]
pub async fn agent_kit_prepare(root: String) -> Result<Report, String> { blocking(move || prepare_in(base()?, &root_of(&root)?)).await }

/// Turns on or off, for a project, the skills in `skills/` and the instructions of its folders for the agent.
pub fn set_more_in(base: &Path, root: &Path, on: bool) -> Result<(), String> {
  let _writing = kit::WRITING.lock().map_err(|error| error.to_string())?;
  let mut settings = kit::read_settings(base);
  let key = kit::find(&mut settings, root, true).ok_or("The project could not be found.")?;
  settings.projects.get_mut(&key).ok_or("The project could not be found.")?.more = on;
  kit::write_settings(base, &settings)
}

#[tauri::command]
pub async fn agent_kit_more(root: String, on: bool) -> Result<(), String> { blocking(move || set_more_in(base()?, &root_of(&root)?, on)).await }

#[tauri::command]
pub async fn agent_kit_defaults(new_projects: Mode, extra: Vec<String>) -> Result<(), String> {
  blocking(move || {
    let base = base()?;
    let _writing = kit::WRITING.lock().map_err(|error| error.to_string())?;
    let mut settings = kit::read_settings(base);
    settings.new_projects = new_projects;
    settings.extra = extra.into_iter().map(|name| name.trim().replace('\\', "/").trim_matches('/').to_string()).filter(|name| !name.is_empty() && !name.contains("..") && !Path::new(name).is_absolute()).collect();
    kit::write_settings(base, &settings)
  }).await
}

#[tauri::command]
pub async fn agent_kit_add(kind: String, path: String) -> Result<String, String> { blocking(move || kit::add_to_library(base()?, &kind, Path::new(&path))).await }

#[tauri::command]
pub async fn agent_kit_new(kind: String, name: String) -> Result<String, String> { blocking(move || kit::new_in_library(base()?, &kind, &name).map(|file| shown(&file))).await }

#[tauri::command]
pub async fn agent_kit_remove(kind: String, name: String) -> Result<String, String> { blocking(move || kit::remove_from_library(base()?, &kind, &name).map(|kept| shown(&kept))).await }

#[tauri::command]
pub async fn agent_kit_export(target: String) -> Result<String, String> { blocking(move || export_in(base()?, Path::new(&target)).map(|folder| shown(&folder))).await }

#[tauri::command]
pub async fn agent_kit_import(from: String) -> Result<Report, String> { blocking(move || import_in(base()?, Path::new(&from))).await }

#[cfg(test)]
mod tests {
  use super::super::test_support::Folder;
  use super::*;
  use kit::REMOVED;

  fn git(root: &Path, args: &[&str]) { crate::git::run_git(&shown(root), args).unwrap(); }

  #[test]
  fn the_files_go_out_of_the_repository_and_back_but_committed_ones_stay() {
    let (data, project) = (Folder::new("move-data"), Folder::new("move-project"));
    let root = project.0.canonicalize().unwrap();
    git(&root, &["init", "-q"]);
    project.write("AGENTS.md", "committed\n");
    git(&root, &["add", "AGENTS.md"]);
    project.write("CLAUDE.md", "mine\n");
    project.write(".claude/skills/a/SKILL.md", "a\n");
    project.write("src/a.ts", "a");
    data.write("library/.claude/rules/style.md", "tabs\n");
    // Before anything moves: the window lists the files of the project and says what a change would do.
    let listed: Vec<(String, bool)> = state(&data.0, Some(&root)).project.unwrap().files.into_iter().map(|file| (file.path, file.committed)).collect();
    assert_eq!(listed, [(".claude/skills/a/SKILL.md".to_string(), false), ("AGENTS.md".to_string(), true), ("CLAUDE.md".to_string(), false)]);
    let plan = plan_in(&data.0, &root, Mode::Outside);
    assert_eq!((plan.moving, plan.staying), (vec![".claude/skills/a/SKILL.md".to_string(), "CLAUDE.md".to_string()], vec!["AGENTS.md".to_string()]));
    assert!(root.join("CLAUDE.md").exists(), "a plan moves nothing");
    let mut told = Vec::new();
    let report = set_mode_with(&data.0, &root, Mode::Outside, &mut |done, total, file| told.push(format!("{done}/{total} {file}"))).unwrap();
    assert_eq!(told, ["0/3 .claude/skills/a/SKILL.md", "1/3 AGENTS.md", "2/3 CLAUDE.md"], "every file is told before it moves");
    assert_eq!((report.moved, report.committed.clone()), (2, vec!["AGENTS.md".to_string()]));
    assert!(!root.join("CLAUDE.md").exists() && !root.join(".claude").exists() && root.join("AGENTS.md").exists() && root.join("src/a.ts").exists());
    let stealth = kit::view_in(&data.0, &root).stealth.unwrap();
    assert_eq!(std::fs::read_to_string(stealth.join("CLAUDE.md")).unwrap(), "mine\n");
    // Into the repository: its own files come back, and the person's files stay in the data.
    let report = set_mode_in(&data.0, &root, Mode::Repo).unwrap();
    assert_eq!((report.moved, report.copied), (2, 0));
    assert!(!root.join(".claude/rules/style.md").exists(), "the person's files never come into the project");
    assert!(!stealth.exists());
    prepare_in(&data.0, &root).unwrap();
    assert!(!root.join(".claude/rules").exists(), "nor when the agent begins there");
    // Back outside: what git keeps is named and stays.
    let report = set_mode_in(&data.0, &root, Mode::Outside).unwrap();
    assert_eq!(report.committed, ["AGENTS.md"]);
    assert!(!root.join(".claude").exists() && !stealth.join(".claude/rules/style.md").exists(), "{report:?}");
  }

  #[test]
  fn copies_left_by_earlier_versions_are_taken_away_unless_changed_or_committed() {
    let (data, project) = (Folder::new("copies-data"), Folder::new("copies-project"));
    let root = project.0.canonicalize().unwrap();
    git(&root, &["init", "-q"]);
    data.write("library/.claude/rules/style.md", "tabs\n");
    data.write("library/.claude/rules/two.md", "two\n");
    data.write("library/.claude/rules/kept.md", "kept\n");
    project.write(".claude/rules/style.md", "tabs\n");
    project.write(".claude/rules/two.md", "changed here\n");
    project.write(".claude/rules/kept.md", "kept\n");
    git(&root, &["add", ".claude/rules/kept.md"]);
    let hash = |text: &str| { data.write("hash.tmp", text); kit::hash_of(&data.0.join("hash.tmp")).unwrap() };
    let copied: BTreeMap<String, String> = [("style", "tabs\n"), ("two", "two\n"), ("kept", "kept\n")].into_iter().map(|(name, text)| (format!(".claude/rules/{name}.md"), hash(text))).collect();
    let mut settings = kit::Settings::default();
    settings.projects.insert("app".into(), kit::Project { folder: shown(&root), name: "app".into(), mode: Mode::Repo, copied, ..Default::default() });
    kit::write_settings(&data.0, &settings).unwrap();
    prepare_in(&data.0, &root).unwrap();
    assert!(!root.join(".claude/rules/style.md").exists(), "an unchanged copy goes");
    assert_eq!(project.read(".claude/rules/two.md"), "changed here\n", "a copy changed in the project is its own");
    assert!(root.join(".claude/rules/kept.md").exists(), "a copy git keeps stays");
    assert!(kit::read_settings(&data.0).projects["app"].copied.is_empty());
    assert_eq!(data.read("library/.claude/rules/style.md"), "tabs\n", "the person's file stays in the data");
  }

  #[test]
  fn it_is_exported_and_imported_on_another_computer() {
    let (data, other, pen) = (Folder::new("export-data"), Folder::new("export-other"), Folder::new("export-pen"));
    data.write("library/.claude/skills/x/SKILL.md", "x\n");
    data.write("projects/app/CLAUDE.md", "app\n");
    let mut settings = kit::Settings::default();
    settings.projects.insert("app".into(), kit::Project { folder: "D:/app".into(), name: "app".into(), mode: Mode::Outside, ..Default::default() });
    kit::write_settings(&data.0, &settings).unwrap();
    let folder = export_in(&data.0, &pen.0.join("TypeNova")).unwrap();
    assert_eq!(export_in(&data.0, &pen.0.join("TypeNova")).unwrap(), pen.0.join("TypeNova (2)"));
    other.write("library/.claude/skills/x/SKILL.md", "old\n");
    let report = import_in(&other.0, &folder).unwrap();
    assert_eq!(report.copied, 2);
    assert_eq!(other.read("library/.claude/skills/x/SKILL.md"), "x\n");
    assert_eq!(other.read("projects/app/CLAUDE.md"), "app\n");
    assert!(kit::read_settings(&other.0).projects.contains_key("app"));
    assert_eq!(kit::files_under(&other.0.join(REMOVED)).len(), 1);
    assert!(import_in(&other.0, &pen.0).is_err());
  }
}
