# TypeNova — mandatory coding-agent instructions

**This file is the canonical repository guide. Read it completely before inspecting or modifying code.** If your coding environment has a platform-specific entry point (`CLAUDE.md`, `.github/copilot-instructions.md`, `.cursor/rules/typenova.mdc`, or a TypeNova skill), follow that entry point too; it points back here. For every UI/HTML/CSS, theme, interaction, or accessibility task, also read and obey [`typenova-ui-css`](.claude/skills/typenova-ui-css/SKILL.md).

## Non-negotiable workflow

1. Inspect the relevant implementation and read the related documentation in `docs/` before changing behavior. Check `README.md` and `docs/ARCHITECTURE.md` (the single technical reference) when the change spans multiple areas.
2. Preserve existing architecture and behavior outside the requested scope. Prefer small, localized changes over rewrites or new dependencies. Do not silently remove features, docs, icons, scripts, or project files.
3. If expected behavior, product requirements, or a safety-sensitive detail remains materially ambiguous after reviewing the code and docs, ask the user instead of inventing a rule.
4. Hand work back as changes in the working tree and say which files changed. Build a ZIP or installers only when the user asks; such a package contains the whole project (hidden agent files included) without `.git/`, and is verified before it is linked.
5. State which checks actually ran. Never describe a build, runtime workflow, or UI behavior as tested if it was not. If dependency installation, a platform limitation, or a timeout blocks verification, report that precisely.
6. Keep delivery notes factual and concise.
7. **Do every change properly, never as a quick patch** (the user's standing instruction). Re-read this file and the relevant skills before coding, also after a context reset. Think the whole flow through: every state the person sees (start, working, success, nothing found, failure, repeated, other windows, both languages) and what is left on screen afterwards. Look at how the rest of the application already does the same thing and follow it. Verify every visible state you touched in the running application, not only with unit tests, before calling the work done or releasing it.


## Version control

- The repository uses Git and is hosted on GitHub. Work happens on feature branches that are merged through pull requests.
- **Delete the branch of a pull request as soon as it is merged** (the user's standing instruction): the remote branch and the local one. Only `main` stays.
- **Never commit, stage, branch, tag, push or open a pull request unless the user asks.** Do not create automatic-commit scripts or hooks. When a commit is wanted, propose a message (imperative subject, short body) and let the user commit.
- Do not rewrite shared history (force-push, rebase of published branches) and do not bypass hooks.

## Tooltip localization audit (mandatory)

- Every added or modified tooltip must be explicitly localized for Polish and English. Set `data-tooltip`, `aria-label`, and any accessible name through a language-aware helper such as `langText`; do not rely on tooltip text inferred from a button's current `textContent`, `title`, or a stale `aria-label`.
- When changing a control, audit its visible label, custom tooltip, native `title`, `aria-label`, and focus-triggered tooltip in both languages. Remove redundant native titles when the application tooltip system is used.
- Include a static audit of tooltip literals and both language states in the handoff checklist and feature documentation. Never claim the audit passed unless the relevant source has been checked.

## UI / CSS interaction rules (mandatory)

- For every stateful button, toggle, or segmented switch, implement a persistent visual selected/pressed state tied to the same source of truth as its ARIA state. `:hover` and transient `:active` alone are never sufficient.
- Keep visual classes and `aria-pressed`, `aria-checked`, or `aria-selected` synchronized on initial render and every state transition. A mutually exclusive view switch must visibly identify exactly one selected option, including after the pointer leaves.
- Use the existing theme tokens and provide a visible `:focus-visible` style. Audit light, dark and high contrast; do not rely on a subtle color tint alone to communicate selection.
- README pictures: every new or changed feature gets its picture in the README, taken in the running program by `npm run docs:shots` (scenes in `e2e/readme-shots.e2e.mjs`, on a copy of `examples/demo-vault`): the dark look with the yellow marker, 1440 × 900, and nothing private in them (no user name in paths, no real network address, no real documents). Add or update the scene with the feature, look at every picture before it is committed, and describe the feature in the README beside it.
- Margins and paddings everywhere: nothing touches the edge of its pane, card, list or dialog (see the UI skill for the numbers); check it in a screenshot of the running app. Every `<select>` uses the TypeNova list (`custom-select.ts` themes lists made later too), never the system one.
- One colour, the marker (`--mark`), means "you are here" and nothing else. The places of the window are fixed (files left, document centre, assistant right, terminal below, one bar on top): new functions go into an existing view, its menu or the search, never into a new bar. A visual change beyond this needs the user's approval of a mockup first.
- The accent is the colour the person chooses in the settings (the marker: yellow, mint or coral) and there is no other. Links, focus rings, active lines, uniform colours of the map and anything else that stands out take `--accent` (or `--link`, `--ui-accent`, `--ui-focus-ring`, which are the same); never a blue, teal or any accent of a part's own, also not as a fallback in `var(--x, #hex)` or in TypeScript drawing. Colours that mean a kind of thing (syntax, added/deleted, callouts, highlight colours, groups of the map, the terminal palette, sticky notes, the rainbow of the greatest effort) are not accents. Before every release with a change of look, grep `src/styles` and `src/**/*.ts` for new hex/rgb colours and check that none is an accent.
- Scope styles and hide/show behavior to the owning component or module. Inspect the full cascade, including late overrides, before adding CSS. Preserve keyboard access and alternate access paths to actions when hiding a toolbar control.
- Buttons always use SVG icons (`ICONS` in `src/ui/icons.ts` for buttons built in TypeScript, inline `<svg aria-hidden="true">` in `index.html`), never text characters or emoji as icons. Give each icon button a localized tooltip and accessible name.
- The full hard-rule checklist is [`.claude/skills/typenova-ui-css/SKILL.md`](.claude/skills/typenova-ui-css/SKILL.md); read it before any UI/CSS change and use its verification checklist before handoff.

## Repository map

- `src/main.ts` — thin composition root (keep it thin): imports the feature modules and runs the boot sequence. **Do not add feature logic here.** The registration order of top-level side effects is behaviour; see section 2 of `docs/ARCHITECTURE.md`.
- `src/app`, `src/ui`, `src/i18n`, `src/editor`, `src/documents`, `src/preview`, `src/outline`, `src/layout`, `src/project`, `src/graph-ui` — feature modules of the UI. Search for existing helpers and state objects (`documentState`, `previewState`, `outlineState`, `scrollSyncState`, `layoutState`, `graphUi`) before adding new paths. Side effects belong in an exported `init*` function that `main.ts` calls at the right position; `tests/module-structure.test.mjs` enforces this.
- `src/styles/` — `tokens.css` (colours, light, dark, high contrast, the marker), `controls.css` (bare elements, buttons, fields, focus), `frame.css` (the window), then one file for each part. The order and the layers are in `src/style.css` and section 9 of `docs/ARCHITECTURE.md`.
- `src/preview.worker.ts` — Markdown parsing/rendering worker and preview-side processing. Keep expensive Markdown work off the UI thread and preserve the existing worker protocol.
- `src-tauri/` — Tauri 2 host, Rust commands, capabilities, filesystem permissions, and native build configuration.
- `docs/ARCHITECTURE.md` — the single technical reference: module contract, preview and graph performance rules, file handling, filesystem security, CSP. Read the relevant section before editing a subsystem and update it when a rule changes.
- `README.md` and `docs/CHANGELOG.md` — user-facing overview and commit-based release history.
- `package.json` — canonical frontend scripts and dependency declarations.
- `.gitignore`, `.gitattributes` — ignored build output and secrets; `examples/file-types/**` is stored byte-exact (`-text`), so do not let line-ending conversion touch it.

## Technology and normal checks

TypeNova is a local-first desktop application using TypeScript, Vite, Tauri 2 / Rust, CodeMirror 6, and a Markdown preview worker. The Markdown documents on disk are authoritative. Do not introduce an AI/cloud dependency or network service for local editor behavior unless the user explicitly requests it.

Use the scripts defined by `package.json` rather than guessing command names:

- `npm run model:fetch` — gets the language model of the note search (about 300 MB) into `src-tauri/models`; every Rust build and test needs it, and the `tauri:*` and `e2e:build` scripts run it by themselves.
- `npm run dev` — frontend development server.
- `npm run build` — TypeScript check followed by Vite production build.
- `npm run tauri:dev` — desktop development application.
- `npm run tauri:build` — desktop production build.
- `npm test` — compiles the pure modules listed in the `test` script and runs `tests/*.test.mjs`, including the module-structure test (function ≤ 100 lines, module ≤ 600 lines, every `init*` called once from `main.ts`). **A new pure module that tests import must be added to the file list in the `test` script** and use `.js` suffixes in its relative imports.
- `npm run typecheck` — `tsc --noEmit`; `npm run benchmark:graph` — section-graph indexing benchmark (both run in CI together with `npm test` and `npm run build`).

For Rust-only changes, consider `cargo check` from `src-tauri/` when the native toolchain and dependencies are available. For Rust changes also run `cargo test` in `src-tauri/`. Sample files in `examples/file-types/` are generated by `samples.mjs`; after changing `samples.mjs`, run `node examples/file-types/generate-samples.mjs` and keep the generated files with it. Do not claim a script was run unless it was actually executed. Do not add or regenerate a package lockfile without a concrete reason.

## Architecture and correctness constraints

- Contribution rules for humans and agents alike (small focused changes, security boundaries, tests) are in [`RULES.md`](RULES.md); the security rules below apply to every change.
- File content is data and is never executed. Previewed HTML pages run in a sandboxed frame without scripts until the user enables them, never with `allow-same-origin`, and are served by the `tnpage` scheme from the project folder only. Do not widen the asset-protocol scope, the CSP or the capabilities without a documented reason.

- Keep CodeMirror transactions, caret/selection updates, layout, and other latency-sensitive interaction responsive. Do not put full-document Markdown parsing or other expensive scans on the UI thread when the existing worker architecture handles that work.
- Preserve preview virtualization, source block identity, worker revision checks, stale-result rejection, and the current worker message protocol unless a documented design change requires otherwise.
- Keep theme behavior consistent: prefer existing CSS variables/design tokens over hard-coded theme-specific colors. Check light, dark and high contrast when touching shared controls.
- Retain keyboard operation, focus states, accessible labels, and visible shortcut hints when changing menus or tree interactions.
- Keep file operations scoped to the user-selected project root and the filesystem permissions already granted by Tauri. Do not grant blanket drive access or weaken `src-tauri/capabilities/default.json` merely to make a file operation easier.
- For file-tree copy, cut, paste, delete, duplicate, and drag/drop, read sections 6 and 7 of `docs/ARCHITECTURE.md`. Avoid overwrites, invalid self/descendant moves, stale open-tab paths, and partial directory operations.
- For preview or Markdown parser changes, inspect `docs/ARCHITECTURE.md` and the related preview documentation. Escape or sanitize user-content output using the existing rendering conventions; do not introduce unsafe HTML injection.
- Do not replace the app framework, switch package managers, or add substantial dependencies as incidental cleanup.

## Change and release documentation

- For a user-visible behavior change, update the matching section of `docs/ARCHITECTURE.md` when an architectural rule changes; do not add per-feature note files. `docs/CHANGELOG.md` is built from the commit history (Keep a Changelog, one entry per release, each item linked to its commit): add the entry for a release together with the version-bump commit, and do not invent entries for work that is not committed.
- **Always bump the application version when handing work back to the user** (the user's standing instruction): `package.json`, `package-lock.json` (both version fields), `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and the `typenova` entry of `src-tauri/Cargo.lock`, plus the release entry in `docs/CHANGELOG.md`. Only edits to agent instructions or documentation alone do not need a bump. Installers and ZIP files, when requested, carry the new version in their names.
- **Releases carry the signed update files.** Build a release installer with `scripts/build-release.ps1` (it signs for the updater with the key in `D:/KeysCerts/typenova`; never copy that key or its password into the repository, a release or a message) and upload the installer, its `.sig` and `latest.json` to the GitHub release; without them the installed programs cannot update themselves.
- Do not mark runtime behavior as verified based only on static code inspection.

## Before handing work back

1. Review the final diff / changed files and ensure no unrelated files were altered.
2. Run the most relevant available checks: `npx tsc --noEmit`, `npm test`, `npm run build`, and `cargo test` for Rust changes. A headless browser or mock is not the real desktop app; say which one you used.
3. If the user asked for a ZIP or installers, open the result and confirm it is readable and complete.
4. Summarize the substantive changes and clearly disclose any checks that could not be completed. Do not commit; offer a commit message.
