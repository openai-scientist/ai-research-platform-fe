import { describe, expect, it } from "vitest";

import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { ProjectRole, ProjectStatus } from "@/types/enums";

import type { InboxItem } from "../workspaces/_components/data-studio/use-project-inbox";
import { toProjectOverview, type WaitingRun, waitingRuns } from "./manager-dashboard-data";

const nobody = new Map<string, WaitingRun>();
const waits = (id: string, run: Partial<WaitingRun> = {}) =>
  new Map<string, WaitingRun>([[id, { label: "Waiting for you", mine: true, ...run }]]);

const project: ProjectItem = {
  id: "demo",
  name: "Demo Research Project",
  description: "Real description",
  domain: null,
  objective: null,
  tags: [],
  status: ProjectStatus.Draft,
  owner_user_id: "pm",
  my_role: ProjectRole.ProjectManager,
  created_at: "2026-10-03T10:00:00Z",
  updated_at: "2026-10-03T10:00:00Z",
};

function stageRun(
  id: string,
  kind: string,
  status: string,
  startedAt: string,
  extra: Partial<StageRun> = {},
): StageRun {
  return {
    id,
    workspace_id: `ws-${kind}`,
    workspace: { id: `ws-${kind}`, kind, name: null },
    number: 1,
    title: `Title ${id}`,
    status,
    started_at: startedAt,
    ...extra,
  };
}

describe("the runs that wait for a person", () => {
  const runs = [stageRun("r", "question", "running", "2026-12-01T08:00:00Z", { started_by: "linh" })];
  const item = (fields: Partial<InboxItem>) =>
    ({ id: "x", kind: "decision", runId: "r", state: "open", mine: false, ...fields }) as InboxItem;
  const nameOf = (id: string | null | undefined) => (id === "linh" ? "Linh" : null);
  const label = (...items: InboxItem[]) => waitingRuns(items, runs, nameOf).get("r")?.label;

  it("says whose turn it is", () => {
    expect(label(item({ mine: true }))).toBe("Waiting for you");
    expect(label(item({ stopped: true }))).toBe("Waiting for Linh");
    expect(label(item({ statusLabel: "Ready to finish", mine: true }))).toBe("Ready to finish");
    expect(waitingRuns([item({})], runs, () => null).get("r")?.label).toBe("Waiting");
  });

  it("names the Project Manager for a design to approve, and the member for a returned one", () => {
    const design = { kind: "design", state: "pending" } as const;
    const approve = item({ ...design, statusLabel: "Waiting for Project Manager" });
    expect(label(approve)).toBe("Waiting for Project Manager");
    expect(label({ ...approve, mine: true })).toBe("Waiting for you");
    expect(label(item({ ...design, statusLabel: "Returned" }))).toBe("Waiting for Linh");
    expect(label(item({ ...design, statusLabel: "Returned", mine: true }))).toBe("Returned");
  });

  it("puts what waits for the reader first, and leaves out assigned questions and handoffs", () => {
    expect(label(item({ mine: true }), item({}))).toBe("Waiting for you");
    expect(label(item({ id: "assigned:q", kind: "design", state: "pending" }))).toBeUndefined();
    expect(label(item({ kind: "approval", state: "pending" }))).toBeUndefined();
  });
});

describe("the overview of a project", () => {
  const data = stageRun("s1", "data", "completed", "2026-12-01T08:00:00Z", { purpose: "Prepare the orders" });
  const question = stageRun("s2", "question", "running", "2026-12-02T08:00:00Z", {
    number: 3,
    purpose: "Do late deliveries differ by state?",
  });
  const leadOf = (runs: StageRun[], waiting: ReadonlyMap<string, WaitingRun> = nobody) =>
    toProjectOverview(project, { runs, waiting }).lead;

  it("goes on with the run that works when nothing waits", () => {
    const { stages, lead, others } = toProjectOverview(project, { runs: [data, question], waiting: nobody });
    expect(stages.map((stage) => stage.kind)).toEqual(["data", "question", "design", "execution"]);
    expect(stages[0]).toMatchObject({ completed: 1, working: 0 });
    expect(stages[1]).toMatchObject({ completed: 0, working: 1 });
    expect(lead).toMatchObject({
      tone: "muted",
      state: "Running",
      source: "Hypothesis #003",
      about: "Do late deliveries differ by state?",
      action: "Follow the run",
      href: "/projects/demo/workspaces/ws-question?runId=s2",
    });
    expect(others).toEqual([]);
  });

  it("goes on with the run still open, not a newer one that was stopped", () => {
    const open = stageRun("s3", "design", "running", "2026-12-03T08:00:00Z", { purpose: "Open design" });
    const stopped = stageRun("s4", "design", "stopped", "2026-12-04T08:00:00Z", { number: 2 });
    const runs = [stopped, open, data];
    expect(leadOf(runs)).toMatchObject({ source: "Design #001", action: "Follow the run" });
    expect(leadOf(runs, waits("s3"))).toMatchObject({ tone: "amber", action: "Open the waiting design" });
    expect(leadOf(runs, waits("s3", { label: "Returned" })).action).toBe("Read why it was returned");
  });

  it.each([
    [{}, "Waiting for you", "Answer the agent"],
    [{ stopped: true }, "Waiting for you", "Continue the run"],
    [{ stopped: true, label: "Ready to finish" }, "Ready to finish", "Finish the run"],
  ])("asks the reader for what a run waits for: %j", (run, state, action) => {
    const { stages, lead, others } = toProjectOverview(project, { runs: [question], waiting: waits("s2", run) });
    expect(lead).toMatchObject({ tone: "amber", state, action, source: "Hypothesis #003" });
    expect(stages[1]).toMatchObject({ working: 0, waiting: 1 });
    expect(others).toEqual([]);
  });

  it("only opens a run that waits for another member", () => {
    const waiting = waits("s2", { label: "Waiting for Linh", mine: false });
    expect(leadOf([question], waiting)).toMatchObject({
      tone: "muted",
      state: "Waiting for Linh",
      action: "Open the run",
    });
  });

  it.each([
    ["data", "Ask a research question", "/projects/demo/hypothesis?new=1"],
    ["question", "Design the experiment", "/projects/demo/design"],
    ["design", "Run the experiment", "/projects/demo/execution"],
    ["execution", "Read the results", "/projects/demo/workspaces/ws-execution?runId=r"],
  ])("leads from a finished %s run to the stage after it", (kind, action, href) => {
    const run = stageRun("r", kind, "completed", "2026-12-01T08:00:00Z");
    expect(leadOf([run])).toMatchObject({ tone: "muted", state: "Next step", action, href });
  });

  it("starts the research of a project without runs", () => {
    const { lead, others } = toProjectOverview(project, { runs: [], waiting: nobody });
    expect(lead).toMatchObject({ action: "Start a research run", about: "Real description" });
    expect(others).toEqual([]);
  });

  it("leads a completed project to its report, not to a new run", () => {
    const done = { ...project, status: ProjectStatus.Completed };
    const { lead } = toProjectOverview(done, { runs: [data], waiting: nobody });
    expect(lead).toMatchObject({
      state: "Project completed",
      action: "Read the report",
      href: "/projects/demo/report",
    });
  });

  it("counts every run state once", () => {
    const states = ["completed", "failed", "stopped", "abandoned", "running", "running", "running"];
    const runs = states.map((status, index) => stageRun(`c${index}`, "data", status, `2026-12-01T0${index}:00:00Z`));
    const waiting = new Map([...waits("c5"), ...waits("c6", { stopped: true })]);
    expect(toProjectOverview(project, { runs, waiting }).stages[0]).toEqual({
      kind: "data",
      completed: 1,
      working: 1,
      waiting: 2,
      failed: 1,
      ended: 2,
    });
  });

  it("puts the newest run first when it failed, and no older one", () => {
    const failed = (id: string, day: string) =>
      stageRun(id, "data", "failed", `2026-12-0${day}T08:00:00Z`, { reason: "Out of memory" });
    const { lead, others } = toProjectOverview(project, {
      runs: [failed("f2", "2"), failed("f1", "1")],
      waiting: nobody,
    });
    expect(lead).toMatchObject({ id: "f2", tone: "rose", about: "Out of memory", action: "Check why it failed" });
    expect(others).toEqual([]);
  });
});

describe("what else waits in the project", () => {
  const run = stageRun("d", "data", "completed", "2026-12-01T08:00:00Z");
  const handoff = (fields: Partial<InboxItem> = {}) =>
    ({
      id: "approval:l",
      kind: "approval",
      linkId: "l",
      runId: "d",
      runTag: "#001",
      workspaceName: "Data preparation",
      workspaceKind: "data",
      targetWorkspaceName: "Hypothesis",
      title: "Approve the handoff to Hypothesis",
      detail: "Late deliveries",
      statusLabel: "Waiting for you",
      state: "pending",
      href: "/handoffs",
      mine: true,
      ...fields,
    }) as InboxItem;
  const shown = (...inbox: InboxItem[]) => toProjectOverview(project, { runs: [run], waiting: nobody, inbox });

  it("asks the reader to approve a handoff", () => {
    const { lead, others } = shown(handoff());
    expect(lead).toMatchObject({
      tone: "amber",
      source: "Data #001",
      about: "Late deliveries",
      action: "Approve the handoff to Hypothesis",
      href: "/handoffs",
    });
    expect(others).toEqual([]);
  });

  it("tells the others who it waits for, once", () => {
    const { lead, others } = shown(handoff({ mine: false, statusLabel: "Waiting for Project Manager" }));
    expect(lead).toMatchObject({ tone: "muted", state: "Waiting for Project Manager", action: "Open" });
    expect(others).toEqual([]);
  });

  it("offers the handoff of a finished run without listing it as waiting", () => {
    const { lead, others } = shown(handoff({ linkId: undefined, title: "reaction_time v1" }));
    expect(lead).toMatchObject({ state: "Next step", action: "Hand off to Hypothesis" });
    expect(others).toEqual([]);
  });

  it("moves on once it is accepted", () => {
    expect(shown(handoff({ state: "approved" })).lead.action).toBe("Ask a research question");
  });

  it("puts the reader's own first, then the failed run, then what waits for others", () => {
    const failed = stageRun("f", "execution", "failed", "2026-12-05T08:00:00Z");
    const inbox = [
      handoff({ id: "a", mine: false }),
      handoff({ id: "t", kind: "tokens", linkId: undefined, workspaceKind: "other", workspaceName: "Spending" }),
      handoff({ id: "design:x", kind: "design", runId: "f" }),
      handoff({ id: "assigned:q", kind: "design", runId: "f", mine: false }),
      handoff({ id: "old", kind: "tokens", state: "approved" }),
    ];
    const { lead, others } = toProjectOverview(project, { runs: [failed, run], waiting: nobody, inbox });
    expect(lead).toMatchObject({ id: "t", source: "Spending #001" });
    // the submitted design is told by its run
    expect(others.map((step) => step.id)).toEqual(["f", "a", "assigned:q"]);
  });
});
