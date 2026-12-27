import { describe, expect, it } from "vitest";

import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { ProjectRole, ProjectStatus, RunStatus } from "@/types/enums";

import type { InboxItem } from "../workspaces/_components/data-studio/use-project-inbox";
import { toManagerDashboard, type WaitingRun, waitingRuns } from "./manager-dashboard-data";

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

describe("manager dashboard with stage runs", () => {
  const data = stageRun("s1", "data", "completed", "2026-12-01T08:00:00Z", { purpose: "Prepare the orders" });
  const question = stageRun("s2", "question", "running", "2026-12-02T08:00:00Z", {
    number: 3,
    purpose: "Do late deliveries differ by state?",
    datasets: [
      { dataset_id: "d", dataset_name: "Orders", version_id: "v", number: 2, kind: "table", rows: 1, role: "linked" },
    ],
  });

  it("counts, lists and opens the runs of the stages, newest first", () => {
    const result = toManagerDashboard(project, { runs: [data, question], waiting: nobody });
    expect(result.experimentStats).toMatchObject({ total: 2, completed: 1, running: 1 });
    expect(result.run).toMatchObject({ id: "Hypothesis #003", stage: "Hypothesis", status: RunStatus.Running });
    expect(result.run.href).toBe("/projects/demo/workspaces/ws-question?runId=s2");
    expect(result.researchQuestion).toBe("Do late deliveries differ by state?");
    expect(result.datasetVersion).toBe("Orders v2");
    expect(result.recentExperiments.map((item) => item.id)).toEqual(["s2", "s1"]);
    expect(result.warnings).toEqual([]);
  });

  it("shows the run still open, not a newer one that was stopped", () => {
    const open = stageRun("s3", "design", "running", "2026-12-03T08:00:00Z", { purpose: "Open design" });
    const stopped = stageRun("s4", "design", "stopped", "2026-12-04T08:00:00Z", { number: 2 });
    const stages = { runs: [stopped, open, data], waiting: nobody };
    const result = toManagerDashboard(project, stages);
    expect(result.run).toMatchObject({
      id: "Design #001",
      status: RunStatus.Running,
      href: "/projects/demo/workspaces/ws-design?runId=s3",
    });
    expect(result.nextMove).toBe("Follow the run");
    expect(result.recentExperiments.map((item) => item.id)).toEqual(["s4", "s3", "s1"]);
    const waiting = toManagerDashboard(project, { ...stages, waiting: waits("s3") });
    expect(waiting.nextMove).toBe("Open the waiting design");
    const returned = toManagerDashboard(project, { ...stages, waiting: waits("s3", { label: "Returned" }) });
    expect(returned.nextMove).toBe("Read why it was returned");
  });

  it("calls an open Execution run what the other screens call it, and opens the run itself", () => {
    const run = stageRun("s5", "execution", "running", "2026-12-05T08:00:00Z");
    const of = (label: string) =>
      toManagerDashboard(project, { runs: [run], waiting: waits("s5", { label, stopped: true }) });
    const ready = of("Ready to finish");
    expect(ready.run).toMatchObject({ statusLabel: "Ready to finish", status: RunStatus.AwaitingReview });
    expect(ready.run.href).toContain("runId=s5");
    expect(ready.nextMove).toBe("Finish the run");
    expect(ready.recentExperiments[0].state).toBe("Ready to finish");
    expect(ready.warnings[0].title).toBe("Ready to finish");
    expect(of("Waiting for you").nextMove).toBe("Continue the run");
  });

  it("asks for the answer a run waits for", () => {
    const result = toManagerDashboard(project, { runs: [question], waiting: waits("s2") });
    expect(result.experimentStats).toMatchObject({ running: 0, needsReview: 1 });
    expect(result.nextMove).toBe("Answer the agent");
    expect(result.warnings[0]).toMatchObject({
      title: "Waiting for you",
      source: "Hypothesis #003",
      severity: "Warning",
    });
  });

  it("counts a run whose agent stopped as waiting too, and asks to continue it", () => {
    const result = toManagerDashboard(project, { runs: [question], waiting: waits("s2", { stopped: true }) });
    expect(result.experimentStats).toMatchObject({ running: 0, needsReview: 1 });
    expect(result.nextMove).toBe("Continue the run");
    expect(result.warnings[0]).toMatchObject({ title: "Waiting for you", source: "Hypothesis #003" });
  });

  it("does not call another member's waiting run on track, and only opens it", () => {
    const waiting = waits("s2", { label: "Waiting for Linh", mine: false });
    const result = toManagerDashboard(project, { runs: [question], waiting });
    expect(result.experimentStats).toMatchObject({ running: 0, needsReview: 1 });
    expect(result.nextMove).toBe("Open the run");
    expect(result.warnings[0]).toMatchObject({ title: "Waiting for Linh", severity: "Info" });
    expect(result.recentExperiments[0]).toMatchObject({ state: "Waiting for Linh", waits: true });
  });

  it("leads from a finished Data run to Hypothesis, and calls its purpose a goal", () => {
    const result = toManagerDashboard(project, { runs: [data], waiting: nobody });
    expect(result.questionLabel).toBe("Goal");
    expect(result.nextMoveHref).toBe("/projects/demo/hypothesis");
  });

  it.each(["design", "question", "execution"])("names no dataset for a %s run that has none", (kind) => {
    const stageRun = { ...data, workspace: { ...data.workspace, kind }, datasets: [] };
    const result = toManagerDashboard(project, { runs: [stageRun], waiting: nobody });
    expect(result.datasetVersion).toBeNull();
  });

  it("shows no sample insights for a project without runs", () => {
    const result = toManagerDashboard(project, { runs: [], waiting: nobody });
    expect(result.sampleInsights).toBeUndefined();
    expect(result.experimentStats.total).toBe(0);
    expect(result.researchQuestion).toBe("No question chosen yet.");
    expect(result.datasetVersion).toBe("No dataset selected");
    expect(result.nextMove).toBe("Start a research run");
    expect(result.runsHref).toBe("/projects/demo/hypothesis");
    expect(result.warnings).toEqual([]);
    expect(result.outcomes).toEqual({ finding: 0, negative: 0, inconclusive: 0 });
    expect(result.objective).toBe("Real description");
  });

  it("counts every run state once, in the total and in the week", () => {
    const states = ["completed", "failed", "stopped", "abandoned", "running", "running", "running"];
    const runs = states.map((status, index) => stageRun(`c${index}`, "data", status, `2026-12-01T0${index}:00:00Z`));
    const result = toManagerDashboard(project, {
      runs,
      waiting: new Map([...waits("c5"), ...waits("c6", { stopped: true })]),
    });
    expect(result.experimentStats).toEqual({
      total: 7,
      completed: 1,
      running: 1,
      failed: 1,
      needsReview: 2,
      stopped: 2,
    });
    const [week] = result.experimentActivity;
    expect(week).toMatchObject({ completed: 1, running: 1, failed: 1, needsReview: 2, stopped: 2 });
  });

  it("warns about the newest run only when it failed", () => {
    const failed = (id: string, day: string) =>
      stageRun(id, "data", "failed", `2026-12-0${day}T08:00:00Z`, { reason: "Out of memory" });
    const result = toManagerDashboard(project, {
      runs: [failed("f2", "2"), failed("f1", "1")],
      waiting: nobody,
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      title: "Latest run failed",
      severity: "Blocking",
      detail: "Out of memory",
    });
  });
});

describe("handoffs on the overview", () => {
  const run = stageRun("d", "data", "completed", "2026-12-01T08:00:00Z");
  const handoff = (fields: Partial<InboxItem>) =>
    ({
      id: "approval:l",
      kind: "approval",
      linkId: "l",
      runId: "d",
      runTag: "#001",
      workspaceName: "Data preparation",
      targetWorkspaceName: "Hypothesis",
      title: "Approve the handoff to Hypothesis",
      statusLabel: "Waiting for you",
      state: "pending",
      href: "/handoffs",
      mine: true,
      ...fields,
    }) as InboxItem;
  const shown = (...inbox: InboxItem[]) => toManagerDashboard(project, { runs: [run], waiting: nobody, inbox });

  it("asks the reader to approve it", () => {
    const result = shown(handoff({}));
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({ title: "Waiting for you", severity: "Warning", href: "/handoffs" });
    expect(result.nextMove).toBe("Approve the handoff to Hypothesis");
  });

  it("tells the others who it waits for", () => {
    const result = shown(handoff({ mine: false, statusLabel: "Waiting for Project Manager" }));
    expect(result.warnings[0].severity).toBe("Info");
    expect(result.nextMove).toBe("Waiting for Project Manager");
  });

  it("offers the handoff of a finished run without counting it as a problem", () => {
    const result = shown(handoff({ linkId: undefined, title: "reaction_time v1" }));
    expect(result.warnings).toHaveLength(0);
    expect(result.nextMove).toBe("Hand off to Hypothesis");
  });

  it("moves on once it is accepted", () => {
    expect(shown(handoff({ state: "approved" })).nextMove).toBe("Ask a research question");
  });
});
