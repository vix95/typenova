//! Dictation: speech from the microphone becomes text at the caret. Everything happens on this computer; the sound is never written to a file nor sent.
//!
//! One thread listens and cuts the speech into pieces at the pauses (`speech`), another writes each piece with the model (`whisper`), so nothing is missed
//! while the model works or is still being loaded. The interface gets `Said` events and puts the text in.

mod mic;
mod model;
mod speech;
mod whisper;

use mic::Heard;
use serde::Serialize;
use std::{path::PathBuf, sync::{atomic::{AtomicBool, AtomicU64, Ordering}, mpsc::{channel, Receiver, RecvTimeoutError, Sender}, Arc, Mutex}, time::Duration};
use tauri::{ipc::Channel, AppHandle, Manager, WebviewWindow};
use whisper::{Language, Whisper};

/// The model takes about half a gigabyte of memory; after a dictation it stays this long, in case of another.
const KEEP_LOADED: Duration = Duration::from_secs(5 * 60);

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", tag = "kind", content = "value")]
pub enum Said {
  /// The microphone is open.
  Listening,
  /// Somebody speaks (or has just stopped).
  Hearing(bool),
  /// Pieces that wait for their words.
  Waiting(usize),
  Text(String),
  /// `none`, `denied`, `busy`, `failed` (the microphone) or a message of the model.
  Problem(String),
  Ended,
}

struct Running { window: String, stop: Arc<AtomicBool> }
static RUNNING: Mutex<Option<Running>> = Mutex::new(None);
static KEPT: Mutex<Option<Whisper>> = Mutex::new(None);
static USES: AtomicU64 = AtomicU64::new(0);
/// The cancel sign of the download that goes on. A new one takes its place at once: one that hangs on a dead connection notices the sign only later.
static DOWNLOAD: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);

fn model_folder(app: &AppHandle) -> Result<PathBuf, String> { Ok(model::folder(&app.path().app_data_dir().map_err(|error| error.to_string())?)) }

/// Keeps the model for the next dictation, and lets it go when none came.
fn keep(whisper: Whisper) {
  let mine = USES.fetch_add(1, Ordering::SeqCst) + 1;
  if let Ok(mut kept) = KEPT.lock() { *kept = Some(whisper); }
  std::thread::spawn(move || {
    std::thread::sleep(KEEP_LOADED);
    if USES.load(Ordering::SeqCst) == mine { if let Ok(mut kept) = KEPT.lock() { *kept = None; } }
  });
}

/// Writes the pieces one after another until no more can come.
fn write(folder: PathBuf, language: Language, pieces: Receiver<Vec<f32>>, waiting: Arc<AtomicU64>, stop: Arc<AtomicBool>, tell: impl Fn(Said)) {
  USES.fetch_add(1, Ordering::SeqCst);
  let kept = KEPT.lock().ok().and_then(|mut kept| kept.take());
  let mut whisper = match kept.map_or_else(|| Whisper::load(&folder), Ok) {
    Ok(whisper) => whisper,
    Err(error) => { stop.store(true, Ordering::SeqCst); tell(Said::Problem(error)); return; }
  };
  for piece in pieces {
    match whisper.transcribe(&piece, language) {
      Ok(text) if !text.is_empty() => tell(Said::Text(text)),
      Ok(_) => {}
      Err(error) => { stop.store(true, Ordering::SeqCst); tell(Said::Problem(error)); break; }
    }
    let left = waiting.fetch_sub(1, Ordering::SeqCst) - 1;
    tell(Said::Waiting(left as usize));
  }
  keep(whisper);
}

/// Listens until `stop`, sending each piece of speech on.
fn cut(sound: Receiver<Heard>, pieces: Sender<Vec<f32>>, waiting: &AtomicU64, stop: &AtomicBool, tell: &impl Fn(Said)) {
  let mut cutter = speech::Cutter::default();
  let mut hearing = false;
  let send = |piece: Vec<f32>| { let count = waiting.fetch_add(1, Ordering::SeqCst) + 1; tell(Said::Waiting(count as usize)); let _ = pieces.send(piece); };
  while !stop.load(Ordering::SeqCst) {
    match sound.recv_timeout(Duration::from_millis(100)) {
      Ok(Heard::Sound(samples)) => for piece in cutter.hear(&samples) { send(piece); },
      Ok(Heard::Lost(why)) => { tell(Said::Problem(why.into())); break; }
      Err(RecvTimeoutError::Timeout) => {}
      Err(RecvTimeoutError::Disconnected) => break,
    }
    if hearing != cutter.speaking() { hearing = cutter.speaking(); tell(Said::Hearing(hearing)); }
  }
  // What was said just before the end is still on its way.
  while let Ok(Heard::Sound(samples)) = sound.try_recv() { for piece in cutter.hear(&samples) { send(piece); } }
  if hearing { tell(Said::Hearing(false)); }
  if let Some(piece) = cutter.finish() { send(piece); }
}

/// For the end-to-end tests only (a debug build): a recording in the place of the microphone, then silence.
#[cfg(debug_assertions)]
fn played(to: &Sender<Heard>, stop: &Arc<AtomicBool>) -> bool {
  let Some(path) = std::env::var_os("TYPENOVA_E2E_AUDIO") else { return false };
  let (to, stop) = (to.clone(), stop.clone());
  std::thread::spawn(move || {
    let sound = mic::read_wav(std::path::Path::new(&path)).unwrap_or_default();
    let mut parts = sound.chunks(1600).map(<[f32]>::to_vec);
    while !stop.load(Ordering::SeqCst) {
      if to.send(Heard::Sound(parts.next().unwrap_or_else(|| vec![0.0; 1600]))).is_err() { return; }
      std::thread::sleep(Duration::from_millis(25));
    }
  });
  true
}

fn run(folder: PathBuf, language: Language, stop: Arc<AtomicBool>, tell: Arc<dyn Fn(Said) + Send + Sync>) {
  let (to, sound) = channel();
  #[cfg(debug_assertions)]
  let instead = played(&to, &stop);
  #[cfg(not(debug_assertions))]
  let instead = false;
  // The stream lives on this thread, which is the one that lets it go.
  let stream = if instead { None } else { match mic::listen(to) { Ok(stream) => Some(stream), Err(why) => { tell(Said::Problem(why.into())); return; } } };
  tell(Said::Listening);
  let waiting = Arc::new(AtomicU64::new(0));
  let (pieces, written) = channel();
  let writer = { let (waiting, stop, tell) = (waiting.clone(), stop.clone(), tell.clone()); std::thread::spawn(move || write(folder, language, written, waiting, stop, move |said| tell(said))) };
  cut(sound, pieces, &waiting, &stop, &|said| tell(said));
  drop(stream);
  let _ = writer.join();
}

#[derive(Serialize)]
pub struct State { installed: bool, size: u64 }

#[tauri::command]
pub fn dictation_state(app: AppHandle) -> Result<State, String> { Ok(State { installed: model::installed(&model_folder(&app)?), size: model::size() }) }

/// Downloads the model; true when it is there, false when the person cancelled.
#[tauri::command]
pub async fn dictation_download(app: AppHandle, on_progress: Channel<u64>) -> Result<bool, String> {
  let folder = model_folder(&app)?;
  dictation_download_cancel();
  let cancel = Arc::new(AtomicBool::new(false));
  *DOWNLOAD.lock().map_err(|error| error.to_string())? = Some(cancel.clone());
  tauri::async_runtime::spawn_blocking(move || model::download(&folder, &cancel, &|done| { let _ = on_progress.send(done); })).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn dictation_download_cancel() { if let Ok(mut download) = DOWNLOAD.lock() { if let Some(cancel) = download.take() { cancel.store(true, Ordering::SeqCst); } } }

#[tauri::command]
pub async fn dictation_remove(app: AppHandle) -> Result<(), String> {
  dictation_stop();
  dictation_download_cancel();
  USES.fetch_add(1, Ordering::SeqCst);
  if let Ok(mut kept) = KEPT.lock() { *kept = None; }
  let folder = model_folder(&app)?;
  tauri::async_runtime::spawn_blocking(move || model::remove(&folder)).await.map_err(|error| error.to_string())?
}

/// Starts to listen for a window. A dictation of another window ends: there is one microphone and one person.
#[tauri::command]
pub fn dictation_start(app: AppHandle, window: WebviewWindow, language: String, on_event: Channel<Said>) -> Result<(), String> {
  let folder = model_folder(&app)?;
  if !model::installed(&folder) { return Err("model".into()); }
  dictation_stop();
  let stop = Arc::new(AtomicBool::new(false));
  *RUNNING.lock().map_err(|error| error.to_string())? = Some(Running { window: window.label().to_string(), stop: stop.clone() });
  let language = Language::from_code(&language);
  std::thread::spawn(move || {
    let tell: Arc<dyn Fn(Said) + Send + Sync> = Arc::new(move |said| { let _ = on_event.send(said); });
    run(folder, language, stop, tell.clone());
    tell(Said::Ended);
  });
  Ok(())
}

/// Stops listening at once; what was said until now is still written.
#[tauri::command]
pub fn dictation_stop() { if let Ok(mut running) = RUNNING.lock() { if let Some(running) = running.take() { running.stop.store(true, Ordering::SeqCst); } } }

/// The microphone does not stay open for a window that is gone.
pub fn window_gone(label: &str) {
  let own = RUNNING.lock().is_ok_and(|running| running.as_ref().is_some_and(|running| running.window == label));
  if own { dictation_stop(); }
}
