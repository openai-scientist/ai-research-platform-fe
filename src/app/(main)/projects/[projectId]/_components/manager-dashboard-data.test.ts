import { describe, expect, it } from "vitest";

import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { RunItem } from "@/lib/api/services/fetch-runs";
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

function run(id: string, status: RunStatus, extra: Partial<RunItem> = {}): RunItem {
  return {
    id,
    project_id: "demo",
    dataset_id: null,
    dataset_version_id: null,
    dataset_version_number: null,
    created_by_user_id: "pm",
    status,
    auto_review: false,
    budget_usd: "0",
    cost_usd: "0",
    failure_message: null,
    created_at: "2026-11-24T10:00:00Z",
    started_at: null,
    finished_at: null,
    updated_at: "2026-11-24T10:00:00Z",
    ...extra,
  };
}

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
  const none = { runs: [], dataset: null };

  it("counts, lists and opens the runs of the stages, newest first", () => {
    const result = toManagerDashboard(project, none, { runs: [data, question], waitingRunIds: new Set() });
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
    const result = toManagerDashboard(project, none, stages);
    expect(result.run).toMatchObject({ id: "Design #001", status: RunStatus.Running, href: "/projects/demo/design" });
    expect(result.nextMove).toBe("Follow the run");
    expect(result.recentExperiments.map((item) => item.id)).toEqual(["s4", "s3", "s1"]);
    const waiting = toManagerDashboard(project, none, { ...stages, waitingRunIds: new Set(["s3"]) });
    expect(waiting.nextMove).toBe("Open the waiting design");
  });

  it("asks for the answer a run waits for", () => {
    const result = toManagerDashboard(project, none, { runs: [question], waitingRunIds: new Set(["s2"]) });
    expect(result.experimentStats).toMatchObject({ running: 0, needsReview: 1 });
    expect(result.nextMove).toBe("Answer the agent");
    expect(result.warnings[0]).toMatchObject({ title: "Decision needed", source: "Hypothesis #003" });
  });

  it("calls an open run whose agent stopped paused, and asks to continue it", () => {
    const result = toManagerDashboard(project, none, {
      runs: [question],
      waitingRunIds: new Set(),
      pausedRunIds: new Set(["s2"]),
    });
    expect(result.experimentStats).toMatchObject({ running: 0, paused: 1 });
    expect(result.nextMove).toBe("Continue the run");
    expect(result.warnings[0]).toMatchObject({ title: "Run paused", source: "Hypothesis #003" });
  });

  it("leads from a finished Data run to Hypothesis, and calls its purpose a goal", () => {
    const result = toManagerDashboard(project, none, { runs: [data], waitingRunIds: new Set() });
    expect(result.questionLabel).toBe("Goal");
    expect(result.nextMoveHref).toBe("/projects/demo/hypothesis");
  });

  it.each(["design", "question", "execution"])("names no dataset for a %s run that has none", (kind) => {
    const stageRun = { ...data, workspace: { ...data.workspace, kind }, datasets: [] };
    const result = toManagerDashboard(
      project,
      { runs: [], dataset: null },
      { runs: [stageRun], waitingRunIds: new Set() },
    );
    expect(result.datasetVersion).toBeNull();
  });

  it("orders stage runs and research flow runs together", () => {
    const older = run("r1", RunStatus.Completed);
    const result = toManagerDashboard(
      project,
      { runs: [older], dataset: null },
      { runs: [data], waitingRunIds: new Set() },
    );
    expect(result.recentExperiments.map((item) => item.id)).toEqual(["s1", "r1"]);
    expect(result.runsHref).toBe("/projects/demo/dataset");
  });
});

describe("manager dashboard from backend data", () => {
  it("shows no sample insights for a project without runs", () => {
    const result = toManagerDashboard(project, { runs: [], dataset: null });
    expect(result.sampleInsights).toBeUndefined();
    expect(result.experimentStats.total).toBe(0);
    expect(result.researchQuestion).toBe("No research problem yet.");
    expect(result.datasetVersion).toBe("No dataset selected");
    expect(result.latestRunBudget).toBeNull();
    expect(result.warnings).toEqual([]);
    expect(result.outcomes).toEqual({ finding: 0, negative: 0, inconclusive: 0 });
    expect(result.objective).toBe("Real description");
  });

  it("counts every run state so the parts add up to the total", () => {
    const runs = [
      run("a1", RunStatus.Paused),
      run("a2", RunStatus.Stopped),
      run("a3", RunStatus.Stopped),
      run("a4", RunStatus.Failed),
      run("a5", RunStatus.Completed),
      run("a6", RunStatus.Running),
      run("a7", RunStatus.AwaitingReview),
    ];
    const { experimentStats: s } = toManagerDashboard(project, { runs, dataset: null });
    expect(s.total).toBe(7);
    expect(s.completed + s.running + s.failed + s.needsReview + (s.paused ?? 0) + (s.stopped ?? 0)).toBe(7);
    expect(s.paused).toBe(1);
    expect(s.stopped).toBe(2);
  });

  it("lists paused and awaiting-review runs, and the newest run only when it failed", () => {
    const failedFirst = [
      run("b1", RunStatus.Failed, { failure_message: "Out of memory" }),
      run("b2", RunStatus.Failed),
    ];
    const first = toManagerDashboard(project, { runs: failedFirst, dataset: null });
    expect(first.warnings).toHaveLength(1);
    expect(first.warnings[0]).toMatchObject({
      title: "Latest run failed",
      severity: "Blocking",
      detail: "Out of memory",
    });

    const open = [run("c1", RunStatus.Completed), run("c2", RunStatus.Paused), run("c3", RunStatus.AwaitingReview)];
    const second = toManagerDashboard(project, { runs: open, dataset: null });
    expect(second.warnings.map((item) => item.title)).toEqual(["Run paused", "Run awaiting review"]);
    expect(second.warnings[0].href).toContain("run=c2");
  });

  it("says what to do next from the newest run's state", () => {
    const next = (status: RunStatus) =>
      toManagerDashboard(project, { runs: [run("d1", status)], dataset: null }).nextMove;
    expect(next(RunStatus.Paused)).toBe("Resume the run");
    expect(next(RunStatus.AwaitingReview)).toBe("Review the pending frame");
    expect(next(RunStatus.Completed)).toBe("Read the results");
    expect(next(RunStatus.Stopped)).toBe("Start a new run");
  });

  it("names recent runs by their question and opens them", () => {
    const asked = run("f1f1f1f1-aaaa", RunStatus.Completed, { title: "Does retrieval practice help?" });
    const bare = run("f2f2f2f2-bbbb", RunStatus.Stopped);
    const result = toManagerDashboard(project, { runs: [asked, bare], dataset: null });
    expect(result.recentExperiments[0]).toMatchObject({ title: "Does retrieval practice help?" });
    expect(result.recentExperiments[0].href).toContain("run=f1f1f1f1-aaaa");
    expect(result.recentExperiments[1].title).toBe("Research run #1");
  });

  it("puts every run state in the weekly activity, so it matches the experiment total", () => {
    const runs = [
      run("g1", RunStatus.Completed),
      run("g2", RunStatus.Running),
      run("g3", RunStatus.Queued),
      run("g4", RunStatus.Paused),
      run("g5", RunStatus.Stopped),
      run("g6", RunStatus.Failed),
      run("g7", RunStatus.AwaitingReview),
    ];
    const [week] = toManagerDashboard(project, { runs, dataset: null }).experimentActivity;
    const sum =
      week.completed + (week.running ?? 0) + week.needsReview + (week.paused ?? 0) + (week.stopped ?? 0) + week.failed;
    expect(week.running).toBe(2);
    expect(sum).toBe(7);
  });

  it("reads a pipeline run's budget in tokens, not dollars", () => {
    const pipeline = run("e1", RunStatus.Running, { token_budget: 30_000_000, tokens_used: 12_000_000 });
    const result = toManagerDashboard(project, { runs: [pipeline], dataset: null });
    expect(result.latestRunBudget).toEqual({ used: 12_000_000, limit: 30_000_000, unit: "tokens" });
  });
});
