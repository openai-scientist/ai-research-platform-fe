import type { DesignListItem } from "@/lib/api/services/fetch-design";
import type { StageRun } from "@/lib/api/services/stage-runs";

/** A design with the run it was made in; null when it was made outside any run. */
export type ProjectDesign = DesignListItem & { run: StageRun | null };

export const isOpenRun = (run: StageRun) => run.status === "running";

export const runLabel = (run: StageRun) => `Run #${String(run.number).padStart(3, "0")}`;

/** The lists of each run as one, in the order given; a list not read yet adds nothing. */
export function mergeDesigns(
  lists: readonly { run: StageRun | null; designs: readonly DesignListItem[] | undefined }[],
): ProjectDesign[] {
  const merged = new Map<string, ProjectDesign>();
  for (const { run, designs } of lists)
    for (const design of designs ?? []) if (!merged.has(design.id)) merged.set(design.id, { ...design, run });
  return [...merged.values()];
}

/** The design that needs attention first; designs that can still be changed (in an open run) come first. */
export function latestDesign(designs: readonly ProjectDesign[]): ProjectDesign | undefined {
  const open = designs.filter((d) => d.run && isOpenRun(d.run));
  const from = open.length > 0 ? open : designs;
  return (
    from.find((d) => d.status === "proposed") ??
    from.find((d) => d.status === "draft" || d.status === "rejected") ??
    from[0]
  );
}

/** How a run ends: completed when every design in it is locked, else stopped, which needs a reason. */
export function finishPlan(designs: readonly ProjectDesign[], runId: string) {
  const unlocked = designs.filter((d) => d.run?.id === runId && d.status !== "committed" && d.status !== "superseded");
  return { status: unlocked.length === 0 ? ("completed" as const) : ("stopped" as const), unlocked };
}

/** The designs that can be compared: those that share their run with another one. */
export function comparable(designs: readonly ProjectDesign[]): ProjectDesign[] {
  return designs.filter((d) => designs.some((o) => o.id !== d.id && o.run?.id === d.run?.id));
}

/** Why a design can only be read: its run is finished, or it has none while a run is open. */
export function readOnlyReason(runId: string, runs: readonly StageRun[]): "finished" | "outside" | null {
  if (runId === "none") return runs.some(isOpenRun) ? "outside" : null;
  const run = runs.find((r) => r.id === runId);
  return run && !isOpenRun(run) ? "finished" : null;
}

export type DesignGroup = "draft" | "waiting" | "returned" | "locked";

/** The filter a design is listed under; a superseded one is only under "All". */
export function designGroup(status: DesignListItem["status"]): DesignGroup | null {
  if (status === "draft") return "draft";
  if (status === "proposed") return "waiting";
  if (status === "rejected") return "returned";
  // an approved design has its lock stage done, as a committed one does
  return status === "approved" || status === "committed" ? "locked" : null;
}

/** The filter a run is listed under: every run that stopped without completing has ended. */
export function runGroup(status: StageRun["status"]): "active" | "completed" | "ended" {
  if (status === "running") return "active";
  return status === "completed" ? "completed" : "ended";
}

/**
 * What heads the designs that share a question key. The hypotheses of one handoff share it, each with its
 * own text and type, so give it every design of the key, not only those a filter leaves visible.
 */
export function questionGroup(designs: readonly Pick<DesignListItem, "question" | "question_type">[]) {
  const [first] = designs;
  return {
    /** Null when the texts differ: no one text is true for all of them. */
    text: designs.every((d) => d.question.text === first.question.text) ? first.question.text : null,
    type: designs.every((d) => d.question_type === first.question_type) ? first.question_type : null,
  };
}
