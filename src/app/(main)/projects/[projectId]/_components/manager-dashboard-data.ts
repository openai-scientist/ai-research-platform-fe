import type { ManagerResearchData } from "@/lib/api/services/fetch-manager";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { type RunItem, runTitle } from "@/lib/api/services/fetch-runs";
import { researchRunUrl } from "@/lib/research-workspace";
import { RunStatus } from "@/types/enums";

import type { ProjectDashboard } from "./project-dashboard-data";

const MAX_ATTENTION_ITEMS = 5;

/** What to do next, from where the newest run stands. */
function nextMove(status: RunStatus | undefined) {
  switch (status) {
    case RunStatus.Paused:
      return "Resume the run";
    case RunStatus.AwaitingReview:
      return "Review the pending frame";
    case RunStatus.Queued:
    case RunStatus.Running:
      return "Follow the run";
    case RunStatus.Failed:
    case RunStatus.BudgetExceeded:
      return "Check why it stopped";
    case RunStatus.Completed:
      return "Read the results";
    case RunStatus.Stopped:
      return "Start a new run";
    default:
      return "Open experiments";
  }
}

/** `data_ready` → "Data ready". */
function humanize(key: string) {
  const text = key.replaceAll(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Runs someone should look at: paused or waiting for a review, and the newest run when it failed. */
function attentionItems(projectId: string, runs: RunItem[]): ProjectDashboard["warnings"] {
  const items: ProjectDashboard["warnings"] = [];
  runs.forEach((run, index) => {
    const href = researchRunUrl(projectId, run.id);
    const source = `Run ${run.id.slice(0, 8)}`;
    const detail = run.failure_message ?? runTitle(run) ?? "";
    if (run.status === RunStatus.Paused) {
      items.push({ title: "Run paused", source, detail, severity: "Warning", section: "experiments", href });
    } else if (run.status === RunStatus.AwaitingReview) {
      items.push({ title: "Run awaiting review", source, detail, severity: "Info", section: "experiments", href });
    } else if (index === 0 && (run.status === RunStatus.Failed || run.status === RunStatus.BudgetExceeded)) {
      const title = run.status === RunStatus.Failed ? "Latest run failed" : "Latest run is over budget";
      items.push({ title, source, detail, severity: "Blocking", section: "experiments", href });
    }
  });
  return items.slice(0, MAX_ATTENTION_ITEMS);
}

/** The newest run's budget, in tokens for a pipeline run and in dollars for an older one. */
function latestRunBudget(run: RunItem | undefined): ProjectDashboard["latestRunBudget"] {
  if (!run) return null;
  if (run.token_budget) return { used: run.tokens_used ?? 0, limit: run.token_budget, unit: "tokens" };
  const limit = Number(run.budget_usd);
  return limit > 0 ? { used: Number(run.cost_usd), limit, unit: "usd" } : null;
}

export function toManagerDashboard(project: ProjectItem, data: ManagerResearchData): ProjectDashboard {
  const { runs, dataset } = data;
  const latest = runs[0];
  const count = (...states: RunStatus[]) => runs.filter((run) => states.includes(run.status)).length;
  const activity = new Map<string, Required<ProjectDashboard["experimentActivity"][number]>>();
  for (const run of runs) {
    const date = new Date(run.created_at);
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    const week = date.toISOString().slice(0, 10);
    const bucket = activity.get(week) ?? {
      week,
      completed: 0,
      failed: 0,
      needsReview: 0,
      running: 0,
      paused: 0,
      stopped: 0,
    };
    if (run.status === RunStatus.Completed) bucket.completed++;
    if (run.status === RunStatus.Queued || run.status === RunStatus.Running) bucket.running++;
    if (run.status === RunStatus.Paused) bucket.paused++;
    if (run.status === RunStatus.Stopped) bucket.stopped++;
    if ([RunStatus.Failed, RunStatus.BudgetExceeded].includes(run.status)) bucket.failed++;
    if (run.status === RunStatus.AwaitingReview) bucket.needsReview++;
    activity.set(week, bucket);
  }
  return {
    live: true,
    objective: project.objective ?? project.description ?? "No objective provided.",
    datasetVersion:
      latest && dataset
        ? latest.dataset_version_number !== null
          ? `${dataset.name} v${latest.dataset_version_number}`
          : dataset.name
        : "No dataset selected",
    researchQuestion: (latest && runTitle(latest)) ?? "No research problem yet.",
    activeHypothesis: {
      id: "",
      statement: "Hypothesis details are not available yet.",
      status: "Unverified",
      origin: "",
    },
    runPhase: "Intake",
    run: {
      id: latest ? `Run ${latest.id.slice(0, 8)}` : "No runs yet",
      startedAt: latest?.started_at ?? latest?.created_at ?? "",
      status: latest?.status ?? null,
      stage: latest?.current_stage?.stage_key ? humanize(latest.current_stage.stage_key) : null,
      href: latest ? researchRunUrl(project.id, latest.id) : undefined,
    },
    candidateHypotheses: { total: 0, selected: 0 },
    nextMove: nextMove(latest?.status),
    nextMoveHref:
      !latest || latest.status === RunStatus.Stopped
        ? `/projects/${project.id}/experiments`
        : researchRunUrl(project.id, latest.id),
    experimentStats: {
      total: runs.length,
      completed: count(RunStatus.Completed),
      running: count(RunStatus.Queued, RunStatus.Running),
      failed: count(RunStatus.Failed, RunStatus.BudgetExceeded),
      needsReview: count(RunStatus.AwaitingReview),
      paused: count(RunStatus.Paused),
      stopped: count(RunStatus.Stopped),
    },
    experimentActivity: [...activity.values()].sort((a, b) => a.week.localeCompare(b.week)).slice(-6),
    outcomes: { finding: 0, negative: 0, inconclusive: 0 },
    latestRunBudget: latestRunBudget(latest),
    budgets: {
      exploration: { used: 0, limit: 0 },
      looks: { used: 0, limit: 0 },
      resources: {
        // Convert decimal strings only for chart presentation; no monetary aggregation.
        used: Number(latest?.cost_usd ?? 0),
        limit: Number(latest?.budget_usd ?? 0),
        projected: Number(latest?.cost_usd ?? 0),
        burn: [],
      },
    },
    recentExperiments: runs.slice(0, 3).map((run) => ({
      id: run.id,
      // The question the run answers; the short id only when it has none.
      title: runTitle(run) ?? `Run ${run.id.slice(0, 8)}`,
      method: "",
      state: run.status.replaceAll("_", " "),
      updatedAt: new Date(run.updated_at).toLocaleDateString("en-US"),
      href: researchRunUrl(project.id, run.id),
    })),
    warnings: attentionItems(project.id, runs),
    report: {
      status: "Not started",
      detail: "Report progress is not available yet.",
      sectionsDone: 0,
      sectionsTotal: 0,
    },
  };
}
