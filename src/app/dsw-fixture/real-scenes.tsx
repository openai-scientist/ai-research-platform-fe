"use client";

import { useEffect, useState } from "react";

import { ChatCopyButton, ChatUserBubble } from "../(main)/projects/[projectId]/_components/chat-primitives";
import { ExploreComposer } from "../(main)/projects/[projectId]/explore/_components/explore-composer";
import { DraftAnswerText } from "../(main)/projects/[projectId]/explore/_components/explore-live-activity";
import { SetupColumnsStep } from "../(main)/projects/[projectId]/workspaces/_components/data-studio/setup-columns-step";
import type { SetupFlow } from "../(main)/projects/[projectId]/workspaces/_components/data-studio/setup-flow";
import { SetupLocksStep } from "../(main)/projects/[projectId]/workspaces/_components/data-studio/setup-locks-step";
import { SetupScreen } from "../(main)/projects/[projectId]/workspaces/_components/data-studio/setup-screen";
import { SetupSealStep } from "../(main)/projects/[projectId]/workspaces/_components/data-studio/setup-seal-step";
import { StudioComposer } from "../(main)/projects/[projectId]/workspaces/_components/data-studio/studio-composer";
import type { TimelineItem } from "../(main)/projects/[projectId]/workspaces/_components/data-studio/timeline-reducer";
import { WorkspaceTimeline } from "../(main)/projects/[projectId]/workspaces/_components/data-studio/workspace-timeline";

const noop = () => undefined;
export function DataToolsFixture({ scene }: { scene: string }) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [locks, setLocks] = useState<string[]>([]);
  const [outcome, setOutcome] = useState(scene === "review-explore" ? "" : "outcome");
  const [strategy, setStrategy] = useState<"random" | "group" | "time">("random");
  const [splitColumn, setSplitColumn] = useState("");
  const [holdout, setHoldout] = useState("20");
  const columns = Array.from({ length: 48 }, (_, index) => ({
    name:
      index === 0
        ? "learner_id"
        : index === 1
          ? "final_quiz_score_zero_coded"
          : index === 2
            ? "outcome"
            : index === 3
              ? "A_very_long_column_name_without_a_break_".repeat(3)
              : `column_${String(index).padStart(2, "0")}`,
    type: scene === "review-loading" ? null : index % 2 ? "integer" : "text",
    missing: scene === "review-loading" || index % 5 === 0 ? null : index / 500,
  }));
  const fraction = Number(holdout) / 100;
  const flow = {
    step: scene === "review-locks" ? 3 : scene === "review-seal" || scene === "review-explore" ? 4 : 2,
    setStep: noop,
    columns,
    rows: 525,
    checking: scene === "review-loading",
    checksComplete: scene !== "review-loading",
    profileLoading: false,
    readErrors: null,
    outcome,
    setOutcome,
    setIntent: noop,
    purpose: "Explore engagement and course completion",
    datasetName: "MOOC learner engagement dataset",
    locks,
    setLocks,
    strategy,
    setStrategy,
    splitColumn,
    setSplitColumn,
    holdout,
    setHoldout,
    sealing: false,
    canSeal: Boolean(outcome),
    sealedElsewhere: null,
    confirmSeal: noop,
    confirmInherited: noop,
    split: { explorationRows: 525 - Math.round(525 * fraction), confirmationRows: Math.round(525 * fraction) },
  } as unknown as SetupFlow;
  return (
    <div data-fixture-ready={hydrated} className="fixed inset-0 flex bg-background">
      <aside className="hidden w-60 shrink-0 border-r bg-sidebar p-4 text-xs md:block">
        Synthetic fixture · Workspace contract
      </aside>
      <main className="flex min-w-0 flex-1 flex-col p-4 md:p-8">
        <div className="mb-4 text-muted-foreground text-xs">Synthetic fixture · {scene} · 48 columns</div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {scene === "review-locks" ? (
            <SetupLocksStep flow={flow} slot={slot} />
          ) : scene === "review-seal" || scene === "review-explore" ? (
            <SetupSealStep flow={flow} canWrite slot={slot} />
          ) : (
            <SetupColumnsStep flow={flow} checked slot={slot} />
          )}
        </div>
        <div ref={setSlot} className="shrink-0 border-t py-3" />
      </main>
      <aside className="hidden w-[25rem] shrink-0 border-l bg-sidebar p-4 text-sm lg:block">Steward · fixture</aside>
    </div>
  );
}
export function ExploreFixture() {
  return (
    <main className="mx-auto flex h-dvh max-w-2xl flex-col gap-4 p-4">
      <p className="text-muted-foreground text-xs">Synthetic Explore fixture</p>
      <div className="ml-auto">
        <ChatUserBubble>Which columns need attention?</ChatUserBubble>
      </div>
      <DraftAnswerText text="Review **duration** before using it as a predictor." writing={false} animate={false} />
      <ChatCopyButton text="Review duration" />
      <div className="mt-auto">
        <ExploreComposer
          contextLabel="Fixture"
          hasSelectedStep={false}
          selectedStepNumber={null}
          followUps={[]}
          showFollowUps={false}
          onHideFollowUps={noop}
          running={false}
          reason={null}
          error={null}
          onClearContext={noop}
          onErrorAction={noop}
          onSubmit={noop}
          onStop={noop}
        />
      </div>
    </main>
  );
}
const summary = {
  home: { id: "fixture-workspace" },
  name: "Fixture workspace",
  runs: [],
  setupDone: false,
  checked: false,
  sealed: false,
  status: "setup",
  versionId: null,
  rows: null,
  columns: null,
  inheritedFrom: null,
  description: null,
  versionChip: null,
  profile: null,
  loading: false,
} as const;

export function RealSetupFixture({ checked = false }: { checked?: boolean }) {
  return (
    <div className="fixed inset-0 flex min-h-0 flex-col overflow-hidden bg-background md:flex-row">
      <SetupScreen
        project={{ id: "fixture-project" } as never}
        userId="fixture-user"
        canWrite
        summary={(checked ? { ...summary, checked: true, versionId: "real-v1", rows: 10 } : summary) as never}
        summaries={[]}
        dataset={{ info: null } as never}
        onSealed={noop}
        onFinished={noop}
        onAskSteward={noop}
      />
    </div>
  );
}

const common = { createdAt: "2026-01-01T00:00:00Z", seq: 1 };
const jobs: TimelineItem[] = [
  {
    ...common,
    id: "job-1",
    actor: "steward",
    kind: "system_job",
    jobId: "j1",
    jobKind: "checks",
    status: "finished",
    label: "Checks finished",
    detail: "30 findings",
    phase: "survey",
    artifactPhase: "survey",
  },
  {
    ...common,
    id: "job-2",
    actor: "steward",
    kind: "system_job",
    jobId: "j2",
    jobKind: "intake",
    status: "finished",
    label: "Baseline ready",
    detail: "45,211 rows",
    phase: "intake",
    artifactPhase: "intake",
  },
  {
    ...common,
    id: "job-3",
    actor: "steward",
    kind: "system_job",
    jobId: "j3",
    jobKind: "seal",
    status: "failed",
    label: "Seal failed",
    detail: "Fixture error",
    phase: "intake",
    artifactPhase: "intake",
  },
];
const conversation: TimelineItem[] = [
  {
    ...common,
    id: "user-1",
    actor: "you",
    kind: "user_message",
    text: "Which columns need my attention?",
    tag: "to the agent",
  },
  {
    ...common,
    id: "assistant-1",
    actor: "steward",
    kind: "agent_message",
    turnId: "turn-1",
    text: "Review **duration** before using it as a predictor.\n\n- It may be known only after the outcome.",
  },
  {
    ...common,
    id: "tool-1",
    actor: "steward",
    kind: "tool_card",
    callId: "call-1",
    tool: "profile_columns",
    title: "Profile columns",
    subtitle: "Read column profiles",
    status: "ran",
    clickable: true,
    artifactPhase: "survey",
    durationMs: 2300,
    phase: "survey",
  },
  {
    ...common,
    id: "tool-2",
    actor: "steward",
    kind: "tool_card",
    callId: "call-2",
    tool: "check_missing",
    title: "Check missing",
    subtitle: "Inspect missing values",
    status: "ran",
    clickable: true,
    artifactPhase: "survey",
    durationMs: 700,
    phase: "survey",
  },
];

export function QueueFixture() {
  const [running, setRunning] = useState(true);
  const [sent, setSent] = useState("");
  const [mode, setMode] = useState("guide");
  const entries: TimelineItem[] = sent
    ? [
        {
          id: "queued-fixture",
          seq: 1,
          createdAt: "2026-01-01T00:00:00Z",
          actor: "you",
          kind: "user_message",
          text: sent,
          tag: "to the agent",
          queued: true,
        },
      ]
    : [];
  return (
    <div className="fixed inset-0 flex bg-background">
      <div className="hidden flex-1 p-6 lg:block">Synthetic queue fixture</div>
      <WorkspaceTimeline
        projectId="fixture"
        studioPhase="ready"
        items={entries}
        streaming={null}
        turnStatus={running ? "working" : "idle"}
        activeActor="steward"
        streamStatus="closed"
        selection={null}
        canWrite
        busyAgentAction={false}
        submittingCallId={null}
        allPhasesDone={false}
        hasAgentActivity
        onStartAgent={noop}
        onSelectPhaseCard={noop}
        onAnswerAsk={noop}
        onDecideApproval={noop}
        composer={
          <StudioComposer
            context="Fixture"
            mode={mode}
            setMode={setMode}
            canWrite
            running={running}
            canQueueWhileRunning
            reason={null}
            error={null}
            onErrorAction={noop}
            onSubmit={(text) => setSent(text)}
            onStop={() => setRunning(false)}
          />
        }
      />
    </div>
  );
}
export function TimelineFixture({ scene }: { scene: string }) {
  const [mode, setMode] = useState("guide");
  const [stopped, setStopped] = useState(false);
  const [streamText, setStreamText] = useState("Checking");
  useEffect(() => {
    if (scene !== "streaming") return;
    const timer = window.setTimeout(() => setStreamText("Checking the sample columns now."), 300);
    return () => window.clearTimeout(timer);
  }, [scene]);
  const [answered, setAnswered] = useState(false);
  const [decisionLoaded, setDecisionLoaded] = useState(false);
  useEffect(() => {
    if (scene === "decision") {
      const timer = window.setTimeout(() => setDecisionLoaded(true), 300);
      return () => window.clearTimeout(timer);
    }
  }, [scene]);
  const isWorking = (scene === "working" || scene === "streaming") && !stopped;
  const ask: TimelineItem = {
    ...common,
    id: "ask-event",
    actor: "steward",
    kind: "ask_question",
    callId: "ask-fixture",
    question: "How should missing values be handled?",
    questionKind: null,
    contextSeen: null,
    contextRefs: [],
    explanation: null,
    safeDefault: null,
    options: [],
    responses: [],
    state: answered ? "answered" : "open",
    responseKind: answered ? "answer" : undefined,
    answerText: answered ? "Keep values" : null,
  };
  return (
    <div className="fixed inset-0 flex min-h-0 bg-background">
      <div className="hidden min-w-0 flex-1 p-6 lg:block">Synthetic fixture · no backend data</div>
      <WorkspaceTimeline
        projectId="fixture-project"
        userId="fixture-user"
        studioPhase="ready"
        items={
          scene === "warning"
            ? [
                {
                  ...common,
                  id: "warning-fixture",
                  actor: "steward",
                  kind: "decision_note",
                  title: "Sample warning",
                  detail: "Age has missing values in this synthetic example.",
                  tone: "warning",
                },
              ]
            : scene === "mixed"
              ? [
                  jobs[0],
                  {
                    ...common,
                    id: "baseline-first",
                    actor: "steward",
                    kind: "decision_note",
                    title: "Baseline version v1 ready",
                    detail: "45,211 rows × 17 columns · no cleaning steps yet",
                    phase: "intake",
                    artifactPhase: "intake",
                    tone: "muted",
                  },
                  jobs[1],
                ]
              : scene === "decision"
                ? decisionLoaded
                  ? [conversation[0], ask, conversation[1]]
                  : [conversation[0]]
                : scene === "jobs"
                  ? jobs
                  : isWorking
                    ? [
                        ...conversation.slice(0, 1),
                        ...conversation.slice(2, 3),
                        {
                          ...common,
                          id: "tool-live",
                          actor: "steward",
                          kind: "tool_card",
                          callId: "call-live",
                          tool: "check_missing",
                          title: "Checking missing values",
                          subtitle: "Inspecting columns",
                          status: "running",
                          clickable: false,
                          phase: "survey",
                        },
                      ]
                    : [conversation[0], conversation[2], conversation[3], conversation[1]]
        }
        streaming={
          scene === "streaming" && isWorking
            ? { turnId: "stream-1", actor: "steward", text: streamText, createdAt: "2026-01-01T00:00:00Z" }
            : null
        }
        turnStatus={isWorking ? "working" : "idle"}
        activeActor="steward"
        streamStatus="closed"
        selection={null}
        canWrite
        busyAgentAction={false}
        submittingCallId={null}
        allPhasesDone={false}
        hasAgentActivity
        defaultCollapsed={scene === "decision"}
        focusDecision={scene === "decision"}
        context={{
          version: "Fixture v1",
          sealed: false,
          locks: [],
          review: "Fixture",
          pending: scene === "decision" && !answered ? 1 : 0,
        }}
        activeDecision={
          scene === "decision" && decisionLoaded && !answered
            ? {
                id: "ask-fixture",
                kicker: "Steward asks you",
                question: "How should missing values be handled?",
                options: [{ id: "keep", label: "Keep values", onPick: () => setAnswered(true) }],
              }
            : null
        }
        onStartAgent={noop}
        onSelectPhaseCard={noop}
        onAnswerAsk={noop}
        onDecideApproval={noop}
        composer={
          <StudioComposer
            context="Fixture"
            mode={mode}
            setMode={setMode}
            canWrite
            running={isWorking}
            reason={null}
            error={null}
            onErrorAction={noop}
            onSubmit={noop}
            onStop={() => setStopped(true)}
          />
        }
      />
    </div>
  );
}
