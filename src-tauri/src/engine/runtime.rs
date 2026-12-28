//! The engine of the local models: llama-server of llama.cpp. It is not in the installer: one fixed build is downloaded when the person first wants
//! a local model, in the variant that suits the computer (CPU, Vulkan or CUDA), checked against the sums written here and unpacked into the
//! data of TypeNova. Only one variant is kept.

use std::{fs, path::{Path, PathBuf}, process::{Command, Stdio}, sync::atomic::AtomicBool};

use super::fetch::{self, Wanted};
use crate::agent::command::quietly;

pub const BUILD: &str = "b13747";
const SOURCE: &str = "https://github.com/ggml-org/llama.cpp/releases/download/b13747";
pub const VARIANTS: [&str; 3] = ["cpu", "vulkan", "cuda"];

pub struct Asset { pub name: String, pub size: u64, pub sum: String }

fn asset(name: &str, size: u64, sum: &str) -> Asset { Asset { name: name.into(), size, sum: sum.into() } }

/// The archives of a variant (CUDA comes with its runtime in a second one).
pub fn assets(variant: &str) -> Vec<Asset> {
  #[cfg(debug_assertions)]
  if let Some(one) = e2e_asset() { return vec![one]; }
  match variant {
    "cpu" => vec![asset("llama-b13747-bin-win-cpu-x64.zip", 27_795_074, "35421f4353be56745c2e6465d765b7551fcab62389ef39ce38bd83eceea3e19c")],
    "vulkan" => vec![asset("llama-b13747-bin-win-vulkan-x64.zip", 31_199_959, "d59fc922d5e0a133ea489d1167b1887c5b1e890160aa5a9b499b4d7e013b6b62")],
    "cuda" => vec![
      asset("llama-b13747-bin-win-cuda-12.4-x64.zip", 394_329_211, "ccd61874dd122222896c76fd98f3aa3f3f6da9a67ba7fd66a9251c8e91385538"),
      asset("cudart-llama-bin-win-cuda-12.4-x64.zip", 391_443_627, "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6"),
    ],
    _ => Vec::new(),
  }
}

/// For the end-to-end tests only (a debug build): one archive on a server on this computer, `TYPENOVA_E2E_LLAMA_ASSET` being "size:sha256".
#[cfg(debug_assertions)]
fn e2e_asset() -> Option<Asset> {
  std::env::var("TYPENOVA_E2E_LLAMA_URL").ok().filter(|url| url.starts_with("http://127.0.0.1:"))?;
  let given = std::env::var("TYPENOVA_E2E_LLAMA_ASSET").ok()?;
  let (size, sum) = given.split_once(':')?;
  Some(asset("llama-e2e.zip", size.parse().ok()?, sum))
}

fn source() -> String {
  #[cfg(debug_assertions)]
  if let Some(url) = std::env::var("TYPENOVA_E2E_LLAMA_URL").ok().filter(|url| url.starts_with("http://127.0.0.1:")) { return url; }
  SOURCE.into()
}

pub fn size(variant: &str) -> u64 { assets(variant).iter().map(|asset| asset.size).sum() }

fn root(data: &Path) -> PathBuf { data.join("llama") }
fn folder(data: &Path, variant: &str) -> PathBuf { root(data).join(format!("{BUILD}-{variant}")) }
pub fn server_of(folder: &Path) -> PathBuf { folder.join(if cfg!(windows) { "llama-server.exe" } else { "llama-server" }) }

/// The variant that is unpacked, with its folder.
pub fn installed(data: &Path) -> Option<(String, PathBuf)> {
  VARIANTS.iter().map(|variant| (variant.to_string(), folder(data, variant))).find(|(_, folder)| server_of(folder).is_file())
}

/// A folder this module made: a build and a variant, an unpacking one, or the downloads.
fn ours(name: &str) -> bool {
  if name == "downloads" { return true; }
  let name = name.strip_suffix(".unpacking").unwrap_or(name);
  let Some((build, variant)) = name.split_once('-') else { return false };
  build.len() > 1 && build.starts_with('b') && build[1..].chars().all(|c| c.is_ascii_digit()) && VARIANTS.contains(&variant)
}

/// Removes the builds this module unpacked (all, or all but `keep`) and nothing else.
fn clear(data: &Path, keep: Option<&Path>) -> Result<(), String> {
  for entry in fs::read_dir(root(data)).into_iter().flatten().flatten() {
    let name = entry.file_name().to_string_lossy().into_owned();
    if !ours(&name) || name == "downloads" || keep.is_some_and(|keep| keep == entry.path()) { continue; }
    fs::remove_dir_all(entry.path()).map_err(|error| error.to_string())?;
  }
  Ok(())
}

/// The zips of Windows 10 and later unpack with its own tar; another tar earlier in PATH (Git's) does not, so it is named in full.
fn unpack(archive: &Path, into: &Path) -> Result<(), String> {
  let tar = if cfg!(windows) { std::env::var_os("SystemRoot").map(|root| PathBuf::from(root).join("System32").join("tar.exe")).filter(|path| path.is_file()).unwrap_or_else(|| PathBuf::from("tar.exe")) } else { PathBuf::from("tar") };
  let mut call = Command::new(tar);
  call.arg("-xf").arg(archive).arg("-C").arg(into).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
  quietly(&mut call);
  let output = call.output().map_err(|error| format!("could not unpack: {error}"))?;
  if output.status.success() { Ok(()) } else { Err(format!("could not unpack: {}", String::from_utf8_lossy(&output.stderr).trim())) }
}

/// Downloads and unpacks a variant; `Ok(false)` when it was cancelled (what was downloaded stays to be continued). `progress` is told the bytes of all its archives.
pub fn install(data: &Path, variant: &str, cancel: &AtomicBool, progress: &dyn Fn(u64)) -> Result<bool, String> {
  let assets = assets(variant);
  if assets.is_empty() { return Err("unknown variant".into()); }
  if !cfg!(all(windows, target_arch = "x86_64")) { return Err("the engine is offered for 64-bit Windows only".into()); }
  let downloads = root(data).join("downloads");
  let mut before = 0;
  for asset in &assets {
    let to = downloads.join(&asset.name);
    if !fetch::whole(&to, asset.size) {
      let url = format!("{}/{}", source(), asset.name);
      if !fetch::fetch(&Wanted { url: &url, size: asset.size, sum: &asset.sum }, &to, cancel, &|done| progress(before + done))? { return Ok(false); }
    }
    before += asset.size;
  }
  let target = folder(data, variant);
  let unpacking = target.with_extension("unpacking");
  let _ = fs::remove_dir_all(&unpacking);
  fs::create_dir_all(&unpacking).map_err(|error| error.to_string())?;
  for asset in &assets { unpack(&downloads.join(&asset.name), &unpacking)?; }
  if !server_of(&unpacking).is_file() { let _ = fs::remove_dir_all(&unpacking); return Err("the archive has no llama-server in it".into()); }
  let _ = fs::remove_dir_all(&target);
  fs::rename(&unpacking, &target).map_err(|error| error.to_string())?;
  clear(data, Some(&target))?;
  let _ = fs::remove_dir_all(&downloads);
  Ok(true)
}

/// Removes the engine: every build this module unpacked and its downloads.
pub fn remove(data: &Path) -> Result<(), String> {
  clear(data, None)?;
  let _ = fs::remove_dir_all(root(data).join("downloads"));
  let _ = fs::remove_dir(root(data));
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn every_variant_has_its_archives_with_sums() {
    for variant in VARIANTS {
      let all = assets(variant);
      assert!(!all.is_empty(), "{variant}");
      assert!(all.iter().all(|asset| asset.sum.len() == 64 && asset.size > 1_000_000 && asset.name.contains("win")), "{variant}");
    }
    assert!(size("cuda") > size("vulkan") && size("vulkan") > size("cpu"));
    assert!(assets("metal").is_empty());
  }

  #[test]
  fn only_the_folders_of_the_engine_are_removed() {
    let data = std::env::temp_dir().join(format!("typenova-engine-{}", std::process::id()));
    let _ = fs::remove_dir_all(&data);
    for name in ["b13747-cpu", "b13001-vulkan.unpacking", "downloads", "mine", "b13747-other"] { fs::create_dir_all(root(&data).join(name)).unwrap(); }
    fs::write(server_of(&root(&data).join("b13747-cpu")), b"x").unwrap();
    assert_eq!(installed(&data).map(|(variant, _)| variant), Some("cpu".to_string()));
    remove(&data).unwrap();
    let mut left: Vec<String> = fs::read_dir(root(&data)).unwrap().flatten().map(|entry| entry.file_name().to_string_lossy().into_owned()).collect();
    left.sort();
    assert_eq!(left, vec!["b13747-other".to_string(), "mine".to_string()]);
    assert!(installed(&data).is_none());
    fs::remove_dir_all(&data).unwrap();
  }
}
