"use client";

import { useState } from "react";

import { Lightbulb } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useWorkspaceAgent } from "@/hooks/use-workspace-agent";

import { QUICK_PROMPTS, type StewardNote, stewardNotes } from "./setup-adapter";
import type { SetupFlow } from "./setup-flow";
import { StewardContextTab } from "./steward-context";
import { StudioComposer } from "./studio-composer";
import { WorkspaceTimeline } from "./workspace-timeline";

const STEP_NAMES = ["Choose", "Intake", "Seal"] as const;

function NoteList({
  notes,
  canWrite,
  onApply,
  onWhy,
}: {
  notes: readonly StewardNote[];
  canWrite: boolean;
  onApply: (note: StewardNote) => void;
  onWhy: (note: StewardNote) => void;
}) {
  return (
    <section aria-label="Steward notes" className="flex flex-col gap-2">
      {notes.length === 0 && <p className="text-muted-foreground text-xs">Steward has no notes for this step yet.</p>}
      <ul className="flex flex-col gap-2">
        {notes.map((note) => (
          <li key={note.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
            <p className="flex items-start gap-2 text-[13px] leading-snug">
              <Lightbulb aria-hidden className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              {note.text}
            </p>
            <div className="flex gap-1.5 pl-5">
              {note.apply && (
                <Button size="xs" disabled={!canWrite} onClick={() => onApply(note)}>
                  Apply
                </Button>
              )}
              <Button size="xs" variant="ghost" disabled={!canWrite} onClick={() => onWhy(note)}>
                Why?
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-muted-foreground">
        Notes come from column names and types for now. Steward's answers in the chat are real.
      </p>
    </section>
  );
}

/** The run's Steward panel and composer, with a setup context: notes for the step and quick prompts. */
export function SetupSteward({
  projectId,
  userId,
  workspaceId,
  flow,
  canWrite,
}: {
  projectId: string;
  userId: string;
  workspaceId: string;
  flow: SetupFlow;
  canWrite: boolean;
}) {
  const agent = useWorkspaceAgent({ projectId, workspaceId, enabled: true, canWrite });
  const [mode, setMode] = useState("guide");
  const notes = stewardNotes({
    step: flow.step,
    columns: flow.columns,
    outcome: flow.outcome,
    rows: flow.rows,
    sealedBy: flow.sealedElsewhere?.name ?? null,
    datasetName: flow.datasetName,
  });
  const turnRunning = agent.timeline.turnStatus === "working" || agent.timeline.turnStatus === "starting";
  const openAsk = agent.timeline.items.some((i) => i.kind === "ask_question" && i.state === "open");
  const ask = (text: string) => void agent.sendText(text);

  const composer = (
    <>
      <div className="flex flex-wrap gap-1 px-2 pb-1">
        {QUICK_PROMPTS.map((prompt) => (
          <Button
            key={prompt}
            variant="outline"
            size="xs"
            disabled={!canWrite || turnRunning}
            onClick={() => ask(prompt)}
          >
            {prompt}
          </Button>
        ))}
      </div>
      <StudioComposer
        context={`Setup · ${STEP_NAMES[flow.step]}${flow.datasetName ? ` · ${flow.datasetName}` : ""}`}
        mode={mode}
        setMode={setMode}
        canWrite={canWrite}
        running={turnRunning || agent.busyAction}
        canQueueWhileRunning={turnRunning}
        canAnswer={openAsk}
        hasOpenDecision={openAsk}
        reason={null}
        error={agent.error}
        onErrorAction={() => agent.clearError()}
        onSubmit={(text) => ask(text)}
        onStop={() => void agent.cancelTurn()}
      />
    </>
  );

  return (
    <WorkspaceTimeline
      projectId={projectId}
      userId={userId}
      studioPhase="ready"
      items={agent.timeline.items}
      streaming={agent.timeline.streaming}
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
      decisionLabel="Steward notes"
      decisionExtra={
        <NoteList notes={notes} canWrite={canWrite} onApply={flow.apply} onWhy={(note) => ask(`Why? ${note.text}`)} />
      }
      context={{
        version: flow.datasetName,
        sealed: false,
        locks: flow.locks,
        review: "Setup",
        pending: openAsk ? 1 : 0,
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
            Every run in this workspace inherits the dataset, the seal and the locks.
          </p>
        </div>
      }
    />
  );
}
