import type { WorkspaceLinkRecord, WorkspaceLinkStatus } from "@/lib/api/services/hsw";

/** Who is looking. `canManage` marks a Project Manager, `canWrite` anyone who contributes. */
export interface HandoffViewer {
  userId: string | null;
  canManage: boolean;
  canWrite: boolean;
  /** The project has a Project Manager besides them: they approve nothing they sent themselves. */
  otherManagers: boolean;
}

export type HandoffAction =
  | "request"
  | "self_approve"
  | "approve"
  | "request_changes"
  | "reject"
  | "withdraw"
  | "close"
  | "revise"
  | "accept"
  | "decline";

export type HandoffState = WorkspaceLinkStatus | "none" | "replaced";

export const HANDOFF_STATE: Record<HandoffState, { label: string; tone: "waiting" | "done" | "stopped" }> = {
  none: { label: "Not requested", tone: "waiting" },
  submitted: { label: "Waiting for Project Manager", tone: "waiting" },
  changes_requested: { label: "Changes requested", tone: "waiting" },
  approved: { label: "Waiting to accept", tone: "waiting" },
  accepted: { label: "Accepted", tone: "done" },
  rejected: { label: "Rejected", tone: "stopped" },
  declined: { label: "Declined", tone: "stopped" },
  withdrawn: { label: "Withdrawn", tone: "stopped" },
  replaced: { label: "Publication replaced", tone: "stopped" },
};

/** What a handoff waits for, said to the person it waits for. */
const YOUR_TURN: Partial<Record<HandoffState, string>> = {
  submitted: "Waiting for you",
  approved: "Waiting for you to accept",
};

/** Where a handoff stands, in the words of the one who reads it. */
export function handoffLabel(
  state: HandoffState,
  link: WorkspaceLinkRecord | undefined,
  viewer: Pick<HandoffViewer, "userId" | "canManage" | "otherManagers">,
): string {
  const yours = link && link.status === state && isMyLink(link, viewer) ? YOUR_TURN[state] : undefined;
  return yours ?? HANDOFF_STATE[state].label;
}

export const HANDOFF_TONE_CLASS = {
  waiting: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:text-amber-300",
  done: "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-300",
  stopped: "border-rose-600/30 bg-rose-500/10 text-rose-700 dark:border-rose-400/30 dark:text-rose-300",
} as const;

export const isOpenLink = (link: Pick<WorkspaceLinkRecord, "status">) =>
  link.status === "submitted" || link.status === "changes_requested" || link.status === "approved";

/**
 * Of the requests for one thing, the one that says where it stands: the open one, else the accepted one, else the
 * latest. A request withdrawn after another was accepted takes nothing back.
 */
export function standingLink(links: readonly WorkspaceLinkRecord[]): WorkspaceLinkRecord | undefined {
  return (
    links.find(isOpenLink) ??
    links.find((link) => link.status === "accepted") ??
    [...links].sort((a, b) => (b.requested_at ?? "").localeCompare(a.requested_at ?? ""))[0]
  );
}

/** Where one run stands with one target. */
export function linkForTarget(links: readonly WorkspaceLinkRecord[], runId: string, targetId: string) {
  return standingLink(links.filter((link) => link.source?.run_id === runId && link.target?.workspace_id === targetId));
}

/**
 * The request a person opened by name (from Needs you), else where the run stands now. `past`: a later request
 * took its place, so it is shown as history and nothing can be done from it.
 */
export function shownLink(
  links: readonly WorkspaceLinkRecord[],
  runId: string,
  targetId: string,
  linkId?: string,
): { link: WorkspaceLinkRecord | undefined; past: boolean } {
  const named = linkId ? links.find((link) => link.id === linkId && link.target?.workspace_id === targetId) : undefined;
  if (!named) return { link: linkForTarget(links, runId, targetId), past: false };
  // one run may hand on several things: only a request for the same one, or one still open, takes its place
  const carried = (link: WorkspaceLinkRecord) => new Set(link.items?.map((item) => item.object_id));
  const own = carried(named);
  const same = (link: WorkspaceLinkRecord) => {
    const items = carried(link);
    return items.size === own.size && [...items].every((id) => own.has(id));
  };
  const current = linkForTarget(
    links.filter((link) => isOpenLink(link) || same(link)),
    runId,
    targetId,
  );
  return { link: named, past: named.id !== current?.id };
}

/** The target to show first: one with an open request, else the default (first) workspace. */
export function focusTargetId(links: readonly WorkspaceLinkRecord[], runId: string, targetIds: readonly string[]) {
  const open = targetIds.find((id) => {
    const link = linkForTarget(links, runId, id);
    return link && isOpenLink(link);
  });
  return open ?? targetIds[0] ?? "";
}

/** The request that says where a run stands: the one named, else the one of the target shown first. */
export function runLink(
  links: readonly WorkspaceLinkRecord[],
  runId: string,
  targetIds: readonly string[],
  linkId?: string,
): WorkspaceLinkRecord | undefined {
  const named = linkId ? links.find((link) => link.id === linkId) : undefined;
  return named ?? linkForTarget(links, runId, focusTargetId(links, runId, targetIds));
}

/**
 * What one member sees of one finished run and one target workspace. `replaced`: the publication the link names
 * has a newer version, so the link no longer stands for this handoff.
 */
export function handoffView(
  link: Pick<WorkspaceLinkRecord, "status" | "requested_by" | "decision"> | undefined,
  viewer: HandoffViewer,
  replaced = false,
): { state: HandoffState; actions: HandoffAction[] } {
  const mine = Boolean(viewer.userId) && link?.requested_by === viewer.userId;
  const allow = (state: HandoffState, actions: HandoffAction[]) => ({
    state,
    actions: viewer.canWrite ? actions : [],
  });

  // A request whose sender left would stay open for good and block a new one: a manager may close it.
  const others: HandoffAction[] = viewer.canManage ? ["close"] : [];

  if (link && replaced) return allow("replaced", isOpenLink(link) ? (mine ? ["withdraw"] : others) : []);

  switch (link?.status) {
    case "submitted":
      if (viewer.canManage && !(mine && viewer.otherManagers))
        return allow("submitted", ["approve", "request_changes", "reject"]);
      return allow("submitted", mine ? ["withdraw"] : []);
    case "changes_requested":
      return allow("changes_requested", mine ? ["revise", "withdraw"] : others);
    case "approved":
      return allow("approved", mine ? ["accept", "decline"] : others);
    case "accepted":
      return allow("accepted", []);
    default:
      // who turned it down is not asked to approve it in the next breath: its sender may ask again
      if (link?.status === "rejected" && !mine && viewer.userId && link.decision?.by === viewer.userId)
        return allow("rejected", []);
      return allow(link?.status ?? "none", [viewer.canManage && !viewer.otherManagers ? "self_approve" : "request"]);
  }
}

/** A run or request with no known person behind it counts as everyone's. */
export const isOwnOrUnknown = (personId: string | null | undefined, viewer: Pick<HandoffViewer, "userId">) =>
  !personId || personId === viewer.userId;

/** Whether an open link waits on this member (a closed one: whether they took part in it). */
export function isMyLink(
  link: WorkspaceLinkRecord,
  viewer: Pick<HandoffViewer, "userId" | "canManage" | "otherManagers">,
) {
  if (link.status === "submitted")
    return viewer.canManage && !(link.requested_by === viewer.userId && viewer.otherManagers);
  if (link.status === "changes_requested" || link.status === "approved") return link.requested_by === viewer.userId;
  return link.requested_by === viewer.userId || link.decision?.by === viewer.userId;
}
