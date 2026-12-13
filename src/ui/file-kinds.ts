/** What kind of file a name tells of, with the icon the kind has in the tree of files. The colour of a kind is in `sidebar.css`. */
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, MARKDOWN_EXTENSIONS, PDF_EXTENSIONS, VIDEO_EXTENSIONS } from "../filesystem/file-types.js";

export type IconKind = "note" | "code" | "data" | "table" | "image" | "media" | "pdf" | "notebook" | "archive" | "text" | "other";

const words = (text: string): ReadonlySet<string> => new Set(text.split(" "));
const CODE = words("js mjs cjs jsx ts mts cts tsx py pyw java kt kts c h cc cpp hpp cs go rs rb php swift scala lua r pl sh bash zsh ps1 psm1 bat cmd sql html htm css scss sass less vue svelte dart ex exs clj hs fs vb gradle m mm graphql gql tf proto");
const DATA = words("json jsonc json5 jsonl ndjson yaml yml toml ini cfg conf config env xml properties lock editorconfig gitignore gitattributes plist");
const TABLE = words("csv tsv xls xlsx ods sqlite sqlite3 db db3 parquet");
const ARCHIVE = words("zip 7z rar tar gz tgz bz2 xz zst cab jar iso");
const TEXT = words("txt text log rst adoc org srt vtt docx doc odt rtf");

export function iconKind(name: string): IconKind {
  const ending = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (!name.includes(".")) return "other";
  if (MARKDOWN_EXTENSIONS.has(ending)) return "note";
  if (ending === "ipynb") return "notebook";
  if (CODE.has(ending)) return "code";
  if (DATA.has(ending)) return "data";
  if (TABLE.has(ending)) return "table";
  if (IMAGE_EXTENSIONS.has(ending)) return "image";
  if (AUDIO_EXTENSIONS.has(ending) || VIDEO_EXTENSIONS.has(ending)) return "media";
  if (PDF_EXTENSIONS.has(ending)) return "pdf";
  if (ARCHIVE.has(ending)) return "archive";
  return TEXT.has(ending) ? "text" : "other";
}

const PAGE = '<path d="M3.5 1.8h5.7l3.3 3.3v9.1h-9z"/><path d="M9.2 1.8v3.3h3.3"/>';
const svg = (body: string): string => `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">${body}</svg>`;

export const FILE_ICONS: Readonly<Record<IconKind, string>> = {
  note: svg(`${PAGE}<path d="M5.8 8h4.4M5.8 10.6h4.4"/>`),
  code: svg('<path d="m5.2 4.6-3.2 3.4 3.2 3.4M10.8 4.6l3.2 3.4-3.2 3.4M9.1 3.4 6.9 12.6"/>'),
  data: svg('<path d="M6 2.8c-1.7 0-2 .7-2 2v1.4c0 1-.5 1.6-1.6 1.8 1.1.2 1.6.8 1.6 1.8v1.4c0 1.3.3 2 2 2M10 2.8c1.7 0 2 .7 2 2v1.4c0 1 .5 1.6 1.6 1.8-1.1.2-1.6.8-1.6 1.8v1.4c0 1.3-.3 2-2 2"/>'),
  table: svg('<rect x="2" y="3" width="12" height="10" rx="1.2"/><path d="M2 6.4h12M2 9.7h12M6.4 6.4V13"/>'),
  image: svg('<rect x="2" y="3" width="12" height="10" rx="1.2"/><circle cx="5.6" cy="6.4" r="1.1"/><path d="m2.4 11.8 3.4-3 2.3 2 2.7-3 2.9 3.1"/>'),
  media: svg('<circle cx="8" cy="8" r="6"/><path d="M6.7 5.6v4.8L10.6 8z"/>'),
  pdf: svg(`${PAGE}<path d="M5.8 11.4V8h1.3a1.1 1.1 0 0 1 0 2.2H5.8"/>`),
  notebook: svg('<path d="M4.2 2h8.3v12H4.2zM2.6 4.6h2.6M2.6 8h2.6M2.6 11.4h2.6M7.6 5.2h2.6"/>'),
  archive: svg('<path d="M2.4 5.4h11.2v8H2.4zM3.4 2.6h9.2l1 2.8H2.4zM6.6 8h2.8"/>'),
  text: svg(`${PAGE}<path d="M5.8 8h4.4M5.8 10.6h2.6"/>`),
  other: svg(PAGE),
};
