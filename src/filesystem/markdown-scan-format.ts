/** Reads the scan of a project folder that the host packs as bytes (`pack` in `src-tauri/src/markdown_scan.rs`). Pure, no page. */

export interface ScanIssue { path: string; operation: "read-directory" | "read-file"; message: string }
/** A file of the scan: `text` when it was UTF-8, otherwise its `raw` bytes, to be decoded as any file the app opens. */
export interface PackedFile { path: string; name: string; text?: string; raw?: Uint8Array }

/** The issues (as JSON), then path, name, kind (0 text, 1 bytes) and contents of every file, each after its length (four bytes, little end first). */
export function unpackScan(buffer: ArrayBuffer): { files: PackedFile[]; issues: ScanIssue[] } {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer), utf8 = new TextDecoder();
  let at = 0;
  const next = (): Uint8Array => {
    const length = view.getUint32(at, true);
    const part = bytes.subarray(at + 4, at + 4 + length);
    at += 4 + length;
    return part;
  };
  const issues = JSON.parse(utf8.decode(next())) as ScanIssue[];
  const files: PackedFile[] = [];
  while (at < bytes.length) {
    const path = utf8.decode(next()), name = utf8.decode(next());
    const kind = bytes[at++];
    const contents = next();
    files.push(kind === 0 ? { path, name, text: utf8.decode(contents) } : { path, name, raw: contents });
  }
  return { files, issues };
}
