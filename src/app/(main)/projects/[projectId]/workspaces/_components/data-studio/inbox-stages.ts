import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

import type { InboxItem } from "./use-project-inbox";

export type InboxColumn = WorkspaceKind | "tokens" | "resolved";

/** What the reader has to do with it: go on with a run, give an approval, or nothing any more. */
export type InboxSort = "run" | "approval" | "resolved";

export const isOpenItem = (item: InboxItem) => item.state === "open" || item.state === "pending";

export function sortOf(item: InboxItem): InboxSort {
  if (!isOpenItem(item)) return "resolved";
  return item.kind === "decision" ? "run" : "approval";
}

/** The stage a handoff goes to, by the one it leaves. */
const NEXT: Partial<Record<NonNullable<InboxItem["workspaceKind"]>, WorkspaceKind>> = {
  data: "question",
  explore: "question",
  question: "design",
};

/** The column of an item. What is handed on stands before the stage it goes to, as on the overview. */
export function columnOf(item: InboxItem): InboxColumn {
  if (item.kind === "tokens") return "tokens";
  if (item.kind === "approval") return NEXT[item.workspaceKind ?? "other"] ?? "execution";
  if (item.kind === "design") return item.statusLabel === "Ready to hand off" ? "execution" : "design";
  if (item.workspaceKind === "explore") return "question";
  return item.workspaceKind && item.workspaceKind !== "other" ? item.workspaceKind : "data";
}

/**
 * The items under their stages. Requests for tokens belong to none: they have a column while there are any.
 * `resolved`, when given, stands in a column of its own at the end, the newest first.
 */
export function byStage(
  items: readonly InboxItem[],
  resolved: readonly InboxItem[] = [],
): { key: InboxColumn; items: InboxItem[] }[] {
  const columns: InboxColumn[] = ["data", "question", "design", "execution"];
  if (items.some((item) => item.kind === "tokens")) columns.push("tokens");
  const found = columns.map((key) => ({ key, items: items.filter((item) => columnOf(item) === key) }));
  if (resolved.length > 0)
    found.push({
      key: "resolved",
      items: resolved.toSorted((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")),
    });
  return found;
}
