import { afterEach, describe, expect, it, vi } from "vitest";

import apiService from "@/lib/api/core";
import { ApiError } from "@/types/api";

import { buildApprovalDecision, dswAgentChat, parseAgentDelta, parseAskOptions, parseStudyRecord } from "./agent-chat";

describe("agent-chat parsers", () => {
  it("parses recorded Study Record items matching the backend chat contract", () => {
    const raw = {
      id: "rec-1",
      seq: 4,
      study_id: "proj-1",
      workspace_id: "ws-1",
      kind: "approval.requested",
      object_id: null,
      object_kind: null,
      version: null,
      status: null,
      refs: [{ kind: "data.finding", id: "f-1", version: 1 }],
      based_on: [],
      labels: [],
      payload: {
        v: 1,
        type: "approval.requested",
        summary: "Agent asks you: What is one row?",
        turn_id: "turn-1",
        role: "assistant",
        model: "stage-model",
        call_id: "q1",
        tool: "ask_researcher",
        question: "What is one row?",
        kind: "fact",
        context: { seen: "Columns include client_id and call_id.", refs: ["f-1"] },
        options: [
          { label: "one client", consequence: "Deduplicate by client_id.", recommended: true },
          { label: "one call", consequence: "Rows repeat per client.", recommended: false },
        ],
        explanation: "Only the dataset owner knows the unit of observation.",
        responses: ["choose", "answer", "clarify", "delegate", "defer"],
      },
      actor: { kind: "agent", user_id: "u-1", label: "assistant:stage-model" },
      created_at: "2026-12-09T10:00:00Z",
    };

    const parsed = parseStudyRecord(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.seq).toBe(4);
    expect(parsed?.kind).toBe("approval.requested");
    expect(parsed?.actor.label).toBe("assistant:stage-model");
    expect(parsed?.refs).toEqual([{ kind: "data.finding", id: "f-1", version: 1 }]);
    expect(parseAskOptions(parsed?.payload.options)).toEqual([
      { label: "one client", consequence: "Deduplicate by client_id.", recommended: true },
      { label: "one call", consequence: "Rows repeat per client.", recommended: false },
    ]);
  });

  it("returns null on malformed study records and delta frames", () => {
    expect(parseStudyRecord(null)).toBeNull();
    expect(parseStudyRecord({ id: "x" })).toBeNull();
    expect(parseAgentDelta(null)).toBeNull();
    expect(parseAgentDelta({ text: "hi" })).toBeNull();

    const delta = parseAgentDelta({
      v: 1,
      type: "message.delta",
      turn_id: "t-1",
      role: "assistant",
      model: "stage-model",
      text: "Hello ",
    });
    expect(delta).toEqual({
      v: 1,
      type: "message.delta",
      summary: undefined,
      turn_id: "t-1",
      role: "assistant",
      model: "stage-model",
      text: "Hello ",
    });
  });
});

describe("buildApprovalDecision", () => {
  it("builds exact ask_researcher payloads for choose, answer, clarify, delegate, and defer", () => {
    expect(buildApprovalDecision({ kind: "ask", callId: "q1", response: "choose", answer: "one client" })).toEqual({
      call_id: "q1",
      approve: true,
      response: "choose",
      answer: "one client",
    });

    expect(
      buildApprovalDecision({ kind: "ask", callId: "q1", response: "answer", answer: "  one customer visit  " }),
    ).toEqual({
      call_id: "q1",
      approve: true,
      response: "answer",
      answer: "one customer visit",
    });

    expect(
      buildApprovalDecision({ kind: "ask", callId: "q1", response: "clarify", answer: "Which column is the key?" }),
    ).toEqual({
      call_id: "q1",
      approve: true,
      response: "clarify",
      answer: "Which column is the key?",
    });

    // delegate and defer MUST omit `answer` (backend validates min_length=1 when present)
    expect(buildApprovalDecision({ kind: "ask", callId: "q1", response: "delegate" })).toEqual({
      call_id: "q1",
      approve: true,
      response: "delegate",
    });
    expect(buildApprovalDecision({ kind: "ask", callId: "q1", response: "defer" })).toEqual({
      call_id: "q1",
      approve: true,
      response: "defer",
    });
  });

  it("builds non-question tool approvals without response or answer fields", () => {
    expect(buildApprovalDecision({ kind: "tool", callId: "c1", approve: true })).toEqual({
      call_id: "c1",
      approve: true,
    });
    expect(
      buildApprovalDecision({
        kind: "tool",
        callId: "c1",
        approve: true,
        prediction: "  Two displacement values will convert to cu in. ",
      }),
    ).toEqual({
      call_id: "c1",
      approve: true,
      prediction: "Two displacement values will convert to cu in.",
    });
    expect(
      buildApprovalDecision({
        kind: "tool",
        callId: "c1",
        approve: false,
        prediction: "ignored on reject",
      }),
    ).toEqual({
      call_id: "c1",
      approve: false,
    });
  });
});

describe("dswAgentChat HTTP routes", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls the workspace session, turn, message, approval, mode, and cancel routes", async () => {
    const postSpy = vi.spyOn(apiService, "post").mockResolvedValue({ data: { success: true, data: {} } } as never);
    const getSpy = vi.spyOn(apiService, "get").mockResolvedValue({
      data: {
        success: true,
        data: [{ id: "s1", workspace_id: "ws-1", mode: "together", role: "assistant", status: "idle", turn_id: null }],
      },
    } as never);

    const sessions = await dswAgentChat.listSessions("p1", "ws-1");
    expect(sessions).toHaveLength(1);
    expect(getSpy).toHaveBeenCalledWith("/projects/p1/workspaces/ws-1/sessions", undefined, { signal: undefined });

    await dswAgentChat.openSession("p1", "ws-1", { mode: "guided", role: "assistant" });
    expect(postSpy).toHaveBeenCalledWith("/projects/p1/workspaces/ws-1/sessions", {
      mode: "guided",
      role: "assistant",
    });

    await dswAgentChat.sendTurn("p1", "ws-1", "s1", "Work through the data stage");
    expect(postSpy).toHaveBeenCalledWith("/projects/p1/workspaces/ws-1/sessions/s1/turns", {
      text: "Work through the data stage",
    });

    await dswAgentChat.sendMessage("p1", "ws-1", "s1", "Also check duplicates");
    expect(postSpy).toHaveBeenCalledWith("/projects/p1/workspaces/ws-1/sessions/s1/messages", {
      text: "Also check duplicates",
    });

    await dswAgentChat.decideApprovals("p1", "ws-1", "s1", [
      buildApprovalDecision({ kind: "ask", callId: "q1", response: "choose", answer: "one client" }),
    ]);
    expect(postSpy).toHaveBeenCalledWith("/projects/p1/workspaces/ws-1/sessions/s1/approvals", {
      decisions: [{ call_id: "q1", approve: true, response: "choose", answer: "one client" }],
    });

    await dswAgentChat.changeMode("p1", "ws-1", "s1", "auto", "Routine cleanup");
    expect(postSpy).toHaveBeenCalledWith("/projects/p1/workspaces/ws-1/sessions/s1/mode", {
      mode: "auto",
      reason: "Routine cleanup",
    });

    await dswAgentChat.cancelTurn("p1", "ws-1", "s1");
    expect(postSpy).toHaveBeenCalledWith("/projects/p1/workspaces/ws-1/sessions/s1/cancel", {});
  });

  it("returns null from listSessions on 404/405 for backwards compatibility", async () => {
    vi.spyOn(apiService, "get").mockRejectedValue(new ApiError(404, "NOT_FOUND", "Not found"));
    await expect(dswAgentChat.listSessions("p1", "ws-1")).resolves.toBeNull();
  });
});
