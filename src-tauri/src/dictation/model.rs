//! The language model of the dictation. It is not in the installer: the person downloads it once, when they first dictate, into the application data.
//! The files are those of one fixed revision, and each must have the checksum written here, or it is thrown away.

use sha2::{Digest, Sha256};
use std::{fs, io::{Read, Write}, path::{Path, PathBuf}, sync::atomic::{AtomicBool, AtomicU32, Ordering}, time::{Duration, Instant}};

struct Part { from: &'static str, name: &'static str, size: u64, sum: &'static str }

const SOURCE: &str = "https://huggingface.co/onnx-community/whisper-small/resolve/36050c46d777d46dc4b5f43f6d90574fc38f8732";
const PARTS: [Part; 3] = [
  Part { from: "tokenizer.json", name: "tokenizer.json", size: 2_480_466, sum: "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566" },
  Part { from: "onnx/encoder_model_int8.onnx", name: "encoder_model_int8.onnx", size: 92_326_127, sum: "2601c9eb2d345c5916d4576d36f663a7c96589740fb2273828c48c3fc2c7db75" },
  Part { from: "onnx/decoder_model_merged_int8.onnx", name: "decoder_model_merged_int8.onnx", size: 156_750_845, sum: "ec07c3cbb64172c39791e26ee870a65ac22b458c36722bfe2776b3dbf741e0c9" },
];

pub fn folder(data: &Path) -> PathBuf { data.join("dictation-model") }
pub fn size() -> u64 { PARTS.iter().map(|part| part.size).sum() }
fn whole(path: &Path, part: &Part) -> bool { fs::metadata(path).is_ok_and(|file| file.is_file() && file.len() == part.size) }
pub fn installed(folder: &Path) -> bool { PARTS.iter().all(|part| whole(&folder.join(part.name), part)) }

/// Files a download has not finished (each has a name of its own); one that is still being written cannot be removed and stays.
fn clear_unfinished(folder: &Path) {
  for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
    let name = entry.file_name().to_string_lossy().into_owned();
    if name.ends_with(".part") && PARTS.iter().any(|part| name.starts_with(part.name)) { let _ = fs::remove_file(entry.path()); }
  }
}

fn source() -> String {
  // For the end-to-end tests only (a debug build): a server on this computer that has the files.
  #[cfg(debug_assertions)]
  if let Some(url) = std::env::var("TYPENOVA_E2E_WHISPER_URL").ok().filter(|url| url.starts_with("http://127.0.0.1:")) { return url; }
  SOURCE.into()
}

/// Downloads what is missing. `Ok(false)` when it was cancelled; the files that are complete stay for the next time.
pub fn download(folder: &Path, cancel: &AtomicBool, progress: &dyn Fn(u64)) -> Result<bool, String> { download_from(&source(), folder, cancel, progress) }

fn download_from(source: &str, folder: &Path, cancel: &AtomicBool, progress: &dyn Fn(u64)) -> Result<bool, String> {
  static NUMBER: AtomicU32 = AtomicU32::new(0);
  let number = NUMBER.fetch_add(1, Ordering::Relaxed);
  fs::create_dir_all(folder).map_err(|error| error.to_string())?;
  clear_unfinished(folder);
  let agent = ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(20)).timeout_read(Duration::from_secs(40)).build();
  let mut before = 0;
  for part in &PARTS {
    let path = folder.join(part.name);
    if !whole(&path, part) {
      let unfinished = folder.join(format!("{}.{number}.part", part.name));
      let result = fetch(&agent, &format!("{source}/{}", part.from), &unfinished, part, cancel, &|done| progress(before + done));
      if !matches!(result, Ok(true)) { let _ = fs::remove_file(&unfinished); return result; }
      fs::rename(&unfinished, &path).map_err(|error| error.to_string())?;
    }
    before += part.size;
    progress(before);
  }
  Ok(true)
}

fn fetch(agent: &ureq::Agent, url: &str, to: &Path, part: &Part, cancel: &AtomicBool, progress: &dyn Fn(u64)) -> Result<bool, String> {
  let answer = agent.get(url).call().map_err(|error| match error { ureq::Error::Status(code, _) => format!("HTTP {code}"), other => other.to_string() })?;
  // Never more than the file is long: an answer that does not end would fill the disk.
  let mut from = answer.into_reader().take(part.size + 1);
  let mut file = fs::File::create(to).map_err(|error| error.to_string())?;
  let (mut sum, mut done, mut told) = (Sha256::new(), 0u64, Instant::now());
  let mut buffer = vec![0u8; 128 * 1024];
  loop {
    if cancel.load(Ordering::Relaxed) { return Ok(false); }
    let count = from.read(&mut buffer).map_err(|error| error.to_string())?;
    if count == 0 { break; }
    file.write_all(&buffer[..count]).map_err(|error| error.to_string())?;
    sum.update(&buffer[..count]);
    done += count as u64;
    if told.elapsed() > Duration::from_millis(150) { told = Instant::now(); progress(done); }
  }
  file.sync_all().map_err(|error| error.to_string())?;
  let found: String = sum.finalize().iter().map(|byte| format!("{byte:02x}")).collect();
  if done != part.size || found != part.sum { return Err("checksum".into()); }
  Ok(true)
}

/// Removes the files of the model and nothing else.
pub fn remove(folder: &Path) -> Result<(), String> {
  for part in &PARTS {
    let path = folder.join(part.name);
    if path.exists() { fs::remove_file(path).map_err(|error| error.to_string())?; }
  }
  clear_unfinished(folder);
  let _ = fs::remove_dir(folder);
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::{io::{BufRead, BufReader}, net::TcpListener};

  #[test]
  fn a_wrong_file_is_thrown_away_and_a_cancelled_download_leaves_nothing() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let source = format!("http://{}", listener.local_addr().unwrap());
    std::thread::spawn(move || for stream in listener.incoming().flatten() {
      let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
      while lines.next().is_some_and(|line| line.is_ok_and(|line| !line.is_empty())) {}
      let mut stream = stream;
      let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nwrong");
    });
    let folder = std::env::temp_dir().join(format!("typenova-dictation-{}", std::process::id()));
    assert_eq!(download_from(&source, &folder, &AtomicBool::new(false), &|_| {}), Err("checksum".into()));
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 0);
    assert_eq!(download_from(&source, &folder, &AtomicBool::new(true), &|_| {}), Ok(false));
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 0);
    assert!(!installed(&folder));
    fs::write(folder.join("mine.txt"), "x").unwrap();
    remove(&folder).unwrap();
    assert!(folder.join("mine.txt").exists(), "only the files of the model go");
    fs::remove_dir_all(&folder).unwrap();
  }
}
