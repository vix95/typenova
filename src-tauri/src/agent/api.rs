//! The requests of the agent to the Claude API. The window makes the body (it keeps the conversation, the tools and the settings of the session) and reads the
//! events of the answer; the key is read from the secret store here and goes only into the header of a request to the address of the API.

use super::providers::{self, Target};
use crate::ai::{agent, failure, failure_from_ureq, sse_data, AiFailure, Registered};
use crate::secrets;
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{ipc::Channel, AppHandle};

const VERSION: &str = "2026-10-21";
const KEY_NAME: &str = "anthropic-api-key";
/// The API takes at most 32 MB.
const MAX_BODY: usize = 32 * 1024 * 1024;
/// The stream carries a sign of life every few seconds, so a longer silence means that the connection is gone.
const SILENCE_SECS: u64 = 180;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentRequest {
  /// Chosen by the window, so that the request can be cancelled (`ai_cancel`).
  pub id: String,
  pub body: Value,
  pub betas: Vec<String>,
  /// The service; the Claude API when it is not named.
  #[serde(default)]
  pub provider: Option<Target>,
}

fn base() -> String {
  // For the end-to-end tests only (a debug build): a server on this computer that plays the API.
  #[cfg(debug_assertions)]
  if let Some(url) = std::env::var("TYPENOVA_E2E_CLAUDE_URL").ok().filter(|url| url.starts_with("http://127.0.0.1:")) { return url; }
  "https://api.anthropic.com".into()
}

fn valid_beta(name: &str) -> bool { !name.is_empty() && name.len() <= 80 && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') }

/// Passes every event of the answer on as it is; the window puts the message together.
fn stream(base: &str, key: &str, request: &AgentRequest, cancel: &AtomicBool, send: &dyn Fn(String)) -> Result<(), AiFailure> {
  if !request.betas.iter().all(|name| valid_beta(name)) { return Err(failure("bad_request", None, "Unknown feature name.")); }
  let text = request.body.to_string();
  if text.len() > MAX_BODY { return Err(failure("too_large", None, "The conversation is larger than the API takes.")); }
  let mut call = agent(20, SILENCE_SECS).post(&format!("{base}/v1/messages")).set("x-api-key", key).set("anthropic-version", VERSION).set("content-type", "application/json");
  if !request.betas.is_empty() { call = call.set("anthropic-beta", &request.betas.join(",")); }
  let response = call.send_string(&text).map_err(failure_from_ureq)?;
  for line in BufReader::new(response.into_reader()).lines() {
    if cancel.load(Ordering::Relaxed) { return Ok(()); }
    let line = line.map_err(|error| failure("connection", None, error.to_string()))?;
    if let Some(data) = sse_data(&line) { send(data.to_string()); }
  }
  Ok(())
}

fn key(app: &AppHandle) -> Result<zeroize::Zeroizing<String>, AiFailure> {
  secrets::read_secret(app, KEY_NAME).ok_or_else(|| failure("no_key", None, "No API key is stored."))
}

async fn away<T: Send + 'static>(job: impl FnOnce() -> Result<T, AiFailure> + Send + 'static) -> Result<T, AiFailure> {
  tauri::async_runtime::spawn_blocking(job).await.map_err(|error| failure("api", None, error.to_string()))?
}

#[tauri::command]
pub async fn agent_stream(app: AppHandle, request: AgentRequest, on_event: Channel<String>) -> Result<(), AiFailure> {
  away(move || {
    let (_registered, cancel) = Registered::new(&request.id);
    let send = |data: String| { let _ = on_event.send(data); };
    let secrets = |name: &str| secrets::read_secret(&app, name);
    match request.provider.clone().unwrap_or(Target::Anthropic) {
      Target::Anthropic => stream(&base(), &key(&app)?, &request, &cancel, &send),
      // The engine of TypeNova: the model of the request is loaded first, and the address is its own, whatever the window says.
      Target::Openai { id, .. } if id == "engine" => {
        let model = request.body["model"].as_str().unwrap_or_default().to_string();
        let (address, _using) = crate::engine::serve_for_agent(&app, &model, &cancel)?;
        providers::openai_stream("llamacpp", &address, &secrets, &request.body, &cancel, &send)
      }
      Target::Openai { id, url } => providers::openai_stream(&id, &url, &secrets, &request.body, &cancel, &send),
      Target::Bedrock { region, auth, profile, model } => providers::bedrock_stream(&region, &auth, &profile, &model, &secrets, &request.body, &cancel, &send),
    }
  }).await
}

/// The models of the account with what they can do (the window reads the size of the context, the levels of effort and so on from it).
fn list(base: &str, key: &str) -> Result<Value, AiFailure> {
  let response = agent(10, 20).get(&format!("{base}/v1/models?limit=1000")).set("x-api-key", key).set("anthropic-version", VERSION).call().map_err(failure_from_ureq)?;
  let value: Value = response.into_json().map_err(|error| failure("api", None, error.to_string()))?;
  Ok(value.get("data").cloned().unwrap_or_else(|| json!([])))
}

#[tauri::command]
pub async fn agent_models(app: AppHandle, provider: Option<Target>) -> Result<Value, AiFailure> {
  away(move || {
    let secrets = |name: &str| secrets::read_secret(&app, name);
    match provider.unwrap_or(Target::Anthropic) {
      Target::Anthropic => list(&base(), &*key(&app)?),
      Target::Openai { id, .. } if id == "engine" => crate::engine::models_for_agent(&app),
      Target::Openai { id, url } => providers::openai_models(&id, &url, &secrets),
      Target::Bedrock { region, auth, profile, .. } => providers::bedrock_models(&region, &auth, &profile, &secrets),
    }
  }).await
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::ai::test_support::serve_once;
  use std::sync::Mutex;

  fn ask(betas: &[&str]) -> AgentRequest {
    AgentRequest { id: "t".into(), body: json!({ "model": "claude-opus-5-5", "stream": true }), betas: betas.iter().map(|name| name.to_string()).collect(), provider: None }
  }

  #[test]
  fn the_events_are_passed_on_and_the_key_is_only_in_the_header() {
    let (base, server) = serve_once("200 OK", "event: ping\ndata: {\"type\":\"ping\"}\n\nevent: message_stop\ndata: {\"type\":\"message_stop\"}\n\n");
    let got = Mutex::new(Vec::new());
    stream(&base, "secret-key-1", &ask(&["one-2026-01-01", "two-2026-01-01"]), &AtomicBool::new(false), &|data| got.lock().unwrap().push(data)).unwrap();
    assert_eq!(*got.lock().unwrap(), vec![r#"{"type":"ping"}"#.to_string(), r#"{"type":"message_stop"}"#.to_string()]);
    let received = server.join().unwrap();
    let (head, body) = received.split_once("\r\n\r\n").unwrap();
    assert!(head.to_ascii_lowercase().contains("x-api-key: secret-key-1") && head.to_ascii_lowercase().contains("anthropic-beta: one-2026-01-01,two-2026-01-01"));
    assert!(head.to_ascii_lowercase().contains("anthropic-version: 2026-10-21"));
    assert!(!body.contains("secret-key-1"));
  }

  #[test]
  fn a_feature_name_cannot_carry_another_header() {
    let error = stream("http://127.0.0.1:9", "k", &ask(&["x\r\nx-evil: 1"]), &AtomicBool::new(false), &|_| {}).unwrap_err();
    assert_eq!(error.kind, "bad_request");
  }

  #[test]
  fn an_error_of_the_service_is_told() {
    let (base, server) = serve_once("429 Too Many Requests", "{\"type\":\"error\",\"error\":{\"type\":\"rate_limit_error\",\"message\":\"slow down\"}}");
    let error = stream(&base, "k", &ask(&[]), &AtomicBool::new(false), &|_| {}).unwrap_err();
    assert_eq!((error.kind.as_str(), error.status), ("rate_limit", Some(429)));
    server.join().unwrap();
  }
}
