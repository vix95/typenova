/** Looks for the places to replace apart from the window: a pattern that never ends is stopped by ending the worker. */
import { findPlaces, type Found, type ReplaceQuery, type SearchedFile } from "./replace-model";

export type ToReplace = { type: "files"; files: SearchedFile[] } | { type: "find"; id: number; query: ReplaceQuery };
export type FromReplace = { id: number; found?: Found; problem?: string };

let files: SearchedFile[] = [];
self.onmessage = (event: MessageEvent<ToReplace>) => {
  const message = event.data;
  if (message.type === "files") { files = message.files; return; }
  let answer: FromReplace;
  try { answer = { id: message.id, found: findPlaces(files, message.query) }; }
  catch (error) { answer = { id: message.id, problem: error instanceof Error ? error.message : String(error) }; }
  self.postMessage(answer);
};
