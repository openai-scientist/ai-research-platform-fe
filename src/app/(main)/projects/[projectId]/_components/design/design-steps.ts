import type { Design, StudyRecordItem } from "@/lib/api/services/fetch-design";

import type { StudioStep } from "../../workspaces/_components/studio-steps";
import { type DesignView, firstOpen, locked, STAGES, stepMeta, stepState } from "./design-meta";
import { isReviewed, leftToDo, readyToSign } from "./design-sign";

/** The act that ends the review: the words over it, and what opens its sheet. */
export const SIGN_ACT = "Sign and submit";

export type Viewer = {
  /** This person may change the design as it stands. */
  canEdit: boolean;
  /** This person may approve it. */
  canManage: boolean;
  /** Its run is over (or closed to it): nobody is to act. */
  closed: boolean;
  /** The critic is reading the plan now, or its last reading did not finish. */
  critic?: CriticState;
  /** Whose design it is, when this person may change it but it does not wait for them. */
  owner?: string | null;
  /** The Project Manager returned the plan and nothing was changed since. */
  returned?: boolean;
  /** Where a locked plan of a run stands on its way to Execution; absent for a plan made outside any run. */
  handOn?: HandOn;
  /** This person may hand a locked plan on. */
  canHandOn?: boolean;
  /** A decision of the plan waits, whatever its parts say. */
  deciding?: boolean;
  /** The agents are reading the plan now. */
  reading?: boolean;
};

/**
 * due: still to be handed on; held: only together with a design that is not locked yet; asked: its request waits for
 * someone; stopped: it has no request, or the last one was withdrawn or turned down; handed: Execution has it;
 * missed: its run was finished without it; reading: not known yet.
 */
export type HandOn = "due" | "held" | "asked" | "stopped" | "handed" | "missed" | "reading" | null;

const TURNED_DOWN = ["withdrawn", "rejected", "declined"];

/** Where a locked plan stands with what else decides it: the designs handed on with it, and its request. */
export function handOnNow(
  state: HandOn,
  family: Design["family"],
  /** The latest request that carries the plan: null when there is none, undefined while not read. */
  request: { status: string } | null | undefined,
): HandOn {
  if (state === "due") {
    const open = (family?.members ?? []).some((m) =>
      m.design_id ? m.status !== "committed" && m.status !== "superseded" : m.primary,
    );
    return open ? "held" : "due";
  }
  if (state !== "handed") return state;
  if (request === undefined) return "reading";
  if (request === null || TURNED_DOWN.includes(request.status)) return "stopped";
  return request.status === "accepted" ? "handed" : "asked";
}

/** Handing on finishes the run, so a locked plan in an open run is still to be handed on. */
export function handOnState(
  design: { id: string; status: Design["status"]; version: number | undefined },
  runOpen: boolean | undefined,
  handed: readonly { members: readonly { designId: string; version: number }[] }[],
  /** All the run handed on is in `handed`: before that, a plan not in it may only not be read yet. */
  complete = true,
): HandOn {
  if (design.status !== "committed" || runOpen === undefined) return null;
  if (runOpen) return "due";
  const went = handed.some((h) => h.members.some((m) => m.designId === design.id && m.version === design.version));
  if (went) return "handed";
  return complete ? "missed" : "reading";
}

/** What the researcher did to a plan: a returned one that has one of these after the return is being worked on. */
const WORK = [
  "design.decided",
  "design.deviation",
  "design.statement",
  "design.refreshed",
  "design.run_function",
  "design.critique_answered",
];

/** What changes the plan itself: a dry run or a critique is added to it and leaves what it says as it was. */
const REWRITES = ["design.decided", "design.deviation", "design.refreshed", "design.run_function"];

/** Whether the plan says something else since the agents last read it. */
export function changedSinceRead(records: readonly StudyRecordItem[], designId: string) {
  const own = records.filter((r) => r.object_id === designId);
  const read = own.findLast((r) => r.kind === "design.review_started")?.seq;
  return read === undefined || own.some((r) => REWRITES.includes(r.kind) && r.seq > read);
}

/** Whether the plan was returned and nobody changed it since. */
export function untouchedReturn(status: Design["status"], records: readonly StudyRecordItem[], designId: string) {
  if (status !== "rejected") return false;
  const own = records.filter((r) => r.object_id === designId);
  const at = own.findLast((r) => r.kind === "object.rejected");
  return Boolean(at) && !own.some((r) => WORK.includes(r.kind) && r.seq > (at?.seq ?? 0));
}

export type CriticState = "working" | "failed" | null;

/** A reading older than this never ended: the server that ran it is gone. */
const CRITIC_WINDOW_MS = 15 * 60_000;

/** Where the latest reading of this design by the independent critic stands, from the study record. */
export function criticState(records: readonly StudyRecordItem[], designId: string, now = Date.now()): CriticState {
  const tag = `[design ${designId}]`;
  const start = records.findLast((r) => {
    const text = String(r.payload.text ?? "");
    return r.kind === "turn.started" && text.startsWith(tag) && text.includes("\nProtocol:");
  });
  if (!start) return null;
  const end = records.find((r) => r.kind === "turn.finished" && r.payload.turn_id === start.payload.turn_id);
  if (!end) return now - Date.parse(start.created_at) < CRITIC_WINDOW_MS ? "working" : null;
  const status = String(end.payload.status ?? "done");
  const saved = records.some((r) => r.kind === "design.critique" && r.object_id === designId && r.seq > start.seq);
  return status !== "done" && !saved ? "failed" : null;
}

export type Turn = "done" | "working" | "yours" | "pm" | "open" | "waiting";

/** Where a step stands, as this viewer should read it: a turn is named only for someone who can take it. */
export function stepTurn(design: Design, view: DesignView, viewer: Viewer): Turn {
  const { canEdit, canManage, closed, critic, owner, handOn, canHandOn } = viewer;
  if (view === "approve" && handOn === "due") return canHandOn ? "yours" : "open";
  if (view === "approve" && handOn && handOn !== "handed") return "open";
  // the plan itself has to change first, whatever its steps say; one that can be signed again as it is may not
  if (view === "draft" && viewer.returned && !closed && !readyToSign(design))
    return canEdit && !owner ? "yours" : "open";
  if (view === "draft" && viewer.deciding && !closed) return canEdit && !owner ? "yours" : "open";
  if (view === "improve" && viewer.reading && !closed) return "working";
  const state = stepState(design, view);
  if (state === "done" || state === "waiting") return state;
  if (closed) return "open";
  if (state === "running" || (critic === "working" && view === "review")) return "working";
  const { waitsFor } = stepMeta(view);
  // while the critic reads, the person has nothing to do
  if (critic === "working") return "open";
  if (waitsFor === "pm") return canManage ? "yours" : "pm";
  // one step at a time is asked of a person: those after it wait
  const behind =
    Boolean(viewer.deciding) ||
    // what the agents say may change the plan: a check of it now would have to be done again
    Boolean(viewer.reading) ||
    (viewer.returned && !readyToSign(design)) ||
    view !== firstOpen(design);
  return waitsFor === "you" && canEdit && !owner && !behind ? "yours" : "open";
}

const STATUS_OF: Record<Turn, StudioStep["status"]> = {
  done: "done",
  working: "in_progress",
  yours: "needs_you",
  pm: "not_started",
  open: "not_started",
  waiting: "not_started",
};

const HAND_ON_NOTE = {
  due: "Locked, not handed off yet",
  held: "Locked, waits for the designs handed off with it",
  asked: "Handed off, not accepted yet",
  stopped: "Locked, Execution does not have it",
  missed: "Locked, never handed off",
  reading: "Locked",
} as const;

export function designSteps(design: Design, viewer: Viewer): StudioStep<DesignView>[] {
  return STAGES.flatMap((stage) =>
    stage.steps.map((step) => {
      const base = { key: step.key, stage: stage.label, label: step.label };
      if (locked(design, step.key))
        return { ...base, status: "not_started", note: "Locked until the step before is done", disabled: true };
      const turn = stepTurn(design, step.key, viewer);
      if (step.key === "approve" && viewer.handOn && viewer.handOn !== "handed")
        return {
          ...base,
          status: STATUS_OF[turn],
          note: HAND_ON_NOTE[viewer.handOn],
        };
      // a locked plan takes no more work: a step left out on the way does not count against it
      if (design.status === "committed" && !viewer.canEdit && turn !== "done")
        return { ...base, status: "not_applicable", note: "Skipped" };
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
  if (design.status === "committed" && !viewer.canEdit)
    return viewer.handOn === "due" && Boolean(viewer.canHandOn) && !viewer.closed;
  return designSteps(design, viewer).some((step) => step.status === "needs_you");
}

/** The step to go to from the panel, and the words over it; `title` names the act where the step's name does not. */
export function nextStop(
  design: Design,
  viewer: Viewer,
): { view: DesignView; lead: string; pm: boolean; title?: string } | null {
  if (design.status === "committed") {
    if (viewer.canEdit) return null;
    const stop = (lead: string, title: string) => ({ view: "approve" as const, lead, pm: false, title });
    if (viewer.handOn === "due") return stop(viewer.canHandOn ? "Next for you" : "Next step", "Hand off to Execution");
    if (viewer.handOn === "held") return stop("Next step", "Lock the other designs of this question");
    if (viewer.handOn === "stopped" && viewer.canHandOn) return stop("Next step", "Ask again to hand it off");
    return null;
  }
  if (viewer.critic === "working") return { view: "review", lead: "The critic is reading the plan", pm: false };
  if (viewer.critic === "failed" && !viewer.closed)
    return { view: "review", lead: "The critique did not finish: run it again", pm: false };
  if (viewer.returned && !viewer.closed) {
    // nothing in the plan is open: the reason says whether to change it or to sign it again
    const asIs = readyToSign(design);
    const title = asIs ? "Read why it was returned" : "Fix what the Project Manager returned";
    const view = asIs ? "review" : "draft";
    if (viewer.canEdit && !viewer.owner) return { view, lead: "Next for you", pm: false, title };
    return { view, lead: waiting(viewer), pm: false, title };
  }
  if (viewer.reading && !viewer.deciding && !viewer.closed && design.status !== "proposed")
    return { view: "improve", lead: "The agents are reading the plan", pm: false };
  const view = design.status === "proposed" ? "approve" : firstOpen(design);
  const turn = stepTurn(design, view, viewer);
  if (turn === "pm") return { view, lead: "Waiting for", pm: true };
  let lead = "Next step";
  if (turn === "yours") lead = "Next for you";
  else if (viewer.closed) lead = "Not done";
  else if (viewer.owner && turn === "open") lead = waiting(viewer);
  const title = view === "review" && turn === "yours" ? reviewAct(design) : undefined;
  return { view, lead, pm: false, title };
}

/** What the review asks of the person now. */
function reviewAct(design: Design): string {
  if (!isReviewed(design)) return "Run the critique";
  return leftToDo(design).length > 0 ? "Answer the review" : SIGN_ACT;
}

/** Whom an open step waits for, read by someone it does not wait for first. */
function waiting({ owner, canEdit }: Viewer): string {
  if (!owner) return "Next step";
  return `Waiting for ${owner}${canEdit ? " or you" : ""}`;
}
