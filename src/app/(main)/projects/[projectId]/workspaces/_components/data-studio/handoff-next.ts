import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";

import { type HandoffAction, type HandoffViewer, handoffView } from "./handoff-link";

type Link = Parameters<typeof handoffView>[0];

export interface HandoffNext {
  /** The button's words: what it leads to for this person. */
  label: string;
  /** One sentence over the button: where the handoff stands and what comes after. */
  text: string;
  /** Nothing to do for this person: the button only shows where it stands. */
  waiting: boolean;
}

const DONE: Partial<Record<string, string>> = {
  rejected: "The Project Manager rejected the last request.",
  declined: "The last request was declined.",
  withdrawn: "The last request was withdrawn.",
};

/**
 * What a finished run needs next to reach `stage`, as one button; null once it was accepted, or when this person
 * may not hand it on.
 */
export function handoffNext(link: Link, viewer: HandoffViewer, stage: string): HandoffNext | null {
  const { state, actions } = handoffView(link, viewer);
  const can = (action: HandoffAction) => actions.includes(action);
  const wait = (text: string): HandoffNext => ({ label: "See the request", text, waiting: true });
  const act = (label: string, text: string): HandoffNext => ({ label, text, waiting: false });

  if (can("approve")) return act("Review and approve", `This run asks to be handed off to ${stage}.`);
  if (can("accept"))
    return link?.decision?.conditions?.length
      ? act(
          "Read the conditions",
          `The Project Manager approved it with conditions. Accept them, then ${stage} can use it.`,
        )
      : act("Accept the handoff", `The Project Manager approved it. Accept it, then ${stage} can use it.`);
  if (can("revise")) return act("Change and send again", "The Project Manager asked for changes before approving.");
  if (can("self_approve"))
    return act(`Hand off to ${stage}`, "You are the only Project Manager, so you check and approve it yourself.");
  if (can("request")) {
    const before = DONE[state];
    return before
      ? act(`Hand off to ${stage} again`, before)
      : act(`Hand off to ${stage}`, `Ask the Project Manager to approve this run for ${stage}.`);
  }
  if (state === "submitted") return wait(`Waiting for the Project Manager. ${stage} can start once it is approved.`);
  if (state === "approved") return wait("Approved. The person who asked for it still has to accept it.");
  if (state === "changes_requested")
    return wait("The Project Manager asked for changes. The person who sent it works on them.");
  if (state === "rejected" && viewer.canWrite)
    return wait("You rejected the last request. The person who sent it can ask again.");
  return null;
}

/** The last gates of a Data and a Hypothesis run, with the stage that gets what they publish. */
const LAST_GATES: Record<string, string> = {
  data_request_handoff: "Hypothesis",
  question_request_handoff: "Design",
};

/** What approving the last gate of a run does with it; null for any other gate. */
export function lastGateSays(tool: string, viewer: HandoffViewer): string | null {
  const stage = LAST_GATES[tool];
  if (!stage) return null;
  return viewer.canManage && !viewer.otherManagers
    ? `Finish this run and hand it off to ${stage}`
    : `Finish this run and ask the Project Manager to hand it off to ${stage}`;
}

type GateItem = { kind: string; tool?: string; seq: number; state?: string };

/**
 * How the last gate of a Hypothesis run stands beside the independent review. A review that ends while the gate
 * waits changes the package, so approving the old gate brings up an updated one: said on both.
 */
export function gateBesideReview(
  items: readonly GateItem[],
  open: { tool: string; seq: number } | null,
  reviewSeq: number | null,
): { note: string; approve: string | null } | null {
  if (!open || open.tool !== "question_request_handoff" || reviewSeq === null) return null;
  if (reviewSeq > open.seq)
    return {
      note: "The independent review ended after this was written. Approve to bring the review in, then confirm the updated handoff.",
      approve: "Bring the review in. You confirm the updated handoff next",
    };
  const before = items.findLast((i) => i.kind === "approval_request" && i.tool === open.tool && i.seq < open.seq);
  return before?.state === "approved" && reviewSeq > before.seq
    ? {
        note: "Asked once more because the review ended after your first card. This handoff includes it.",
        approve: null,
      }
    : null;
}

/** Where a completed run went, for the toast that says it is completed. */
export function handedOnSays(link: Pick<WorkspaceLinkRecord, "status" | "target"> | null | undefined): string | null {
  const stage = link?.target?.kind === "design" ? "Design" : "Hypothesis";
  if (link?.status === "accepted") return `${stage} has it now.`;
  if (link?.status === "submitted") return `Waiting for the Project Manager to approve it for ${stage}.`;
  return null;
}

/** The word on a row's button: the decision this person can take there, or that they can only look. */
export function handoffVerb(link: Link, viewer: HandoffViewer): { label: string; acts: boolean } {
  const { actions } = handoffView(link, viewer);
  const verbs: [HandoffAction, string][] = [
    ["approve", "Approve"],
    ["accept", "Accept"],
    ["revise", "Send again"],
    ["self_approve", "Hand off"],
    ["request", "Request"],
  ];
  const found = verbs.find(([action]) => actions.includes(action));
  return found ? { label: found[1], acts: true } : { label: "View", acts: false };
}

export interface HandoffTurn {
  label: string;
  done: boolean;
  now: boolean;
  /** Who took the turn and when, or whom it waits for. */
  detail: string;
}

/** What is said beside the name of who approved. */
function approvedHow(decision: WorkspaceLinkRecord["decision"]) {
  if (decision?.with_lock) return ", with the lock of the plan";
  return decision?.self_approved ? " (own request)" : "";
}

/**
 * The three turns of a handoff, who took each and whom the next one waits for; null when it was turned down or
 * never asked for.
 */
export function handoffTurns(
  state: string,
  link: Pick<WorkspaceLinkRecord, "requested_by" | "requested_at" | "decision" | "response">,
  nameOf: (userId: string | null | undefined) => string,
): HandoffTurn[] | null {
  const reached = { submitted: 1, approved: 2, accepted: 3 }[state];
  if (reached === undefined) return null;
  const { decision, response } = link;
  const by = (userId: string | null | undefined, at: string | null | undefined, extra = "") => {
    const date = at ? new Date(at) : null;
    const day =
      date && !Number.isNaN(date.getTime())
        ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
        : "";
    return [`${nameOf(userId)}${extra}`, day].filter(Boolean).join(" · ");
  };
  const named = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const turns = [
    { label: "Requested", taken: by(link.requested_by, link.requested_at), waits: "" },
    {
      label: "Approved",
      taken: by(decision?.by, decision?.at, approvedHow(decision)),
      waits: "waiting for the Project Manager",
    },
    {
      label: "Accepted",
      taken: by(response?.by ?? link.requested_by, response?.at),
      waits: `waiting for ${nameOf(link.requested_by)}`,
    },
  ];
  return turns.map(({ label, taken, waits }, i) => {
    const now = i === reached;
    return { label, done: i < reached, now, detail: named(i < reached ? taken : now ? waits : "") };
  });
}
