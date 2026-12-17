//! The Python a notebook runs with: those found on this computer (environments in the folder of the notebook and its parents,
//! the installed ones), the one TypeNova keeps in its own data (downloaded on the person's request), and the work around them:
//! creating an environment and installing packages into it.
use serde::Serialize;
use std::collections::HashSet;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::{ipc::Channel, AppHandle, Manager};

use crate::agent::command::quietly;

/// The Python TypeNova downloads when the computer has none: the official build, as a package without an installer.
pub const PYTHON_VERSION: &str = "3.12.10";
const PYTHON_URL: &str = "https://www.nuget.org/api/v2/package/python/3.12.10";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Interpreter {
  pub path: String,
  pub version: String,
  /// "venv": an environment of a project; "own": the one in the data of TypeNova; "system": installed on the computer.
  pub kind: String,
  /// The environment's folder (for "venv").
  pub home: Option<String>,
  /// IPython is there: magics, the inline figures and the display of a notebook work.
  pub ipython: bool,
}

const ENVIRONMENT_FOLDERS: [&str; 4] = [".venv", "venv", "env", ".env"];

fn python_in(environment: &Path) -> Option<PathBuf> {
  let path = if cfg!(windows) { environment.join("Scripts").join("python.exe") } else { environment.join("bin").join("python") };
  path.is_file().then_some(path)
}

/// The folder TypeNova keeps its own Python in.
pub fn own_folder(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().app_data_dir().map_err(|error| error.to_string())?.join("python").join(PYTHON_VERSION))
}

fn own_python(app: &AppHandle) -> Option<PathBuf> {
  let folder = own_folder(app).ok()?;
  let path = folder.join("tools").join(if cfg!(windows) { "python.exe" } else { "python3" });
  path.is_file().then_some(path)
}

/// What `py -0p` and `where python` know (Windows), or `which` (elsewhere). The store's placeholder that only opens the store is left out.
fn installed() -> Vec<PathBuf> {
  let mut found = Vec::new();
  let mut run = |program: &str, args: &[&str]| {
    let mut call = Command::new(program);
    call.args(args).stdin(Stdio::null()).stderr(Stdio::null());
    quietly(&mut call);
    if let Ok(output) = call.output() {
      for line in String::from_utf8_lossy(&output.stdout).lines() {
        let path = line.split_whitespace().last().unwrap_or("").trim();
        if path.to_lowercase().ends_with(if cfg!(windows) { "python.exe" } else { "python3" }) && !path.contains("WindowsApps") { found.push(PathBuf::from(path)); }
      }
    }
  };
  if cfg!(windows) { run("py", &["-0p"]); run("where", &["python"]); } else { run("which", &["-a", "python3"]); }
  found
}

/// The version and whether IPython can be imported, from the interpreter itself (a broken one is left out).
fn describe(path: &Path) -> Option<(String, bool)> {
  let mut call = Command::new(path);
  call.args(["-c", "import sys, importlib.util as u; print(sys.version.split()[0], u.find_spec('IPython') is not None)"]).stdin(Stdio::null()).stderr(Stdio::null());
  quietly(&mut call);
  let output = call.output().ok()?;
  let text = String::from_utf8_lossy(&output.stdout);
  let mut parts = text.split_whitespace();
  Some((parts.next()?.to_string(), parts.next() == Some("True")))
}

fn key(path: &Path) -> String { path.to_string_lossy().to_lowercase().replace('\\', "/") }

pub fn interpreters(app: &AppHandle, folder: &Path) -> Vec<Interpreter> {
  let mut candidates: Vec<(PathBuf, &str, Option<String>)> = Vec::new();
  // Environments in the folder of the notebook and in the folders above it (a project keeps one at its top).
  for place in folder.ancestors().take(6) {
    for name in ENVIRONMENT_FOLDERS {
      let environment = place.join(name);
      if let Some(python) = python_in(&environment) { candidates.push((python, "venv", Some(environment.to_string_lossy().into_owned()))); }
    }
  }
  if let Some(own) = own_python(app) { candidates.push((own, "own", None)); }
  for path in installed() { candidates.push((path, "system", None)); }
  let mut seen = HashSet::new();
  candidates.retain(|(path, _, _)| seen.insert(key(path)));
  // Asked side by side: each interpreter takes a moment to start.
  let described: Vec<Option<(String, bool)>> = std::thread::scope(|scope| {
    let handles: Vec<_> = candidates.iter().map(|(path, _, _)| scope.spawn(move || describe(path))).collect();
    handles.into_iter().map(|handle| handle.join().ok().flatten()).collect()
  });
  candidates.into_iter().zip(described).filter_map(|((path, kind, home), about)| {
    let (version, ipython) = about?;
    Some(Interpreter { path: path.to_string_lossy().into_owned(), version, kind: kind.into(), home, ipython })
  }).collect()
}

#[tauri::command]
pub async fn notebook_pythons(app: AppHandle, folder: String) -> Result<Vec<Interpreter>, String> {
  tauri::async_runtime::spawn_blocking(move || interpreters(&app, Path::new(&folder))).await.map_err(|error| error.to_string())
}

#[derive(Serialize, Clone)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Progress {
  Bytes { done: u64, total: u64 },
  Line { text: String },
}

/// Downloads the official Python into the data of TypeNova and unpacks it; answers the path of its python.
fn download(app: &AppHandle, progress: &Channel<Progress>) -> Result<PathBuf, String> {
  if let Some(own) = own_python(app) { return Ok(own); }
  let folder = own_folder(app)?;
  std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
  let archive = folder.with_extension("zip");
  let agent = ureq::AgentBuilder::new().redirects(5).build();
  let response = agent.get(PYTHON_URL).call().map_err(|error| format!("the download failed: {error}"))?;
  let total = response.header("Content-Length").and_then(|value| value.parse().ok()).unwrap_or(0);
  let mut reader = response.into_reader();
  let mut file = std::fs::File::create(&archive).map_err(|error| error.to_string())?;
  let (mut done, mut buffer, mut told) = (0u64, vec![0u8; 64 * 1024], 0u64);
  loop {
    let count = reader.read(&mut buffer).map_err(|error| format!("the download failed: {error}"))?;
    if count == 0 { break; }
    file.write_all(&buffer[..count]).map_err(|error| error.to_string())?;
    done += count as u64;
    if done - told > 256 * 1024 { told = done; let _ = progress.send(Progress::Bytes { done, total }); }
  }
  drop(file);
  let _ = progress.send(Progress::Bytes { done, total });
  // The package is a zip. The tar of Windows (10 and later) unpacks zips; another tar earlier in PATH (Git's) does not, so it is named in full.
  let tar = if cfg!(windows) { std::env::var_os("SystemRoot").map(|root| PathBuf::from(root).join("System32").join("tar.exe")).filter(|path| path.is_file()).unwrap_or_else(|| PathBuf::from("tar.exe")) } else { PathBuf::from("tar") };
  let mut unpack = Command::new(tar);
  unpack.arg("-xf").arg(&archive).arg("-C").arg(&folder).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
  quietly(&mut unpack);
  let output = unpack.output().map_err(|error| format!("could not unpack: {error}"))?;
  let _ = std::fs::remove_file(&archive);
  if !output.status.success() { return Err(format!("could not unpack: {}", String::from_utf8_lossy(&output.stderr))); }
  own_python(app).ok_or_else(|| "the downloaded package has no python in it".into())
}

#[tauri::command]
pub async fn notebook_python_download(app: AppHandle, on_progress: Channel<Progress>) -> Result<String, String> {
  tauri::async_runtime::spawn_blocking(move || download(&app, &on_progress).map(|path| path.to_string_lossy().into_owned())).await.map_err(|error| error.to_string())?
}

/// Runs a Python with arguments, sending each line it writes; fails with its last lines when it fails.
fn run_with_lines(python: &str, args: &[&str], folder: Option<&Path>, progress: &Channel<Progress>) -> Result<(), String> {
  let mut call = Command::new(python);
  call.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).env("PYTHONIOENCODING", "utf-8").env("PIP_DISABLE_PIP_VERSION_CHECK", "1");
  if let Some(folder) = folder { call.current_dir(folder); }
  quietly(&mut call);
  let mut child = call.spawn().map_err(|error| format!("could not start {python}: {error}"))?;
  // pip tells part of what it does on its error output: those lines are shown too, and the last ones explain a failure.
  let told = progress.clone();
  let stderr = child.stderr.take().map(|stream| std::thread::spawn(move || {
    let mut kept: Vec<String> = Vec::new();
    for line in BufReader::new(stream).lines().map_while(Result::ok) { let _ = told.send(Progress::Line { text: line.clone() }); kept.push(line); if kept.len() > 40 { kept.remove(0); } }
    kept.join("\n")
  }));
  if let Some(stdout) = child.stdout.take() {
    for line in BufReader::new(stdout).lines().map_while(Result::ok) { let _ = progress.send(Progress::Line { text: line }); }
  }
  let status = child.wait().map_err(|error| error.to_string())?;
  let errors = stderr.and_then(|handle| handle.join().ok()).unwrap_or_default();
  if status.success() { return Ok(()); }
  let tail: Vec<&str> = errors.lines().rev().take(12).collect();
  Err(tail.into_iter().rev().collect::<Vec<_>>().join("\n"))
}

/// A new environment `.venv` in a folder, made by the chosen Python; answers the python of the environment.
#[tauri::command]
pub async fn notebook_venv_create(app: AppHandle, python: String, folder: String, on_progress: Channel<Progress>) -> Result<String, String> {
  use tauri_plugin_fs::FsExt;
  if !app.fs_scope().is_allowed(&folder) { return Err("the folder is not open in TypeNova".into()); }
  if !crate::notebook::kernel::is_python(&python) { return Err("this is not a Python interpreter".into()); }
  tauri::async_runtime::spawn_blocking(move || {
    let environment = Path::new(&folder).join(".venv");
    if let Some(existing) = python_in(&environment) { return Ok(existing.to_string_lossy().into_owned()); }
    let _ = on_progress.send(Progress::Line { text: format!("python -m venv {}", environment.display()) });
    run_with_lines(&python, &["-m", "venv", &environment.to_string_lossy()], None, &on_progress)?;
    python_in(&environment).map(|path| path.to_string_lossy().into_owned()).ok_or_else(|| "the environment was made without a python in it".into())
  }).await.map_err(|error| error.to_string())?
}

/// Installs packages with pip of the chosen Python (an environment's own python installs into it).
#[tauri::command]
pub async fn notebook_pip_install(python: String, packages: Vec<String>, on_progress: Channel<Progress>) -> Result<(), String> {
  let packages: Vec<String> = packages.into_iter().map(|name| name.trim().to_string()).filter(|name| !name.is_empty()).collect();
  if packages.is_empty() { return Ok(()); }
  if packages.iter().any(|name| name.starts_with('-')) { return Err("a package name cannot start with -".into()); }
  if !crate::notebook::kernel::is_python(&python) { return Err("this is not a Python interpreter".into()); }
  tauri::async_runtime::spawn_blocking(move || {
    let mut args = vec!["-m", "pip", "install"];
    args.extend(packages.iter().map(String::as_str));
    run_with_lines(&python, &args, None, &on_progress)
  }).await.map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn an_environment_has_its_python_where_the_system_puts_it() {
    let root = std::env::temp_dir().join(format!("typenova-venv-{}", std::process::id()));
    let scripts = if cfg!(windows) { root.join(".venv").join("Scripts") } else { root.join(".venv").join("bin") };
    std::fs::create_dir_all(&scripts).unwrap();
    assert!(python_in(&root.join(".venv")).is_none());
    std::fs::write(scripts.join(if cfg!(windows) { "python.exe" } else { "python" }), b"").unwrap();
    assert!(python_in(&root.join(".venv")).is_some());
    let _ = std::fs::remove_dir_all(&root);
  }
}
