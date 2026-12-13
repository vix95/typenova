/** The Git repository the commands of the program work on. */
import { documentState } from "../documents/document-state";
import { parentPath } from "../filesystem/project-tree-operations";
import { gitRepoRoot } from "./git-api";

/** The repository the document in use belongs to; without a saved document, the repository of the first open project folder that has one. */
export async function repositoryInUse(): Promise<string | null> {
  const candidates = documentState.currentPath ? [parentPath(documentState.currentPath)] : [];
  candidates.push(...documentState.projectRoots);
  for (const candidate of candidates) {
    const root = await gitRepoRoot(candidate).catch(() => null);
    if (root) return root;
  }
  return null;
}
