import type { TokenRequest } from "@/lib/api/services/fetch-workspace-settings";
import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl } from "@/lib/projects/project-url";

import type { HandoffViewer } from "./handoff-link";
import type { InboxItem } from "./use-project-inbox";

/** A request for a higher monthly token limit, as a row of Needs you: it waits for the Project Managers. */
export function tokenInboxItem(
  projectId: string,
  request: TokenRequest,
  viewer: Pick<HandoffViewer, "userId" | "canManage">,
): InboxItem {
  const own = viewer.userId !== null && request.requested_by_user_id === viewer.userId;
  const decides = viewer.canManage;
  const who = own ? "You" : request.requested_by;
  const row = {
    id: `tokens:${request.id}`,
    kind: "tokens" as const,
    workspaceId: "",
    workspaceName: "Spending",
    workspaceKind: "other" as const,
    // the request itself: it belongs to no run
    runId: request.id,
    runTag: "",
    detail: request.message ? `${who}: ${request.message}` : `${who} asked for a higher monthly limit`,
    updatedAt: request.decided_at ?? request.created_at,
    href: projectUrl(projectRefOf(projectId), "/needs-you"),
  };
  if (request.status === "open")
    return {
      ...row,
      title: decides ? "Answer a request for more tokens" : "More tokens requested",
      statusLabel: decides ? "Waiting for you" : "Waiting for Project Manager",
      state: "pending",
      mine: decides,
    };
  const approved = request.status === "approved";
  return {
    ...row,
    title: approved ? "More tokens given" : "Request for more tokens turned down",
    statusLabel: approved ? "Approved" : "Turned down",
    state: approved ? "approved" : "rejected",
    mine: own || (viewer.userId !== null && request.decided_by_user_id === viewer.userId),
  };
}
