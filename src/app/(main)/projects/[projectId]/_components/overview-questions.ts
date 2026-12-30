import type { Studies, Study, StudyRun } from "@/lib/api/services/fetch-research";
import { type ProjectRef, stageRunUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";
import { STAGE_NAME } from "@/lib/projects/stage-name";

import { lineAtWork, runNumber, STAGES, standingOf, studyUrl, titleOf } from "../report/_components/study-model";
import type { ChipTone } from "./execution/step-parts";
import type { WaitingRun } from "./manager-dashboard-data";

/** A question of the project, or data no question was asked of yet. */
export interface QuestionRow {
  id: string;
  title: string;
  /** Null for data without a question. */
  study: Study | null;
  tone: ChipTone;
  /** "Waiting for you", "Running", "Ready for Design". */
  state: string;
  /** The run the state is about: "Hypothesis #003". */
  source: string;
  /** When that run ended, or began when it is still open. */
  at: string;
  /** How many of the four stages are done. */
  passed: number;
  /** Waits for the reader. */
  mine: boolean;
  href: string;
}

const nameOf = (run: StudyRun) => `${STAGE_NAME[run.workspace.kind]} ${runNumber(run)}`;

function studyRow(
  project: ProjectRef,
  study: Study,
  waiting: ReadonlyMap<string, WaitingRun>,
  canStart: boolean,
): QuestionRow | null {
  const line = lineAtWork(study);
  const found = standingOf(study, line);
  const { kind, run, passed } = found;
  if (!run) return null;
  const wait = run.status === "running" ? waiting.get(run.id) : undefined;
  const base = {
    id: study.id,
    title: titleOf(study),
    study,
    source: nameOf(run),
    at: run.finished_at ?? run.started_at,
    passed,
    mine: wait?.mine ?? false,
  };
  if (run.status === "completed") {
    const next = STAGES[STAGES.indexOf(kind) + 1];
    // a finished run is over: the question stands before the next stage
    if (next)
      return {
        ...base,
        tone: "muted",
        state: `Ready for ${STAGE_NAME[next]}`,
        source: `${base.source} is done`,
        href: canStart ? stageUrl(project, next) : stageRunUrl(project, run),
      };
    return { ...base, tone: "emerald", state: "Finished", href: studyUrl(project, study, line ?? undefined) };
  }
  const { label, tone } = wait
    ? standingOf(study, line, { label: wait.label, yours: wait.mine })
    : { label: run.status === "running" ? "Running" : found.label, tone: found.tone };
  return { ...base, tone, state: label, href: stageRunUrl(project, run) };
}

function dataRow(
  project: ProjectRef,
  run: StudyRun,
  waiting: ReadonlyMap<string, WaitingRun>,
  canStart: boolean,
): QuestionRow {
  const wait = run.status === "running" ? waiting.get(run.id) : undefined;
  const base = {
    id: run.id,
    title: run.title?.trim() ? run.title : STAGE_NAME.data,
    study: null,
    source: nameOf(run),
    at: run.finished_at ?? run.started_at,
    passed: run.status === "completed" ? 1 : 0,
    mine: wait?.mine ?? false,
    href: stageRunUrl(project, run),
  };
  if (wait) return { ...base, tone: wait.mine ? "amber" : "sky", state: wait.label };
  if (run.status === "running") return { ...base, tone: "sky", state: "Running" };
  if (run.status === "failed") return { ...base, tone: "rose", state: "Failed" };
  if (run.status !== "completed") return { ...base, tone: "muted", state: "Stopped" };
  return {
    ...base,
    tone: "muted",
    state: canStart ? "Ask a question" : "No question yet",
    href: canStart ? withStageQuery(stageUrl(project, "question"), { new: "1" }) : base.href,
  };
}

const RANK: Record<ChipTone, number> = { amber: 0, rose: 1, sky: 2, muted: 3, emerald: 4 };

/** The questions, what waits for the reader first; else as they came, newest first. Data without one comes last. */
export function toRows(
  project: ProjectRef,
  { studies, unused_data }: Studies,
  waiting: ReadonlyMap<string, WaitingRun>,
  canStart: boolean,
): QuestionRow[] {
  const byTone = (a: QuestionRow, b: QuestionRow) => RANK[a.tone] - RANK[b.tone];
  return [
    ...studies.flatMap((study) => studyRow(project, study, waiting, canStart) ?? []).sort(byTone),
    ...unused_data.map((run) => dataRow(project, run, waiting, canStart)).sort(byTone),
  ];
}
