import test from "node:test";
import assert from "node:assert/strict";
import { parseImageAlt, parseImageEmbed } from "../.test-build/preview/image-size.js";

test("a size in the description of an image, written the Obsidian way", () => {
  assert.deepEqual(parseImageAlt("icon|32"), { alt: "icon", width: 32 });
  assert.deepEqual(parseImageAlt("icon | 100x145"), { alt: "icon", width: 100, height: 145 });
  assert.deepEqual(parseImageAlt("250"), { alt: "", width: 250 });
  assert.deepEqual(parseImageAlt("a|b|40"), { alt: "a|b", width: 40 });
  assert.deepEqual(parseImageAlt("Chapter 2"), { alt: "Chapter 2" }, "a number inside the text is not a size");
  assert.deepEqual(parseImageAlt("icon|wide"), { alt: "icon|wide" });
  assert.deepEqual(parseImageAlt("icon|0"), { alt: "icon|0" });
});

test("an embed names its file, a size, or a description", () => {
  assert.deepEqual(parseImageEmbed("img/logo.png"), { target: "img/logo.png", alt: "logo.png" });
  assert.deepEqual(parseImageEmbed("logo.png|100"), { target: "logo.png", alt: "logo.png", width: 100 });
  assert.deepEqual(parseImageEmbed("logo.png|100x145"), { target: "logo.png", alt: "logo.png", width: 100, height: 145 });
  assert.deepEqual(parseImageEmbed("logo.png|The logo"), { target: "logo.png", alt: "The logo" });
  assert.deepEqual(parseImageEmbed("logo.png#outline|100"), { target: "logo.png", alt: "logo.png", width: 100 });
  assert.equal(parseImageEmbed(" |100"), null);
});

test("the preview draws images at the size written, and embeds of pictures as pictures", async () => {
  const { default: MarkdownIt } = await import("markdown-it");
  const { imageEmbeds } = await import("../.test-build/preview/image-embeds-plugin.js");
  const { wikiLinks } = await import("../.test-build/preview/wiki-link-plugin.js");
  const md = new MarkdownIt().use(imageEmbeds).use(wikiLinks);
  assert.equal(md.renderInline("![icon|32](icons/a.png)"), '<img src="icons/a.png" alt="icon" width="32">');
  assert.equal(md.renderInline("![32x20](a.png)"), '<img src="a.png" alt="" width="32" height="20" style="height:20px">');
  assert.equal(md.renderInline("![plain](a.png)"), '<img src="a.png" alt="plain">');
  assert.equal(md.renderInline("![[my icon.png|40]]"), '<img data-embed="my icon.png" src="my%20icon.png" alt="my icon.png" width="40">');
  assert.equal(md.renderInline("![[clip.mp4]]"), '<img data-embed="clip.mp4" src="clip.mp4" alt="clip.mp4">');
  assert.match(md.renderInline("![[Some note#Part]]"), /^<span class="note-embed" data-note-embed="Some note#Part"><a class="wikilink"[^>]*data-wiki-link="Some note#Part"/, "a note is a place the preview fills, with a link to it until then");
  assert.equal(md.renderInline("`![[a.png]]`"), "<code>![[a.png]]</code>");
});

test("an SVG without a size of its own is drawn at the size of its viewBox", async () => {
  const { svgIntrinsicSize } = await import("../.test-build/preview/image-size.js");
  assert.deepEqual(svgIntrinsicSize('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path/></svg>'), { width: 40, height: 40 });
  assert.deepEqual(svgIntrinsicSize('<svg viewBox="0,0,24,12" width="100%">'), { width: 24, height: 12 });
  assert.deepEqual(svgIntrinsicSize('<svg viewBox="0 0 24 12" height="6">'), { width: 12, height: 6 });
  assert.equal(svgIntrinsicSize('<svg width="40" height="40" viewBox="0 0 10 10">'), null, "its own size is the browser's to use");
  assert.equal(svgIntrinsicSize('<svg xmlns="http://www.w3.org/2000/svg">'), null);
  assert.equal(svgIntrinsicSize("not an svg"), null);
});
