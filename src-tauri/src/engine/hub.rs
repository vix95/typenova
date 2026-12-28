//! The models of the engine: found on Hugging Face (repositories with GGUF files), downloaded into the main folder (`places.rs`) as
//! `<owner>/<repository>/<file>` and checked against the SHA-256 the hub gives, and the settings the person gave each of them.
//! A model is named by that path, `owner/repository/file.gguf`; a file of a folder of the person's own that is not laid out so is
//! named `local/<its folder>/<file>`.

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::{BTreeMap, HashSet}, fs, path::{Path, PathBuf}, sync::{atomic::AtomicBool, OnceLock}, time::Duration};

use super::{fetch::{self, Wanted}, places};

const HUB: &str = "https://huggingface.co";

fn hub() -> String {
  // For the end-to-end tests only (a debug build): a server on this computer that plays the hub.
  #[cfg(debug_assertions)]
  if let Some(url) = std::env::var("TYPENOVA_E2E_HF_URL").ok().filter(|url| url.starts_with("http://127.0.0.1:")) { return url; }
  HUB.into()
}

fn segment(text: &str) -> bool { !text.is_empty() && text.len() <= 120 && text != "." && text != ".." && text.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) }

pub fn valid_repo(repo: &str) -> bool { repo.split('/').count() == 2 && repo.split('/').all(segment) }

/// A GGUF file of a repository (it may be in a folder of it).
pub fn valid_file(file: &str) -> bool { file.to_ascii_lowercase().ends_with(".gguf") && file.split('/').count() <= 3 && file.split('/').all(segment) }

/// A model: its repository and its file.
pub fn split_id(id: &str) -> Option<(String, String)> {
  let mut parts = id.splitn(3, '/');
  let repo = format!("{}/{}", parts.next()?, parts.next()?);
  let file = parts.next()?.to_string();
  (valid_repo(&repo) && valid_file(&file)).then_some((repo, file))
}

fn agent() -> ureq::Agent { ureq::AgentBuilder::new().redirects(5).timeout_connect(Duration::from_secs(15)).timeout_read(Duration::from_secs(30)).build() }

fn get_json(url: &str, query: &[(&str, &str)]) -> Result<Value, String> {
  let mut call = agent().get(url);
  for (name, value) in query { call = call.query(name, value); }
  let answer = call.call().map_err(|error| match error { ureq::Error::Status(code, _) => format!("HTTP {code}"), other => other.to_string() })?;
  answer.into_json().map_err(|error| error.to_string())
}

/// The orders of the hub a search may ask for.
pub const SORTS: [&str; 3] = ["downloads", "likes", "trendingScore"];

/// The repositories with GGUF files that fit the words, in one of the orders of the hub (the most first).
pub fn search(words: &str, sort: &str) -> Result<Value, String> {
  let words = words.trim();
  if words.len() > 100 { return Err("the search is too long".into()); }
  if !SORTS.contains(&sort) { return Err("not an order of the hub".into()); }
  get_json(&format!("{}/api/models", hub()), &[("search", words), ("filter", "gguf"), ("sort", sort), ("limit", "30")])
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HubFile { pub path: String, pub size: u64, pub sha256: String }

fn split_part() -> &'static Regex {
  static PATTERN: OnceLock<Regex> = OnceLock::new();
  PATTERN.get_or_init(|| Regex::new(r"(?i)-\d{5}-of-\d{5}\.gguf$").expect("a valid pattern"))
}

/// The GGUF files of a listing of the hub that one model is: not the parts of a split one, not the projectors of a model of pictures.
fn gguf_files(listing: &Value) -> Vec<HubFile> {
  listing.as_array().into_iter().flatten().filter_map(|item| {
    let path = item["path"].as_str()?;
    let sum = item["lfs"]["oid"].as_str()?;
    let size = item["lfs"]["size"].as_u64().or_else(|| item["size"].as_u64())?;
    let fits = item["type"].as_str() == Some("file") && valid_file(path) && !path.to_ascii_lowercase().contains("mmproj") && !split_part().is_match(path) && sum.len() == 64 && sum.chars().all(|c| c.is_ascii_hexdigit());
    fits.then(|| HubFile { path: path.to_string(), size, sha256: sum.to_ascii_lowercase() })
  }).collect()
}

pub fn files(repo: &str) -> Result<Vec<HubFile>, String> {
  if !valid_repo(repo) { return Err("not a repository of the hub".into()); }
  Ok(gguf_files(&get_json(&format!("{}/api/models/{repo}/tree/main", hub()), &[("recursive", "true")])?))
}

/// Where a download of the hub goes: in the main folder.
fn path_of(data: &Path, repo: &str, file: &str) -> PathBuf {
  let mut path = places::main_folder(data);
  for part in repo.split('/').chain(file.split('/')) { path.push(part); }
  path
}

/// Downloads a file of a repository, with the size and the sum the hub tells; `Ok(false)` when it was cancelled.
pub fn download(data: &Path, repo: &str, file: &str, cancel: &AtomicBool, progress: &dyn Fn(u64)) -> Result<bool, String> {
  if !valid_repo(repo) || !valid_file(file) { return Err("not a model of the hub".into()); }
  let found = files(repo)?.into_iter().find(|item| item.path == file).ok_or("the repository has no such file")?;
  let to = path_of(data, repo, file);
  if fetch::whole(&to, found.size) { return Ok(true); }
  let url = format!("{}/{repo}/resolve/main/{file}", hub());
  fetch::fetch(&Wanted { url: &url, size: found.size, sum: &found.sha256 }, &to, cancel, progress)
}

// ---- Settings

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelSettings {
  /// The tokens of the context.
  pub context: u32,
  /// The layers on the graphics card: none for as many as fit, 0 for the processor only.
  pub gpu_layers: Option<u32>,
  /// The threads of the processor: none for what llama.cpp chooses.
  pub threads: Option<u32>,
}

impl Default for ModelSettings { fn default() -> Self { ModelSettings { context: 16_384, gpu_layers: None, threads: None } } }

impl ModelSettings {
  pub fn valid(&self) -> bool {
    (2_048..=262_144).contains(&self.context) && self.gpu_layers.is_none_or(|layers| layers <= 999) && self.threads.is_none_or(|threads| (1..=256).contains(&threads))
  }
}

fn settings_file(data: &Path) -> PathBuf { places::default_folder(data).join("settings.json") }

fn all_settings(data: &Path) -> BTreeMap<String, ModelSettings> {
  let text = fs::read_to_string(settings_file(data)).unwrap_or_default();
  let mut all: BTreeMap<String, ModelSettings> = serde_json::from_str(&text).unwrap_or_default();
  all.retain(|id, settings| split_id(id).is_some() && settings.valid());
  all
}

pub fn settings_of(data: &Path, id: &str) -> ModelSettings { all_settings(data).remove(id).unwrap_or_default() }

pub fn save_settings(data: &Path, id: &str, settings: ModelSettings) -> Result<(), String> {
  if split_id(id).is_none() || !settings.valid() { return Err("the settings are not valid".into()); }
  let mut all = all_settings(data);
  all.insert(id.to_string(), settings);
  fs::create_dir_all(places::default_folder(data)).map_err(|error| error.to_string())?;
  fs::write(settings_file(data), serde_json::to_string_pretty(&all).map_err(|error| error.to_string())?).map_err(|error| error.to_string())
}

// ---- The models there are

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LocalModel {
  pub id: String, pub repo: String, pub file: String, pub size: u64, pub settings: ModelSettings,
  /// The folder it was found in, and whether that is a folder of TypeNova (else it is the person's own and the model is not removed).
  pub folder: String, pub own: bool,
}

fn gguf_in(folder: &Path, depth: usize, found: &mut Vec<PathBuf>) {
  for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
    let path = entry.path();
    if path.is_dir() && depth > 0 { gguf_in(&path, depth - 1, found); }
    else if path.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("gguf")) { found.push(path); }
  }
}

/// A file that is one model to load: not a projector of a model of pictures, not a later part of a split one.
fn one_model(name: &str) -> bool {
  let name = name.to_ascii_lowercase();
  !name.contains("mmproj") && (!split_part().is_match(&name) || name.contains("-00001-of-"))
}

/// The name of a file that is not laid out as `owner/repository/file`, at any depth: `local/<the folder it is in>/<file>`.
fn loose_id(root: &Path, relative: &str) -> Option<String> {
  let parts: Vec<&str> = relative.split('/').collect();
  let tag = match parts.len() {
    1 => root.file_name()?.to_string_lossy().to_string(),
    count => parts[count - 2].to_string(),
  };
  let tag: String = tag.chars().map(|c| if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') { c } else { '-' }).collect();
  let id = format!("local/{tag}/{}", parts.last()?);
  split_id(&id).map(|_| id)
}

struct Found { model: LocalModel, path: PathBuf }

/// The models of all the folders: a name found in an earlier folder is not taken again.
fn found(data: &Path) -> Vec<Found> {
  let all = all_settings(data);
  let mut seen = HashSet::new();
  let mut list = Vec::new();
  for (root, own) in places::searched(data) {
    let mut files = Vec::new();
    gguf_in(&root, 4, &mut files);
    files.sort();
    for path in files {
      let Some(relative) = path.strip_prefix(&root).ok().map(|relative| relative.to_string_lossy().replace('\\', "/")) else { continue };
      if !one_model(&relative) { continue; }
      let Some(id) = split_id(&relative).map(|_| relative.clone()).or_else(|| loose_id(&root, &relative)) else { continue };
      let (Some((repo, file)), Ok(meta)) = (split_id(&id), fs::metadata(&path)) else { continue };
      if !seen.insert(id.clone()) { continue; }
      let model = LocalModel { settings: all.get(&id).cloned().unwrap_or_default(), id, repo, file, size: meta.len(), folder: root.to_string_lossy().to_string(), own };
      list.push(Found { model, path });
    }
  }
  list
}

pub fn installed(data: &Path) -> Vec<LocalModel> {
  let mut models: Vec<LocalModel> = found(data).into_iter().map(|item| item.model).collect();
  models.sort_by(|a, b| a.id.to_lowercase().cmp(&b.id.to_lowercase()));
  models
}

/// The file of a model that is there.
pub fn file_of(data: &Path, id: &str) -> Option<PathBuf> { found(data).into_iter().find(|item| item.model.id == id).map(|item| item.path) }

/// Removes the file of a model of a folder of TypeNova (with an unfinished download of it), its settings, and the folders it leaves empty.
/// A model of a folder of the person's own stays.
pub fn remove(data: &Path, id: &str) -> Result<(), String> {
  let (repo, file) = split_id(id).ok_or("not a model")?;
  let (path, root) = match found(data).into_iter().find(|item| item.model.id == id) {
    Some(item) if !item.model.own => return Err("A model in a folder of your own is not removed by TypeNova.".into()),
    Some(item) => (item.path, PathBuf::from(item.model.folder)),
    None => (path_of(data, &repo, &file), places::main_folder(data)),
  };
  if path.exists() { fs::remove_file(&path).map_err(|error| error.to_string())?; }
  let _ = fs::remove_file(fetch::part_of(&path));
  for folder in path.ancestors().skip(1).take_while(|folder| *folder != root) { if fs::remove_dir(folder).is_err() { break; } }
  let mut all = all_settings(data);
  if all.remove(id).is_some() { let _ = fs::write(settings_file(data), serde_json::to_string_pretty(&all).unwrap_or_default()); }
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  #[test]
  fn names_that_could_leave_the_folder_are_refused() {
    assert_eq!(split_id("Qwen/Qwen2.5-0.5B-Instruct-GGUF/qwen2.5-0.5b-instruct-q4_k_m.gguf"), Some(("Qwen/Qwen2.5-0.5B-Instruct-GGUF".into(), "qwen2.5-0.5b-instruct-q4_k_m.gguf".into())));
    assert_eq!(split_id("unsloth/Big-GGUF/Q4_K_M/big.gguf").map(|(_, file)| file), Some("Q4_K_M/big.gguf".into()));
    for wrong in ["a/b/../../x.gguf", "a/../c.gguf", "a/b/c.txt", "a/b", "a/b/c d.gguf", "C:/b/c.gguf", "a/b/..\\x.gguf", "/a/b.gguf"] { assert_eq!(split_id(wrong), None, "{wrong}"); }
    assert!(valid_repo("bartowski/Llama-3.2-3B-Instruct-GGUF") && !valid_repo("bartowski") && !valid_repo("a/b/c"));
  }

  #[test]
  fn a_listing_gives_the_files_that_are_one_model() {
    let sum = "9ee36184e616dfc76df4f5dd66f908dbde6979524ae36e6cefb67f532f798cb8";
    let listing = json!([
      { "type": "file", "path": "README.md", "size": 10 },
      { "type": "directory", "path": "Q8_0", "size": 0 },
      { "type": "file", "path": "model-q4_k_m.gguf", "size": 135, "lfs": { "oid": sum, "size": 415182688 } },
      { "type": "file", "path": "Q8_0/model-q8_0-00001-of-00002.gguf", "size": 135, "lfs": { "oid": sum, "size": 9 } },
      { "type": "file", "path": "mmproj-model-f16.gguf", "size": 135, "lfs": { "oid": sum, "size": 9 } },
      { "type": "file", "path": "no-sum.gguf", "size": 135 },
    ]);
    assert_eq!(gguf_files(&listing), vec![HubFile { path: "model-q4_k_m.gguf".into(), size: 415182688, sha256: sum.into() }]);
  }

  #[test]
  fn the_models_there_are_with_their_settings_and_their_removal() {
    let data = std::env::temp_dir().join(format!("typenova-hub-{}", std::process::id()));
    let _ = fs::remove_dir_all(&data);
    let id = "owner/repo-GGUF/small-q4_k_m.gguf";
    let path = path_of(&data, "owner/repo-GGUF", "small-q4_k_m.gguf");
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, b"GGUF").unwrap();
    fs::write(places::default_folder(&data).join("notes.txt"), b"mine").unwrap();
    assert_eq!(installed(&data).iter().map(|model| (model.id.as_str(), model.size, model.settings.context)).collect::<Vec<_>>(), vec![(id, 4, 16_384)]);
    let own = ModelSettings { context: 8_192, gpu_layers: Some(20), threads: Some(6) };
    save_settings(&data, id, own.clone()).unwrap();
    assert_eq!(settings_of(&data, id), own);
    assert!(save_settings(&data, id, ModelSettings { context: 100, ..own.clone() }).is_err());
    assert!(save_settings(&data, "../x/y.gguf", own.clone()).is_err());
    assert_eq!(file_of(&data, id), Some(path.clone()));
    remove(&data, id).unwrap();
    assert!(!path.exists() && !data.join("models").join("owner").exists(), "the empty folders go");
    assert!(places::default_folder(&data).join("notes.txt").exists(), "only the model goes");
    assert_eq!(settings_of(&data, id), ModelSettings::default());
    fs::remove_dir_all(&data).unwrap();
  }

  #[test]
  fn a_folder_of_the_persons_own_is_searched_in_any_layout_and_kept() {
    let data = std::env::temp_dir().join(format!("typenova-hub-own-{}", std::process::id()));
    let _ = fs::remove_dir_all(&data);
    let mine = data.join("my-models");
    let laid_out = mine.join("lmstudio-community").join("Qwen-GGUF").join("qwen-q4.gguf");
    let loose = mine.join("old").join("chat models").join("llama-q8.gguf");
    let spare = [mine.join("loose.gguf"), mine.join("mmproj-f16.gguf"), mine.join("big-00002-of-00002.gguf")];
    for path in [&laid_out, &loose].into_iter().chain(spare.iter()) {
      fs::create_dir_all(path.parent().unwrap()).unwrap();
      fs::write(path, b"GGUF").unwrap();
    }
    places::save(&data, &places::Places { main: None, extra: vec![mine.to_string_lossy().to_string()] }).unwrap();
    let models = installed(&data);
    let ids: Vec<&str> = models.iter().map(|model| model.id.as_str()).collect();
    assert_eq!(ids, vec!["lmstudio-community/Qwen-GGUF/qwen-q4.gguf", "local/chat-models/llama-q8.gguf", "local/my-models/loose.gguf"]);
    assert!(models.iter().all(|model| !model.own && model.folder == mine.to_string_lossy()));
    assert_eq!(file_of(&data, "local/chat-models/llama-q8.gguf"), Some(loose.clone()));
    assert!(remove(&data, "local/chat-models/llama-q8.gguf").is_err() && loose.exists(), "a model of a folder of the person's own stays");
    fs::remove_dir_all(&data).unwrap();
  }
}
