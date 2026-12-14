//! Shells that say where they are and what they were told to run, so that the window can bring a terminal back after a restart (its folder, its last command) and keep a
//! history of commands. The shell prints marks the screen does not show: `ESC ] 6973 ; <key> ; D ; <folder> BEL` before each prompt and `… ; C ; <command> BEL` when a
//! command starts. The key is made anew for each shell by the window: text that a program merely prints (a file with such a sequence in it) does not know it and is ignored.
//!
//! The same way a shell is given a file of its own for the commands the arrows up and down go through, so that every terminal has its own and not the one all shells share.
//!
//! Only what the shell itself knows is used, never the keys that were pressed, so a password typed at a question of a program is never part of it.

use portable_pty::CommandBuilder;
use std::path::{Path, PathBuf};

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
fn powershell_script(key: &str, history: Option<&Path>) -> String {
  let mark = format!("$Host.UI.Write([char]27 + ']6973;{key};");
  // The line reader reads its file when it reads its first line, so this comes in time.
  let own_history = history.map(|file| format!("if (Get-Command Set-PSReadLineOption -ErrorAction Ignore) {{ Set-PSReadLineOption -HistorySavePath '{}' -ErrorAction Ignore }};", file.to_string_lossy().replace('\'', "''"))).unwrap_or_default();
  [
    own_history,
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
  // The startup files of the person have chosen a file and read it by now: the one of this terminal takes its place before the first prompt.
  format!(r#"__tn_s=$?; if [ -n "$TN_HISTORY" ] && [ "$HISTFILE" != "$TN_HISTORY" ]; then HISTFILE=$TN_HISTORY; history -c; history -r; fi; history -a; printf '\033]6973;%s;D;%s\007' '{key}' "$(wslpath -w "$PWD" 2>/dev/null || pwd -W 2>/dev/null || pwd)"; (exit $__tn_s)"#)
}

/// Run after a command was read, before it starts.
fn bash_command(key: &str) -> String {
  format!(r#"__tn_c=$(HISTTIMEFORMAT= history 1); __tn_c=${{__tn_c#*[0-9]  }}; __tn_c=${{__tn_c//\\/\\\\}}; __tn_c=${{__tn_c//$'\n'/\\n}}; printf '\033]6973;%s;C;%s\007' '{key}' "$__tn_c""#)
}

fn existing(command: &CommandBuilder, name: &str) -> Option<String> {
  command.get_env(name).and_then(|value| value.to_str()).filter(|value| !value.trim().is_empty()).map(str::to_string)
}

/// The commands of one terminal: the file the shell keeps them in, and the ones the window knows (the oldest first), for a file that is not there yet.
pub struct OwnHistory { pub file: PathBuf, pub known: Vec<String> }

/// Puts the known commands in the file of a terminal that has none yet, the way its shell writes them. Without a file the shell makes one itself.
fn begin_history(history: &OwnHistory, kind: Kind) {
  if history.file.exists() { return; }
  if let Some(folder) = history.file.parent() { let _ = std::fs::create_dir_all(folder); }
  let lines: Vec<String> = history.known.iter().filter_map(|command| match kind {
    Kind::PowerShell => Some(command.replace('\n', "`\n")),
    // A command of several lines would come back as several commands.
    _ => (!command.contains('\n')).then(|| command.clone()),
  }).collect();
  if !lines.is_empty() { let _ = std::fs::write(&history.file, lines.join("\n") + "\n"); }
}

/// Makes the shell print marks with this key and use the history of its terminal. A shell that cannot is started as it is.
pub fn add_marks(command: &mut CommandBuilder, path: &str, args: &[String], key: &str, history: Option<&OwnHistory>) {
  if !valid_key(key) { return; }
  let kind = kind_of(path, args);
  // cmd keeps its commands in memory only: they are of one terminal anyway.
  let history = history.filter(|_| !matches!(kind, None | Some(Kind::Cmd)));
  if let (Some(history), Some(kind)) = (history, kind) { begin_history(history, kind); }
  match kind {
    Some(Kind::PowerShell) => command.args(["-NoExit", "-Command", &powershell_script(key, history.map(|own| own.file.as_path()))]),
    Some(Kind::Cmd) => {
      let prompt = existing(command, "PROMPT").unwrap_or_else(|| "$P$G".into());
      command.env("PROMPT", format!(r"$E]6973;{key};D;$P$E\{prompt}"));
    }
    Some(kind @ (Kind::Bash | Kind::Wsl)) => {
      // The code is kept in variables of its own: text in PS0 itself would first have its backslashes read as the signs of a prompt.
      command.env("TN_AT_PROMPT", bash_prompt(key));
      command.env("TN_AT_COMMAND", bash_command(key));
      if let Some(own) = history {
        // WSL turns a path of Windows into its own; the bash of Windows takes one with plain slashes.
        let file = own.file.to_string_lossy();
        command.env("TN_HISTORY", if kind == Kind::Wsl { file.into_owned() } else { file.replace('\\', "/") });
      }
      let own = r#"eval "$TN_AT_PROMPT""#;
      command.env("PROMPT_COMMAND", match existing(command, "PROMPT_COMMAND") { Some(before) if !before.contains("TN_AT_PROMPT") => format!("{own}; {before}"), _ => own.into() });
      command.env("PS0", r#"$(eval "$TN_AT_COMMAND")"#);
      if kind == Kind::Wsl {
        let passed = "TN_AT_PROMPT/u:TN_AT_COMMAND/u:PROMPT_COMMAND/u:PS0/u:TN_HISTORY/up";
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
      add_marks(&mut command, "/bin/bash", &[], bad, None);
      assert!(command.get_env("PS0").is_none());
    }
  }

  #[test]
  fn the_powershell_script_is_one_plain_argument() {
    let script = powershell_script("abcdefgh1234", Some(Path::new(r"C:\Users\O'Neil\t.txt")));
    assert!(!script.contains('"') && !script.contains('\n'));
    assert!(script.contains(r"'C:\Users\O''Neil\t.txt'"), "a quote in the path stays a part of it");
  }

  #[test]
  fn the_history_of_a_terminal_begins_with_what_is_known_and_is_never_written_over() {
    let folder = std::env::temp_dir().join(format!("typenova-history-{}", std::process::id()));
    let own = |name: &str| OwnHistory { file: folder.join(name), known: vec!["one".into(), "two\nlines".into()] };
    begin_history(&own("ps"), Kind::PowerShell);
    assert_eq!(std::fs::read_to_string(folder.join("ps")).unwrap(), "one\ntwo`\nlines\n");
    begin_history(&own("sh"), Kind::Bash);
    assert_eq!(std::fs::read_to_string(folder.join("sh")).unwrap(), "one\n");
    std::fs::write(folder.join("ps"), "mine\n").unwrap();
    begin_history(&own("ps"), Kind::PowerShell);
    assert_eq!(std::fs::read_to_string(folder.join("ps")).unwrap(), "mine\n");
    let _ = std::fs::remove_dir_all(&folder);
  }
}
