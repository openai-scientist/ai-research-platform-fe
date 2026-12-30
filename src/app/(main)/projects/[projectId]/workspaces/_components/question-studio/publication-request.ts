import type { TimelineItem } from "../data-studio/timeline-reducer";

/** The tool the agent asks the researcher to publish the handoff with. */
const PUBLISH_TOOL = "question_request_handoff";

export const PUBLISH_AGAIN_PROMPT =
  "I declined the earlier publication request so the package could be revised. I now want publication reconsidered: preview the current handoff and, if it can be published, ask me again to approve publishing it. If something still blocks it, say what and whose part it is.";

/** Whether the researcher declined the latest request to publish the handoff, with none open or approved since. */
export function lastPublicationDeclined(items: readonly TimelineItem[]) {
  const last = items.findLast((item) => item.kind === "approval_request" && item.tool === PUBLISH_TOOL);
  return last?.kind === "approval_request" && last.state === "rejected";
}
