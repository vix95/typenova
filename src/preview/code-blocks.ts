/** Code-block toolbar (language label, copy action) and local image resolution. */
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { fileKind } from "../filesystem/file-types.js";
import { normalizeLocalImagePath } from "../filesystem/path-utils";
import { documentState } from "../documents/document-state";
import { langText } from "../i18n/language";
import { showToast } from "../ui/toast";
import { ICONS } from "../ui/icons";
import { languageFamily } from "../terminal/terminal-model.js";
import { decorateTables } from "./table-viewer";
import { svgIntrinsicSize } from "./image-size.js";
import { readTextAuto } from "../filesystem/text-io";
import { exists } from "@tauri-apps/plugin-fs";
import { findProjectFile } from "../project/file-name-index";

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* Try the WebView-compatible fallback below. */ }
  const previousFocus = document.activeElement;
  const temporary = document.createElement("textarea");
  temporary.value = text; temporary.setAttribute("readonly", "");
  temporary.style.position = "fixed"; temporary.style.inset = "0 auto auto -10000px"; temporary.style.opacity = "0";
  document.body.append(temporary); temporary.focus({ preventScroll: true }); temporary.select();
  let copied = false;
  try { copied = document.execCommand("copy"); } catch { copied = false; }
  temporary.remove();
  if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
  return copied;
}
export function decorateCodeBlocks(root: HTMLElement) {
  decorateTables(root);
  for (const pre of Array.from(root.querySelectorAll<HTMLPreElement>("pre"))) {
    // Notebook cells have their own toolbar and are not Markdown fenced snippets.
    if (pre.closest(".notebook-code-cell, .notebook-raw-cell")) continue;
    const code = pre.querySelector<HTMLElement>(":scope > code") || pre.querySelector<HTMLElement>("code");
    if (!code) continue;

    let toolbar = pre.querySelector<HTMLElement>(":scope > .code-block-toolbar");
    if (!toolbar) {
      toolbar = document.createElement("div");
      toolbar.className = "code-block-toolbar";
      toolbar.setAttribute("role", "group");
      toolbar.setAttribute("aria-label", langText("Narzędzia bloku kodu", "Code block actions"));
      pre.insertBefore(toolbar, pre.firstChild);
    }

    let copy = toolbar.querySelector<HTMLButtonElement>(":scope > .code-copy-button");
    if (!copy) {
      copy = document.createElement("button");
      copy.type = "button";
      copy.className = "code-copy-button";
      copy.dataset.copyCode = "yes";
      copy.innerHTML = '<svg class="code-copy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="8" y="8" width="12" height="12" rx="2"></rect><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"></path></svg><span class="code-copy-label"></span>';
      const label = copy.querySelector<HTMLElement>(".code-copy-label");
      if (label) label.textContent = langText("Kopiuj", "Copy");
      copy.title = langText("Kopiuj kod do schowka", "Copy code to clipboard");
      copy.setAttribute("aria-label", langText("Kopiuj kod do schowka", "Copy code to clipboard"));
      copy.addEventListener("click", async event => {
        event.preventDefault();
        event.stopPropagation();
        const copied = await copyTextToClipboard(code.textContent || "");
        const copyLabel = copy?.querySelector<HTMLElement>(".code-copy-label");
        if (copied) {
          if (copyLabel) copyLabel.textContent = langText("Skopiowano", "Copied");
          copy!.title = langText("Skopiowano kod do schowka", "Code copied to clipboard");
          copy!.setAttribute("aria-label", langText("Skopiowano kod do schowka", "Code copied to clipboard"));
          copy!.classList.add("copied");
          showToast(langText("Skopiowano kod do schowka.", "Code copied to clipboard."));
        } else {
          showToast(langText("Nie udało się skopiować kodu.", "Could not copy the code."));
        }
        if (copied) window.setTimeout(() => {
          if (!copy?.isConnected) return;
          const currentLabel = copy.querySelector<HTMLElement>(".code-copy-label");
          if (currentLabel) currentLabel.textContent = langText("Kopiuj", "Copy");
          copy.title = langText("Kopiuj kod do schowka", "Copy code to clipboard");
          copy.setAttribute("aria-label", langText("Kopiuj kod do schowka", "Copy code to clipboard"));
          copy.classList.remove("copied");
        }, 1400);
      });
      toolbar.append(copy);
      pre.dataset.copyButton = "yes";
      pre.classList.add("has-code-copy");
    }

    if (pre.dataset.languagePill === "yes") continue;
    const languageClass = Array.from(code.classList).find(cls => cls.startsWith("language-"));
    if (!languageClass) continue;
    const language = languageClass.slice("language-".length).replace(/[^a-z0-9_+#.-]/gi, "");
    if (!language) continue;
    const pill = document.createElement("span");
    pill.className = "code-language-pill";
    const lower = language.toLowerCase();
    pill.textContent = lower === "js" ? "javascript" : lower === "ts" ? "typescript" : lower;
    pill.setAttribute("aria-label", langText(`Język kodu: ${language}`, `Code language: ${language}`));
    toolbar.insertBefore(pill, copy);
    pre.classList.add("has-language-pill");
    pre.dataset.languagePill = "yes";
    if (languageFamily(language) && copy) toolbar.insertBefore(runButton(code, language), copy);
  }
}

/** "Run" on a shell script block (bash, PowerShell, cmd…): types the code into a terminal and runs it. The user sees the code and clicks: nothing runs by itself. */
function runButton(code: HTMLElement, language: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "code-copy-button code-run-button";
  button.insertAdjacentHTML("afterbegin", ICONS.play);
  const label = document.createElement("span"); label.className = "code-copy-label"; label.textContent = langText("Uruchom", "Run");
  button.append(label);
  const tooltip = langText("Uruchom w terminalu (ostatnio używanym albo nowym)", "Run in the terminal (the one used last, or a new one)");
  button.dataset.tooltip = tooltip; button.setAttribute("aria-label", tooltip);
  button.addEventListener("click", event => {
    event.preventDefault(); event.stopPropagation();
    void import("../terminal/terminal-run").then(module => module.runInTerminal(code.textContent || "", language));
  });
  return button;
}
const IMAGE_UNAVAILABLE_CLASS = "image-unavailable";

const imageUnavailableLabel = (path: string) => langText(
  `Nie można wczytać obrazu: ${path}. Sprawdź, czy plik istnieje.`,
  `Cannot load image: ${path}. Check that the file exists.`
);

/** Shows a local image that could not be loaded (usually a missing file) as a labelled placeholder that names the path. */
function markLocalImageUnavailable(img: HTMLImageElement): void {
  const label = imageUnavailableLabel(img.dataset.localPath || "");
  img.classList.add(IMAGE_UNAVAILABLE_CLASS);
  img.setAttribute("aria-label", label);
  img.dataset.tooltip = label;
}

function markLocalImageAvailable(img: HTMLImageElement): void {
  if (!img.classList.contains(IMAGE_UNAVAILABLE_CLASS)) return;
  img.classList.remove(IMAGE_UNAVAILABLE_CLASS);
  img.removeAttribute("aria-label");
  delete img.dataset.tooltip;
}

/** Re-localizes the labels of images that are currently unavailable (called on language change). */
export function relabelUnavailableImages(): void {
  document.querySelectorAll<HTMLImageElement>(`img.${IMAGE_UNAVAILABLE_CLASS}`).forEach(markLocalImageUnavailable);
}

/** Image files the host already allowed the asset protocol to serve during this run. */
const grantedImagePaths = new Set<string>();

/**
 * Asks the host to allow the asset protocol to serve this one image file. The protocol only serves the
 * home and app-data folders and folders the user picked in a dialog, but a document the user opened may
 * legitimately refer to an image elsewhere (`../assets/a.png`, another drive). The host validates the
 * request (existing regular file with an image extension) and grants that single file, so no folder is
 * ever exposed and the user is never asked to choose anything.
 */
async function ensureImageAccess(path: string): Promise<void> {
  if (grantedImagePaths.has(path)) return;
  try {
    await invoke("allow_preview_image", { path });
    grantedImagePaths.add(path);
  } catch { /* Missing file or not an image: the load below fails and the placeholder names the path. */ }
}

/** Bumped when a file is overwritten, so the webview does not keep showing the old picture it cached under the same URL. */
const imageVersions = new Map<string, number>();
const imageKey = (path: string) => path.replace(/\\/g, "/").toLowerCase();
function imageUrl(path: string): string {
  const version = imageVersions.get(imageKey(path));
  return version ? `${convertFileSrc(path)}?v=${version}` : convertFileSrc(path);
}

/** Reloads every displayed copy of a local image that was just overwritten on disk. */
export function refreshLocalImage(path: string): void {
  const key = imageKey(path);
  imageVersions.set(key, Date.now());
  for (const img of document.querySelectorAll<HTMLImageElement>("img[data-local-path]")) {
    if (imageKey(img.dataset.localPath || "") === key) img.src = imageUrl(path);
  }
}

/** URL the webview can load a local image from, after the host allowed the asset protocol to serve that one file. */
export async function localImageUrl(path: string): Promise<string> {
  await ensureImageAccess(path);
  return imageUrl(path);
}

/** An SVG that gives no size of its own is drawn at the size of its viewBox, not stretched over the whole column (unless the Markdown named a size). */
export async function sizeUnsizedSvg(img: HTMLImageElement, path: string): Promise<void> {
  if (img.hasAttribute("width")) return;
  try {
    const size = svgIntrinsicSize((await readTextAuto(path) ?? "").slice(0, 8000));
    if (size && !img.hasAttribute("width")) { img.width = size.width; img.height = size.height; }
  } catch { /* The image is drawn as the browser draws it. */ }
}

/** Starts loading a resolved local image, first making sure the asset protocol may serve it. */
function loadLocalImage(img: HTMLImageElement, absolutePath: string): void {
  img.dataset.localPath = absolutePath;
  img.addEventListener("error", () => markLocalImageUnavailable(img));
  img.addEventListener("load", () => markLocalImageAvailable(img));
  const assign = () => { img.src = imageUrl(absolutePath); if (/\.svg$/i.test(absolutePath)) void sizeUnsizedSvg(img, absolutePath); };
  if (grantedImagePaths.has(absolutePath)) assign();
  else void ensureImageAccess(absolutePath).then(assign);
}

/** `![](clip.mp4)` and `![](song.mp3)` become a player. */
function embedPlayer(img: HTMLImageElement, absolutePath: string, kind: "audio" | "video"): void {
  const player = document.createElement(kind);
  player.controls = true; player.preload = "metadata"; player.className = `preview-${kind}`;
  if (kind === "video") player.style.maxWidth = "100%";
  player.setAttribute("aria-label", img.alt || normalizeLocalImagePath(absolutePath).split("/").pop() || kind);
  img.replaceWith(player);
  void ensureImageAccess(absolutePath).then(() => { player.src = imageUrl(absolutePath); });
}

/** `![](paper.pdf)` becomes a button that opens the PDF viewer. */
function embedPdfButton(img: HTMLImageElement, absolutePath: string): void {
  const open = document.createElement("button");
  open.type = "button"; open.className = "preview-pdf-link";
  open.textContent = `PDF: ${img.alt || normalizeLocalImagePath(absolutePath).split("/").pop() || "PDF"}`;
  open.title = langText("Otwórz PDF", "Open PDF");
  open.addEventListener("click", () => { void import("./pdf-viewer").then(module => module.openPdfFile(absolutePath)); });
  img.replaceWith(open);
}

/** TIFF pictures cannot be shown by the webview, so they are decoded first. */
function loadTiffImage(img: HTMLImageElement, absolutePath: string): void {
  img.dataset.localPath = absolutePath;
  img.addEventListener("error", () => markLocalImageUnavailable(img));
  img.addEventListener("load", () => markLocalImageAvailable(img));
  void import("./tiff").then(module => module.tiffObjectUrl(absolutePath)).then(url => { img.src = url; }).catch(() => markLocalImageUnavailable(img));
}

export function resolveLocalImages(root: HTMLElement, sourcePath: string | null = documentState.currentPath) {
  for (const img of Array.from(root.querySelectorAll<HTMLImageElement>("img"))) {
    const src = img.getAttribute("src") || "";
    if (img.dataset.resolved === "yes" || /^(https?:|data:|asset:|https:\/\/asset\.localhost)/i.test(src)) continue;
    if (!sourcePath || !src) continue;
    let clean = src.trim();
    // Strip URI query/hash before decoding so an encoded %23 remains a literal filename character.
    clean = clean.replace(/^file:\/\/\/([A-Za-z]:)/i, "$1").replace(/^file:\/\//i, "").replace(/^\.\//, "").split(/[?#]/, 1)[0];
    try { clean = decodeURIComponent(clean); } catch { /* Keep the literal path if it contains an invalid escape. */ }
    const parent = sourcePath.replace(/[\\/][^\\/]*$/, "");
    const combined = /^(?:[A-Za-z]:[\\/]|\/)/.test(clean) ? clean : `${parent}/${clean}`;
    const absolutePath = normalizeLocalImagePath(combined);
    img.loading = "lazy"; img.decoding = "async"; img.dataset.resolved = "yes";
    if (img.dataset.embed) { void locateEmbed(img, absolutePath, img.dataset.embed, sourcePath); continue; }
    showLocalFile(img, absolutePath);
  }
}

function showLocalFile(img: HTMLImageElement, absolutePath: string): void {
  const kind = fileKind(absolutePath);
  if (kind === "audio" || kind === "video") { embedPlayer(img, absolutePath, kind); return; }
  if (kind === "pdf") { embedPdfButton(img, absolutePath); return; }
  if (/\.tiff?$/i.test(absolutePath)) { loadTiffImage(img, absolutePath); return; }
  loadLocalImage(img, absolutePath);
}

/** `![[logo.png]]`: beside the note first, else wherever the project has a file of that name (nearest to the note), as Obsidian looks. */
async function locateEmbed(img: HTMLImageElement, besideNote: string, written: string, sourcePath: string): Promise<void> {
  let path = besideNote;
  let there = true;
  try { there = await exists(besideNote); } catch { /* outside the reach of the file API: the image itself will say */ }
  if (!there) path = (await findProjectFile(written, sourcePath)) ?? besideNote;
  showLocalFile(img, normalizeLocalImagePath(path));
}
