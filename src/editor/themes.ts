/** The editor's surface and syntax colours. Both read the tokens of `src/styles/tokens.css`, so they follow the light, dark and high-contrast look without being rebuilt; only the editor's own idea of "dark" (its defaults) depends on it. */
import { syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { isDark } from "../layout/look";
import { dotenvComment, dotenvReference } from "./dotenv-language";

const MONO = "var(--tn-font-mono)";

const syntax = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.keyword, color: "var(--syn-keyword)" },
  { tag: tags.string, color: "var(--syn-string)" },
  { tag: tags.number, color: "var(--syn-number)" },
  { tag: tags.comment, color: "var(--soft)", fontStyle: "italic" },
  { tag: dotenvComment, color: "var(--syn-comment)", fontStyle: "italic" },
  { tag: dotenvReference, color: "var(--syn-type)" },
  { tag: tags.function(tags.variableName), color: "var(--syn-name)" },
  { tag: tags.definition(tags.variableName), color: "var(--syn-name)" },
  { tag: [tags.typeName, tags.className], color: "var(--syn-type)" },
  { tag: tags.operator, color: "var(--soft)" },
  { tag: tags.heading, color: "var(--ink)", fontWeight: "700", textDecoration: "none" },
  { tag: [tags.processingInstruction, tags.meta], color: "var(--soft)" },
  { tag: [tags.link, tags.url], color: "var(--link)", textDecoration: "underline" },
  { tag: tags.monospace, color: "var(--ink)", backgroundColor: "var(--code)" },
  { tag: tags.quote, color: "var(--soft)" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "700" },
]), { fallback: true });

export const syntaxTheme = () => syntax;

export function editorTheme() {
  return EditorView.theme({
    "&": { height: "100%", backgroundColor: "var(--page)", color: "var(--ink)" },
    ".cm-content": { fontFamily: MONO, fontSize: "var(--editor-font-size)", lineHeight: "1.75", padding: "22px 0" },
    ".cm-gutters": { backgroundColor: "var(--page)", color: "var(--soft)", border: "none" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ink)" },
    ".cm-activeLine": { backgroundColor: "transparent" },
    ".cm-cursor": { borderLeftColor: "var(--ink)", borderLeftWidth: "2px" },
    ".cm-selectionBackground": { backgroundColor: "var(--ui-selection) !important" },
    ".cm-tooltip": { backgroundColor: "var(--pop)", color: "var(--ink)", border: "1px solid var(--line)" },
  }, { dark: isDark() });
}
