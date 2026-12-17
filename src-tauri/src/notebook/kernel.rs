//! A kernel of a notebook: a Python process running `runner.py`, which keeps the variables of the notebook between cells.
//! Requests go to its input as JSON lines; what it answers (output of cells, pictures, errors, the end of a cell) is sent
//! to the page as it comes. One kernel per notebook, ended with the notebook, the window or the program.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{ipc::Channel, AppHandle, Manager};

use crate::agent::command::{end_tree, quietly};

const RUNNER: &str = include_str!("runner.py");

struct Kernel { child: Child, input: ChildStdin, generation: u64 }

fn kernels() -> &'static Mutex<HashMap<String, Kernel>> {
  static ALL: OnceLock<Mutex<HashMap<String, Kernel>>> = OnceLock::new();
  ALL.get_or_init(Default::default)
}

static GENERATION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

/// The runner is written next to the data of TypeNova (once per version of it), as Python needs a file to run.
fn runner_file(app: &AppHandle) -> Result<std::path::PathBuf, String> {
  let folder = app.path().app_data_dir().map_err(|error| error.to_string())?.join("notebook");
  std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
  let path = folder.join(format!("runner-{}.py", env!("CARGO_PKG_VERSION")));
  if std::fs::read_to_string(&path).ok().as_deref() != Some(RUNNER) { std::fs::write(&path, RUNNER).map_err(|error| error.to_string())?; }
  Ok(path)
}

pub fn is_python(path: &str) -> bool {
  let name = Path::new(path).file_name().map(|name| name.to_string_lossy().to_lowercase()).unwrap_or_default();
  name.starts_with("python") && Path::new(path).is_file()
}

fn stop(id: &str) {
  let taken = kernels().lock().ok().and_then(|mut all| all.remove(id));
  if let Some(mut kernel) = taken { end_tree(&mut kernel.child); let _ = kernel.child.wait(); }
}

/// Starts (or starts again) the kernel `id` with a Python in a folder; its messages go to `on_message`.
#[tauri::command]
pub async fn notebook_kernel_start(app: AppHandle, id: String, python: String, folder: String, on_message: Channel<Value>) -> Result<(), String> {
  if !is_python(&python) { return Err("this is not a Python interpreter".into()); }
  let runner = runner_file(&app)?;
  tauri::async_runtime::spawn_blocking(move || {
    stop(&id);
    let mut call = Command::new(&python);
    call.arg("-u").arg(&runner).current_dir(&folder).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())
      .env("PYTHONIOENCODING", "utf-8").env("PYTHONUNBUFFERED", "1").env_remove("MPLBACKEND");
    quietly(&mut call);
    let mut child = call.spawn().map_err(|error| format!("could not start {python}: {error}"))?;
    let input = child.stdin.take().ok_or("no input")?;
    let output = child.stdout.take().ok_or("no output")?;
    let errors = child.stderr.take().ok_or("no error output")?;
    let generation = GENERATION.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    kernels().lock().map_err(|error| error.to_string())?.insert(id.clone(), Kernel { child, input, generation });
    let channel = Arc::new(on_message);
    // What the runner itself writes to its error output before it took the descriptors (an import that failed) is shown too.
    let told = channel.clone();
    std::thread::spawn(move || {
      for line in BufReader::new(errors).lines().map_while(Result::ok) { let _ = told.send(json!({ "t": "log", "text": line })); }
    });
    std::thread::spawn(move || {
      for line in BufReader::new(output).lines().map_while(Result::ok) {
        let message = serde_json::from_str::<Value>(&line).unwrap_or_else(|_| json!({ "t": "log", "text": line }));
        let _ = channel.send(message);
      }
      // The process ended: by a stop, a restart, or by itself (exit() in a cell, a crash). Only the kernel of this start is forgotten.
      let code = kernels().lock().ok().and_then(|mut all| {
        let ours = all.get(&id).map(|kernel| kernel.generation) == Some(generation);
        if ours { all.remove(&id).and_then(|mut kernel| kernel.child.wait().ok()).and_then(|status| status.code()) } else { None }
      });
      let _ = channel.send(json!({ "t": "exit", "code": code }));
    });
    Ok(())
  }).await.map_err(|error| error.to_string())?
}

fn send(id: &str, message: Value) -> Result<(), String> {
  let mut all = kernels().lock().map_err(|error| error.to_string())?;
  let kernel = all.get_mut(id).ok_or("the kernel is not running")?;
  writeln!(kernel.input, "{message}").and_then(|_| kernel.input.flush()).map_err(|error| format!("the kernel does not answer: {error}"))
}

#[tauri::command]
pub fn notebook_kernel_run(id: String, cell: u64, code: String) -> Result<(), String> { send(&id, json!({ "t": "run", "id": cell, "code": code })) }

#[tauri::command]
pub fn notebook_kernel_interrupt(id: String) -> Result<(), String> { send(&id, json!({ "t": "interrupt" })) }

#[tauri::command]
pub async fn notebook_kernel_stop(id: String) -> Result<(), String> {
  tauri::async_runtime::spawn_blocking(move || stop(&id)).await.map_err(|error| error.to_string())
}

/// Every kernel ends with the program.
pub fn stop_all() {
  let ids: Vec<String> = kernels().lock().map(|all| all.keys().cloned().collect()).unwrap_or_default();
  for id in ids { stop(&id); }
}
