import { describe, expect, it } from "vitest";

import type { StageRun } from "@/lib/api/services/stage-runs";

import type { InboxItem } from "../workspaces/_components/data-studio/use-project-inbox";
import { openWork } from "./open-work-model";

const run = (id: string, kind: string, status: string) =>
  ({ id, number: 3, title: "Hours", status, workspace: { id: "w", kind, name: null, primary: true } }) as StageRun;
const item = (fields: Partial<InboxItem>) =>
  ({
    id: "approval:1",
    kind: "approval",
    state: "pending",
    title: "Review",
    detail: "Data → Hypothesis",
    ...fields,
  }) as InboxItem;

describe("the open work of a project", () => {
  it("lists the open runs of the stages, whoever started them", () => {
    const rows = openWork(
      { id: "p", slug: "study" },
      [run("a", "question", "running"), run("b", "design", "completed"), run("c", "explore", "running")],
      [],
    );
    expect(rows).toEqual([
      {
        id: "a",
        label: "Hypothesis #003 is not finished",
        title: "Hours",
        href: "/projects/study/hypothesis/runs/003",
      },
    ]);
  });

  it("lists the requests still waiting, not the suggestions and what is settled", () => {
    const rows = openWork(
      { id: "p" },
      [],
      [
        item({}),
        item({ id: "handoff-run:9" }),
        item({ id: "approval:2", state: "approved" }),
        item({ id: "decision:3", kind: "decision", state: "open" }),
        item({ id: "design:4", kind: "design", detail: "Plan A" }),
        item({ id: "design:5", kind: "design", detail: "Plan B", statusLabel: "Returned" }),
        item({ id: "assigned:6", kind: "design", detail: "Does sleep help?" }),
      ],
    );
    expect(rows.map((row) => [row.label, row.title])).toEqual([
      ["A handoff waits for an answer", "Data → Hypothesis"],
      ["A design waits for approval", "Plan A"],
      ["A returned design waits for changes", "Plan B"],
      ["An assigned question waits for a design", "Does sleep help?"],
    ]);
  });
});
