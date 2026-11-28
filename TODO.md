# TODO

Work that follows from the product roadmap (`docs/PRODUCT-AUDIT-AND-ROADMAP.md`, branch `docs/typenova-product-roadmap`), compared with the code of 0.5.168 (commit 5262124) on 2026-11-26. The comparison read the code; nothing was run or measured for it, so check an item again before starting it.

Size: **S** small, **M** medium, **L** large. Items are in the proposed order. Tick an item when it is done, tested in the running program and described in `docs/CHANGELOG.md`.

## P0 — Reliability and 1.0 readiness

- [ ] **S** Run `cargo test` in CI; run CI on pushes to `main` too. Today: pull requests only, `npm test`, the graph benchmark and the builds (`.github/workflows/build.yml`).
- [ ] **M** Recover the unsaved text of every tab after a crash, with tests. Today: one snapshot under the key `"last"`, of the active document only (`src/documents/recovery-store.ts`).
- [ ] **S** Write the link index atomically (temporary file, then rename) and check every entry when it is read. Today: written directly, and only the version and the array are checked (`src/filesystem/project-index-store.ts`).
- [ ] **M** Refresh the index only for the changed paths; keep the full walk as reconciliation. Today: every batch of changes calls `recheckIndex()`, which walks the whole tree (`src/project/external-changes.ts`, `src/graph/project-index-engine.ts`).
- [ ] **S–M** Show the state of the index: fresh, checking, too large, number of problems.
- [ ] **M** Mark unresolved links in the preview, list them, and offer a choice for ambiguous ones. Today: all links look the same (`src/preview/wiki-link-plugin.ts`) and an ambiguous title takes the first match, with the same file preferred (`resolveWikiLink` in `src/graph/section-model.ts`).
- [ ] **S** Announce toasts to screen readers (`src/ui/toast.ts` has no `role="status"` or `aria-live`).
- [ ] **S–M** Arrow keys and ARIA tree roles in the project tree (`src/project/project-tree-view.ts`: rows are plain buttons).
- [ ] **S–M** Arrow keys in the globe; zoom and pan of the flat graph from the keyboard (`src/graph-ui/`).
- [ ] **M** `forced-colors` support beyond `src/styles/updates.css`; an automated accessibility check in the e2e tests (new dev dependency: axe-core).
- [ ] **M** Run the e2e tests in CI on Windows. First fix `e2e/writer.e2e.mjs` (the code-block label test fails on `main`; the performance test and the Git branch switch test are unstable).
- [ ] **M** Build the Linux bundles in CI.
- [ ] **S–M** Missing tests: heading rename and file move with link updates (e2e), closing with unsaved changes, AI timeouts and malformed answers, cancelling a data job, losing and regaining access to a folder, the contents of requests to cloud AI providers.
- [ ] **S** Document how to verify a release (checksums, the `.sig` file); use `npm ci` and pin the Rust toolchain. The update files are already signed.
- [ ] **S** Fix `docs/ARCHITECTURE.md`: the index is checked again after 120 s (`freshMs`), not 30 s. Update the "next" list in `README.md`.

## P1 — Project intelligence

- [ ] **S–M** Set of sample projects and questions with a script that measures retrieval (recall@k, MRR), in Polish and English. Needed before any change of ranking.
- [ ] **S** Search panel for the whole project that works without AI. Today: the search (`src/ai/project-search.ts`) is reachable only from the chat.
- [ ] **S–M** Show and choose the project passages before they are sent to a provider. Today: they are listed only as they are sent (`src/ai/chat-panel.ts`).
- [ ] **S–M** Excluded folders chosen by the person, and `.gitignore`. Today: a fixed list (`SKIPPED_DIRECTORIES` in `src/graph/project-index-engine.ts`) and dot folders.
- [ ] **S** Report of sections without links, and of unresolved links.
- [ ] **M** Better matching of Polish inflection. Today: words are cut to their beginning (`stem` in `src/ai/project-search.ts`).
- [ ] **M** Suggestions of related and possibly duplicate sections, with the evidence, kept apart from explicit links.
- [ ] **L** Optional embeddings and hybrid search. **Needs a decision**, see below.

## P2 — Knowledge engine

- [ ] **S–M** Path between two sections, with an explanation of every step.
- [ ] **M** Local version history: filter by document, difference from the current text, a larger limit (today 20 versions for the whole program).
- [ ] **M** Git history of one file and comparison with a revision (`git_log` in `src-tauri/src/git.rs` takes no path).
- [ ] **M** Graph filter by date (the index keeps no date).
- [ ] **M–L** Topic clusters, bridges, centrality where it answers a question.
- [ ] **M–L** History of a section (after the history of a file; matching renamed headings is the hard part).
- [ ] **M** Typed relations. **Needs a decision**, see below.
- [ ] **M** Project settings in `typenova.config.json` (today: terminals only; unknown parts are kept).
- [ ] **M** Named layouts and workspace profiles.
- [ ] **L** Topic timeline, comparison of the graph between revisions, knowledge gaps, dashboards.

## P3 — Data and professional workspace

- [ ] **S** Export a chart as SVG; **M** as PNG (`src/data/chart-svg.ts`).
- [ ] **S–M** Markdown report from a column profile or an SQLite result, with its source.
- [ ] **M** Outliers and duplicate rows (today: missing, distinct and mismatched values, `src/data/column-stats.ts`).
- [ ] **M** SQL over CSV and joins through the SQLite that is already included. **DuckDB needs a decision**, see below.
- [ ] **M** Benchmarks of the link index (cold, warm, incremental) and of graph layout and frame time.
- [ ] **L** Editable CSV grid, if there is demand.

## Decisions needed first

- **Code signing of the installer (Authenticode):** needs a paid certificate or a paid signing service; until then SmartScreen warns.
- **Embeddings:** an Ollama/OpenAI endpoint (new Rust commands and a vector store) or a local ONNX model (heavy dependency, possible CSP change).
- **DuckDB:** a large native dependency and a larger installer; the alternative is importing CSV into SQLite.
- **Typed relations:** the syntax in the document (for example a prefix inside `[[…]]` or front matter).

## Already there

Local project search with citations that open their section; encrypted API keys per provider; at most 12 passages of a project sent with a question (the folder tasks send the folder, up to a limit); graph filters by folder, file and text; AI "Summarize folder" and "Find contradictions"; watching of changes on disk and save conflicts; signed update files; CSV profiling, charts in notes, read-only SQLite view; restoring of tabs, groups, folders and terminals.
