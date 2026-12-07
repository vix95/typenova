import test from "node:test";
import assert from "node:assert/strict";
import { pickEmbedFile, parseNoteEmbed, embeddedPart, noteFileName } from "../.test-build/preview/embed-model.js";
import { parseCalloutHead } from "../.test-build/preview/callouts.js";

test("an embed finds the file of its name nearest to the note, and only one whose path ends as written", () => {
  const files = ["C:/p/a/logo.png", "C:/p/notes/img/logo.png", "C:/p/notes/deep/x/logo.png"];
  assert.equal(pickEmbedFile("logo.png", files, "C:/p/notes/today.md"), "C:/p/notes/img/logo.png");
  assert.equal(pickEmbedFile("logo.png", files, "C:/p/a/b.md"), "C:/p/a/logo.png");
  assert.equal(pickEmbedFile("x/logo.png", files, "C:/p/a/b.md"), "C:/p/notes/deep/x/logo.png");
  assert.equal(pickEmbedFile("LOGO.PNG", [String.raw`C:\p\img\logo.png`], String.raw`C:\p
.md`), String.raw`C:\p\img\logo.png`, "case and slashes do not matter");
  assert.equal(pickEmbedFile("other.png", files, "C:/p/n.md"), null);
  assert.equal(pickEmbedFile("go.png", ["C:/p/logo.png"], "C:/p/n.md"), null, "a name is matched whole, not its end");
});

test("an embed of a note names the note, a heading or a block", () => {
  assert.deepEqual(parseNoteEmbed("Plans"), { file: "Plans", heading: "", block: "" });
  assert.deepEqual(parseNoteEmbed("Plans#Next steps|alias"), { file: "Plans", heading: "Next steps", block: "" });
  assert.deepEqual(parseNoteEmbed("#Local"), { file: "", heading: "Local", block: "" });
  assert.deepEqual(parseNoteEmbed("Plans#^b42"), { file: "Plans", heading: "", block: "b42" });
  assert.deepEqual(parseNoteEmbed("Plans#Year#Spring"), { file: "Plans", heading: "Spring", block: "" });
  assert.equal(noteFileName("Plans"), "Plans.md"); assert.equal(noteFileName("dir/Plans.md"), "dir/Plans.md");
});

const NOTE = ["---", "tags: x", "---", "# Plans", "Intro.", "## Spring", "Sow seeds.", "```", "## not a heading", "```", "### Detail", "Fine.", "## Summer", "Harvest. ^b42", "", "- one", "- two ^li", "# Other"].join("\n");

test("the part of a note an embed shows", () => {
  assert.equal(embeddedPart(NOTE, { heading: "", block: "" }).markdown.split("\n")[0], "# Plans", "the front matter is left out");
  const spring = embeddedPart(NOTE, { heading: "spring", block: "" });
  assert.equal(spring.markdown, ["## Spring", "Sow seeds.", "```", "## not a heading", "```", "### Detail", "Fine."].join("\n"), "up to the next heading of its level, past code and deeper headings");
  assert.equal(spring.line, 6);
  assert.equal(embeddedPart(NOTE, { heading: "Summer", block: "" }).markdown, ["## Summer", "Harvest. ^b42", "", "- one", "- two ^li"].join("\n"));
  assert.equal(embeddedPart(NOTE, { heading: "", block: "b42" }).markdown, "Harvest.");
  assert.equal(embeddedPart(NOTE, { heading: "", block: "li" }).markdown, "- two");
  assert.equal(embeddedPart(NOTE, { heading: "Winter", block: "" }), null);
});

test("the first line of a callout", () => {
  assert.deepEqual(parseCalloutHead("[!warning] Mind the gap"), { type: "warning", kind: "warning", fold: "", title: "Mind the gap" });
  assert.deepEqual(parseCalloutHead("[!TIP]-"), { type: "tip", kind: "tip", fold: "-", title: "Tip" });
  assert.deepEqual(parseCalloutHead("[!faq]+ Why?"), { type: "faq", kind: "question", fold: "+", title: "Why?" });
  assert.equal(parseCalloutHead("[!custom-box] Mine").kind, "note", "an unknown type looks like a note, under its own name");
  assert.equal(parseCalloutHead("Just a quote"), null);
});

test("a quote that starts with [!type] is drawn as a callout; other quotes stay quotes", async () => {
  const { default: MarkdownIt } = await import("markdown-it");
  const { callouts } = await import("../.test-build/preview/callouts.js");
  const md = new MarkdownIt().use(callouts);
  const html = md.render("> [!note] Read **this**\n> Body *text*.\n> - item");
  assert.match(html, /^<div class="callout callout-note" data-callout="note"><div class="callout-title"><svg[^>]*>.*<\/svg><span class="callout-title-text">Read <strong>this<\/strong><\/span><\/div><div class="callout-content">/s);
  assert.match(html, /<p>Body <em>text<\/em>.<\/p>/); assert.match(html, /<li>item<\/li>/);
  assert.doesNotMatch(html, /\[!note\]|blockquote/);
  const folded = md.render("> [!warning]- Closed\n> Hidden text");
  assert.match(folded, /^<details class="callout callout-warning" data-callout="warning"><summary class="callout-title">/);
  assert.doesNotMatch(folded, / open/);
  assert.match(md.render("> [!tip]+ Open\n> x"), /^<details[^>]* open>/);
  assert.equal(md.render("> [!info]"), md.render("> [!info]"), "rendering twice gives the same result");
  assert.match(md.render("> [!info]"), /callout-content">\n<\/div><\/div>/, "a title alone has an empty body");
  assert.equal(md.render("> plain quote"), "<blockquote>\n<p>plain quote</p>\n</blockquote>\n");
  const nested = md.render("> [!note] Outer\n> > [!danger] Inner\n> > text");
  assert.match(nested, /callout-note[\s\S]*callout-danger[\s\S]*<\/div><\/div>\n<\/div><\/div>/);
});
