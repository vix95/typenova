//! What the Git commands of the interface share: the branch in use, the remote it goes to, whether something is in progress in the repository, and the push.
//!
//! A push is a plain `git push`: never forced, never without hooks. Everything goes through the `git` executable with an argument list (never a shell).

use crate::git::run_git;
use std::path::{Path, PathBuf};

fn git_dir(repo: &str) -> Option<PathBuf> {
  let text = run_git(repo, &["rev-parse", "--git-dir"]).ok()?;
  let dir = PathBuf::from(text.trim());
  Some(if dir.is_absolute() { dir } else { Path::new(repo).join(dir) })
}

/// What is in progress in the repository (a state in which staging everything is wrong), if anything.
pub(crate) fn operation_in_progress(repo: &str) -> Option<&'static str> {
  let dir = git_dir(repo)?;
  [("MERGE_HEAD", "merge"), ("rebase-merge", "rebase"), ("rebase-apply", "rebase"), ("CHERRY_PICK_HEAD", "cherry-pick"), ("REVERT_HEAD", "revert")]
    .into_iter()
    .find(|(name, _)| dir.join(name).exists())
    .map(|(_, label)| label)
}

pub(crate) fn current_branch(repo: &str) -> Option<String> {
  run_git(repo, &["symbolic-ref", "--short", "-q", "HEAD"]).ok().map(|text| text.trim().to_string()).filter(|text| !text.is_empty())
}

pub(crate) fn upstream_of_head(repo: &str) -> Option<String> {
  run_git(repo, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]).ok().map(|text| text.trim().to_string()).filter(|text| !text.is_empty())
}

/// The remote a branch without an upstream is pushed to: `origin`, or the only remote there is.
pub(crate) fn push_remote(repo: &str) -> Option<String> {
  let text = run_git(repo, &["remote"]).ok()?;
  let remotes: Vec<&str> = text.lines().map(str::trim).filter(|line| !line.is_empty()).collect();
  if remotes.contains(&"origin") { Some("origin".to_string()) } else if remotes.len() == 1 { Some(remotes[0].to_string()) } else { None }
}

pub(crate) fn blocked_reason(repo: &str, conflicts: bool, branch: &Option<String>) -> Option<String> {
  if branch.is_none() {
    return Some("detached HEAD".into());
  }
  if let Some(operation) = operation_in_progress(repo) {
    return Some(format!("{operation} in progress"));
  }
  if conflicts { Some("conflicts".into()) } else { None }
}

/// Pushes the branch in use with a plain `git push`: to its upstream, else (first push) to `origin` or the only remote, setting the upstream. Returns whether it was pushed, where to, and why not.
pub(crate) fn push_branch(repo: &str, upstream: &Option<String>, remote: &Option<String>, branch: &str) -> (bool, Option<String>, Option<String>) {
  match (upstream, remote) {
    (Some(upstream), _) => match run_git(repo, &["push"]) {
      Ok(_) => (true, Some(upstream.clone()), None),
      Err(error) => (false, None, Some(error)),
    },
    (None, Some(remote)) => match run_git(repo, &["push", "-u", remote, branch]) {
      Ok(_) => (true, Some(format!("{remote}/{branch}")), None),
      Err(error) => (false, None, Some(error)),
    },
    (None, None) => (false, None, Some("the repository has no remote to push to".to_string())),
  }
}
