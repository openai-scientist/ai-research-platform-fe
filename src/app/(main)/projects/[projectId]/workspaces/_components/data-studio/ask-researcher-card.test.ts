import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ApprovalRequestCard } from "./approval-request-card";
import { AskResearcherCard } from "./ask-researcher-card";
import type { ApprovalRequestItem, AskQuestionItem } from "./timeline-reducer";

const baseAsk: AskQuestionItem = {
  id: "ask-1",
  seq: 5,
  createdAt: "2026-12-09T10:00:00Z",
  actor: "agent",
  phase: "understand",
  kind: "ask_question",
  callId: "q1",
  question: "What do the transmission codes A and M mean?",
  questionKind: "fact",
  contextSeen: "The codebook lists A and M without definitions.",
  contextRefs: [],
  explanation: "Only the data source knows what these codes represent.",
  safeDefault: "Keep A and M as unlabelled categories.",
  options: [
    {
      label: "A = automatic, M = manual",
      consequence: "Recorded as a fact and checked by the critic.",
      recommended: true,
    },
    { label: "Keep as unknown codes", consequence: "Recorded as a limitation.", recommended: false },
  ],
  responses: ["choose", "answer", "clarify", "delegate", "defer"],
  state: "open",
};

const baseApproval: ApprovalRequestItem = {
  id: "app-1",
  seq: 12,
  createdAt: "2026-12-09T10:05:00Z",
  actor: "agent",
  phase: "treat",
  kind: "approval_request",
  callId: "c-approve",
  tool: "data_approve_step",
  title: "Step approved",
  why: "Convert two displacement values over 1,000 from cc to cu in.",
  reason: "approval",
  needsPrediction: true,
  predictionPrompt: "What do you expect to happen?",
  preview: {
    metrics: [
      { label: "Cells changed", value: "2" },
      { label: "Findings resolved", value: "1" },
    ],
  },
  doneList: [],
  nextTitle: null,
  artifactPhase: "treat",
  state: "open",
};

describe("AskResearcherCard", () => {
  it("renders open question with options, recommended badge, consequences, free-text input, delegate and defer", () => {
    const html = renderToStaticMarkup(
      createElement(AskResearcherCard, {
        item: baseAsk,
        canWrite: true,
        submitting: false,
        onAnswer: () => undefined,
      }),
    );

    expect(html).toContain("What do the transmission codes A and M mean?");
    expect(html).toContain("The codebook lists A and M without definitions.");
    expect(html).toContain("A = automatic, M = manual");
    expect(html).toContain("recommended");
    expect(html).toContain("Recorded as a fact and checked by the critic.");
    expect(html).toContain("Write your own answer…");
    expect(html).toContain("I don&#x27;t know");
    expect(html).toContain("Later");
  });

  it("renders read-only notice when user cannot write", () => {
    const html = renderToStaticMarkup(
      createElement(AskResearcherCard, {
        item: baseAsk,
        canWrite: false,
        submitting: false,
        onAnswer: () => undefined,
      }),
    );

    expect(html).toContain("Read-only access");
    expect(html).not.toContain("Write your own answer…");
  });

  it("renders answered, delegated, and deferred resolved states", () => {
    const chosenHtml = renderToStaticMarkup(
      createElement(AskResearcherCard, {
        item: { ...baseAsk, state: "answered", responseKind: "choose", answerText: "A = automatic, M = manual" },
        canWrite: true,
        submitting: false,
        onAnswer: () => undefined,
      }),
    );
    expect(chosenHtml).toContain("You chose: A = automatic, M = manual");
    expect(chosenHtml).not.toContain("Write your own answer…");

    const delegatedHtml = renderToStaticMarkup(
      createElement(AskResearcherCard, {
        item: { ...baseAsk, state: "answered", responseKind: "delegate", answerText: null },
        canWrite: true,
        submitting: false,
        onAnswer: () => undefined,
      }),
    );
    expect(delegatedHtml).toContain("Delegated to the system safe default");

    const deferredHtml = renderToStaticMarkup(
      createElement(AskResearcherCard, {
        item: { ...baseAsk, state: "answered", responseKind: "defer", answerText: null },
        canWrite: true,
        submitting: false,
        onAnswer: () => undefined,
      }),
    );
    expect(deferredHtml).toContain("Deferred for later");
  });
});

describe("ApprovalRequestCard", () => {
  it("renders preview metrics, guided-mode prediction prompt, and Approve/Reject actions", () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalRequestCard, {
        item: baseApproval,
        canWrite: true,
        submitting: false,
        onDecide: () => undefined,
        onOpenPhase: () => undefined,
      }),
    );

    expect(html).toContain("Cells changed");
    expect(html).toContain("Findings resolved");
    expect(html).toContain("Guided mode");
    expect(html).toContain("Approve");
    expect(html).toContain("Reject");
  });

  it("renders approved and rejected resolved states", () => {
    const approvedHtml = renderToStaticMarkup(
      createElement(ApprovalRequestCard, {
        item: { ...baseApproval, state: "approved", predictionGiven: "Two cells change" },
        canWrite: true,
        submitting: false,
        onDecide: () => undefined,
      }),
    );
    expect(approvedHtml).toContain("Approved");
    expect(approvedHtml).toContain("Prediction: Two cells change");

    const rejectedHtml = renderToStaticMarkup(
      createElement(ApprovalRequestCard, {
        item: { ...baseApproval, state: "rejected" },
        canWrite: true,
        submitting: false,
        onDecide: () => undefined,
      }),
    );
    expect(rejectedHtml).toContain("Rejected");
  });
});
