/** Where the work stopped: the last three versions of every open project that is kept in Git. */
import { shown } from "../privacy/incognito";
import { rootAlias } from "../project/root-alias";
import { documentState } from "../documents/document-state";
import { basename } from "../filesystem/path-utils";
import { normalizedFsPath } from "../filesystem/project-tree-operations";
import { gitLog, gitRepoRoot, type GitCommit } from "../git-ui/git-api";

const SHOWN = 3;
export interface ProjectCommits { repo: string; name: string; commits: GitCommit[] }

/** The projects are asked at once: every run of git takes a moment to start. Two folders of one repository are one project. */
export async function recentCommits(): Promise<ProjectCommits[]> {
  const found = await Promise.all(shown(documentState.projectRoots).map(async root => {
    const repo = await gitRepoRoot(root).catch(() => null);
    return repo ? { repo, name: normalizedFsPath(repo) === normalizedFsPath(root) ? rootAlias(root) || basename(root) : basename(repo) } : null;
  }));
  const projects = [...new Map(found.filter(item => !!item).map(item => [normalizedFsPath(item.repo), item])).values()];
  const read = await Promise.all(projects.map(async project => ({ ...project, commits: await gitLog(project.repo, "HEAD", 0, SHOWN).catch((): GitCommit[] => []) })));
  return read.filter(project => project.commits.length);
}
