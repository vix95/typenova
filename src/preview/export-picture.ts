/** Pictures for a word processor, which knows only a few kinds: a drawn diagram or chart, or an image of another kind, becomes a PNG. */
import { stylesFor } from "./export-styles";

export interface Picture { data: Uint8Array; type: "png" | "jpg" | "gif" | "bmp"; width: number; height: number }

const SCALE = 2, MAX_PIXELS = 8000;
const KINDS: Record<string, Picture["type"]> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/bmp": "bmp" };

async function bytesOfCanvas(image: CanvasImageSource, width: number, height: number): Promise<Uint8Array> {
  const scale = Math.min(SCALE, MAX_PIXELS / Math.max(width, height)), canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("the picture could not be drawn");
  return new Uint8Array(await blob.arrayBuffer());
}

const bytesOf = (base64: string): Uint8Array => Uint8Array.from(atob(base64), char => char.charCodeAt(0));

/** An image whose content is already in the page (`data:`); null for one on the web or one that cannot be drawn. */
export async function pictureOfImage(image: HTMLImageElement): Promise<Picture | null> {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(image.src);
  if (!match) return null;
  try {
    await image.decode();
    const natural = { width: image.naturalWidth || 300, height: image.naturalHeight || 150 }, wanted = Number(image.getAttribute("width")) || natural.width;
    const size = { width: wanted, height: Number(image.getAttribute("height")) || natural.height * wanted / natural.width }, type = KINDS[match[1]];
    return type ? { data: bytesOf(match[2]), type, ...size } : { data: await bytesOfCanvas(image, size.width, size.height), type: "png", ...size };
  } catch (error) { console.warn("A picture was left out of the document", error); return null; }
}

/** A diagram or a chart as it looks on the page. It is drawn inside its own holder, because the styles know it by that. */
export async function pictureOfFigure(figure: HTMLElement): Promise<Picture | null> {
  const box = figure.querySelector("svg")?.getBoundingClientRect(), whole = figure.getBoundingClientRect();
  if (!box?.width || !box.height) return null;
  const width = Math.ceil(whole.width), height = Math.ceil(whole.height), space = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(space, "svg"), place = document.createElementNS(space, "foreignObject"), body = document.createElement("div"), style = document.createElement("style");
  svg.setAttribute("width", String(width)); svg.setAttribute("height", String(height));
  place.setAttribute("width", "100%"); place.setAttribute("height", "100%");
  body.className = "markdown-body paper";
  body.setAttribute("style", "margin:0;padding:0;max-width:none;background:#fff;color:var(--ink);font:16px/1.7 var(--tn-font-ui),system-ui,sans-serif");
  style.textContent = `${await stylesFor(figure)}.paper > *{margin:0!important;border:0!important}`;
  body.append(style, figure.cloneNode(true));
  place.append(body); svg.append(place);
  try {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await image.decode();
    return { data: await bytesOfCanvas(image, width, height), type: "png", width, height };
  } catch (error) { console.warn("A drawing was left out of the document", error); return null; }
}
