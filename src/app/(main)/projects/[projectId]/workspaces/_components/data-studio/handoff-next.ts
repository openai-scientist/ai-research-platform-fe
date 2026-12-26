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

  if (can("approve")) return act("Review and approve", `This run asks to be handed on to ${stage}.`);
  if (can("accept"))
    return act("Accept the handoff", `The Project Manager approved it. Accept it, then ${stage} can use it.`);
  if (can("revise")) return act("Change and send again", "The Project Manager asked for changes before approving.");
  if (can("self_approve"))
    return act(`Hand on to ${stage}`, "You are the only Project Manager, so you check and approve it yourself.");
  if (can("request")) {
    const before = DONE[state];
    return before
      ? act("Request handoff again", before)
      : act(`Hand on to ${stage}`, `Ask the Project Manager to approve this run for ${stage}.`);
  }
  if (state === "submitted")
    return wait(`Waiting for the Project Manager. ${stage} can start once it is approved and accepted.`);
  if (state === "approved") return wait("Approved. The person who asked for it still has to accept it.");
  if (state === "changes_requested")
    return wait("The Project Manager asked for changes. The person who sent it works on them.");
  return null;
}

/** The word on a row's button: the decision this person can take there, or that they can only look. */
export function handoffVerb(link: Link, viewer: HandoffViewer): { label: string; acts: boolean } {
  const { actions } = handoffView(link, viewer);
  const verbs: [HandoffAction, string][] = [
    ["approve", "Approve"],
    ["accept", "Accept"],
    ["revise", "Send again"],
    ["self_approve", "Hand on"],
    ["request", "Request"],
  ];
  const found = verbs.find(([action]) => actions.includes(action));
  return found ? { label: found[1], acts: true } : { label: "View", acts: false };
}

/** The three turns of a handoff and how far it is; null when it was turned down or never asked for. */
export function handoffTurns(state: string): { label: string; done: boolean; now: boolean }[] | null {
  const reached = { submitted: 1, approved: 2, accepted: 3 }[state];
  if (reached === undefined) return null;
  return ["Requested", "Approved", "Accepted"].map((label, i) => ({ label, done: i < reached, now: i === reached }));
}
