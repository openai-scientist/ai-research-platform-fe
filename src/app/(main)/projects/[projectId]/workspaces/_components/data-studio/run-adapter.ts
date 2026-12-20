import { MODES } from "../../../_components/run-studio/run-meta";
import type { RunItem } from "./dossier-model";

export const reviews = { guided: MODES.copilot.label, together: MODES.light.label, auto: MODES.auto.label };
export function setupFor(runs: readonly RunItem[]) {
  const latest = runs.find((r) => r.progress?.label || r.versionId || r.progress?.constraints?.length);
  return {
    purpose: latest?.progress?.label,
    locks: latest?.progress?.constraints?.filter((c) => c.binding).map((c) => c.rule) || [],
    source: latest?.versionId,
  };
}
export function startedAt(run: RunItem["run"] & { started_at?: string; created_at?: string }) {
  const id = run.id;
  for (const field of ["started_at", "created_at"] as const) {
    const stamp = run[field];
    if (typeof stamp === "string" && Number.isFinite(Date.parse(stamp))) return stamp;
  }
  try {
    return localStorage.getItem("dsw-start:" + id);
  } catch {
    return null;
  }
}
export function recordStart(id: string) {
  try {
    localStorage.setItem("dsw-start:" + id, new Date().toISOString());
  } catch {
    /* Storage is optional. */
  }
}
