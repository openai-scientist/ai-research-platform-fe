"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowDown, ArrowRight, Check, CircleCheck, FileText } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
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
  words,
} from "@/lib/run-stream/dataset-model";
import type { RunSession } from "@/lib/run-stream/run-store";
import { ApiError } from "@/types/api";

import { AgentAvatar, PulseDot } from "../run-bits";
import { DatasetHandoff, WhyStopped } from "./decisions";
import { DatasetSteps, type PipelineStageKey } from "./run-chrome";
import { RunGate } from "./run-gate";
import { Pane, Signal } from "./scene-ui";
import { DatasetScene, EvidenceDialog } from "./scenes";
import { publishedScreens, SCREEN_FLOW, SCREEN_PURPOSE, SCREENS, screenStatus } from "./screens";
import { StepChecks } from "./step-evidence";
import type { DatasetArtifacts } from "./use-artifacts";
import { useDatasetArtifacts } from "./use-artifacts";
import { useDatasetPreview } from "./use-dataset-preview";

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

const STEP_DWELL_MS: Record<ScreenKey, number> = {
  intake: 6400,
  roles: 5600,
  review: 0,
};

function screenHasDisplayableContent(
  screen: ScreenKey,
  state: DatasetState,
  evidence: ReadonlySet<ScreenKey>,
  hasPreview: boolean,
): boolean {
  if (state.gate?.screen === screen) return true;
  if (evidence.has(screen)) return true;
  if (screen === "intake") return true;
  if (
    screen === "roles" &&
    (state.activity.some((e) => e.screen === "roles" && Boolean(e.outputs?.length)) ||
      Object.values(state.items).some((item) => item.screen === "roles"))
  ) {
    return true;
  }
  if (
    screen === "review" &&
    (state.current === "review" ||
      Boolean(state.startedScreens.review) ||
      Boolean(state.review) ||
      state.status === "COMPLETED")
  ) {
    return true;
  }
  void hasPreview;
  return false;
}

function stepResult(screen: ScreenKey, state: DatasetState, artifacts: DatasetArtifacts) {
  const card = artifacts.card;
  const snapshot = artifacts.snapshot;
  if (screen === "intake") {
    const source = record(card.source);
    const filename = string(source.filename);
    const rows = count(card.n_rows);
    const columns =
      count(card.n_columns) ?? (records(card.variables).length ? String(records(card.variables).length) : undefined);
    const split = { ...record(card.split), ...record(snapshot.split) };
    const exp = number(split.n_exploration) ?? number(record(split.parts).exploration);
    const conf = number(split.n_confirmation) ?? number(record(split.parts).confirmation);
    const res = number(split.n_reserve) ?? number(record(split.parts).reserve);
    const splitSummary =
      exp !== undefined && conf !== undefined
        ? `split ${count(exp)}/${count(conf)}${res ? `/${count(res)}` : ""}`
        : undefined;
    const checks = records(record(snapshot.ida_summary).checks);
    const recordedChecks = checks.length ? checks : records(snapshot.data_checks);
    const foundChecks = recordedChecks.filter((item) => item.result === "found").length;
    const screeningSummary = recordedChecks.length
      ? `${recordedChecks.length} checks${foundChecks ? ` · ${foundChecks} flagged` : ""}`
      : undefined;
    return (
      [filename, rows && `${rows} rows`, columns && `${columns} cols`, splitSummary, screeningSummary]
        .filter(Boolean)
        .join(" · ") || undefined
    );
  }
  if (screen === "roles") {
    const map = records(snapshot.question_map);
    const passes = state.activity.filter((event) => event.type === "dataset.agent.done");
    const toolCalls = passes.reduce((total, event) => total + (event.toolCalls ?? 0), 0);
    const changes = new Set(state.activity.flatMap((event) => event.outputs ?? [])).size;
    const gaps = map.filter((item) => item.coverage === "gap").length;
    return (
      [
        map.length ? `${map.length} role mappings` : undefined,
        map.length ? `${gaps} coverage ${gaps === 1 ? "gap" : "gaps"}` : undefined,
        passes.length && toolCalls > 0 ? `${count(toolCalls)} tool calls` : undefined,
        changes > 0 ? `${changes} recorded changes` : undefined,
      ]
        .filter(Boolean)
        .join(" · ") || undefined
    );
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
  platformDatasetPaused,
  onAsideStatusChange,
  onTrackStepsChange,
  onStageInspected,
  onScreenChange,
  onRegisterSelectScreen,
}: {
  session: RunSession;
  state: DatasetState;
  platformDatasetPaused?: boolean;
  onAsideStatusChange: (status: string | null) => void;
  onTrackStepsChange: (steps: ReactNode | null) => void;
  onStageInspected: (stage: PipelineStageKey) => void;
  onScreenChange: (screen: ScreenKey) => void;
  onRegisterSelectScreen?: (select: ((screen: ScreenKey) => void) | null) => void;
}) {
  const { runId, projectId, interactionMode: mode } = session;
  const { data: project } = useProjectDetailQuery(projectId);
  const canWrite = Boolean(project && getProjectAccess(project.data.my_role, project.data.status).canWrite);
  const ready = session.datasetStream === "ready";
  const unavailable = session.datasetStream === "unavailable";
  const attemptKey = `${runId}:${state.stageId ?? "pending"}`;
  const lastAttempt = useRef(attemptKey);
  const datasetPacing = session.datasetPacing;
  const pacingLive = Boolean(datasetPacing?.active);
  const checkpointSeq = pacingLive ? state.lastSeq : undefined;
  const { artifacts, loading } = useDatasetArtifacts(projectId, runId, state, ready, checkpointSeq);
  const preview = useDatasetPreview(projectId, runId, ready);
  const evidence = useMemo(() => publishedScreens(artifacts), [artifacts]);
  const evidenceKey = [...evidence].sort().join("|");
  // biome-ignore lint/correctness/useExhaustiveDependencies: keep the array stable until the set of published screens changes
  const trackEvidence = useMemo(() => evidence, [evidenceKey]);
  const { perform, busy } = useStageCommand();
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [selection, setSelection] = useState<ScreenKey | null>(null);
  const [following, setFollowing] = useState(true);
  const [deferred, setDeferred] = useState<string | null>(null);
  const [arrival, setArrival] = useState<{ seq: number; title: string } | null>(null);
  const lastSeenEvent = useRef(state.activity.at(-1)?.seq ?? state.lastSeq);
  const scroller = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const lastScroll = useRef(0);
  const reducedMotion = useReducedMotion();
  const paused =
    platformDatasetPaused ??
    (state.phase === "paused" || (session.currentStageKey === "dataset" && Boolean(session.pipelinePaused)));
  const terminal = ["ACCEPTED", "FAILED", "STOPPED", "SUPERSEDED", "GAP"].includes(state.status ?? "");
  const failed = state.status === "FAILED" || state.phase === "failed";
  const failure = state.failure ?? (session.currentStageKey === "dataset" ? session.state.failure : undefined);
  const hasPreview = Boolean(preview.data && preview.data.columns.length > 0);
  const enteredLiveRef = useRef(
    !terminal && (pacingLive || state.status === "RUNNING" || state.status === undefined || state.lastSeq === 0),
  );
  if (pacingLive || state.status === "RUNNING") {
    enteredLiveRef.current = true;
  }
  const previewLoadingRef = useRef(preview.loading);
  previewLoadingRef.current = preview.loading;
  const artifactsLoadingRef = useRef(loading);
  artifactsLoadingRef.current = loading;

  const [presentedScreen, setPresentedScreen] = useState<ScreenKey>(() =>
    terminal ||
    (state.status === "COMPLETED" && !pacingLive) ||
    (state.lastSeq > 0 && !pacingLive && state.status !== "RUNNING")
      ? state.current
      : "intake",
  );
  const presentedAtRef = useRef<number>(Date.now());
  const [settledGateKey, setSettledGateKey] = useState<string | null>(null);

  const presentedIdx = SCREENS.findIndex((entry) => entry.key === presentedScreen);
  const currentIdx = SCREENS.findIndex((entry) => entry.key === state.current);
  const gateIdx = state.gate ? SCREENS.findIndex((entry) => entry.key === state.gate?.screen) : -1;
  const maxBackendIdx = Math.max(currentIdx, gateIdx, state.status === "COMPLETED" ? SCREENS.length - 1 : 0);

  // Follow recorded work in order; Data Card preparation belongs in the review step even before its output arrives.
  const nextWalkScreen: ScreenKey | null = (() => {
    if (selection !== null || paused || terminal || datasetPacing?.paused) return null;
    if (presentedIdx < 0 || presentedIdx >= maxBackendIdx) return null;
    const candidateIdx = presentedIdx + 1;
    const candidateKey = SCREENS[candidateIdx]?.key;
    if (!candidateKey) return null;
    if (screenHasDisplayableContent(candidateKey, state, evidence, hasPreview)) {
      return candidateKey;
    }
    // Never jump onto an empty next step while the LLM is still computing it.
    // Only skip a genuinely empty intermediate step if a later step already has real displayable content.
    for (let k = candidateIdx + 1; k <= maxBackendIdx; k++) {
      const laterKey = SCREENS[k]?.key;
      if (laterKey && screenHasDisplayableContent(laterKey, state, evidence, hasPreview)) {
        return laterKey;
      }
    }
    return null;
  })();

  const pacingSpeed = datasetPacing?.speed ?? 1;
  useEffect(() => {
    if (!nextWalkScreen) return;
    let timer: number | null = null;
    let cancelled = false;
    const baseDwell = reducedMotion ? 120 : Math.round(STEP_DWELL_MS[presentedScreen] / pacingSpeed);
    const elapsed = Date.now() - presentedAtRef.current;
    const initialDelay = Math.max(reducedMotion ? 80 : 300, baseDwell - elapsed);

    const scheduleAdvance = (waitMs: number) => {
      timer = window.setTimeout(() => {
        if (cancelled) return;
        if (content.current?.querySelector('[data-intake-pending="true"]')) {
          // Actual screening work must finish even when presentation animations are disabled.
          scheduleAdvance(500);
          return;
        }
        if (
          !reducedMotion &&
          presentedScreen === "intake" &&
          (previewLoadingRef.current || artifactsLoadingRef.current)
        ) {
          scheduleAdvance(500);
          return;
        }
        if (
          !reducedMotion &&
          content.current?.querySelector('[data-cursor="active-item"], [data-intake-animating="true"]')
        ) {
          // Wait for active intake marking or row-by-row cursor walk to finish before advancing.
          scheduleAdvance(650);
          return;
        }
        presentedAtRef.current = Date.now();
        setPresentedScreen(nextWalkScreen);
      }, waitMs);
    };

    scheduleAdvance(initialDelay);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [nextWalkScreen, pacingSpeed, presentedScreen, reducedMotion]);

  const rawGateKey = state.gate ? `${state.gate.id}:${state.gate.openedAt ?? ""}` : null;
  const pacingCatchingUp = Boolean(pacingLive && (datasetPacing?.queued ?? 0) > 0);
  const walkingBeforeGate = Boolean(
    state.gate && selection === null && !terminal && presentedIdx >= 0 && gateIdx >= 0 && presentedIdx < gateIdx,
  );

  useEffect(() => {
    if (!rawGateKey || !state.gate || !ready || pacingCatchingUp || walkingBeforeGate) {
      setSettledGateKey(null);
      return;
    }
    if (reducedMotion || presentedScreen !== state.gate.screen) {
      setSettledGateKey(rawGateKey);
      return;
    }
    const elapsed = Date.now() - presentedAtRef.current;
    const wait = Math.max(0, 1400 - elapsed);
    if (wait === 0) {
      setSettledGateKey(rawGateKey);
      return;
    }
    const timer = window.setTimeout(() => setSettledGateKey(rawGateKey), wait);
    return () => window.clearTimeout(timer);
  }, [pacingCatchingUp, presentedScreen, rawGateKey, ready, reducedMotion, state.gate, walkingBeforeGate]);

  const gate = ready && !pacingCatchingUp && !walkingBeforeGate && settledGateKey === rawGateKey ? state.gate : null;
  const gateKey = gate ? `${gate.id}:${gate.openedAt ?? ""}` : null;
  const gateOpen = Boolean(gate && deferred !== gateKey);
  const hasAnyEvidence = state.lastSeq > 0 || Object.values(artifacts).some((entry) => Object.keys(entry).length > 0);
  const latestEvent = state.activity.at(-1);
  const latestEventSeq = latestEvent?.seq;
  const latestEventTitle = latestEvent?.title;
  const latestEventType = latestEvent?.type;
  const latestEventTimestamp = latestEvent?.timestamp;
  const latestEventScreen = latestEvent?.screen;
  const latestEventRunning = latestEvent?.running;
  const liveWork =
    ready && !paused && !terminal && (state.status === "RUNNING" || pacingLive) && !datasetPacing?.paused && !gate;

  const walkingSteps = Boolean(nextWalkScreen);
  const presentedState = useMemo(
    () => (!terminal && presentedScreen !== state.current ? { ...state, current: presentedScreen } : state),
    [presentedScreen, state, terminal],
  );
  const trackState = walkingSteps ? presentedState : state;
  const view = selection ?? presentedScreen;
  const status = screenStatus(presentedState, view, evidence, unavailable);
  const index = SCREENS.findIndex((screen) => screen.key === view);
  const screen = SCREENS[index];
  const activeAsideStatus = state.gate?.screen === view ? "Needs you" : paused ? "Paused" : status;
  const alongside = SCREENS.filter(
    (entry) =>
      entry.key !== view && state.progress[entry.key]?.running && !paused && !terminal && state.status !== "COMPLETED",
  );
  const [sceneAnimating, setSceneAnimating] = useState(false);
  useEffect(() => {
    const host = content.current;
    if (!host || reducedMotion || view !== "review") {
      setSceneAnimating(false);
      return;
    }
    const sync = () => setSceneAnimating(Boolean(host.querySelector('[data-intake-animating="true"]')));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-intake-animating"],
    });
    return () => observer.disconnect();
  }, [reducedMotion, view]);

  const walkingBeforeHandoff = Boolean(
    canAcceptDataset(state) && selection === null && !terminal && presentedScreen !== "review",
  );
  const handoffKey =
    ready &&
    !paused &&
    !pacingCatchingUp &&
    !walkingBeforeHandoff &&
    !sceneAnimating &&
    canWrite &&
    canAcceptDataset(state)
      ? `accept:${state.stageId}`
      : null;
  const stepCheckCount = Object.values(state.items).filter((item) => item.screen === view).length;
  const recordedOutputs = useMemo(
    () => [...new Set(state.activity.filter((event) => event.screen === view).flatMap((event) => event.outputs ?? []))],
    [state.activity, view],
  );
  const workingStep = liveWork && status === "Working" && view === presentedScreen;
  const stepDone =
    view === "review"
      ? state.status === "ACCEPTED"
      : status === "Recorded" || (evidence.has(view) && !workingStep && status !== "Working" && status !== "Needs you");
  const [flowInput, plannedOutput] = SCREEN_FLOW[view];
  const flowOutput = view === "review" && state.status !== "ACCEPTED" ? "Data Card review" : plannedOutput;
  const takeaway = stepResult(view, state, artifacts);

  useEffect(() => {
    if (lastAttempt.current === attemptKey) return;
    lastAttempt.current = attemptKey;
    const liveAttempt =
      !terminal && (pacingLive || state.status === "RUNNING" || state.status === undefined || state.lastSeq === 0);
    enteredLiveRef.current = liveAttempt;
    setSelection(null);
    setArrival(null);
    setSettledGateKey(null);
    presentedAtRef.current = Date.now();
    setPresentedScreen(terminal || (state.status === "COMPLETED" && !liveAttempt) ? state.current : "intake");
    lastSeenEvent.current = state.activity.at(-1)?.seq ?? state.lastSeq;
  }, [attemptKey, pacingLive, state.activity, state.current, state.lastSeq, state.status, terminal]);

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
      latestEventType === "dataset.agent.call" ||
      latestEventType === "dataset.agent.turn" ||
      latestEventType === "dataset.agent.tool" ||
      latestEventType === "dataset.agent.tool.failed" ||
      latestEventType === "dataset.scan" ||
      latestEventType === "dataset.public_search" ||
      latestEventType === "dataset.public_import" ||
      latestEventType === "artifact.delivered" ||
      (latestEventType === "dataset.progress" && latestEventRunning === false) ||
      latestEventType === "dataset.review" ||
      latestEventType === "review.completed" ||
      latestEventType === "decision.recorded" ||
      latestEventType === "dataset.assumption" ||
      latestEventType === "run.gate_opened" ||
      latestEventType === "run.gate_closed" ||
      latestEventType === "run.published" ||
      latestEventType === "dataset.action";
    const recordedAt = Date.parse(latestEventTimestamp);
    const age = Date.now() - recordedAt;
    const freshEnough = pacingLive || (Number.isFinite(recordedAt) && age >= -1000 && age <= 8000);
    if (!liveWork || latestEventScreen !== view || !meaningful || !freshEnough) {
      return;
    }

    setArrival({ seq: latestEventSeq, title: latestEventTitle });
    const timer = window.setTimeout(
      () => setArrival((current) => (current?.seq === latestEventSeq ? null : current)),
      reducedMotion ? 500 : 850,
    );
    return () => window.clearTimeout(timer);
  }, [
    latestEventRunning,
    latestEventScreen,
    latestEventSeq,
    latestEventTimestamp,
    latestEventTitle,
    latestEventType,
    liveWork,
    pacingLive,
    reducedMotion,
    view,
  ]);

  useEffect(() => {
    if (failed && failure) toast.error(failure, { position: "bottom-right", id: `dataset-failed:${state.stageId}` });
  }, [failed, failure, state.stageId]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || content.current?.dataset.scene !== view) return;
    el.scrollTop = 0;
    lastScroll.current = 0;
  }, [view]);

  const onView = useCallback(
    (key: ScreenKey) => {
      setSelection(key === presentedScreen ? null : key);
      setFollowing(key === presentedScreen);
      onStageInspected("dataset");
    },
    [onStageInspected, presentedScreen],
  );

  function focusLatest() {
    setSelection(null);
    setFollowing(true);
    if (scroller.current && presentedScreen !== "roles" && presentedScreen !== "review") {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }

  useEffect(() => {
    onAsideStatusChange(activeAsideStatus);
    return () => onAsideStatusChange(null);
  }, [activeAsideStatus, onAsideStatusChange]);

  useEffect(() => {
    void session.runId;
    void state.stageId;
    setSelection(null);
    setFollowing(true);
  }, [session.runId, state.stageId]);

  useEffect(() => {
    onScreenChange(view);
  }, [view, onScreenChange]);

  useEffect(() => {
    onRegisterSelectScreen?.(onView);
    return () => onRegisterSelectScreen?.(null);
  }, [onRegisterSelectScreen, onView]);

  const datasetSteps = useMemo(
    () => (
      <DatasetSteps
        state={trackState}
        view={view}
        onView={onView}
        mode={mode}
        evidence={trackEvidence}
        unavailable={unavailable}
        liveWork={liveWork}
      />
    ),
    [trackState, view, onView, mode, trackEvidence, unavailable, liveWork],
  );
  useEffect(() => {
    onTrackStepsChange(datasetSteps);
    return () => onTrackStepsChange(null);
  }, [datasetSteps, onTrackStepsChange]);

  function openGate() {
    setDeferred(null);
  }

  async function accept(chosen: string[]) {
    if (!handoffKey || !state.stageId || submitted === handoffKey) return;
    const selection = state.selection;
    if (selection?.ids.length && !chosen.length) return;
    const stageId = state.stageId;
    const ok = await perform(() =>
      fetchRuns.acceptStage(projectId, runId, stageId, {
        selection: selection ? { [selection.key]: chosen } : {},
      }),
    );
    if (ok) setSubmitted(handoffKey);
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
          className="min-h-0 min-w-0 flex-1 overflow-x-clip overflow-y-auto overscroll-contain bg-background [overflow-anchor:none]"
          onScroll={(event) => {
            const top = event.currentTarget.scrollTop;
            if (top < lastScroll.current - 2) {
              setFollowing(false);
            }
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
                "mx-auto flex w-full min-w-0 flex-col gap-5 pt-5 pb-12",
                view === "intake" || view === "roles" ? "max-w-none px-3 md:px-6" : "max-w-[1600px] px-4 md:px-8",
                (!following || selection !== null || Boolean(gate || handoffKey)) && "pb-24",
              )}
            >
              <header className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3.5 gap-y-2 border-b pb-3.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                <span className="pt-1 font-mono text-muted-foreground text-xs">
                  {String(index + 1).padStart(2, "0")}/{String(SCREENS.length).padStart(2, "0")}
                </span>
                <div className="min-w-0">
                  <h2 className="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-lg tracking-tight">
                    {screen.title}
                  </h2>
                  <p className="mt-1 max-w-[68ch] text-muted-foreground text-sm">{SCREEN_PURPOSE[view]}</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                    <span className="text-muted-foreground">Builds on</span>
                    <span className="inline-flex h-6 items-center rounded-md bg-muted px-2 text-foreground/80">
                      {flowInput}
                    </span>
                    <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
                    <span className="text-muted-foreground">Writes</span>
                    <motion.span
                      layout={!reducedMotion}
                      className={cn(
                        "relative inline-flex h-6 items-center gap-1 overflow-hidden rounded-md border px-2 transition-colors duration-500",
                        stepDone
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                          : "border-foreground/20 border-dashed text-muted-foreground",
                        workingStep && !stepDone && "border-sky-500/50 border-solid text-foreground",
                      )}
                    >
                      {workingStep && !stepDone && !reducedMotion && (
                        <motion.span
                          aria-hidden
                          className="absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-sky-500/15 to-transparent"
                          initial={{ x: "-100%" }}
                          animate={{ x: "220%" }}
                          transition={{ duration: 1.4, repeat: Number.POSITIVE_INFINITY, ease: "linear" }}
                        />
                      )}
                      {stepDone ? (
                        <motion.span
                          initial={reducedMotion ? false : { scale: 0 }}
                          animate={{ scale: 1 }}
                          transition={{ type: "spring", stiffness: 500, damping: 20 }}
                        >
                          <Check className="size-3" />
                        </motion.span>
                      ) : (
                        <FileText className="size-3" />
                      )}
                      <span className="relative">{flowOutput}</span>
                    </motion.span>
                  </div>
                  {takeaway && (
                    <motion.p
                      initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-2 flex items-center gap-2 font-medium text-sm"
                    >
                      <CircleCheck className="size-3.5 shrink-0 text-emerald-600" />
                      <span className="min-w-0 break-words">{takeaway}</span>
                    </motion.p>
                  )}
                </div>
                <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-3 sm:col-start-3 sm:justify-end sm:pt-0.5">
                  {screen.kind === "code" ? (
                    <span className="inline-flex h-6 items-center rounded-md bg-muted px-2 font-mono text-[11px] text-muted-foreground">
                      Code
                    </span>
                  ) : (
                    <ul className="flex pl-2" aria-label="Agents assigned to this step">
                      {screen.cast.map((role) => (
                        <li key={role} className="-ml-2 rounded-full bg-background p-0.5">
                          <AgentAvatar agent={role} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {status === "Needs you" ? (
                    <span className="inline-flex h-6 items-center gap-2 rounded-full bg-amber-500/15 px-2.5 font-medium text-amber-800 text-xs dark:text-amber-300">
                      <PulseDot className="bg-amber-500" />
                      Needs you
                    </span>
                  ) : stepDone ? (
                    <motion.span
                      initial={reducedMotion ? false : { scale: 0.7 }}
                      animate={{ scale: 1 }}
                      className="inline-flex h-6 items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 font-medium text-emerald-700 text-xs dark:text-emerald-300"
                    >
                      <Check className="size-3" />
                      Done
                    </motion.span>
                  ) : workingStep || status === "Working" ? (
                    <span className="inline-flex h-6 items-center gap-2 rounded-full bg-sky-500/12 px-2.5 font-medium text-sky-700 text-xs dark:text-sky-300">
                      <PulseDot className="bg-sky-500" />
                      In progress
                    </span>
                  ) : (
                    <span className="inline-flex h-6 items-center rounded-full bg-muted px-2.5 font-medium text-muted-foreground text-xs">
                      {paused ? "Paused" : status}
                    </span>
                  )}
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
                        className="max-w-48 truncate rounded-full border bg-card px-2 py-0.5 text-muted-foreground text-xs"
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
              {hasAnyEvidence && (
                <DatasetScene
                  screen={view}
                  state={presentedState}
                  artifacts={artifacts}
                  preview={preview}
                  topic={session.state.topic}
                  follow={following}
                  playScene={Boolean(enteredLiveRef.current && !failed && selection === null)}
                  playbackPaused={paused || Boolean(datasetPacing?.paused)}
                  onNavigate={onView}
                  onOpenGate={gate ? openGate : undefined}
                />
              )}
              {(stepCheckCount > 0 || recordedOutputs.length > 0) && (
                <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                  {stepCheckCount > 0 && (
                    <EvidenceDialog
                      title="Step checks"
                      description="Recorded check outcomes and reasons for the selected Dataset step."
                      actionLabel={`Open step checks · ${stepCheckCount}`}
                    >
                      <StepChecks screen={view} state={state} />
                    </EvidenceDialog>
                  )}
                  {recordedOutputs.length > 0 && (
                    <EvidenceDialog
                      title="Recorded outputs"
                      description="Artifacts and affected columns recorded for this Dataset step."
                      actionLabel={`Recorded outputs · ${recordedOutputs.length}`}
                    >
                      <ul className="flex flex-wrap gap-2">
                        {recordedOutputs.map((name) => (
                          <li key={name}>
                            <Signal tone="good">{words(name)}</Signal>
                          </li>
                        ))}
                      </ul>
                    </EvidenceDialog>
                  )}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </main>
        {(!following || selection) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-3">
            <Button size="sm" variant="outline" onClick={focusLatest} className="pointer-events-auto shadow-sm">
              <ArrowDown data-icon="inline-start" /> Follow the agents
            </Button>
          </div>
        )}
        {handoffKey && (
          <DatasetHandoff
            key={handoffKey}
            selection={state.selection}
            disabled={busy || loading || submitted === handoffKey}
            onAccept={(ids) => void accept(ids)}
          />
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
