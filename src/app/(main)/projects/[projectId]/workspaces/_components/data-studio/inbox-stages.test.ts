import { describe, expect, it } from "vitest";

import { byStage, columnOf, sortOf } from "./inbox-stages";
import type { InboxItem } from "./use-project-inbox";

const item = (extra: Partial<InboxItem>): InboxItem => ({
  id: "i",
  kind: "decision",
  workspaceId: "w",
  workspaceName: "Hypothesis",
  workspaceKind: "question",
  runId: "r",
  runTag: "#001",
  title: "Sleep",
  detail: "",
  href: "/",
  state: "open",
  mine: true,
  ...extra,
});

describe("the columns of Needs you", () => {
  it("keeps a run at its own stage", () => {
    expect(columnOf(item({}))).toBe("question");
    expect(columnOf(item({ workspaceKind: "execution" }))).toBe("execution");
  });

  it("puts a handoff before the stage it goes to", () => {
    expect(columnOf(item({ kind: "approval", workspaceKind: "data" }))).toBe("question");
    expect(columnOf(item({ kind: "approval", workspaceKind: "question" }))).toBe("design");
    expect(columnOf(item({ kind: "approval", workspaceKind: "design" }))).toBe("execution");
    expect(columnOf(item({ kind: "design", workspaceKind: "other", statusLabel: "Ready to hand off" }))).toBe(
      "execution",
    );
    expect(columnOf(item({ kind: "design", workspaceKind: "other", statusLabel: "Waiting for you" }))).toBe("design");
  });

  it("shows a column for token requests only while there are any, and loses no item", () => {
    expect(byStage([item({})]).map(({ key }) => key)).toEqual(["data", "question", "design", "execution"]);
    const items = [item({}), item({ kind: "tokens", workspaceKind: "other" })];
    const columns = byStage(items);
    expect(columns.at(-1)).toEqual({ key: "tokens", items: [items[1]] });
    expect(columns.flatMap((column) => column.items)).toHaveLength(2);
  });

  it("sorts by what is left to do", () => {
    expect(sortOf(item({}))).toBe("run");
    expect(sortOf(item({ kind: "tokens", state: "pending" }))).toBe("approval");
    expect(sortOf(item({ kind: "design", state: "rejected" }))).toBe("resolved");
  });

  it("puts what is resolved in the last column, the newest first", () => {
    const old = item({ id: "old", state: "approved", updatedAt: "2026-12-01T00:00:00Z" });
    const recent = item({ id: "new", state: "rejected", updatedAt: "2026-12-20T00:00:00Z" });
    expect(byStage([item({})], [old, recent]).at(-1)).toEqual({ key: "resolved", items: [recent, old] });
  });
});
