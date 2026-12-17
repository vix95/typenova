//! Paths on a server: always with forward slashes and from its root.

/// A name in a folder of the server.
pub fn join(folder: &str, name: &str) -> String {
  let folder = folder.trim_end_matches('/');
  format!("{folder}/{}", name.trim_start_matches('/'))
}

/// The folder a path is in ("/" for the root and what lies right in it).
pub fn parent(path: &str) -> &str {
  let path = path.trim_end_matches('/');
  match path.rfind('/') { Some(0) | None => "/", Some(at) => &path[..at] }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn paths_of_the_server_are_joined_and_climbed() {
    assert_eq!(join("/", "a"), "/a");
    assert_eq!(join("/www/", "b.txt"), "/www/b.txt");
    assert_eq!(join("/www", "/c"), "/www/c");
    assert_eq!(parent("/www/site/a.txt"), "/www/site");
    assert_eq!(parent("/www"), "/");
    assert_eq!(parent("/"), "/");
    assert_eq!(parent("/www/site/"), "/www");
  }
}
