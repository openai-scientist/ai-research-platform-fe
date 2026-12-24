import type { Design } from "@/lib/api/services/fetch-design";

import type { StudioStep } from "../../workspaces/_components/studio-steps";
import { type DesignView, firstOpen, locked, STAGES, stepMeta, stepState } from "./design-meta";

export type Viewer = {
  /** This person may change the design as it stands. */
  canEdit: boolean;
  /** This person may approve it. */
  canManage: boolean;
  /** Its run is over (or closed to it): nobody is to act. */
  closed: boolean;
};

export type Turn = "done" | "working" | "yours" | "pm" | "open" | "waiting";

/** Where a step stands, as this viewer should read it: a turn is named only for someone who can take it. */
export function stepTurn(design: Design, view: DesignView, { canEdit, canManage, closed }: Viewer): Turn {
  const state = stepState(design, view);
  if (state === "done" || state === "waiting") return state;
  if (closed) return "open";
  if (state === "running") return "working";
  const { waitsFor } = stepMeta(view);
  if (waitsFor === "pm") return canManage ? "yours" : "pm";
  return waitsFor === "you" && canEdit ? "yours" : "open";
}

const STATUS_OF: Record<Turn, StudioStep["status"]> = {
  done: "done",
  working: "in_progress",
  yours: "needs_you",
  pm: "not_started",
  open: "not_started",
  waiting: "not_started",
};

export function designSteps(design: Design, viewer: Viewer): StudioStep<DesignView>[] {
  return STAGES.flatMap((stage) =>
    stage.steps.map((step) => {
      const base = { key: step.key, stage: stage.label, label: step.label };
      if (locked(design, step.key))
        return { ...base, status: "not_started", note: "Locked until the step before is done", disabled: true };
      const turn = stepTurn(design, step.key, viewer);
      return {
        ...base,
        status: STATUS_OF[turn],
        note: turn === "pm" ? "Waiting for the Project Manager" : step.writes,
      };
    }),
  );
}

/** Whether the design waits for a decision of this viewer. */
export function decisionWaits(design: Design, viewer: Viewer): boolean {
  if (design.status === "committed" && !viewer.canEdit) return false;
  return designSteps(design, viewer).some((step) => step.status === "needs_you");
}

/** The step to go to from the panel, and the words over it. A locked design has none. */
export function nextStop(design: Design, viewer: Viewer): { view: DesignView; lead: string; pm: boolean } | null {
  if (design.status === "committed") return null;
  const view = design.status === "proposed" ? "approve" : firstOpen(design);
  const turn = stepTurn(design, view, viewer);
  if (turn === "pm") return { view, lead: "Waiting for", pm: true };
  let lead = "Next step";
  if (turn === "yours") lead = "Next for you";
  else if (viewer.closed) lead = "Not done";
  return { view, lead, pm: false };
}
