import { describe, expect, it } from "vitest";

import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { RunItem } from "@/lib/api/services/fetch-runs";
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
    expect(result.recentExperiments[1].title).toBe("Run f2f2f2f2");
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
