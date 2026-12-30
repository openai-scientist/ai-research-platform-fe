"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ChevronLeft, Flag, Lightbulb, Lock } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { useRunAnswerGate } from "@/components/run-answer-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  hswRootKey,
  invalidateHswWorkspace,
  useHswCanvas,
  useHswEvidence,
  useHswHandoff,
  useHswPhases,
  useHswProgress,
  useHswRuns,
  useHswStudioSummary,
} from "@/hooks/use-hsw-workflow";
import { useWorkspaceAgent } from "@/hooks/use-workspace-agent";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { hswApi, type QuestionPhaseKey, type WorkspaceRunRecord } from "@/lib/api/services/hsw";
import type { HswStudioSummary } from "@/lib/api/services/hsw/studio-summary";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { stageUrl, withStageQuery } from "@/lib/projects/project-url";
import { ApiError } from "@/types/api";

import { RunStarter } from "../../../_components/run-starter";
import { PulseDot } from "../../../_components/run-studio/run-bits";
import { STATUS_TONE } from "../../../_components/run-studio/run-meta";
import { affectTheme } from "../data-studio/affect-theme";
import { DataStudioSkeleton } from "../data-studio/data-studio";
import { isOpenLink } from "../data-studio/handoff-link";
import { handedOnSays } from "../data-studio/handoff-next";
import { RunBar } from "../data-studio/run-bar";
import { hypothesisRunResult } from "../data-studio/run-result";
import { FollowAgentBanner, LiveWorkstreamBanner, PausedRunBanner } from "../data-studio/sheet/live-agent-choreography";
import { StudioComposer, useNowComposerMode } from "../data-studio/studio-composer";
import { derivePauseExplanation, type TimelineItem } from "../data-studio/timeline-reducer";
import { useFinishRun, useProjectLinks } from "../data-studio/use-handoffs";
import { useOpenDecisions, WorkspaceTimeline } from "../data-studio/workspace-timeline";
import { EndRunButton } from "../end-run-dialog";
import { useNextHandoff } from "../next-handoff";
import { StudioLayout } from "../studio-layout";
import { type StudioStep, StudioStepPage, StudioSteps } from "../studio-steps";
import { useRunRights } from "../use-can-write";
import { useEndedRun } from "../use-ended-run";
import { useStudioLoading } from "../use-studio-loading";
import { askScreen, questionForWorkspaceFocus, WorkspaceAskContext, type WorkspaceAskFocus } from "../workspace-ask";
import { adaptHswGate } from "./hsw-gate-adapter";
import { deriveHswLiveChoreography } from "./hsw-live-choreography";
import { deriveHswLiveFeed } from "./hsw-live-effects";
import { RestatementDialog } from "./hsw-restatement-dialog";
import {
  formatRunTag,
  HswContractAside,
  HswHandoffDetailDialog,
  HswHandoffsView,
  HswRunHistoryView,
  HswSettingsView,
} from "./hsw-workspace-views";
import { PinDataCardDialog } from "./pin-data-card-dialog";
import { plainDomain } from "./plain-copy";
import { lastPublicationDeclined, PUBLISH_AGAIN_PROMPT } from "./publication-request";
import { ContextScene, QuestionScene } from "./scenes/context-question-scene";
import { CritiqueScene, HandoffScene } from "./scenes/critique-handoff-scene";
import { HypothesisScene } from "./scenes/hypothesis-scene";
import { LiteratureScene, SynthesisScene } from "./scenes/literature-synthesis-scene";
import { HswDataCardDialog, HswHeaderStrip } from "./scenes/scene-shared";
import { QUESTION_START_PROMPT } from "./start-question-agent";

type HswWorkspaceView = "run" | "runs" | "handoffs" | "settings";

const HSW_VIEW_TITLES: Record<Exclude<HswWorkspaceView, "run">, string> = {
  runs: "Run history",
  handoffs: "Handoffs",
  settings: "Settings",
};

type HswStageKey = "context" | "literature" | "hypotheses" | "handoff";

const PHASE_ORDER: Array<{
  key: QuestionPhaseKey;
  label: string;
  group: HswStageKey;
  headline: string;
  subtitle: string;
}> = [
  {
    key: "context",
    label: "Context",
    group: "context",
    headline: "Set the goal and the data",
    subtitle: "What the study should help decide, and the data it uses.",
  },
  {
    key: "question",
    label: "Question",
    group: "context",
    headline: "Choose the main research question",
    subtitle: "The agent proposes questions, checks what could go wrong with each, and you choose one.",
  },
  {
    key: "literature",
    label: "Literature",
    group: "literature",
    headline: "Read earlier studies",
    subtitle: "What was searched, which papers were kept and why, with quotes checked against the source.",
  },
  {
    key: "synthesis",
    label: "Synthesis",
    group: "literature",
    headline: "See what is known and what is missing",
    subtitle: "The kept papers put together: what they agree on, and what no one has answered yet.",
  },
  {
    key: "hypothesis",
    label: "Hypothesis",
    group: "hypotheses",
    headline: "Research hypotheses",
    subtitle: "Compare the claims and see what would support or challenge each one.",
  },
  {
    key: "critique",
    label: "Critique",
    group: "handoff",
    headline: "Independent review",
    subtitle: "A second agent looks for weak points. Answer them, or carry them on as known limits.",
  },
  {
    key: "handoff",
    label: "Handoff",
    group: "handoff",
    headline: "Review the Design brief",
    subtitle: "Read the question, the hypotheses and the limits once more before they go to Design.",
  },
];

const LITERATURE_START_PROMPT =
  "Review the literature for the primary question. Screen studies and extract verified evidence.";

/** Whether the review of the literature has found nothing yet; unknown while the summary loads. */
function noStudiesYet(summary: HswStudioSummary | null | undefined): boolean {
  if (!summary) return false;
  const { sources = [], verified_literature = [], flow = {} } = summary.evidence ?? {};
  return sources.length === 0 && verified_literature.length === 0 && !flow.identified && !flow.found;
}

const AUTO_FINISH_RETRIES = 4;
const AUTO_FINISH_DELAY_MS = 3000;

export function QuestionStudio({
  project,
  userId,
  canWrite,
  canAsk = canWrite,
  workspace,
  run,
}: {
  project: ProjectItem;
  userId: string;
  canWrite: boolean;
  /** May ask the read-only assistant, also once the run is finished. */
  canAsk?: boolean;
  workspace: ProjectWorkspace;
  run: WorkspaceRunRecord;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const currentRun = run;
  const openRun = run;
  const isRunWritable = canWrite && currentRun.status === "running";

  const [finishing, setFinishing] = useState<string | null>(null);
  const nextStage = useNextHandoff(project, "question", {
    finishing: finishing === currentRun.id,
    id: currentRun.id,
    workspaceId: workspace.id,
    title: workspace.name,
  });
  const phasesQuery = useHswPhases(project.id, workspace.id, currentRun.id);
  const progressQuery = useHswProgress(project.id, workspace.id, currentRun.id);
  const studioSummaryQuery = useHswStudioSummary(project.id, workspace.id, currentRun.id);
  const canvasQuery = useHswCanvas(project.id, workspace.id, currentRun.id);
  const evidenceQuery = useHswEvidence(project.id, workspace.id, currentRun.id);
  const handoffQuery = useHswHandoff(project.id, workspace.id, currentRun.id);
  const runsQuery = useHswRuns(project.id, workspace.id);

  const rawView = searchParams.get("view");
  const view: HswWorkspaceView =
    rawView === "runs" || rawView === "handoffs" || rawView === "settings" ? rawView : "run";
  const runs = runsQuery.data ?? [];
  const { canStart } = useRunRights(project);
  // the stage page starts runs
  const newRun = canStart ? () => router.push(withStageQuery(stageUrl(project, "question"), { new: "1" })) : undefined;
  const [selectedHandoffId, setSelectedHandoffId] = useState<string | null>(null);
  const [dataCardDialogOpen, setDataCardDialogOpen] = useState(false);
  const [headerPinDialogOpen, setHeaderPinDialogOpen] = useState(false);
  // the address the run is open at: its short one, or the Workspace's with the run named
  const pathname = usePathname();
  const homeHref = withStageQuery(pathname, { runId: searchParams.get("runId") });

  useEffect(() => {
    const err = studioSummaryQuery.error;
    if (!(err instanceof ApiError)) return;
    if (err.code === "RUN_MISMATCH" || err.code === "RUN_ID_REQUIRED") {
      toast.error(err.message || "Choose a run to open.", {
        id: err.code === "RUN_MISMATCH" ? "hsw-run-mismatch" : "hsw-run-required",
      });
      void queryClient.invalidateQueries({ queryKey: ["stage-history", project.id] });
      void queryClient.invalidateQueries({ queryKey: [...hswRootKey(project.id, workspace.id), "runs"] });
    }
  }, [project.id, queryClient, studioSummaryQuery.error, workspace.id]);

  // Reuse the exact same SSE workspace agent + timeline + tutor engine as DSW
  const agent = useWorkspaceAgent({
    projectId: project.id,
    workspaceId: workspace.id,
    enabled: true,
    canWrite: isRunWritable,
    canAsk,
  });

  const { error, clearError } = agent;
  useEffect(() => {
    if (!error) return;
    toast.error(error.message || error.title);
    clearError();
  }, [clearError, error]);

  // Coalesce live SSE records (committed objects, silent tools, user answers, and tool finishes)
  // so every real backend output lands on the canvas immediately instead of waiting for turn end.
  const completedTools = agent.timeline.items.filter((item) => item.kind === "tool_card" && item.status === "ran");
  const completedCount = completedTools.length;
  const latestTool = completedTools.at(-1);
  const tool = latestTool?.kind === "tool_card" ? latestTool.tool : "";
  const status = agent.timeline.turnStatus;
  const lastSeq = agent.timeline.lastSeq;
  const turnRunning = status === "working" || status === "starting";
  const turnFailed = status === "failed";
  const latestTurnNote = agent.timeline.items.findLast(
    (item) => item.kind === "decision_note" && item.actor !== "critic" && item.title.startsWith("Turn "),
  );
  useEffect(() => {
    if (!turnFailed || agent.isReplaying || latestTurnNote?.kind !== "decision_note") return;
    toast.error(latestTurnNote.detail || "The agent could not finish this turn.", {
      id: `hsw-turn-failed-${workspace.id}-${latestTurnNote.id}`,
    });
  }, [agent.isReplaying, latestTurnNote, turnFailed, workspace.id]);
  const previous = useRef({ workspace: workspace.id, completedCount, lastSeq, status, replaying: agent.isReplaying });
  useEffect(() => {
    const before = previous.current;
    if (before.workspace !== workspace.id) {
      previous.current = { workspace: workspace.id, completedCount, lastSeq, status, replaying: agent.isReplaying };
      return;
    }
    // Never invalidate queries during initial historical SSE replay or on the single commit that flushes it:
    // the mount queries already fetched the current server state.
    if (agent.isReplaying || before.replaying) {
      previous.current = { workspace: workspace.id, completedCount, lastSeq, status, replaying: agent.isReplaying };
      return;
    }
    if (before.completedCount === completedCount && before.lastSeq === lastSeq && before.status === status) return;
    const timer = window.setTimeout(
      () => {
        previous.current = { workspace: workspace.id, completedCount, lastSeq, status, replaying: agent.isReplaying };
        const root = hswRootKey(project.id, workspace.id);
        const full = !turnRunning || completedCount - before.completedCount !== 1;
        const sections = /literature|search|screen|evidence|paper/i.test(tool)
          ? ["phases", "progress", "studio-summary", "evidence", "canvas"]
          : ["phases", "progress", "studio-summary", "canvas", "handoff"];
        void queryClient.invalidateQueries({
          queryKey: root,
          predicate: (query) => full || sections.includes(String(query.queryKey[root.length])),
        });
      },
      turnRunning ? 350 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [agent.isReplaying, completedCount, lastSeq, project.id, queryClient, status, tool, turnRunning, workspace.id]);

  const reducedMotion = Boolean(useReducedMotion());
  const serverCurrentPhase: QuestionPhaseKey = phasesQuery.data?.current ?? "context";
  const [following, setFollowing] = useState(true);
  const [viewedPhase, setViewedPhase] = useState<QuestionPhaseKey | null>(null);
  const activePhase: QuestionPhaseKey = following || viewedPhase === null ? serverCurrentPhase : viewedPhase;
  const [openDecision, setOpenDecision] = useState(0);
  const [openChatRequest, setOpenChatRequest] = useState(0);
  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);

  const [localTutor, setLocalTutor] = useState<TimelineItem[]>([]);

  const phaseMap = useMemo(() => {
    const map = new Map<QuestionPhaseKey, NonNullable<typeof phasesQuery.data>["phases"][number]>();
    for (const p of phasesQuery.data?.phases ?? []) {
      map.set(p.key, p);
    }
    return map;
  }, [phasesQuery.data?.phases]);

  // Later work can mark a step of a finished run out of date: its history stays as it ended.
  const runCompleted = currentRun.status === "completed";
  const projectLinks = useProjectLinks(project.id).data?.data;
  const handedOn = Boolean(
    projectLinks?.some(
      (link) => link.source?.run_id === currentRun.id && (isOpenLink(link) || link.status === "accepted"),
    ),
  );
  const doneCount = useMemo(
    () =>
      runCompleted ? PHASE_ORDER.length : (phasesQuery.data?.phases ?? []).filter((p) => p.state === "done").length,
    [phasesQuery.data?.phases, runCompleted],
  );

  const activePhaseMeta = PHASE_ORDER.find((p) => p.key === activePhase) ?? PHASE_ORDER[0];

  const { openAsk, openApproval, openApprovals } = useOpenDecisions(agent.timeline.items);

  const tutorRunning = agent.tutorBusy || agent.timeline.tutor.turnStatus !== "idle";
  const hasWaiting = Boolean(openAsk || openApproval);
  const hswRunToastDescription = [formatRunTag(currentRun.number), currentRun.title || workspace.name]
    .filter(Boolean)
    .join(" · ");
  const prevHswStatusRef = useRef<{ id: string; status: string }>({
    id: currentRun.id,
    status: currentRun.status,
  });

  useEffect(() => {
    const prev = prevHswStatusRef.current;
    prevHswStatusRef.current = { id: currentRun.id, status: currentRun.status };
    if (prev.id === currentRun.id && prev.status === "running" && currentRun.status === "completed") {
      toast.success("Hypothesis run completed", {
        id: `hsw-run-completed-${currentRun.id}`,
        description: hswRunToastDescription || undefined,
      });
    }
  }, [currentRun.id, currentRun.status, hswRunToastDescription]);

  const hswCompletedReady =
    canWrite &&
    currentRun.status === "running" &&
    !turnRunning &&
    !hasWaiting &&
    !agent.isReplaying &&
    (doneCount >= PHASE_ORDER.length || Boolean(handoffQuery.data?.handed));
  // A run whose handoff is published is closed here. Right after the publish, the agent's turn may
  // still be closing and the server answers RUN_BUSY: it is tried again a few times, and a refusal
  // that stays is said, with a way to close the run by hand, instead of leaving it running unseen.
  const autoCompletedRunRef = useRef<Set<string>>(new Set());
  // read by the toast button long after the effect ran
  const gate = useRunAnswerGate();
  const gateRef = useRef(gate);
  gateRef.current = gate;
  const { mutateAsync: finishRun } = useFinishRun(project.id, workspace.id, true);
  useEffect(() => {
    if (!hswCompletedReady) return;
    if (autoCompletedRunRef.current.has(currentRun.id)) return;
    autoCompletedRunRef.current.add(currentRun.id);
    const runId = currentRun.id;
    let cancelled = false;
    const finish = async () => {
      const done = await finishRun(runId);
      toast.success("Hypothesis run completed", {
        id: `hsw-run-completed-${runId}`,
        description:
          [hswRunToastDescription, handedOnSays(done.data.handed_on)].filter(Boolean).join(" · ") || undefined,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stage-history", project.id] }),
        queryClient.invalidateQueries({ queryKey: hswRootKey(project.id, workspace.id) }),
      ]);
    };
    const transient = (error: unknown) =>
      !(error instanceof ApiError) || error.status >= 500 || error.code === "RUN_BUSY" || error.status === 429;
    setFinishing(runId);
    void (async () => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          await finish();
          return;
        } catch (error) {
          if (cancelled) {
            autoCompletedRunRef.current.delete(runId);
            return;
          }
          if (attempt < AUTO_FINISH_RETRIES && transient(error)) {
            await new Promise((resolve) => setTimeout(resolve, AUTO_FINISH_DELAY_MS * (attempt + 1)));
            if (cancelled) {
              autoCompletedRunRef.current.delete(runId);
              return;
            }
            continue;
          }
          toast.warning("The run is still open", {
            id: `hsw-run-finish-failed-${runId}`,
            description: error instanceof ApiError ? error.message : "Closing the run failed.",
            duration: Number.POSITIVE_INFINITY,
            action: {
              label: "Finish run",
              onClick: async () => {
                if (!(await gateRef.current.confirm("finish this run and hand it off"))) return;
                void finish().catch((again) =>
                  toast.error(again instanceof ApiError ? again.message : "Could not finish the run."),
                );
              },
            },
          });
          return;
        }
      }
    })().finally(() => setFinishing(null));
    return () => {
      cancelled = true;
    };
  }, [currentRun.id, finishRun, hswCompletedReady, hswRunToastDescription, project.id, queryClient, workspace.id]);
  const [nowMode, setComposerMode] = useNowComposerMode(openAsk?.callId);
  const idle = currentRun.status === "running" && !turnRunning && !hasWaiting;
  const steps: StudioStep<QuestionPhaseKey>[] = PHASE_ORDER.map(({ key, label, group }) => ({
    note: {
      context: "Study context",
      question: "Primary research question",
      literature: "Verified sources",
      synthesis: "Research gaps",
      hypothesis: "Testable hypotheses",
      critique: "Independent review",
      handoff: "Handoff brief",
    }[key],
    key,
    label,
    stage: {
      context: "Frame the question",
      literature: "Review evidence",
      hypotheses: "Form hypotheses",
      handoff: "Review & hand off",
    }[group],
    status: runCompleted
      ? "done"
      : hasWaiting && phasesQuery.data?.current === key
        ? "needs_you"
        : // a step whose minimum is met is not done while the agent still works in it
          turnRunning && phasesQuery.data?.current === key
          ? "in_progress"
          : idle && phaseMap.get(key)?.state === "in_progress"
            ? "paused"
            : (phaseMap.get(key)?.state ?? "unknown"),
  }));
  const runFailed = currentRun.status === "failed";
  const runStopped = currentRun.status === "stopped" || currentRun.status === "abandoned";
  const runTerminalStatus = runFailed ? "failed" : runStopped ? "stopped" : null;
  const runDisplayStatus = runFailed
    ? "failed"
    : runStopped
      ? "stopped"
      : currentRun.status === "completed"
        ? "completed"
        : turnRunning
          ? "running"
          : hasWaiting
            ? "waiting"
            : doneCount >= 7 && !turnFailed
              ? "completed"
              : "paused";

  const showPausedBanner =
    currentRun.status === "running" && !turnRunning && !hasWaiting && doneCount < 7 && agent.timeline.hasAgentActivity;
  const critiqueBlockers = studioSummaryQuery.data?.review?.critique?.blockers;
  const endedRun = useEndedRun(project.id, currentRun);
  const pauseExplanation = useMemo(
    () =>
      endedRun ??
      (showPausedBanner
        ? derivePauseExplanation(agent.timeline, {
            // each blocker is an open review finding; the banner names it by its text
            blockers: (critiqueBlockers ?? []).flatMap((blocker) =>
              typeof blocker.text === "string" ? [blocker.text] : [],
            ),
          })
        : null),
    [agent.timeline, endedRun, showPausedBanner, critiqueBlockers],
  );
  // The review runs once per round; another round is the researcher's call, which the agent cannot
  // make for them. When the review went stale, the banner offers that round instead of "Continue".
  const critiqueStale =
    !runCompleted &&
    (serverCurrentPhase === "critique" || serverCurrentPhase === "handoff") &&
    (studioSummaryQuery.data?.review?.critique?.state ?? "").toLowerCase() === "stale";
  const critiqueFailed =
    (serverCurrentPhase === "critique" || serverCurrentPhase === "handoff") &&
    (studioSummaryQuery.data?.review?.critique?.state ?? "").toLowerCase() === "failed";
  const [rerunningCritique, setRerunningCritique] = useState(false);
  const [restating, setRestating] = useState(false);
  // Once the Run's review rounds are spent, another round is refused: the agent records each
  // repaired finding as rechecked, then the researcher completes the Run restating the repairs.
  const critiqueRounds = studioSummaryQuery.data?.review?.critique?.rounds ?? null;
  const roundsSpent = Boolean(critiqueRounds && critiqueRounds.used >= critiqueRounds.max);
  // What is handed but the last review never read (the readiness "critique" condition names it),
  // as the H-numbers the researcher sees.
  const unreadLabels = useMemo(() => {
    const condition = (studioSummaryQuery.data?.review?.readiness?.levels ?? [])
      .flatMap((level) => level.conditions)
      .find((item) => item.name === "critique" && !item.holds);
    const ids = condition?.why.match(/(?:hypothesis|question)-[a-z0-9]+/gi) ?? [];
    const order = (progressQuery.data?.hypotheses ?? []).map((h) => h.id);
    return [...new Set(ids)].map((id) => (order.includes(id) ? `H${order.indexOf(id) + 1}` : "the main question"));
  }, [studioSummaryQuery.data?.review?.readiness?.levels, progressQuery.data?.hypotheses]);
  // Nothing is in the review yet: the next action starts it rather than continues it.
  const startsLiterature = serverCurrentPhase === "literature" && !turnFailed && noStudiesYet(studioSummaryQuery.data);
  // The agent does not repeat a request to publish that was declined: only the researcher reopens it.
  const publicationDeclined =
    serverCurrentPhase === "handoff" &&
    !critiqueStale &&
    !critiqueFailed &&
    lastPublicationDeclined(agent.timeline.items);
  const rerunReview = critiqueStale || (critiqueFailed && !roundsSpent);
  const bannerExplanation = useMemo(() => {
    if (endedRun) return endedRun;
    if (pauseExplanation && critiqueFailed && !roundsSpent) {
      return {
        ...pauseExplanation,
        tone: "warning" as const,
        title: "The review did not finish",
        reason:
          "The Critic could not complete its comparison, so this run has no independent review yet. Run it again.",
        fullDetail: null,
      };
    }
    if (pauseExplanation && publicationDeclined) {
      return {
        ...pauseExplanation,
        tone: "warning" as const,
        title: "Not published: you declined the last request",
        reason: "Nothing was published. When the package is ready, ask for a new request and approve it.",
        fullDetail: pauseExplanation.fullDetail ?? pauseExplanation.reason,
      };
    }
    return pauseExplanation && critiqueStale
      ? {
          ...pauseExplanation,
          tone: "warning" as const,
          title: roundsSpent ? "Review rounds used up" : "Review out of date",
          reason: roundsSpent
            ? `The ${critiqueRounds?.max ?? 3} review rounds of this run are spent. Ask the agent to record each finding you repaired, then complete the run with a short summary of the fixes.${unreadLabels.length > 0 ? ` The review never read ${unreadLabels.join(", ")}: it can be handed off only as the repair of a review finding; if it is not one, start a new run from the same Data Card.` : ""}`
            : "The hypotheses changed after the independent review. Only you can start another review round; the agent cannot run it.",
          fullDetail: pauseExplanation.reason,
        }
      : pauseExplanation;
  }, [
    critiqueFailed,
    critiqueRounds?.max,
    critiqueStale,
    endedRun,
    pauseExplanation,
    publicationDeclined,
    roundsSpent,
    unreadLabels,
  ]);
  const rerunCritique = async () => {
    if (rerunningCritique) return;
    setRerunningCritique(true);
    try {
      const response = await hswApi.runCritique(project.id, workspace.id, currentRun.id);
      if (response.data.state === "failed") {
        const reason = typeof response.data.reason === "string" ? response.data.reason : undefined;
        toast.error("Independent critique failed", { description: reason });
      } else {
        toast.success("Independent critique started.", {
          description: "Continue the run once the new review is in.",
        });
      }
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not run independent critique.");
    } finally {
      await invalidateHswWorkspace(queryClient, project.id, workspace.id);
      setRerunningCritique(false);
    }
  };

  const activeLiveStep =
    agent.timeline.liveSteps?.findLast((step) => step.status === "running") ?? agent.timeline.liveSteps?.at(-1) ?? null;

  const workingPhaseIdx = Math.max(
    0,
    PHASE_ORDER.findIndex((p) => p.key === serverCurrentPhase),
  );
  const workingPhaseMeta = PHASE_ORDER[workingPhaseIdx] ?? PHASE_ORDER[0];
  const workingPhaseLabel = `${String(workingPhaseIdx + 1).padStart(2, "0")} · ${workingPhaseMeta.label}`;
  const isViewingWorkingPhase = activePhase === serverCurrentPhase;

  const linkedColumns = useMemo(
    () => Object.keys(studioSummaryQuery.data?.context.data.roles ?? progressQuery.data?.data?.roles ?? {}),
    [studioSummaryQuery.data?.context.data.roles, progressQuery.data?.data?.roles],
  );

  const liveFeed = useMemo(
    () => deriveHswLiveFeed(agent.timeline.items, agent.timeline.liveSteps, agent.timeline.streaming?.text),
    [agent.timeline.items, agent.timeline.liveSteps, agent.timeline.streaming?.text],
  );
  const liveChoreography = useMemo(
    () =>
      deriveHswLiveChoreography({
        activePhase: serverCurrentPhase,
        working: turnRunning,
        activeLiveStep,
        liveSteps: agent.timeline.liveSteps,
        activeActor: agent.timeline.activeActor,
        fallbackAction: `Working on ${workingPhaseMeta.label.toLowerCase()}`,
        columns: linkedColumns,
      }),
    [
      serverCurrentPhase,
      turnRunning,
      activeLiveStep,
      agent.timeline.liveSteps,
      agent.timeline.activeActor,
      workingPhaseMeta.label,
      linkedColumns,
    ],
  );

  const tutorTimeline = useMemo(() => {
    const serverTexts = new Set(
      agent.timeline.tutor.items.filter((i) => i.kind === "user_message").map((i) => i.text.trim()),
    );
    const pending = localTutor.filter((item) => !(item.kind === "user_message" && serverTexts.has(item.text.trim())));
    return {
      ...agent.timeline.tutor,
      items: [...agent.timeline.tutor.items, ...pending].sort((a, b) => a.seq - b.seq),
    };
  }, [agent.timeline.tutor, localTutor]);

  const handleSelectPhase = (key: QuestionPhaseKey) => {
    if (key === serverCurrentPhase) {
      setFollowing(true);
      setViewedPhase(null);
    } else {
      setFollowing(false);
      setViewedPhase(key);
    }
    if (view !== "run") {
      router.push(homeHref);
    }
  };

  const handleFollowAgent = () => {
    setFollowing(true);
    setViewedPhase(null);
    if (view !== "run") {
      router.push(homeHref);
    }
  };

  const navigateView = (nextView: HswWorkspaceView) => {
    router.push(nextView === "run" ? homeHref : withStageQuery(homeHref, { view: nextView }));
  };

  const activeQueries = [phasesQuery, studioSummaryQuery];
  const loading = useStudioLoading(phasesQuery.isPending, agent);
  const missingQueries = activeQueries.filter((query) => query.isError && !query.data);
  const galleryHref = stageUrl(project, "question");
  const pinnedData = progressQuery.data?.data;
  // the run's own record does not name its data, the stage history does
  const history = useQuery({
    queryKey: ["stage-history", project.id],
    queryFn: ({ signal }) => stageRuns.history(project.id, signal),
  });
  const runDatasets = history.data?.data.find((item) => item.id === currentRun.id)?.datasets;
  const runData = runDatasets?.find((item) => item.role === "primary") ?? runDatasets?.[0];

  const renderComposer = (mode: string) => {
    if (!isRunWritable && !(mode === "ask" && canAsk)) {
      return (
        <p className="border-t p-3 text-muted-foreground text-xs">
          {currentRun.status === "running"
            ? "Only the person who started this run or a Project Manager can continue it."
            : "Read-only run history"}
        </p>
      );
    }
    const isAsk = mode === "ask";
    return (
      <StudioComposer
        context={`${workspace.name} · ${activePhaseMeta.label}`}
        canWrite={isRunWritable}
        mode={mode}
        setMode={setComposerMode}
        allowBranch={false}
        running={isAsk ? tutorRunning : turnRunning || agent.submittingCallId !== null}
        canQueueWhileRunning={!isAsk && turnRunning}
        canAnswer={!isAsk && Boolean(openAsk)}
        hasOpenDecision={!isAsk && hasWaiting}
        reason={null}
        error={null}
        onErrorAction={() => agent.clearError()}
        onSubmit={(text, attachedContext) => {
          if (isAsk) {
            const now = new Date().toISOString();
            const waiting: string[] = [];
            if (openAsk) waiting.push(openAsk.question);
            for (const approval of openApprovals) waiting.push(approval.title);
            setLocalTutor((prev) => [
              ...prev,
              {
                id: `tutor-opt-${crypto.randomUUID()}`,
                kind: "user_message",
                actor: "you",
                text,
                tag: "to the agent",
                createdAt: now,
                seq: agent.timeline.lastSeq + 0.1 + prev.length * 0.01,
              },
            ]);
            void agent.askTutor(
              text,
              attachedContext
                ? {
                    stage: activePhase,
                    stage_label: activePhaseMeta.label,
                    ...askScreen(null, attachedContext, waiting),
                    editable: canWrite,
                  }
                : null,
            );
            return;
          }
          if (mode === "answer") {
            if (!openAsk) return setComposerMode("guide");
            return agent.answerAsk(openAsk.callId, { response: "answer", answer: text }).then((sent) => {
              if (sent) setComposerMode("guide");
              return sent;
            });
          }
          if (mode === "change") {
            if (!openAsk) return setComposerMode("guide");
            return agent.answerAsk(openAsk.callId, { response: "clarify", answer: text }).then((sent) => {
              if (sent) setComposerMode("guide");
              return sent;
            });
          }
          if (mode === "guide" && !hasWaiting) void agent.sendText(text);
        }}
        onStop={isAsk ? () => undefined : () => void agent.cancelTurn()}
      />
    );
  };

  const handleAskFocus = (focus: WorkspaceAskFocus, customText?: string) => {
    if (!canAsk) return;
    const text = customText?.trim() || questionForWorkspaceFocus(focus);
    setOpenChatRequest((n) => n + 1);
    const now = new Date().toISOString();
    const waiting: string[] = [];
    if (openAsk) waiting.push(openAsk.question);
    for (const approval of openApprovals) waiting.push(approval.title);
    setLocalTutor((prev) => [
      ...prev,
      {
        id: `tutor-opt-${crypto.randomUUID()}`,
        kind: "user_message",
        actor: "you",
        text,
        tag: "to the agent",
        createdAt: now,
        seq: agent.timeline.lastSeq + 0.1 + prev.length * 0.01,
      },
    ]);
    void agent.askTutor(text, {
      stage: activePhase,
      stage_label: activePhaseMeta.label,
      ...askScreen(focus, null, waiting),
      editable: canWrite,
    });
  };

  if (view === "run" && loading) return <DataStudioSkeleton />;

  return (
    <WorkspaceAskContext.Provider value={canAsk ? handleAskFocus : null}>
      <TooltipProvider>
        <StudioLayout
          label={workspace.name}
          style={affectTheme}
          pending={hasWaiting}
          sidebar={
            <nav aria-label="Workspace" className="flex min-h-0 w-[15.5rem] flex-1 flex-col bg-sidebar">
              {/* Top pinned: Workspace identity + Status/Run bar */}
              <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/70 px-2 pt-2.5 pb-2.5">
                <div className="flex items-center gap-2 rounded-lg px-1.5 py-1">
                  <span className="grid size-7 shrink-0 place-items-center rounded-md border border-teal-700/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
                    <Lightbulb aria-hidden className="size-3.5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <b className="truncate font-semibold text-[13px] leading-tight">{workspace.name}</b>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {plainDomain(pinnedData?.domain) ?? "Hypothesis run"}
                    </span>
                  </span>
                  {pinnedData?.workspace_id && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="shrink-0 text-teal-700 dark:text-teal-400">
                          <Lock className="size-3.5" aria-label="Pinned to Data Card" />
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>Pinned to Data Card</TooltipContent>
                    </Tooltip>
                  )}
                </div>

                {currentRun && (
                  <div className="flex items-center gap-1.5 px-2 py-1 text-xs">
                    <PulseDot
                      className={STATUS_TONE[runDisplayStatus].dot}
                      pulse={runDisplayStatus === "running" || runDisplayStatus === "waiting"}
                    />
                    <span className="font-mono text-muted-foreground">{formatRunTag(currentRun.number)}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">{currentRun.title}</span>
                    {runFailed && (
                      <Badge
                        variant="outline"
                        className="h-4.5 shrink-0 border-rose-500/35 bg-rose-500/10 px-1.5 text-[10px] text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
                      >
                        Failed
                      </Badge>
                    )}
                  </div>
                )}
              </div>

              {/* Middle scrollable: compact foldable 7-step journey (always visible like DSW) */}
              <div className="min-h-0 flex-1 overflow-y-auto">
                <StudioSteps
                  foldable
                  compact
                  steps={steps}
                  active={view === "run" ? activePhase : null}
                  onSelect={handleSelectPhase}
                />
              </div>
            </nav>
          }
          header={
            view === "run" ? (
              <RunBar
                runLabel={currentRun ? `Run ${formatRunTag(currentRun.number)}` : "Hypothesis studio"}
                title={currentRun?.title || workspace.name}
                status={runDisplayStatus}
                galleryHref={galleryHref}
                backLabel="Hypothesis"
                starter={
                  currentRun?.started_by && <RunStarter projectId={project.id} starterId={currentRun.started_by} />
                }
                action={
                  isRunWritable && <EndRunButton projectId={project.id} workspaceId={workspace.id} run={currentRun} />
                }
              />
            ) : (
              <>
                <Button
                  asChild
                  variant="ghost"
                  size="xs"
                  className="h-7 shrink-0 px-1.5 text-muted-foreground text-xs hover:text-foreground"
                >
                  <Link href={galleryHref}>
                    <ChevronLeft data-icon="inline-start" className="size-3.5" />
                    <span className="max-sm:sr-only">Hypothesis</span>
                  </Link>
                </Button>
                <span aria-hidden className="text-muted-foreground/60 text-xs">
                  /
                </span>
                <h1 className="shrink-0 font-medium text-[13px]">{HSW_VIEW_TITLES[view]}</h1>
                <span className="min-w-0 truncate text-muted-foreground text-xs">{workspace.name}</span>
              </>
            )
          }
          aside={
            view === "run" ? (
              <WorkspaceTimeline
                reviewRound={critiqueRounds}
                questionWorkflow
                agentLabel="Hypothesis agent"
                expandedGates
                actionHost={isViewingWorkingPhase ? actionHost : null}
                doneCount={doneCount}
                stepCount={steps.length}
                runTerminalStatus={runTerminalStatus}
                onCurrentStep={handleFollowAgent}
                currentStep={steps.find((step) => step.key === serverCurrentPhase)?.label ?? "Hypothesis workflow"}
                userTextOverrides={agent.userTextOverrides}
                projectId={project.id}
                userId={userId}
                studioPhase="ready"
                items={agent.timeline.items.map(adaptHswGate)}
                tutor={tutorTimeline}
                streaming={agent.timeline.streaming}
                liveSteps={agent.timeline.liveSteps}
                turnStartedAtMs={agent.timeline.turnStartedAtMs}
                turnStatus={agent.timeline.turnStatus}
                pauseExplanation={bannerExplanation}
                activeActor={agent.timeline.activeActor}
                streamStatus={agent.streamStatus}
                selection={null}
                onSelectPhaseCard={handleFollowAgent}
                exploreHref={null}
                canWrite={isRunWritable}
                busyAgentAction={agent.busyAction}
                submittingCallId={agent.submittingCallId}
                allPhasesDone={doneCount >= 7}
                hasAgentActivity={agent.timeline.hasAgentActivity}
                openRequest={openDecision}
                openChatRequest={openChatRequest}
                activeDecision={null}
                onStartAgent={() => void agent.startAgent(QUESTION_START_PROMPT)}
                onAnswerAsk={(callId, payload) => void agent.answerAsk(callId, payload)}
                onDecideApproval={(input) => void agent.decideApproval(input)}
                composer={openApproval && !openAsk ? null : renderComposer(nowMode)}
                askComposer={renderComposer("ask")}
                context={{
                  version: runData?.dataset_name
                    ? `${runData.dataset_name} v${runData.number}`
                    : pinnedData?.readiness
                      ? "The data card this run started from"
                      : null,
                  sealed: (pinnedData?.held_out?.rows ?? 0) > 0,
                  keptWasRead: Boolean(studioSummaryQuery.data?.context.data.holdout?.opened),
                  locks: [],
                  pending: Number(Boolean(openAsk)) + openApprovals.length,
                }}
                runResult={hypothesisRunResult(studioSummaryQuery.data, nextStage.next)}
                completedCopy="All seven hypothesis phases are complete. Review the handoff brief for Design."
                readyCopy={{
                  title: "Ready for the Hypothesis agent",
                  description: "The agent works through all 7 phases and stops whenever a decision is yours.",
                  cta: "Start the Hypothesis agent",
                }}
              />
            ) : view === "handoffs" ? null : (
              <HswContractAside
                projectId={project.id}
                workspace={workspace}
                progress={progressQuery.data}
                phases={phasesQuery.data}
                evidence={evidenceQuery.data}
                doneCount={doneCount}
                stepCount={steps.length}
                onSelectPhase={handleSelectPhase}
              />
            )
          }
        >
          {view !== "run" ? (
            <div className="min-h-0 flex-1 overflow-y-auto bg-background px-5 py-6 md:px-10 md:py-7">
              {view === "runs" && (
                <HswRunHistoryView
                  projectId={project.id}
                  workspace={workspace}
                  runs={runs}
                  runsLoading={runsQuery.isPending}
                  steps={steps}
                  doneCount={doneCount}
                  currentPhaseLabel={
                    steps.find((step) => step.key === phasesQuery.data?.current)?.label ?? activePhaseMeta.label
                  }
                  hasWaiting={hasWaiting}
                  progress={progressQuery.data}
                  canvas={canvasQuery.data}
                  handoff={handoffQuery.data}
                  canWrite={canWrite}
                  onOpenRun={() => navigateView("run")}
                  onNewRun={newRun}
                />
              )}
              {view === "handoffs" && (
                <>
                  <HswHandoffsView
                    projectId={project.id}
                    workspace={workspace}
                    runs={runs}
                    handoff={handoffQuery.data}
                    progress={progressQuery.data}
                    openRun={openRun}
                    canWrite={canWrite}
                    selectedId={selectedHandoffId}
                    onSelect={setSelectedHandoffId}
                    onOpenHandoffStep={() => handleSelectPhase("handoff")}
                    onNewRun={newRun}
                  />
                  <HswHandoffDetailDialog
                    open={selectedHandoffId !== null}
                    onOpenChange={(open) => {
                      if (!open) setSelectedHandoffId(null);
                    }}
                    projectId={project.id}
                    workspace={workspace}
                    runs={runs}
                    progress={progressQuery.data}
                    phases={phasesQuery.data}
                    canvas={canvasQuery.data}
                    evidence={evidenceQuery.data}
                    handoff={handoffQuery.data}
                    doneCount={doneCount}
                    stepCount={steps.length}
                    selectedId={selectedHandoffId}
                    canWrite={canWrite}
                    onSelectPhase={handleSelectPhase}
                  />
                </>
              )}
              {view === "settings" && (
                <HswSettingsView
                  projectId={project.id}
                  workspace={workspace}
                  progress={progressQuery.data}
                  canvas={canvasQuery.data}
                  handoff={handoffQuery.data}
                  canWrite={canWrite}
                />
              )}
            </div>
          ) : (
            <main
              aria-label="Hypothesis studio canvas"
              className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
            >
              <StudioStepPage
                onSelect={handleSelectPhase}
                steps={steps}
                active={activePhase}
                title={activePhaseMeta.headline}
                purpose={activePhaseMeta.subtitle}
              >
                {turnRunning &&
                  (isViewingWorkingPhase ? (
                    <LiveWorkstreamBanner choreography={liveChoreography} reducedMotion={reducedMotion} />
                  ) : (
                    <FollowAgentBanner
                      choreography={liveChoreography}
                      workingPhaseLabel={workingPhaseLabel}
                      onFollow={handleFollowAgent}
                      reducedMotion={reducedMotion}
                    />
                  ))}
                {hasWaiting && !isViewingWorkingPhase && (
                  <div
                    role="status"
                    className="sticky top-2.5 z-30 flex flex-wrap items-center justify-between gap-2.5 overflow-hidden rounded-xl border border-amber-500/35 bg-background/92 px-3.5 py-2 text-xs shadow-sm backdrop-blur-md"
                  >
                    <span aria-hidden className="pointer-events-none absolute inset-0 rounded-xl bg-amber-500/[0.08]" />
                    <div className="relative z-10 flex min-w-0 items-center gap-2">
                      <Flag className="size-3.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
                      <span className="truncate text-amber-950 dark:text-amber-100">
                        <strong className="font-semibold">Decision waiting</strong> on{" "}
                        <strong className="font-semibold">{workingPhaseLabel}</strong>
                        {(openAsk?.question ?? openApproval?.title) && (
                          <span className="hidden text-amber-900/80 sm:inline dark:text-amber-200/80">
                            {" "}
                            · {openAsk?.question ?? openApproval?.title}
                          </span>
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        handleFollowAgent();
                        setOpenDecision((n) => n + 1);
                      }}
                      className="relative z-10 inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-amber-600 px-3 font-medium text-white text-xs shadow-2xs transition-opacity hover:opacity-90 dark:bg-amber-500"
                    >
                      <span>Review decision</span>
                      <ArrowRight className="size-3" aria-hidden />
                    </button>
                  </div>
                )}
                {bannerExplanation && (
                  <PausedRunBanner
                    explanation={bannerExplanation}
                    workingPhaseLabel={workingPhaseLabel}
                    actionLabel={
                      !isRunWritable
                        ? undefined
                        : critiqueStale && roundsSpent
                          ? "Record repairs"
                          : rerunReview
                            ? rerunningCritique
                              ? "Running critique…"
                              : "Re-run critique"
                            : publicationDeclined
                              ? "Request publication again"
                              : startsLiterature
                                ? "Start literature review"
                                : `${turnFailed ? "Retry" : "Continue"} ${workingPhaseMeta.label}`
                    }
                    disabled={Boolean(agent.busyAction) || rerunningCritique}
                    onContinue={
                      isRunWritable && critiqueStale && roundsSpent
                        ? () => {
                            handleFollowAgent();
                            void agent.sendText(
                              "The review rounds of this run are spent. For every review finding that the changes since the review repaired, record it as fixed with record_finding_recheck, citing the evidence you checked; when a new or revised hypothesis is that repair, cite its id as evidence. Change nothing else.",
                            );
                          }
                        : isRunWritable && rerunReview
                          ? () => void rerunCritique()
                          : isRunWritable
                            ? () => {
                                handleFollowAgent();
                                void agent.sendText(
                                  publicationDeclined
                                    ? PUBLISH_AGAIN_PROMPT
                                    : startsLiterature
                                      ? LITERATURE_START_PROMPT
                                      : `Continue working on ${workingPhaseMeta.label} (${serverCurrentPhase}) and advance through the remaining phases until the next decision or handoff.`,
                                );
                              }
                            : undefined
                    }
                  />
                )}
                {isRunWritable && critiqueStale && roundsSpent && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/6 px-3 py-2 text-xs">
                    <span className="text-muted-foreground">
                      When the agent has recorded the repairs, complete the run and say what was fixed.
                    </span>
                    <Button type="button" size="xs" onClick={() => setRestating(true)}>
                      Complete with a summary of fixes
                    </Button>
                  </div>
                )}
                <RestatementDialog
                  open={restating}
                  onOpenChange={setRestating}
                  projectId={project.id}
                  workspaceId={workspace.id}
                  runId={currentRun.id}
                />
                {activeQueries.some((query) => query.isPending) ? (
                  <div role="status" aria-label="Loading this step" className="flex flex-col gap-4 py-2">
                    <Skeleton className="h-16 w-full rounded-xl" />
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Skeleton className="h-24 rounded-xl" />
                      <Skeleton className="h-24 rounded-xl" />
                      <Skeleton className="h-24 rounded-xl" />
                    </div>
                    <Skeleton className="h-56 w-full rounded-xl" />
                  </div>
                ) : missingQueries.length > 0 ? (
                  <Button
                    className="m-5"
                    variant="outline"
                    onClick={() => {
                      for (const query of missingQueries) void query.refetch();
                    }}
                  >
                    Reload
                  </Button>
                ) : (
                  <div className="flex flex-col gap-4">
                    <HswHeaderStrip
                      context={studioSummaryQuery.data?.context}
                      canPin={isRunWritable}
                      onInspectDataCard={() => setDataCardDialogOpen(true)}
                      onPinDataCard={() => setHeaderPinDialogOpen(true)}
                    />

                    {activePhase === "context" && (
                      <ContextScene
                        projectId={project.id}
                        workspaceId={workspace.id}
                        storyScope={currentRun.id}
                        canWrite={isRunWritable}
                        summary={studioSummaryQuery.data}
                        liveAgent={turnRunning && isViewingWorkingPhase ? liveChoreography : null}
                        liveFeed={liveFeed}
                        reducedMotion={reducedMotion}
                        onInspectDataCard={() => setDataCardDialogOpen(true)}
                        onPinnedDataCard={(sourceName) => {
                          if (isRunWritable && !turnRunning) {
                            void agent.sendText(
                              `I have linked and pinned the published Data Card from ${sourceName}. Please read the pinned handoff with read_input and continue through the research phases.`,
                            );
                          }
                        }}
                      />
                    )}

                    {activePhase === "question" && (
                      <QuestionScene
                        projectId={project.id}
                        workspaceId={workspace.id}
                        storyScope={currentRun.id}
                        canWrite={isRunWritable}
                        summary={studioSummaryQuery.data}
                        liveAgent={turnRunning && isViewingWorkingPhase ? liveChoreography : null}
                        liveFeed={liveFeed}
                        reducedMotion={reducedMotion}
                        onOpenHypotheses={() => handleSelectPhase("hypothesis")}
                      />
                    )}

                    {activePhase === "literature" && (
                      <LiteratureScene
                        storyScope={currentRun.id}
                        summary={studioSummaryQuery.data}
                        liveAgent={turnRunning && isViewingWorkingPhase ? liveChoreography : null}
                        liveFeed={liveFeed}
                        reducedMotion={reducedMotion}
                        running={turnRunning}
                        onStart={
                          // The pause banner above already offers the next action.
                          isRunWritable && !agent.busyAction && !hasWaiting && !bannerExplanation
                            ? () => void agent.sendText(LITERATURE_START_PROMPT)
                            : undefined
                        }
                      />
                    )}

                    {activePhase === "synthesis" && (
                      <SynthesisScene
                        storyScope={currentRun.id}
                        summary={studioSummaryQuery.data}
                        canvas={canvasQuery.data}
                        topic={currentRun?.title || project.name}
                        runLabel={currentRun ? formatRunTag(currentRun.number) : "Run"}
                        runDate={currentRun?.finished_at ?? currentRun?.started_at ?? undefined}
                        liveAgent={turnRunning && isViewingWorkingPhase ? liveChoreography : null}
                        liveFeed={liveFeed}
                        reducedMotion={reducedMotion}
                        onOpenHypotheses={() => handleSelectPhase("hypothesis")}
                      />
                    )}

                    {activePhase === "hypothesis" && (
                      <HypothesisScene
                        projectId={project.id}
                        workspaceId={workspace.id}
                        storyScope={currentRun.id}
                        canWrite={isRunWritable}
                        summary={studioSummaryQuery.data}
                        progress={progressQuery.data}
                        liveFeed={liveFeed}
                        reducedMotion={reducedMotion}
                        liveAgent={turnRunning && isViewingWorkingPhase ? liveChoreography : null}
                        onOpenQuestion={() => handleSelectPhase("question")}
                        onOpenSynthesis={() => handleSelectPhase("synthesis")}
                      />
                    )}

                    {activePhase === "critique" && (
                      <CritiqueScene
                        projectId={project.id}
                        workspaceId={workspace.id}
                        storyScope={currentRun.id}
                        canWrite={isRunWritable}
                        summary={studioSummaryQuery.data}
                        liveAgent={turnRunning && isViewingWorkingPhase ? liveChoreography : null}
                        liveFeed={liveFeed}
                        reducedMotion={reducedMotion}
                      />
                    )}

                    {activePhase === "handoff" && (
                      <HandoffScene
                        finished={runCompleted}
                        handed={handedOn}
                        asked={openApprovals.some((approval) => approval.tool === "question_request_handoff")}
                        storyScope={currentRun.id}
                        summary={studioSummaryQuery.data}
                        canvas={canvasQuery.data}
                        topic={currentRun?.title || project.name}
                        runLabel={currentRun ? formatRunTag(currentRun.number) : "Run"}
                        runDate={currentRun?.finished_at ?? currentRun?.started_at ?? undefined}
                        liveAgent={turnRunning && isViewingWorkingPhase ? liveChoreography : null}
                        liveFeed={liveFeed}
                        reducedMotion={reducedMotion}
                        onNavigate={handleSelectPhase}
                      />
                    )}

                    <HswDataCardDialog
                      open={dataCardDialogOpen}
                      onOpenChange={setDataCardDialogOpen}
                      context={studioSummaryQuery.data?.context}
                      review={studioSummaryQuery.data?.review}
                    />

                    {isRunWritable && (
                      <PinDataCardDialog
                        open={headerPinDialogOpen}
                        onOpenChange={setHeaderPinDialogOpen}
                        projectId={project.id}
                        workspaceId={workspace.id}
                        objective={studioSummaryQuery.data?.context.objective}
                        onPinned={(sourceName) => {
                          if (isRunWritable && !turnRunning) {
                            void agent.sendText(
                              `I have linked and pinned the published Data Card from ${sourceName}. Please read the pinned handoff with read_input and continue through the research phases.`,
                            );
                          }
                        }}
                      />
                    )}
                  </div>
                )}
              </StudioStepPage>
              <div
                ref={setActionHost}
                className="flex max-h-[65%] min-h-0 shrink-0 flex-col overflow-y-auto empty:hidden"
              />
            </main>
          )}
        </StudioLayout>
        {nextStage.dialog}
      </TooltipProvider>
    </WorkspaceAskContext.Provider>
  );
}
