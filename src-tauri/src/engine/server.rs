//! The running engine: one llama-server with one model, on a free port of 127.0.0.1 only. It is started when a model is loaded (by the person
//! or by the first request to it), started again when another model or other settings are wanted, and stopped when the program closes or when
//! nobody has asked it for a while, so that it does not hold the memory for nothing.

use serde::Serialize;
use std::{collections::VecDeque, io::{BufRead, BufReader, Read}, net::TcpListener, path::Path, process::{Child, Command, Stdio},
  sync::{atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering}, Arc, Mutex}, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};

use super::hub::ModelSettings;
use crate::agent::command::{end_tree, quietly};

/// A model nobody asked for this long is let go.
const IDLE_SECS: u64 = 15 * 60;
/// A big model on a slow disk takes long to load.
const LOAD_SECS: u64 = 15 * 60;

struct Running { id: String, settings: ModelSettings, child: Child, port: u16, ready: bool, log: Arc<Mutex<VecDeque<String>>> }

static RUNNING: Mutex<Option<Running>> = Mutex::new(None);
/// One start at a time: two requests for a model must not start two servers.
static STARTING: Mutex<()> = Mutex::new(());
static LAST_USED: AtomicU64 = AtomicU64::new(0);
static BUSY: AtomicUsize = AtomicUsize::new(0);

fn now() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|time| time.as_secs()).unwrap_or(0) }

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Loaded { pub id: String, pub ready: bool }

pub fn loaded() -> Option<Loaded> {
  let mut running = RUNNING.lock().ok()?;
  let alive = running.as_mut().is_some_and(|running| matches!(running.child.try_wait(), Ok(None)));
  if !alive { *running = None; }
  running.as_ref().map(|running| Loaded { id: running.id.clone(), ready: running.ready })
}

/// The arguments of llama-server for a model. The web page of llama-server is off: only the agent talks to it.
pub fn arguments(model: &Path, port: u16, alias: &str, settings: &ModelSettings) -> Vec<String> {
  let mut args: Vec<String> = vec!["-m".into(), model.to_string_lossy().into_owned(), "--host".into(), "127.0.0.1".into(), "--port".into(), port.to_string(), "--no-webui".into(), "-a".into(), alias.into(), "-c".into(), settings.context.to_string()];
  if let Some(layers) = settings.gpu_layers { args.extend(["-ngl".into(), layers.to_string()]); }
  if let Some(threads) = settings.threads { args.extend(["-t".into(), threads.to_string()]); }
  args
}

fn free_port() -> Result<u16, String> {
  let listener = TcpListener::bind("127.0.0.1:0").map_err(|error| error.to_string())?;
  Ok(listener.local_addr().map_err(|error| error.to_string())?.port())
}

/// The program that is started: llama-server, or for the end-to-end tests (a debug build) the command of `TYPENOVA_E2E_LLAMA_COMMAND` (a JSON list) in its place.
fn command(server: &Path) -> Command {
  #[cfg(debug_assertions)]
  if let Some(list) = std::env::var("TYPENOVA_E2E_LLAMA_COMMAND").ok().and_then(|text| serde_json::from_str::<Vec<String>>(&text).ok()).filter(|list| !list.is_empty()) {
    let mut call = Command::new(&list[0]);
    call.args(&list[1..]);
    return call;
  }
  Command::new(server)
}

/// Keeps the last lines the server wrote, to tell why it stopped.
fn keep_lines(from: impl Read + Send + 'static, log: Arc<Mutex<VecDeque<String>>>) {
  std::thread::spawn(move || for line in BufReader::new(from).lines().map_while(Result::ok) {
    if let Ok(mut log) = log.lock() { log.push_back(line); if log.len() > 30 { log.pop_front(); } }
  });
}

fn why_stopped(log: &Mutex<VecDeque<String>>) -> String {
  let lines: Vec<String> = log.lock().map(|log| log.iter().rev().take(6).cloned().collect()).unwrap_or_default();
  lines.into_iter().rev().collect::<Vec<_>>().join("\n")
}

fn start(server: &Path, model: &Path, id: &str, settings: &ModelSettings) -> Result<(), String> {
  let port = free_port()?;
  let alias = Path::new(id).file_stem().map(|stem| stem.to_string_lossy().into_owned()).unwrap_or_else(|| "model".into());
  let mut call = command(server);
  call.args(arguments(model, port, &alias, settings)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
  if let Some(folder) = server.parent() { call.current_dir(folder); }
  quietly(&mut call);
  let mut child = call.spawn().map_err(|error| format!("llama-server could not be started: {error}"))?;
  let log = Arc::new(Mutex::new(VecDeque::new()));
  if let Some(out) = child.stdout.take() { keep_lines(out, log.clone()); }
  if let Some(err) = child.stderr.take() { keep_lines(err, log.clone()); }
  *RUNNING.lock().map_err(|error| error.to_string())? = Some(Running { id: id.into(), settings: settings.clone(), child, port, ready: false, log });
  Ok(())
}

fn healthy(port: u16) -> bool {
  let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(2)).build();
  matches!(agent.get(&format!("http://127.0.0.1:{port}/health")).call(), Ok(answer) if answer.status() == 200)
}

/// Waits until the model is loaded; fails with the last words of the server when it stops. A cancelled wait leaves the loading go on for the next request.
fn wait_ready(cancel: &AtomicBool) -> Result<u16, String> {
  let began = Instant::now();
  loop {
    let port = {
      let mut running = RUNNING.lock().map_err(|error| error.to_string())?;
      let Some(server) = running.as_mut() else { return Err("the engine was stopped".into()) };
      if let Ok(Some(status)) = server.child.try_wait() {
        let why = why_stopped(&server.log);
        *running = None;
        return Err(format!("llama-server stopped ({status}): {why}"));
      }
      server.port
    };
    if healthy(port) {
      if let Some(server) = RUNNING.lock().map_err(|error| error.to_string())?.as_mut() { server.ready = true; }
      return Ok(port);
    }
    if cancel.load(Ordering::Relaxed) { return Err("cancelled".into()); }
    if began.elapsed() > Duration::from_secs(LOAD_SECS) { stop(); return Err("the model did not load in time".into()); }
    std::thread::sleep(Duration::from_millis(250));
  }
}

/// The address of the server with this model and these settings, started (or started again) when needed.
pub fn ensure(server: &Path, model: &Path, id: &str, settings: &ModelSettings, cancel: &AtomicBool) -> Result<String, String> {
  let _one = STARTING.lock().map_err(|error| error.to_string())?;
  LAST_USED.store(now(), Ordering::Relaxed);
  watch_idle();
  let same = RUNNING.lock().map_err(|error| error.to_string())?.as_mut().is_some_and(|running| running.id == id && running.settings == *settings && matches!(running.child.try_wait(), Ok(None)));
  if !same {
    stop();
    start(server, model, id, settings)?;
  }
  let port = wait_ready(cancel)?;
  LAST_USED.store(now(), Ordering::Relaxed);
  Ok(format!("http://127.0.0.1:{port}/v1"))
}

/// Marks a request as going on, so that the model is not let go in the middle of an answer.
pub struct Use;
impl Use { pub fn begin() -> Use { BUSY.fetch_add(1, Ordering::SeqCst); Use } }
impl Drop for Use { fn drop(&mut self) { BUSY.fetch_sub(1, Ordering::SeqCst); LAST_USED.store(now(), Ordering::Relaxed); } }

pub fn stop() {
  let taken = RUNNING.lock().ok().and_then(|mut running| running.take());
  if let Some(mut running) = taken { end_tree(&mut running.child); let _ = running.child.wait(); }
}

/// Lets the model go when nobody asked for it for a while (one watcher for the whole session).
fn watch_idle() {
  static WATCHING: AtomicBool = AtomicBool::new(false);
  if WATCHING.swap(true, Ordering::SeqCst) { return; }
  std::thread::spawn(|| loop {
    std::thread::sleep(Duration::from_secs(30));
    let idle = now().saturating_sub(LAST_USED.load(Ordering::Relaxed)) > IDLE_SECS;
    if idle && BUSY.load(Ordering::SeqCst) == 0 && STARTING.try_lock().is_ok() && loaded().is_some() { stop(); }
  });
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_settings_of_a_model_become_its_arguments() {
    let model = Path::new("C:/data/models/o/r/m.gguf");
    let auto = arguments(model, 4321, "m", &ModelSettings::default());
    assert_eq!(auto.join(" "), "-m C:/data/models/o/r/m.gguf --host 127.0.0.1 --port 4321 --no-webui -a m -c 16384");
    let own = arguments(model, 4321, "m", &ModelSettings { context: 8192, gpu_layers: Some(0), threads: Some(6) });
    assert!(own.join(" ").ends_with("-c 8192 -ngl 0 -t 6"));
  }
}
