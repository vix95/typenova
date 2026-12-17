//! A folder of this computer shared over FTP with the other computers of the network (Wi-Fi, LAN), while the person keeps it switched on.
//! One user with a password (required), reading only or also writing; the paths of the server never leave the shared folder (a path is
//! resolved and checked after every "..", and a link that leads out is refused). Passive mode only; a few connections at once.
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Seek, SeekFrom, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::AppHandle;
use tauri_plugin_fs::FsExt;

const MAX_CONNECTIONS: usize = 8;
const MAX_FAILED_LOGINS: u32 = 3;
const IDLE: Duration = Duration::from_secs(600);

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct HostSettings {
  pub folder: String,
  pub user: String,
  pub password: String,
  pub write: bool,
  pub port: u16,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct HostEvent {
  /// "connected", "left", "login", "refused", "sent", "received", "removed", "made", "renamed", "error".
  pub kind: String,
  pub peer: String,
  pub text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
  pub port: u16,
  /// The addresses other computers of the network reach this one at.
  pub addresses: Vec<String>,
}

struct Running {
  stop: Arc<AtomicBool>,
  port: u16,
}

fn running() -> &'static Mutex<Option<Running>> {
  static NOW: OnceLock<Mutex<Option<Running>>> = OnceLock::new();
  NOW.get_or_init(Default::default)
}

/// The address of this computer in its network: the one a packet to the outside would leave from (nothing is sent).
fn network_address() -> Option<IpAddr> {
  let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
  socket.connect("192.0.2.1:9").ok()?;
  socket.local_addr().ok().map(|address| address.ip()).filter(|ip| !ip.is_loopback() && !ip.is_unspecified())
}

/// A path of the server ("/a/../b") as a path in the shared folder, or None when it would lead out of it.
pub fn resolve(root: &Path, cwd: &str, asked: &str) -> Option<(String, PathBuf)> {
  let joined = if asked.starts_with('/') { asked.to_string() } else { format!("{}/{}", cwd.trim_end_matches('/'), asked) };
  let mut parts: Vec<&str> = Vec::new();
  for part in joined.split('/') {
    match part { "" | "." => {}, ".." => { parts.pop(); }, name => { if name.contains(['\\', ':']) || name.contains('\0') { return None; } parts.push(name); } }
  }
  let virtual_path = format!("/{}", parts.join("/"));
  let mut real = root.to_path_buf();
  for part in &parts { real.push(part); }
  if real.components().any(|component| matches!(component, Component::ParentDir)) { return None; }
  // A link inside the folder must not lead out of it.
  if let Ok(found) = real.canonicalize() { if !found.starts_with(root) { return None; } }
  Some((virtual_path, real))
}

/// The date of a time, for listings: (year, month, day, hour, minute).
fn civil(time: SystemTime) -> (i64, u32, u32, u32, u32) {
  let seconds = time.duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
  let days = seconds.div_euclid(86_400);
  let rest = seconds.rem_euclid(86_400);
  let z = days + 719_468;
  let era = z.div_euclid(146_097);
  let doe = z - era * 146_097;
  let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
  let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  let mp = (5 * doy + 2) / 153;
  let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
  let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
  let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
  (year, month, day, (rest / 3600) as u32, ((rest % 3600) / 60) as u32)
}

const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

pub fn list_line(name: &str, meta: &fs::Metadata) -> String {
  let (year, month, day, _, _) = civil(meta.modified().unwrap_or(UNIX_EPOCH));
  let kind = if meta.is_dir() { 'd' } else { '-' };
  let size = if meta.is_dir() { 0 } else { meta.len() };
  format!("{kind}rw-r--r--   1 owner    group    {size:>12} {} {day:>2}  {year} {name}", MONTHS[(month - 1) as usize])
}

pub fn facts_line(name: &str, meta: &fs::Metadata) -> String {
  let (year, month, day, hour, minute) = civil(meta.modified().unwrap_or(UNIX_EPOCH));
  let kind = if meta.is_dir() { "dir" } else { "file" };
  format!("type={kind};size={};modify={year:04}{month:02}{day:02}{hour:02}{minute:02}00; {name}", if meta.is_dir() { 0 } else { meta.len() })
}

/// Two texts compared in a time that does not depend on where they differ.
fn same(a: &str, b: &str) -> bool {
  let (a, b) = (a.as_bytes(), b.as_bytes());
  let mut diff = a.len() ^ b.len();
  for index in 0..a.len().max(b.len()) { diff |= (a.get(index).copied().unwrap_or(0) ^ b.get(index).copied().unwrap_or(0)) as usize; }
  diff == 0
}

struct Client {
  control: TcpStream,
  peer: String,
  root: PathBuf,
  settings: HostSettings,
  events: Channel<HostEvent>,
  cwd: String,
  named: Option<String>,
  logged: bool,
  failed: u32,
  passive: Option<TcpListener>,
  offset: u64,
  rename_from: Option<PathBuf>,
}

impl Client {
  fn reply(&mut self, text: &str) -> std::io::Result<()> { self.control.write_all(format!("{text}\r\n").as_bytes()) }
  fn tell(&self, kind: &str, text: impl Into<String>) { let _ = self.events.send(HostEvent { kind: kind.into(), peer: self.peer.clone(), text: text.into() }); }

  fn open_passive(&mut self, extended: bool) -> std::io::Result<()> {
    let listener = TcpListener::bind("0.0.0.0:0")?;
    let port = listener.local_addr()?.port();
    let ip = match self.control.local_addr()?.ip() { IpAddr::V4(ip) => ip, IpAddr::V6(_) => Ipv4Addr::LOCALHOST };
    self.passive = Some(listener);
    if extended { self.reply(&format!("229 Entering Extended Passive Mode (|||{port}|)")) }
    else { let [a, b, c, d] = ip.octets(); self.reply(&format!("227 Entering Passive Mode ({a},{b},{c},{d},{},{})", port >> 8, port & 255)) }
  }

  /// The data connection of the passive listener; only the computer of this client may connect to it.
  fn data(&mut self) -> Option<TcpStream> {
    let listener = self.passive.take()?;
    listener.set_nonblocking(false).ok()?;
    let peer_ip = self.control.peer_addr().ok()?.ip();
    let (stream, from) = listener.accept().ok()?;
    if from.ip() != peer_ip { return None; }
    stream.set_read_timeout(Some(IDLE)).ok();
    Some(stream)
  }

  fn with_data(&mut self, work: impl FnOnce(&mut TcpStream) -> std::io::Result<()>) -> std::io::Result<()> {
    self.reply("150 Opening the data connection")?;
    let Some(mut data) = self.data() else { return self.reply("425 No data connection") };
    match work(&mut data) { Ok(()) => { drop(data); self.reply("226 Done") } Err(error) => { drop(data); self.reply(&format!("451 {error}")) } }
  }

  fn path(&self, asked: &str) -> Option<(String, PathBuf)> { resolve(&self.root, &self.cwd, if asked.is_empty() { "." } else { asked }) }

  fn listing(&mut self, asked: &str, machine: bool) -> std::io::Result<()> {
    let asked = asked.split_whitespace().filter(|part| !part.starts_with('-')).collect::<Vec<_>>().join(" ");
    let Some((_, real)) = self.path(&asked) else { return self.reply("550 Not available") };
    let Ok(entries) = fs::read_dir(&real) else { return self.reply("550 Not a folder") };
    let mut lines = String::new();
    for entry in entries.flatten() {
      let Ok(meta) = entry.metadata() else { continue };
      let name = entry.file_name().to_string_lossy().into_owned();
      lines.push_str(&if machine { facts_line(&name, &meta) } else { list_line(&name, &meta) });
      lines.push_str("\r\n");
    }
    self.with_data(|data| data.write_all(lines.as_bytes()))
  }

  fn send_file(&mut self, asked: &str) -> std::io::Result<()> {
    let Some((virtual_path, real)) = self.path(asked) else { return self.reply("550 Not available") };
    let Ok(mut file) = File::open(&real) else { return self.reply("550 No such file") };
    if !real.is_file() { return self.reply("550 Not a file") }
    let offset = std::mem::take(&mut self.offset);
    file.seek(SeekFrom::Start(offset))?;
    self.with_data(|data| std::io::copy(&mut file, data).map(|_| ()))?;
    self.tell("sent", virtual_path);
    Ok(())
  }

  fn receive_file(&mut self, asked: &str, append: bool) -> std::io::Result<()> {
    if !self.settings.write { return self.reply("550 The folder is shared for reading only") }
    let Some((virtual_path, real)) = self.path(asked) else { return self.reply("550 Not available") };
    let offset = std::mem::take(&mut self.offset);
    let opened = if append { OpenOptions::new().create(true).append(true).open(&real) } else if offset > 0 { OpenOptions::new().write(true).open(&real) } else { File::create(&real) };
    let Ok(mut file) = opened else { return self.reply("550 It cannot be written") };
    if offset > 0 && !append { file.seek(SeekFrom::Start(offset))?; file.set_len(offset)?; }
    self.with_data(|data| std::io::copy(data, &mut file).map(|_| ()))?;
    self.tell("received", virtual_path);
    Ok(())
  }

  fn write_command(&mut self, verb: &str, argument: &str) -> std::io::Result<()> {
    if !self.settings.write { return self.reply("550 The folder is shared for reading only") }
    let Some((virtual_path, real)) = self.path(argument) else { return self.reply("550 Not available") };
    if virtual_path == "/" { return self.reply("550 Not the shared folder itself") }
    let done = match verb {
      "DELE" => fs::remove_file(&real).map(|_| ("removed", format!("250 Deleted"))),
      "RMD" | "XRMD" => fs::remove_dir(&real).map(|_| ("removed", format!("250 Removed"))),
      "MKD" | "XMKD" => fs::create_dir(&real).map(|_| ("made", format!("257 \"{virtual_path}\" created"))),
      "RNFR" => { if real.exists() { self.rename_from = Some(real); return self.reply("350 Ready for the new name") } return self.reply("550 No such file") }
      "RNTO" => match self.rename_from.take() { Some(from) => fs::rename(from, &real).map(|_| ("renamed", "250 Renamed".to_string())), None => return self.reply("503 RNFR first") },
      _ => return self.reply("502 Not implemented"),
    };
    match done { Ok((kind, answer)) => { self.tell(kind, virtual_path); self.reply(&answer) } Err(error) => self.reply(&format!("550 {error}")) }
  }

  fn handle(&mut self, line: &str) -> std::io::Result<bool> {
    let (verb, argument) = match line.split_once(' ') { Some((verb, rest)) => (verb.to_ascii_uppercase(), rest.trim_end().to_string()), None => (line.trim().to_ascii_uppercase(), String::new()) };
    match verb.as_str() {
      "USER" => { self.named = Some(argument); self.reply("331 Password, please")?; return Ok(true); }
      "PASS" => {
        let ok = self.named.as_deref().is_some_and(|name| same(name, &self.settings.user)) && same(&argument, &self.settings.password);
        if ok { self.logged = true; self.tell("login", self.named.clone().unwrap_or_default()); self.reply("230 Signed in")?; return Ok(true); }
        self.failed += 1;
        self.tell("refused", self.named.clone().unwrap_or_default());
        // A few wrong passwords end the connection, slowly, so passwords cannot be tried quickly.
        std::thread::sleep(Duration::from_millis(800));
        self.reply("530 Wrong user or password")?;
        return Ok(self.failed < MAX_FAILED_LOGINS);
      }
      "QUIT" => { self.reply("221 Goodbye")?; return Ok(false); }
      "AUTH" => { self.reply("502 Encryption is not offered; use it only in a network you trust")?; return Ok(true); }
      "FEAT" => { self.reply("211-Features:\r\n MLSD\r\n SIZE\r\n MDTM\r\n REST STREAM\r\n UTF8\r\n EPSV\r\n211 End")?; return Ok(true); }
      "SYST" => { self.reply("215 UNIX Type: L8")?; return Ok(true); }
      "NOOP" | "OPTS" | "TYPE" | "MODE" | "STRU" | "ALLO" => { self.reply("200 OK")?; return Ok(true); }
      _ => {}
    }
    if !self.logged { self.reply("530 Sign in first")?; return Ok(true); }
    match verb.as_str() {
      "PWD" | "XPWD" => { let cwd = self.cwd.clone(); self.reply(&format!("257 \"{cwd}\" is the current folder"))?; }
      "CWD" | "XCWD" => match self.path(&argument) { Some((virtual_path, real)) if real.is_dir() => { self.cwd = virtual_path; self.reply("250 OK")?; } _ => self.reply("550 No such folder")? },
      "CDUP" | "XCUP" => { if let Some((virtual_path, _)) = self.path("..") { self.cwd = virtual_path; } self.reply("250 OK")?; }
      "PASV" => self.open_passive(false)?,
      "EPSV" => self.open_passive(true)?,
      "PORT" | "EPRT" => self.reply("502 Use passive mode")?,
      "LIST" | "NLST" => self.listing(&argument, false)?,
      "MLSD" => self.listing(&argument, true)?,
      "SIZE" => match self.path(&argument) { Some((_, real)) if real.is_file() => { let size = fs::metadata(&real).map(|m| m.len()).unwrap_or(0); self.reply(&format!("213 {size}"))?; } _ => self.reply("550 No such file")? },
      "MDTM" => match self.path(&argument).and_then(|(_, real)| fs::metadata(real).ok()) { Some(meta) => { let (y, mo, d, h, mi) = civil(meta.modified().unwrap_or(UNIX_EPOCH)); self.reply(&format!("213 {y:04}{mo:02}{d:02}{h:02}{mi:02}00"))?; } None => self.reply("550 No such file")? },
      "REST" => { self.offset = argument.parse().unwrap_or(0); let offset = self.offset; self.reply(&format!("350 Restarting at {offset}"))?; }
      "RETR" => self.send_file(&argument)?,
      "STOR" => self.receive_file(&argument, false)?,
      "APPE" => self.receive_file(&argument, true)?,
      "DELE" | "RMD" | "XRMD" | "MKD" | "XMKD" | "RNFR" | "RNTO" => self.write_command(&verb, &argument)?,
      "ABOR" => self.reply("226 Aborted")?,
      _ => self.reply("502 Not implemented")?,
    }
    Ok(true)
  }
}

fn serve(stream: TcpStream, root: PathBuf, settings: HostSettings, events: Channel<HostEvent>, stop: Arc<AtomicBool>) {
  let peer = stream.peer_addr().map(|address| address.ip().to_string()).unwrap_or_default();
  stream.set_read_timeout(Some(IDLE)).ok();
  let Ok(reader) = stream.try_clone() else { return };
  let mut client = Client { control: stream, peer, root, settings, events, cwd: "/".into(), named: None, logged: false, failed: 0, passive: None, offset: 0, rename_from: None };
  client.tell("connected", "");
  if client.reply("220 TypeNova shares a folder").is_err() { return; }
  let mut lines = BufReader::new(reader);
  let mut line = String::new();
  while !stop.load(Ordering::Relaxed) {
    line.clear();
    match lines.read_line(&mut line) {
      Ok(0) | Err(_) => break,
      Ok(_) => match client.handle(line.trim_end_matches(['\r', '\n'])) { Ok(true) => {}, _ => break },
    }
  }
  client.tell("left", "");
}

/// Starts sharing; the events (who connected, what was sent or received) go to `on_event`.
#[tauri::command]
pub fn ftp_host_start(app: AppHandle, mut settings: HostSettings, on_event: Channel<HostEvent>) -> Result<HostInfo, String> {
  // An empty password means the one sealed before (it never comes back to the page).
  if settings.password.is_empty() { settings.password = crate::secrets::read_secret(&app, "ftp-password-host").map(|stored| stored.to_string()).unwrap_or_default(); }
  if settings.password.chars().count() < 8 { return Err("the password needs at least 8 characters".into()); }
  if settings.user.trim().is_empty() { return Err("the user needs a name".into()); }
  let folder = PathBuf::from(&settings.folder);
  if !app.fs_scope().is_allowed(&folder) { return Err("the folder is not open in TypeNova".into()); }
  let root = folder.canonicalize().map_err(|error| error.to_string())?;
  if !root.is_dir() { return Err("not a folder".into()); }
  let mut now = running().lock().map_err(|_| "busy")?;
  if now.is_some() { return Err("a folder is already shared".into()); }
  let listener = TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], settings.port))).or_else(|_| TcpListener::bind("0.0.0.0:0")).map_err(|error| error.to_string())?;
  let port = listener.local_addr().map_err(|error| error.to_string())?.port();
  let stop = Arc::new(AtomicBool::new(false));
  let clients = Arc::new(AtomicUsize::new(0));
  {
    let stop = stop.clone();
    std::thread::spawn(move || {
      for stream in listener.incoming() {
        if stop.load(Ordering::Relaxed) { break; }
        let Ok(mut stream) = stream else { continue };
        if clients.load(Ordering::Relaxed) >= MAX_CONNECTIONS { let _ = stream.write_all(b"421 Too many connections\r\n"); continue; }
        clients.fetch_add(1, Ordering::Relaxed);
        let (root, settings, events, stop, clients) = (root.clone(), settings.clone(), on_event.clone(), stop.clone(), clients.clone());
        std::thread::spawn(move || { serve(stream, root, settings, events, stop); clients.fetch_sub(1, Ordering::Relaxed); });
      }
    });
  }
  *now = Some(Running { stop, port });
  let mut addresses = Vec::new();
  if let Some(ip) = network_address() { addresses.push(format!("ftp://{ip}:{port}")); }
  addresses.push(format!("ftp://127.0.0.1:{port}"));
  Ok(HostInfo { port, addresses })
}

#[tauri::command]
pub fn ftp_host_stop() {
  let Ok(mut now) = running().lock() else { return };
  if let Some(host) = now.take() {
    host.stop.store(true, Ordering::Relaxed);
    // The waiting accept is woken by one connection of our own.
    let _ = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], host.port)), Duration::from_millis(300));
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_path_of_the_server_never_leads_out_of_the_shared_folder() {
    let root = std::env::temp_dir().join(format!("typenova-host-{}", std::process::id()));
    fs::create_dir_all(root.join("a")).unwrap();
    let root = root.canonicalize().unwrap();
    assert_eq!(resolve(&root, "/", "a").unwrap().0, "/a");
    assert_eq!(resolve(&root, "/a", "../../..").unwrap().0, "/");
    assert_eq!(resolve(&root, "/a", "../../../etc").unwrap().1, root.join("etc"));
    assert!(resolve(&root, "/", "C:\\Windows").is_none());
    assert!(resolve(&root, "/", "a/..\\..").is_none());
    assert!(same("secret", "secret") && !same("secret", "secreT") && !same("secret", "secrets"));
    let (y, m, d, h, mi) = civil(UNIX_EPOCH + Duration::from_secs(1_766_000_000));
    assert_eq!((y, m, d, h, mi), (2025, 12, 17, 19, 33));
  }
}
