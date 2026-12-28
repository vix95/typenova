//! Where the models of the engine are. The main folder takes the downloads: `models` in the data of TypeNova, or a folder the person chose.
//! Folders of the person's own (of other programs, of other disks) are searched too, but only read: a model in one of them is never removed.
//! The choice is kept in `models-folders.json` in the data of TypeNova.

use serde::{Deserialize, Serialize};
use std::{fs, path::{Path, PathBuf}};

/// At most this many folders of the person's own.
pub const MAX_EXTRA: usize = 10;

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Places {
  /// The folder of the downloads; none for the one in the data of TypeNova.
  pub main: Option<String>,
  /// Folders with models that are only read.
  pub extra: Vec<String>,
}

fn file(data: &Path) -> PathBuf { data.join("models-folders.json") }

/// The folder in the data of TypeNova: the downloads go there when no other was chosen, and the settings of the models are kept there.
pub fn default_folder(data: &Path) -> PathBuf { data.join("models") }

fn key(path: &str) -> String { path.replace('\\', "/").trim_end_matches('/').to_lowercase() }

/// A folder that may be used: a whole path to a folder that is there.
fn usable(path: &str) -> bool { !path.trim().is_empty() && path.len() <= 1024 && Path::new(path).is_absolute() && Path::new(path).is_dir() }

/// The choice as it may be kept: each folder once, the main one not among the others, and no more than allowed.
pub fn check(places: &Places) -> Result<(), String> {
  if let Some(main) = &places.main { if !usable(main) { return Err(format!("The folder {main} is not there.")); } }
  if places.extra.len() > MAX_EXTRA { return Err(format!("At most {MAX_EXTRA} folders of your own.")); }
  let mut seen: Vec<String> = places.main.iter().map(|main| key(main)).collect();
  for folder in &places.extra {
    if !usable(folder) { return Err(format!("The folder {folder} is not there.")); }
    if seen.contains(&key(folder)) { return Err(format!("The folder {folder} is in the list already.")); }
    seen.push(key(folder));
  }
  Ok(())
}

/// The choice that was kept; what is not valid any more (a folder that went) is left out.
pub fn read(data: &Path) -> Places {
  let kept: Places = fs::read_to_string(file(data)).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default();
  Places { main: kept.main.filter(|main| usable(main)), extra: kept.extra.into_iter().filter(|folder| usable(folder)).take(MAX_EXTRA).collect() }
}

pub fn save(data: &Path, places: &Places) -> Result<(), String> {
  check(places)?;
  fs::create_dir_all(data).map_err(|error| error.to_string())?;
  fs::write(file(data), serde_json::to_string_pretty(places).map_err(|error| error.to_string())?).map_err(|error| error.to_string())
}

/// The folder the downloads go to.
pub fn main_folder(data: &Path) -> PathBuf { read(data).main.map(PathBuf::from).unwrap_or_else(|| default_folder(data)) }

/// The folders searched for models, each once: the main one, the one in the data of TypeNova (when another is the main one, its models stay
/// in use), then the person's own. True for a folder of TypeNova, whose models it may remove.
pub fn searched(data: &Path) -> Vec<(PathBuf, bool)> {
  let places = read(data);
  let mut all = vec![(main_folder(data), true)];
  if places.main.is_some() { all.push((default_folder(data), true)); }
  all.extend(places.extra.iter().map(|folder| (PathBuf::from(folder), false)));
  all
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_folders_are_kept_checked_and_searched_in_order() {
    let data = std::env::temp_dir().join(format!("typenova-places-{}", std::process::id()));
    let _ = fs::remove_dir_all(&data);
    let (main, own) = (data.join("big-disk"), data.join("lm-studio"));
    fs::create_dir_all(&main).unwrap();
    fs::create_dir_all(&own).unwrap();
    assert_eq!(main_folder(&data), default_folder(&data), "the data of TypeNova when nothing was chosen");
    assert_eq!(searched(&data), vec![(default_folder(&data), true)]);
    let text = |path: &Path| path.to_string_lossy().to_string();
    let places = Places { main: Some(text(&main)), extra: vec![text(&own)] };
    save(&data, &places).unwrap();
    assert_eq!(read(&data), places);
    assert_eq!(searched(&data), vec![(main.clone(), true), (default_folder(&data), true), (own.clone(), false)]);
    assert!(save(&data, &Places { main: None, extra: vec![text(&own), text(&own).to_uppercase()] }).is_err(), "a folder once");
    assert!(save(&data, &Places { main: Some(text(&own)), extra: vec![text(&own)] }).is_err(), "the main folder is not among the others");
    assert!(save(&data, &Places { main: Some("relative/folder".into()), extra: vec![] }).is_err());
    assert!(save(&data, &Places { main: None, extra: vec![text(&data.join("gone"))] }).is_err());
    fs::remove_dir_all(&own).unwrap();
    assert_eq!(read(&data).extra, Vec::<String>::new(), "a folder that went is left out");
    fs::remove_dir_all(&data).unwrap();
  }
}
