import { describe, expect, it } from "vitest";

import type { ApprovalRequestItem, TimelineItem } from "../data-studio/timeline-reducer";
import { lastPublicationDeclined } from "./publication-request";

function request(tool: string, state: ApprovalRequestItem["state"]) {
  return { kind: "approval_request", tool, state } as TimelineItem;
}

describe("lastPublicationDeclined", () => {
  it("holds until a new request to publish is made", () => {
    const declined = [request("question_request_handoff", "rejected"), request("propose_phase_change", "approved")];
    expect(lastPublicationDeclined(declined)).toBe(true);
    expect(lastPublicationDeclined([...declined, request("question_request_handoff", "open")])).toBe(false);
    expect(lastPublicationDeclined([...declined, request("question_request_handoff", "approved")])).toBe(false);
  });

  it("ignores other declined requests", () => {
    expect(lastPublicationDeclined([request("propose_phase_change", "rejected")])).toBe(false);
    expect(lastPublicationDeclined([])).toBe(false);
  });
});
