import type { PredictionRecord } from "@/lib/api/services/dsw";

export const explorationNote = "Exploration without a prior prediction";

export function outcomeIntent(columns: ReadonlySet<string>, note: string) {
  const expected = [...columns];
  const exploratory = !expected.length && !note.trim();
  return { exploratory, request: { expected, note: exploratory ? explorationNote : note.trim() || null } };
}

export function isExploratoryLook(prediction?: Pick<PredictionRecord, "expected" | "note">) {
  return prediction?.expected?.length === 0 && prediction.note === explorationNote;
}
