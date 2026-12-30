import { describe, expect, it } from "vitest";

import type { TokenRequest } from "@/lib/api/services/fetch-workspace-settings";

import { tokenInboxItem } from "./token-inbox";

const request = (over: Partial<TokenRequest> = {}): TokenRequest => ({
  id: "t1",
  status: "open",
  requested_by_user_id: "r",
  requested_by: "Linh",
  message: "Two designs left",
  created_at: "2026-12-28T02:00:00Z",
  asked_at: "2026-12-28T02:00:00Z",
  decided_by_user_id: null,
  decided_by: null,
  decided_at: null,
  reason: null,
  token_limit: null,
  ...over,
});
const manager = { userId: "m", canManage: true };
const researcher = { userId: "r", canManage: false };

describe("tokenInboxItem", () => {
  it("waits for the Project Manager, not for who asked", () => {
    expect(tokenInboxItem("p", request(), manager)).toMatchObject({
      state: "pending",
      mine: true,
      statusLabel: "Waiting for you",
      detail: "Linh: Two designs left",
    });
    expect(tokenInboxItem("p", request({ message: null }), researcher)).toMatchObject({
      mine: false,
      statusLabel: "Waiting for Project Manager",
      detail: "You asked for a higher monthly limit",
    });
  });

  it("stays as a decision of who asked and who answered", () => {
    const answered = request({ status: "rejected", decided_by_user_id: "m" });
    expect(tokenInboxItem("p", answered, researcher)).toMatchObject({ state: "rejected", mine: true });
    expect(tokenInboxItem("p", answered, manager).mine).toBe(true);
    expect(tokenInboxItem("p", answered, { userId: "other", canManage: true }).mine).toBe(false);
  });
});
