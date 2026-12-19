import { beforeEach, describe, expect, it, vi } from "vitest";

import { type AgentSessionItem, dswAgentChat } from "@/lib/api/services/dsw";
import { ApiError, type ApiResult } from "@/types/api";

import { submitWorkspaceTurn } from "./workspace-turn";

vi.mock("@/lib/api/services/dsw", () => ({
  dswAgentChat: { sendTurn: vi.fn(), sendMessage: vi.fn(), listSessions: vi.fn() },
}));

const chat = vi.mocked(dswAgentChat);
const busy = new ApiError(409, "SESSION_BUSY", "The session is running");
const stopped = new ApiError(409, "NOT_RUNNING", "No active turn");
const session: AgentSessionItem = {
  id: "s",
  workspace_id: "w",
  role: "assistant",
  mode: "together",
  status: "running",
  turn_id: "t",
};
const request = {
  projectId: "p",
  workspaceId: "w",
  sessionId: "s",
  runId: "r",
  text: "Check the missing values",
  startOnly: false,
  running: false,
  signal: new AbortController().signal,
  sync: vi.fn(),
};

function ok<T>(data: T): ApiResult<T> {
  return { success: true, data, message: "", meta: { request_id: "req", pagination: null } };
}

describe("workspace turn submission", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    chat.sendTurn.mockResolvedValue(ok({ turn_id: "next" }));
    chat.listSessions.mockResolvedValue([session]);
    chat.sendMessage.mockResolvedValue(ok({ queued: true, turn_id: "t" }));
  });

  it("resyncs a duplicate Start without sending its prompt as a message", async () => {
    chat.sendTurn.mockRejectedValueOnce(busy);
    await submitWorkspaceTurn({ ...request, startOnly: true });
    expect(request.sync).toHaveBeenCalledWith("running", "t");
    expect(chat.sendTurn).toHaveBeenCalledTimes(1);
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it("queues a rejected instruction once on the same run and session", async () => {
    chat.sendTurn.mockRejectedValueOnce(busy);
    await submitWorkspaceTurn(request);
    expect(chat.listSessions).toHaveBeenCalledWith("p", "w", request.signal, "r");
    expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith("p", "w", "s", request.text, "r");
  });

  it("starts a turn after a queue request was explicitly rejected", async () => {
    chat.sendMessage.mockRejectedValueOnce(stopped);
    await submitWorkspaceTurn({ ...request, running: true });
    expect(chat.sendTurn).toHaveBeenCalledTimes(1);
    expect(request.sync).toHaveBeenCalledWith("running", "next");
  });

  it("does not send to a different running session or bypass approval", async () => {
    chat.sendTurn.mockRejectedValueOnce(busy);
    chat.listSessions.mockResolvedValueOnce([
      { ...session, id: "other" },
      { ...session, status: "waiting_approval" },
    ]);
    await expect(submitWorkspaceTurn(request)).rejects.toBe(busy);
    expect(request.sync).toHaveBeenCalledWith("waiting_approval", "t");
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it("does not retry an ambiguous network failure", async () => {
    chat.sendMessage.mockRejectedValueOnce(new Error("Connection lost"));
    await expect(submitWorkspaceTurn({ ...request, running: true })).rejects.toThrow("Connection lost");
    expect(chat.sendTurn).not.toHaveBeenCalled();
  });

  it("stops recovery when the selected run changes", async () => {
    const controller = new AbortController();
    chat.sendTurn.mockRejectedValueOnce(busy);
    chat.listSessions.mockImplementationOnce(async () => {
      controller.abort();
      return [session];
    });
    await submitWorkspaceTurn({ ...request, signal: controller.signal });
    expect(request.sync).not.toHaveBeenCalled();
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });
});
