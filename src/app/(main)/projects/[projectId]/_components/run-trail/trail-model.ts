import type { Studies, Study, StudyLine, StudyRun } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

export const TRAIL_STAGES: readonly WorkspaceKind[] = ["data", "question", "design", "execution"];

export interface TrailStop {
  kind: WorkspaceKind;
  /** The runs of this stage joined to the one being read, the newest first; empty when none was started. */
  runs: StudyRun[];
}

export interface Trail {
  stops: TrailStop[];
  /** Where the report tells of this run: the one study it belongs to, or null when there are several or none. */
  report: { study: Study; line: StudyLine | null } | null;
  studyCount: number;
}

type Path = { study: Study; line: StudyLine | null };

const runAt = ({ study, line }: Path, kind: WorkspaceKind): StudyRun | null => {
  if (kind === "data") return study.data;
  if (kind === "question") return study.hypothesis;
  return (kind === "design" ? line?.design : line?.execution) ?? null;
};

/**
 * What a run was made from and what was made from it, as each run recorded its own source. Null when
 * the project's studies leave the run out: it ended early and another took its place.
 */
export function trailOf(found: Studies | null | undefined, kind: WorkspaceKind, runId: string): Trail | null {
  if (!found) return null;
  const paths = found.studies
    .flatMap((study): Path[] =>
      study.lines.length > 0 ? study.lines.map((line) => ({ study, line })) : [{ study, line: null }],
    )
    .filter((path) => runAt(path, kind)?.id === runId);

  if (paths.length === 0) {
    const alone = kind === "data" ? found.unused_data.find((run) => run.id === runId) : undefined;
    if (!alone) return null;
    return {
      stops: TRAIL_STAGES.map((stage) => ({ kind: stage, runs: stage === "data" ? [alone] : [] })),
      report: null,
      studyCount: 0,
    };
  }

  const stops = TRAIL_STAGES.map((stage) => {
    const runs = new Map<string, StudyRun>();
    for (const path of paths) {
      const run = runAt(path, stage);
      if (run) runs.set(run.id, run);
    }
    return { kind: stage, runs: [...runs.values()].sort((a, b) => b.started_at.localeCompare(a.started_at)) };
  });
  const studies = new Set(paths.map((path) => path.study.id));
  // the first line of a study is the one its report opens with
  const line = kind === "design" || kind === "execution" ? paths[0].line : null;
  return {
    stops,
    report: studies.size === 1 ? { study: paths[0].study, line } : null,
    studyCount: studies.size,
  };
}

const ENDED_EARLY = new Set(["stopped", "abandoned", "failed"]);

/** The newest run of the stage after `kind` that still leads on: one that ended early leads nowhere. */
export function nextRunOf(trail: Trail | null, kind: WorkspaceKind): StudyRun | null {
  const next = TRAIL_STAGES[TRAIL_STAGES.indexOf(kind) + 1];
  return trail?.stops.find((stop) => stop.kind === next)?.runs.find((run) => !ENDED_EARLY.has(run.status)) ?? null;
}
