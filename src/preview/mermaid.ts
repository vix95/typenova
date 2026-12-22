/** Lazy, theme-aware Mermaid rendering. */
import { preview, previewContent } from "../app/workspace-dom";
import { documentState } from "../documents/document-state";
import { langText } from "../i18n/language";
import { isDark, lookKey } from "../layout/look";

let mermaidObserver: IntersectionObserver | null = null;
let mermaidPromise: Promise<any> | null = null;
let mermaidThemeKey = "";
const tokenNow = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
/** The light look (`tokens.css`), for paper: a print or an exported page is light whatever the program looks like. */
const PAPER: Record<string, string> = { "--ink": "#191c1c", "--soft": "#586060", "--line": "#d9dcdc", "--page": "#ffffff", "--code": "#f6f7f7", "--hover": "#e5e7e7", "--markink": "#191c1c", "--chg": "#a8660a" };
const tokenOnPaper = (name: string): string => PAPER[name] ?? tokenNow(`--marker-${document.documentElement.dataset.marker || "yellow"}`);
/** The colours of a diagram are the colours of the page it is drawn on (Mermaid needs plain values, so they are read from the tokens). */
function mermaidConfig(token = tokenNow, dark = isDark()) {
  const ink = token("--ink"), soft = token("--soft"), line = token("--line"), page = token("--page"), code = token("--code"), hover = token("--hover"), mark = token("--mark"), markInk = token("--markink");
  return {
    startOnLoad: false, securityLevel: "strict", fontFamily: "inherit", theme: "base",
    themeVariables: {
      darkMode: dark, background: "transparent", textColor: ink, lineColor: soft, gridColor: line, todayLineColor: token("--chg"),
      primaryColor: code, primaryTextColor: ink, primaryBorderColor: soft,
      secondaryColor: hover, secondaryTextColor: ink, secondaryBorderColor: line,
      tertiaryColor: page, tertiaryTextColor: ink, tertiaryBorderColor: line,
      mainBkg: code, nodeBorder: soft, clusterBkg: page, clusterBorder: line, edgeLabelBackground: page,
      noteBkgColor: mark, noteTextColor: markInk, noteBorderColor: mark,
      actorBkg: code, actorBorder: soft, actorTextColor: ink, signalColor: soft, signalTextColor: ink,
      labelBoxBkgColor: page, labelBoxBorderColor: soft, labelTextColor: ink, loopTextColor: ink,
      activationBkgColor: hover, activationBorderColor: soft, sequenceNumberColor: page,
      sectionBkgColor: code, altSectionBkgColor: page, taskBkgColor: hover, taskBorderColor: soft, activeTaskBkgColor: mark, taskTextColor: ink, activeTaskBorderColor: soft,
    },
  };
}
function initializeMermaidTheme(mermaid: any): string {
  const theme = lookKey();
  if (mermaidThemeKey !== theme) {
    mermaid.initialize(mermaidConfig());
    mermaidThemeKey = theme;
  }
  return theme;
}
export function observeMermaid(root: HTMLElement) {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>("pre code.language-mermaid"));
  if (!mermaidObserver) {
    mermaidObserver = new IntersectionObserver(entries => { for (const entry of entries) { if (entry.isIntersecting) { mermaidObserver?.unobserve(entry.target); void renderMermaidBlock(entry.target as HTMLElement); } } }, { root: preview, rootMargin: "700px 0px" });
  }
  for (const node of nodes) { const pre = node.closest("pre") as HTMLElement | null; if (pre && pre.dataset.rendered !== "yes") mermaidObserver.observe(pre); }
}
export async function renderMermaidBlock(pre: HTMLElement) {
  if (pre.dataset.rendered === "yes" || !pre.isConnected) return;
  pre.dataset.rendered = "yes";
  const source = pre.querySelector("code")?.textContent || "";
  try {
    if (!mermaidPromise) mermaidPromise = import("mermaid").then(({ default: mermaid }) => mermaid);
    const mermaid = await mermaidPromise;
    const renderTheme = initializeMermaidTheme(mermaid);
    const result = await mermaid.render(`typenova-diagram-${documentState.docRevision}-${Math.random().toString(36).slice(2)}`, source);
    if (!pre.isConnected) return;
    // A theme can change while Mermaid is processing. Do not install an SVG
    // generated with stale colors; queue the source for rendering under the new theme.
    if (renderTheme !== lookKey()) {
      delete pre.dataset.rendered;
      void renderMermaidBlock(pre);
      return;
    }
    const container = document.createElement("div");
    container.className = "mermaid-container";
    container.dataset.mermaidSource = source;
    container.dataset.mermaidTheme = renderTheme;
    container.innerHTML = result.svg;
    pre.replaceWith(container);
  } catch (error) { pre.dataset.rendered = "error"; pre.title = langText("Nie udało się wyrenderować diagramu Mermaid", "Could not render Mermaid diagram"); console.warn("Mermaid render error", error); }
}
/** Renders diagram source to SVG text for the Mermaid editor dialog; rejects with Mermaid's message when the source is invalid. */
export async function renderMermaidSvg(source: string, id: string): Promise<string> {
  if (!mermaidPromise) mermaidPromise = import("mermaid").then(({ default: mermaid }) => mermaid);
  const mermaid = await mermaidPromise;
  initializeMermaidTheme(mermaid);
  try { return (await mermaid.render(id, source)).svg; }
  finally { document.getElementById(`d${id}`)?.remove(); } // a failed render leaves its error drawing in the page
}
/** A diagram for paper. Its colours come with the source, so that the diagrams on the screen keep theirs. */
export function renderMermaidOnPaper(source: string, id: string): Promise<string> {
  const { theme, themeVariables } = mermaidConfig(tokenOnPaper, false), look = `%%{init: ${JSON.stringify({ theme, themeVariables })}}%%\n`;
  const front = /^\s*---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(source)?.[0] ?? "";
  return renderMermaidSvg(front + look + source.slice(front.length), id);
}
export function refreshMermaidTheme() {
  const rendered = Array.from(previewContent.querySelectorAll<HTMLElement>(".mermaid-container[data-mermaid-source]"));
  if (!rendered.length) return;
  for (const container of rendered) {
    const source = container.dataset.mermaidSource;
    if (source === undefined) continue;
    const pre = document.createElement("pre");
    pre.className = "mermaid-source";
    const code = document.createElement("code"); code.className = "language-mermaid"; code.textContent = source;
    pre.append(code); container.replaceWith(pre);
  }
  observeMermaid(previewContent);
}
