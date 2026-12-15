import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

// The API scopes progress, jobs and agent sessions to workspace IDs. Keep the
// temporary parent reference in one place until the API exposes a run relation.
const runPrefix = /^\[dsw-run:([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\] /i;

export function runTag(parent: ProjectWorkspace, index: number) {
  return "#" + String(index < 0 ? 1 : index + (parent.last_seq > 1 ? 2 : 1)).padStart(3, "0");
}
export function runName(parentId: string, title: string) {
  return Array.from(`[dsw-run:${parentId}] ${title}`).slice(0, 200).join("");
}

export function groupDataRuns(items: readonly ProjectWorkspace[]) {
  const homes = new Set(items.filter((w) => w.kind === "data" && !runPrefix.test(w.name)).map((w) => w.id));
  const parents = new Map<string, string>();
  const runs = new Map<string, ProjectWorkspace[]>();
  const visible = items.filter((item) => {
    const parent = item.kind === "data" ? runPrefix.exec(item.name)?.[1] : undefined;
    if (!parent || !homes.has(parent)) return true;
    const siblings = runs.get(parent) ?? [];
    siblings.push({ ...item, name: item.name.replace(runPrefix, "") });
    parents.set(item.id, parent);
    runs.set(parent, siblings);
    return false;
  });
  return { visible, parents, runs };
}
