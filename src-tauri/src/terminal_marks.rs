//! Shells that say where they are and what they were told to run, so that the window can bring a terminal back after a restart (its folder, its last command) and keep a
//! history of commands. The shell prints marks the screen does not show: `ESC ] 6973 ; <key> ; D ; <folder> BEL` before each prompt and `… ; C ; <command> BEL` when a
//! command starts. The key is made anew for each shell by the window: text that a program merely prints (a file with such a sequence in it) does not know it and is ignored.
//!
//! Only what the shell itself knows is used, never the keys that were pressed, so a password typed at a question of a program is never part of it.

use portable_pty::CommandBuilder;
use std::path::Path;

/// The shells that can be asked for marks without touching any of the person's own files.
#[derive(Debug, PartialEq, Clone, Copy)]
enum Kind { PowerShell, Cmd, Bash, Wsl }

/// Keys the window may give: plain characters only, as the key goes into scripts.
fn valid_key(key: &str) -> bool { (8..=64).contains(&key.len()) && key.chars().all(|c| c.is_ascii_alphanumeric()) }

/// What kind of shell this is, or none when it has arguments of its own that the marks would get in the way of.
fn kind_of(path: &str, args: &[String]) -> Option<Kind> {
  let name = Path::new(path).file_stem()?.to_str()?.to_ascii_lowercase();
  let args: Vec<&str> = args.iter().map(String::as_str).collect();
  match name.as_str() {
    "pwsh" | "powershell" if args.is_empty() || args == ["-NoLogo"] => Some(Kind::PowerShell),
    "cmd" if args.is_empty() => Some(Kind::Cmd),
    "bash" if args.iter().all(|arg| matches!(*arg, "--login" | "-l" | "-i")) => Some(Kind::Bash),
    "wsl" if args.is_empty() => Some(Kind::Wsl),
    _ => None,
  }
}

/// Wraps the prompt and the line reader the person has (their own profile has already run). It has no double quote in it, so it passes as one argument.
fn powershell_script(key: &str) -> String {
  let mark = format!("$Host.UI.Write([char]27 + ']6973;{key};");
  [
    "$global:__tnPrompt = $function:prompt;".to_string(),
    "function global:prompt { $ok = $?; $at = $ExecutionContext.SessionState.Path.CurrentLocation;".into(),
    format!("if ($at.Provider.Name -eq 'FileSystem') {{ {mark}D;' + $at.ProviderPath + [char]7) }};"),
    "if (-not $ok) { Write-Error 'x' -ErrorAction Ignore }; & $global:__tnPrompt };".into(),
    "if ($function:PSConsoleHostReadLine) { $global:__tnRead = $function:PSConsoleHostReadLine;".into(),
    "function global:PSConsoleHostReadLine { $line = & $global:__tnRead;".into(),
    r"$told = ([string]$line).Replace('\', '\\').Replace([string][char]10, '\n') -replace '[\x00-\x1f\x7f]', '';".into(),
    format!("{mark}C;' + $told + [char]7); $line }} }}"),
  ].join(" ")
}

/// Run before each prompt of bash: the folder as Windows names it where there is such a name, and the history written to its file at once (a terminal that is closed with the program would lose it).
fn bash_prompt(key: &str) -> String {
  format!(r#"__tn_s=$?; history -a; printf '\033]6973;%s;D;%s\007' '{key}' "$(wslpath -w "$PWD" 2>/dev/null || pwd -W 2>/dev/null || pwd)"; (exit $__tn_s)"#)
}

/// Run after a command was read, before it starts.
fn bash_command(key: &str) -> String {
  format!(r#"__tn_c=$(HISTTIMEFORMAT= history 1); __tn_c=${{__tn_c#*[0-9]  }}; __tn_c=${{__tn_c//\\/\\\\}}; __tn_c=${{__tn_c//$'\n'/\\n}}; printf '\033]6973;%s;C;%s\007' '{key}' "$__tn_c""#)
}

fn existing(command: &CommandBuilder, name: &str) -> Option<String> {
  command.get_env(name).and_then(|value| value.to_str()).filter(|value| !value.trim().is_empty()).map(str::to_string)
}

/// Makes the shell print marks with this key. A shell that cannot is started as it is.
pub fn add_marks(command: &mut CommandBuilder, path: &str, args: &[String], key: &str) {
  if !valid_key(key) { return; }
  match kind_of(path, args) {
    Some(Kind::PowerShell) => command.args(["-NoExit", "-Command", &powershell_script(key)]),
    Some(Kind::Cmd) => {
      let prompt = existing(command, "PROMPT").unwrap_or_else(|| "$P$G".into());
      command.env("PROMPT", format!(r"$E]6973;{key};D;$P$E\{prompt}"));
    }
    Some(kind @ (Kind::Bash | Kind::Wsl)) => {
      // The code is kept in variables of its own: text in PS0 itself would first have its backslashes read as the signs of a prompt.
      command.env("TN_AT_PROMPT", bash_prompt(key));
      command.env("TN_AT_COMMAND", bash_command(key));
      let own = r#"eval "$TN_AT_PROMPT""#;
      command.env("PROMPT_COMMAND", match existing(command, "PROMPT_COMMAND") { Some(before) if !before.contains("TN_AT_PROMPT") => format!("{own}; {before}"), _ => own.into() });
      command.env("PS0", r#"$(eval "$TN_AT_COMMAND")"#);
      if kind == Kind::Wsl {
        let passed = "TN_AT_PROMPT/u:TN_AT_COMMAND/u:PROMPT_COMMAND/u:PS0/u";
        command.env("WSLENV", existing(command, "WSLENV").map_or_else(|| passed.into(), |before| format!("{before}:{passed}")));
      }
    }
    None => {}
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn args(list: &[&str]) -> Vec<String> { list.iter().map(|item| item.to_string()).collect() }

  #[test]
  fn only_shells_started_plainly_are_asked_for_marks() {
    assert_eq!(kind_of(r"C:\Program Files\PowerShell\7\pwsh.exe", &args(&["-NoLogo"])), Some(Kind::PowerShell));
    assert_eq!(kind_of(r"C:\Windows\System32\cmd.exe", &[]), Some(Kind::Cmd));
    assert_eq!(kind_of(r"C:\Windows\System32\cmd.exe", &args(&["/k", "x.bat"])), None);
    assert_eq!(kind_of("/bin/bash", &args(&["--login", "-i"])), Some(Kind::Bash));
    assert_eq!(kind_of("/bin/bash", &args(&["-c", "ls"])), None);
    assert_eq!(kind_of("/usr/bin/fish", &[]), None);
  }

  #[test]
  fn a_key_that_could_be_code_is_refused() {
    assert!(valid_key("abc123DEF456"));
    for bad in ["", "short", "abc'; rm -rf /", "abcdefgh$(x)", "abcdefgh;ijk"] {
      assert!(!valid_key(bad), "{bad}");
      let mut command = CommandBuilder::new("bash");
      add_marks(&mut command, "/bin/bash", &[], bad);
      assert!(command.get_env("PS0").is_none());
    }
  }

  #[test]
  fn the_powershell_script_is_one_plain_argument() {
    let script = powershell_script("abcdefgh1234");
    assert!(!script.contains('"') && !script.contains('\n'));
  }
}
