/** A picture or a PDF the agent reads, as the part of a message its model can take: a Claude model gets the file, another model the text of a PDF. Also shrinks a picture before it goes to a model. */
import { pagesOf } from "../search/pdf-texts";
import { isOutsideModel, type AgentModel } from "./agent-model";
import { fitSize, pdfForModel } from "./media-model";
import type { Block } from "./stream-model";

const bytesOf = (base64: string): Uint8Array => Uint8Array.from(atob(base64), letter => letter.charCodeAt(0));

export async function mediaBlock(of: AgentModel, path: string, mediaType: string, data: string): Promise<Block> {
  const source = { type: "base64", media_type: mediaType, data };
  if (mediaType !== "application/pdf") return { type: "image", source };
  if (!isOutsideModel(of)) return { type: "document", source };
  let pages: string[] = [];
  // A damaged PDF or one with a password has no text that can be read.
  try { pages = await pagesOf(bytesOf(data)); } catch (error) { console.warn("The text of a PDF could not be read", error); }
  return { type: "text", text: pdfForModel(path, pages) };
}

/** A picture no larger than a model can use, as JPEG when it had to be shrunk. One that cannot be drawn stays as it came. */
export async function shrinkPicture(mediaType: string, data: string): Promise<{ mediaType: string; data: string; width: number; height: number }> {
  try {
    const bitmap = await createImageBitmap(new Blob([bytesOf(data)], { type: mediaType }));
    const size = fitSize(bitmap.width, bitmap.height);
    if (size.width === bitmap.width && size.height === bitmap.height) { bitmap.close(); return { mediaType, data, ...size }; }
    const canvas = new OffscreenCanvas(size.width, size.height);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: .85 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return { mediaType: "image/jpeg", data: btoa(binary), ...size };
  } catch (error) {
    console.warn("A picture could not be shrunk", error);
    return { mediaType, data, width: 0, height: 0 };
  }
}
