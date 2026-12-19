import { beforeEach, describe, expect, it, vi } from "vitest";

import { type AgentSessionItem, dswAgentChat } from "@/lib/api/services/dsw";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { ApiError } from "@/types/api";

import { EMPTY_RESEARCH_QUESTION } from "../question-run-fields";
import {
  type QuestionRunDraft,
  questionRunDraftKey,
  readQuestionRunDraft,
  writeQuestionRunDraft,
} from "./question-run-draft";
import {
  ensureQuestionRun,
  matchesSavedFields,
  type QuestionRunSetup,
  saveQuestionRunStep,
} from "./question-run-setup";
import { startQuestionAgent } from "./start-question-agent";

vi.mock("@/lib/api/services/dsw", () => ({
  dswAgentChat: { listSessions: vi.fn(), openSession: vi.fn(), sendTurn: vi.fn() },
}));
vi.mock("@/lib/api/services/stage-runs", () => ({ stageRuns: { history: vi.fn(), start: vi.fn(), detail: vi.fn() } }));
const run = {
  id: "run-b",
  workspace_id: "ws",
  number: 2,
  title: "Research",
  status: "running",
  started_by: "user",
  question_intake: {
    mode: "literature_only" as const,
    objective: "Research",
    public_sources: "selected_only" as const,
    documents: [],
  },
  workspace: { id: "ws", kind: "question", name: "Hypothesis" },
};
const session: AgentSessionItem = {
  id: "newest",
  workspace_id: "ws",
  role: "assistant",
  status: "idle",
  turn_id: null,
  mode: "guided",
};
const timeout = new ApiError(0, "TIMEOUT", "Timed out");
beforeEach(() => vi.clearAllMocks());

describe("HSW setup recovery", () => {
  it("restores draft and pending mutations after unmount with user/workspace isolation", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    const key = questionRunDraftKey("user", "project", "ws");
    const draft: QuestionRunDraft = {
      version: 1,
      setup: { run, saved: { intake: "saved" }, pending: { question: "pending" } },
      form: {
        step: 3,
        title: "Research",
        purpose: "Problem",
        researchScope: "Same day",
        decisionUse: "",
        answerA: "",
        answerB: "",
        initialQuestion: { ...EMPTY_RESEARCH_QUESTION, family: "associate", text: "Original question" },
        questionSource: "dsw_link",
        selectedLinkId: "link",
        publicSources: "selected_only",
      },
    };
    writeQuestionRunDraft(storage, key, draft);
    const remounted = readQuestionRunDraft(storage, key);
    expect(remounted).toEqual(draft);
    expect(remounted).not.toBe(draft);
    expect(readQuestionRunDraft(storage, questionRunDraftKey("other", "project", "ws"))).toBeNull();
  });

  it("reconciles a committed question after timeout without another POST", async () => {
    const setup: QuestionRunSetup = { run, saved: {} };
    const payload = { text: "Question", targets: { x: ["visits"], y: ["churn"] } };
    const post = vi.fn().mockRejectedValue(timeout);
    await expect(saveQuestionRunStep(setup, "question", payload, post)).rejects.toBe(timeout);
    // biome-ignore lint/nursery/noMisusedPromises: The reconciliation callback is awaited by saveQuestionRunStep.
    await saveQuestionRunStep(setup, "question", payload, post, async () =>
      matchesSavedFields(payload, { ...payload, id: "q1" }),
    );
    expect(post).toHaveBeenCalledTimes(1);
    expect(setup.pending?.question).toBeUndefined();
  });

  it("does not interpret an empty read as proof that an in-flight mutation failed", async () => {
    const setup: QuestionRunSetup = { run, saved: {} };
    const post = vi.fn().mockRejectedValue(timeout);
    await expect(saveQuestionRunStep(setup, "intake", { problem: "P" }, post)).rejects.toBe(timeout);
    // biome-ignore lint/nursery/noMisusedPromises: The reconciliation callback is awaited by saveQuestionRunStep.
    await expect(saveQuestionRunStep(setup, "intake", { problem: "P" }, post, async () => false)).rejects.toThrow(
      "unknown outcome",
    );
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("does not POST when the recovery journal cannot be persisted", async () => {
    const post = vi.fn();
    const setup: QuestionRunSetup = { run, saved: {} };
    await expect(
      saveQuestionRunStep(setup, "intake", {}, post, undefined, () => {
        throw new Error("Quota");
      }),
    ).rejects.toThrow("Quota");
    expect(post).not.toHaveBeenCalled();
    expect(setup.pending?.intake).toBeUndefined();
  });

  it("reads saved runs and refuses duplicate creation after a lost response", async () => {
    vi.mocked(stageRuns.history).mockResolvedValue({ data: [] } as never);
    vi.mocked(stageRuns.start).mockRejectedValue(timeout);
    const setup: QuestionRunSetup = { run: null, saved: {} };
    const request = { title: "Research", question_intake: run.question_intake };
    await expect(ensureQuestionRun("p", "ws", setup, request, vi.fn(), "user")).rejects.toBe(timeout);
    vi.mocked(stageRuns.history).mockResolvedValue({
      data: [
        run,
        { ...run, id: "other-user", started_by: "other" },
        { ...run, id: "other-policy", question_intake: { ...run.question_intake, public_sources: "search_allowed" } },
      ],
    } as never);
    await expect(ensureQuestionRun("p", "ws", setup, request, vi.fn(), "user")).rejects.toMatchObject({
      candidates: [run],
    });
    expect(stageRuns.start).toHaveBeenCalledTimes(1);
    expect(setup.run).toBeNull(); // A matching title is not sufficient to silently adopt another run.
  });

  it("opens the newest run-scoped assistant without changing workspace mode", async () => {
    vi.mocked(dswAgentChat.listSessions).mockResolvedValue([]);
    vi.mocked(dswAgentChat.openSession).mockResolvedValue({ data: session } as never);
    vi.mocked(dswAgentChat.sendTurn).mockResolvedValue({ data: { turn_id: "t" } } as never);
    await startQuestionAgent("p", "ws", "run-b", { run, saved: {} }, vi.fn());
    expect(dswAgentChat.openSession).toHaveBeenCalledWith("p", "ws", { mode: null, role: "assistant" }, "run-b");
    vi.mocked(dswAgentChat.listSessions).mockResolvedValue([{ ...session, id: "oldest" }, session]);
    await startQuestionAgent("p", "ws", "run-b", { run, saved: {} }, vi.fn());
    expect(dswAgentChat.sendTurn).toHaveBeenLastCalledWith("p", "ws", "newest", expect.any(String), "run-b");
  });

  it("does not restart a completed turn after sendTurn timeout", async () => {
    vi.mocked(dswAgentChat.listSessions).mockResolvedValue([session]);
    vi.mocked(dswAgentChat.sendTurn).mockRejectedValue(timeout);
    const setup: QuestionRunSetup = { run, saved: {} };
    await expect(startQuestionAgent("p", "ws", "run-b", setup, vi.fn())).rejects.toBe(timeout);
    vi.mocked(dswAgentChat.listSessions).mockResolvedValue([{ ...session, status: "idle", turn_id: "completed-turn" }]);
    vi.mocked(stageRuns.detail).mockResolvedValue({
      data: {
        records: [{ kind: "turn.started", payload: { role: "assistant", turn_id: "completed-turn" } }],
        next_after: null,
      },
    } as never);
    await startQuestionAgent("p", "ws", "run-b", setup, vi.fn());
    expect(dswAgentChat.sendTurn).toHaveBeenCalledTimes(1);
    expect(setup.pending?.agent).toBeUndefined();
  });

  it("does not report success when runtime creation left an idle session with only an allocated turn ID", async () => {
    vi.mocked(dswAgentChat.listSessions).mockResolvedValue([{ ...session, turn_id: "allocated-only" }]);
    vi.mocked(stageRuns.detail).mockResolvedValue({ data: { records: [], next_after: null } } as never);
    const setup: QuestionRunSetup = { run, saved: {}, pending: { agent: "pending" } };
    await expect(startQuestionAgent("p", "ws", "run-b", setup, vi.fn())).rejects.toThrow("no confirmed start record");
    expect(setup.saved.agent).toBeUndefined();
    expect(setup.pending?.agent).toBe("pending");
    expect(dswAgentChat.sendTurn).not.toHaveBeenCalled();
  });

  it("reads all record pages and ignores a turn from another session", async () => {
    vi.mocked(dswAgentChat.listSessions).mockResolvedValue([{ ...session, turn_id: "completed-turn" }]);
    vi.mocked(stageRuns.detail)
      .mockResolvedValueOnce({
        data: {
          records: [{ kind: "turn.started", payload: { role: "assistant", turn_id: "another-turn" } }],
          next_after: 200,
        },
      } as never)
      .mockResolvedValueOnce({
        data: {
          records: [{ kind: "turn.started", payload: { role: "assistant", turn_id: "completed-turn" } }],
          next_after: null,
        },
      } as never);
    const setup: QuestionRunSetup = { run, saved: {} };
    await startQuestionAgent("p", "ws", "run-b", setup, vi.fn());
    expect(stageRuns.detail).toHaveBeenLastCalledWith("p", "ws", "run-b", 200);
    expect(setup.saved.agent).toBeDefined();
    expect(dswAgentChat.sendTurn).not.toHaveBeenCalled();
  });
});
