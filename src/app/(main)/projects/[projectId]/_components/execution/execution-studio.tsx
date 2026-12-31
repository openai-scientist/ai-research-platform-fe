"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import { useIsMutating } from "@tanstack/react-query";
import { cn } from "cn";
import { Play } from "lucide-react";
import { toast } from "sonner";

import { useRunAnswerGate } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import type { PhaseKey } from "@/lib/api/services/fetch-execution";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { designUrl, stageUrl } from "@/lib/projects/project-url";

import { affectTheme } from "../../workspaces/_components/data-studio/affect-theme";
import { DataStudioSkeleton } from "../../workspaces/_components/data-studio/data-studio";
import { RunBar } from "../../workspaces/_components/data-studio/run-bar";
import type { RunDisplay } from "../../workspaces/_components/data-studio/workspace-model";
import { RunClosingCard } from "../../workspaces/_components/run-closing";
import { StudioAside, StudioLayout } from "../../workspaces/_components/studio-layout";
import { StudioStepPage, StudioSteps } from "../../workspaces/_components/studio-steps";
import {
  questionForWorkspaceFocus,
  WorkspaceAskContext,
  type WorkspaceAskFn,
} from "../../workspaces/_components/workspace-ask";
import { AgentAskGate, useAgentAsk } from "../design/agent-ask-gate";
import { undecidedCalls } from "../design/design-access";
import type { Asked } from "../design/design-assistant";
import { DesignPanel, PanelBridge, type PanelControls } from "../design/design-frame";
import type { Actor } from "../design/design-meta";
import { sameWords } from "../design/design-sidebar";
import { runConversation } from "../design/run-conversation";
import { usePersonOf } from "../design/use-person-of";
import { RunStarter } from "../run-starter";
import { PulseDot } from "../run-studio/run-bits";
import { useReportHref } from "../run-trail/use-trail";
import { ExecutionAside } from "./execution-aside";
import { ExecutionGate, useExecutionGate } from "./execution-gate";
import {
  concludedEarly,
  confirmCopy,
  executionSteps,
  keptAside,
  openRunState,
  partRuns,
  reviewerReading,
  runState,
  STEP_COPY,
  waitsFor,
  whatNow,
  wholeTitle,
} from "./execution-model";
import { awaitResult } from "./live";
import { LiveBar } from "./live-bar";
import { liveWork } from "./live-work";
import { changedSincePackage } from "./round-two";
import { ExecutionContextStrip, Panel } from "./step-parts";
import { ConfirmStep } from "./steps/confirm-step";
import { REVIEWER_ID } from "./steps/evidence-panels";
import { PackageStep } from "./steps/package-step";
import { ReadStep } from "./steps/read-step";
import { ReceiveStep } from "./steps/receive-step";
import { RunStep } from "./steps/run-step";
import type { StepProps } from "./steps/step-props";
import { useExecution } from "./use-execution";

const RUN_DOT: Record<string, string> = {
  running: "bg-sky-500",
  completed: "bg-emerald-500",
  failed: "bg-rose-500",
};

/** The studio of one Execution Run: a locked plan carried out, step by step, up to the research package. */
/** Scrolls to the reviewer's points once the step that holds them is on the page, which takes a moment. */
function toReviewer(tries = 20) {
  window.setTimeout(() => {
    const points = document.getElementById(REVIEWER_ID);
    if (!points && tries > 0) toReviewer(tries - 1);
    // the step first scrolls to its own top
    if (points) window.setTimeout(() => points.scrollIntoView({ block: "start" }), 250);
  }, 100);
}

export function ExecutionStudio({
  project,
  userId,
  canWrite: mayWrite,
  canAsk,
  workspaceId,
  run,
}: {
  project: ProjectItem;
  userId: string;
  /** The viewer decides in this run. */
  canWrite: boolean;
  /** The viewer may ask the assistant about it. */
  canAsk: boolean;
  workspaceId: string;
  run: StageRun;
}) {
  const open = run.status === "running";
  const canWrite = open && mayWrite;
  const { state, phases, contents, sessions, stream, refresh, refreshRun } = useExecution({
    projectId: project.id,
    workspaceId,
    runId: run.id,
    open,
  });
  const [picked, setPicked] = useState<PhaseKey | null>(null);
  const [tab, setTab] = useState("now");
  const reportHref = useReportHref(project, "execution", run.id);
  const panel = useRef<PanelControls | null>(null);
  const draft = useRef("");
  // a question asked from the page waits here for the assistant's tab, which may still have to open
  const [asking, setAsking] = useState<Asked | null>(null);

  const assembling = useIsMutating({ mutationKey: ["execution-assemble", run.id] }) > 0;
  const reviewing = open && reviewerReading(stream.records);
  const failed = state.error ?? phases.error;
  useEffect(() => {
    if (failed) toast.error(failed.message || "Could not load this run.", { id: `execution-load:${run.id}` });
  }, [failed, run.id]);

  // a result that is still missing is news once it comes, whichever step is open then
  const current = state.data;
  useEffect(() => {
    if (!current?.family) return;
    for (const r of current.runs) if (r.status === "running") awaitResult(`run:${r.job_id}`);
    if (partRuns(current, "development").some(({ run: r }) => runState(r) !== "done"))
      awaitResult(`development:${run.id}`);
    if (!current.reading) for (const step of ["confirmed", "read"]) awaitResult(`${step}:${run.id}`);
  }, [current, run.id]);

  // whoever watches a run sees its scores come in: the page does not move on by itself once it ends
  const working = current?.runs.find((r) => r.status === "running" && !r.fork)?.part;
  const [watched, setWatched] = useState<PhaseKey | null>(null);
  useEffect(() => {
    if (working) setWatched(working === "sealed" ? "confirm" : "run");
  }, [working]);

  const work =
    open && current
      ? liveWork({
          state: current,
          records: stream.records,
          live: stream.live,
          turns: (sessions.data ?? []).filter((s) => s.status === "running").map((s) => s.turn_id),
          assembling,
          reviewing,
        })
      : null;
  const [, lookAgain] = useState(0);
  const until = work?.until;
  useEffect(() => {
    if (!until) return;
    const timer = window.setTimeout(() => lookAgain((n) => n + 1), Math.max(0, until - Date.now()) + 50);
    return () => window.clearTimeout(timer);
  }, [until]);

  const personOf = usePersonOf(project.id);
  const decisions = useExecutionGate(canWrite);
  const { confirm } = useRunAnswerGate();
  const turnsIn = current?.asked.at(-1)?.session_id ?? null;
  const conversation = useMemo(
    () => runConversation({ projectId: project.id, workspaceId, runId: run.id, asked: turnsIn, confirm }),
    [project.id, workspaceId, run.id, turnsIn, confirm],
  );
  const asks = useAgentAsk(canWrite ? undecidedCalls(stream.records) : []);
  const [gateHost, setGateHost] = useState<HTMLDivElement | null>(null);

  if (state.isPending || phases.isPending) return <DataStudioSkeleton />;

  const stageHref = stageUrl(project, "execution");
  const tag = `#${String(run.number).padStart(3, "0")}`;
  const data = state.data;
  const statuses = sessions.data?.map((s) => s.status) ?? [];
  const changed = data ? changedSincePackage(data, stream.records) : false;
  const now = data
    ? whatNow({
        state: data,
        phases: phases.data,
        finished: !open,
        sessions: statuses,
        assembling,
        reviewing,
        changed,
      })
    : null;
  const kept = data ? keptAside(data) : undefined;
  const steps =
    phases.data && now
      ? executionSteps({ phases: phases.data, now, aside: kept, early: data ? concludedEarly(data) : false })
      : [];
  const doneCount = steps.filter((s) => s.status === "done").length;
  const stepCount = steps.filter((s) => s.status !== "not_applicable").length;
  let workingActor: Actor | null = null;
  if (data?.runs.some((r) => r.status === "running")) workingActor = "sandbox";
  else if (reviewing || assembling) workingActor = "critic";
  else if (statuses.includes("running")) workingActor = "assistant";
  // where the person is asked for something comes first: the server's phase may be behind it
  const asked = now?.tone === "yours" || now?.tone === "done" ? now.step : undefined;
  const active = picked ?? watched ?? asked ?? phases.data?.current ?? "receive";
  const show = (step: PhaseKey) => {
    setPicked(step);
    panel.current?.closeIfCompact();
  };
  const decide = (step: PhaseKey) => {
    show(step);
    const waiting = data ? decisions.view(data, step).decision : null;
    if (waiting?.step === step) decisions.review(waiting.key);
  };
  const askAbout: WorkspaceAskFn = (focus, text) => {
    setAsking({ id: Date.now(), text: text?.trim() || questionForWorkspaceFocus(focus) });
    setTab("chat");
    panel.current?.open();
  };
  let display: RunDisplay = "paused";
  if (run.status === "completed") display = "completed";
  else if (!open) display = "stopped";
  else if (now?.tone === "working") display = "running";
  else if (now?.tone === "yours") display = "waiting";

  // A run that waits is named by the bar itself, after who started it.
  const place = open && now ? openRunState(now) : null;
  let statusLabel: string | undefined;
  if (open && !now) statusLabel = "Loading";
  else if (place && (place.ready || !place.yours)) statusLabel = place.label;

  const family = data?.family;
  const mayAsk = open && canAsk && Boolean(family);
  const question = contents.data?.designs[0]?.question;
  const facts: [string, string][] = contents.data
    ? [
        ["rows", contents.data.data.rows.toLocaleString("en-US")],
        ["rows kept aside", (contents.data.data.sealed?.rows ?? 0).toLocaleString("en-US")],
        ["outcome", contents.data.data.outcome ?? "–"],
      ]
    : [];
  const sourceRun = run.lineage?.link;
  // a run started on a design's cut title is shown whole
  const title = wholeTitle(run.title, question);
  const sameTitle = Boolean(question && sameWords(title, question));
  const props: StepProps | null = data
    ? {
        projectId: project.id,
        workspaceId,
        runId: run.id,
        state: data,
        contents: contents.data,
        records: stream.records,
        canWrite,
        refresh,
        work,
      }
    : null;

  return (
    <div className="fixed inset-0 z-50">
      <StudioLayout
        label={title}
        style={affectTheme}
        pending={statuses.includes("waiting_approval")}
        header={
          <RunBar
            runLabel={`Run ${tag}`}
            title={title}
            status={display}
            statusLabel={statusLabel}
            galleryHref={stageHref}
            backLabel="Execution"
            starter={run.started_by && <RunStarter projectId={project.id} starterId={run.started_by} />}
          />
        }
        sidebar={
          <nav aria-label="Steps of the run" className="flex min-h-0 w-[15.5rem] flex-1 flex-col bg-sidebar">
            <div className="flex shrink-0 flex-col gap-1.5 border-border/70 border-b px-2 pt-2.5 pb-2.5">
              <div className="flex items-center gap-2 px-1.5 py-1">
                <span className="grid size-7 shrink-0 place-items-center rounded-md border border-teal-700/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
                  <Play aria-hidden className="size-3.5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <b
                    className={cn(
                      "font-semibold text-[13px] leading-tight",
                      sameTitle ? "line-clamp-5 break-words" : "truncate",
                    )}
                    title={title}
                  >
                    {title}
                  </b>
                  <span className="truncate text-[11px] text-muted-foreground">Execution · locked plan</span>
                </span>
              </div>
              {question && !sameTitle && (
                <p
                  className="line-clamp-3 break-words px-1.5 text-[11px] text-muted-foreground leading-snug"
                  title={question}
                >
                  {question}
                </p>
              )}
              <div className="flex items-center gap-1.5 px-2 py-1 text-xs">
                <PulseDot className={RUN_DOT[run.status] ?? "bg-muted-foreground"} pulse={open} />
                <span className="font-mono text-muted-foreground">Run {tag}</span>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {family && <StudioSteps foldable compact steps={steps} active={active} onSelect={show} />}
            </div>
          </nav>
        }
        aside={
          now && (
            <StudioAside>
              <DesignPanel>
                <ExecutionAside
                  conversation={conversation}
                  asks={{ title: asks.title, count: asks.count }}
                  onReviewAsk={() => {
                    panel.current?.closeIfCompact();
                    asks.review();
                  }}
                  starterId={run.started_by ?? null}
                  personOf={personOf}
                  now={canWrite || now.tone !== "yours" ? now : waitsFor(personOf(run.started_by ?? null), now)}
                  reportHref={reportHref}
                  closing={
                    !open && (
                      <RunClosingCard
                        kind="execution"
                        projectId={project.id}
                        workspaceId={workspaceId}
                        runId={run.id}
                        early={run.status !== "completed"}
                      />
                    )
                  }
                  onStep={decide}
                  doneCount={doneCount}
                  stepCount={stepCount}
                  workingActor={workingActor}
                  facts={facts}
                  records={stream.records}
                  live={stream.live}
                  stream={stream.state}
                  canAsk={mayAsk}
                  closed={!open ? "Read-only run history · Finished runs cannot be asked." : null}
                  tab={tab}
                  onTab={setTab}
                  draftRef={draft}
                  question={asking}
                  onTaken={() => setAsking(null)}
                  context={`Execution · ${STEP_COPY[active].label}`}
                />
              </DesignPanel>
            </StudioAside>
          )
        }
      >
        <PanelBridge controls={panel} />
        <WorkspaceAskContext.Provider value={mayAsk ? askAbout : null}>
          <div className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {props && family && steps.length ? (
              <StudioStepPage
                steps={steps}
                active={active}
                title={STEP_COPY[active].label}
                purpose={active === "confirm" && kept ? confirmCopy(kept).purpose : STEP_COPY[active].purpose}
                onSelect={show}
              >
                <LiveBar work={work} active={active} onFollow={show} />
                <ExecutionContextStrip
                  hypothesesCount={family.members.length}
                  rows={contents.data?.data.rows}
                  outcome={contents.data?.data.outcome}
                  kept={kept}
                  finished={!open}
                />
                {active === "receive" && (
                  <ReceiveStep
                    {...props}
                    onReview={decisions.review}
                    designHref={(id) =>
                      sourceRun?.source_run_id ? designUrl(project, id, sourceRun.source_run_id) : null
                    }
                  />
                )}
                {active === "run" && <RunStep {...props} />}
                {active === "confirm" && (
                  <ConfirmStep
                    {...props}
                    onReview={decisions.review}
                    // the opening itself names no one: the study record does
                    openedBy={
                      data?.seal?.by ??
                      stream.records.find((r) => r.kind === "execution.seal_opened")?.actor.user_id ??
                      null
                    }
                  />
                )}
                {active === "read" && <ReadStep {...props} onReview={decisions.review} />}
                {active === "package" && (
                  <PackageStep
                    {...props}
                    runTitle={title}
                    finished={!open}
                    refreshRun={refreshRun}
                    reviewing={reviewing}
                    changed={changed}
                    onRead={() => {
                      show("read");
                      toReviewer();
                    }}
                  />
                )}
              </StudioStepPage>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3.5 pb-16 md:px-6">
                <div className="mx-auto w-full max-w-[1200px]">
                  <Panel title={data ? "This run has nothing to carry out" : "This run could not be loaded"}>
                    <p className="text-muted-foreground text-sm">
                      {data
                        ? "An Execution run starts from a locked design that was handed off and accepted. No design was handed to this one."
                        : "Go back to Execution and open the run again."}
                    </p>
                    <Button asChild variant="outline" className="self-start">
                      <Link href={stageHref}>Go to Execution</Link>
                    </Button>
                  </Panel>
                </div>
              </div>
            )}
            <div ref={setGateHost} className="shrink-0 empty:hidden" />
          </div>
        </WorkspaceAskContext.Provider>
        <AgentAskGate host={gateHost} asks={asks} canAnswer={canWrite} onAnswer={conversation.answer} />
        {props && family && !asks.waiting && (
          <ExecutionGate host={gateHost} gate={decisions} active={active} props={props} />
        )}
      </StudioLayout>
    </div>
  );
}
