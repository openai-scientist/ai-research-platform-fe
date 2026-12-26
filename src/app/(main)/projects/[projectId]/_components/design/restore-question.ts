import type { Decisions, Design } from "@/lib/api/services/fetch-design";

/** The columns of each set, whatever their order: what the platform compares the plan's sets by. */
const setKey = (sets: readonly { columns: string[] }[] | undefined) =>
  JSON.stringify((sets ?? []).map((s) => [...s.columns].sort()).sort());

/**
 * What puts the approved question back in the plan: only the decisions that left it, each as the hypothesis gave it.
 * Null when nothing here can: the change is elsewhere, and the researcher accepts it or asks the assistant.
 */
export function questionRestored(design: Pick<Design, "question" | "decisions">): Partial<Decisions> | null {
  const h = design.question.hypothesis;
  const d = design.decisions;
  if (!h || !d) return null;
  const out: Partial<Decisions> = {};
  const sets = h.contrast?.sets ?? [];
  if (h.contrast?.kind === "feature_sets" && sets.length > 0) {
    if (setKey(sets) !== setKey(d.feature_sets)) out.feature_sets = sets;
    if (!d.full_against_baseline) out.full_against_baseline = true;
  }
  if (h.outcome?.column && d.outcome && d.outcome !== h.outcome.column) out.outcome = h.outcome.column;
  const size = h.asked?.sesoi ?? h.sesoi_suggestion?.value;
  // a size not chosen yet is a decision of its own, asked where the plan is built
  if (size != null && d.sesoi != null && d.sesoi !== size) out.sesoi = size;
  return Object.keys(out).length ? out : null;
}
