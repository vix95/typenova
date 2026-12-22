/** Formulas for a word processor: the MathML that KaTeX makes of a formula, written as OMML, so that it stays a formula that can be edited. Pure: it takes any tree that looks like a DOM. */

export interface MathNode { readonly nodeType: number; readonly localName?: string | null; readonly textContent: string | null; readonly childNodes: ArrayLike<MathNode>; getAttribute?(name: string): string | null }

const escape = (text: string): string => text.replace(/[&<>"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);
const elements = (node: MathNode): MathNode[] => Array.from(node.childNodes).filter(child => child.nodeType === 1);
const inside = (tag: string, content: string): string => `<m:${tag}>${content}</m:${tag}>`;
const value = (tag: string, val: string): string => `<m:${tag} m:val="${escape(val)}"/>`;
const words = (node: MathNode): string => (node.textContent ?? "").replace(/[\u2061-\u2064\u200b]/g, "");

const NARY = new Set([..."∑∏∐∫∬∭∮⋃⋂⨁⨂⋁⋀"]);
const ACCENTS: Record<string, string> = { "^": "\u0302", "ˆ": "\u0302", "~": "\u0303", "˜": "\u0303", "¯": "\u0305", "ˉ": "\u0304", "→": "\u20d7", "⃗": "\u20d7", "˙": "\u0307", "¨": "\u0308", "ˇ": "\u030c" };

function run(text: string, node: MathNode, upright: boolean): string {
  if (!text) return "";
  const variant = node.getAttribute?.("mathvariant") ?? "", script = ({ "double-struck": "double-struck", script: "script", fraktur: "fraktur", "sans-serif": "sans-serif", monospace: "monospace" } as Record<string, string>)[variant];
  const style = variant.includes("bold") ? (variant.includes("italic") ? "bi" : "b") : upright || variant === "normal" ? "p" : "";
  const properties = (script ? value("scr", script) : "") + (style ? value("sty", style) : "");
  return `<m:r>${properties ? inside("rPr", properties) : ""}<m:t xml:space="preserve">${escape(text)}</m:t></m:r>`;
}

const part = (tag: string, node: MathNode | undefined): string => inside(tag, node ? convert(node) : "");
const isNary = (node: MathNode | undefined): string | null => { const sign = node ? words(node).trim() : ""; return NARY.has(sign) ? sign : null; };

/** A sum or an integral takes what follows it as its body, up to the end of the row. */
function nary(sign: string, below: MathNode | undefined, above: MathNode | undefined, rest: string, beside: boolean): string {
  const properties = value("chr", sign) + value("limLoc", beside ? "subSup" : "undOvr") + (below ? "" : value("subHide", "1")) + (above ? "" : value("supHide", "1"));
  return inside("nary", inside("naryPr", properties) + part("sub", below) + part("sup", above) + inside("e", rest));
}

function row(nodes: readonly MathNode[]): string {
  let out = "";
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index], name = node.localName ?? "", kids = elements(node), sign = /^m(?:sub|sup|under|over)/.test(name) ? isNary(kids[0]) : null;
    if (sign) {
      const up = name === "msup" || name === "mover";
      return out + nary(sign, up ? undefined : kids[1], up ? kids[1] : kids[2], row(nodes.slice(index + 1)), name.startsWith("ms"));
    }
    // Brackets that grow with what is between them.
    if (name === "mo" && node.getAttribute?.("fence") === "true" && node.getAttribute?.("stretchy") !== "false") {
      let depth = 0, end = -1;
      for (let at = index; at < nodes.length && end < 0; at++) {
        if (nodes[at].localName !== "mo" || nodes[at].getAttribute?.("fence") !== "true") continue;
        const form = nodes[at].getAttribute?.("form") ?? (at === index ? "prefix" : at === nodes.length - 1 ? "postfix" : "");
        if (form === "prefix") depth++; else if (form === "postfix" && --depth === 0) end = at;
      }
      if (end > index) {
        out += inside("d", inside("dPr", value("begChr", words(node).trim()) + value("endChr", words(nodes[end]).trim())) + inside("e", row(nodes.slice(index + 1, end))));
        index = end;
        continue;
      }
    }
    out += convert(node);
  }
  return out;
}

function table(node: MathNode): string {
  const rows = elements(node).map(line => elements(line)), columns = Math.max(1, ...rows.map(line => line.length));
  const properties = inside("mPr", inside("mcs", inside("mc", inside("mcPr", value("count", String(columns)) + value("mcJc", "center")))));
  return inside("m", properties + rows.map(line => inside("mr", Array.from({ length: columns }, (_, at) => part("e", line[at])).join(""))).join(""));
}

function convert(node: MathNode): string {
  const kids = elements(node), [first, second, third] = kids;
  switch (node.localName) {
    case "annotation": return "";
    case "mi": { const text = words(node); return run(text, node, text.length > 1); }
    case "mn": case "mo": return run(words(node), node, false);
    case "mtext": return run(words(node), node, true);
    case "mspace": return node.getAttribute?.("linebreak") === "newline" ? "" : run(parseFloat(node.getAttribute?.("width") ?? "0") >= .16 ? " " : "", node, true);
    case "mfrac": return inside("f", (/^0(?:\D|$)/.test(node.getAttribute?.("linethickness") ?? "") ? inside("fPr", value("type", "noBar")) : "") + part("num", first) + part("den", second));
    case "msup": return inside("sSup", part("e", first) + part("sup", second));
    case "msub": return inside("sSub", part("e", first) + part("sub", second));
    case "msubsup": return inside("sSubSup", part("e", first) + part("sub", second) + part("sup", third));
    case "msqrt": return inside("rad", inside("radPr", value("degHide", "1")) + "<m:deg/>" + inside("e", row(kids)));
    case "mroot": return inside("rad", part("deg", second) + part("e", first));
    case "munder": return inside("limLow", part("e", first) + part("lim", second));
    case "mover": {
      const accent = ACCENTS[second ? words(second).trim() : ""];
      return accent && node.getAttribute?.("accent") !== "false" ? inside("acc", inside("accPr", value("chr", accent)) + part("e", first)) : inside("limUpp", part("e", first) + part("lim", second));
    }
    case "munderover": return inside("limUpp", inside("e", inside("limLow", part("e", first) + part("lim", second))) + part("lim", third));
    case "mtable": return table(node);
    default: return row(kids);
  }
}

/** The formula of a `<math>` element. */
export const ommlOf = (math: MathNode): string => `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">${row(elements(math))}</m:oMath>`;
