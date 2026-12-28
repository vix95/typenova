//! What this computer has for a model: the processor, the memory, and the graphics cards (with the memory and the driver of an NVIDIA card).
//! From it the build of llama.cpp that suits it is chosen: CUDA for an NVIDIA card with a recent driver, Vulkan for another card, otherwise the processor.

use serde::Serialize;
use std::process::{Command, Stdio};
use std::sync::OnceLock;

use crate::agent::command::quietly;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Gpu {
  pub name: String,
  /// In bytes; 0 when it is not known.
  pub memory: u64,
  pub nvidia: bool,
  pub driver: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Hardware {
  pub cpu: String,
  pub threads: usize,
  /// The memory of the computer, in bytes (0 when it is not known).
  pub memory: u64,
  pub gpus: Vec<Gpu>,
  /// The build of llama.cpp that suits this computer: "cuda", "vulkan" or "cpu".
  pub recommended: String,
}

/// CUDA 12 works with an NVIDIA driver from version 528 on Windows.
const CUDA_DRIVER: u32 = 528;

fn output(program: &str, args: &[&str]) -> Option<String> {
  let mut call = Command::new(program);
  call.args(args).stdin(Stdio::null()).stderr(Stdio::null());
  quietly(&mut call);
  let output = call.output().ok()?;
  output.status.success().then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

/// The lines of `nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits` (the memory in MiB).
fn parse_nvidia(text: &str) -> Vec<Gpu> {
  text.lines().filter_map(|line| {
    let parts: Vec<&str> = line.split(',').map(str::trim).collect();
    let [name, memory, driver] = parts.as_slice() else { return None };
    (!name.is_empty()).then(|| Gpu { name: name.to_string(), memory: memory.parse::<u64>().unwrap_or(0) * 1024 * 1024, nvidia: true, driver: driver.to_string() })
  }).collect()
}

/// The other cards Windows knows, by their names. The adapters of Microsoft (the basic display, the remote desktop) are left out.
fn other_gpus(nvidia: &[Gpu]) -> Vec<Gpu> {
  if !cfg!(windows) { return Vec::new(); }
  let text = output("powershell", &["-NoProfile", "-NonInteractive", "-Command", "(Get-CimInstance Win32_VideoController).Name"]).unwrap_or_default();
  text.lines().map(str::trim)
    .filter(|name| !name.is_empty() && !name.contains("Microsoft") && !nvidia.iter().any(|gpu| gpu.name == *name))
    .map(|name| Gpu { name: name.to_string(), memory: 0, nvidia: name.contains("NVIDIA"), driver: String::new() })
    .collect()
}

fn cpu_name() -> String {
  let found = output("reg", &["query", r"HKLM\HARDWARE\DESCRIPTION\System\CentralProcessor\0", "/v", "ProcessorNameString"])
    .and_then(|text| text.lines().find_map(|line| line.split_once("REG_SZ").map(|(_, name)| name.trim().to_string())));
  found.filter(|name| !name.is_empty()).unwrap_or_else(|| std::env::var("PROCESSOR_IDENTIFIER").unwrap_or_default())
}

#[cfg(windows)]
fn memory() -> u64 {
  #[repr(C)]
  struct MemoryStatus { length: u32, load: u32, total: u64, available: u64, total_page: u64, available_page: u64, total_virtual: u64, available_virtual: u64, extended: u64 }
  #[link(name = "kernel32")]
  extern "system" { fn GlobalMemoryStatusEx(status: *mut MemoryStatus) -> i32; }
  let mut status = MemoryStatus { length: std::mem::size_of::<MemoryStatus>() as u32, load: 0, total: 0, available: 0, total_page: 0, available_page: 0, total_virtual: 0, available_virtual: 0, extended: 0 };
  // SAFETY: the structure has the layout of MEMORYSTATUSEX and its length is set, as the function asks.
  if unsafe { GlobalMemoryStatusEx(&mut status) } != 0 { status.total } else { 0 }
}

#[cfg(not(windows))]
fn memory() -> u64 { 0 }

fn driver_major(driver: &str) -> u32 { driver.split('.').next().and_then(|major| major.parse().ok()).unwrap_or(0) }

/// The build that suits the cards found.
pub fn recommend(gpus: &[Gpu]) -> &'static str {
  if gpus.iter().any(|gpu| gpu.nvidia && driver_major(&gpu.driver) >= CUDA_DRIVER) { return "cuda"; }
  if !gpus.is_empty() { return "vulkan"; }
  "cpu"
}

fn detect() -> Hardware {
  let nvidia = output("nvidia-smi", &["--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"]).map(|text| parse_nvidia(&text)).unwrap_or_default();
  let mut gpus = nvidia.clone();
  gpus.extend(other_gpus(&nvidia));
  let threads = std::thread::available_parallelism().map(usize::from).unwrap_or(1);
  Hardware { cpu: cpu_name(), threads, memory: memory(), recommended: recommend(&gpus).into(), gpus }
}

/// Found once a session: asking takes a second, and the cards do not change while the program runs.
pub fn hardware() -> Hardware {
  static FOUND: OnceLock<Hardware> = OnceLock::new();
  FOUND.get_or_init(detect).clone()
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_cards_of_nvidia_smi_are_read_and_the_build_is_chosen_by_them() {
    let gpus = parse_nvidia("NVIDIA GeForce RTX 3060 Laptop GPU, 6144, 595.97\r\nbroken line\n");
    assert_eq!(gpus, vec![Gpu { name: "NVIDIA GeForce RTX 3060 Laptop GPU".into(), memory: 6144 * 1024 * 1024, nvidia: true, driver: "595.97".into() }]);
    assert_eq!(recommend(&gpus), "cuda");
    let old = Gpu { driver: "472.12".into(), ..gpus[0].clone() };
    assert_eq!(recommend(&[old]), "vulkan", "a driver too old for CUDA 12");
    let radeon = Gpu { name: "AMD Radeon RX 7800 XT".into(), memory: 0, nvidia: false, driver: String::new() };
    assert_eq!(recommend(&[radeon]), "vulkan");
    assert_eq!(recommend(&[]), "cpu");
  }

  #[test]
  fn the_memory_of_this_computer_is_known() {
    if cfg!(windows) { assert!(memory() > 512 * 1024 * 1024); }
  }
}
