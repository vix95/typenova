//! Downloading a big file: into `<name>.part` beside its place, continued where an earlier attempt stopped, checked against its size and SHA-256,
//! and only then given its name. A cancelled download keeps its part for the next attempt; a wrong file is thrown away.

use sha2::{Digest, Sha256};
use std::{fs, io::{Read, Write}, path::{Path, PathBuf}, sync::atomic::{AtomicBool, Ordering}, time::{Duration, Instant}};

pub struct Wanted<'a> { pub url: &'a str, pub size: u64, pub sum: &'a str }

pub fn part_of(to: &Path) -> PathBuf {
  let mut name = to.file_name().map(|name| name.to_os_string()).unwrap_or_default();
  name.push(".part");
  to.with_file_name(name)
}

/// The file is there with its size (its sum was checked when it was written).
pub fn whole(path: &Path, size: u64) -> bool { fs::metadata(path).is_ok_and(|file| file.is_file() && file.len() == size) }

fn hex(sum: Sha256) -> String { sum.finalize().iter().map(|byte| format!("{byte:02x}")).collect() }

/// The SHA-256 of what an unfinished part already holds, so that the whole file is checked when it is continued.
fn sum_of(path: &Path) -> Result<Sha256, String> {
  let mut sum = Sha256::new();
  let mut file = fs::File::open(path).map_err(|error| error.to_string())?;
  let mut buffer = vec![0u8; 1024 * 1024];
  loop {
    let count = file.read(&mut buffer).map_err(|error| error.to_string())?;
    if count == 0 { return Ok(sum); }
    sum.update(&buffer[..count]);
  }
}

fn reason(error: ureq::Error) -> String {
  match error { ureq::Error::Status(code, _) => format!("HTTP {code}"), other => other.to_string() }
}

/// Downloads `wanted` to `to`. `Ok(false)` when it was cancelled. `progress` is told the bytes of the file there are so far.
pub fn fetch(wanted: &Wanted, to: &Path, cancel: &AtomicBool, progress: &dyn Fn(u64)) -> Result<bool, String> {
  if let Some(folder) = to.parent() { fs::create_dir_all(folder).map_err(|error| error.to_string())?; }
  let part = part_of(to);
  let mut have = fs::metadata(&part).map(|file| file.len()).unwrap_or(0);
  if have >= wanted.size { let _ = fs::remove_file(&part); have = 0; }
  let agent = ureq::AgentBuilder::new().redirects(8).timeout_connect(Duration::from_secs(20)).timeout_read(Duration::from_secs(60)).build();
  let mut call = agent.get(wanted.url);
  if have > 0 { call = call.set("Range", &format!("bytes={have}-")); }
  let answer = call.call().map_err(reason)?;
  // A server that does not continue sends the whole file again.
  let continued = have > 0 && answer.status() == 206 && answer.header("Content-Range").is_some_and(|range| range.starts_with(&format!("bytes {have}-")));
  let (mut sum, mut file) = if continued {
    (sum_of(&part)?, fs::OpenOptions::new().append(true).open(&part).map_err(|error| error.to_string())?)
  } else {
    have = 0;
    (Sha256::new(), fs::File::create(&part).map_err(|error| error.to_string())?)
  };
  // Never more than the file is long: an answer that does not end would fill the disk.
  let mut from = answer.into_reader().take(wanted.size - have + 1);
  let (mut done, mut told) = (have, Instant::now());
  let mut buffer = vec![0u8; 256 * 1024];
  progress(done);
  loop {
    if cancel.load(Ordering::Relaxed) { return Ok(false); }
    let count = from.read(&mut buffer).map_err(|error| error.to_string())?;
    if count == 0 { break; }
    file.write_all(&buffer[..count]).map_err(|error| error.to_string())?;
    sum.update(&buffer[..count]);
    done += count as u64;
    if told.elapsed() > Duration::from_millis(200) { told = Instant::now(); progress(done); }
  }
  file.sync_all().map_err(|error| error.to_string())?;
  drop(file);
  if done < wanted.size { return Err("the download broke off".into()); }
  if done != wanted.size || hex(sum) != wanted.sum.to_ascii_lowercase() { let _ = fs::remove_file(&part); return Err("checksum".into()); }
  fs::rename(&part, to).map_err(|error| error.to_string())?;
  progress(done);
  Ok(true)
}

#[cfg(test)]
pub mod tests {
  use super::*;
  use std::{io::{BufRead, BufReader}, net::TcpListener, sync::{Arc, Mutex}};

  pub fn sha(bytes: &[u8]) -> String { let mut sum = Sha256::new(); sum.update(bytes); hex(sum) }

  /// A server that has one file and continues it from the `Range` asked for; it keeps the ranges it was asked.
  pub fn serve_file(body: Vec<u8>) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let asked = Arc::new(Mutex::new(Vec::new()));
    let kept = asked.clone();
    std::thread::spawn(move || for stream in listener.incoming().flatten() {
      let mut range = None;
      let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
      while let Some(Ok(line)) = lines.next() {
        if line.is_empty() { break; }
        if let Some(value) = line.to_ascii_lowercase().strip_prefix("range: bytes=") { range = value.trim_end_matches('-').parse::<usize>().ok(); }
      }
      kept.lock().unwrap().push(range.map_or("whole".to_string(), |from| from.to_string()));
      let mut stream = stream;
      let from = range.unwrap_or(0).min(body.len());
      let head = match range {
        Some(_) => format!("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {from}-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len() - 1, body.len(), body.len() - from),
        None => format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()),
      };
      let _ = stream.write_all(head.as_bytes());
      let _ = stream.write_all(&body[from..]);
    });
    (base, asked)
  }

  fn folder(name: &str) -> PathBuf {
    let folder = std::env::temp_dir().join(format!("typenova-fetch-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&folder);
    folder
  }

  #[test]
  fn an_unfinished_download_is_continued_and_the_whole_file_is_checked() {
    let body: Vec<u8> = (0..300_000u32).map(|n| (n % 251) as u8).collect();
    let (base, asked) = serve_file(body.clone());
    let folder = folder("resume");
    let to = folder.join("model.gguf");
    fs::create_dir_all(&folder).unwrap();
    fs::write(part_of(&to), &body[..120_000]).unwrap();
    let sum = sha(&body);
    let wanted = Wanted { url: &format!("{base}/model.gguf"), size: body.len() as u64, sum: &sum };
    let seen = Mutex::new(Vec::new());
    assert_eq!(fetch(&wanted, &to, &AtomicBool::new(false), &|done| seen.lock().unwrap().push(done)), Ok(true));
    assert_eq!(fs::read(&to).unwrap(), body);
    assert!(!part_of(&to).exists());
    assert_eq!(*asked.lock().unwrap(), vec!["120000".to_string()]);
    assert_eq!(seen.lock().unwrap().first(), Some(&120_000));
    assert_eq!(seen.lock().unwrap().last(), Some(&(body.len() as u64)));
    fs::remove_dir_all(&folder).unwrap();
  }

  #[test]
  fn a_wrong_file_is_thrown_away_and_a_cancelled_one_is_kept_for_later() {
    let (base, _) = serve_file(b"not the model".to_vec());
    let folder = folder("wrong");
    let to = folder.join("model.gguf");
    let wrong = Wanted { url: &base, size: 13, sum: &"0".repeat(64) };
    assert_eq!(fetch(&wrong, &to, &AtomicBool::new(false), &|_| {}), Err("checksum".into()));
    assert!(!to.exists() && !part_of(&to).exists());
    let sum = sha(b"not the model");
    let right = Wanted { url: &base, size: 13, sum: &sum };
    assert_eq!(fetch(&right, &to, &AtomicBool::new(true), &|_| {}), Ok(false));
    assert!(!to.exists() && part_of(&to).exists(), "the part stays to be continued");
    let short = Wanted { url: &base, size: 20, sum: &sum };
    assert_eq!(fetch(&short, &to, &AtomicBool::new(false), &|_| {}), Err("the download broke off".into()));
    fs::remove_dir_all(&folder).unwrap();
  }
}
