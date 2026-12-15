"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { toast } from "sonner";

import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { useWorkspaceAgent } from "@/hooks/use-workspace-agent";

import type { SetupFlow } from "./setup-flow";
import { SetupStewardWelcome } from "./setup-steward-welcome";
import { StewardContextTab } from "./steward-context";
import { StudioComposer } from "./studio-composer";
import { useSetupTestDecision } from "./use-setup-test-decision";
import { WorkspaceTimeline } from "./workspace-timeline";

const STEP_NAMES = ["Dataset", "Goal", "Goal", "Goal", "Goal"] as const;

/** The run's Steward panel and composer, with a setup context: notes for the step and quick prompts. */
export function SetupSteward({
  projectId,
  userId,
  workspaceId,
  flow,
  canWrite,
  enabled = true,
  externalDraftRequest,
}: {
  projectId: string;
  userId: string;
  workspaceId: string;
  flow: SetupFlow;
  canWrite: boolean;
  enabled?: boolean;
  externalDraftRequest?: { text: string; id: number };
}) {
  const agent = useWorkspaceAgent({ projectId, workspaceId, enabled, canWrite });
  const datasets = useDatasetsQuery(projectId, { limit: 2 }, { enabled });
  const [mode, setMode] = useState("ask");
  useEffect(() => {
    if (enabled && agent.error) toast.error(agent.error.message || "Unable to contact Steward.");
  }, [enabled, agent.error]);
  const [draftRequest, setDraftRequest] = useState<{ text: string; id: number }>();
  const turnRunning = agent.timeline.turnStatus === "working" || agent.timeline.turnStatus === "starting";
  const openAskItem = useMemo(() => {
    for (let i = agent.timeline.items.length - 1; i >= 0; i -= 1) {
      const item = agent.timeline.items[i];
      if (item.kind === "ask_question" && item.state === "open") return item;
    }
    return null;
  }, [agent.timeline.items]);
  const openAsk = openAskItem !== null;
  const decision = useSetupTestDecision(flow, false);
  const openApprovalItem = useMemo(() => {
    for (let i = agent.timeline.items.length - 1; i >= 0; i -= 1) {
      const item = agent.timeline.items[i];
      if (item.kind === "approval_request" && item.state === "open") return item;
    }
    return null;
  }, [agent.timeline.items]);
  const openApproval = openApprovalItem !== null;

  const lastOpenAskIdRef = useRef<string | null>(null);
  useEffect(() => {
    const nextAskId = openAskItem?.callId ?? null;
    if (nextAskId && nextAskId !== lastOpenAskIdRef.current && canWrite) {
      setMode("answer");
    } else if ((!openAskItem && mode === "answer") || (!openAskItem && !openApproval && mode === "change")) {
      setMode("ask");
    }
    lastOpenAskIdRef.current = nextAskId;
  }, [canWrite, mode, openApproval, openAskItem]);

  const ask = (text: string, context: string | null) => {
    if (mode === "answer" && openAskItem) {
      void agent.answerAsk(openAskItem.callId, { response: "answer", answer: text });
      setMode("ask");
      return;
    }
    if (mode === "change") {
      if (openAskItem) {
        void agent.answerAsk(openAskItem.callId, { response: "clarify", answer: text });
        setMode("ask");
        return;
      }
      if (openApprovalItem) {
        void agent.decideApproval({ callId: openApprovalItem.callId, approve: false, rejectReason: text });
        setMode("ask");
        return;
      }
    }
    void agent.sendText(context ? `${text}\nView: ${context}` : text, text);
  };

  const composer = (
    <>
      <StudioComposer
        setupChat
        draftRequest={(externalDraftRequest?.id ?? 0) > (draftRequest?.id ?? 0) ? externalDraftRequest : draftRequest}
        context={`Setup · ${STEP_NAMES[flow.step]}${flow.datasetName ? ` · ${flow.datasetName}` : ""}`}
        mode={mode}
        setMode={setMode}
        canWrite={canWrite}
        running={turnRunning || agent.busyAction}
        canQueueWhileRunning={turnRunning}
        canAnswer={openAsk}
        hasOpenDecision={openAsk || openApproval}
        reason={null}
        error={agent.error}
        onErrorAction={() => agent.clearError()}
        onSubmit={ask}
        onStop={() => void agent.cancelTurn()}
      />
    </>
  );

  return (
    <WorkspaceTimeline
      projectId={projectId}
      userId={userId}
      openRequest={externalDraftRequest?.id}
      userTextOverrides={agent.userTextOverrides}
      studioPhase="ready"
      items={agent.timeline.items}
      streaming={agent.timeline.streaming}
      liveSteps={agent.timeline.liveSteps}
      turnStartedAtMs={agent.timeline.turnStartedAtMs}
      turnStatus={agent.timeline.turnStatus}
      activeActor={agent.timeline.activeActor}
      streamStatus={agent.streamStatus}
      selection={null}
      canWrite={canWrite}
      busyAgentAction={agent.busyAction}
      submittingCallId={agent.submittingCallId}
      allPhasesDone={false}
      hasAgentActivity
      onStartAgent={() => undefined}
      onSelectPhaseCard={() => undefined}
      onAnswerAsk={(callId, payload) => void agent.answerAsk(callId, payload)}
      onDecideApproval={(input) => void agent.decideApproval(input)}
      composer={composer}
      activeDecision={!openAsk && !openApproval ? decision : null}
      focusDecision={Boolean(decision && !openAsk && !openApproval)}
      emptyWelcome={
        <SetupStewardWelcome
          step={flow.step}
          selection={flow.picked}
          canCompare={(datasets.data?.data.length ?? 0) > 1}
          disabled={!canWrite}
          onPick={(text) => {
            setMode("ask");
            setDraftRequest({ text, id: Date.now() });
          }}
        />
      }
      context={{
        version: flow.datasetName,
        sealed: false,
        locks: flow.locks,
        review: "Setup",
        pending: Number(openAsk) + Number(openApproval),
      }}
      contextNode={
        <div className="flex flex-col">
          <StewardContextTab
            context={{
              version: flow.datasetName,
              sealed: Boolean(flow.sealed),
              locks: flow.locks,
              review: "Setup, once per workspace",
              pending: 0,
            }}
          />
          <p className="px-3.5 pb-3.5 text-muted-foreground text-xs">
            Runs use the workspace dataset and any reserved test data.
          </p>
        </div>
      }
    />
  );
}
