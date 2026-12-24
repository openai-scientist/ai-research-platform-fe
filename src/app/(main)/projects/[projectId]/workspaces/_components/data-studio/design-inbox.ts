import type { DesignReview } from "@/lib/api/services/fetch-design";
import { projectRefOf } from "@/lib/projects/project-ref";
import { designUrl } from "@/lib/projects/project-url";

import type { InboxItem } from "./use-project-inbox";

/** What a submitted design asks of this person, as a row of Needs you; null when nothing is left to say. */
export function designInboxItem(
  projectId: string,
  workspaceId: string,
  review: DesignReview,
  userId: string | null,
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
        statusLabel: "Waiting for Project Manager",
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
    case "committed":
      return { ...row, title: "Design approved", statusLabel: "Locked", state: "approved", mine: own || decidedByMe };
    default:
      return null;
  }
}
