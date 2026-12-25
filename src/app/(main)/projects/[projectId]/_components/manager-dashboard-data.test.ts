import { describe, expect, it } from "vitest";

import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { ProjectRole, ProjectStatus, RunStatus } from "@/types/enums";

import { toManagerDashboard } from "./manager-dashboard-data";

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
    const result = toManagerDashboard(project, { runs: [data, question], waitingRunIds: new Set() });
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
    const stages = { runs: [stopped, open, data], waitingRunIds: new Set<string>() };
    const result = toManagerDashboard(project, stages);
    expect(result.run).toMatchObject({
      id: "Design #001",
      status: RunStatus.Running,
      href: "/projects/demo/workspaces/ws-design?runId=s3",
    });
    expect(result.nextMove).toBe("Follow the run");
    expect(result.recentExperiments.map((item) => item.id)).toEqual(["s4", "s3", "s1"]);
    const waiting = toManagerDashboard(project, { ...stages, waitingRunIds: new Set(["s3"]) });
    expect(waiting.nextMove).toBe("Open the waiting design");
  });

  it("calls an open Execution run what the other screens call it, and opens the run itself", () => {
    const run = stageRun("s5", "execution", "running", "2026-12-05T08:00:00Z");
    const of = (label: string) =>
      toManagerDashboard(project, {
        runs: [run],
        waitingRunIds: new Set(["s5"]),
        statusLabels: new Map([["s5", label]]),
      });
    const ready = of("Ready to finish");
    expect(ready.run).toMatchObject({ statusLabel: "Ready to finish", status: RunStatus.AwaitingReview });
    expect(ready.run.href).toContain("runId=s5");
    expect(ready.nextMove).toBe("Finish the run");
    expect(ready.recentExperiments[0].state).toBe("Ready to finish");
    expect(ready.warnings[0].title).toBe("Ready to finish");
    expect(of("Waiting for you").nextMove).toBe("Continue the run");
  });

  it("asks for the answer a run waits for", () => {
    const result = toManagerDashboard(project, { runs: [question], waitingRunIds: new Set(["s2"]) });
    expect(result.experimentStats).toMatchObject({ running: 0, needsReview: 1 });
    expect(result.nextMove).toBe("Answer the agent");
    expect(result.warnings[0]).toMatchObject({ title: "Decision needed", source: "Hypothesis #003" });
  });

  it("calls an open run whose agent stopped paused, and asks to continue it", () => {
    const result = toManagerDashboard(project, {
      runs: [question],
      waitingRunIds: new Set(),
      pausedRunIds: new Set(["s2"]),
    });
    expect(result.experimentStats).toMatchObject({ running: 0, paused: 1 });
    expect(result.nextMove).toBe("Continue the run");
    expect(result.warnings[0]).toMatchObject({ title: "Run paused", source: "Hypothesis #003" });
  });

  it("leads from a finished Data run to Hypothesis, and calls its purpose a goal", () => {
    const result = toManagerDashboard(project, { runs: [data], waitingRunIds: new Set() });
    expect(result.questionLabel).toBe("Goal");
    expect(result.nextMoveHref).toBe("/projects/demo/hypothesis");
  });

  it.each(["design", "question", "execution"])("names no dataset for a %s run that has none", (kind) => {
    const stageRun = { ...data, workspace: { ...data.workspace, kind }, datasets: [] };
    const result = toManagerDashboard(project, { runs: [stageRun], waitingRunIds: new Set() });
    expect(result.datasetVersion).toBeNull();
  });

  it("shows no sample insights for a project without runs", () => {
    const result = toManagerDashboard(project, { runs: [], waitingRunIds: new Set() });
    expect(result.sampleInsights).toBeUndefined();
    expect(result.experimentStats.total).toBe(0);
    expect(result.researchQuestion).toBe("No research problem yet.");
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
      waitingRunIds: new Set(["c5"]),
      pausedRunIds: new Set(["c6"]),
    });
    expect(result.experimentStats).toEqual({
      total: 7,
      completed: 1,
      running: 1,
      failed: 1,
      needsReview: 1,
      paused: 1,
      stopped: 2,
    });
    const [week] = result.experimentActivity;
    expect(week).toMatchObject({ completed: 1, running: 1, failed: 1, needsReview: 1, paused: 1, stopped: 2 });
  });

  it("warns about the newest run only when it failed", () => {
    const failed = (id: string, day: string) =>
      stageRun(id, "data", "failed", `2026-12-0${day}T08:00:00Z`, { reason: "Out of memory" });
    const result = toManagerDashboard(project, {
      runs: [failed("f2", "2"), failed("f1", "1")],
      waitingRunIds: new Set(),
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      title: "Latest run failed",
      severity: "Blocking",
      detail: "Out of memory",
    });
  });
});
