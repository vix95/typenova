//! What Amazon Bedrock needs besides HTTP: the keys of a profile in `~/.aws`, the signature of a request (Signature Version 4), and the binary
//! stream of events (`application/vnd.amazon.eventstream`) its answers come in. Written here, as the SDK of AWS would bring far more than this.

use hmac::{Hmac, Mac};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use zeroize::Zeroizing;

pub struct Keys {
  pub id: String,
  pub secret: Zeroizing<String>,
  pub token: Option<Zeroizing<String>>,
}

// ---- Profiles of ~/.aws

fn aws_file(variable: &str, name: &str) -> Option<PathBuf> {
  if let Some(path) = std::env::var_os(variable).filter(|path| !path.is_empty()) { return Some(PathBuf::from(path)); }
  let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
  Some(PathBuf::from(home).join(".aws").join(name))
}

/// The pairs of a section of an INI file of AWS; `[name]` in the credentials, `[profile name]` (or `[default]`) in the config.
fn section(text: &str, wanted: &[String]) -> Option<Vec<(String, String)>> {
  let mut found: Option<Vec<(String, String)>> = None;
  let mut inside = false;
  for line in text.lines() {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') || line.starts_with(';') { continue; }
    if let Some(name) = line.strip_prefix('[').and_then(|rest| rest.strip_suffix(']')) {
      inside = wanted.iter().any(|item| item == name.trim());
      if inside && found.is_none() { found = Some(Vec::new()); }
      continue;
    }
    if !inside { continue; }
    if let (Some(pairs), Some((key, value))) = (found.as_mut(), line.split_once('=')) { pairs.push((key.trim().to_ascii_lowercase(), value.trim().to_string())); }
  }
  found
}

fn value_of(pairs: &[(String, String)], key: &str) -> Option<String> { pairs.iter().find(|(name, _)| name == key).map(|(_, value)| value.clone()).filter(|value| !value.is_empty()) }

/// The keys of a profile from the texts of the credentials and the config. Profiles that sign in another way (SSO, a role, a program) are told apart, as they are not read here.
pub fn profile_keys(credentials: &str, config: &str, profile: &str) -> Result<Keys, String> {
  let in_config = if profile == "default" { vec!["default".to_string(), "profile default".to_string()] } else { vec![format!("profile {profile}")] };
  let pairs = [section(credentials, &[profile.to_string()]), section(config, &in_config)].into_iter().flatten().flatten().collect::<Vec<_>>();
  if let (Some(id), Some(secret)) = (value_of(&pairs, "aws_access_key_id"), value_of(&pairs, "aws_secret_access_key")) {
    return Ok(Keys { id, secret: Zeroizing::new(secret), token: value_of(&pairs, "aws_session_token").map(Zeroizing::new) });
  }
  if ["sso_session", "sso_start_url", "role_arn", "credential_process", "web_identity_token_file"].iter().any(|key| value_of(&pairs, key).is_some()) {
    return Err(format!("The AWS profile \"{profile}\" signs in with SSO, a role or a program, which TypeNova cannot use. Use an access key or a Bedrock API key."));
  }
  Err(format!("The AWS profile \"{profile}\" has no access key in ~/.aws/credentials or ~/.aws/config."))
}

pub fn read_profile(profile: &str) -> Result<Keys, String> {
  let read = |path: Option<PathBuf>| path.and_then(|path| std::fs::read_to_string(path).ok()).unwrap_or_default();
  let credentials = Zeroizing::new(read(aws_file("AWS_SHARED_CREDENTIALS_FILE", "credentials")));
  let config = Zeroizing::new(read(aws_file("AWS_CONFIG_FILE", "config")));
  profile_keys(&credentials, &config, profile)
}

// ---- Time

/// `YYYYMMDD'T'HHMMSS'Z'` of a moment in seconds since 1970.
pub fn amz_date(seconds: u64) -> String {
  let days = (seconds / 86_400) as i64;
  let rest = seconds % 86_400;
  // Days since 1970 to a date of the Gregorian calendar (Howard Hinnant's algorithm).
  let z = days + 719_468;
  let era = z.div_euclid(146_097);
  let doe = z - era * 146_097;
  let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
  let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  let mp = (5 * doy + 2) / 153;
  let day = doy - (153 * mp + 2) / 5 + 1;
  let month = if mp < 10 { mp + 3 } else { mp - 9 };
  let year = yoe + era * 400 + i64::from(month <= 2);
  format!("{year:04}{month:02}{day:02}T{:02}{:02}{:02}Z", rest / 3600, rest % 3600 / 60, rest % 60)
}

pub fn now_amz_date() -> String { amz_date(SystemTime::now().duration_since(UNIX_EPOCH).map(|time| time.as_secs()).unwrap_or(0)) }

// ---- Signature Version 4

fn hex(bytes: &[u8]) -> String { bytes.iter().map(|byte| format!("{byte:02x}")).collect() }
fn sha256_hex(bytes: &[u8]) -> String { hex(&Sha256::digest(bytes)) }

fn hmac(key: &[u8], data: &str) -> Vec<u8> {
  let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("HMAC takes a key of any length");
  mac.update(data.as_bytes());
  mac.finalize().into_bytes().to_vec()
}

/// Percent-encoding of AWS: everything but letters, digits and `-_.~`.
pub fn uri_encode(text: &str) -> String {
  text.bytes().map(|byte| if byte.is_ascii_alphanumeric() || b"-_.~".contains(&byte) { (byte as char).to_string() } else { format!("%{byte:02X}") }).collect()
}

pub struct Signing<'a> {
  pub method: &'a str,
  pub host: &'a str,
  /// The path as it is sent (its parts already encoded once).
  pub path: &'a str,
  /// The query, each pair already encoded and the pairs sorted.
  pub query: &'a str,
  pub region: &'a str,
  pub service: &'a str,
  pub body: &'a [u8],
  pub date: &'a str,
  /// Headers signed besides host and x-amz-date: names in small letters.
  pub headers: &'a [(&'a str, &'a str)],
}

/// The headers that sign the request: `Authorization`, `X-Amz-Date` and, with temporary keys, `X-Amz-Security-Token`.
pub fn sign(request: &Signing, keys: &Keys) -> Vec<(String, String)> {
  let mut headers: Vec<(String, String)> = request.headers.iter().map(|(name, value)| (name.to_string(), value.trim().to_string())).collect();
  headers.push(("host".into(), request.host.into()));
  headers.push(("x-amz-date".into(), request.date.into()));
  if let Some(token) = &keys.token { headers.push(("x-amz-security-token".into(), token.to_string())); }
  headers.sort();
  let canonical_headers: String = headers.iter().map(|(name, value)| format!("{name}:{value}\n")).collect();
  let signed = headers.iter().map(|(name, _)| name.as_str()).collect::<Vec<_>>().join(";");
  // Services other than S3 want each part of the path encoded once more.
  let path = request.path.split('/').map(uri_encode).collect::<Vec<_>>().join("/");
  let canonical = format!("{}\n{}\n{}\n{}\n{}\n{}", request.method, path, request.query, canonical_headers, signed, sha256_hex(request.body));
  let day = &request.date[..8];
  let scope = format!("{day}/{}/{}/aws4_request", request.region, request.service);
  let to_sign = format!("AWS4-HMAC-SHA256\n{}\n{scope}\n{}", request.date, sha256_hex(canonical.as_bytes()));
  let key = Zeroizing::new(format!("AWS4{}", keys.secret.as_str()));
  let signing_key = hmac(&hmac(&hmac(&hmac(key.as_bytes(), day), request.region), request.service), "aws4_request");
  let signature = hex(&hmac(&signing_key, &to_sign));
  let mut out = vec![("Authorization".to_string(), format!("AWS4-HMAC-SHA256 Credential={}/{scope}, SignedHeaders={signed}, Signature={signature}", keys.id)), ("X-Amz-Date".to_string(), request.date.to_string())];
  if let Some(token) = &keys.token { out.push(("X-Amz-Security-Token".to_string(), token.to_string())); }
  out
}

// ---- The stream of events

/// CRC-32 (IEEE), which every message of the stream carries.
fn crc32(parts: &[&[u8]]) -> u32 {
  let mut crc = 0xFFFF_FFFFu32;
  for byte in parts.iter().flat_map(|part| part.iter()) {
    crc ^= u32::from(*byte);
    for _ in 0..8 { crc = if crc & 1 == 1 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 }; }
  }
  !crc
}

const MAX_MESSAGE: usize = 16 * 1024 * 1024;

/// The string headers of a message (the others are skipped).
fn headers_of(mut bytes: &[u8]) -> Result<Vec<(String, String)>, String> {
  let mut out = Vec::new();
  let take = |bytes: &mut &[u8], count: usize| -> Result<Vec<u8>, String> {
    if bytes.len() < count { return Err("A header of the stream is cut off.".into()); }
    let (head, rest) = bytes.split_at(count);
    *bytes = rest;
    Ok(head.to_vec())
  };
  while !bytes.is_empty() {
    let name_len = take(&mut bytes, 1)?[0] as usize;
    let name = String::from_utf8_lossy(&take(&mut bytes, name_len)?).to_string();
    let kind = take(&mut bytes, 1)?[0];
    let size = match kind {
      0 | 1 => 0,
      2 => 1,
      3 => 2,
      4 => 4,
      5 | 8 => 8,
      9 => 16,
      6 | 7 => { let len = take(&mut bytes, 2)?; u16::from_be_bytes([len[0], len[1]]) as usize }
      _ => return Err(format!("A header of the stream has an unknown type {kind}.")),
    };
    let value = take(&mut bytes, size)?;
    if kind == 7 { out.push((name, String::from_utf8_lossy(&value).to_string())); }
  }
  Ok(out)
}

/// Reads the next message of the stream; None at its end. What is handed over: `{ event, payload }`, or `{ exception, message }`.
pub fn next_message(reader: &mut impl Read) -> Result<Option<Value>, String> {
  let mut prelude = [0u8; 12];
  match reader.read_exact(&mut prelude[..1]) {
    Ok(()) => {}
    Err(error) if error.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
    Err(error) => return Err(error.to_string()),
  }
  reader.read_exact(&mut prelude[1..]).map_err(|error| error.to_string())?;
  let total = u32::from_be_bytes([prelude[0], prelude[1], prelude[2], prelude[3]]) as usize;
  let header_len = u32::from_be_bytes([prelude[4], prelude[5], prelude[6], prelude[7]]) as usize;
  if crc32(&[&prelude[..8]]) != u32::from_be_bytes([prelude[8], prelude[9], prelude[10], prelude[11]]) { return Err("The stream of Bedrock is damaged.".into()); }
  if total > MAX_MESSAGE || total < 16 + header_len { return Err("A message of the stream has a wrong length.".into()); }
  let mut rest = vec![0u8; total - 12];
  reader.read_exact(&mut rest).map_err(|error| error.to_string())?;
  let (body, crc) = rest.split_at(total - 16);
  if crc32(&[&prelude, body]) != u32::from_be_bytes([crc[0], crc[1], crc[2], crc[3]]) { return Err("The stream of Bedrock is damaged.".into()); }
  let headers = headers_of(&body[..header_len])?;
  let header = |name: &str| headers.iter().find(|(key, _)| key == name).map(|(_, value)| value.clone()).unwrap_or_default();
  let payload: Value = serde_json::from_slice(&body[header_len..]).unwrap_or(Value::Null);
  Ok(Some(match header(":message-type").as_str() {
    "event" => json!({ "event": header(":event-type"), "payload": payload }),
    "exception" => json!({ "exception": header(":exception-type"), "message": payload["message"].as_str().or(payload["Message"].as_str()).unwrap_or("") }),
    _ => json!({ "exception": header(":error-code"), "message": header(":error-message") }),
  }))
}

#[cfg(test)]
pub mod tests {
  use super::*;

  #[test]
  fn the_signature_is_the_one_of_the_example_of_aws() {
    // The example of the documentation of Signature Version 4 (IAM ListUsers).
    let keys = Keys { id: "AKIDEXAMPLE".into(), secret: Zeroizing::new("wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY".into()), token: None };
    let headers = sign(&Signing { method: "GET", host: "iam.amazonaws.com", path: "/", query: "Action=ListUsers&Version=2010-05-08", region: "us-east-1", service: "iam", body: b"", date: "20150830T123600Z", headers: &[("content-type", "application/x-www-form-urlencoded; charset=utf-8")] }, &keys);
    assert_eq!(headers[0].1, "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7");
  }

  #[test]
  fn temporary_keys_sign_their_token_and_a_model_with_a_colon_is_encoded_twice() {
    let keys = Keys { id: "AKID".into(), secret: Zeroizing::new("secret".into()), token: Some(Zeroizing::new("token-1".into())) };
    let headers = sign(&Signing { method: "POST", host: "bedrock-runtime.us-east-1.amazonaws.com", path: "/model/a.b-v1%3A0/converse-stream", query: "", region: "us-east-1", service: "bedrock", body: b"{}", date: "20261228T101500Z", headers: &[("content-type", "application/json")] }, &keys);
    assert!(headers[0].1.contains("SignedHeaders=content-type;host;x-amz-date;x-amz-security-token"));
    assert_eq!(headers[2], ("X-Amz-Security-Token".to_string(), "token-1".to_string()));
    assert_eq!(uri_encode("a.b-v1%3A0"), "a.b-v1%253A0");
  }

  #[test]
  fn dates_are_written_as_aws_wants_them() {
    assert_eq!(amz_date(0), "19700101T000000Z");
    assert_eq!(amz_date(1_440_938_160), "20150830T123600Z");
    assert_eq!(amz_date(951_782_400), "20000229T000000Z");
  }

  #[test]
  fn a_profile_gives_its_keys_and_tells_when_it_signs_in_another_way() {
    let credentials = "[default]\naws_access_key_id = AKIA1\naws_secret_access_key = s1\n\n[work]\naws_access_key_id=AKIA2\naws_secret_access_key=s2\naws_session_token=t2\n";
    let keys = profile_keys(credentials, "", "work").unwrap();
    assert_eq!((keys.id.as_str(), keys.secret.as_str(), keys.token.as_deref().map(String::as_str)), ("AKIA2", "s2", Some("t2")));
    assert_eq!(profile_keys(credentials, "", "default").unwrap().id, "AKIA1");
    let config = "[profile cfg]\nregion=eu-west-1\naws_access_key_id=AKIA3\naws_secret_access_key=s3\n[profile sso]\nsso_session=corp\n";
    assert_eq!(profile_keys("", config, "cfg").unwrap().id, "AKIA3");
    assert!(profile_keys("", config, "sso").err().unwrap().contains("SSO"));
    assert!(profile_keys(credentials, config, "none").err().unwrap().contains("no access key"));
  }

  /// A message of the stream as AWS writes it, for the tests here and of the requests.
  pub fn frame(headers: &[(&str, &str)], payload: &str) -> Vec<u8> {
    let mut head = Vec::new();
    for (name, value) in headers {
      head.push(name.len() as u8);
      head.extend_from_slice(name.as_bytes());
      head.push(7);
      head.extend_from_slice(&(value.len() as u16).to_be_bytes());
      head.extend_from_slice(value.as_bytes());
    }
    let total = (16 + head.len() + payload.len()) as u32;
    let mut out = Vec::new();
    out.extend_from_slice(&total.to_be_bytes());
    out.extend_from_slice(&(head.len() as u32).to_be_bytes());
    let prelude_crc = crc32(&[&out]);
    out.extend_from_slice(&prelude_crc.to_be_bytes());
    out.extend_from_slice(&head);
    out.extend_from_slice(payload.as_bytes());
    let crc = crc32(&[&out]);
    out.extend_from_slice(&crc.to_be_bytes());
    out
  }

  #[test]
  fn the_stream_gives_its_events_and_exceptions_and_refuses_a_damaged_one() {
    let mut bytes = frame(&[(":message-type", "event"), (":event-type", "contentBlockDelta"), (":content-type", "application/json")], r#"{"contentBlockIndex":0,"delta":{"text":"Hi"}}"#);
    bytes.extend(frame(&[(":message-type", "exception"), (":exception-type", "throttlingException")], r#"{"message":"Too many requests"}"#));
    let mut reader = bytes.as_slice();
    assert_eq!(next_message(&mut reader).unwrap().unwrap(), json!({ "event": "contentBlockDelta", "payload": { "contentBlockIndex": 0, "delta": { "text": "Hi" } } }));
    assert_eq!(next_message(&mut reader).unwrap().unwrap(), json!({ "exception": "throttlingException", "message": "Too many requests" }));
    assert!(next_message(&mut reader).unwrap().is_none());
    let mut damaged = frame(&[(":message-type", "event")], "{}");
    let last = damaged.len() - 6;
    damaged[last] ^= 1;
    assert!(next_message(&mut damaged.as_slice()).is_err());
    assert_eq!(crc32(&[b"123456789"]), 0xCBF4_3926);
  }
}
