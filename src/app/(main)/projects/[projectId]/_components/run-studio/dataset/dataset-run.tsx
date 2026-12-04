"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowDown } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import { fetchRuns } from "@/lib/api/services/fetch-runs";
import { getProjectAccess } from "@/lib/auth/project-access";
import {
  canAcceptDataset,
  type DatasetState,
  number,
  record,
  records,
  type ScreenKey,
  string,
  strings,
} from "@/lib/run-stream/dataset-model";
import type { RunSession } from "@/lib/run-stream/run-store";
import { ApiError } from "@/types/api";

import { WorkOrb } from "../run-bits";
import { Acceptance, WhyStopped } from "./decisions";
import { DatasetSteps, type PipelineStageKey } from "./run-chrome";
import { RunGate } from "./run-gate";
import { Lane, Pane, Signal, wideColumns } from "./scene-ui";
import { CardDocument, DatasetScene, ReviewSummary } from "./scenes";
import { publishedScreens, SCREEN_PURPOSE, SCREENS, screenStatus } from "./screens";
import { StepChecks, StepEvidence } from "./step-evidence";
import type { DatasetArtifacts } from "./use-artifacts";
import { useDatasetArtifacts } from "./use-artifacts";

function useStageCommand() {
  const [working, setWorking] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const inFlight = useRef(false);
  const blockedUntil = useRef(0);
  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => setCooldown(0), Math.max(0, cooldown - Date.now()));
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function perform(command: () => Promise<unknown>) {
    if (inFlight.current || Date.now() < blockedUntil.current) return false;
    inFlight.current = true;
    setWorking(true);
    try {
      await command();
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.code === "RATE_LIMITED") {
        blockedUntil.current = Date.now() + (error.retryAfter ?? 60) * 1000;
        setCooldown(blockedUntil.current);
      }
      toast.error(error instanceof Error ? error.message : "The Dataset action could not be completed.");
      return false;
    } finally {
      inFlight.current = false;
      setWorking(false);
    }
  }

  return { perform, busy: working || Boolean(cooldown) };
}

const count = (value: unknown) => number(value)?.toLocaleString("en-US");

function stepResult(screen: ScreenKey, state: DatasetState, artifacts: DatasetArtifacts) {
  const card = artifacts.card;
  const snapshot = artifacts.snapshot;
  const dictionary = records(snapshot.dictionary);
  if (screen === "sources") {
    const source = record(card.source);
    const filename = string(source.filename);
    const rows = count(card.n_rows);
    const columns = count(card.n_columns);
    return [filename, rows && `${rows} rows`, columns && `${columns} columns`].filter(Boolean).join(" · ") || undefined;
  }
  if (screen === "profile") {
    const columns = records(card.variables);
    return columns.length ? `${columns.length} columns in the published profile` : undefined;
  }
  if (screen === "split") {
    const split = { ...record(card.split), ...record(snapshot.split) };
    const names = ["exploration", "confirmation", "reserve"] as const;
    const parts = names.flatMap((name) => {
      const n = number(split[`n_${name}`]) ?? number(record(split.parts)[name]);
      return n === undefined ? [] : [`${name} ${count(n)}`];
    });
    return parts.length ? parts.join(" · ") : undefined;
  }
  if (screen === "blanks") {
    const columns = records(record(artifacts.story).figures).find((entry) => entry.kind === "missing_map")?.data;
    const published = records(record(columns).columns);
    const missing = records(card.variables).filter((column) => {
      const summary = record(column.summary);
      return number(summary.n_missing) !== undefined && number(summary.n_missing) > 0;
    });
    const total = published.length || missing.length;
    return total ? `Missingness published for ${total} ${total === 1 ? "column" : "columns"}` : undefined;
  }
  if (screen === "card") {
    const rows = count(card.n_rows);
    const columns = count(card.n_columns);
    const limits = new Set([...strings(card.caveats), ...strings(snapshot.table_limits)]).size;
    return (
      [rows && `${rows} rows`, columns && `${columns} columns`, limits > 0 && `${limits} limitations`]
        .filter(Boolean)
        .join(" · ") || undefined
    );
  }
  if (screen === "labels") {
    const meanings = dictionary.filter((entry) => string(entry.meaning)).length;
    return meanings ? `${meanings} column meanings published` : undefined;
  }
  if (screen === "screening") {
    const summary = record(snapshot.ida_summary);
    const checks = records(summary.checks);
    const recorded = checks.length ? checks : records(snapshot.data_checks);
    if (!recorded.length) return undefined;
    const found = recorded.filter((item) => item.result === "found").length;
    return `${recorded.length} checks${checks.length ? ` · ${found} with findings` : " recorded"}`;
  }
  if (screen === "repairs") {
    const passes = state.activity.filter((event) => event.type === "dataset.agent.done");
    const toolCalls = passes.reduce((total, event) => total + (event.toolCalls ?? 0), 0);
    const toolErrors = passes.reduce((total, event) => total + (event.toolErrors ?? 0), 0);
    const hasToolCounts = passes.some((event) => event.toolCalls !== undefined || event.toolErrors !== undefined);
    const changes = new Set(state.activity.flatMap((event) => event.outputs ?? [])).size;
    return hasToolCounts
      ? `${count(toolCalls)} tool calls · ${count(toolErrors)} errors${changes ? ` · ${changes} recorded changes` : ""}`
      : undefined;
  }
  if (screen === "roles") {
    const map = records(snapshot.question_map);
    if (!map.length) return undefined;
    const gaps = map.filter((item) => item.coverage === "gap").length;
    return `${map.length} role mappings · ${gaps} coverage ${gaps === 1 ? "gap" : "gaps"}`;
  }
  if (screen === "review") {
    const status =
      state.review?.passed === true
        ? "Review passed"
        : state.review?.passed === false
          ? "Findings returned"
          : undefined;
    return (
      [status, state.status === "ACCEPTED" ? "accepted for handoff" : undefined].filter(Boolean).join(" · ") ||
      undefined
    );
  }
  return undefined;
}

export function DatasetRun({
  session,
  state,
  asideOpen,
  onHeaderActionsChange,
  onAsideStatusChange,
  onTrackStepsChange,
  onStageInspected,
}: {
  session: RunSession;
  state: DatasetState;
  asideOpen: boolean;
  onHeaderActionsChange: (
    actions: {
      canPause: boolean;
      paused: boolean;
      busy: boolean;
      togglePause: () => void;
    } | null,
  ) => void;
  onAsideStatusChange: (status: string | null) => void;
  onTrackStepsChange: (steps: ReactNode | null) => void;
  onStageInspected: (stage: PipelineStageKey) => void;
}) {
  const { runId, projectId, interactionMode: mode } = session;
  const { data: project } = useProjectDetailQuery(projectId);
  const canWrite = Boolean(project && getProjectAccess(project.data.my_role, project.data.status).canWrite);
  const ready = session.datasetStream === "ready";
  const unavailable = session.datasetStream === "unavailable";
  const { artifacts, loading } = useDatasetArtifacts(projectId, runId, state, ready);
  const evidence = useMemo(() => publishedScreens(artifacts), [artifacts]);
  const evidenceKey = [...evidence].sort().join("|");
  // biome-ignore lint/correctness/useExhaustiveDependencies: keep the array stable until the set of published screens changes
  const trackEvidence = useMemo(() => evidence, [evidenceKey]);
  const { perform, busy } = useStageCommand();
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [selectedArtifacts, setSelectedArtifacts] = useState<string[]>([]);
  const [selection, setSelection] = useState<ScreenKey | null>(null);
  const [following, setFollowing] = useState(true);
  const [deferred, setDeferred] = useState<string | null>(null);
  const [arrival, setArrival] = useState<{ seq: number; title: string } | null>(null);
  const lastSeenEvent = useRef(state.activity.at(-1)?.seq ?? state.lastSeq);
  const scroller = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const lastScroll = useRef(0);
  const reducedMotion = useReducedMotion();
  const gate = ready ? state.gate : null;
  const gateKey = gate ? `${gate.id}:${gate.openedAt ?? ""}` : null;
  const gateOpen = Boolean(gate && deferred !== gateKey);
  const view = selection ?? state.current;
  const index = SCREENS.findIndex((screen) => screen.key === view);
  const screen = SCREENS[index];
  const status = screenStatus(state, view, evidence, unavailable);
  const paused = state.phase === "paused" || (session.currentStageKey === "dataset" && Boolean(session.pipelinePaused));
  const terminal = ["ACCEPTED", "FAILED", "STOPPED", "SUPERSEDED", "GAP"].includes(state.status ?? "");
  const failed = state.status === "FAILED" || state.phase === "failed";
  const failure = state.failure ?? (session.currentStageKey === "dataset" ? session.state.failure : undefined);
  const hasAnyEvidence = state.lastSeq > 0 || Object.values(artifacts).some((entry) => Object.keys(entry).length > 0);
  const alongside = SCREENS.filter(
    (entry) =>
      entry.key !== view && state.progress[entry.key]?.running && !paused && !terminal && state.status !== "COMPLETED",
  );
  const publishedCard = state.status === "COMPLETED" || state.status === "ACCEPTED";
  const currentRun = session.currentStageKey === "dataset";
  const canPause = canWrite && ready && currentRun && !gate && (state.status === "RUNNING" || paused);
  const showHandoff = view === "review" && ready && !failed;
  const hasDataCard = evidence.has("card");
  const latestEvent = state.activity.at(-1);
  const latestEventSeq = latestEvent?.seq;
  const latestEventTitle = latestEvent?.title;
  const latestEventType = latestEvent?.type;
  const latestEventTimestamp = latestEvent?.timestamp;
  const latestEventScreen = latestEvent?.screen;
  const latestEventRunning = latestEvent?.running;
  const latestEventOutputCount = latestEvent?.outputs?.length;
  const liveWork = ready && !paused && !terminal && state.status === "RUNNING" && !gate;
  const workingStep = liveWork && status === "Working" && view === state.current;
  const waitingForUser = ready && !terminal && status === "Needs you" && view === state.current;
  const statusTone = (() => {
    switch (status) {
      case "Needs you":
      case "Awaiting result":
        return "warn";
      case "Recorded":
        return "good";
      case "Working":
        return "info";
      default:
        return "normal";
    }
  })();

  useEffect(() => {
    if (
      latestEventSeq === undefined ||
      latestEventTitle === undefined ||
      latestEventType === undefined ||
      latestEventTimestamp === undefined ||
      latestEventSeq <= lastSeenEvent.current
    ) {
      return;
    }
    lastSeenEvent.current = latestEventSeq;
    const meaningful =
      latestEventType === "dataset.item" ||
      (latestEventType === "dataset.progress" && latestEventRunning === false) ||
      latestEventType === "dataset.review" ||
      latestEventType === "review.completed" ||
      latestEventType === "decision.recorded" ||
      latestEventType === "dataset.assumption" ||
      latestEventType === "run.gate_opened" ||
      latestEventType === "run.gate_closed" ||
      latestEventType === "run.published" ||
      (latestEventType === "dataset.action" && Boolean(latestEventOutputCount));
    const recordedAt = Date.parse(latestEventTimestamp);
    const age = Date.now() - recordedAt;
    if (
      !liveWork ||
      latestEventScreen !== view ||
      !meaningful ||
      !Number.isFinite(recordedAt) ||
      age < -1000 ||
      age > 8000
    ) {
      return;
    }

    setArrival({ seq: latestEventSeq, title: latestEventTitle });
    const timer = window.setTimeout(
      () => setArrival((current) => (current?.seq === latestEventSeq ? null : current)),
      reducedMotion ? 500 : 850,
    );
    return () => window.clearTimeout(timer);
  }, [
    latestEventOutputCount,
    latestEventRunning,
    latestEventScreen,
    latestEventSeq,
    latestEventTimestamp,
    latestEventTitle,
    latestEventType,
    liveWork,
    reducedMotion,
    view,
  ]);
  const pauseAction = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (failed && failure) toast.error(failure, { position: "bottom-right", id: `dataset-failed:${state.stageId}` });
  }, [failed, failure, state.stageId]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || content.current?.dataset.scene !== view) return;
    el.scrollTop = 0;
    lastScroll.current = 0;
  }, [view]);

  useEffect(() => {
    const el = scroller.current;
    const scene = content.current;
    if (!el || !scene || scene.dataset.scene !== view || !following || publishedCard || terminal) return;
    let height = scene.offsetHeight;
    const observer = new ResizeObserver(() => {
      if (scene.offsetHeight <= height) {
        height = scene.offsetHeight;
        return;
      }
      height = scene.offsetHeight;
      el.scrollTop = el.scrollHeight;
      lastScroll.current = el.scrollTop;
    });
    observer.observe(scene);
    return () => observer.disconnect();
  }, [view, following, publishedCard, terminal]);

  const onView = useCallback(
    (key: ScreenKey) => {
      setSelection(key === state.current ? null : key);
      setFollowing(key === state.current);
      onStageInspected("dataset");
    },
    [state.current, onStageInspected],
  );

  function focusLatest() {
    setSelection(null);
    setFollowing(true);
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }

  function togglePause() {
    if (!canPause || busy) return;
    void perform(() => (paused ? fetchRuns.resume(projectId, runId) : fetchRuns.pause(projectId, runId)));
  }

  pauseAction.current = togglePause;

  useEffect(() => {
    onHeaderActionsChange({ canPause, paused, busy, togglePause: () => pauseAction.current() });
    return () => onHeaderActionsChange(null);
  }, [onHeaderActionsChange, canPause, paused, busy]);

  useEffect(() => {
    onAsideStatusChange(status);
    return () => onAsideStatusChange(null);
  }, [onAsideStatusChange, status]);

  const datasetSteps = useMemo(
    () => (
      <DatasetSteps
        state={state}
        view={view}
        onView={onView}
        mode={mode}
        evidence={trackEvidence}
        unavailable={unavailable}
      />
    ),
    [state, view, onView, mode, trackEvidence, unavailable],
  );
  useEffect(() => {
    onTrackStepsChange(datasetSteps);
    return () => onTrackStepsChange(null);
  }, [datasetSteps, onTrackStepsChange]);

  function openGate() {
    setDeferred(null);
  }

  async function accept() {
    if (!canWrite || !canAcceptDataset(state) || !state.stageId || submitted === "accept") return;
    const selection = state.selection;
    const chosen = selection?.ids.filter((id) => selectedArtifacts.includes(id)) ?? [];
    if (selection?.ids.length && !chosen.length) return;
    const stageId = state.stageId;
    const ok = await perform(() =>
      fetchRuns.acceptStage(projectId, runId, stageId, {
        selection: selection ? { [selection.key]: chosen } : {},
      }),
    );
    if (ok) setSubmitted("accept");
  }

  return (
    <section
      data-dataset-studio
      aria-label={`Dataset stage of ${session.label}`}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <div className="relative flex min-h-0 min-w-0 flex-1">
        <main
          ref={scroller}
          aria-label="Dataset scene"
          className="min-h-0 min-w-0 overflow-y-auto overscroll-contain bg-muted/25 [overflow-anchor:none]"
          onScroll={(event) => {
            const top = event.currentTarget.scrollTop;
            if (top < lastScroll.current - 2) setFollowing(false);
            lastScroll.current = top;
          }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={view}
              ref={content}
              data-scene={view}
              initial={reducedMotion ? false : { opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.22 }}
              className={cn(
                "mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-5 px-3 pt-4 pb-5 sm:px-6",
                (!following || selection !== null || Boolean(gate)) && "pb-16",
              )}
            >
              <header className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 border-b pb-4">
                <span className="pt-1 font-mono text-muted-foreground text-xs">
                  {String(index + 1).padStart(2, "0")}/10
                </span>
                <div className="min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-xl tracking-tight sm:text-2xl">{screen.title}</h2>
                    {"lane" in screen && <Lane lane={screen.lane} />}
                  </div>
                  <p className="mt-1 max-w-4xl text-muted-foreground text-sm">{SCREEN_PURPOSE[view]}</p>
                  <div className="mt-3">
                    <StepEvidence screen={view} state={state} result={stepResult(view, state, artifacts)} />
                  </div>
                </div>
                <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                  {!reducedMotion && workingStep && <WorkOrb step={state.current} size={20} />}
                  {!reducedMotion && waitingForUser && <WorkOrb step={state.current} waiting size={20} />}
                  <Signal tone={statusTone}>{status}</Signal>
                  <AnimatePresence initial={false}>
                    {arrival && (
                      <motion.span
                        key={arrival.seq}
                        role="status"
                        aria-label={`Updated: ${arrival.title}`}
                        initial={reducedMotion ? false : { opacity: 0, y: 3, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -2 }}
                        transition={{ duration: reducedMotion ? 0 : 0.18 }}
                        className="max-w-48 truncate rounded-full border bg-background px-2 py-1 text-muted-foreground text-xs"
                      >
                        Updated · {arrival.title}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </div>
              </header>
              {ready && <WhyStopped state={state} />}
              {alongside.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground text-xs">Running alongside</span>
                  {alongside.map((entry) => (
                    <Button variant="outline" size="xs" key={entry.key} onClick={() => onView(entry.key)}>
                      {"lane" in entry && <Lane lane={entry.lane} />}
                      {entry.label}
                    </Button>
                  ))}
                </div>
              )}
              {!ready && session.datasetStream === "loading" && (
                <div role="status" className="flex flex-col gap-2">
                  <span className="text-muted-foreground text-sm">Loading Dataset activity…</span>
                  <Skeleton className="h-24 w-full" />
                </div>
              )}
              {ready && !hasAnyEvidence && (
                <Pane title="No Dataset activity yet">
                  <p>Work will appear here as the Platform records it.</p>
                </Pane>
              )}
              {loading && (
                <p role="status" className="text-muted-foreground text-xs">
                  Loading stage artifacts…
                </p>
              )}
              {view === "card" && ready && !loading && hasAnyEvidence && !hasDataCard && (
                <Pane title="Data card">
                  <p className="text-muted-foreground text-sm">A data card has not been published for this run.</p>
                </Pane>
              )}
              {view === "review" && (hasAnyEvidence || showHandoff) && (
                <div className={showHandoff ? wideColumns : undefined}>
                  <ReviewSummary state={state} artifacts={artifacts} topic={session.state.topic} />
                  {showHandoff && (
                    <div className="flex min-w-0 flex-col gap-4">
                      {state.status === "COMPLETED" && Boolean(state.selection?.ids.length) && (
                        <Pane title="Choose the records to carry forward">
                          <div className="grid gap-2">
                            {state.selection?.ids.map((id) => (
                              <FieldLabel key={id}>
                                <Checkbox
                                  checked={selectedArtifacts.includes(id)}
                                  onCheckedChange={(checked) =>
                                    setSelectedArtifacts((previous) =>
                                      checked ? [...previous, id] : previous.filter((item) => item !== id),
                                    )
                                  }
                                />
                                <code className="break-all">{id}</code>
                              </FieldLabel>
                            ))}
                          </div>
                        </Pane>
                      )}
                      <Acceptance
                        state={state}
                        canWrite={canWrite}
                        disabled={
                          busy ||
                          loading ||
                          submitted === "accept" ||
                          Boolean(
                            state.selection?.ids.length &&
                              !state.selection.ids.some((id) => selectedArtifacts.includes(id)),
                          )
                        }
                        onAccept={() => void accept()}
                        onGate={openGate}
                      />
                    </div>
                  )}
                </div>
              )}
              {view === "review" && hasDataCard && <CardDocument artifacts={artifacts} />}
              {hasAnyEvidence && (
                <DatasetScene screen={view} state={state} artifacts={artifacts} topic={session.state.topic} />
              )}
              <StepChecks screen={view} state={state} />
            </motion.div>
          </AnimatePresence>
        </main>
        {(!following || selection) && (
          <div
            className={cn("pointer-events-none absolute right-2 bottom-3 z-10 sm:right-4", asideOpen && "lg:right-92")}
          >
            <Button size="sm" variant="outline" onClick={focusLatest} className="pointer-events-auto shadow-sm">
              <ArrowDown data-icon="inline-start" /> Follow the agents
            </Button>
          </div>
        )}
        {gate && gateKey && (
          <RunGate
            key={gateKey}
            gate={gate}
            open={gateOpen}
            canWrite={canWrite}
            disabled={busy || submitted === gateKey}
            onOpen={openGate}
            onLater={() => setDeferred(gateKey)}
            onAnswer={(answer) => {
              if (!canWrite || !state.stageId || submitted === gateKey) return;
              const stageId = state.stageId;
              void perform(() => fetchRuns.answerStageGate(projectId, runId, stageId, gate.id, answer)).then((ok) => {
                if (ok) setSubmitted(gateKey);
              });
            }}
          />
        )}
      </div>
    </section>
  );
}
