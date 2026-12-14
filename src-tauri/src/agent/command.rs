//! Commands the agent runs in the folder of its session: one shell for each, its output as it comes, an end for those that take too long, and commands that stay
//! (a server) whose output can be read later. The window asks the person before it calls anything here.

use super::{blocking, root_of, shown};
use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::ipc::Channel;

/// What is kept of the output: its beginning and its end.
const KEEP_HEAD: usize = 12_000;
const KEEP_TAIL: usize = 28_000;
const MAX_SECONDS: u64 = 1800;
const MAX_RUNNING: usize = 32;

#[derive(Default)]
struct Output {
  head: Vec<u8>,
  tail: Vec<u8>,
  dropped: usize,
}

impl Output {
  fn add(&mut self, bytes: &[u8]) {
    let room = KEEP_HEAD.saturating_sub(self.head.len()).min(bytes.len());
    self.head.extend_from_slice(&bytes[..room]);
    self.tail.extend_from_slice(&bytes[room..]);
    if self.tail.len() > KEEP_TAIL * 2 {
      let cut = self.tail.len() - KEEP_TAIL;
      self.tail.drain(..cut);
      self.dropped += cut;
    }
  }

  fn text(&self) -> String {
    let more = self.tail.len().saturating_sub(KEEP_TAIL);
    let dropped = self.dropped + more;
    // Read as one text when nothing is missing: a character may lie across the two parts.
    if dropped == 0 { return String::from_utf8_lossy(&[self.head.as_slice(), self.tail.as_slice()].concat()).into_owned(); }
    format!("{}\n… [{dropped} bytes left out] …\n{}", String::from_utf8_lossy(&self.head), String::from_utf8_lossy(&self.tail[more..]))
  }
}

struct Running {
  child: Child,
  output: Arc<Mutex<Output>>,
  code: Option<i32>,
  stopped: bool,
}

type All = Mutex<HashMap<String, Arc<Mutex<Running>>>>;
type Tell = Arc<dyn Fn(String) + Send + Sync>;

fn all() -> &'static All {
  static ALL: OnceLock<All> = OnceLock::new();
  ALL.get_or_init(Default::default)
}
fn find(id: &str) -> Option<Arc<Mutex<Running>>> { all().lock().ok()?.get(id).cloned() }
fn forget(id: &str) { if let Ok(mut all) = all().lock() { all.remove(id); } }

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Shell {
  pub kind: String,
  pub path: String,
}

/// The shell commands are written for: bash where there is one (Git for Windows brings it), else PowerShell.
pub fn shell() -> Shell {
  static FOUND: OnceLock<Shell> = OnceLock::new();
  FOUND.get_or_init(|| {
    let shells = crate::terminal::known_shells();
    let pick = |id: &str| shells.iter().find(|(known, _)| known == id).map(|(_, path)| path.clone());
    if let Some(path) = pick(if cfg!(windows) { "gitbash" } else { "bash" }) { return Shell { kind: "bash".into(), path }; }
    if cfg!(windows) { return Shell { kind: "powershell".into(), path: pick("pwsh").or_else(|| pick("powershell")).unwrap_or_else(|| "powershell.exe".into()) }; }
    Shell { kind: "sh".into(), path: "/bin/sh".into() }
  }).clone()
}

/// Without a window of its own, and in a group of its own, so that what it starts can be ended with it.
pub fn quietly(call: &mut Command) {
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    call.creation_flags(0x0800_0000);
  }
  #[cfg(unix)]
  {
    use std::os::unix::process::CommandExt;
    call.process_group(0);
  }
}

pub fn prepared(shell: &Shell, root: &Path, command: &str) -> Command {
  let mut call = Command::new(&shell.path);
  if shell.kind == "powershell" {
    use base64::Engine;
    // Given as one encoded argument, so that no quote in it is read by anything else on the way.
    let script = format!("$ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; {command}\nif ($LASTEXITCODE) {{ exit $LASTEXITCODE }}");
    let bytes: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    call.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", &base64::engine::general_purpose::STANDARD.encode(bytes)]);
  } else {
    call.args(["-c", command]);
  }
  call.current_dir(shown(root)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
  // Nobody is there to answer a question or to turn a page.
  for (name, value) in [("GIT_TERMINAL_PROMPT", "0"), ("GIT_PAGER", "cat"), ("PAGER", "cat"), ("NO_COLOR", "1"), ("TERM", "dumb"), ("PYTHONIOENCODING", "utf-8"), ("GIT_EDITOR", "true")] { call.env(name, value); }
  quietly(&mut call);
  call
}

/// Ends a program with everything it has started.
pub fn end_tree(child: &mut Child) {
  let id = child.id();
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    let _ = Command::new("taskkill").args(["/PID", &id.to_string(), "/T", "/F"]).creation_flags(0x0800_0000).stdout(Stdio::null()).stderr(Stdio::null()).status();
  }
  #[cfg(unix)]
  {
    let _ = Command::new("kill").args(["-9", "--", &format!("-{id}")]).stdout(Stdio::null()).stderr(Stdio::null()).status();
  }
  let _ = child.kill();
}

fn end(running: &mut Running) {
  running.stopped = true;
  end_tree(&mut running.child);
}

fn listen(mut from: impl Read + Send + 'static, output: Arc<Mutex<Output>>, tell: Tell) -> std::thread::JoinHandle<()> {
  std::thread::spawn(move || {
    let mut buffer = [0u8; 8192];
    while let Ok(count) = from.read(&mut buffer) {
      if count == 0 { break; }
      if let Ok(mut output) = output.lock() { output.add(&buffer[..count]); }
      tell(String::from_utf8_lossy(&buffer[..count]).into_owned());
    }
  })
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CommandResult {
  pub output: String,
  /// None while it runs, or when it was ended from outside.
  pub code: Option<i32>,
  pub running: bool,
  pub timed_out: bool,
  pub stopped: bool,
}

fn state(running: &Mutex<Running>, timed_out: bool) -> Result<CommandResult, String> {
  let mut running = running.lock().map_err(|_| "The command was lost.".to_string())?;
  if running.code.is_none() {
    if let Ok(Some(status)) = running.child.try_wait() { running.code = Some(status.code().unwrap_or(-1)); }
  }
  let output = running.output.lock().map(|output| output.text()).unwrap_or_default();
  Ok(CommandResult { output, code: running.code, running: running.code.is_none() && !running.stopped, timed_out, stopped: running.stopped })
}

fn stop(running: &Mutex<Running>) { if let Ok(mut running) = running.lock() { end(&mut running); } }

struct Task {
  id: String,
  root: String,
  command: String,
  seconds: u64,
  background: bool,
}

/// Waits until a command has ended or its time is over; true in the second case.
fn over_time(running: &Mutex<Running>, deadline: Instant) -> Result<bool, String> {
  while state(running, false)?.running {
    if Instant::now() >= deadline { return Ok(true); }
    std::thread::sleep(Duration::from_millis(40));
  }
  Ok(false)
}

fn run(task: Task, tell: Tell) -> Result<CommandResult, String> {
  let root = root_of(&task.root)?;
  if all().lock().map(|running| running.len() >= MAX_RUNNING).unwrap_or(true) { return Err("Too many commands are running. Stop one first.".into()); }
  let mut child = prepared(&shell(), &root, &task.command).spawn().map_err(|error| format!("The shell could not be started: {error}"))?;
  let output = Arc::new(Mutex::new(Output::default()));
  let listeners = [child.stdout.take().map(|pipe| listen(pipe, output.clone(), tell.clone())), child.stderr.take().map(|pipe| listen(pipe, output.clone(), tell))];
  let running = Arc::new(Mutex::new(Running { child, output, code: None, stopped: false }));
  if let Ok(mut all) = all().lock() { all.insert(task.id.clone(), running.clone()); }
  // A command that is to stay is given a moment, so that one that fails at once is told of.
  let seconds = if task.background { 2 } else { task.seconds.clamp(1, MAX_SECONDS) };
  let late = over_time(&running, Instant::now() + Duration::from_secs(seconds))?;
  if late && task.background { return state(&running, false); }
  if late { stop(&running); }
  // What was printed last is still on its way; a child that lives on may hold the pipe open, so this is not waited for forever.
  let last = Instant::now() + Duration::from_millis(600);
  while listeners.iter().flatten().any(|thread| !thread.is_finished()) && Instant::now() < last { std::thread::sleep(Duration::from_millis(10)); }
  let result = state(&running, late);
  forget(&task.id);
  result
}

#[tauri::command]
pub async fn agent_run(id: String, root: String, command: String, seconds: u64, background: bool, on_output: Channel<String>) -> Result<CommandResult, String> {
  blocking(move || run(Task { id, root, command, seconds, background }, Arc::new(move |text| { let _ = on_output.send(text); }))).await
}

/// What a command that stays has printed so far.
#[tauri::command]
pub async fn agent_run_output(id: String) -> Result<CommandResult, String> {
  blocking(move || {
    let running = find(&id).ok_or("There is no such command any more.")?;
    let result = state(&running, false)?;
    if !result.running { forget(&id); }
    Ok(result)
  }).await
}

#[tauri::command]
pub async fn agent_run_stop(id: String) -> Result<(), String> {
  blocking(move || { if let Some(running) = find(&id) { stop(&running); } Ok(()) }).await
}

#[tauri::command]
pub async fn agent_shell() -> Result<Shell, String> { blocking(|| Ok(shell())).await }

/// The program is closing: nothing the agent started is left behind.
pub fn end_all() {
  let left: Vec<_> = all().lock().map(|mut all| all.drain().map(|(_, running)| running).collect()).unwrap_or_default();
  for running in left { stop(&running); }
  super::mcp::end_all();
}

#[cfg(test)]
mod tests {
  use super::super::test_support::Folder;
  use super::*;

  fn go(folder: &Folder, id: &str, command: &str, seconds: u64, background: bool) -> CommandResult {
    run(Task { id: id.into(), root: folder.path(), command: command.into(), seconds, background }, Arc::new(|_| {})).unwrap()
  }

  #[test]
  fn a_command_runs_in_the_folder_and_tells_its_end() {
    let folder = Folder::new("run");
    folder.write("here.txt", "x");
    let result = go(&folder, "t-run", "ls; echo 'a \"quoted\" zażółć'; exit 3", 30, false);
    assert!(result.output.contains("here.txt") && result.output.contains("a \"quoted\" zażółć"), "{}", result.output);
    assert_eq!((result.code, result.running, result.timed_out), (Some(3), false, false));
    assert!(find("t-run").is_none());
  }

  #[test]
  fn a_command_that_takes_too_long_is_ended() {
    let folder = Folder::new("slow");
    let started = Instant::now();
    let result = go(&folder, "t-slow", "echo begun; sleep 60", 3, false);
    assert!(result.timed_out && started.elapsed() < Duration::from_secs(25));
    assert!(result.output.contains("begun"));
  }

  #[test]
  fn a_command_that_stays_is_read_and_stopped() {
    let folder = Folder::new("stay");
    let first = go(&folder, "t-stay", "echo ready; sleep 60", 0, true);
    assert!(first.running && first.output.contains("ready"), "{first:?}");
    let running = find("t-stay").unwrap();
    stop(&running);
    std::thread::sleep(Duration::from_millis(300));
    assert!(!state(&running, false).unwrap().running);
    forget("t-stay");
  }

  #[test]
  fn a_long_output_keeps_its_beginning_and_its_end() {
    let mut output = Output::default();
    output.add(b"first ");
    for _ in 0..100 { output.add(&[b'x'; 1000]); }
    output.add(b" last");
    let text = output.text();
    assert!(text.starts_with("first x") && text.ends_with("x last") && text.contains("bytes left out"));
    assert!(text.len() < KEEP_HEAD + KEEP_TAIL + 100);
  }
}
