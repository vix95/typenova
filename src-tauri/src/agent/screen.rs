//! A picture of the screen for the agent (`take_screenshot`). The window has asked the person first, unless the way of working is without questions.
//! No library is needed: Windows draws the screen with .NET from PowerShell, macOS has `screencapture`, and on Linux the first tool of the desktop
//! that is there is used. The picture is written to a file of its own in the temporary folder, read, and removed.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Screenshot { media_type: String, data: String, width: u32, height: u32, monitors: u32 }

/// The size written in the head of a PNG file.
fn png_size(bytes: &[u8]) -> Option<(u32, u32)> {
  if bytes.len() < 24 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" || &bytes[12..16] != b"IHDR" { return None; }
  let number = |at: usize| u32::from_be_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]);
  Some((number(16), number(20)))
}

fn picture(bytes: Vec<u8>, monitors: u32) -> Result<Screenshot, String> {
  let (width, height) = png_size(&bytes).ok_or("The screenshot is not a PNG picture.")?;
  Ok(Screenshot { media_type: "image/png".into(), data: STANDARD.encode(bytes), width, height, monitors })
}

fn quiet(command: &mut Command) -> &mut Command {
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    command.creation_flags(0x0800_0000); // no console window
  }
  command.stdin(Stdio::null())
}

/// Draws the screen into `file` and gives the number of monitors.
#[cfg(windows)]
fn capture(file: &Path, monitor: Option<u32>) -> Result<u32, String> {
  let path = file.to_string_lossy().replace('\'', "''");
  let script = format!(r#"$ErrorActionPreference = 'Stop'
Add-Type -Name Dpi -Namespace TypeNova -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
[void][TypeNova.Dpi]::SetProcessDPIAware()
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$all = [System.Windows.Forms.Screen]::AllScreens
$wanted = {wanted}
if ($wanted -gt $all.Length) {{ Write-Output "monitors $($all.Length)"; exit 3 }}
$box = if ($wanted -ge 1) {{ $all[$wanted - 1].Bounds }} else {{ [System.Windows.Forms.SystemInformation]::VirtualScreen }}
$picture = New-Object System.Drawing.Bitmap $box.Width, $box.Height
$drawing = [System.Drawing.Graphics]::FromImage($picture)
$drawing.CopyFromScreen($box.X, $box.Y, 0, 0, $box.Size)
$picture.Save('{path}', [System.Drawing.Imaging.ImageFormat]::Png)
Write-Output "monitors $($all.Length)""#, wanted = monitor.unwrap_or(0));
  let output = quiet(Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &script]))
    .output().map_err(|error| format!("PowerShell could not be started: {error}"))?;
  let said = String::from_utf8_lossy(&output.stdout);
  let monitors = said.split_whitespace().skip_while(|word| *word != "monitors").nth(1).and_then(|word| word.parse().ok()).unwrap_or(1);
  if output.status.code() == Some(3) { return Err(format!("There is no monitor {}: the computer has {monitors}.", monitor.unwrap_or(0))); }
  if !output.status.success() { return Err(format!("The screen could not be drawn: {}", String::from_utf8_lossy(&output.stderr).trim())); }
  Ok(monitors)
}

#[cfg(target_os = "macos")]
fn capture(file: &Path, monitor: Option<u32>) -> Result<u32, String> {
  let mut command = Command::new("screencapture");
  command.arg("-x");
  if let Some(number) = monitor { command.arg(format!("-D{number}")); }
  let status = quiet(command.arg(file)).status().map_err(|error| error.to_string())?;
  if status.success() && file.exists() { Ok(1) } else { Err("The screen could not be drawn. Allow TypeNova to record the screen in the settings of the system.".into()) }
}

#[cfg(all(unix, not(target_os = "macos")))]
fn capture(file: &Path, _monitor: Option<u32>) -> Result<u32, String> {
  let path = file.to_string_lossy().to_string();
  let tools: [(&str, Vec<&str>); 5] = [("grim", vec![&path]), ("gnome-screenshot", vec!["-f", &path]), ("spectacle", vec!["-b", "-n", "-f", "-o", &path]), ("import", vec!["-window", "root", &path]), ("scrot", vec!["-o", &path])];
  for (name, args) in tools {
    if let Ok(status) = quiet(&mut Command::new(name)).args(args).stdout(Stdio::null()).stderr(Stdio::null()).status() {
      if status.success() && file.exists() { return Ok(1); }
    }
  }
  Err("No program to take screenshots was found. Install grim, gnome-screenshot, spectacle, ImageMagick or scrot.".into())
}

fn take(monitor: Option<u32>) -> Result<Screenshot, String> {
  // For the end-to-end tests only (a debug build): a picture from a file in the place of the screen.
  #[cfg(debug_assertions)]
  if let Ok(stand_in) = std::env::var("TYPENOVA_E2E_SCREENSHOT") {
    return picture(std::fs::read(&stand_in).map_err(|error| error.to_string())?, 2);
  }
  let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|time| time.as_nanos()).unwrap_or(0);
  let file: PathBuf = std::env::temp_dir().join(format!("typenova-screen-{}-{stamp}.png", std::process::id()));
  let result = capture(&file, monitor).and_then(|monitors| picture(std::fs::read(&file).map_err(|error| error.to_string())?, monitors));
  let _ = std::fs::remove_file(&file);
  result
}

/// `monitor` counts from 1; without it all monitors together.
#[tauri::command]
pub async fn agent_screenshot(monitor: Option<u32>) -> Result<Screenshot, String> {
  super::blocking(move || take(monitor.filter(|number| *number > 0))).await
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_size_is_read_from_the_head_of_a_png() {
    let mut head = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    head.extend_from_slice(&1920u32.to_be_bytes());
    head.extend_from_slice(&1080u32.to_be_bytes());
    assert_eq!(png_size(&head), Some((1920, 1080)));
    assert_eq!(png_size(b"GIF89a"), None);
    assert!(picture(b"not a picture".to_vec(), 1).is_err());
  }
}
