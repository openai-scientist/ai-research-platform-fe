import { describe, expect, it } from "vitest";

import type { DataProgressResponse, ProgressPhaseItem, StudyRecordItem } from "@/lib/api/services/dsw";

import {
  type ApprovalRequestItem,
  type AskQuestionItem,
  askLeftForLater,
  computeFollowState,
  deriveHeaderPhaseSummary,
  deriveUnifiedComposerReason,
  deriveUnifiedStudioStatus,
  findLatestCanvasSelection,
  INITIAL_TIMELINE_STATE,
  reduceAgentDelta,
  reduceStudyRecord,
  type SystemJobItem,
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

const makeNinePhaseProgress = (
  overrides: Partial<Record<ProgressPhaseItem["key"], Partial<ProgressPhaseItem>>> = {},
): DataProgressResponse => {
  const basePhases: ProgressPhaseItem[] = [
    {
      phase: 0,
      key: "choose",
      name: "Chọn dữ liệu",
      goal: "Choose the dataset version this Workspace studies.",
      state: "done",
      current: false,
      exit: [{ key: "data_version", text: "a data version is chosen", met: true }],
      data_version: "dv-1",
    },
    {
      phase: 1,
      key: "intake",
      name: "Tiếp nhận",
      goal: "Take the data in as it is and decide what to seal for confirmation.",
      state: "in_progress",
      current: true,
      exit: [{ key: "seal_decided", text: "the seal is decided", met: false }],
      sealed: false,
    },
    {
      phase: 2,
      key: "understand",
      name: "Hiểu",
      goal: "Know what each column means.",
      state: "in_progress",
      current: false,
      exit: [
        { key: "columns_read", text: "columns read", met: true },
        { key: "outcome_named", text: "outcome named", met: false },
      ],
      columns: 8,
      outcome: null,
    },
    {
      phase: 3,
      key: "survey",
      name: "Khảo sát",
      goal: "Run the checks over the whole table.",
      state: "done",
      current: false,
      exit: [{ key: "findings", text: "checks ran", met: true }],
      findings: 12,
    },
    {
      phase: 4,
      key: "diagnose",
      name: "Chẩn đoán",
      goal: "Classify every problem finding.",
      state: "in_progress",
      current: false,
      exit: [{ key: "classified", text: "every problem finding is classified", met: false }],
      problems: 3,
      unclassified: 3,
    },
    {
      phase: 5,
      key: "treat",
      name: "Xử lý",
      goal: "Decide cleaning steps.",
      state: "not_started",
      current: false,
      exit: [{ key: "steps", text: "steps proposed", met: false }],
      steps: 0,
      pending: 0,
      clean_versions: 1,
    },
    {
      phase: 6,
      key: "explore",
      name: "Khám phá",
      goal: "Look at the outcome only after a prediction.",
      state: "not_started",
      current: false,
      exit: [{ key: "outcome_looked", text: "outcome looked", met: false }],
      predictions: 0,
      outcome_looks: 0,
    },
    {
      phase: 7,
      key: "verify",
      name: "Kiểm chứng",
      goal: "Verify clean version.",
      state: "not_started",
      current: false,
      exit: [{ key: "verified_clean", text: "verified clean", met: false }],
      verifications: 0,
      critique: null,
    },
    {
      phase: 8,
      key: "handoff",
      name: "Bàn giao",
      goal: "Publish clean version.",
      state: "not_started",
      current: false,
      exit: [{ key: "published", text: "published", met: false }],
      published: false,
    },
  ];
  return {
    phases: basePhases.map((p) => ({ ...p, ...(overrides[p.key] ?? {}) })),
    critique: null,
    critique_limitations: [],
    constraints: [],
    readiness: null,
    verification: null,
    label: null,
    coverage: null,
    clean_version: "cv-1",
  };
};

describe("reduceStudyRecord + reduceAgentDelta (backend chat contract)", () => {
  it("keeps the Data agent working when a concurrent answer check finishes", () => {
    const agent = { role: "assistant", turn_id: "main" };
    const critic = { role: "critic", turn_id: "check" };
    const records = [
      makeRecord(1, "turn.started", agent),
      makeRecord(2, "turn.finished", { ...agent, status: "waiting_approval" }),
      makeRecord(3, "approval.decided", { ...agent, call_id: "answer", decision: "approved" }),
      makeRecord(4, "turn.started", critic),
    ];
    const parallel = records.reduce(reduceStudyRecord, INITIAL_TIMELINE_STATE);
    const live = reduceAgentDelta(parallel, { ...agent, type: "message.delta", text: "Describing columns" });
    const checked = reduceAgentDelta(live, { ...critic, type: "message.delta", text: "Checking" });
    const final = [
      makeRecord(5, "message.done", { ...critic, text: "No documentation attached." }),
      makeRecord(6, "turn.finished", { ...critic, status: "done" }),
    ];
    for (const state of [checked, parallel]) {
      const result = final.reduce(reduceStudyRecord, state);
      expect(result).toMatchObject({ activeActor: "agent", activeTurnId: "main", turnStatus: "working" });
      expect(result.streaming).toEqual(state.streaming);
      expect(result.items.some((item) => item.kind === "agent_message" && item.actor === "critic")).toBe(true);
      const end = makeRecord(7, "turn.finished", { ...agent, status: "waiting_approval" });
      expect(reduceStudyRecord(result, end).turnStatus).toBe("waiting_approval");
    }
    expect(checked.streaming?.text).toBe("Describing columns");
  });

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
        text: "Work through the data stage",
      }),
    );
    expect(state.turnStatus).toBe("working");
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

    // 5. critic.answer_unchecked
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

    // 6. tool.started -> tool.finished updates card in place and updates latestAgentArtifact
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
    expect(finishedTool.artifactPhase).toBe("diagnose");
    expect(state.latestAgentArtifact).toEqual({
      id: finishedTool.id,
      seq: 7,
      selection: { kind: "phase", phase: "diagnose", sourceId: finishedTool.id },
    });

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

  it("renders platform job records as collapsed English Steward system lines, never as 'You' bubbles", () => {
    let state = INITIAL_TIMELINE_STATE;

    state = reduceStudyRecord(
      state,
      makeRecord(
        1,
        "job.queued",
        { summary: "Việc checks: đã xếp hàng.", job_id: "job-42", job: "checks" },
        { actor: { kind: "user", user_id: "u-1", label: null } },
      ),
    );
    expect(state.items).toHaveLength(1);
    const queued = state.items[0] as SystemJobItem;
    expect(queued).toMatchObject({
      kind: "system_job",
      actor: "steward",
      jobId: "job-42",
      status: "queued",
      label: "Checks queued",
    });
    expect(queued.label).not.toContain("Việc");

    // job.finished with same job_id collapses into the existing line in place
    state = reduceStudyRecord(
      state,
      makeRecord(
        2,
        "job.finished",
        {
          summary: "Việc checks: đã xong.",
          job_id: "job-42",
          job: "checks",
          result: { findings: 12, skipped: 0, looks: 0 },
        },
        { actor: { kind: "user", user_id: "u-1", label: null } },
      ),
    );
    expect(state.items).toHaveLength(1);
    expect(state.items[0]).toMatchObject({
      kind: "system_job",
      actor: "steward",
      jobId: "job-42",
      status: "finished",
      label: "Checks finished",
      detail: "12 findings",
      artifactPhase: "survey",
    });
    // Platform job must not mark latestAgentArtifact
    expect(state.latestAgentArtifact).toBeNull();

    // Failed job renders English error line under Steward
    state = reduceStudyRecord(
      state,
      makeRecord(
        3,
        "job.failed",
        {
          summary: "Việc verify: không thành.",
          job_id: "job-99",
          job: "verify",
          error: "Hash mismatch on rebuild",
        },
        { actor: { kind: "user", user_id: "u-1", label: null } },
      ),
    );
    expect(state.items).toHaveLength(2);
    expect(state.items[1]).toMatchObject({
      kind: "system_job",
      actor: "steward",
      status: "failed",
      label: "Verification failed",
      detail: "Hash mismatch on rebuild",
    });

    // Any unknown future record with actor.kind = "user" is coerced to "steward", never "you"
    state = reduceStudyRecord(
      state,
      makeRecord(
        4,
        "platform.custom_notice",
        { summary: "Background maintenance completed." },
        { actor: { kind: "user", user_id: "u-1", label: null } },
      ),
    );
    expect(state.items[2]).toMatchObject({
      kind: "decision_note",
      actor: "steward",
      title: "Background maintenance completed.",
    });
    expect(state.items.some((i) => i.actor === "you")).toBe(false);
  });

  it("maps baseline v1 empty-recipe CleanVersion to Intake (not Treat) and v2+ recipe CleanVersion to Treat", () => {
    let state = INITIAL_TIMELINE_STATE;

    state = reduceStudyRecord(
      state,
      makeRecord(
        1,
        "object.committed",
        { data: { number: 1, recipe: [], rows: 450, columns: 12 } },
        { object_kind: "data.cleanversion", actor: { kind: "user", user_id: "u-1", label: null } },
      ),
    );
    expect(state.items[0]).toMatchObject({
      kind: "decision_note",
      actor: "steward",
      phase: "intake",
      artifactPhase: "intake",
      title: "Baseline version v1 ready",
    });
    expect(state.latestAgentArtifact).toBeNull();

    // Actual treatment version with steps maps to Treat
    state = reduceStudyRecord(
      state,
      makeRecord(
        2,
        "object.committed",
        { data: { number: 2, recipe: [{ kind: "drop_duplicates" }], rows: 440, columns: 12 } },
        { object_kind: "data.cleanversion" },
      ),
    );
    expect(state.items[1]).toMatchObject({
      kind: "decision_note",
      actor: "steward",
      phase: "treat",
      artifactPhase: "treat",
      title: "Clean version v2 built",
    });
  });

  it("captures Choose phase agent records (data.candidates, data.choice, and choice ask_researcher)", () => {
    let state = INITIAL_TIMELINE_STATE;

    state = reduceStudyRecord(
      state,
      makeRecord(
        1,
        "object.committed",
        {
          data: {
            name: "credit-g",
            candidates: [
              {
                key: "openml:31",
                name: "credit-g",
                version: 1,
                source: "openml",
                rows: 1000,
                columns: 21,
                licence: "Public",
                url: "https://www.openml.org/d/31",
              },
              {
                key: "uci:144",
                name: "Statlog German Credit",
                version: null,
                source: "uci",
                rows: 1000,
                columns: 20,
                licence: "CC BY 4.0",
                url: "https://archive.ics.uci.edu/dataset/144",
              },
            ],
          },
        },
        { object_kind: "data.candidates" },
      ),
    );

    expect(state.chooseArtifacts.searches).toHaveLength(1);
    expect(state.chooseArtifacts.searches[0].candidates).toHaveLength(2);
    expect(state.latestAgentArtifact?.selection).toMatchObject({ kind: "phase", phase: "choose" });

    state = reduceStudyRecord(
      state,
      makeRecord(2, "approval.requested", {
        call_id: "ask-ds",
        tool: "ask_researcher",
        question: "Which dataset candidate should we download?",
        options: [
          { label: "openml:31", consequence: "1000 rows, 21 columns, OpenML v1", recommended: true },
          { label: "uci:144", consequence: "1000 rows, 20 columns, UCI", recommended: false },
        ],
        responses: ["choose", "answer", "defer"],
      }),
    );
    expect(state.chooseArtifacts.hasPendingChoiceQuestion).toBe(true);

    state = reduceStudyRecord(
      state,
      makeRecord(
        3,
        "object.committed",
        {
          data: {
            chosen: "openml:31",
            criteria: ["sample_size", "licence"],
            scores: { "openml:31": { sample_size: 1, licence: 1 }, "uci:144": { sample_size: 1, licence: 1 } },
            candidates: [],
            reason: "Clean tabular schema with clear outcome column.",
          },
        },
        { object_kind: "data.choice" },
      ),
    );
    expect(state.chooseArtifacts.choices).toHaveLength(1);
    expect(state.chooseArtifacts.choices[0].chosen).toBe("openml:31");
  });

  it("handles data-change approvals with impact previews, critic objects, and phase transitions", () => {
    let state = INITIAL_TIMELINE_STATE;
    state = reduceStudyRecord(
      state,
      makeRecord(1, "session.mode_changed", { session_id: "sess-9", from: "together", to: "guided" }),
    );
    expect(state.sessionId).toBe("sess-9");

    // Data-change approval with preview metrics
    state = reduceStudyRecord(
      state,
      makeRecord(2, "approval.requested", {
        call_id: "step-1",
        tool: "data_approve_step",
        why: "Convert two cc values to cu in",
        reason: "approval",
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
    expect(approval.artifactPhase).toBe("treat");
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
    expect(state.phaseEnteredKey).toBe("verify");
    expect(state.currentPhase).toBe("verify");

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
      artifactPhase: "verify",
    });
  });
});

describe("header phase summary, follow / selection logic, and unified status/composer guards", () => {
  it("derives the current phase and done count only from /data/progress", () => {
    const progress = makeNinePhaseProgress();
    // choose (done) + survey (done) = 2/9; intake is current
    const summary = deriveHeaderPhaseSummary(progress);
    expect(summary.totalCount).toBe(9);
    expect(summary.doneCount).toBe(2);
    expect(summary.currentPhase).toBe("intake");
    expect(summary.states.find((s) => s.key === "intake")?.isCurrent).toBe(true);
    expect(summary.states.find((s) => s.key === "treat")?.isCurrent).toBe(false);
  });

  it("hides 'Follow the agent' when agent is idle and user inspects another phase, and shows it when agent works or produces a newer artifact", () => {
    const progress = makeNinePhaseProgress();
    let state = INITIAL_TIMELINE_STATE;
    state = reduceStudyRecord(
      state,
      makeRecord(1, "tool.finished", { tool: "data_propose_meaning", call_id: "c1", status: "ran" }),
    );
    state = reduceStudyRecord(
      state,
      makeRecord(2, "tool.finished", { tool: "data_findings", call_id: "c2", status: "ran" }),
    );

    const latest = findLatestCanvasSelection(state.items, progress);
    expect(latest).toEqual({ kind: "phase", phase: "diagnose", sourceId: "rec-2" });

    // Following: shows latest with no Follow button
    const followingState = computeFollowState({
      following: true,
      manualSelection: null,
      latestSelection: latest,
      latestAgentArtifact: state.latestAgentArtifact,
      detachedAtSeq: null,
      agentWorking: false,
    });
    expect(followingState.effective).toEqual(latest);
    expect(followingState.showFollowButton).toBe(false);

    // Agent is IDLE and user opens an earlier phase (detachedAtSeq = 2 >= latestAgentArtifact.seq = 2): NO Follow button!
    const idleDetached = computeFollowState({
      following: false,
      manualSelection: { kind: "phase", phase: "understand", sourceId: "rec-1" },
      latestSelection: latest,
      latestAgentArtifact: state.latestAgentArtifact,
      detachedAtSeq: 2,
      agentWorking: false,
    });
    expect(idleDetached.effective).toEqual({ kind: "phase", phase: "understand", sourceId: "rec-1" });
    expect(idleDetached.showFollowButton).toBe(false);

    // Agent starts working while user is looking at an earlier phase -> Follow button APPEARS!
    const workingDetached = computeFollowState({
      following: false,
      manualSelection: { kind: "phase", phase: "understand", sourceId: "rec-1" },
      latestSelection: latest,
      latestAgentArtifact: state.latestAgentArtifact,
      detachedAtSeq: 2,
      agentWorking: true,
    });
    expect(workingDetached.showFollowButton).toBe(true);

    // Agent finishes a NEWER artifact (seq 3 > detachedAtSeq 2) even after turn completes -> Follow button APPEARS!
    state = reduceStudyRecord(
      state,
      makeRecord(3, "tool.finished", { tool: "data_propose_step", call_id: "c3", status: "ran" }),
    );
    const newerAfterDetach = computeFollowState({
      following: false,
      manualSelection: { kind: "phase", phase: "understand", sourceId: "rec-1" },
      latestSelection: findLatestCanvasSelection(state.items, progress),
      latestAgentArtifact: state.latestAgentArtifact,
      detachedAtSeq: 2,
      agentWorking: false,
    });
    expect(newerAfterDetach.showFollowButton).toBe(true);

    // User clicks that newer artifact directly -> Follow button hides
    const reAligned = computeFollowState({
      following: false,
      manualSelection: { kind: "phase", phase: "treat", sourceId: "rec-3" },
      latestSelection: findLatestCanvasSelection(state.items, progress),
      latestAgentArtifact: state.latestAgentArtifact,
      detachedAtSeq: 2,
      agentWorking: true,
    });
    expect(reAligned.showFollowButton).toBe(false);
  });

  it("keeps a finished turn distinct from a completed run", () => {
    const input = {
      phase: "ready",
      broken: false,
      turnStatus: "done",
      hasPendingApproval: false,
      allPhasesDone: false,
    } as const;
    expect(deriveUnifiedStudioStatus(input).kind).toBe("ready");
    expect(deriveUnifiedStudioStatus({ ...input, hasPendingApproval: true }).kind).toBe("needs_you");
    expect(deriveUnifiedStudioStatus({ ...input, allPhasesDone: true }).kind).toBe("done");
  });

  it("derives unified status and agent composer guards", () => {
    expect(
      deriveUnifiedStudioStatus({
        phase: "ready",
        broken: false,
        turnStatus: "working",
        hasPendingApproval: false,
        allPhasesDone: false,
      }),
    ).toEqual({ kind: "working", label: "Agent working", pulse: true });

    expect(
      deriveUnifiedStudioStatus({
        phase: "empty",
        broken: false,
        turnStatus: "working",
        hasPendingApproval: false,
        allPhasesDone: false,
      }),
    ).toEqual({ kind: "working", label: "Agent working", pulse: true });

    // Agent can search public catalogues in empty workspace
    expect(
      deriveUnifiedComposerReason({
        phase: "empty",
        broken: false,
        canWrite: true,
        hasPendingApproval: false,
        agentModelUnavailable: false,
      }),
    ).toBeNull();

    expect(
      deriveUnifiedComposerReason({
        phase: "ready",
        broken: false,
        canWrite: true,
        hasPendingApproval: true,
        agentModelUnavailable: true,
      }),
    ).toEqual({ text: "The data agent is waiting for your answer above.", tone: "muted" });
  });
});

describe("data.pre_seal_view", () => {
  it("shows the outcome seen in the upload profile as a warning note at intake", () => {
    const state = reduceStudyRecord(
      INITIAL_TIMELINE_STATE,
      makeRecord(
        1,
        "data.pre_seal_view",
        {
          summary: "The distribution of churn was shown to 2 people in the dataset's upload profile.",
          column: "churn",
          people: 2,
          first_viewed_at: "2026-12-19T08:00:00+00:00",
        },
        { actor: { kind: "platform", user_id: "u-1", label: "upload profile" } },
      ),
    );
    const note = state.items.at(-1);
    expect(note).toMatchObject({ kind: "decision_note", tone: "warning", title: "Outcome seen before the seal" });
    expect(note && "detail" in note ? note.detail : "").toContain("churn was shown to 2 people");
  });
});

describe("the platform's own turns", () => {
  it("do not show their text as something the person wrote", () => {
    const text = "[platform] The turn before was cut off, not finished. Go on from where it stopped.";
    const records = [
      makeRecord(1, "turn.started", { turn_id: "t1", role: "assistant", text }),
      makeRecord(2, "user.message.queued", { text }),
      makeRecord(3, "user.message.delivered", { text }),
      makeRecord(4, "turn.started", {
        turn_id: "t3",
        role: "assistant",
        text: `The turn before ended interrupted. Your request then: Run #002 starts.\n\n${text}`,
      }),
      makeRecord(5, "turn.started", { turn_id: "t2", role: "assistant", text: "Check the age column" }),
    ];
    const state = records.reduce(reduceStudyRecord, INITIAL_TIMELINE_STATE);
    expect(state.turnStatus).toBe("working");
    expect(state.items.filter((item) => item.kind === "user_message")).toMatchObject([
      { text: "Check the age column" },
    ]);
  });
});

describe("a run ended while a question was open", () => {
  it("closes the question and says so instead of still asking", () => {
    const state = [
      makeRecord(1, "turn.started", { turn_id: "t1", role: "assistant", text: "Start" }),
      makeRecord(2, "approval.requested", {
        turn_id: "t1",
        call_id: "c1",
        tool: "ask_researcher",
        question: "What is one row?",
        responses: ["answer"],
      }),
      makeRecord(3, "turn.finished", { turn_id: "t1", role: "assistant", status: "waiting_approval" }),
      makeRecord(4, "turn.finished", { turn_id: "t1", role: "assistant", status: "cancelled" }),
      makeRecord(5, "run.finished", {
        summary: "Run #002 stopped.",
        data: { status: "stopped", reason: "Wrong file" },
      }),
    ].reduce(reduceStudyRecord, INITIAL_TIMELINE_STATE);
    expect(state.pendingCallIds).toEqual([]);
    expect(state.items.some((item) => "state" in item && item.state === "open")).toBe(false);
    expect(state.items.slice(-2)).toMatchObject([
      { title: "Closed without an answer when the run ended", detail: "What is one row?" },
      { title: "Run #002 stopped.", detail: "Wrong file" },
    ]);
  });
});

describe("a question left for later", () => {
  const question = "Does the file order follow time?";
  const asked = (seq: number, callId: string) =>
    makeRecord(seq, "approval.requested", {
      type: "approval.requested",
      turn_id: "turn-1",
      call_id: callId,
      tool: "ask_researcher",
      question,
      kind: "fact",
      context: { seen: "The rows are numbered.", refs: [] },
      options: [
        { label: "Yes", consequence: "The split follows it.", recommended: true },
        { label: "No", consequence: "The split stays random.", recommended: false },
      ],
      explanation: "Only the source knows.",
    });

  it("waits whatever it blocks, and no longer once it is answered", () => {
    let state = reduceStudyRecord(INITIAL_TIMELINE_STATE, asked(1, "q1"));
    expect(askLeftForLater(state.items, state.deferredMoves)).toBeNull();

    state = reduceStudyRecord(state, makeRecord(2, "ask.deferred", { question, blocks: ["data_settle_timing"] }));
    expect(askLeftForLater(state.items, state.deferredMoves)?.options.map((o) => o.label)).toEqual(["Yes", "No"]);

    state = reduceStudyRecord(state, makeRecord(3, "ask.resolved", { question, answer: "Yes", was_deferred: true }));
    expect(askLeftForLater(state.items, state.deferredMoves)).toBeNull();
  });

  it("does not wait when it blocks nothing", () => {
    const state = reduceStudyRecord(
      reduceStudyRecord(INITIAL_TIMELINE_STATE, asked(1, "q1")),
      makeRecord(2, "ask.deferred", { question, blocks: [] }),
    );
    expect(state.deferredMoves).toEqual([]);
  });
});

describe("a turn that asked for more tokens", () => {
  it("is no longer open once the same agent started a new one", () => {
    const paused = [
      makeRecord(1, "turn.started", { turn_id: "t-1", role: "critic", text: "{}" }),
      makeRecord(2, "approval.requested", {
        call_id: "c-1",
        role: "critic",
        tool: "data_read",
        reason: "budget",
        arguments: {},
      }),
    ].reduce(reduceStudyRecord, INITIAL_TIMELINE_STATE);
    expect(paused.pendingCallIds).toEqual(["c-1"]);
    const open = (state: typeof paused) =>
      state.items.filter((item) => item.kind === "approval_request" && item.state === "open").length;
    expect(open(paused)).toBe(1);

    const other = reduceStudyRecord(paused, makeRecord(3, "turn.started", { turn_id: "t-2", role: "assistant" }));
    expect(open(other)).toBe(1);

    const again = reduceStudyRecord(paused, makeRecord(3, "turn.started", { turn_id: "t-3", role: "critic" }));
    expect(open(again)).toBe(0);
    expect(again.pendingCallIds).toEqual([]);
  });
});
