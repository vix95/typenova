/** What the agent may do by itself and what the person is asked about. Pure: no DOM. The rule of thumb: looking is free inside the folder of the session, changing and running depend on the mode, and what cannot be undone is always asked about, except in the "full" mode, which asks only about what would harm the system itself. */

export type Mode = "ask" | "edits" | "plan" | "auto" | "full";
export const MODES: readonly Mode[] = ["ask", "edits", "plan", "auto", "full"];

export type Verdict = "allow" | "ask" | "deny";

/** A command taken apart at `&&`, `||`, `;` and `|`, or null when it holds something that is not understood here (a redirection, a substitution, a background sign, an open quote). */
export function commandParts(command: string): string[][] | null {
  const parts: string[][] = [[]];
  let word = "", started = false, quote = "";
  const endWord = (): void => { if (started) parts[parts.length - 1].push(word); word = ""; started = false; };
  for (let i = 0; i < command.length; i++) {
    const sign = command[i];
    if (quote) {
      if (sign === quote) { quote = ""; continue; }
      if (quote === '"' && (sign === "$" || sign === "`" || sign === "\\")) return null;
      word += sign;
      continue;
    }
    if (sign === "'" || sign === '"') { quote = sign; started = true; }
    else if (sign === " " || sign === "\t") endWord();
    else if ("<>`$\\\n\r(){}".includes(sign)) return null;
    else if (sign === "&" || sign === "|" || sign === ";") {
      endWord();
      const double = command[i + 1] === sign;
      if (sign === "&" && !double) return null;
      if (double) i++;
      parts.push([]);
    } else { word += sign; started = true; }
  }
  if (quote) return null;
  endWord();
  return parts.every(part => part.length) ? parts : null;
}

const LOOKING = new Set(["ls", "pwd", "cat", "head", "tail", "wc", "echo", "which", "file", "stat", "tree", "date", "whoami", "uname", "grep", "rg", "uniq", "cut", "diff", "basename", "dirname"]);
const GIT_LOOKING = new Set(["status", "diff", "log", "show", "rev-parse", "ls-files", "blame", "describe", "shortlog"]);
const VERSIONED = new Set(["node", "npm", "pnpm", "yarn", "python", "python3", "pip", "cargo", "rustc", "go", "java", "dotnet", "git", "tsc", "ruby", "php"]);

/** An argument that leads out of the folder (or could: a home folder, an environment variable). */
const leadsOut = (word: string): boolean => /^(?:[A-Za-z]:|[\\/]|~)/.test(word) || /=(?:[A-Za-z]:[\\/]|[\\/]|~)/.test(word) || /(?:^|[\\/=])\.\.(?:[\\/]|$)/.test(word) || word.includes("%");

/** A part of a command that only looks at something in the folder. */
export function onlyLooks(words: readonly string[]): boolean {
  const [program, ...rest] = words;
  if (rest.some(leadsOut)) return false;
  if (VERSIONED.has(program) && rest.length === 1 && /^(?:--version|-v|-V|version)$/.test(rest[0])) return true;
  if (program === "git") {
    const [verb, ...options] = rest;
    if (options.some(option => /^(?:--output|-O|--ext-diff|--textconv|--open-files)/.test(option))) return false;
    if (GIT_LOOKING.has(verb)) return true;
    if (verb === "branch") return options.every(option => /^(?:-a|-r|-v|-vv|--list|--show-current|--all)$/.test(option));
    return verb === "remote" && options.every(option => option === "-v");
  }
  return LOOKING.has(program) && !(program === "rg" && rest.some(option => option.startsWith("--pre"))) && !(program === "tree" && rest.includes("-o"));
}

/** What cannot be taken back, or reaches beyond this computer: asked about even when nothing else is. */
const GRAVE: readonly RegExp[] = [
  /\brm\s+(?:-\w*[rRfF]|--recursive|--force)/, /\b(?:Remove-Item|rmdir|rd|del|erase)\b.*(?:-Recurse|-Force|\/s|\/q)/i, /\bgit\s+(?:\S+\s+)*?(?:push|clean|filter-branch|filter-repo)\b/, /\bgit\s+(?:\S+\s+)*?reset\b.*--(?:hard|merge|keep)/,
  /\bgit\s+(?:\S+\s+)*?(?:checkout|restore)\b.*(?:\s\.|\s--\s)/, /\bgit\s+(?:\S+\s+)*?(?:branch|tag)\s+(?:-D|-d|--delete)/, /\bgit\s+(?:\S+\s+)*?stash\s+(?:drop|clear)/, /\b(?:npm|pnpm|yarn|cargo|twine|gem|dotnet\s+nuget)\s+(?:publish|push|unpublish|yank)\b/,
  /\bgh\s+(?:pr|release|repo|issue|api|workflow|secret)\b/, /\b(?:sudo|doas|runas|su)\b/, /\b(?:shutdown|reboot|mkfs|diskpart|format|dd|reg|schtasks|sc|crontab|systemctl|launchctl)\b/i, /\b(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|ssh|scp|rsync|ftp|nc)\b/i,
  /\b(?:DROP|TRUNCATE)\s+(?:TABLE|DATABASE|SCHEMA)\b/i, /\bdocker\b.*\b(?:rm|rmi|prune|down)\b/, /\b(?:kubectl|terraform|aws|az|gcloud|helm)\b/, /\b(?:taskkill|Stop-Process|pkill|killall)\b/i,
];
export const isGrave = (command: string): boolean => GRAVE.some(pattern => pattern.test(command));

/** The folders of the operating system and the programs installed in it. */
const SYSTEM_PATH = /(?:^|["'\s=])(?:[A-Za-z]:[\\/]+(?:Windows|Program Files(?: \(x86\))?|ProgramData)(?:[\\/"'\s]|$)|%(?:SystemRoot|windir|ProgramFiles|ProgramData)%|\$env:(?:SystemRoot|windir|ProgramFiles|ProgramData)\b|\/(?:etc|usr|bin|sbin|boot|lib|lib64|System|Library)(?:[\\/"'\s]|$))/i;
export const isSystemPath = (path: string): boolean => SYSTEM_PATH.test(path.trim()) || /(?:^|[\\/])System32(?:[\\/]|$)/i.test(path);

/** What would harm the computer itself: asked about even in the "full" mode, which asks about nothing else. */
const CATASTROPHIC: readonly RegExp[] = [
  // A whole drive or the home folder taken away.
  /\brm\s+(?:-\S+\s+)*(?:\/|\/\*|~|~\/|~\/\*|\$HOME\/?|[A-Za-z]:[\\/]?)(?:\s|$)/, /\b(?:Remove-Item|rmdir|rd|del|erase|ri)\b\s+(?:-\S+\s+)*["']?(?:[A-Za-z]:[\\/]?|~|\$HOME|\$env:USERPROFILE|%USERPROFILE%)["']?(?:\s|$)/i,
  // Disks, the start of the system and its copies.
  /\bformat(?:\.com)?\s+[A-Za-z]:/i, /\b(?:diskpart|mkfs(?:\.\w+)?|fdisk|bcdedit|bootrec)\b/i, /\bdd\b.*\bof=\/dev\//, /\b(?:Format-Volume|Clear-Disk|Initialize-Disk|Remove-Partition)\b/i, /\bcipher\s+\/w/i,
  /\bvssadmin\b.*\bdelete\b/i, /\bwbadmin\b.*\bdelete\b/i, /\bwmic\b.*\bshadowcopy\b.*\bdelete\b/i,
  // The registry of the machine, the protection of the system, the owners of its files.
  /\breg(?:\.exe)?\s+delete\s+["']?HK(?:LM|EY_LOCAL_MACHINE)/i, /\bRemove-Item\b.*\bHKLM:/i, /\bSet-MpPreference\b.*-Disable/i, /\b(?:takeown|icacls)\b.*\b(?:Windows|System32)\b/i,
  /\b(?:chmod|chown)\s+(?:-\S+\s+)*-R\s+(?:\S+\s+)?\/(?:\s|$)/,
  // Shutting the computer down, and a process that multiplies until it stops.
  /\b(?:shutdown|reboot|poweroff|halt|Stop-Computer|Restart-Computer)\b/i, /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/,
];
/** Something that changes, moves or takes away what comes after it in a part of a command. */
const CHANGES = /\b(?:rm|del|erase|rd|rmdir|Remove-Item|ri|mv|move|Move-Item|cp|copy|Copy-Item|Set-Content|Add-Content|Out-File|tee|chmod|chown|icacls|takeown)\b|>/i;

/** A part of a command that changes something in a folder of the system (a system program that is only run is not such a change). */
function changesSystem(command: string): boolean {
  return command.split(/&&|\|\||[|;&]/).some(part => {
    const found = CHANGES.exec(part);
    return found !== null && isSystemPath(part.slice(found.index));
  });
}

export const isCatastrophic = (command: string): boolean => CATASTROPHIC.some(pattern => pattern.test(command)) || changesSystem(command);

/** Programs that run whatever they are given: allowing one of them for good would allow everything. */
const RUNS_ANYTHING = new Set(["bash", "sh", "zsh", "cmd", "powershell", "pwsh", "node", "python", "python3", "ruby", "perl", "php", "deno", "bun", "npx", "eval", "exec", "env", "xargs", "find", "awk", "sed", "ssh", "docker", "make", "start", "git"]);

/** What "always allow" would stand for: the program with its subcommand (`npm test`, `cargo build`, `npm run lint`), or the whole command when less than that would allow too much. Null when it cannot be allowed for good. */
export function ruleFor(command: string): string | null {
  const parts = commandParts(command);
  if (isGrave(command) || isCatastrophic(command)) return null;
  if (!parts || parts.length !== 1) return `=${command.trim()}`;
  const [program, verb, name] = parts[0];
  if (program.includes("=") || RUNS_ANYTHING.has(program.replace(/\.exe$/i, "")) || /[\\/]/.test(program)) return `=${command.trim()}`;
  if (!verb || !/^[a-z][\w:-]*$/i.test(verb)) return `=${command.trim()}`;
  return (verb === "run" || verb === "exec") && name ? `${program} ${verb} ${name}` : `${program} ${verb}`;
}

const fits = (rule: string, words: readonly string[]): boolean => { const wanted = rule.split(" "); return !rule.startsWith("=") && wanted.every((word, index) => words[index] === word); };

export function commandVerdict(command: string, mode: Mode, rules: readonly string[]): Verdict {
  if (!command.trim()) return "deny";
  if (mode === "full") return isCatastrophic(command) ? "ask" : "allow";
  const parts = commandParts(command), grave = isGrave(command);
  if (!grave && rules.includes(`=${command.trim()}`)) return mode === "plan" ? "deny" : "allow";
  if (parts && !grave && parts.every(onlyLooks)) return "allow";
  if (mode === "plan") return "deny";
  if (grave) return "ask";
  if (mode === "auto") return "allow";
  return parts?.every(words => onlyLooks(words) || rules.some(rule => fits(rule, words))) ? "allow" : "ask";
}

/** The rule of a folder that allows pictures of the screen without a question. */
export const SCREEN_RULE = "screen:take";

/** A picture of the screen may show anything of the person's, so it is asked for, unless the way of working is without questions or the folder allows it. */
export const screenVerdict = (mode: Mode, rules: readonly string[]): Verdict => (mode === "auto" || mode === "full" || rules.includes(SCREEN_RULE) ? "allow" : "ask");

/** The inside of a repository is changed by git only; what tells an agent what it may do is not changed without a question. */
export const isInnerGit = (path: string): boolean => path.replace(/\\/g, "/").split("/").some(part => part.toLowerCase() === ".git");
const isGuarded = (path: string): boolean => /(?:^|\/)\.claude\/|(?:^|\/)\.mcp\.json$|(?:^|\/)\.(?:env|npmrc|netrc|bashrc|zshrc|profile|gitconfig)(?:\.|$)/i.test(path.replace(/\\/g, "/"));

export function changeVerdict(path: string, mode: Mode, outside: boolean): Verdict {
  if (isInnerGit(path) || mode === "plan") return "deny";
  if (mode === "full") return isSystemPath(path) ? "ask" : "allow";
  if (outside || isGuarded(path)) return "ask";
  return mode === "ask" ? "ask" : "allow";
}
