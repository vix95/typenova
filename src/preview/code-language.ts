/** The name of a language as people write it, for the header of a block of code. */
const NAMES: Readonly<Record<string, string>> = {
  js: "JavaScript", mjs: "JavaScript", cjs: "JavaScript", javascript: "JavaScript", jsx: "JSX", ts: "TypeScript", typescript: "TypeScript", tsx: "TSX",
  py: "Python", python: "Python", python3: "Python", rb: "Ruby", ruby: "Ruby", rs: "Rust", rust: "Rust", go: "Go", golang: "Go", java: "Java", kt: "Kotlin", kotlin: "Kotlin",
  c: "C", h: "C", cpp: "C++", "c++": "C++", cs: "C#", csharp: "C#", "c#": "C#", php: "PHP", swift: "Swift", scala: "Scala", lua: "Lua", r: "R", perl: "Perl", dart: "Dart",
  sh: "Shell", shell: "Shell", bash: "Bash", zsh: "Zsh", ps1: "PowerShell", powershell: "PowerShell", pwsh: "PowerShell", bat: "Batch", cmd: "Batch", batch: "Batch",
  html: "HTML", xml: "XML", css: "CSS", scss: "SCSS", less: "Less", json: "JSON", jsonc: "JSON", yaml: "YAML", yml: "YAML", toml: "TOML", ini: "INI", sql: "SQL",
  md: "Markdown", markdown: "Markdown", diff: "Diff", dockerfile: "Dockerfile", docker: "Dockerfile", makefile: "Makefile", graphql: "GraphQL", latex: "LaTeX", tex: "LaTeX",
};

/** An unknown language keeps the name it was given. */
export const codeLanguageName = (language: string): string => NAMES[language.toLowerCase()] ?? language;
