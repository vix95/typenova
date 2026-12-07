/** The size of an image written the way Obsidian writes it: `![icon|32](icon.png)`, `![icon|100x145](icon.png)`, `![32](icon.png)`,
 * and in an embed `![[icon.png|32]]` or `![[icon.png|100x145]]`. A width alone keeps the proportions; both numbers give both sides. */
export interface ImageSize {
  /** The description of the image without the size. */
  alt: string;
  width?: number;
  height?: number;
}

const SIZE = /^\s*(\d{1,5})(?:\s*[xX×]\s*(\d{1,5}))?\s*$/;

function sizeOf(text: string): { width: number; height?: number } | null {
  const match = SIZE.exec(text);
  if (!match) return null;
  const width = Number(match[1]), height = match[2] ? Number(match[2]) : undefined;
  if (!width || height === 0) return null;
  return height ? { width, height } : { width };
}

/** Reads the size from the description of a Markdown image (`text|W`, `text|WxH`, or only `W` / `WxH`). */
export function parseImageAlt(alt: string): ImageSize {
  const bar = alt.lastIndexOf("|");
  if (bar >= 0) {
    const size = sizeOf(alt.slice(bar + 1));
    if (size) return { alt: alt.slice(0, bar).trim(), ...size };
  }
  const whole = sizeOf(alt);
  return whole ? { alt: "", ...whole } : { alt };
}

export interface ImageEmbed extends ImageSize {
  /** The file the embed names, without a `#heading` part. */
  target: string;
}

/** Reads `![[target|option]]` (its inner text): the option is a size, or else the description of the image. */
export function parseImageEmbed(inner: string): ImageEmbed | null {
  const bar = inner.indexOf("|");
  const rawTarget = (bar >= 0 ? inner.slice(0, bar) : inner).trim();
  const target = rawTarget.replace(/#.*$/, "").trim();
  if (!target) return null;
  const option = bar >= 0 ? inner.slice(bar + 1).trim() : "";
  if (!option) return { target, alt: target.split(/[\\/]/).pop() || target };
  const size = sizeOf(option);
  if (size) return { target, alt: target.split(/[\\/]/).pop() || target, ...size };
  // `![[file|description|100]]`: a description, then a size.
  const described = parseImageAlt(option);
  return { target, ...described, alt: described.alt || target.split(/[\\/]/).pop() || target };
}

/** The size an SVG file is drawn at when an image names no size: its own width, or else the size of its `viewBox`. An SVG with neither
 * would fill the whole column (a 40×40 icon drawn 400 pixels wide); `null` when the file gives its own size or none can be read. */
export function svgIntrinsicSize(svgText: string): { width: number; height: number } | null {
  const root = /<svg\b[^>]*>/i.exec(svgText)?.[0];
  if (!root) return null;
  const attribute = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1].trim();
  const width = attribute("width"), height = attribute("height");
  // A width in pixels (or without a unit) is the browser's to use; a percentage or none needs the viewBox.
  if (width && /^\d+(\.\d+)?(px)?$/i.test(width)) return null;
  const box = attribute("viewBox")?.split(/[\s,]+/).map(Number);
  if (!box || box.length !== 4 || !(box[2] > 0) || !(box[3] > 0)) return null;
  if (height && /^\d+(\.\d+)?(px)?$/i.test(height)) return { width: Math.round(parseFloat(height) * box[2] / box[3]), height: Math.round(parseFloat(height)) };
  return { width: Math.round(box[2]), height: Math.round(box[3]) };
}
