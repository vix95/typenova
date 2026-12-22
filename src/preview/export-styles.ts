/** The styles an exported page needs to look like the preview: of all the rules of the program those that match something on the page, in the light look, and the fonts of formulas inside the file, so that it is whole anywhere. */

/** A selector as it can be asked of a page at rest: without the parts that only a pointer, the focus or a drawn-in element would match. */
const DYNAMIC = "(?:::[a-z-]+(?:\\([^)]*\\))?|:(?:hover|focus-visible|focus-within|focus|active|visited|before|after)\\b)+";
const ALONE = new RegExp(`(^|[\\s>+~,(])${DYNAMIC}`, "gi"), REST = new RegExp(DYNAMIC, "gi");
const atRest = (selector: string): string => selector.replace(ALONE, "$1*").replace(REST, "");

function matches(holder: ParentNode, selector: string): boolean {
  try { return holder.querySelector(atRest(selector)) !== null; } catch { return false; }
}

/** The dark look, high contrast and states of the program belong to its window, not to a page on its own. */
const ofWindow = (selector: string): boolean => /\[data-(?:theme|contrast|marker)|(?:^|[\s,(])body\b|(?:^|[\s,(])html\b/.test(selector);

function collect(rules: CSSRuleList, holder: ParentNode): string {
  let css = "";
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      if (rule.selectorText === ":root" || (!ofWindow(rule.selectorText) && matches(holder, rule.selectorText))) css += `${rule.cssText}\n`;
    } else if (rule instanceof CSSLayerBlockRule) css += `@layer ${rule.name} {\n${collect(rule.cssRules, holder)}}\n`;
    else if (rule instanceof CSSLayerStatementRule) css += `${rule.cssText}\n`;
    // Rules for a narrow window or for printing the program are not the page's; those of the person's system are.
    else if (rule instanceof CSSSupportsRule) css += `@supports ${rule.conditionText} {\n${collect(rule.cssRules, holder)}}\n`;
  }
  return css;
}

/** The files of the KaTeX fonts, each a module of its own that is loaded when a page needs it (the page of the program may not fetch files by itself). */
const FONT_FILES = import.meta.glob("/node_modules/katex/dist/fonts/*.woff2", { query: "?inline", import: "default" });

/** Only the faces the formulas of the page use: KaTeX has twenty, and a page needs two or three. */
async function fontFaces(holder: HTMLElement): Promise<string> {
  const used = new Set<string>();
  for (const part of Array.from(holder.querySelectorAll<HTMLElement>(".katex-html, .katex-html *"))) {
    if (!Array.from(part.childNodes).some(node => node.nodeType === Node.TEXT_NODE && node.textContent)) continue;
    const style = getComputedStyle(part), family = style.fontFamily.split(",")[0].replace(/["']/g, "").trim();
    if (family.startsWith("KaTeX_")) used.add(`${family}|${Number(style.fontWeight) >= 600 ? "bold" : "normal"}|${style.fontStyle === "italic" ? "italic" : "normal"}`);
  }
  let css = "";
  for (const face of used) {
    const [family, weight, style] = face.split("|"), cut = `${weight === "bold" ? "Bold" : ""}${style === "italic" ? "Italic" : ""}` || "Regular";
    const load = FONT_FILES[`/node_modules/katex/dist/fonts/${family}-${cut}.woff2`] ?? FONT_FILES[`/node_modules/katex/dist/fonts/${family}-Regular.woff2`];
    if (load) css += `@font-face { font-family: ${family}; font-weight: ${weight}; font-style: ${style}; src: url(${await load()}) format("woff2"); }\n`;
  }
  return css;
}

/** The style sheet for the page drawn in `holder` (which must be in the document). */
export async function stylesFor(holder: HTMLElement): Promise<string> {
  let css = "";
  for (const sheet of Array.from(document.styleSheets)) {
    try { css += collect(sheet.cssRules, holder.parentElement ?? holder); } catch { /* a sheet of another place cannot be read */ }
  }
  return await fontFaces(holder) + css;
}
