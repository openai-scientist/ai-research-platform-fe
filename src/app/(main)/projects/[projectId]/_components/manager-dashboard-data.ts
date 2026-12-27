import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { stageRunUrl, stageUrl } from "@/lib/projects/project-url";
import { waitingLabel } from "@/lib/runs/waiting-label";
import { RunStatus } from "@/types/enums";

import type { InboxItem } from "../workspaces/_components/data-studio/use-project-inbox";
import type { ProjectDashboard } from "./project-dashboard-data";

const MAX_ATTENTION_ITEMS = 5;

/** An open run nothing works in, as every screen calls it. */
export interface WaitingRun {
  /** "Waiting for you", "Waiting for Linh", "Ready to finish". */
  label: string;
  /** Waits for the reader. */
  mine: boolean;
  /** The agent stopped without a question. */
  stopped?: boolean;
}

/** The runs of the stages (Data, Hypothesis, Design, Execution), and which of them wait for a person. */
export interface StageResearch {
  runs: readonly StageRun[];
  waiting: ReadonlyMap<string, WaitingRun>;
  /** What the project's inbox holds; the handoffs in it are listed beside the runs. */
  inbox?: readonly InboxItem[];
}

/** The runs that wait for a person: a run of the agents, or a design to approve or to revise. */
export function waitingRuns(
  items: readonly InboxItem[],
  runs: readonly StageRun[],
  nameOf: (userId: string | null | undefined) => string | null,
): Map<string, WaitingRun> {
  const waiting = new Map<string, WaitingRun>();
  for (const item of items) {
    const design = item.kind === "design" && item.state === "pending" && !item.id.startsWith("assigned:");
    if (item.kind !== "decision" && !design) continue;
    if (waiting.get(item.runId)?.mine) continue;
    const starter = nameOf(runs.find((run) => run.id === item.runId)?.started_by);
    // a design to approve waits for a Project Manager, not for who started the run
    const named = item.statusLabel === "Ready to finish" || item.statusLabel === "Waiting for Project Manager";
    const returned = design && item.mine && item.statusLabel === "Returned";
    waiting.set(item.runId, {
      label:
        returned || (named && !(design && item.mine)) ? String(item.statusLabel) : waitingLabel(item.mine, starter),
      mine: item.mine,
      stopped: item.stopped,
    });
  }
  return waiting;
}

/** A run of a stage as the overview counts and lists it. */
interface OverviewRun {
  id: string;
  /** "Hypothesis #003". */
  name: string;
  title: string | null;
  /** What the run asks or sets out to do. */
  question: string | null;
  status: RunStatus;
  waiting: WaitingRun | undefined;
  createdAt: string;
  startedAt: string;
  updatedAt: string;
  detail: string;
  stage: string;
  datasetVersion: string | null;
  href: string;
  /** The page that lists the runs of this kind. */
  listHref: string;
  kind: string;
}

const STAGE_NAMES: Record<string, string> = {
  data: "Data",
  question: "Hypothesis",
  design: "Design",
  execution: "Execution",
};

function stageStatus(run: StageRun, waiting: boolean): RunStatus {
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
      return waiting ? RunStatus.AwaitingReview : RunStatus.Running;
  }
}

function fromStageRun(projectId: string, run: StageRun, waiting: WaitingRun | undefined): OverviewRun {
  const kind = run.workspace.kind ?? "data";
  const stage = STAGE_NAMES[kind] ?? run.workspace.name ?? "Research";
  const dataset = run.datasets?.find((item) => item.role === "primary") ?? run.datasets?.[0];
  const startedAt = run.started_at ?? "";
  const listHref = stageUrl(projectRefOf(projectId), kind);
  const status = stageStatus(run, waiting !== undefined);
  return {
    id: run.id,
    name: `${stage} #${String(run.number).padStart(3, "0")}`,
    title: run.title ? run.title : null,
    question: run.purpose ? run.purpose : run.title,
    status,
    waiting: status === RunStatus.AwaitingReview ? waiting : undefined,
    createdAt: startedAt,
    startedAt,
    updatedAt: run.finished_at ?? startedAt,
    detail: run.reason ? run.reason : run.title,
    stage,
    datasetVersion: dataset?.dataset_name ? `${dataset.dataset_name} v${dataset.number}` : null,
    href: stageRunUrl(projectRefOf(projectId), run),
    listHref,
    kind,
  };
}

/** What to do after a stage run, and where: a finished stage leads to the one after it. */
function nextStageMove(projectId: string, run: OverviewRun): { label: string; href: string } {
  switch (run.status) {
    case RunStatus.AwaitingReview:
      if (!run.waiting?.mine) return { label: "Open the run", href: run.href };
      if (run.kind === "design")
        return {
          label: run.waiting.label === "Returned" ? "Read why it was returned" : "Open the waiting design",
          href: run.href,
        };
      if (run.waiting.label === "Ready to finish") return { label: "Finish the run", href: run.href };
      return { label: run.waiting.stopped ? "Continue the run" : "Answer the agent", href: run.href };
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

const STATE_NAMES: Partial<Record<RunStatus, string>> = {
  [RunStatus.Completed]: "Completed",
  [RunStatus.Running]: "Running",
  [RunStatus.Failed]: "Failed",
  [RunStatus.Stopped]: "Stopped",
};

const OPEN_STATUSES: readonly RunStatus[] = [RunStatus.Running, RunStatus.AwaitingReview];

/** The run the project is on: the newest one still open, else the newest. `runs` is newest first. */
function currentRun(runs: readonly OverviewRun[]) {
  return runs.find((run) => OPEN_STATUSES.includes(run.status)) ?? runs.at(0);
}

const isOpen = (item: InboxItem) => item.state === "open" || item.state === "pending";

/** The next move is the handoff of the run while that is not settled: nothing after it can start. */
function handoffMove(inbox: readonly InboxItem[], runId: string): { label: string; href: string } | null {
  const item = inbox.find((entry) => entry.kind === "approval" && entry.runId === runId && isOpen(entry));
  if (!item) return null;
  if (item.linkId) return { label: item.mine ? item.title : (item.statusLabel ?? item.title), href: item.href };
  return item.mine ? { label: `Hand off to ${item.targetWorkspaceName}`, href: item.href } : null;
}

/** Handoffs that wait for an answer: the reader's own first in line, as in "Needs you". */
function handoffAttention(inbox: readonly InboxItem[]): ProjectDashboard["warnings"] {
  return inbox
    .filter((item) => item.kind === "approval" && item.linkId && isOpen(item))
    .map((item) => ({
      title: item.statusLabel ?? "Waiting",
      detail: item.title,
      source: `${item.workspaceName} ${item.runTag}`.trim(),
      section: "experiments",
      href: item.href,
      severity: item.mine ? "Warning" : "Info",
    }));
}

/** Runs someone should look at: those that wait for a person, and the newest run when it failed. */
function attentionItems(runs: readonly OverviewRun[]): ProjectDashboard["warnings"] {
  const items: ProjectDashboard["warnings"] = [];
  runs.forEach((run, index) => {
    const row = { source: run.name, detail: run.detail, section: "experiments", href: run.href } as const;
    if (run.waiting) {
      items.push({ ...row, title: run.waiting.label, severity: run.waiting.mine ? "Warning" : "Info" });
    } else if (index === 0 && run.status === RunStatus.Failed) {
      items.push({ ...row, title: "Latest run failed", severity: "Blocking" });
    }
  });
  return items;
}

export function toManagerDashboard(project: ProjectItem, stages: StageResearch): ProjectDashboard {
  const runs = stages.runs
    .map((run) => fromStageRun(project.id, run, stages.waiting.get(run.id)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = currentRun(runs);
  const inbox = stages.inbox ?? [];
  const next = latest
    ? (handoffMove(inbox, latest.id) ?? nextStageMove(project.id, latest))
    : { label: "Start a research run", href: stageUrl(project, "question") };
  const count = (status: RunStatus) => runs.filter((run) => run.status === status).length;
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
      stopped: 0,
    };
    if (run.status === RunStatus.Completed) bucket.completed++;
    if (run.status === RunStatus.Running) bucket.running++;
    if (run.status === RunStatus.Stopped) bucket.stopped++;
    if (run.status === RunStatus.Failed) bucket.failed++;
    if (run.status === RunStatus.AwaitingReview) bucket.needsReview++;
    activity.set(week, bucket);
  }
  return {
    live: true,
    objective: project.objective ?? project.description ?? "No objective provided.",
    // A run with no dataset in the history (a Design run reads what its designs pinned) says nothing here.
    datasetVersion: latest ? latest.datasetVersion : "No dataset selected",
    researchQuestion: latest?.question ?? "No question chosen yet.",
    questionLabel: latest && latest.kind !== "question" ? "Goal" : "Research question",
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
      statusLabel: latest?.waiting?.label,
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
      running: count(RunStatus.Running),
      failed: count(RunStatus.Failed),
      needsReview: count(RunStatus.AwaitingReview),
      stopped: count(RunStatus.Stopped),
    },
    experimentActivity: [...activity.values()].sort((a, b) => a.week.localeCompare(b.week)).slice(-6),
    outcomes: { finding: 0, negative: 0, inconclusive: 0 },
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
      method: run.name,
      state: run.waiting?.label ?? STATE_NAMES[run.status] ?? run.status,
      waits: run.waiting !== undefined,
      updatedAt: run.updatedAt ? new Date(run.updatedAt).toLocaleDateString("en-US", { dateStyle: "medium" }) : "",
      href: run.href,
    })),
    warnings: [...handoffAttention(inbox), ...attentionItems(runs)].slice(0, MAX_ATTENTION_ITEMS),
    report: {
      status: "Not started",
      detail: "Report progress is not available yet.",
      sectionsDone: 0,
      sectionsTotal: 0,
    },
  };
}
