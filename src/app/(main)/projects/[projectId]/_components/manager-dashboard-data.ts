import type { ManagerResearchData } from "@/lib/api/services/fetch-manager";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { type RunItem, runTitle } from "@/lib/api/services/fetch-runs";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl, researchRunUrl, stageRunUrl, stageUrl, workspaceUrl } from "@/lib/projects/project-url";
import { RunStatus } from "@/types/enums";

import type { ProjectDashboard } from "./project-dashboard-data";

const MAX_ATTENTION_ITEMS = 5;

/** The runs of the stages (Data, Hypothesis, Design, Execution), which of them wait for an answer and which are paused. */
export interface StageResearch {
  runs: readonly StageRun[];
  waitingRunIds: ReadonlySet<string>;
  pausedRunIds?: ReadonlySet<string>;
}

/** A run of either kind, a research flow run or a stage run, as the overview counts and lists it. */
interface OverviewRun {
  id: string;
  /** "Hypothesis #003", or the label of a research flow run. */
  name: string;
  title: string | null;
  /** What the run asks or sets out to do. */
  question: string | null;
  status: RunStatus;
  createdAt: string;
  startedAt: string;
  updatedAt: string;
  detail: string;
  stage: string | null;
  datasetVersion: string | null;
  budget: ProjectDashboard["latestRunBudget"];
  href: string;
  /** The page that lists the runs of this kind. */
  listHref: string;
  /** Set for a stage run. */
  kind?: string;
}

const STAGE_NAMES: Record<string, string> = {
  data: "Data",
  question: "Hypothesis",
  design: "Design",
  execution: "Execution",
};

function stageStatus(run: StageRun, waiting: boolean, paused: boolean): RunStatus {
  switch (run.status) {
    case "completed":
      return RunStatus.Completed;
    case "failed":
      return RunStatus.Failed;
    case "stopped":
    case "abandoned":
      return RunStatus.Stopped;
    default:
      if (run.finished_at) return RunStatus.Stopped;
      if (waiting) return RunStatus.AwaitingReview;
      return paused ? RunStatus.Paused : RunStatus.Running;
  }
}

function fromStageRun(projectId: string, run: StageRun, waiting: boolean, paused: boolean): OverviewRun {
  const kind = run.workspace.kind ?? "data";
  const stage = STAGE_NAMES[kind] ?? run.workspace.name ?? "Research";
  const dataset = run.datasets?.find((item) => item.role === "primary") ?? run.datasets?.[0];
  const startedAt = run.started_at ?? "";
  const listHref = stageUrl(projectRefOf(projectId), kind);
  return {
    id: run.id,
    name: `${stage} #${String(run.number).padStart(3, "0")}`,
    title: run.title ? run.title : null,
    question: run.purpose ? run.purpose : run.title,
    status: stageStatus(run, waiting, paused),
    createdAt: startedAt,
    startedAt,
    updatedAt: run.finished_at ?? startedAt,
    detail: run.reason ? run.reason : run.title,
    stage,
    datasetVersion: dataset?.dataset_name ? `${dataset.dataset_name} v${dataset.number}` : null,
    budget: null,
    // Only Data and Hypothesis have a studio for one run; the others open on their stage.
    href: kind === "data" || kind === "question" ? stageRunUrl(projectRefOf(projectId), run) : listHref,
    listHref,
    kind,
  };
}

function fromResearchRun(projectId: string, run: RunItem, number: number, dataset: string | null): OverviewRun {
  const title = runTitle(run);
  return {
    id: run.id,
    name: run.label ?? `Run #${number}`,
    title: title ?? run.label ?? `Research run #${number}`,
    question: title,
    status: run.status,
    createdAt: run.created_at,
    startedAt: run.started_at ?? run.created_at,
    updatedAt: run.updated_at,
    detail: run.failure_message ?? title ?? "",
    stage: run.current_stage?.stage_key ? humanize(run.current_stage.stage_key) : null,
    datasetVersion:
      dataset && run.dataset_version_number !== null ? `${dataset} v${run.dataset_version_number}` : dataset,
    budget: latestRunBudget(run),
    href: researchRunUrl(projectRefOf(projectId), run.id),
    listHref: projectUrl(projectRefOf(projectId), "/experiments"),
  };
}

/** What to do after a stage run, and where: a finished stage leads to the one after it. */
function nextStageMove(projectId: string, run: OverviewRun): { label: string; href: string } {
  switch (run.status) {
    case RunStatus.AwaitingReview:
      return { label: run.kind === "design" ? "Open the waiting design" : "Answer the agent", href: run.href };
    case RunStatus.Paused:
      return { label: "Continue the run", href: run.href };
    case RunStatus.Failed:
      return { label: "Check why it stopped", href: run.href };
    case RunStatus.Stopped:
      return { label: "Start a new run", href: run.listHref };
    case RunStatus.Completed:
      if (run.kind === "data")
        return { label: "Ask a research question", href: stageUrl(projectRefOf(projectId), "question") };
      if (run.kind === "question")
        return { label: "Design the experiment", href: stageUrl(projectRefOf(projectId), "design") };
      return { label: "Read the results", href: run.href };
    default:
      return { label: "Follow the run", href: run.href };
  }
}

/** What to do next, from where the newest research flow run stands. */
function nextMove(status: RunStatus) {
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
  }
}

const OPEN_STATUSES: readonly RunStatus[] = [
  RunStatus.Queued,
  RunStatus.Running,
  RunStatus.AwaitingReview,
  RunStatus.Paused,
];

/** The run the project is on: the newest one still open, else the newest. `runs` is newest first. */
function currentRun(runs: readonly OverviewRun[]) {
  return runs.find((run) => OPEN_STATUSES.includes(run.status)) ?? runs.at(0);
}

/** `data_ready` → "Data ready". */
function humanize(key: string) {
  const text = key.replaceAll(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Runs someone should look at: paused or waiting for a person, and the newest run when it failed. */
function attentionItems(runs: readonly OverviewRun[]): ProjectDashboard["warnings"] {
  const items: ProjectDashboard["warnings"] = [];
  runs.forEach((run, index) => {
    const row = { source: run.name, detail: run.detail, section: "experiments", href: run.href } as const;
    if (run.status === RunStatus.Paused) {
      items.push({ ...row, title: "Run paused", severity: "Warning" });
    } else if (run.status === RunStatus.AwaitingReview) {
      items.push({ ...row, title: run.kind ? "Decision needed" : "Run awaiting review", severity: "Info" });
    } else if (index === 0 && (run.status === RunStatus.Failed || run.status === RunStatus.BudgetExceeded)) {
      const title = run.status === RunStatus.Failed ? "Latest run failed" : "Latest run is over budget";
      items.push({ ...row, title, severity: "Blocking" });
    }
  });
  return items.slice(0, MAX_ATTENTION_ITEMS);
}

/** The newest run's budget, in tokens for a pipeline run and in dollars for an older one. */
function latestRunBudget(run: RunItem): ProjectDashboard["latestRunBudget"] {
  if (run.token_budget) return { used: run.tokens_used ?? 0, limit: run.token_budget, unit: "tokens" };
  const limit = Number(run.budget_usd);
  return limit > 0 ? { used: Number(run.cost_usd), limit, unit: "usd" } : null;
}

export function toManagerDashboard(
  project: ProjectItem,
  data: ManagerResearchData,
  stages: StageResearch = { runs: [], waitingRunIds: new Set() },
): ProjectDashboard {
  // The dataset read with the research flow is that of its newest run.
  const runs = [
    ...data.runs.map((run, index) =>
      fromResearchRun(project.id, run, data.runs.length - index, index === 0 ? (data.dataset?.name ?? null) : null),
    ),
    ...stages.runs.map((run) =>
      fromStageRun(project.id, run, stages.waitingRunIds.has(run.id), Boolean(stages.pausedRunIds?.has(run.id))),
    ),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = currentRun(runs);
  const next = latest?.kind
    ? nextStageMove(project.id, latest)
    : {
        label: latest ? nextMove(latest.status) : "Start a research run",
        href: !latest
          ? stageUrl(project, "question")
          : latest.status === RunStatus.Stopped
            ? latest.listHref
            : latest.href,
      };
  const count = (...states: RunStatus[]) => runs.filter((run) => states.includes(run.status)).length;
  const activity = new Map<string, Required<ProjectDashboard["experimentActivity"][number]>>();
  for (const run of runs) {
    const date = new Date(run.createdAt);
    if (Number.isNaN(date.getTime())) continue;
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
    // A run with no dataset in the history (a Design run reads what its designs pinned) says nothing here.
    datasetVersion: latest ? latest.datasetVersion : "No dataset selected",
    researchQuestion: latest?.question ?? "No research problem yet.",
    questionLabel: latest?.kind && latest.kind !== "question" ? "Goal" : "Research question",
    activeHypothesis: {
      id: "",
      statement: "Hypothesis details are not available yet.",
      status: "Unverified",
      origin: "",
    },
    runPhase: "Intake",
    run: {
      id: latest?.name ?? "No runs yet",
      startedAt: latest?.startedAt ?? "",
      status: latest?.status ?? null,
      stage: latest?.stage ?? null,
      href: latest?.href,
    },
    runsHref: latest?.listHref ?? stageUrl(project, "question"),
    candidateHypotheses: { total: 0, selected: 0 },
    nextMove: next.label,
    nextMoveHref: next.href,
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
    latestRunBudget: latest?.budget ?? null,
    budgets: {
      exploration: { used: 0, limit: 0 },
      looks: { used: 0, limit: 0 },
      resources: {
        used: 0,
        limit: 0,
        projected: 0,
        burn: [],
      },
    },
    recentExperiments: runs.slice(0, 3).map((run) => ({
      id: run.id,
      title: run.title ?? run.name,
      method: run.kind ? run.name : "",
      state: run.status.replaceAll("_", " "),
      updatedAt: run.updatedAt ? new Date(run.updatedAt).toLocaleDateString("en-US") : "",
      href: run.href,
    })),
    warnings: attentionItems(runs),
    report: {
      status: "Not started",
      detail: "Report progress is not available yet.",
      sectionsDone: 0,
      sectionsTotal: 0,
    },
  };
}
