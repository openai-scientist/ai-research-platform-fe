"use client";

import { useMemo, useRef, useState } from "react";

import { createPortal } from "react-dom";
import { toast } from "sonner";

import { showApiError } from "@/hooks/use-api";
import { type ApprovalDecisionInput, buildApprovalDecision, parseStudyRecord } from "@/lib/api/services/dsw/agent-chat";
import type { StudyRecordItem } from "@/lib/api/services/fetch-design";

import { ComposerDecisionDock } from "../../workspaces/_components/data-studio/composer-decision-dock";
import {
  type ApprovalRequestItem,
  type AskQuestionItem,
  INITIAL_TIMELINE_STATE,
  reduceStudyRecord,
} from "../../workspaces/_components/data-studio/timeline-reducer";
import { DecisionGateFrame } from "../../workspaces/_components/decision-gate-frame";

type Waiting = { record: StudyRecordItem; ask: AskQuestionItem | null; approval: ApprovalRequestItem | null };

/** What a waiting call asks of the person, read the way the Data and Hypothesis studios read it. */
export function waitingOf(record: StudyRecordItem): Waiting | null {
  const parsed = parseStudyRecord({ ...record, workspace_id: "here" });
  if (!parsed) return null;
  const items = reduceStudyRecord(INITIAL_TIMELINE_STATE, parsed).items;
  const ask = items.findLast((i): i is AskQuestionItem => i.kind === "ask_question") ?? null;
  const approval = items.findLast((i): i is ApprovalRequestItem => i.kind === "approval_request") ?? null;
  return ask || approval ? { record, ask, approval } : null;
}

/** The question of the assistant that stands in front of the person, and whether its sheet or its pill shows. */
export function useAgentAsk(pending: readonly StudyRecordItem[]) {
  const [hidden, setHidden] = useState<string | null>(null);
  const first = pending.at(0);
  const waiting = useMemo(() => (first ? waitingOf(first) : null), [first]);
  const id = first ? String(first.payload.call_id) : null;
  return {
    waiting,
    id,
    title: waiting?.ask?.question ?? waiting?.approval?.title ?? null,
    count: pending.length,
    open: waiting !== null && hidden !== id,
    setOpen: (open: boolean) => setHidden(open ? null : id),
    review: () => setHidden(null),
  };
}

export type AgentAsk = ReturnType<typeof useAgentAsk>;

/** The gate on which the person answers the assistant, in the Design and Execution studios. */
export function AgentAskGate({
  host,
  asks,
  canAnswer,
  onAnswer,
}: {
  host: HTMLElement | null;
  asks: AgentAsk;
  canAnswer: boolean;
  /** Resolves false when the person cancelled and nothing was sent. */
  onAnswer(record: StudyRecordItem, decision: ApprovalDecisionInput, sending: () => void): Promise<boolean>;
}) {
  // stays set once sent, until the record says the call was answered: a second press sends nothing
  const [sent, setSent] = useState<string | null>(null);
  // from the press on: the person may still be asked whether to answer on someone else's run
  const asking = useRef(false);
  const { waiting, id } = asks;
  if (!host || !waiting || !id) return null;
  const send = async (decision: ApprovalDecisionInput) => {
    if (sent === id || asking.current) return;
    asking.current = true;
    try {
      if (!(await onAnswer(waiting.record, decision, () => setSent(id)))) return;
      let title = decision.approve ? "Approved" : "Rejected";
      if (decision.response) title = decision.response === "defer" ? "Question left for later" : "Answer sent";
      toast.success(title, { description: asks.title ?? undefined });
    } catch (error) {
      setSent(null);
      showApiError(error);
    } finally {
      asking.current = false;
    }
  };
  return createPortal(
    <DecisionGateFrame
      host={host}
      present
      open={asks.open}
      onOpenChange={asks.setOpen}
      waitingFor={asks.title}
      count={asks.count > 1 ? `1 of ${asks.count}` : undefined}
      focusId={`decision-${id}`}
    >
      <ComposerDecisionDock
        agentLabel="Assistant"
        questionWorkflow
        inCanvas
        activeDecision={null}
        openAsk={waiting.ask}
        openApproval={waiting.approval}
        canWrite={canAnswer}
        submittingCallId={sent}
        onAnswerAsk={(callId, payload) => void send(buildApprovalDecision({ kind: "ask", callId, ...payload }))}
        onDecideApproval={({ callId, approve, rejectReason }) =>
          void send(buildApprovalDecision({ kind: "tool", callId, approve, reason: rejectReason }))
        }
        composer={null}
      />
    </DecisionGateFrame>,
    host,
  );
}
