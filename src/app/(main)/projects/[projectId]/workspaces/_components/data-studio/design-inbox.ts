import type { Assignment, DesignReview } from "@/lib/api/services/fetch-design";
import { projectRefOf } from "@/lib/projects/project-ref";
import { designUrl } from "@/lib/projects/project-url";

import type { InboxItem } from "./use-project-inbox";

/** A question a member was given to design, until they submit a design of it. */
export function assignedInboxItem(
  projectId: string,
  workspaceId: string,
  given: Assignment,
  userId: string | null,
): InboxItem | null {
  if (!given.open || !given.design_id) return null;
  const mine = userId !== null && given.assignee_user_id === userId;
  return {
    id: `assigned:${given.question_key}`,
    kind: "design",
    workspaceId,
    workspaceName: "Design",
    workspaceKind: "design",
    runId: given.run_id ?? "",
    runTag: "",
    title: "Design a question",
    detail: `${given.question ?? "A research question"}${given.due ? ` · due ${given.due}` : ""}`,
    statusLabel: mine ? "Assigned to you" : "Assigned",
    href: designUrl(projectRefOf(projectId), given.design_id, given.run_id),
    state: "pending",
    mine,
  };
}

/** What a submitted design asks of this person, as a row of Needs you; null when nothing is left to say. */
export function designInboxItem(
  projectId: string,
  workspaceId: string,
  review: DesignReview,
  userId: string | null,
  /** Every submitted design: those of one run are handed on together. */
  all: readonly DesignReview[] = [review],
): InboxItem | null {
  const own = userId !== null && review.submitted_by === userId;
  const row = {
    id: `design:${review.id}`,
    kind: "design" as const,
    workspaceId,
    workspaceName: "Design",
    workspaceKind: "other" as const,
    runId: review.run_id ?? "",
    runTag: review.run_number === null ? "" : `#${String(review.run_number).padStart(3, "0")}`,
    detail: review.title ?? "Untitled design",
    updatedAt: review.decided_at ?? review.submitted_at,
    href: designUrl(projectRefOf(projectId), review.id, review.run_id),
  };
  const decidedByMe = userId !== null && review.decided_by === userId;
  switch (review.status) {
    case "proposed":
      // A run that ended takes no decision any more.
      if (!review.open) return null;
      return {
        ...row,
        title: "Review a design",
        statusLabel: review.can_approve ? "Waiting for you" : "Waiting for Project Manager",
        state: "pending",
        mine: review.can_approve,
      };
    case "rejected":
      if (!review.open)
        return {
          ...row,
          title: "Design returned",
          statusLabel: "Returned",
          state: "rejected",
          mine: own || decidedByMe,
        };
      return { ...row, title: "Revise a returned design", statusLabel: "Returned", state: "pending", mine: own };
    case "committed": {
      // handing on finishes the run, so locked plans of an open run are still to be handed on: one row for the run
      const run = all.filter((other) => review.run_id !== null && other.run_id === review.run_id);
      const ready = review.open && run.every((other) => other.status === "committed");
      if (ready && run[0]?.id === review.id)
        return {
          ...row,
          title: "Hand a locked plan on to Execution",
          statusLabel: "Ready to hand off",
          state: "pending",
          mine: own,
        };
      return { ...row, title: "Design approved", statusLabel: "Locked", state: "approved", mine: own || decidedByMe };
    }
    default:
      return null;
  }
}
