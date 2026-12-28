//! The services of the agent besides the Claude API: chat completions (OpenAI and the services that speak like it, local ones among them) and the
//! Converse API of Amazon Bedrock. The window makes the body in the protocol of the service; here the key is added (a cloud service only ever gets
//! its key at its own address), a request to Bedrock is signed, and the binary stream of AWS is read out into its events.

use super::aws::{self, Keys};
use crate::ai::{agent, failure, failure_from_ureq, sse_data, AiFailure};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read};
use std::sync::atomic::{AtomicBool, Ordering};
use zeroize::Zeroizing;

#[derive(Deserialize, Clone, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Target {
  Anthropic,
  Openai { id: String, url: String },
  Bedrock { region: String, auth: String, profile: String, #[serde(default)] model: String },
}

/// Reads a secret by its name; the store of secrets in the program, a map in the tests.
pub type Secrets<'a> = &'a dyn Fn(&str) -> Option<Zeroizing<String>>;

const MAX_BODY: usize = 32 * 1024 * 1024;
/// A local model may take long to load before its first word.
const SILENCE_SECS: u64 = 600;

// ---- Chat completions

/// The address and the name of the key of a service of chat completions. A cloud service has its own address, whatever the window says, so its key cannot be sent elsewhere.
fn openai_place(id: &str, url: &str) -> Result<(String, Option<String>), AiFailure> {
  let fixed = match id {
    "openai" => Some("https://api.openai.com/v1"),
    "openrouter" => Some("https://openrouter.ai/api/v1"),
    "mistral" => Some("https://api.mistral.ai/v1"),
    "groq" => Some("https://api.groq.com/openai/v1"),
    "ollama" | "lmstudio" | "llamacpp" | "custom" => None,
    _ => return Err(failure("bad_request", None, "Unknown service.")),
  };
  let key = matches!(id, "openai" | "openrouter" | "mistral" | "groq" | "custom").then(|| format!("{id}-api-key"));
  if let Some(base) = fixed { return Ok((base.to_string(), key)); }
  let url = url.trim().trim_end_matches('/');
  let valid = (url.starts_with("http://") || url.starts_with("https://")) && url.len() <= 500 && !url.chars().any(|c| c.is_whitespace() || c.is_control());
  if !valid { return Err(failure("bad_request", None, "The address of the service is not valid.")); }
  Ok((url.to_string(), key))
}

fn bearer(call: ureq::Request, key: Option<&str>) -> ureq::Request {
  match key { Some(key) if !key.is_empty() => call.set("authorization", &format!("Bearer {key}")), _ => call }
}

pub fn openai_stream(id: &str, url: &str, secrets: Secrets, body: &Value, cancel: &AtomicBool, send: &dyn Fn(String)) -> Result<(), AiFailure> {
  let (base, key_name) = openai_place(id, url)?;
  let key = key_name.and_then(|name| secrets(&name));
  if key.is_none() && matches!(id, "openai" | "openrouter" | "mistral" | "groq") { return Err(failure("no_key", None, "No API key is stored for this service.")); }
  let text = body.to_string();
  if text.len() > MAX_BODY { return Err(failure("too_large", None, "The conversation is larger than the service takes.")); }
  let call = bearer(agent(15, SILENCE_SECS).post(&format!("{base}/chat/completions")).set("content-type", "application/json"), key.as_deref().map(String::as_str));
  // OpenRouter names the program that asks.
  let call = if id == "openrouter" { call.set("x-title", "TypeNova").set("http-referer", "https://github.com/vix95/typenova") } else { call };
  let response = call.send_string(&text).map_err(failure_from_ureq)?;
  for line in BufReader::new(response.into_reader()).lines() {
    if cancel.load(Ordering::Relaxed) { return Ok(()); }
    let line = line.map_err(|error| failure("connection", None, error.to_string()))?;
    if let Some(data) = sse_data(&line) { if !data.is_empty() { send(data.to_string()); } }
  }
  Ok(())
}

pub fn openai_models(id: &str, url: &str, secrets: Secrets) -> Result<Value, AiFailure> {
  let (base, key_name) = openai_place(id, url)?;
  let key = key_name.and_then(|name| secrets(&name));
  let response = bearer(agent(8, 20).get(&format!("{base}/models")), key.as_deref().map(String::as_str)).call().map_err(failure_from_ureq)?;
  let value: Value = response.into_json().map_err(|error| failure("api", None, error.to_string()))?;
  // Ollama's own list names its models under "models".
  Ok(value.get("data").or_else(|| value.get("models")).cloned().unwrap_or_else(|| json!([])))
}

// ---- Amazon Bedrock

enum Auth { Bearer(Zeroizing<String>), Keys(Keys) }

fn bedrock_auth(auth: &str, profile: &str, secrets: Secrets) -> Result<Auth, AiFailure> {
  let missing = || failure("no_key", None, "The keys of AWS are not stored.");
  match auth {
    "key" => secrets("bedrock-api-key").map(Auth::Bearer).ok_or_else(missing),
    "iam" => {
      let id = secrets("bedrock-access-key-id").ok_or_else(missing)?;
      let secret = secrets("bedrock-secret-access-key").ok_or_else(missing)?;
      Ok(Auth::Keys(Keys { id: id.to_string(), secret, token: secrets("bedrock-session-token") }))
    }
    "profile" => aws::read_profile(profile).map(Auth::Keys).map_err(|message| failure("auth", None, message)),
    _ => Err(failure("bad_request", None, "Unknown way of signing in.")),
  }
}

fn valid_region(region: &str) -> bool { !region.is_empty() && region.len() <= 30 && region.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') }

/// The address of a part of Bedrock (`bedrock-runtime` or `bedrock`) in a region.
fn bedrock_base(part: &str, region: &str) -> String {
  // For the end-to-end tests only (a debug build): a server on this computer that plays Bedrock.
  #[cfg(debug_assertions)]
  if let Some(url) = std::env::var("TYPENOVA_E2E_BEDROCK_URL").ok().filter(|url| url.starts_with("http://127.0.0.1:")) { return url; }
  format!("https://{part}.{region}.amazonaws.com")
}

/// A failure of Bedrock: it names the reason in `message` (or `Message`) and its kind in a header.
fn bedrock_failure(error: ureq::Error) -> AiFailure {
  match error {
    ureq::Error::Status(status, response) => {
      let kind_header = response.header("x-amzn-errortype").unwrap_or("").to_string();
      let mut body = String::new();
      let _ = response.into_reader().take(64 * 1024).read_to_string(&mut body);
      let value: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
      let message = value["message"].as_str().or(value["Message"].as_str()).unwrap_or(body.trim()).to_string();
      let kind = match status {
        401 => "auth",
        403 if kind_header.starts_with("UnrecognizedClient") || message.contains("security token") => "auth",
        403 => "permission",
        404 => "model_missing",
        429 => "rate_limit",
        400 | 413 | 422 => "bad_request",
        500..=599 => "server",
        _ => "api",
      };
      failure(kind, Some(status), message)
    }
    other => failure_from_ureq(other),
  }
}

/// A request to Bedrock with what signs it in.
fn bedrock_call(method: &str, base: &str, path: &str, query: &str, region: &str, body: &[u8], auth: &Auth, read_secs: u64) -> ureq::Request {
  let address = if query.is_empty() { format!("{base}{path}") } else { format!("{base}{path}?{query}") };
  let mut call = agent(15, read_secs).request(method, &address);
  if method == "POST" { call = call.set("content-type", "application/json"); }
  match auth {
    Auth::Bearer(key) => call.set("authorization", &format!("Bearer {}", key.as_str())),
    Auth::Keys(keys) => {
      let host = base.split("://").nth(1).unwrap_or(base).trim_end_matches('/');
      let signed = if method == "POST" { vec![("content-type", "application/json")] } else { Vec::new() };
      let date = aws::now_amz_date();
      for (name, value) in aws::sign(&aws::Signing { method, host, path, query, region, service: "bedrock", body, date: &date, headers: &signed }, keys) { call = call.set(&name, &value); }
      call
    }
  }
}

pub fn bedrock_stream(region: &str, auth: &str, profile: &str, model: &str, secrets: Secrets, body: &Value, cancel: &AtomicBool, send: &dyn Fn(String)) -> Result<(), AiFailure> {
  if !valid_region(region) || model.is_empty() || model.len() > 300 { return Err(failure("bad_request", None, "The region or the model of Bedrock is not valid.")); }
  let auth = bedrock_auth(auth, profile, secrets)?;
  let text = body.to_string();
  if text.len() > MAX_BODY { return Err(failure("too_large", None, "The conversation is larger than the service takes.")); }
  let path = format!("/model/{}/converse-stream", aws::uri_encode(model));
  let response = bedrock_call("POST", &bedrock_base("bedrock-runtime", region), &path, "", region, text.as_bytes(), &auth, 180).send_string(&text).map_err(bedrock_failure)?;
  let mut reader = response.into_reader();
  loop {
    if cancel.load(Ordering::Relaxed) { return Ok(()); }
    match aws::next_message(&mut reader).map_err(|message| failure("connection", None, message))? {
      Some(message) => send(message.to_string()),
      None => return Ok(()),
    }
  }
}

/// The models of the account in a region and the inference profiles that reach them (the newer models are only reached through one).
pub fn bedrock_models(region: &str, auth: &str, profile: &str, secrets: Secrets) -> Result<Value, AiFailure> {
  if !valid_region(region) { return Err(failure("bad_request", None, "The region of Bedrock is not valid.")); }
  let auth = bedrock_auth(auth, profile, secrets)?;
  let base = bedrock_base("bedrock", region);
  let get = |path: &str, query: &str| -> Result<Value, AiFailure> {
    let response = bedrock_call("GET", &base, path, query, region, b"", &auth, 20).call().map_err(bedrock_failure)?;
    response.into_json::<Value>().map_err(|error| failure("api", None, error.to_string()))
  };
  let models = get("/foundation-models", "")?;
  // Without the right to list the profiles the models alone are still of use.
  let profiles = get("/inference-profiles", "maxResults=1000").unwrap_or(Value::Null);
  Ok(json!({ "models": models["modelSummaries"].clone(), "profiles": profiles["inferenceProfileSummaries"].clone() }))
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::agent::aws::tests::frame;
  use crate::ai::test_support::serve_once;
  use std::collections::HashMap;
  use std::sync::Mutex;

  fn store(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<Zeroizing<String>> {
    let map: HashMap<String, String> = pairs.iter().map(|(name, value)| (name.to_string(), value.to_string())).collect();
    move |name: &str| map.get(name).map(|value| Zeroizing::new(value.clone()))
  }

  /// The tests of Bedrock point it at their server through the environment, one at a time.
  static BEDROCK_ADDRESS: Mutex<()> = Mutex::new(());

  #[test]
  fn a_cloud_service_gets_its_key_only_at_its_own_address() {
    assert_eq!(openai_place("openai", "http://evil.example").unwrap(), ("https://api.openai.com/v1".to_string(), Some("openai-api-key".to_string())));
    assert_eq!(openai_place("ollama", "http://localhost:11434/v1/").unwrap(), ("http://localhost:11434/v1".to_string(), None));
    assert_eq!(openai_place("custom", "https://gw.example/v1").unwrap().1, Some("custom-api-key".to_string()));
    assert!(openai_place("custom", "file:///etc/passwd").is_err());
    assert!(openai_place("lmstudio", "http://a b").is_err());
    assert!(openai_place("other", "http://localhost").is_err());
  }

  #[test]
  fn chat_completions_are_passed_on_line_by_line_with_the_key_in_the_header() {
    let (base, server) = serve_once("200 OK", "data: {\"choices\":[{\"delta\":{\"content\":\"Hi\"}}]}\n\n: keep-alive\n\ndata: [DONE]\n\n");
    let got = Mutex::new(Vec::new());
    openai_stream("custom", &base, &store(&[("custom-api-key", "sk-own-1")]), &json!({ "model": "m", "stream": true }), &AtomicBool::new(false), &|data| got.lock().unwrap().push(data)).unwrap();
    assert_eq!(*got.lock().unwrap(), vec![r#"{"choices":[{"delta":{"content":"Hi"}}]}"#.to_string(), "[DONE]".to_string()]);
    let received = server.join().unwrap();
    assert!(received.to_ascii_lowercase().contains("post /chat/completions") && received.to_ascii_lowercase().contains("authorization: bearer sk-own-1"));
  }

  #[test]
  fn a_local_service_needs_no_key_and_a_cloud_one_does() {
    let (base, server) = serve_once("200 OK", "{\"object\":\"list\",\"data\":[{\"id\":\"qwen3:8b\"}]}");
    assert_eq!(openai_models("ollama", &base, &store(&[])).unwrap(), json!([{ "id": "qwen3:8b" }]));
    assert!(!server.join().unwrap().to_ascii_lowercase().contains("authorization"));
    let error = openai_stream("groq", "", &store(&[]), &json!({}), &AtomicBool::new(false), &|_| {}).unwrap_err();
    assert_eq!(error.kind, "no_key");
  }

  #[test]
  fn bedrock_is_signed_and_its_stream_is_read_into_events() {
    let mut stream = frame(&[(":message-type", "event"), (":event-type", "messageStart")], r#"{"role":"assistant"}"#);
    stream.extend(frame(&[(":message-type", "event"), (":event-type", "contentBlockDelta")], r#"{"contentBlockIndex":0,"delta":{"text":"Hello"}}"#));
    let (base, server) = crate::ai::test_support::serve_bytes_once("200 OK", "application/vnd.amazon.eventstream", stream);
    let _one = BEDROCK_ADDRESS.lock().unwrap_or_else(|error| error.into_inner());
    std::env::set_var("TYPENOVA_E2E_BEDROCK_URL", &base);
    let got = Mutex::new(Vec::new());
    let secrets = store(&[("bedrock-access-key-id", "AKIDTEST"), ("bedrock-secret-access-key", "secret")]);
    bedrock_stream("eu-central-1", "iam", "", "anthropic.claude-x-v1:0", &secrets, &json!({ "messages": [] }), &AtomicBool::new(false), &|data| got.lock().unwrap().push(data)).unwrap();
    std::env::remove_var("TYPENOVA_E2E_BEDROCK_URL");
    let got = got.lock().unwrap();
    assert_eq!(got.len(), 2);
    assert!(got[1].contains("\"event\":\"contentBlockDelta\"") && got[1].contains("Hello"));
    let received = server.join().unwrap();
    assert!(received.contains("POST /model/anthropic.claude-x-v1%3A0/converse-stream"), "{received}");
    assert!(received.to_ascii_lowercase().contains("authorization: aws4-hmac-sha256 credential=akidtest/") && received.contains("/eu-central-1/bedrock/aws4_request"));
    assert!(!received.contains("secret\r\n") && !received.contains("\"secret\""));
  }

  #[test]
  fn bedrock_with_an_api_key_and_its_failures() {
    let (base, server) = serve_once("403 Forbidden", "{\"message\":\"You don't have access to the model with the specified model ID.\"}");
    let _one = BEDROCK_ADDRESS.lock().unwrap_or_else(|error| error.into_inner());
    std::env::set_var("TYPENOVA_E2E_BEDROCK_URL", &base);
    let error = bedrock_stream("us-east-1", "key", "", "meta.llama", &store(&[("bedrock-api-key", "ABSK-1")]), &json!({}), &AtomicBool::new(false), &|_| {}).unwrap_err();
    std::env::remove_var("TYPENOVA_E2E_BEDROCK_URL");
    assert_eq!((error.kind.as_str(), error.status), ("permission", Some(403)));
    assert!(error.message.starts_with("You don't have access"));
    assert!(server.join().unwrap().to_ascii_lowercase().contains("authorization: bearer absk-1"));
    assert_eq!(bedrock_stream("us-east-1", "iam", "", "m", &store(&[]), &json!({}), &AtomicBool::new(false), &|_| {}).unwrap_err().kind, "no_key");
    assert_eq!(bedrock_stream("US East", "key", "", "m", &store(&[]), &json!({}), &AtomicBool::new(false), &|_| {}).unwrap_err().kind, "bad_request");
  }
}
