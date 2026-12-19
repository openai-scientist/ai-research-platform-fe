import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { StudyRecordItem } from "@/lib/api/services/dsw";
import { ApiError } from "@/types/api";

import { ComposerDecisionDock } from "../data-studio/composer-decision-dock";
import {
  type ApprovalRequestItem,
  type AskQuestionItem,
  INITIAL_TIMELINE_STATE,
  parseApprovalPreview,
  reduceStudyRecord,
} from "../data-studio/timeline-reducer";
import { critiqueFeedback } from "./critique-feedback";
import { handoffReadiness } from "./handoff-readiness";
import { adaptHswGate } from "./hsw-gate-adapter";
import { type QuestionRunSetup, saveQuestionRunStep } from "./question-run-setup";
import { RunDraftRecoveryActions } from "./run-draft-recovery-actions";

const approval: ApprovalRequestItem = {
  id: "gate-1",
  seq: 1,
  createdAt: "2026-12-19T00:00:00Z",
  actor: "agent",
  kind: "approval_request",
  callId: "call-1",
  tool: "propose_phase_change",
  title: "Move to 09 Handoff",
  why: "Review is required",
  reason: "approval",
  needsPrediction: false,
  predictionPrompt: null,
  preview: parseApprovalPreview({ from: "critique", to: "handoff" }),
  doneList: [],
  nextTitle: null,
  state: "open",
};

function renderGate(questionWorkflow: boolean, preview = approval.preview, recommended?: boolean) {
  return renderToStaticMarkup(
    createElement(ComposerDecisionDock, {
      questionWorkflow,
      openApproval: { ...approval, preview, recommended },
      openAsk: null,
      activeDecision: null,
      canWrite: true,
      submittingCallId: null,
      onAnswerAsk: vi.fn(),
      onDecideApproval: vi.fn(),
      composer: null,
      inCanvas: true,
      reviewStep: "Question",
    }),
  );
}

describe("HSW QA regressions", () => {
  it("keeps the free-text reply path for an HSW gate with options and an allowed answer response", () => {
    const ask: AskQuestionItem = {
      id: "ask",
      seq: 1223,
      createdAt: "2026-12-19T00:00:00Z",
      actor: "agent",
      kind: "ask_question",
      callId: "call_c6507f314099460f895f3c223e92228d",
      question: "Please use Other to give the details.",
      questionKind: "fact",
      contextSeen: null,
      contextRefs: [],
      explanation: null,
      safeDefault: null,
      options: [
        { label: "The topic is not yet decided", consequence: "Wait", recommended: true },
        { label: "A document will be pinned", consequence: "Read document", recommended: false },
      ],
      responses: ["choose", "answer", "clarify", "defer"],
      state: "open",
    };
    const render = (questionWorkflow: boolean, responses = ask.responses) =>
      renderToStaticMarkup(
        createElement(ComposerDecisionDock, {
          questionWorkflow,
          openAsk: { ...ask, responses },
          openApproval: null,
          activeDecision: null,
          canWrite: true,
          submittingCallId: null,
          onAnswerAsk: vi.fn(),
          onDecideApproval: vi.fn(),
          inCanvas: true,
          reviewStep: "Question",
          composer: createElement("textarea", { "aria-label": "Other: your answer" }),
        }),
      );
    expect(render(true)).toContain("Other: your answer");
    expect(render(true)).toContain("The topic is not yet decided");
    expect(render(false)).not.toContain("Other: your answer");
    expect(render(true, ["choose", "defer"])).not.toContain("Other: your answer");
  });

  it("maps readiness from Daniel level and reached fields independently of workflow check counts", () => {
    expect(handoffReadiness({ level: "handoff", levels: [] }).label).toBe("Ready for Experiment Design");
    expect(handoffReadiness({ level: null, levels: [{ level: "handoff", reached: true, conditions: [] }] }).label).toBe(
      "Ready for Experiment Design",
    );
    const blocked = handoffReadiness({
      level: null,
      levels: [
        { level: "handoff", reached: false, conditions: [{ name: "data", holds: false, why: "No pinned package" }] },
      ],
    });
    expect(blocked.label).toContain("Not confirmed");
    expect(blocked.pending).toEqual([{ name: "data", holds: false, why: "No pinned package" }]);
  });

  it("offers an exit from uncertain setup without discarding server records implicitly", () => {
    const html = renderToStaticMarkup(
      createElement(RunDraftRecoveryActions, { disabled: false, runNumber: 2, onInspect: vi.fn(), onDiscard: vi.fn() }),
    );
    expect(html).toContain("Discard local draft");
    expect(html).toContain("Open saved run");
  });
  it("keeps successful inputs and retries only the failed write on the same run", async () => {
    const setup: QuestionRunSetup = {
      run: { id: "run-1", workspace_id: "ws-1", number: 1, title: "Research", status: "running" },
      saved: {},
    };
    const intake = vi.fn().mockResolvedValue({});
    const question = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(422, "INVALID_QUESTION", "Invalid column"))
      .mockResolvedValue({});
    const save = async () => {
      await saveQuestionRunStep(setup, "intake", { problem: "Problem" }, intake);
      await saveQuestionRunStep(setup, "question", { text: "Question" }, question);
    };
    await expect(save()).rejects.toThrow("Invalid column");
    expect(setup.run?.id).toBe("run-1");
    await save();
    await save(); // Retrying agent start must not propose the same question again.
    expect(intake).toHaveBeenCalledTimes(1);
    expect(question).toHaveBeenCalledTimes(2);
    await saveQuestionRunStep(setup, "intake", { problem: "Updated problem" }, intake);
    expect(intake).toHaveBeenCalledTimes(2);
  });

  it("preserves correction contents and renders both versions only for HSW", () => {
    const current = { text: "Predict next year", targets: { target: ["churn"] }, unit: "subscriber" };
    const proposed = { text: "Associate within one day", targets: { y: ["churn"] }, unit: "subscriber" };
    const preview = parseApprovalPreview({ current, proposed });
    expect(preview?.questionCorrection).toEqual({ current, proposed });
    const hsw = renderGate(true, preview);
    expect(hsw).toContain("Current question");
    expect(hsw).toContain("Proposed correction");
    expect(hsw).toContain("Predict next year");
    expect(hsw).toContain("Associate within one day");
    expect(renderGate(false, preview)).not.toContain("Proposed correction");
  });

  it("does not imply approval is recommended in HSW and preserves DSW defaults", () => {
    expect(renderGate(true)).not.toContain("recommended");
    expect(renderGate(true, approval.preview, true)).toContain("recommended");
    expect(renderGate(false)).toContain("recommended");
  });

  it("uses seven HSW steps without mutating the shared DSW event or call ID", () => {
    const adapted = adaptHswGate(approval);
    expect(adapted).toMatchObject({
      title: "Move to 07 Handoff",
      callId: "call-1",
      preview: { fromPhase: "06 Critique", toPhase: "07 Handoff" },
    });
    expect(approval.title).toBe("Move to 09 Handoff");
  });

  it("uses backend critique state rather than inferring coverage from hypothesis versions", () => {
    expect(critiqueFeedback({ state: "done", reason: "Repair accepted" }).type).toBe("success");
    expect(critiqueFeedback({ state: "stale" }).type).toBe("warning");
    expect(critiqueFeedback({ state: "failed", reason: "Provider unavailable" })).toMatchObject({
      type: "error",
      description: "Provider unavailable",
    });
    expect(critiqueFeedback({ state: "stale", recorded_state: "failed" }).type).toBe("error");
  });

  it("distinguishes provider failure from a normal finished turn without dropping prior results", () => {
    const event: StudyRecordItem = {
      id: "event-1",
      seq: 1,
      study_id: "project-1",
      workspace_id: "ws-1",
      kind: "turn.finished",
      object_id: null,
      object_kind: null,
      version: null,
      status: null,
      refs: [],
      based_on: [],
      labels: [],
      payload: { status: "failed", error: "Provider returned 503" },
      actor: { kind: "agent", user_id: null, label: "assistant:stage-model" },
      created_at: "2026-12-19T00:00:00Z",
    };
    const failed = reduceStudyRecord({ ...INITIAL_TIMELINE_STATE, items: [approval] }, event);
    expect(failed.turnStatus).toBe("failed");
    expect(failed.items).toContainEqual(approval);
    expect(failed.items.at(-1)).toMatchObject({ tone: "error", detail: expect.stringContaining("503") });
    const done = reduceStudyRecord(INITIAL_TIMELINE_STATE, { ...event, payload: { status: "done" } });
    expect(done.turnStatus).toBe("done");
    expect(done.items.some((item) => item.kind === "decision_note" && item.tone === "error")).toBe(false);
  });
});
