//! The local models of the Code page in TypeNova itself: the computer's hardware, the engine (llama.cpp, downloaded when first wanted), the models
//! found and downloaded from Hugging Face with their settings, and the server that runs one of them for the agent. Nothing here leaves the computer
//! but the downloads; the server listens on 127.0.0.1 only.

mod fetch;
mod hardware;
mod hub;
mod places;
mod runtime;
mod server;

use crate::ai::{failure, AiFailure};
use hub::{LocalModel, ModelSettings};
use serde::Serialize;
use serde_json::{json, Value};
use std::{path::PathBuf, sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex}};
use tauri::{ipc::Channel, AppHandle, Manager};

/// The cancel sign of the download that goes on (the engine or a model: one at a time).
static DOWNLOAD: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);
/// The cancel sign of a load the person started in the window.
static LOADING: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);

fn data(app: &AppHandle) -> Result<PathBuf, String> { app.path().app_data_dir().map_err(|error| error.to_string()) }

async fn away<T: Send + 'static>(job: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
  tauri::async_runtime::spawn_blocking(job).await.map_err(|error| error.to_string())?
}

fn new_sign(slot: &Mutex<Option<Arc<AtomicBool>>>) -> Result<Arc<AtomicBool>, String> {
  let sign = Arc::new(AtomicBool::new(false));
  let mut slot = slot.lock().map_err(|error| error.to_string())?;
  if let Some(old) = slot.replace(sign.clone()) { old.store(true, Ordering::SeqCst); }
  Ok(sign)
}

fn cancel(slot: &Mutex<Option<Arc<AtomicBool>>>) {
  if let Ok(mut slot) = slot.lock() { if let Some(sign) = slot.take() { sign.store(true, Ordering::SeqCst); } }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Variant { id: &'static str, size: u64 }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
  build: &'static str,
  variants: Vec<Variant>,
  /// The variant of the engine that is unpacked.
  installed: Option<String>,
  models: Vec<LocalModel>,
  loaded: Option<server::Loaded>,
}

#[tauri::command]
pub async fn engine_state(app: AppHandle) -> Result<State, String> {
  let data = data(&app)?;
  away(move || Ok(State {
    build: runtime::BUILD,
    variants: runtime::VARIANTS.iter().map(|id| Variant { id, size: runtime::size(id) }).collect(),
    installed: runtime::installed(&data).map(|(variant, _)| variant),
    models: hub::installed(&data),
    loaded: server::loaded(),
  })).await
}

#[tauri::command]
pub async fn engine_hardware() -> Result<hardware::Hardware, String> { away(|| Ok(hardware::hardware())).await }

/// Downloads and unpacks the engine; true when it is there, false when the person cancelled. Another variant goes.
#[tauri::command]
pub async fn engine_install(app: AppHandle, variant: String, on_progress: Channel<u64>) -> Result<bool, String> {
  let data = data(&app)?;
  let sign = new_sign(&DOWNLOAD)?;
  away(move || {
    if runtime::installed(&data).is_some_and(|(have, _)| have == variant) { return Ok(true); }
    server::stop();
    runtime::install(&data, &variant, &sign, &|done| { let _ = on_progress.send(done); })
  }).await
}

#[tauri::command]
pub async fn engine_remove(app: AppHandle) -> Result<(), String> {
  let data = data(&app)?;
  away(move || { server::stop(); runtime::remove(&data) }).await
}

#[tauri::command]
pub async fn engine_hub_search(words: String, sort: String) -> Result<Value, String> { away(move || hub::search(&words, &sort)).await }

#[tauri::command]
pub async fn engine_hub_files(repo: String) -> Result<Vec<hub::HubFile>, String> { away(move || hub::files(&repo)).await }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folders {
  /// The folder of the downloads the person chose; none for the one in the data of TypeNova.
  main: Option<String>,
  /// The one in the data of TypeNova.
  default: String,
  /// The folders of the person's own, only read.
  extra: Vec<String>,
}

fn folders_of(data: &std::path::Path) -> Folders {
  let places = places::read(data);
  Folders { main: places.main, default: places::default_folder(data).to_string_lossy().to_string(), extra: places.extra }
}

#[tauri::command]
pub async fn engine_folders(app: AppHandle) -> Result<Folders, String> {
  let data = data(&app)?;
  away(move || Ok(folders_of(&data))).await
}

/// Keeps the folders of the models: the main one (none for the one in the data of TypeNova) and the person's own.
#[tauri::command]
pub async fn engine_set_folders(app: AppHandle, main: Option<String>, extra: Vec<String>) -> Result<Folders, String> {
  let data = data(&app)?;
  away(move || {
    places::save(&data, &places::Places { main, extra })?;
    Ok(folders_of(&data))
  }).await
}

/// Downloads a model; true when it is there, false when the person cancelled (what came stays to be continued).
#[tauri::command]
pub async fn engine_model_download(app: AppHandle, repo: String, file: String, on_progress: Channel<u64>) -> Result<bool, String> {
  let data = data(&app)?;
  let sign = new_sign(&DOWNLOAD)?;
  away(move || hub::download(&data, &repo, &file, &sign, &|done| { let _ = on_progress.send(done); })).await
}

#[tauri::command]
pub fn engine_download_cancel() { cancel(&DOWNLOAD); }

#[tauri::command]
pub async fn engine_model_remove(app: AppHandle, id: String) -> Result<(), String> {
  let data = data(&app)?;
  away(move || {
    if server::loaded().is_some_and(|loaded| loaded.id == id) { server::stop(); }
    hub::remove(&data, &id)
  }).await
}

#[tauri::command]
pub async fn engine_model_settings(app: AppHandle, id: String, settings: ModelSettings) -> Result<(), String> {
  let data = data(&app)?;
  away(move || hub::save_settings(&data, &id, settings)).await
}

/// Starts the server with a model and its settings: the address of its API.
fn ensure(app: &AppHandle, id: &str, cancel: &AtomicBool) -> Result<String, AiFailure> {
  let data = data(app).map_err(|message| failure("engine_failed", None, message))?;
  let (_, folder) = runtime::installed(&data).ok_or_else(|| failure("engine_missing", None, "The engine of the local models is not installed."))?;
  let model = hub::file_of(&data, id).ok_or_else(|| failure("engine_model", None, format!("The model {id} is not on this computer.")))?;
  server::ensure(&runtime::server_of(&folder), &model, id, &hub::settings_of(&data, id), cancel).map_err(|message| failure("engine_failed", None, message))
}

/// Loads a model in the window (the first request would do it too); cancelled by `engine_unload`.
#[tauri::command]
pub async fn engine_load(app: AppHandle, id: String) -> Result<(), AiFailure> {
  let sign = new_sign(&LOADING).map_err(|message| failure("engine_failed", None, message))?;
  tauri::async_runtime::spawn_blocking(move || ensure(&app, &id, &sign).map(|_| ())).await.map_err(|error| failure("engine_failed", None, error.to_string()))?
}

#[tauri::command]
pub async fn engine_unload() -> Result<(), String> {
  cancel(&LOADING);
  away(|| { server::stop(); Ok(()) }).await
}

// ---- For the agent

/// The models there are, as a service of chat completions lists them (the context is the one set for each).
pub fn models_for_agent(app: &AppHandle) -> Result<Value, AiFailure> {
  let data = data(app).map_err(|message| failure("engine_failed", None, message))?;
  if runtime::installed(&data).is_none() { return Ok(json!([])); }
  Ok(Value::Array(hub::installed(&data).into_iter().map(|model| {
    let name = model.file.rsplit('/').next().unwrap_or(&model.file).trim_end_matches(".gguf").to_string();
    json!({ "id": model.id, "name": name, "context_length": model.settings.context })
  }).collect()))
}

/// The address of the engine with the model of a request, loading it when needed; the request is marked as going on until the guard goes.
pub fn serve_for_agent(app: &AppHandle, id: &str, cancel: &AtomicBool) -> Result<(String, server::Use), AiFailure> {
  let using = server::Use::begin();
  ensure(app, id, cancel).map(|base| (base, using))
}

/// The program is closing: the engine ends with it.
pub fn end_all() { cancel(&DOWNLOAD); cancel(&LOADING); server::stop(); }
