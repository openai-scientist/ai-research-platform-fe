import { describe, expect, it } from "vitest";

import type { DataProgressResponse, StudyRecordItem } from "@/lib/api/services/dsw";
import type { DataStep } from "@/lib/api/services/fetch-data-threads";

import {
  type ApprovalRequestItem,
  type AskQuestionItem,
  computeFollowState,
  deriveUnifiedComposerReason,
  deriveUnifiedStudioStatus,
  findLatestCanvasSelection,
  INITIAL_TIMELINE_STATE,
  mergeTimelineWithExplore,
  reduceAgentDelta,
  reduceStudyRecord,
  type ToolCardItem,
} from "./timeline-reducer";

const makeRecord = (
  seq: number,
  kind: string,
  payload: Record<string, unknown>,
  overrides: Partial<StudyRecordItem> = {},
): StudyRecordItem => ({
  id: `rec-${seq}`,
  seq,
  study_id: "proj-1",
  workspace_id: "ws-1",
  kind,
  object_id: null,
  object_kind: null,
  version: null,
  status: null,
  refs: [],
  based_on: [],
  labels: [],
  payload,
  actor: { kind: "agent", user_id: "u-1", label: "assistant:stage-model" },
  created_at: `2026-12-09T10:00:${String(seq).padStart(2, "0")}Z`,
  ...overrides,
});

const makeStep = (id: string, createdAt: string, overrides: Partial<DataStep> = {}): DataStep => ({
  id,
  thread_id: "t-1",
  parent_step_id: null,
  question: `Explore question ${id}`,
  status: "ok",
  message: null,
  code: "df.groupby('cyl')['mpg'].mean()",
  rows: [{ cyl: 4, mpg: 29.3 }],
  row_count: 1,
  columns: ["cyl", "mpg"],
  chart: null,
  refined_goal: { title: "Mean mpg by cylinders" },
  part: "exploration",
  rows_read: 1050,
  with_outcome: true,
  label: "khám phá",
  df_version: "0.7.0",
  created_at: createdAt,
  created_by: "u-1",
  ...overrides,
});

describe("reduceStudyRecord + reduceAgentDelta (backend chat contract)", () => {
  it("replays the real harness ask_researcher -> choose -> tool -> streaming delta -> done flow", () => {
    let state = INITIAL_TIMELINE_STATE;

    // 1. Turn started
    state = reduceStudyRecord(
      state,
      makeRecord(1, "turn.started", {
        v: 1,
        type: "turn.started",
        turn_id: "turn-1",
        role: "assistant",
        model: "stage-model",
        mode: "together",
        text: "Work through the data stage",
      }),
    );
    expect(state.turnStatus).toBe("working");
    expect(state.mode).toBe("together");
    expect(state.items).toHaveLength(1);
    expect(state.items[0]).toMatchObject({ kind: "user_message", text: "Work through the data stage" });

    // 2. ask_researcher question (matches test_chat_contract.py)
    state = reduceStudyRecord(
      state,
      makeRecord(2, "approval.requested", {
        v: 1,
        type: "approval.requested",
        turn_id: "turn-1",
        role: "assistant",
        model: "stage-model",
        call_id: "q1",
        tool: "ask_researcher",
        reason: "approval",
        question: "What is one row?",
        kind: "fact",
        context: { seen: "We see client_id and call_id.", refs: [] },
        options: [
          { label: "one client", consequence: "One row per client.", recommended: true },
          { label: "one call", consequence: "Multiple calls per client.", recommended: false },
        ],
        explanation: "Only the data source knows what one row represents.",
        arguments: { safe_default: "treat each row as an independent observation" },
        responses: ["choose", "answer", "clarify", "delegate", "defer"],
      }),
    );
    expect(state.turnStatus).toBe("waiting_approval");
    expect(state.pendingCallIds).toEqual(["q1"]);
    const askItem = state.items[1] as AskQuestionItem;
    expect(askItem.kind).toBe("ask_question");
    expect(askItem.state).toBe("open");
    expect(askItem.options).toHaveLength(2);
    expect(askItem.safeDefault).toBe("treat each row as an independent observation");

    // 3. turn.finished with waiting_approval
    state = reduceStudyRecord(
      state,
      makeRecord(3, "turn.finished", { turn_id: "turn-1", role: "assistant", status: "waiting_approval" }),
    );
    expect(state.turnStatus).toBe("waiting_approval");

    // 4. approval.decided resolves the card in place
    state = reduceStudyRecord(
      state,
      makeRecord(4, "approval.decided", {
        turn_id: "turn-1",
        role: "assistant",
        call_id: "q1",
        tool: "ask_researcher",
        decision: "approved",
        response: "choose",
        answer: "one client",
      }),
    );
    expect(state.pendingCallIds).toEqual([]);
    expect(state.turnStatus).toBe("working");
    expect((state.items[1] as AskQuestionItem).state).toBe("answered");
    expect((state.items[1] as AskQuestionItem).answerText).toBe("one client");
    expect((state.items[1] as AskQuestionItem).responseKind).toBe("choose");

    // 5. critic.answer_unchecked (observed in harness run when critic model unavailable)
    state = reduceStudyRecord(
      state,
      makeRecord(5, "critic.answer_unchecked", {
        summary: "No critic model configured.",
        question: "What is one row?",
        limitation: "chưa phản biện độc lập",
      }),
    );
    expect(
      state.items.some((item) => item.kind === "critic_card" && item.title === "Answer not independently checked"),
    ).toBe(true);

    // 6. tool.started -> tool.finished updates card in place and updates latestArtifact
    state = reduceStudyRecord(
      state,
      makeRecord(6, "tool.started", {
        turn_id: "turn-1",
        role: "assistant",
        tool: "data_findings",
        call_id: "c-find",
        title: "Read findings",
        why: "Inspect issues found by the check suite",
        phase: "diagnose",
      }),
    );
    const runningTool = state.items[state.items.length - 1] as ToolCardItem;
    expect(runningTool.kind).toBe("tool_card");
    expect(runningTool.status).toBe("running");

    state = reduceStudyRecord(
      state,
      makeRecord(7, "tool.finished", {
        turn_id: "turn-1",
        role: "assistant",
        tool: "data_findings",
        call_id: "c-find",
        status: "ran",
        duration_ms: 420,
      }),
    );
    const finishedTool = state.items.find((i) => i.kind === "tool_card" && i.callId === "c-find") as ToolCardItem;
    expect(finishedTool.status).toBe("ran");
    expect(finishedTool.clickable).toBe(true);
    expect(finishedTool.artifactPhase).toBe(4);
    expect(state.latestArtifact?.selection).toEqual({ kind: "phase", phase: 4, sourceId: finishedTool.id });

    // 7. Streaming deltas accumulate and are replaced by message.done
    state = reduceAgentDelta(state, { type: "message.delta", turn_id: "turn-1", role: "assistant", text: "Thank " });
    state = reduceAgentDelta(state, { type: "message.delta", turn_id: "turn-1", role: "assistant", text: "you!" });
    expect(state.streaming?.text).toBe("Thank you!");

    state = reduceStudyRecord(
      state,
      makeRecord(8, "message.done", {
        turn_id: "turn-1",
        role: "assistant",
        text: "Thank you! I recorded one client per row and checked findings.",
        claim: "exploratory",
      }),
    );
    expect(state.streaming).toBeNull();
    expect(state.items[state.items.length - 1]).toMatchObject({
      kind: "agent_message",
      text: "Thank you! I recorded one client per row and checked findings.",
      claim: "exploratory",
    });

    // 8. usage is silent; turn.finished marks done; duplicate seq is ignored
    const beforeUsageCount = state.items.length;
    state = reduceStudyRecord(state, makeRecord(9, "usage", { requests: 2, input_tokens: 500, output_tokens: 120 }));
    expect(state.items).toHaveLength(beforeUsageCount);

    state = reduceStudyRecord(
      state,
      makeRecord(10, "turn.finished", { turn_id: "turn-1", role: "assistant", status: "done" }),
    );
    expect(state.turnStatus).toBe("done");

    const duplicate = reduceStudyRecord(state, makeRecord(10, "turn.finished", { status: "failed" }));
    expect(duplicate).toBe(state);
  });

  it("handles data-change approvals with impact previews, guided predictions, critic objects, and phase transitions", () => {
    let state = INITIAL_TIMELINE_STATE;
    state = reduceStudyRecord(
      state,
      makeRecord(1, "session.mode_changed", { session_id: "sess-9", from: "together", to: "guided" }),
    );
    expect(state.sessionId).toBe("sess-9");
    expect(state.mode).toBe("guided");

    // Data-change approval with preview metrics
    state = reduceStudyRecord(
      state,
      makeRecord(2, "approval.requested", {
        call_id: "step-1",
        tool: "data_approve_step",
        why: "Convert two cc values to cu in",
        reason: "approval",
        question: "What do you expect to happen?",
        arguments: { step_id: "s-42" },
        preview: {
          rows_changed: { n: 2 },
          rows_dropped: { n: 0 },
          cells_changed: { n: 2 },
          findings_gone: { n: 1 },
          learns: { n: 0 },
        },
      }),
    );
    const approval = state.items.find((i) => i.kind === "approval_request") as ApprovalRequestItem;
    expect(approval.needsPrediction).toBe(true);
    expect(approval.artifactPhase).toBe(5);
    expect(approval.preview?.metrics).toContainEqual({ label: "Cells changed", value: "2" });
    expect(approval.preview?.metrics).toContainEqual({ label: "Learns from data", value: "No (row-local)" });

    // Rejected decision updates the approval card
    state = reduceStudyRecord(
      state,
      makeRecord(3, "approval.decided", {
        call_id: "step-1",
        tool: "data_approve_step",
        decision: "rejected",
      }),
    );
    const updatedApproval = state.items.find((i) => i.kind === "approval_request") as ApprovalRequestItem;
    expect(updatedApproval.state).toBe("rejected");

    // Queued -> delivered user message deduplicates
    state = reduceStudyRecord(
      state,
      makeRecord(4, "user.message.queued", { session_id: "sess-9", text: "Leave outliers untouched" }),
    );
    expect(state.items[state.items.length - 1]).toMatchObject({
      kind: "user_message",
      text: "Leave outliers untouched",
      queued: true,
    });
    state = reduceStudyRecord(state, makeRecord(5, "user.message.delivered", { text: "Leave outliers untouched" }));
    expect(state.items.filter((i) => i.kind === "user_message")).toHaveLength(1);
    expect(state.items[state.items.length - 1]).toMatchObject({
      kind: "user_message",
      text: "Leave outliers untouched",
      queued: false,
    });

    // Phase entered + critic object committed
    state = reduceStudyRecord(state, makeRecord(6, "phase.entered", { phase: "verify", from_phase: "explore" }));
    expect(state.currentPhase).toBe(7);

    state = reduceStudyRecord(
      state,
      makeRecord(
        7,
        "object.committed",
        { data: { state: "done", disagreements: [{ text: "Different imputation" }] } },
        { object_kind: "critic.critique" },
      ),
    );
    expect(state.items[state.items.length - 1]).toMatchObject({
      kind: "critic_card",
      title: "Critic review",
      subtitle: "1 disagreement recorded",
      artifactPhase: 7,
    });
  });

  it("interleaves Explore steps with Study Records by created_at timestamp", () => {
    let state = INITIAL_TIMELINE_STATE;
    state = reduceStudyRecord(
      state,
      makeRecord(1, "turn.started", { text: "Inspect columns" }, { created_at: "2026-12-09T10:00:00Z" }),
    );
    state = reduceStudyRecord(
      state,
      makeRecord(2, "message.done", { text: "Checked columns." }, { created_at: "2026-12-09T10:02:00Z" }),
    );

    const explore = [makeStep("s1", "2026-12-09T10:01:00Z")];
    const merged = mergeTimelineWithExplore(state.items, explore);

    expect(merged.map((item) => item.kind)).toEqual([
      "user_message", // 10:00 agent turn
      "user_message", // 10:01 explore question
      "explore_result", // 10:01 explore result
      "agent_message", // 10:02 agent reply
    ]);
  });
});

describe("follow / selection logic and unified status/composer guards", () => {
  const sampleProgress: DataProgressResponse = {
    phases: [
      { phase: 1, key: "intake", name: "Intake", goal: "", state: "done", current: false, exit: [] },
      { phase: 2, key: "understand", name: "Understand", goal: "", state: "in_progress", current: true, exit: [] },
    ],
    critique: null,
    critique_limitations: [],
    constraints: [],
    readiness: null,
    verification: null,
    label: null,
    coverage: null,
    clean_version: "cv-1",
  };

  it("follows the newest artifact by default and detaches when user selects an older phase or card", () => {
    let state = INITIAL_TIMELINE_STATE;
    state = reduceStudyRecord(
      state,
      makeRecord(1, "tool.finished", { tool: "data_propose_meaning", call_id: "c1", status: "ran" }),
    );
    state = reduceStudyRecord(
      state,
      makeRecord(2, "tool.finished", { tool: "data_findings", call_id: "c2", status: "ran" }),
    );

    const latest = findLatestCanvasSelection(state.items, sampleProgress);
    expect(latest).toEqual({ kind: "phase", phase: 4, sourceId: "rec-2" });

    // Following: shows latest (Phase 4) with no Follow button
    const followingState = computeFollowState({
      following: true,
      manualSelection: null,
      latestSelection: latest,
    });
    expect(followingState.effective).toEqual(latest);
    expect(followingState.showFollowButton).toBe(false);

    // User clicks older Phase 2 card: detaches and shows "Follow the agent"
    const detachedState = computeFollowState({
      following: false,
      manualSelection: { kind: "phase", phase: 2, sourceId: "rec-1" },
      latestSelection: latest,
    });
    expect(detachedState.effective).toEqual({ kind: "phase", phase: 2, sourceId: "rec-1" });
    expect(detachedState.showFollowButton).toBe(true);

    // User picks the same phase/card as latest: Follow button hides
    const reAligned = computeFollowState({
      following: false,
      manualSelection: { kind: "phase", phase: 4, sourceId: "rec-2" },
      latestSelection: latest,
    });
    expect(reAligned.showFollowButton).toBe(false);
  });

  it("derives unified status and returns at most one blocking composer reason", () => {
    expect(
      deriveUnifiedStudioStatus({
        phase: "ready",
        broken: false,
        turnStatus: "working",
        hasPendingApproval: false,
        exploreWorking: false,
        allPhasesDone: false,
      }),
    ).toEqual({ kind: "working", label: "Agent working", pulse: true });

    expect(
      deriveUnifiedStudioStatus({
        phase: "ready",
        broken: false,
        turnStatus: "working",
        hasPendingApproval: true,
        exploreWorking: false,
        allPhasesDone: false,
      }),
    ).toEqual({ kind: "needs_you", label: "Needs you", pulse: true });

    expect(
      deriveUnifiedComposerReason({
        phase: "ready",
        broken: false,
        canWrite: true,
        target: "agent",
        hasPendingApproval: true,
        agentModelUnavailable: true,
        formulatorUnavailable: false,
      }),
    ).toEqual({ text: "The data agent is waiting for your answer above.", tone: "muted" });

    expect(
      deriveUnifiedComposerReason({
        phase: "ready",
        broken: false,
        canWrite: true,
        target: "agent",
        hasPendingApproval: false,
        agentModelUnavailable: true,
        formulatorUnavailable: false,
      }),
    ).toEqual({ text: "No agent model is configured on this server.", tone: "error" });

    // Explore target stays open even while Data agent waits for an answer
    expect(
      deriveUnifiedComposerReason({
        phase: "ready",
        broken: false,
        canWrite: true,
        target: "explore",
        hasPendingApproval: true,
        agentModelUnavailable: true,
        formulatorUnavailable: false,
      }),
    ).toBeNull();
  });
});
