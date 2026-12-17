//! Servers over FTP and FTPS (TLS asked for on the plain port): connections kept by an id, folders listed, made, renamed and removed, and
//! files sent and fetched with their progress. A transfer has a connection of its own, so the folders can still be browsed while it runs.
//! A local file is read or written only inside the folders open in TypeNova (the file system scope); the password of a saved server is read
//! from the sealed store and never comes back to the page.
pub mod host;
mod path;

use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::ToSocketAddrs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use suppaftp::list::{File as Listed, ListParser};
use suppaftp::native_tls::TlsConnector;
use suppaftp::{FtpError, FtpStream, Mode, NativeTlsConnector, NativeTlsFtpStream};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::FsExt;
use zeroize::Zeroizing;

pub use path::{join, parent};

const TIMEOUT: Duration = Duration::from_secs(20);
const CHUNK: usize = 64 * 1024;

/// How a server is reached.
#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Security {
  /// Plain FTP: the password and the files go unencrypted.
  None,
  /// TLS asked for on the plain port (AUTH TLS); refused by the server, nothing is sent.
  Explicit,
  /// TLS when the server offers it, plain otherwise.
  Try,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Target {
  pub host: String,
  pub port: u16,
  pub user: String,
  /// The password typed for this connection; when it is missing, the one stored for `site` is used.
  pub password: Option<String>,
  /// The id of a saved server whose password is in the sealed store.
  pub site: Option<String>,
  pub security: Security,
  /// Active mode instead of passive (rarely needed: the server connects back to this computer).
  #[serde(default)]
  pub active: bool,
  /// The person agreed to a certificate this computer does not trust (one the server signed itself, or for another name).
  #[serde(default)]
  pub trust: bool,
}

enum Conn {
  Plain(FtpStream),
  Tls(NativeTlsFtpStream),
}

/// Runs the same code on either kind of connection.
macro_rules! on {
  ($conn:expr, $stream:ident => $body:expr) => {
    match $conn {
      Conn::Plain($stream) => $body,
      Conn::Tls($stream) => $body,
    }
  };
}

struct Session {
  target: Target,
  password: Zeroizing<String>,
  conn: Option<Conn>,
  secure: bool,
}

fn sessions() -> &'static Mutex<HashMap<String, Arc<Mutex<Session>>>> {
  static MAP: OnceLock<Mutex<HashMap<String, Arc<Mutex<Session>>>>> = OnceLock::new();
  MAP.get_or_init(Default::default)
}

fn cancels() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
  static MAP: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
  MAP.get_or_init(Default::default)
}

/// What the server said, in words a person can read (the reply of the server is kept, it is often the only explanation).
fn says(error: FtpError) -> String {
  match error {
    FtpError::UnexpectedResponse(response) => {
      let text = String::from_utf8_lossy(&response.body).trim().to_string();
      if text.is_empty() { format!("the server refused ({:?})", response.status) } else { text }
    }
    FtpError::ConnectionError(error) => format!("connection: {error}"),
    FtpError::SecureError(error) => format!("TLS: {}", error.trim_start_matches("Secure error: ")),
    other => other.to_string(),
  }
}

fn password_for(app: &AppHandle, target: &Target) -> Result<Zeroizing<String>, String> {
  if let Some(password) = &target.password { return Ok(Zeroizing::new(password.clone())); }
  if let Some(site) = &target.site {
    if let Some(stored) = crate::secrets::read_secret(app, &format!("ftp-password-{site}")) { return Ok(stored); }
  }
  // A server without a password (an anonymous one) is asked with an empty one.
  Ok(Zeroizing::new(String::new()))
}

fn plain(target: &Target) -> Result<FtpStream, String> {
  let address = (target.host.trim(), target.port).to_socket_addrs().map_err(|error| format!("{}: {error}", target.host))?.next().ok_or("the server has no address")?;
  let stream = FtpStream::connect_timeout(address, TIMEOUT).map_err(says)?;
  stream.get_ref().set_read_timeout(Some(TIMEOUT)).ok();
  Ok(stream)
}

fn open(target: &Target, password: &str) -> Result<(Conn, bool, Option<String>), String> {
  let user = if target.user.trim().is_empty() { "anonymous" } else { target.user.trim() };
  // The error says whether the server refused TLS (then "when it can" goes on without it) or TLS itself failed (never a reason to go on unencrypted).
  let connect_tls = || -> Result<NativeTlsFtpStream, (bool, String)> {
    let address = (target.host.trim(), target.port).to_socket_addrs().map_err(|error| (false, format!("{}: {error}", target.host)))?.next().ok_or((false, "the server has no address".to_string()))?;
    let stream = NativeTlsFtpStream::connect_timeout(address, TIMEOUT).map_err(|error| (false, says(error)))?;
    let connector = NativeTlsConnector::from(TlsConnector::builder().danger_accept_invalid_certs(target.trust).danger_accept_invalid_hostnames(target.trust).build().map_err(|error| (false, error.to_string()))?);
    stream.into_secure(connector, target.host.trim()).map_err(|error| (matches!(error, FtpError::UnexpectedResponse(_)), says(error)))
  };
  let (mut conn, secure) = match target.security {
    Security::None => (Conn::Plain(plain(target)?), false),
    Security::Explicit => (Conn::Tls(connect_tls().map_err(|(_, error)| error)?), true),
    Security::Try => match connect_tls() { Ok(stream) => (Conn::Tls(stream), true), Err((true, _)) => (Conn::Plain(plain(target)?), false), Err((false, error)) => return Err(error) },
  };
  let welcome = on!(&conn, s => s.get_welcome_msg().map(str::to_string));
  on!(&mut conn, s => {
    s.login(user, password).map_err(says)?;
    s.set_mode(if target.active { Mode::Active } else { Mode::Passive });
    s.set_passive_nat_workaround(true);
    s.transfer_type(suppaftp::types::FileType::Binary).map_err(says)?;
  });
  Ok((conn, secure, welcome))
}

/// The connection of a session, opened again when the server closed it (servers drop a connection left alone for some minutes).
fn live(session: &mut Session) -> Result<&mut Conn, String> {
  let alive = match session.conn.as_mut() { Some(conn) => on!(conn, s => s.noop().is_ok()), None => false };
  if !alive {
    let (conn, secure, _) = open(&session.target, &session.password)?;
    session.conn = Some(conn);
    session.secure = secure;
  }
  Ok(session.conn.as_mut().expect("opened above"))
}

fn session(id: &str) -> Result<Arc<Mutex<Session>>, String> {
  sessions().lock().map_err(|_| "busy")?.get(id).cloned().ok_or_else(|| "not connected".to_string())
}

fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> impl std::future::Future<Output = Result<T, String>> {
  async move { tauri::async_runtime::spawn_blocking(work).await.map_err(|error| error.to_string())? }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connected {
  session: String,
  home: String,
  secure: bool,
  welcome: Option<String>,
}

#[tauri::command]
pub async fn ftp_connect(app: AppHandle, target: Target) -> Result<Connected, String> {
  let password = password_for(&app, &target)?;
  blocking(move || {
    let (mut conn, secure, welcome) = open(&target, &password)?;
    let home = on!(&mut conn, s => s.pwd().unwrap_or_else(|_| "/".into()));
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let id = format!("s{}", NEXT.fetch_add(1, Ordering::Relaxed));
    sessions().lock().map_err(|_| "busy")?.insert(id.clone(), Arc::new(Mutex::new(Session { target, password, conn: Some(conn), secure })));
    Ok(Connected { session: id, home: if home.is_empty() { "/".into() } else { home }, secure, welcome })
  }).await
}

#[tauri::command]
pub async fn ftp_disconnect(session: String) -> Result<(), String> {
  let Some(found) = sessions().lock().map_err(|_| "busy")?.remove(&session) else { return Ok(()) };
  blocking(move || {
    if let Ok(mut held) = found.lock() { if let Some(mut conn) = held.conn.take() { on!(&mut conn, s => { let _ = s.quit(); }); } }
    Ok(())
  }).await
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
  pub name: String,
  pub dir: bool,
  pub link: bool,
  pub size: u64,
  /// Milliseconds since 1970, or 0 when the server did not say.
  pub modified: u64,
}

fn entry(file: &Listed) -> Entry {
  let modified = file.modified().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
  Entry { name: file.name().to_string(), dir: file.is_directory(), link: file.is_symlink(), size: file.size() as u64, modified }
}

/// The lines of a listing read as entries: machine listings (MLSD), then the Unix and the DOS formats; "." and ".." are left out.
pub fn read_listing(lines: &[String], machine: bool) -> Vec<Entry> {
  let mut out: Vec<Entry> = lines.iter().filter_map(|line| {
    let parsed = if machine { ListParser::parse_mlsd(line).ok() } else { ListParser::parse_posix(line).or_else(|_| ListParser::parse_dos(line)).ok() };
    parsed.map(|file| entry(&file))
  }).filter(|entry| entry.name != "." && entry.name != ".." && !entry.name.is_empty()).collect();
  out.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
  out
}

fn list_in(conn: &mut Conn, path: &str) -> Result<Vec<Entry>, String> {
  on!(conn, s => {
    s.cwd(path).map_err(says)?;
    let machine = s.feat().map(|features| features.contains_key("MLSD")).unwrap_or(false);
    let lines = if machine { s.mlsd(None) } else { s.list(None) }.map_err(says)?;
    Ok(read_listing(&lines, machine))
  })
}

#[tauri::command]
pub async fn ftp_list(session: String, path: String) -> Result<Vec<Entry>, String> {
  let found = self::session(&session)?;
  blocking(move || { let mut held = found.lock().map_err(|_| "busy")?; list_in(live(&mut held)?, &path) }).await
}

#[tauri::command]
pub async fn ftp_mkdir(session: String, path: String) -> Result<(), String> {
  let found = self::session(&session)?;
  blocking(move || { let mut held = found.lock().map_err(|_| "busy")?; on!(live(&mut held)?, s => s.mkdir(&path).map_err(says)) }).await
}

#[tauri::command]
pub async fn ftp_rename(session: String, from: String, to: String) -> Result<(), String> {
  let found = self::session(&session)?;
  blocking(move || { let mut held = found.lock().map_err(|_| "busy")?; on!(live(&mut held)?, s => s.rename(&from, &to).map_err(says)) }).await
}

/// Removes a file, or a folder with all it holds (from the deepest entries up).
fn remove_in(conn: &mut Conn, path: &str, dir: bool, depth: usize) -> Result<(), String> {
  if !dir { return on!(conn, s => s.rm(path).map_err(says)); }
  if depth > 64 { return Err("the folder is nested too deep".into()); }
  for child in list_in(conn, path)? {
    if child.link { on!(conn, s => s.rm(join(path, &child.name)).map_err(says))?; continue; }
    remove_in(conn, &join(path, &child.name), child.dir, depth + 1)?;
  }
  on!(conn, s => { let _ = s.cwd(parent(path)); s.rmdir(path).map_err(says) })
}

#[tauri::command]
pub async fn ftp_remove(session: String, path: String, dir: bool) -> Result<(), String> {
  if path == "/" || path.trim().is_empty() { return Err("the root of the server is not removed".into()); }
  let found = self::session(&session)?;
  blocking(move || { let mut held = found.lock().map_err(|_| "busy")?; remove_in(live(&mut held)?, &path, dir, 0) }).await
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
  done: u64,
  total: u64,
  /// Bytes a second over the last moments.
  speed: u64,
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
  Download,
  Upload,
}

/// What to do when the file is already at the target: write it anew, or go on from where an earlier transfer stopped.
#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Existing {
  Overwrite,
  Resume,
}

/// A local file may be read or written only inside the folders open in TypeNova (or a file the app itself granted, as a copy opened for editing).
fn allowed_local(app: &AppHandle, path: &Path, writing: bool) -> Result<PathBuf, String> {
  let path = PathBuf::from(path);
  if path.components().any(|part| matches!(part, std::path::Component::ParentDir)) { return Err("the local path climbs out of its folder".into()); }
  let checked = if writing && !path.exists() { path.parent().map(Path::to_path_buf).ok_or("no folder")? } else { path.clone() };
  if !app.fs_scope().is_allowed(&checked) && !app.fs_scope().is_allowed(&path) { return Err("the local folder is not open in TypeNova".into()); }
  Ok(path)
}

struct Meter<'a> {
  channel: &'a Channel<Progress>,
  total: u64,
  done: u64,
  last: Instant,
  last_done: u64,
  speed: u64,
}

impl Meter<'_> {
  fn add(&mut self, bytes: usize) {
    self.done += bytes as u64;
    let passed = self.last.elapsed();
    if passed >= Duration::from_millis(250) || self.done >= self.total {
      let now = ((self.done - self.last_done) as f64 / passed.as_secs_f64().max(0.001)) as u64;
      self.speed = if self.speed == 0 { now } else { (self.speed * 3 + now) / 4 };
      self.last = Instant::now();
      self.last_done = self.done;
      let _ = self.channel.send(Progress { done: self.done, total: self.total, speed: self.speed });
    }
  }
}

fn copy(mut from: impl Read, mut to: impl Write, meter: &mut Meter, stop: &AtomicBool) -> Result<(), String> {
  let mut buffer = vec![0u8; CHUNK];
  loop {
    if stop.load(Ordering::Relaxed) { return Err("stopped".into()); }
    let read = from.read(&mut buffer).map_err(|error| error.to_string())?;
    if read == 0 { return Ok(()); }
    to.write_all(&buffer[..read]).map_err(|error| error.to_string())?;
    meter.add(read);
  }
}

fn transfer(conn: &mut Conn, direction: Direction, remote: &str, local: &Path, existing: Existing, channel: &Channel<Progress>, stop: &AtomicBool) -> Result<u64, String> {
  on!(conn, s => {
    match direction {
      Direction::Download => {
        let total = s.size(remote).map(|size| size as u64).unwrap_or(0);
        let mut offset = 0;
        let file = if existing == Existing::Resume && local.exists() {
          offset = std::fs::metadata(local).map(|m| m.len()).unwrap_or(0);
          if offset > 0 && offset < total { s.resume_transfer(offset as usize).map_err(says)?; } else { offset = 0; }
          let mut file = OpenOptions::new().write(true).open(local).map_err(|error| error.to_string())?;
          file.seek(SeekFrom::Start(offset)).map_err(|error| error.to_string())?;
          file.set_len(offset).map_err(|error| error.to_string())?;
          file
        } else { File::create(local).map_err(|error| error.to_string())? };
        let mut meter = Meter { channel, total, done: offset, last: Instant::now(), last_done: offset, speed: 0 };
        let mut stream = s.retr_as_stream(remote).map_err(says)?;
        let copied = copy(&mut stream, std::io::BufWriter::new(file), &mut meter, stop);
        if copied.is_err() { let _ = s.abort(stream); return copied.map(|_| 0); }
        stream.finish().map_err(says)?;
        Ok(meter.done)
      }
      Direction::Upload => {
        let total = std::fs::metadata(local).map(|m| m.len()).map_err(|error| error.to_string())?;
        let mut file = File::open(local).map_err(|error| error.to_string())?;
        let mut offset = 0;
        let mut stream = if existing == Existing::Resume {
          offset = s.size(remote).map(|size| size as u64).unwrap_or(0);
          if offset > 0 && offset < total { file.seek(SeekFrom::Start(offset)).map_err(|error| error.to_string())?; s.append_with_stream(remote).map_err(says)? }
          else { offset = 0; s.put_with_stream(remote).map_err(says)? }
        } else { s.put_with_stream(remote).map_err(says)? };
        let mut meter = Meter { channel, total, done: offset, last: Instant::now(), last_done: offset, speed: 0 };
        let copied = copy(std::io::BufReader::new(file), &mut stream, &mut meter, stop);
        if copied.is_err() { let _ = s.abort(stream); return copied.map(|_| 0); }
        stream.finish().map_err(says)?;
        Ok(meter.done)
      }
    }
  })
}

/// Sends or fetches one file over a connection of its own; the progress goes to `on_progress`, and `ftp_cancel` with the same id stops it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn ftp_transfer(app: AppHandle, session: String, id: String, direction: Direction, remote: String, local: String, existing: Existing, on_progress: Channel<Progress>) -> Result<u64, String> {
  let local = allowed_local(&app, Path::new(&local), direction == Direction::Download)?;
  let found = self::session(&session)?;
  let (target, password) = { let held = found.lock().map_err(|_| "busy")?; (held.target.clone(), held.password.clone()) };
  let stop = Arc::new(AtomicBool::new(false));
  cancels().lock().map_err(|_| "busy")?.insert(id.clone(), stop.clone());
  let result = blocking(move || {
    let (mut conn, _, _) = open(&target, &password)?;
    let done = transfer(&mut conn, direction, &remote, &local, existing, &on_progress, &stop);
    on!(&mut conn, s => { let _ = s.quit(); });
    done
  }).await;
  if let Ok(mut map) = cancels().lock() { map.remove(&id); }
  result
}

#[tauri::command]
pub fn ftp_cancel(id: String) {
  if let Ok(map) = cancels().lock() { if let Some(stop) = map.get(&id) { stop.store(true, Ordering::Relaxed); } }
}

/// A folder for copies of server files opened for editing (in the app's cache, granted to the file system scope), one per session and path.
#[tauri::command]
pub fn ftp_edit_copy(app: AppHandle, session: String, remote: String) -> Result<String, String> {
  let name = remote.rsplit('/').next().filter(|name| !name.is_empty()).ok_or("no file name")?;
  if name.contains(['\\', ':']) || name == ".." { return Err("a strange file name".into()); }
  let hash = remote.bytes().fold(0xcbf29ce484222325u64, |hash, byte| (hash ^ byte as u64).wrapping_mul(0x100000001b3));
  let folder = app.path().app_cache_dir().map_err(|error| error.to_string())?.join("ftp-edit").join(format!("{session}-{hash:x}"));
  std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
  let file = folder.join(name);
  app.fs_scope().allow_directory(&folder, false).map_err(|error| error.to_string())?;
  Ok(file.to_string_lossy().into_owned())
}

/** Copies of server files are not kept after the program ends (what was typed in them is in the editor's own recovery). */
pub fn clean_edit_copies(app: &AppHandle) {
  // A second launch ends at once and must not take the copies of the one that runs.
  if !crate::cache_cleanup::owns_profile() { return; }
  if let Ok(folder) = app.path().app_cache_dir() { let _ = std::fs::remove_dir_all(folder.join("ftp-edit")); }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn listings_of_unix_dos_and_machine_servers_are_read_folders_first() {
    let unix = vec![
      "drwxr-xr-x    2 ftp      ftp          4096 Dec 01 10:20 site".to_string(),
      "-rw-r--r--    1 ftp      ftp           120 Dec 01 10:20 index.html".to_string(),
      "-rw-r--r--    1 ftp      ftp             5 Jan 02  2024 A file with spaces.txt".to_string(),
      "drwxr-xr-x    2 ftp      ftp          4096 Dec 01 10:20 .".to_string(),
    ];
    let read = read_listing(&unix, false);
    assert_eq!(read.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), ["site", "A file with spaces.txt", "index.html"]);
    assert!(read[0].dir && !read[1].dir);
    assert_eq!(read[2].size, 120);
    let dos = vec!["12-01-24  10:20AM       <DIR>          www".to_string(), "12-01-24  10:21AM                  42 note.md".to_string()];
    let read = read_listing(&dos, false);
    assert_eq!((read[0].name.as_str(), read[0].dir, read[1].size), ("www", true, 42));
    let machine = vec!["type=dir;modify=20241201102000; docs".to_string(), "type=file;size=7;modify=20241201102000; a.txt".to_string(), "type=cdir; .".to_string()];
    let read = read_listing(&machine, true);
    assert_eq!(read.len(), 2);
    assert_eq!((read[0].name.as_str(), read[0].dir, read[1].size), ("docs", true, 7));
    assert!(read[1].modified > 0);
  }
}
