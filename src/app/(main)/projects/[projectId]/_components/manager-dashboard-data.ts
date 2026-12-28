import type { StageRunCounts } from "@/components/runs-by-stage-chart";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl, stageRunUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";
import { waitingLabel } from "@/lib/runs/waiting-label";
import { ProjectStatus, RunStatus } from "@/types/enums";

import type { InboxItem } from "../workspaces/_components/data-studio/use-project-inbox";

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
  /** What the project's inbox holds: handoffs, assigned questions and token requests are listed beside the runs. */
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

/** Nobody waits: this is how the project goes on. */
export const NEXT_STEP = "Next step";

/** Something to do in the project, or something it waits for. */
export interface NextStep {
  id: string;
  /** Amber: it waits for the reader. Rose: it failed. Muted: it waits for someone else, or for nobody. */
  tone: "amber" | "rose" | "muted";
  /** "Waiting for you", "Waiting for Linh", "Next step". */
  state: string;
  /** "Hypothesis #003". */
  source: string;
  /** The question, the design or the finding it is about. */
  about: string;
  /** What the button says. */
  action: string;
  href: string;
}

export interface ProjectOverviewModel {
  /** The runs of the four stages by how they stand. */
  stages: StageRunCounts[];
  /** The one thing to do now. */
  lead: NextStep;
  /** What else waits, the reader's own first. */
  others: NextStep[];
}

/** A run of a stage as the overview counts and lists it. */
interface OverviewRun {
  id: string;
  /** "Hypothesis #003". */
  name: string;
  /** What the run asks or sets out to do. */
  about: string;
  status: RunStatus;
  waiting: WaitingRun | undefined;
  startedAt: string;
  /** Why it ended, when it ended early. */
  reason: string | null;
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
  const name = `${STAGE_NAMES[kind] ?? run.workspace.name ?? "Research"} #${String(run.number).padStart(3, "0")}`;
  const status = stageStatus(run, waiting !== undefined);
  return {
    id: run.id,
    name,
    about: [run.purpose, run.title].find(Boolean) ?? name,
    status,
    waiting: status === RunStatus.AwaitingReview ? waiting : undefined,
    startedAt: run.started_at ?? "",
    reason: run.reason ? run.reason : null,
    href: stageRunUrl(projectRefOf(projectId), run),
    listHref: stageUrl(projectRefOf(projectId), kind),
    kind,
  };
}

/** Where a run is counted, by its status. */
const COUNTED: Partial<Record<RunStatus, Exclude<keyof StageRunCounts, "kind">>> = {
  [RunStatus.Completed]: "completed",
  [RunStatus.Running]: "working",
  [RunStatus.AwaitingReview]: "waiting",
  [RunStatus.Failed]: "failed",
  [RunStatus.Stopped]: "ended",
};

function countStages(runs: readonly OverviewRun[]): StageRunCounts[] {
  return (["data", "question", "design", "execution"] as const).map((kind) => {
    const counts: StageRunCounts = { kind, completed: 0, working: 0, waiting: 0, failed: 0, ended: 0 };
    for (const run of runs) {
      const key = run.kind === kind ? COUNTED[run.status] : undefined;
      if (key) counts[key]++;
    }
    return counts;
  });
}

/** What to do after a stage run, and where: a finished stage leads to the one after it. */
function nextStageMove(projectId: string, run: OverviewRun): { action: string; href: string } {
  const start = (kind: string) => withStageQuery(stageUrl(projectRefOf(projectId), kind), { new: "1" });
  switch (run.status) {
    case RunStatus.AwaitingReview:
      if (!run.waiting?.mine) return { action: "Open the run", href: run.href };
      if (run.kind === "design")
        return {
          action: run.waiting.label === "Returned" ? "Read why it was returned" : "Open the waiting design",
          href: run.href,
        };
      if (run.waiting.label === "Ready to finish") return { action: "Finish the run", href: run.href };
      return { action: run.waiting.stopped ? "Continue the run" : "Answer the agent", href: run.href };
    case RunStatus.Failed:
      return { action: "Check why it failed", href: run.href };
    case RunStatus.Stopped:
      return { action: "Start a new run", href: run.listHref };
    case RunStatus.Completed:
      if (run.kind === "data") return { action: "Ask a research question", href: start("question") };
      if (run.kind === "question")
        return { action: "Design the experiment", href: stageUrl(projectRefOf(projectId), "design") };
      if (run.kind === "design")
        return { action: "Run the experiment", href: stageUrl(projectRefOf(projectId), "execution") };
      return { action: "Read the results", href: run.href };
    default:
      return { action: "Follow the run", href: run.href };
  }
}

const OPEN_STATUSES: readonly RunStatus[] = [RunStatus.Running, RunStatus.AwaitingReview];

/** The run the project is on: the newest one still open, else the newest. `runs` is newest first. */
function currentRun(runs: readonly OverviewRun[]) {
  return runs.find((run) => OPEN_STATUSES.includes(run.status)) ?? runs.at(0);
}

const isOpen = (item: InboxItem) => item.state === "open" || item.state === "pending";

/** An inbox row that is no run of its own: a handoff request, an assigned question, a request for tokens. */
function inboxStep(item: InboxItem): NextStep {
  const stage = item.workspaceKind ? STAGE_NAMES[item.workspaceKind] : undefined;
  return {
    id: item.id,
    tone: item.mine ? "amber" : "muted",
    state: item.statusLabel ?? (item.mine ? "Waiting for you" : "Waiting"),
    source: `${stage ?? item.workspaceName} ${item.runTag}`.trim(),
    about: item.detail,
    action: item.mine ? item.title : "Open",
    href: item.href,
  };
}

/** A run that waits for a person, or the newest run when it failed. */
function runStep(projectId: string, run: OverviewRun): NextStep {
  const failed = run.status === RunStatus.Failed;
  return {
    id: run.id,
    tone: failed ? "rose" : run.waiting?.mine ? "amber" : "muted",
    state: failed ? "The latest run failed" : (run.waiting?.label ?? "Waiting"),
    source: run.name,
    about: failed && run.reason ? run.reason : run.about,
    ...nextStageMove(projectId, run),
  };
}

function waitingSteps(projectId: string, runs: readonly OverviewRun[], inbox: readonly InboxItem[]): NextStep[] {
  const shown = new Set(runs.map((run) => run.id));
  const asked = inbox.filter((item) => {
    if (!isOpen(item) || item.kind === "decision") return false;
    if (item.kind === "approval") return item.linkId !== undefined;
    // a submitted design is told by its run, when it has one
    return item.kind !== "design" || item.id.startsWith("assigned:") || !shown.has(item.runId);
  });
  const steps = [
    ...asked.map(inboxStep),
    ...runs
      .filter((run, index) => run.waiting || (index === 0 && run.status === RunStatus.Failed))
      .map((run) => runStep(projectId, run)),
  ];
  const rank = { amber: 0, rose: 1, muted: 2 };
  return steps.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/** Where the project goes on when nothing waits for the reader. */
function goOn(project: ProjectItem, runs: readonly OverviewRun[], inbox: readonly InboxItem[]): NextStep {
  if (project.status === ProjectStatus.Completed || project.status === ProjectStatus.Archived)
    return {
      id: "report",
      tone: "muted",
      state: project.status === ProjectStatus.Completed ? "Project completed" : "Project archived",
      source: "Research report",
      about: project.objective ?? project.description ?? project.name,
      action: "Read the report",
      href: projectUrl(project, "/report"),
    };
  const run = currentRun(runs);
  if (!run)
    return {
      id: "start",
      tone: "muted",
      state: NEXT_STEP,
      source: "Hypothesis",
      about: project.objective ?? project.description ?? project.name,
      action: "Start a research run",
      href: stageUrl(project, "question"),
    };
  const base = { id: run.id, tone: "muted", source: run.name, about: run.about } as const;
  // Nothing after a run can start before it is handed off.
  const handoff = inbox.find((item) => item.kind === "approval" && item.runId === run.id && isOpen(item));
  if (handoff?.linkId) return inboxStep(handoff);
  if (handoff?.mine)
    return { ...base, state: NEXT_STEP, action: `Hand off to ${handoff.targetWorkspaceName}`, href: handoff.href };
  const state = run.status === RunStatus.Running ? "Running" : (run.waiting?.label ?? NEXT_STEP);
  return { ...base, state, ...nextStageMove(project.id, run) };
}

export function toProjectOverview(project: ProjectItem, stages: StageResearch): ProjectOverviewModel {
  const runs = stages.runs
    .map((run) => fromStageRun(project.id, run, stages.waiting.get(run.id)))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const inbox = stages.inbox ?? [];
  const steps = waitingSteps(project.id, runs, inbox);
  const lead = steps[0] && steps[0].tone !== "muted" ? steps[0] : goOn(project, runs, inbox);
  return {
    stages: countStages(runs),
    lead,
    others: steps.filter((step) => step.id !== lead.id),
  };
}
