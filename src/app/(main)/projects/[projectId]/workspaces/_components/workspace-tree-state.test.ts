import { describe, expect, it, vi } from "vitest";

import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import {
  countWorkspacesByKind,
  formatStageTooltip,
  groupWorkspacesByKind,
  isWorkspacePathActive,
  parseWorkspaceTreeOpenState,
  readWorkspaceTreeOpenState,
  resolveOpenGroups,
  workspaceTreeStorageKey,
  writeWorkspaceTreeOpenState,
} from "./workspace-tree-state";

function makeWorkspace(overrides: Partial<ProjectWorkspace> & Pick<ProjectWorkspace, "id" | "kind">): ProjectWorkspace {
  return {
    project_id: "proj-1",
    name: `Workspace ${overrides.id}`,
    last_seq: 1,
    ...overrides,
  };
}

describe("groupWorkspacesByKind and countWorkspacesByKind", () => {
  it("groups known workspace kinds and counts each stage", () => {
    const workspaces = [
      makeWorkspace({ id: "w1", kind: "data", name: "test" }),
      makeWorkspace({ id: "w2", kind: "data", name: "testr2" }),
      makeWorkspace({ id: "w3", kind: "design", name: "RCT plan" }),
      makeWorkspace({ id: "w4", kind: "unknown", name: "ignored" }),
    ];

    const grouped = groupWorkspacesByKind(workspaces);

    expect(grouped.data.map((w) => w.id)).toEqual(["w1", "w2"]);
    expect(grouped.question).toEqual([]);
    expect(grouped.design.map((w) => w.id)).toEqual(["w3"]);
    expect(grouped.execution).toEqual([]);
    expect(countWorkspacesByKind(grouped)).toEqual({
      data: 2,
      question: 0,
      design: 1,
      execution: 0,
    });
  });
});

describe("resolveOpenGroups", () => {
  it("opens groups with workspaces by default and keeps empty groups closed", () => {
    const grouped = groupWorkspacesByKind([
      makeWorkspace({ id: "w1", kind: "data" }),
      makeWorkspace({ id: "w2", kind: "execution" }),
    ]);

    expect(resolveOpenGroups(grouped, {})).toEqual({
      data: true,
      question: false,
      design: false,
      execution: true,
    });
  });

  it("applies explicit user overrides over defaults", () => {
    const grouped = groupWorkspacesByKind([makeWorkspace({ id: "w1", kind: "data" })]);

    expect(resolveOpenGroups(grouped, { data: false, question: true })).toEqual({
      data: false,
      question: true,
      design: false,
      execution: false,
    });
  });
});

describe("workspace tree storage helpers", () => {
  it("parses valid booleans and ignores unknown or malformed fields", () => {
    expect(parseWorkspaceTreeOpenState(null)).toEqual({});
    expect(parseWorkspaceTreeOpenState("not-json")).toEqual({});
    expect(parseWorkspaceTreeOpenState("[]")).toEqual({});
    expect(
      parseWorkspaceTreeOpenState(JSON.stringify({ data: false, question: true, design: "yes", extra: true })),
    ).toEqual({
      data: false,
      question: true,
    });
  });

  it("reads and writes per-project state and swallows storage errors", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };

    writeWorkspaceTreeOpenState("proj-a", { data: false, design: true }, storage);
    expect(store.get(workspaceTreeStorageKey("proj-a"))).toBe(JSON.stringify({ data: false, design: true }));
    expect(readWorkspaceTreeOpenState("proj-a", storage)).toEqual({ data: false, design: true });
    expect(readWorkspaceTreeOpenState("proj-b", storage)).toEqual({});

    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error("SecurityError");
      }),
      setItem: vi.fn(() => {
        throw new Error("QuotaExceededError");
      }),
    };

    expect(readWorkspaceTreeOpenState("proj-a", throwingStorage)).toEqual({});
    expect(() => writeWorkspaceTreeOpenState("proj-a", { data: true }, throwingStorage)).not.toThrow();
  });
});

describe("isWorkspacePathActive and formatStageTooltip", () => {
  it("matches exact workspace path and nested routes without prefix collisions", () => {
    expect(isWorkspacePathActive("/projects/p1/workspaces/w1", "p1", "w1")).toBe(true);
    expect(isWorkspacePathActive("/projects/p1/workspaces/w1/threads", "p1", "w1")).toBe(true);
    expect(isWorkspacePathActive("/projects/p1/workspaces/w10", "p1", "w1")).toBe(false);
    expect(isWorkspacePathActive("/projects/p1/workspaces", "p1", "w1")).toBe(false);
  });

  it("formats stage tooltips with stage order and optional counts", () => {
    expect(formatStageTooltip("data", 0, 2)).toBe("1. Data (2)");
    expect(formatStageTooltip("question", 1, 0)).toBe("2. Question (0)");
    expect(formatStageTooltip("design", 2, null)).toBe("3. Design");
  });
});
