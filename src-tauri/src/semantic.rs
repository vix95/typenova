//! Searching notes by meaning: a small language model (multilingual-e5-base, MIT licence) that is installed with the program turns a passage into a vector, and passages
//! that say the same in other words get vectors that point the same way. Everything happens on this computer; nothing is sent anywhere.
//!
//! The interface cuts the notes into passages and sends them file by file (`semantic_index`). A vector is computed once for a text and kept in a database in the
//! application data, so the next start only reads them. A question (`semantic_search`) is compared with every passage, which takes about a millisecond for ten thousand.

use ort::{session::{builder::GraphOptimizationLevel, Session}, value::Tensor};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
  cmp::Ordering as Order,
  collections::HashMap,
  path::{Path, PathBuf},
  sync::{atomic::{AtomicUsize, Ordering}, Arc, Mutex, OnceLock, RwLock},
  time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
use tokenizers::{Tokenizer, TruncationParams};

/// Part of the key of a stored vector: another model (or another way of reading its answer) makes the old vectors useless.
const MODEL: &str = "multilingual-e5-base-qint8-1";
const SIZE: usize = 768;
/// Longer passages are cut: the interface makes them shorter than this anyway.
const MAX_TOKENS: usize = 384;
/// A longer file (a log, an export) is read by the model this far, about a book of two hundred pages; its words are searched to the end.
const MAX_PASSAGES: usize = 400;
/// After a passage the reading rests this many times as long as the passage took. The first reading of a big project takes hours, and the computer belongs to the person meanwhile.
const REST: u32 = 2;
const MAX_QUERY_CHARS: usize = 600;
/// Vectors no note has asked for in this many days are removed from the database.
const KEEP_DAYS: i64 = 60;
const KEEP_LOADED: Duration = Duration::from_secs(20 * 60);
const IDLE_CHECK: Duration = Duration::from_secs(30);

type Vector = [i8; SIZE];

struct Engine { session: Mutex<Session>, tokenizer: Tokenizer }

fn text_of(error: impl std::fmt::Display) -> String { error.to_string() }

/// The runtime of the model: there may be only one in a program. It has no telemetry here, because the program tells nobody anything.
pub(crate) fn runtime() -> Result<&'static ort::environment::Environment, String> {
  static RUNTIME: OnceLock<Result<ort::environment::Environment, String>> = OnceLock::new();
  RUNTIME.get_or_init(|| ort::init().with_telemetry(false).build().map_err(text_of)).as_ref().map_err(Clone::clone)
}

impl Engine {
  fn load(folder: &Path) -> Result<Engine, String> {
    // The two files are read at once: together they take some seconds.
    let words = folder.join("tokenizer.json");
    let reading = std::thread::spawn(move || Tokenizer::from_file(words).map_err(text_of));
    let session = Engine::session(folder)?;
    let mut tokenizer = reading.join().map_err(|_| "the dictionary of the model could not be read".to_string())??;
    tokenizer.with_truncation(Some(TruncationParams { max_length: MAX_TOKENS, ..Default::default() })).map_err(text_of)?;
    tokenizer.with_padding(None);
    Ok(Engine { session: Mutex::new(session), tokenizer })
  }

  fn session(folder: &Path) -> Result<Session, String> {
    // A few threads: an answer is quick, and the computer stays free for the person while the notes are read for the first time.
    let threads = std::thread::available_parallelism().map(|count| (count.get() / 2).clamp(1, 4)).unwrap_or(2);
    Session::builder(runtime()?).map_err(text_of)?
      .with_optimization_level(GraphOptimizationLevel::Level2).map_err(text_of)?
      .with_intra_threads(threads).map_err(text_of)?
      .with_intra_op_spinning(false).map_err(text_of)?
      // The model is made for processors with VNNI; on the others its sums would overflow without this, and the answers would be wrong without an error.
      .with_precise_qmm().map_err(text_of)?
      .commit_from_file(folder.join("model.onnx")).map_err(text_of)
  }

  /// The vector of a text, of length 1. The model expects to be told what a text is: a question or a passage.
  fn vector(&self, kind: &str, text: &str) -> Result<[f32; SIZE], String> {
    let encoded = self.tokenizer.encode(format!("{kind}: {text}"), true).map_err(text_of)?;
    let ids: Vec<i64> = encoded.get_ids().iter().map(|id| i64::from(*id)).collect();
    let count = ids.len();
    let tensor = |values: Vec<i64>| Tensor::from_array(([1usize, count], values)).map_err(text_of);
    let mut session = self.session.lock().map_err(text_of)?;
    let outputs = session.run(ort::inputs![
      "input_ids" => tensor(ids)?,
      "attention_mask" => tensor(vec![1; count])?,
    ]).map_err(text_of)?;
    let (shape, states) = outputs[0].try_extract_tensor::<f32>().map_err(text_of)?;
    if shape.len() != 3 || shape[2] as usize != SIZE || states.len() != count * SIZE { return Err(format!("unexpected answer of the model: {shape:?}")); }
    let mut mean = [0f32; SIZE];
    for state in states.chunks_exact(SIZE) { for (sum, value) in mean.iter_mut().zip(state) { *sum += value; } }
    let length = mean.iter().map(|value| value * value).sum::<f32>().sqrt().max(f32::EPSILON);
    for value in &mut mean { *value /= length; }
    Ok(mean)
  }
}

/// A vector in one byte per number: four times smaller, and comparing stays exact enough (the order of results does not change in practice).
fn packed(vector: &[f32; SIZE]) -> Vector {
  let mut out = [0i8; SIZE];
  for (byte, value) in out.iter_mut().zip(vector) { *byte = (value * 508.0).round().clamp(-127.0, 127.0) as i8; }
  out
}

fn length_of(vector: &Vector) -> f32 { (vector.iter().map(|value| i32::from(*value).pow(2)).sum::<i32>() as f32).sqrt().max(1.0) }

/// How alike two texts are: 1 for the same direction.
fn likeness(a: &Vector, a_length: f32, b: &Vector, b_length: f32) -> f32 {
  let dot: i32 = a.iter().zip(b).map(|(x, y)| i32::from(*x) * i32::from(*y)).sum();
  dot as f32 / (a_length * b_length)
}

#[derive(Default)]
struct Notes { files: HashMap<String, Vec<(Vector, f32)>> }

fn notes() -> &'static RwLock<Notes> {
  static NOTES: OnceLock<RwLock<Notes>> = OnceLock::new();
  NOTES.get_or_init(Default::default)
}

/// Questions that wait for the model: while there are any, reading the notes steps aside.
static QUESTIONS: AtomicUsize = AtomicUsize::new(0);

fn model_folder(app: &AppHandle) -> Result<PathBuf, String> { Ok(app.path().resource_dir().map_err(text_of)?.join("models")) }

/// The model while it is in use. It takes about half a gigabyte of memory, so it is let go when nobody has asked for a while; loading it again takes two or three seconds,
/// and the interface asks for that as soon as the field of the search gets the focus.
#[derive(Default)]
struct Loaded { engine: Option<Arc<Engine>>, used: Option<Instant>, watched: bool }

static LOADED: Mutex<Loaded> = Mutex::new(Loaded { engine: None, used: None, watched: false });

fn engine(app: &AppHandle) -> Result<Arc<Engine>, String> {
  let mut loaded = LOADED.lock().map_err(text_of)?;
  loaded.used = Some(Instant::now());
  if !loaded.watched {
    loaded.watched = true;
    std::thread::spawn(|| loop {
      std::thread::sleep(IDLE_CHECK);
      if let Ok(mut loaded) = LOADED.lock() { release_idle(&mut loaded, Instant::now()); }
    });
  }
  if let Some(engine) = &loaded.engine { return Ok(engine.clone()); }
  let engine = Arc::new(Engine::load(&model_folder(app)?)?);
  loaded.engine = Some(engine.clone());
  Ok(engine)
}

/// A question or a reading that is under way keeps its own hold on the model.
fn release_idle(loaded: &mut Loaded, now: Instant) {
  if loaded.used.is_some_and(|used| now.duration_since(used) >= KEEP_LOADED) { loaded.engine = None; loaded.used = None; }
}

// ---- The vectors kept between sessions

fn open_store(path: &Path) -> Result<Connection, String> {
  let store = Connection::open(path).map_err(text_of)?;
  store.busy_timeout(Duration::from_secs(3)).map_err(text_of)?;
  store.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS vectors (key BLOB PRIMARY KEY, vector BLOB NOT NULL, used INTEGER NOT NULL) WITHOUT ROWID;").map_err(text_of)?;
  store.execute("DELETE FROM vectors WHERE used < unixepoch() / 86400 - ?1", params![KEEP_DAYS]).map_err(text_of)?;
  Ok(store)
}

fn store(app: &AppHandle) -> Result<&'static Mutex<Connection>, String> {
  static STORE: OnceLock<Result<Mutex<Connection>, String>> = OnceLock::new();
  STORE.get_or_init(|| {
    let folder = app.path().app_data_dir().map_err(text_of)?;
    std::fs::create_dir_all(&folder).map_err(text_of)?;
    open_store(&folder.join("note-vectors.sqlite")).map(Mutex::new)
  }).as_ref().map_err(Clone::clone)
}

fn key_of(text: &str) -> Vec<u8> { Sha256::new().chain_update(MODEL).chain_update([0]).chain_update(text).finalize()[..16].to_vec() }

fn stored(store: &Connection, key: &[u8]) -> Result<Option<Vector>, String> {
  let found: Option<Vec<u8>> = store.query_row("SELECT vector FROM vectors WHERE key = ?1", params![key], |row| row.get(0)).optional().map_err(text_of)?;
  let Some(bytes) = found.filter(|bytes| bytes.len() == SIZE) else { return Ok(None) };
  let mut vector = [0i8; SIZE];
  for (to, from) in vector.iter_mut().zip(bytes) { *to = from as i8; }
  Ok(Some(vector))
}

fn remember(store: &Connection, key: &[u8], vector: &Vector) -> Result<(), String> {
  let bytes: Vec<u8> = vector.iter().map(|value| *value as u8).collect();
  store.execute("INSERT OR REPLACE INTO vectors (key, vector, used) VALUES (?1, ?2, unixepoch() / 86400)", params![key, bytes]).map(|_| ()).map_err(text_of)
}

/// Marks the vectors of a file as used today (once a day is enough for `KEEP_DAYS`).
fn touch(store: &mut Connection, keys: &[Vec<u8>]) -> Result<(), String> {
  let change = store.transaction().map_err(text_of)?;
  for key in keys { change.execute("UPDATE vectors SET used = unixepoch() / 86400 WHERE key = ?1 AND used < unixepoch() / 86400", params![key]).map_err(text_of)?; }
  change.commit().map_err(text_of)
}

// ---- What the interface asks for

#[derive(Serialize, Debug, PartialEq)]
pub struct Match { path: String, passage: usize, score: f32 }

/// The best passages of `files` for a question, the best first.
fn closest(files: &HashMap<String, Vec<(Vector, f32)>>, question: &Vector, limit: usize) -> Vec<Match> {
  let length = length_of(question);
  let mut found: Vec<(f32, &String, usize)> = files.iter()
    .flat_map(|(path, passages)| passages.iter().enumerate().map(move |(index, (vector, own))| (likeness(question, length, vector, *own), path, index)))
    .collect();
  let order = |a: &(f32, &String, usize), b: &(f32, &String, usize)| b.0.partial_cmp(&a.0).unwrap_or(Order::Equal);
  if found.len() > limit { found.select_nth_unstable_by(limit, order); found.truncate(limit); }
  found.sort_by(order);
  found.into_iter().map(|(score, path, passage)| Match { path: path.clone(), passage, score }).collect()
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
  tauri::async_runtime::spawn_blocking(work).await.map_err(text_of)?
}

/// Loads the model, so that the first question does not wait for it. An error says why searching by meaning is not possible.
#[tauri::command]
pub async fn semantic_ready(app: AppHandle) -> Result<(), String> { blocking(move || engine(&app).map(|_| ())).await }

/// Takes the passages of a file (in the place of those it had). Vectors that are not known yet are computed, one passage at a time.
#[tauri::command]
pub async fn semantic_index(app: AppHandle, path: String, passages: Vec<String>) -> Result<(), String> {
  blocking(move || {
    let store = store(&app)?;
    let mut vectors = Vec::with_capacity(passages.len().min(MAX_PASSAGES));
    let mut keys = Vec::with_capacity(vectors.capacity());
    for text in passages.iter().take(MAX_PASSAGES) {
      let key = key_of(text);
      let known = stored(&*store.lock().map_err(text_of)?, &key)?;
      let vector = match known {
        Some(vector) => vector,
        None => {
          while QUESTIONS.load(Ordering::Acquire) > 0 { std::thread::sleep(Duration::from_millis(4)); }
          let engine = engine(&app)?;
          let started = Instant::now();
          let vector = packed(&engine.vector("passage", text)?);
          let took = started.elapsed();
          remember(&*store.lock().map_err(text_of)?, &key, &vector)?;
          std::thread::sleep(took * REST);
          vector
        }
      };
      vectors.push((vector, length_of(&vector)));
      keys.push(key);
    }
    touch(&mut *store.lock().map_err(text_of)?, &keys)?;
    notes().write().map_err(text_of)?.files.insert(path, vectors);
    Ok(())
  }).await
}

/// Leaves out the files that are gone or whose folder was closed.
#[tauri::command]
pub async fn semantic_forget(paths: Vec<String>) -> Result<(), String> {
  let mut notes = notes().write().map_err(text_of)?;
  for path in paths { notes.files.remove(&path); }
  Ok(())
}

#[tauri::command]
pub async fn semantic_search(app: AppHandle, query: String, limit: usize) -> Result<Vec<Match>, String> {
  blocking(move || {
    let question: String = query.trim().chars().take(MAX_QUERY_CHARS).collect();
    if question.is_empty() { return Ok(Vec::new()); }
    QUESTIONS.fetch_add(1, Ordering::AcqRel);
    let vector = engine(&app).and_then(|engine| engine.vector("query", &question));
    QUESTIONS.fetch_sub(1, Ordering::AcqRel);
    Ok(closest(&notes().read().map_err(text_of)?.files, &packed(&vector?), limit.clamp(1, 200)))
  }).await
}

#[cfg(test)]
mod tests {
  use super::*;

  fn vector(values: &[(usize, i8)]) -> (Vector, f32) {
    let mut out = [0i8; SIZE];
    for (index, value) in values { out[*index] = *value; }
    (out, length_of(&out))
  }

  #[test]
  fn the_closest_passages_come_first() {
    let files = HashMap::from([
      ("a.md".to_string(), vec![vector(&[(0, 100)]), vector(&[(1, 100)])]),
      ("b.md".to_string(), vec![vector(&[(0, 70), (1, 70)])]),
    ]);
    let found = closest(&files, &vector(&[(0, 50)]).0, 2);
    assert_eq!(found.iter().map(|hit| (hit.path.as_str(), hit.passage)).collect::<Vec<_>>(), [("a.md", 0), ("b.md", 0)]);
    assert!((found[0].score - 1.0).abs() < 1e-4 && found[1].score < 0.75);
  }

  #[test]
  fn the_model_is_let_go_after_a_while_without_questions() {
    let now = Instant::now();
    let mut loaded = Loaded { engine: None, used: Some(now), watched: true };
    release_idle(&mut loaded, now + KEEP_LOADED / 2);
    assert!(loaded.used.is_some(), "used a moment ago");
    release_idle(&mut loaded, now + KEEP_LOADED);
    assert!(loaded.used.is_none());
  }

  #[test]
  fn a_vector_is_kept_for_the_same_text_only() {
    let folder = std::env::temp_dir().join(format!("typenova-vectors-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    let mut store = open_store(&folder.join("v.sqlite")).unwrap();
    let (kept, _) = vector(&[(3, -127), (767, 5)]);
    remember(&store, &key_of("one"), &kept).unwrap();
    touch(&mut store, &[key_of("one")]).unwrap();
    assert_eq!(stored(&store, &key_of("one")).unwrap(), Some(kept));
    assert_eq!(stored(&store, &key_of("two")).unwrap(), None);
    drop(store);
    let _ = std::fs::remove_dir_all(&folder);
  }

  /// The real model on a small set of notes, with questions that use other words than the notes do: how many find their note at once, and how many among the first five.
  #[test]
  fn the_model_finds_the_same_meaning_in_other_words() {
    #[derive(serde::Deserialize)]
    struct Set { passages: Vec<String>, questions: Vec<(String, usize)> }
    let set: Set = serde_json::from_str(include_str!("../tests-data/search-quality.json")).unwrap();
    let engine = Engine::load(&Path::new(env!("CARGO_MANIFEST_DIR")).join("models")).expect("the model is fetched by scripts/fetch-model.mjs");
    let passages: Vec<(Vector, f32)> = set.passages.iter().map(|text| { let vector = packed(&engine.vector("passage", text).unwrap()); (vector, length_of(&vector)) }).collect();
    let files = HashMap::from([("notes.md".to_string(), passages)]);
    let (mut first, mut near) = (0, 0);
    for (question, wanted) in &set.questions {
      let found = closest(&files, &packed(&engine.vector("query", question).unwrap()), 40);
      let place = found.iter().position(|hit| hit.passage == *wanted).unwrap();
      first += usize::from(place == 0);
      near += usize::from(place < 5);
    }
    println!("first {first}, among five {near}, of {}", set.questions.len());
    assert!(first >= 23 && near >= 33, "first {first}, among five {near}");
  }
}
