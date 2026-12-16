/// <reference lib="webworker" />
import { buildSectionGraphModel, buildSectionNodes, packRelations, type MarkdownSourceFile, type SectionIndexProgress } from "./section-model";

type Request = { type: "index"; requestId: number; files: MarkdownSourceFile[] } | { type: "cancel"; requestId: number };
const cancelled = new Set<number>();
/** A turn of the worker's own loop, so a "cancel" message can arrive; a timer would wait at least 4 ms each time. */
const channel = new MessageChannel();
const turns: Array<() => void> = [];
channel.port1.onmessage = () => turns.shift()?.();
let lastTurn = 0;
/** Indexing runs off the page, so it only stops for messages every 50 ms instead of after every few files. */
function yieldForMessages(): Promise<void> {
  const now = performance.now();
  if (now - lastTurn < 50) return Promise.resolve();
  lastTurn = now;
  return new Promise<void>(resolve => { turns.push(resolve); channel.port2.postMessage(0); });
}
self.addEventListener("message", event => {
  const message = event.data as Request;
  if (message.type === "cancel") { cancelled.add(message.requestId); return; }
  if (message.type !== "index") return;
  const { requestId, files } = message;
  void buildSectionNodes(files, {
    isCancelled: () => cancelled.has(requestId),
    yieldControl: yieldForMessages,
    onProgress: (progress: SectionIndexProgress) => self.postMessage({ type: "progress", requestId, progress })
  }).then(sections => {
    if (cancelled.has(requestId)) { cancelled.delete(requestId); return; }
    self.postMessage({ type: "progress", requestId, progress: { stage: "relations", percent: 95, fileIndex: files.length, fileCount: files.length } });
    // The sections and the relations as numbers: the page builds its lookup tables faster than they are copied between threads.
    const relations = packRelations(sections, buildSectionGraphModel(sections).relations);
    if (!cancelled.has(requestId)) self.postMessage({ type: "done", requestId, sections, relations }, [relations.sources.buffer, relations.targets.buffer, relations.kinds.buffer]);
    cancelled.delete(requestId);
  }).catch(error => {
    if (!cancelled.has(requestId)) self.postMessage({ type: "error", requestId, message: error instanceof Error ? error.message : String(error) });
    cancelled.delete(requestId);
  });
});
