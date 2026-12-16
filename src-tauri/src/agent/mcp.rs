//! Servers that give the agent more tools (the Model Context Protocol): programs on this computer that are spoken to line by line over their input and output, and services on the web
//! that are spoken to over HTTP. The window starts only what the person has switched on; what a server is set up with stays here and in its file.

use super::{blocking, root_of, shown};
use crate::ai::agent as http_agent;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

const PROTOCOL: &str = "2025-06-18";
const START_SECS: u64 = 60;
const MAX_CALL_SECS: u64 = 600;
const MAX_ANSWER: u64 = 20 * 1024 * 1024;

/// How a server is set up, as `.mcp.json` has it.
#[derive(Deserialize, Serialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct ServerSetup {
  #[serde(rename = "type")]
  pub kind: Option<String>,
  pub command: Option<String>,
  pub args: Vec<String>,
  pub env: BTreeMap<String, String>,
  pub url: Option<String>,
  pub headers: BTreeMap<String, String>,
}

/// What the window is told of a server: enough to recognise it, without the values of its variables and headers, which may be secrets.
#[derive(Serialize, Debug, PartialEq)]
pub struct ServerShown {
  pub name: String,
  /// "project" or "user".
  pub source: String,
  pub what: String,
  /// Another one when anything in the setup changed, so that what was allowed before is asked about again.
  pub stamp: String,
}

fn stamp(setup: &ServerSetup) -> String {
  use sha2::{Digest, Sha256};
  Sha256::digest(serde_json::to_vec(setup).unwrap_or_default()).iter().take(12).map(|byte| format!("{byte:02x}")).collect()
}

fn servers_in(value: &Value) -> Vec<(String, ServerSetup)> {
  value.as_object().map(|map| map.iter().filter_map(|(name, setup)| Some((name.clone(), serde_json::from_value(setup.clone()).ok()?))).collect()).unwrap_or_default()
}

fn json_of(path: &Path) -> Value { std::fs::read_to_string(path).ok().and_then(|text| serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()).unwrap_or(Value::Null) }

fn same_folder(a: &str, b: &Path) -> bool {
  let plain = |text: &str| text.replace('\\', "/").trim_end_matches('/').to_lowercase();
  plain(a) == plain(&shown(b))
}

/// The servers of the project (`.mcp.json`) and of the person (`.claude.json` in the home folder: for all projects, and for this one). Of two with one name the person's own wins.
fn servers(root: &Path, home: &Path) -> Vec<(String, String, ServerSetup)> {
  let own = json_of(&home.join(".claude.json"));
  let mut found: Vec<(String, String, ServerSetup)> = Vec::new();
  let mut add = |source: &str, list: Vec<(String, ServerSetup)>| {
    for (name, setup) in list { if !found.iter().any(|(_, known, _)| *known == name) && (setup.command.is_some() || setup.url.is_some()) { found.push((source.into(), name, setup)); } }
  };
  if let Some(projects) = own["projects"].as_object() {
    for (folder, project) in projects { if same_folder(folder, root) { add("user", servers_in(&project["mcpServers"])); } }
  }
  add("user", servers_in(&own["mcpServers"]));
  add("project", servers_in(&json_of(&root.join(".mcp.json"))["mcpServers"]));
  // Those of a project kept outside of the repository are in the data of the program.
  if let Some(kept) = super::kit::view(root).and_then(|view| view.stealth) { add("project", servers_in(&json_of(&kept.join(".mcp.json"))["mcpServers"])); }
  found
}

fn what(setup: &ServerSetup) -> String {
  setup.url.clone().map(|url| url.split('?').next().unwrap_or_default().to_string()).unwrap_or_else(|| std::iter::once(setup.command.clone().unwrap_or_default()).chain(setup.args.iter().cloned()).collect::<Vec<_>>().join(" "))
}

/// `${NAME}` and `${NAME:-else}` are taken from the environment.
fn filled(text: &str) -> String {
  let mut out = String::new();
  let mut rest = text;
  while let Some(at) = rest.find("${") {
    let Some(end) = rest[at..].find('}') else { break };
    let inner = &rest[at + 2..at + end];
    let (name, other) = inner.split_once(":-").unwrap_or((inner, ""));
    out.push_str(&rest[..at]);
    out.push_str(&std::env::var(name).unwrap_or_else(|_| other.to_string()));
    rest = &rest[at + end + 1..];
  }
  out + rest
}

// ---- Speaking to a server

struct Local { child: Child, input: ChildStdin, lines: Receiver<String>, errors: Arc<Mutex<String>> }
struct Remote { url: String, headers: BTreeMap<String, String>, session: Option<String> }
enum Line { Local(Box<Local>), Remote(Remote) }
struct Server { line: Line, next: u64 }

type All = Mutex<HashMap<String, Arc<Mutex<Server>>>>;
fn all() -> &'static All { static ALL: OnceLock<All> = OnceLock::new(); ALL.get_or_init(Default::default) }

fn start_local(root: &Path, setup: &ServerSetup) -> Result<Local, String> {
  let name = filled(setup.command.as_deref().unwrap_or_default());
  // `npx` and the like are scripts on Windows: they are started by the whole name of their file.
  let program: PathBuf = if Path::new(&name).components().count() > 1 { root.join(&name) } else { crate::terminal::program_in_path(&name).ok_or_else(|| format!("{name} was not found on this computer."))? };
  let mut command = Command::new(program);
  command.args(setup.args.iter().map(|arg| filled(arg))).envs(setup.env.iter().map(|(name, value)| (name, filled(value)))).current_dir(shown(root)).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
  super::command::quietly(&mut command);
  let mut child = command.spawn().map_err(|error| format!("{name} could not be started: {error}"))?;
  let (input, output, problems) = (child.stdin.take().ok_or("no input")?, child.stdout.take().ok_or("no output")?, child.stderr.take().ok_or("no errors")?);
  let (send, lines) = channel();
  std::thread::spawn(move || for line in BufReader::new(output).lines().map_while(Result::ok) { if send.send(line).is_err() { break; } });
  let errors = Arc::new(Mutex::new(String::new()));
  let kept = errors.clone();
  // Read to the end, so that a server that writes much there does not stand still; only the last of it is kept.
  std::thread::spawn(move || for line in BufReader::new(problems).lines().map_while(Result::ok) {
    if let Ok(mut kept) = kept.lock() { kept.push_str(&line); kept.push('\n'); if kept.len() > 4000 { let cut = kept.char_indices().map(|(at, _)| at).find(|at| kept.len() - at <= 2000).unwrap_or(0); kept.drain(..cut); } }
  });
  Ok(Local { child, input, lines, errors })
}

fn result_of(message: &Value, id: u64) -> Option<Result<Value, String>> {
  if message["id"] != json!(id) || (message.get("result").is_none() && message.get("error").is_none()) { return None; }
  Some(match message.get("error") { Some(error) => Err(error["message"].as_str().unwrap_or("The server refused.").to_string()), None => Ok(message["result"].clone()) })
}

impl Local {
  fn write(&mut self, message: &Value) -> Result<(), String> {
    writeln!(self.input, "{message}").and_then(|_| self.input.flush()).map_err(|_| self.gone())
  }
  fn gone(&self) -> String {
    let said = self.errors.lock().map(|text| text.trim().to_string()).unwrap_or_default();
    format!("The server has ended.{}", if said.is_empty() { String::new() } else { format!(" It said: {said}") })
  }
  fn ask(&mut self, message: &Value, id: u64, until: Instant) -> Result<Value, String> {
    self.write(message)?;
    loop {
      let line = match self.lines.recv_timeout(until.saturating_duration_since(Instant::now())) {
        Ok(line) => line,
        Err(RecvTimeoutError::Timeout) => return Err("The server did not answer in time.".into()),
        Err(RecvTimeoutError::Disconnected) => { std::thread::sleep(Duration::from_millis(100)); return Err(self.gone()); }
      };
      let Ok(said) = serde_json::from_str::<Value>(&line) else { continue };
      if let Some(result) = result_of(&said, id) { return result; }
      // The server asks something itself: nothing of that kind was offered to it, so it is told so and does not wait.
      if said.get("method").is_some() && said.get("id").is_some() {
        let answer = if said["method"] == "ping" { json!({ "jsonrpc": "2.0", "id": said["id"], "result": {} }) } else { json!({ "jsonrpc": "2.0", "id": said["id"], "error": { "code": -32601, "message": "not supported" } }) };
        self.write(&answer)?;
      }
    }
  }
}

impl Remote {
  fn ask(&mut self, message: &Value, id: Option<u64>, seconds: u64) -> Result<Value, String> {
    let mut call = http_agent(20, seconds).post(&self.url).set("content-type", "application/json").set("accept", "application/json, text/event-stream").set("mcp-protocol-version", PROTOCOL);
    for (name, value) in &self.headers { call = call.set(name, value); }
    if let Some(session) = &self.session { call = call.set("mcp-session-id", session); }
    let response = call.send_string(&message.to_string()).map_err(|error| match error {
      ureq::Error::Status(401 | 403, _) => "The server wants a sign-in. Put its key in the headers of its setup.".to_string(),
      ureq::Error::Status(code, response) => format!("The server answered {code}: {}", response.into_string().unwrap_or_default().chars().take(300).collect::<String>()),
      ureq::Error::Transport(error) => error.to_string(),
    })?;
    if let Some(session) = response.header("mcp-session-id") { self.session = Some(session.to_string()); }
    let Some(id) = id else { return Ok(Value::Null) };
    let stream = response.header("content-type").unwrap_or_default().starts_with("text/event-stream");
    let body = BufReader::new(response.into_reader().take(MAX_ANSWER));
    if !stream { return serde_json::from_reader::<_, Value>(body).ok().and_then(|message| result_of(&message, id)).unwrap_or_else(|| Err("The answer of the server could not be read.".into())); }
    for line in body.lines().map_while(Result::ok) {
      let Some(result) = crate::ai::sse_data(&line).and_then(|data| serde_json::from_str::<Value>(data).ok()).and_then(|message| result_of(&message, id)) else { continue };
      return result;
    }
    Err("The server ended the answer too early.".into())
  }
}

impl Server {
  fn ask(&mut self, method: &str, params: Value, seconds: u64) -> Result<Value, String> {
    self.next += 1;
    let id = self.next;
    let message = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
    match &mut self.line { Line::Local(local) => local.ask(&message, id, Instant::now() + Duration::from_secs(seconds)), Line::Remote(remote) => remote.ask(&message, Some(id), seconds) }
  }
  fn tell(&mut self, method: &str) -> Result<(), String> {
    let message = json!({ "jsonrpc": "2.0", "method": method });
    match &mut self.line { Line::Local(local) => local.write(&message), Line::Remote(remote) => remote.ask(&message, None, 20).map(|_| ()) }
  }
}

impl Drop for Server {
  fn drop(&mut self) { if let Line::Local(local) = &mut self.line { super::command::end_tree(&mut local.child); } }
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ToolShown { pub name: String, pub description: String, pub input_schema: Value, pub read_only: bool }

/// Greets a server and asks for its tools, page by page.
fn greet(server: &mut Server) -> Result<Vec<ToolShown>, String> {
  server.ask("initialize", json!({ "protocolVersion": PROTOCOL, "capabilities": {}, "clientInfo": { "name": "TypeNova", "version": env!("CARGO_PKG_VERSION") } }), START_SECS)?;
  server.tell("notifications/initialized")?;
  let mut tools = Vec::new();
  let mut params = json!({});
  for _ in 0..20 {
    let page = server.ask("tools/list", params, START_SECS)?;
    for tool in page["tools"].as_array().into_iter().flatten() {
      let Some(name) = tool["name"].as_str() else { continue };
      tools.push(ToolShown { name: name.into(), description: tool["description"].as_str().unwrap_or_default().into(), input_schema: tool["inputSchema"].clone(), read_only: tool["annotations"]["readOnlyHint"] == json!(true) });
    }
    match page["nextCursor"].as_str() { Some(next) => params = json!({ "cursor": next }), None => break }
  }
  Ok(tools)
}

fn key(root: &Path, name: &str) -> String { format!("{}\n{name}", shown(root).to_lowercase()) }

/// `place` is the folder whose setup counts; the server works in `root`, which is another one for a session in a copy of the repository.
fn begin(root: &Path, place: &Path, home: &Path, name: &str, wanted: &str) -> Result<(Arc<Mutex<Server>>, Vec<ToolShown>), String> {
  let (_, _, setup) = servers(place, home).into_iter().find(|(_, known, _)| known == name).ok_or("There is no such server any more.")?;
  // The person agreed to this setup and to no other.
  if stamp(&setup) != wanted { return Err("The setup of the server has changed. Switch it on again.".into()); }
  let line = match &setup.url {
    Some(url) => {
      let url = filled(url);
      if !url.starts_with("https://") && !url.starts_with("http://localhost") && !url.starts_with("http://127.0.0.1") { return Err("The address of a server must begin with https://.".into()); }
      if setup.kind.as_deref() == Some("sse") { return Err("Servers of the old kind (sse) are not supported.".into()); }
      Line::Remote(Remote { url, headers: setup.headers.iter().map(|(name, value)| (name.clone(), filled(value))).collect(), session: None })
    }
    None => Line::Local(Box::new(start_local(root, &setup)?)),
  };
  let mut server = Server { line, next: 0 };
  let tools = greet(&mut server)?;
  let server = Arc::new(Mutex::new(server));
  if let Ok(mut all) = all().lock() { all.insert(key(root, name), server.clone()); }
  Ok((server, tools))
}

struct Call { place: PathBuf, name: String, stamp: String, tool: String, input: Value, seconds: u64 }

fn call(root: &Path, home: &Path, request: &Call) -> Result<Value, String> {
  let key = key(root, &request.name);
  let running = all().lock().ok().and_then(|all| all.get(&key).cloned());
  let server = match running { Some(server) => server, None => begin(root, &request.place, home, &request.name, &request.stamp)?.0 };
  let result = server.lock().map_err(|_| "The server was lost.".to_string())?.ask("tools/call", json!({ "name": request.tool, "arguments": request.input }), request.seconds.clamp(1, MAX_CALL_SECS));
  // One that has ended or hangs is begun anew the next time.
  if result.as_ref().is_err_and(|error| error.starts_with("The server has ended") || error.starts_with("The server did not answer")) { if let Ok(mut all) = all().lock() { all.remove(&key); } }
  result
}

#[tauri::command]
pub async fn agent_servers(root: String) -> Result<Vec<ServerShown>, String> {
  blocking(move || Ok(servers(&root_of(&root)?, &super::context::home()).into_iter().map(|(source, name, setup)| ServerShown { what: what(&setup), stamp: stamp(&setup), name, source }).collect())).await
}

#[tauri::command]
pub async fn agent_server_start(root: String, place: String, name: String, stamp: String) -> Result<Vec<ToolShown>, String> {
  blocking(move || begin(&root_of(&root)?, &root_of(&place)?, &super::context::home(), &name, &stamp).map(|(_, tools)| tools)).await
}

#[tauri::command]
pub async fn agent_server_call(root: String, place: String, name: String, stamp: String, tool: String, input: Value, seconds: u64) -> Result<Value, String> {
  blocking(move || call(&root_of(&root)?, &super::context::home(), &Call { place: root_of(&place)?, name, stamp, tool, input, seconds })).await
}

#[tauri::command]
pub async fn agent_server_stop(root: String, name: String) -> Result<(), String> {
  blocking(move || { let key = key(&root_of(&root)?, &name); drop(all().lock().ok().and_then(|mut all| all.remove(&key))); Ok(()) }).await
}

/// Puts a server in the `.mcp.json` of the project, where other programs find it too (in the data of the program for a project kept outside of the repository). What else is in the file stays.
fn add(root: &Path, name: &str, setup: &ServerSetup) -> Result<(), String> {
  if name.is_empty() || name.len() > 40 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') { return Err("A name has letters, digits, - and _ only.".into()); }
  let file = super::kit::redirect(root, &root.join(".mcp.json")).unwrap_or_else(|| root.join(".mcp.json"));
  let mut config = if file.exists() { json_of(&file) } else { json!({}) };
  if !config.is_object() { return Err(".mcp.json could not be read, so it was not changed.".into()); }
  let mut entry = json!({});
  if let Some(url) = &setup.url { entry["type"] = json!("http"); entry["url"] = json!(url); } else { entry["command"] = json!(setup.command); entry["args"] = json!(setup.args); }
  if !setup.env.is_empty() { entry["env"] = json!(setup.env); }
  if !setup.headers.is_empty() { entry["headers"] = json!(setup.headers); }
  if !config["mcpServers"].is_object() { config["mcpServers"] = json!({}); }
  config["mcpServers"][name] = entry;
  super::files::save(&file, &(serde_json::to_string_pretty(&config).map_err(|error| error.to_string())? + "\n"))
}

#[tauri::command]
pub async fn agent_server_add(root: String, name: String, setup: ServerSetup) -> Result<(), String> { blocking(move || add(&root_of(&root)?, &name, &setup)).await }

/// Ends the servers that work in a folder that is about to go.
pub fn end_in(root: &Path) {
  let start = key(root, "");
  let start = start.trim_end_matches('\n');
  let inside = |known: &str| known.strip_prefix(start).is_some_and(|rest| rest.starts_with(['\n', '/', '\\']));
  let left: Vec<_> = all().lock().map(|mut all| { let names: Vec<String> = all.keys().filter(|known| inside(known)).cloned().collect(); names.iter().filter_map(|name| all.remove(name)).collect() }).unwrap_or_default();
  drop(left);
}

/// The program is closing: the servers it started end with it.
pub fn end_all() { drop(all().lock().map(|mut all| std::mem::take(&mut *all))); }

#[cfg(test)]
mod tests {
  use super::super::test_support::Folder;
  use super::*;

  #[test]
  fn servers_are_found_without_their_secrets_and_the_persons_own_wins() {
    let (project, home) = (Folder::new("mcp"), Folder::new("mcp-home"));
    let root = project.0.canonicalize().unwrap();
    project.write(".mcp.json", r#"{"mcpServers":{"a":{"command":"node","args":["a.js"],"env":{"KEY":"secret"}},"b":{"command":"other"},"none":{}}}"#);
    home.write(".claude.json", &json!({ "mcpServers": { "c": { "type": "http", "url": "https://x.example/mcp?key=secret", "headers": { "authorization": "secret" } } }, "projects": { shown(&root): { "mcpServers": { "b": { "command": "mine" } } } } }).to_string());
    let shown: Vec<ServerShown> = servers(&root, &home.0).into_iter().map(|(source, name, setup)| ServerShown { what: what(&setup), stamp: stamp(&setup), name, source }).collect();
    assert_eq!(shown.iter().map(|item| (item.name.as_str(), item.source.as_str(), item.what.as_str())).collect::<Vec<_>>(), [("b", "user", "mine"), ("c", "user", "https://x.example/mcp"), ("a", "project", "node a.js")]);
    assert!(!serde_json::to_string(&shown).unwrap().contains("secret"));
  }

  #[test]
  fn a_server_is_added_beside_the_others() {
    let project = Folder::new("mcp-add");
    project.write(".mcp.json", r#"{"other":1,"mcpServers":{"a":{"command":"x"}}}"#);
    add(&project.0, "new", &ServerSetup { command: Some("npx".into()), args: vec!["-y".into()], ..Default::default() }).unwrap();
    let config = json_of(&project.0.join(".mcp.json"));
    assert_eq!((config["other"].clone(), config["mcpServers"]["a"]["command"].clone(), config["mcpServers"]["new"]["args"][0].clone()), (json!(1), json!("x"), json!("-y")));
    assert!(add(&project.0, "../x", &ServerSetup::default()).is_err());
    project.write(".mcp.json", "not json");
    assert!(add(&project.0, "new", &ServerSetup::default()).is_err(), "a file that cannot be read is not written over");
  }

  #[test]
  fn variables_are_filled_in() {
    std::env::set_var("TN_MCP_TEST", "v");
    assert_eq!(filled("a ${TN_MCP_TEST} ${TN_MCP_NONE:-else} ${TN_MCP_NONE} $x ${open"), "a v else  $x ${open");
  }

  /// A server in a few lines of a script, so that the test needs nothing but the program that runs it.
  #[test]
  fn a_local_server_is_greeted_asked_and_ended() {
    if crate::terminal::program_in_path("node").is_none() { return; }
    let (project, home) = (Folder::new("mcp-run"), Folder::new("mcp-run-home"));
    project.write("server.js", r#"
      const say = message => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
      require("readline").createInterface({ input: process.stdin }).on("line", line => {
        const { id, method, params } = JSON.parse(line);
        if (method === "initialize") { say({ id: "q", method: "roots/list" }); say({ id, result: { protocolVersion: params.protocolVersion } }); }
        if (method === "tools/list") say({ id, result: params.cursor ? { tools: [{ name: "two", inputSchema: { type: "object" } }] } : { tools: [{ name: "one", description: "One", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } }], nextCursor: "n" } });
        if (method === "tools/call") { if (params.arguments.end) process.exit(1); say({ id, result: { content: [{ type: "text", text: "got " + params.arguments.word }] } }); }
      });"#);
    project.write(".mcp.json", r#"{"mcpServers":{"s":{"command":"node","args":["server.js"]}}}"#);
    let root = project.0.canonicalize().unwrap();
    let stamp = stamp(&servers(&root, &home.0)[0].2);
    assert!(begin(&root, &root, &home.0, "s", "another").is_err(), "only the setup the person agreed to is started");
    let (_, tools) = begin(&root, &root, &home.0, "s", &stamp).unwrap();
    assert_eq!(tools.iter().map(|tool| (tool.name.as_str(), tool.read_only)).collect::<Vec<_>>(), [("one", true), ("two", false)]);
    let ask = |input: Value| call(&root, &home.0, &Call { place: root.clone(), name: "s".into(), stamp: stamp.clone(), tool: "one".into(), input, seconds: 20 });
    assert_eq!(ask(json!({ "word": "this" })).unwrap()["content"][0]["text"], "got this");
    assert!(ask(json!({ "end": true })).unwrap_err().contains("has ended"));
    assert_eq!(ask(json!({ "word": "again" })).unwrap()["content"][0]["text"], "got again", "one that has ended is begun anew");
    end_in(&root);
    assert!(!all().lock().unwrap().contains_key(&key(&root, "s")));
  }
}
