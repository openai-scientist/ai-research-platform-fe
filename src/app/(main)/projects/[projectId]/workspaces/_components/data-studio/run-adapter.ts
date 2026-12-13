import type { AgentMode } from "@/lib/api/services/dsw";

import { MODES } from "../../../_components/run-studio/run-meta";
import type { RunItem } from "./dossier-model";
import { WORKFLOW_PHASES } from "./workflow/phase-status";

export const reviews = { guided: MODES.copilot.label, together: MODES.light.label, auto: MODES.auto.label };
export function setupFor(runs: readonly RunItem[]) {
  const latest = runs.find((r) => r.progress?.label || r.versionId || r.progress?.constraints?.length);
  return {
    purpose: latest?.progress?.label,
    locks: latest?.progress?.constraints?.filter((c) => c.binding).map((c) => c.rule) || [],
    source: latest?.versionId,
  };
}
// Mock estimates until DSW exposes a planning and billing API. Review gates remain server controlled.
export function draftPlan(mode: AgentMode) {
  return {
    estimate: "$0.10–0.40",
    steps: WORKFLOW_PHASES.map((p) => ({
      ...p,
      stop: mode === "guided" || (mode === "together" && [2, 6, 9].includes(p.number)),
    })),
  };
}
// Mock read-only Ask. Do not send a question into a mutating agent turn.
export function readOnlyAnswer(question: string, phase: string, status: string, facts: string[]) {
  const words = question
    .toLowerCase()
    .split(/\W+/)
    .filter((t) => t.length > 3);
  const matches = facts.filter((f) => words.some((w) => f.toLowerCase().includes(w)));
  return [phase, status, ...(matches.length ? matches : facts).slice(-2)].join(" · ");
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
