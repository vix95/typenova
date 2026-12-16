/** What the map of links says about the notes, worked out from the sections alone (pure, no page). */
import type { SectionNode } from "./section-model";

export interface MapInsights {
  files: number;
  sections: number;
  /** Links that lead somewhere, counted once per note and the section they lead to. */
  links: number;
  /** The sections most other notes link to, the most linked first; `incoming` is the number of those notes. */
  hubs: Array<{ section: SectionNode; incoming: number }>;
  /** The first section of every note that links nowhere and that nothing links to. */
  lonely: SectionNode[];
  /** Links that lead nowhere, with the section they are in. */
  broken: Array<{ section: SectionNode; link: string }>;
  /** Groups of notes joined by links (two notes or more), the largest first, by their number of notes. */
  groups: number[];
}

/** Finds the group a note belongs to, shortening the way for the next time. */
function rootOf(parents: Map<string, string>, path: string): string {
  let root = path;
  while (parents.get(root) !== root) root = parents.get(root)!;
  let step = path;
  while (step !== root) { const next = parents.get(step)!; parents.set(step, root); step = next; }
  return root;
}

export function mapInsights(sections: readonly SectionNode[], limit = 5): MapInsights {
  const byId = new Map(sections.map(section => [section.id, section] as const));
  const sources = new Map<string, Set<string>>();
  const linkedFiles = new Set<string>();
  const parents = new Map<string, string>();
  const firstOfFile = new Map<string, SectionNode>();
  // A section's text holds its subsections, so a link is in every section above it too: it counts once, in the deepest one.
  const brokenByPlace = new Map<string, MapInsights["broken"][number]>();
  let links = 0;
  for (const section of sections) {
    const first = firstOfFile.get(section.path);
    if (!first || section.line < first.line) firstOfFile.set(section.path, section);
    if (!parents.has(section.path)) parents.set(section.path, section.path);
    for (const link of section.broken ?? []) {
      const place = `${section.path}\u0000${link}`, known = brokenByPlace.get(place);
      if (!known || section.level > known.section.level) brokenByPlace.set(place, { section, link });
    }
  }
  for (const section of sections) {
    for (const id of section.links) {
      const target = byId.get(id);
      if (!target) continue;
      // A section's text holds its subsections, so one link is found in each section above it: a note counts once.
      const from = sources.get(id) ?? new Set<string>();
      if (from.has(section.path)) continue;
      from.add(section.path); sources.set(id, from); links++;
      linkedFiles.add(section.path); linkedFiles.add(target.path);
      if (target.path !== section.path) parents.set(rootOf(parents, section.path), rootOf(parents, target.path));
    }
  }
  const hubs = [...sources]
    .map(([id, from]) => { const section = byId.get(id)!; return { section, incoming: [...from].filter(path => path !== section.path).length }; })
    .filter(hub => hub.incoming > 0)
    .sort((a, b) => b.incoming - a.incoming || a.section.title.localeCompare(b.section.title)).slice(0, limit);
  const lonely = [...firstOfFile.values()].filter(section => !linkedFiles.has(section.path))
    .sort((a, b) => a.file.localeCompare(b.file) || a.path.localeCompare(b.path));
  const sizes = new Map<string, number>();
  for (const path of linkedFiles) { const root = rootOf(parents, path); sizes.set(root, (sizes.get(root) ?? 0) + 1); }
  const groups = [...sizes.values()].filter(size => size > 1).sort((a, b) => b - a);
  return { files: firstOfFile.size, sections: sections.length, links, hubs, lonely, broken: [...brokenByPlace.values()], groups };
}
