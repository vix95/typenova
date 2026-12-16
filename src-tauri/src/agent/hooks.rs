//! Commands the person or the project wants run at certain moments of the agent's work (`hooks` in `.claude/settings.json`), and a copy of the repository for a session of its own (a worktree of git).

use super::{blocking, command, context, root_of, shown};
use crate::git::run_git;
use serde::Serialize;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::path::Path;
use std::process::Stdio;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::FsExt;

const MAX_SECS: u64 = 600;
const MAX_OUTPUT: u64 = 100_000;

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Hook {
  /// "project" or "user".
  pub source: String,
  pub event: String,
  pub matcher: String,
  pub command: String,
  pub seconds: u64,
}

fn hooks_in(settings: &Value, source: &str) -> Vec<Hook> {
  let mut found = Vec::new();
  for (event, groups) in settings["hooks"].as_object().into_iter().flatten() {
    for group in groups.as_array().into_iter().flatten() {
      for hook in group["hooks"].as_array().into_iter().flatten() {
        if hook["type"] != json!("command") { continue; }
        let Some(command) = hook["command"].as_str() else { continue };
        found.push(Hook { source: source.into(), event: event.clone(), matcher: group["matcher"].as_str().unwrap_or_default().into(), command: command.into(), seconds: hook["timeout"].as_u64().unwrap_or(60).clamp(1, MAX_SECS) });
      }
    }
  }
  found
}

fn settings(path: &Path) -> Value { std::fs::read_to_string(path).ok().and_then(|text| serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()).unwrap_or(Value::Null) }

fn hooks(root: &Path, home: &Path) -> Vec<Hook> {
  let (project, own) = (root.join(".claude"), home.join(".claude"));
  let mut found = hooks_in(&settings(&own.join("settings.json")), "user");
  if project.canonicalize().ok() != own.canonicalize().ok() { for name in ["settings.json", "settings.local.json"] { found.extend(hooks_in(&settings(&project.join(name)), "project")); } }
  // Those of a project kept outside of the repository are in the data of the program.
  if let Some(kept) = super::kit::view(root).and_then(|view| view.stealth) { for name in ["settings.json", "settings.local.json"] { found.extend(hooks_in(&settings(&kept.join(".claude").join(name)), "project")); } }
  found
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HookResult { pub code: Option<i32>, pub output: String, pub errors: String, pub timed_out: bool }

fn all_of(from: Option<impl Read + Send + 'static>) -> std::thread::JoinHandle<String> {
  std::thread::spawn(move || {
    let mut bytes = Vec::new();
    if let Some(mut from) = from { let _ = from.by_ref().take(MAX_OUTPUT).read_to_end(&mut bytes); let _ = std::io::copy(&mut from, &mut std::io::sink()); }
    String::from_utf8_lossy(&bytes).into_owned()
  })
}

/// Runs one, with what is going on given to it as JSON.
fn run(root: &Path, line: &str, input: &Value, seconds: u64) -> Result<HookResult, String> {
  let mut call = command::prepared(&command::shell(), root, line);
  call.stdin(Stdio::piped()).env("CLAUDE_PROJECT_DIR", shown(root));
  let mut child = call.spawn().map_err(|error| format!("The shell could not be started: {error}"))?;
  if let Some(mut pipe) = child.stdin.take() {
    let text = input.to_string();
    // One that does not read its input must not keep the agent waiting.
    std::thread::spawn(move || { let _ = pipe.write_all(text.as_bytes()); });
  }
  let (output, errors) = (all_of(child.stdout.take()), all_of(child.stderr.take()));
  let until = Instant::now() + Duration::from_secs(seconds.clamp(1, MAX_SECS));
  loop {
    if let Ok(Some(status)) = child.try_wait() { return Ok(HookResult { code: status.code(), output: output.join().unwrap_or_default(), errors: errors.join().unwrap_or_default(), timed_out: false }); }
    if Instant::now() >= until { command::end_tree(&mut child); return Ok(HookResult { code: None, output: String::new(), errors: String::new(), timed_out: true }); }
    std::thread::sleep(Duration::from_millis(20));
  }
}

#[tauri::command]
pub async fn agent_hooks(root: String) -> Result<Vec<Hook>, String> { blocking(move || Ok(hooks(&root_of(&root)?, &context::home()))).await }

/// Runs a hook in `root`. Only a command that stands in the settings of `place` now is run: the window names it, it cannot make one up.
#[tauri::command]
pub async fn agent_hook_run(root: String, place: String, command: String, input: Value, seconds: u64) -> Result<HookResult, String> {
  blocking(move || {
    let (root, place) = (root_of(&root)?, root_of(&place)?);
    if !hooks(&place, &context::home()).iter().any(|hook| hook.command == command) { return Err("There is no such hook any more.".into()); }
    run(&root, &command, &input, seconds)
  }).await
}

// ---- A copy of the repository for one session

#[derive(Serialize, Debug)]
pub struct Worktree { pub path: String, pub branch: String }

fn add_worktree(repo: &str, base: &Path, name: &str) -> Result<Worktree, String> {
  if name.is_empty() || name.len() > 60 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') { return Err("Not a name for a branch.".into()); }
  let folder = Path::new(repo).file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
  let (path, branch) = (base.join(format!("{folder}-{name}")), format!("code/{name}"));
  std::fs::create_dir_all(base).map_err(|error| error.to_string())?;
  run_git(repo, &["worktree", "add", "-b", &branch, &shown(&path), "HEAD"])?;
  // The whole real path, as the tools name the files in it.
  let path = path.canonicalize().map_err(|error| error.to_string())?;
  Ok(Worktree { path: shown(&path), branch })
}

#[tauri::command]
pub async fn agent_worktree_add(app: AppHandle, repo: String, name: String) -> Result<Worktree, String> {
  let base = app.path().app_local_data_dir().map_err(|error| error.to_string())?.join("worktrees");
  let copy = blocking(move || add_worktree(&repo, &base, &name)).await?;
  // The person works with its files in the editor like with those of the folder it was made from.
  app.fs_scope().allow_directory(&copy.path, true).map_err(|error| error.to_string())?;
  Ok(copy)
}

/// Takes the copy away. Git refuses when something in it is not committed, and then it stays; its branch stays in any case.
#[tauri::command]
pub async fn agent_worktree_remove(app: AppHandle, repo: String, path: String) -> Result<(), String> {
  let base = app.path().app_local_data_dir().map_err(|error| error.to_string())?.join("worktrees");
  blocking(move || {
    let copy = Path::new(&path).canonicalize().map_err(|_| "The copy does not exist.".to_string())?;
    if !base.canonicalize().is_ok_and(|base| copy != base && copy.starts_with(base)) { return Err("Not a copy made by the program.".into()); }
    super::mcp::end_in(&copy);
    run_git(&repo, &["worktree", "remove", &path]).map(|_| ())
  }).await
}

#[cfg(test)]
mod tests {
  use super::super::test_support::Folder;
  use super::*;

  #[test]
  fn hooks_are_read_from_the_settings_of_both() {
    let (project, home) = (Folder::new("hooks"), Folder::new("hooks-home"));
    home.write(".claude/settings.json", r#"{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"mine"}]}]}}"#);
    project.write(".claude/settings.json", r#"{"hooks":{"PreToolUse":[{"matcher":"Edit|Write","hooks":[{"type":"command","command":"check","timeout":5},{"type":"prompt","prompt":"x"}]}]}}"#);
    let found = hooks(&project.0, &home.0);
    assert_eq!(found.iter().map(|hook| (hook.source.as_str(), hook.event.as_str(), hook.matcher.as_str(), hook.command.as_str(), hook.seconds)).collect::<Vec<_>>(), [("user", "Stop", "", "mine", 60), ("project", "PreToolUse", "Edit|Write", "check", 5)]);
  }

  #[test]
  fn a_hook_gets_what_goes_on_and_can_refuse() {
    let project = Folder::new("hook-run");
    let root = project.0.canonicalize().unwrap();
    // `read` and `exit` are known to every shell but PowerShell, which has its own names for them.
    let line = if command::shell().kind == "powershell" { "$t = [Console]::In.ReadToEnd(); [Console]::Error.Write(\"no: $t\"); exit 2" } else { "read -r t; echo \"no: $t\" >&2; exit 2" };
    let result = run(&root, &format!("{line}\n"), &json!({ "tool_name": "Edit" }), 20).unwrap();
    assert_eq!(result.code, Some(2), "{result:?}");
    assert!(result.errors.contains("\"tool_name\":\"Edit\""), "{result:?}");
    assert!(run(&root, "sleep 30", &json!({}), 1).unwrap().timed_out);
  }

  #[test]
  fn a_session_gets_a_copy_with_a_branch_of_its_own() {
    if std::process::Command::new("git").arg("--version").output().is_err() { return; }
    let (project, base) = (Folder::new("worktree"), Folder::new("worktree-base"));
    let repo = project.path();
    project.write("a.txt", "one\n");
    for args in [vec!["init", "-q", "-b", "main"], vec!["add", "."], vec!["-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "First"]] { run_git(&repo, &args).unwrap(); }
    let copy = add_worktree(&repo, &base.0, "fix-1").unwrap();
    assert!(Path::new(&copy.path).join("a.txt").is_file());
    assert_eq!(run_git(&copy.path, &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap().trim(), "code/fix-1");
    std::fs::write(Path::new(&copy.path).join("b.txt"), "x").unwrap();
    assert!(run_git(&repo, &["worktree", "remove", &copy.path]).is_err(), "what is not committed is not thrown away");
    assert!(add_worktree(&repo, &base.0, "../x").is_err());
  }
}
