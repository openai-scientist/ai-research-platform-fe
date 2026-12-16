"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ChevronDown, ChevronLeft, Database, Flag, Lightbulb, Lock, Plus, Send, Settings, Table2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  hswRootKey,
  useHswCanvas,
  useHswEvidence,
  useHswHandoff,
  useHswLiterature,
  useHswPhases,
  useHswProgress,
  useHswRuns,
} from "@/hooks/use-hsw-workflow";
import { useWorkspaceAgent } from "@/hooks/use-workspace-agent";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import type { QuestionPhaseKey } from "@/lib/api/services/hsw";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { STATUS_TONE } from "../../../_components/run-studio/run-meta";
import { LiveAgentStrip } from "../../../_components/run-studio/scenes/stage-live-ui";
import { affectTheme } from "../data-studio/affect-theme";
import { reviews } from "../data-studio/run-adapter";
import { RunBar } from "../data-studio/run-bar";
import { StudioComposer, useNowComposerMode } from "../data-studio/studio-composer";
import type { TimelineItem } from "../data-studio/timeline-reducer";
import { useOpenDecisions, WorkspaceTimeline } from "../data-studio/workspace-timeline";
import { StudioLayout } from "../studio-layout";
import { type StudioStep, StudioStepPage, StudioSteps } from "../studio-steps";
import { workspacesUrl, workspaceUrl } from "../workspace-links";
import { HswContextTab } from "./hsw-context-tab";
import { HswHandoffTab } from "./hsw-handoff-tab";
import { HswHypothesesTab } from "./hsw-hypotheses-tab";
import { HswLiteratureTab } from "./hsw-literature-tab";
import { HswSynthesis } from "./hsw-synthesis-tab";
import {
  formatRunTag,
  HswContractAside,
  HswHandoffsView,
  HswRunHistoryView,
  HswSettingsView,
  NewHswRunDialog,
} from "./hsw-workspace-views";

type HswWorkspaceView = "run" | "runs" | "handoffs" | "settings";

const HSW_NAV: readonly { view: Exclude<HswWorkspaceView, "run">; label: string; icon: typeof Table2 }[] = [
  { view: "runs", label: "Run history", icon: Table2 },
  { view: "handoffs", label: "Handoffs", icon: Send },
  { view: "settings", label: "Settings", icon: Settings },
];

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
    headline: "Frame the problem & research context",
    subtitle: "Define the decision this study informs, pin its data card, and record research questions.",
  },
  {
    key: "question",
    label: "Question",
    group: "context",
    headline: "Define & select the primary research question",
    subtitle: "Propose candidate questions, name threats and rivals, and choose the primary question.",
  },
  {
    key: "literature",
    label: "Literature",
    group: "literature",
    headline: "Survey prior work & screen evidence",
    subtitle: "Record the review protocol, search runs, screening decisions, and verified source quotes.",
  },
  {
    key: "synthesis",
    label: "Synthesis",
    group: "literature",
    headline: "Synthesize evidence & identify gaps",
    subtitle: "Connect verified source cards into research gaps, theory candidates, and conceptual links.",
  },
  {
    key: "hypothesis",
    label: "Hypothesis",
    group: "hypotheses",
    headline: "State formal hypotheses & falsification rules",
    subtitle: "Write testable hypotheses and rival explanations with explicit refutation criteria.",
  },
  {
    key: "critique",
    label: "Critique",
    group: "handoff",
    headline: "Independent critique & readiness review",
    subtitle: "Audit exit conditions, answer objections, and carry remaining limitations transparently.",
  },
  {
    key: "handoff",
    label: "Handoff",
    group: "handoff",
    headline: "Review the Experiment Design brief",
    subtitle: "Review the assembled research question, hypotheses, and constraints before handing off.",
  },
];

export function QuestionStudio({
  project,
  userId,
  canWrite,
  workspace,
}: {
  project: ProjectItem;
  userId: string;
  canWrite: boolean;
  workspace: ProjectWorkspace;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const phasesQuery = useHswPhases(project.id, workspace.id);
  const progressQuery = useHswProgress(project.id, workspace.id);
  const canvasQuery = useHswCanvas(project.id, workspace.id);
  const literatureQuery = useHswLiterature(project.id, workspace.id);
  const evidenceQuery = useHswEvidence(project.id, workspace.id);
  const handoffQuery = useHswHandoff(project.id, workspace.id);
  const runsQuery = useHswRuns(project.id, workspace.id);

  const rawView = searchParams.get("view");
  const view: HswWorkspaceView =
    rawView === "runs" || rawView === "handoffs" || rawView === "settings" ? rawView : "run";
  const runs = runsQuery.data ?? [];
  const openRun = runs.find((r) => r.status === "running") ?? null;
  const currentRun = openRun ?? runs[0] ?? null;
  const nextRunNumber = runs.reduce((max, r) => Math.max(max, r.number), 0) + 1;
  const hasMultipleRuns = runs.length > 1;
  const [runsExpanded, setRunsExpanded] = useState(false);
  const [newRunOpen, setNewRunOpen] = useState(false);
  const homeHref = workspaceUrl(project.id, workspace.id);

  // Reuse the exact same SSE workspace agent + timeline + tutor engine as DSW
  const agent = useWorkspaceAgent({
    projectId: project.id,
    workspaceId: workspace.id,
    enabled: true,
    canWrite,
  });

  const { error, clearError } = agent;
  useEffect(() => {
    if (!error) return;
    toast.error(error.message || error.title);
    clearError();
  }, [clearError, error]);

  // Coalesce completed tools. Always reconcile the final snapshot, including silent tools.
  const completedTools = agent.timeline.items.filter((item) => item.kind === "tool_card" && item.status === "ran");
  const completedCount = completedTools.length;
  const latestTool = completedTools.at(-1);
  const tool = latestTool?.kind === "tool_card" ? latestTool.tool : "";
  const status = agent.timeline.turnStatus;
  const turnRunning = status === "working" || status === "starting";
  const previous = useRef({ workspace: workspace.id, completedCount, status });
  useEffect(() => {
    const before = previous.current;
    if (before.workspace !== workspace.id) {
      previous.current = { workspace: workspace.id, completedCount, status };
      return;
    }
    if (before.completedCount === completedCount && before.status === status) return;
    const timer = window.setTimeout(
      () => {
        previous.current = { workspace: workspace.id, completedCount, status };
        const root = hswRootKey(project.id, workspace.id);
        const full = !turnRunning || completedCount - before.completedCount !== 1;
        const sections = /literature|search|screen|evidence|paper/i.test(tool)
          ? ["phases", "progress", "literature", "evidence", "canvas"]
          : ["phases", "progress", "canvas", "handoff"];
        void queryClient.invalidateQueries({
          queryKey: root,
          predicate: (query) => full || sections.includes(String(query.queryKey[root.length])),
        });
      },
      turnRunning ? 400 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [completedCount, project.id, queryClient, status, tool, turnRunning, workspace.id]);

  const [viewedPhase, setActivePhase] = useState<QuestionPhaseKey | null>(null);
  const activePhase = viewedPhase ?? phasesQuery.data?.current ?? "context";
  const [openDecision, setOpenDecision] = useState(0);
  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);

  const [localTutor, setLocalTutor] = useState<TimelineItem[]>([]);

  const phaseMap = useMemo(() => {
    const map = new Map<QuestionPhaseKey, NonNullable<typeof phasesQuery.data>["phases"][number]>();
    for (const p of phasesQuery.data?.phases ?? []) {
      map.set(p.key, p);
    }
    return map;
  }, [phasesQuery.data?.phases]);

  const doneCount = useMemo(
    () => (phasesQuery.data?.phases ?? []).filter((p) => p.state === "done").length,
    [phasesQuery.data?.phases],
  );

  const activePhaseMeta = PHASE_ORDER.find((p) => p.key === activePhase) ?? PHASE_ORDER[0];

  const { openAsk, openApproval, openApprovals } = useOpenDecisions(agent.timeline.items);

  const tutorRunning = agent.tutorBusy || agent.timeline.tutor.turnStatus !== "idle";
  const hasWaiting = Boolean(openAsk || openApproval);
  const [nowMode, setComposerMode] = useNowComposerMode(openAsk?.callId);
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
    status:
      hasWaiting && phasesQuery.data?.current === key
        ? "needs_you"
        : turnRunning && phasesQuery.data?.current === key && phaseMap.get(key)?.state !== "done"
          ? "in_progress"
          : (phaseMap.get(key)?.state ?? "unknown"),
  }));
  const runDisplayStatus = turnRunning ? "running" : hasWaiting ? "waiting" : doneCount >= 7 ? "completed" : "paused";

  const activeLiveStep =
    agent.timeline.liveSteps?.findLast((step) => step.status === "running") ?? agent.timeline.liveSteps?.at(-1) ?? null;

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
    setActivePhase(key);
    if (view !== "run") {
      router.push(homeHref);
    }
  };

  const navigateView = (nextView: HswWorkspaceView) => {
    router.push(nextView === "run" ? homeHref : `${homeHref}?view=${nextView}`);
  };

  const activeQueries = [
    progressQuery,
    phasesQuery,
    ...(activePhase === "context" || activePhase === "question" ? [canvasQuery] : []),
    ...(activePhase === "literature" ? [literatureQuery] : []),
    ...(["literature", "synthesis", "handoff"].includes(activePhase) ? [evidenceQuery] : []),
    ...(activePhase === "handoff" ? [handoffQuery] : []),
  ];
  const missingQueries = activeQueries.filter((query) => query.isError && !query.data);
  const galleryHref = `${workspacesUrl(project.id)}?module=question`;
  const pinnedData = progressQuery.data?.data;

  const renderComposer = (mode: string) => {
    if (!canWrite) {
      return <p className="border-t p-3 text-muted-foreground text-xs">Read-only workspace</p>;
    }
    const isAsk = mode === "ask";
    return (
      <StudioComposer
        context={`${workspace.name} · ${activePhaseMeta.label}`}
        canWrite={canWrite}
        mode={mode}
        setMode={setComposerMode}
        allowBranch={false}
        running={isAsk ? tutorRunning : turnRunning}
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
                    tab: attachedContext,
                    editable: canWrite,
                    waiting,
                  }
                : null,
            );
            return;
          }
          if (mode === "answer") {
            if (openAsk) void agent.answerAsk(openAsk.callId, { response: "answer", answer: text });
            setComposerMode("guide");
            return;
          }
          if (mode === "change") {
            if (openAsk) void agent.answerAsk(openAsk.callId, { response: "clarify", answer: text });
            setComposerMode("guide");
            return;
          }
          if (mode === "guide" && !hasWaiting) void agent.sendText(text);
        }}
        onStop={isAsk ? () => undefined : () => void agent.cancelTurn()}
      />
    );
  };

  return (
    <TooltipProvider>
      <StudioLayout
        label={workspace.name}
        style={affectTheme}
        pending={hasWaiting}
        sidebar={
          <nav aria-label="Workspace" className="flex min-h-0 w-[15.5rem] flex-1 flex-col bg-sidebar">
            {/* Top pinned: Workspace identity + Status/Run bar + Needs you cue */}
            <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/70 px-2 pt-2.5 pb-2.5">
              <div className="flex items-center gap-2 rounded-lg px-1.5 py-1">
                <span className="grid size-7 shrink-0 place-items-center rounded-md border border-teal-700/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
                  <Lightbulb aria-hidden className="size-3.5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="truncate font-semibold text-[13px] leading-tight">{workspace.name}</b>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {pinnedData?.domain ?? "Hypothesis workspace"}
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

              {/* Compact Run Switcher (matches DSW workspace-explorer.tsx) */}
              <div className="flex flex-col gap-1 pt-0.5">
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => navigateView("run")}
                    aria-current={view === "run" ? "page" : undefined}
                    className={cn(
                      "h-7 min-w-0 flex-1 justify-start gap-1.5 rounded-md border px-2 text-xs",
                      view === "run"
                        ? "border-border/80 bg-background/80 text-foreground shadow-2xs"
                        : "border-transparent bg-secondary/50 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <PulseDot
                      className={STATUS_TONE[runDisplayStatus].dot}
                      pulse={runDisplayStatus === "running" || runDisplayStatus === "waiting"}
                    />
                    {currentRun ? (
                      <>
                        <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          {formatRunTag(currentRun.number)}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium">{currentRun.title}</span>
                      </>
                    ) : (
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {runsQuery.isPending ? "Loading runs…" : "Run #001"}
                      </span>
                    )}
                  </Button>

                  {hasMultipleRuns && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-expanded={runsExpanded}
                          aria-label={runsExpanded ? "Hide other runs" : "Switch run"}
                          onClick={() => setRunsExpanded((prev) => !prev)}
                          className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                        >
                          <ChevronDown className={cn("size-3.5 transition-transform", runsExpanded && "rotate-180")} />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Switch run ({runs.length})</TooltipContent>
                    </Tooltip>
                  )}

                  {canWrite && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => setNewRunOpen(true)}
                          aria-label="New run"
                          className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                        >
                          <Plus className="size-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>New run</TooltipContent>
                    </Tooltip>
                  )}
                </div>

                {runsExpanded && hasMultipleRuns && (
                  <div className="flex flex-col gap-0.5 rounded-md border bg-background/70 p-1">
                    {runs.slice(0, 6).map((run) => {
                      const isCurrent = currentRun?.id === run.id;
                      return (
                        <button
                          key={run.id}
                          type="button"
                          onClick={() => {
                            setRunsExpanded(false);
                            navigateView(run.status === "running" ? "run" : "runs");
                          }}
                          className={cn(
                            "flex w-full cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs transition-colors",
                            isCurrent
                              ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          <span className="shrink-0 font-mono text-[10px] tabular-nums">
                            {formatRunTag(run.number)}
                          </span>
                          <span className="min-w-0 flex-1 truncate">{run.title}</span>
                          <span className="shrink-0 text-[10px] capitalize opacity-75">{run.status}</span>
                        </button>
                      );
                    })}
                    {runs.length > 6 && (
                      <button
                        type="button"
                        onClick={() => {
                          setRunsExpanded(false);
                          navigateView("runs");
                        }}
                        className="cursor-pointer px-1.5 py-1 text-left text-[11px] text-teal-800 hover:underline dark:text-teal-300"
                      >
                        View all {runs.length} runs →
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Slim Needs you banner (matches DSW) */}
              {hasWaiting && (
                <button
                  type="button"
                  onClick={() => {
                    if (view !== "run") navigateView("run");
                    setOpenDecision((n) => n + 1);
                  }}
                  className="mt-0.5 flex w-full cursor-pointer items-center gap-1.5 rounded-md border border-amber-600/30 bg-amber-500/10 px-2 py-1 text-left text-amber-900 text-xs transition-colors hover:bg-amber-500/15 dark:border-amber-400/30 dark:text-amber-200"
                >
                  <Flag className="size-3 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {openApproval && !openAsk ? "Review approval" : (openAsk?.question ?? "Decision waiting")}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums opacity-75">
                    {Number(Boolean(openAsk)) + openApprovals.length}
                  </span>
                </button>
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

            {/* Bottom pinned: WORKSPACE navigation (matches DSW workspace-explorer.tsx) */}
            <div className="shrink-0 border-t border-border/70 px-2 py-2">
              <div className="px-2 pb-1 font-medium text-[10px] text-muted-foreground uppercase tracking-wider">
                Workspace
              </div>
              <div className="flex flex-col gap-0.5">
                {HSW_NAV.map((item) => {
                  const Icon = item.icon;
                  const active = view === item.view;
                  return (
                    <Link
                      key={item.view}
                      href={`${homeHref}?view=${item.view}`}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex h-8 items-center gap-2 rounded-md px-2 text-[13px] transition-colors",
                        active
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                          : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                      )}
                    >
                      <Icon className="size-3.5 shrink-0" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.view === "runs" && runs.length > 0 && (
                        <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          {runs.length}
                        </span>
                      )}
                    </Link>
                  );
                })}
                {pinnedData?.workspace_id && (
                  <Link
                    href={workspaceUrl(project.id, pinnedData.workspace_id)}
                    className="mt-0.5 flex h-8 items-center gap-2 rounded-md border-t border-border/60 px-2 pt-1 text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
                  >
                    <Database className="size-3.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">Data workspace</span>
                  </Link>
                )}
              </div>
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
              backLabel="Hypothesis workspaces"
              agentMode={agent.mode}
              onAgentModeChange={(nextMode) => void agent.changeMode(nextMode)}
              canWrite={canWrite}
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
                  <span className="max-sm:sr-only">Hypothesis workspaces</span>
                </Link>
              </Button>
              <span aria-hidden className="text-muted-foreground/60 text-xs">
                /
              </span>
              <h1 className="shrink-0 font-medium text-[13px]">{HSW_VIEW_TITLES[view]}</h1>
              <span className="min-w-0 truncate text-muted-foreground text-xs">{workspace.name}</span>
              <span className="ml-auto flex items-center gap-2">
                {canWrite && (
                  <Button size="sm" onClick={() => setNewRunOpen(true)}>
                    <Plus data-icon="inline-start" />
                    New run
                  </Button>
                )}
              </span>
            </>
          )
        }
        aside={
          view === "run" ? (
            <WorkspaceTimeline
              agentLabel="Hypothesis agent"
              actionHost={actionHost}
              doneCount={doneCount}
              stepCount={steps.length}
              onCurrentStep={() => handleSelectPhase(phasesQuery.data?.current ?? activePhase)}
              currentStep={steps.find((step) => step.key === phasesQuery.data?.current)?.label ?? "Hypothesis workflow"}
              userTextOverrides={agent.userTextOverrides}
              projectId={project.id}
              userId={userId}
              studioPhase="ready"
              items={agent.timeline.items}
              tutor={tutorTimeline}
              streaming={agent.timeline.streaming}
              liveSteps={agent.timeline.liveSteps}
              turnStartedAtMs={agent.timeline.turnStartedAtMs}
              turnStatus={agent.timeline.turnStatus}
              activeActor={agent.timeline.activeActor}
              streamStatus={agent.streamStatus}
              selection={null}
              onSelectPhaseCard={() => handleSelectPhase(phasesQuery.data?.current ?? activePhase)}
              exploreHref={null}
              canWrite={canWrite}
              busyAgentAction={agent.busyAction}
              submittingCallId={agent.submittingCallId}
              allPhasesDone={doneCount >= 7}
              hasAgentActivity={agent.timeline.hasAgentActivity}
              openRequest={openDecision}
              activeDecision={null}
              onStartAgent={() =>
                void agent.sendText(
                  "Work through the question stage: read the linked data card and context, frame the problem, and guide me through the research questions.",
                )
              }
              onAnswerAsk={(callId, payload) => void agent.answerAsk(callId, payload)}
              onDecideApproval={(input) => void agent.decideApproval(input)}
              composer={openApproval && !openAsk ? null : renderComposer(nowMode)}
              askComposer={renderComposer("ask")}
              context={{
                version: pinnedData?.readiness ? `Data Card · ${pinnedData.readiness}` : null,
                sealed: (pinnedData?.held_out?.rows ?? 0) > 0,
                locks: [],
                review: reviews[agent.mode],
                pending: Number(Boolean(openAsk)) + openApprovals.length,
              }}
              completedCopy="All seven hypothesis phases are complete. Review the handoff brief for Experiment Design."
              readyCopy={{
                title: "Workspace ready for the Hypothesis agent",
                description: "The agent works through all 7 phases and stops whenever a decision is yours.",
                cta: "Start the Hypothesis agent",
              }}
            />
          ) : (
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
                onNewRun={() => setNewRunOpen(true)}
              />
            )}
            {view === "handoffs" && (
              <HswHandoffsView
                workspace={workspace}
                handoff={handoffQuery.data}
                progress={progressQuery.data}
                openRun={openRun}
                onOpenHandoffStep={() => handleSelectPhase("handoff")}
              />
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
              {turnRunning && (
                <div className="mt-3">
                  <LiveAgentStrip
                    actorLabel={
                      "Question agent · " + (phaseMap.get(phasesQuery.data?.current ?? activePhase)?.name ?? "Working")
                    }
                    action={activeLiveStep?.label ?? "Working on the research question"}
                    detail={activeLiveStep?.detail ?? undefined}
                    working
                    orbStep="understand"
                  />
                </div>
              )}
              {activeQueries.some((query) => query.isPending) ? (
                <p role="status" className="p-6 text-sm text-muted-foreground">
                  Loading workspace…
                </p>
              ) : missingQueries.length > 0 ? (
                <Button
                  className="m-5"
                  variant="outline"
                  onClick={() => {
                    for (const query of missingQueries) void query.refetch();
                  }}
                >
                  Reload workspace data
                </Button>
              ) : (
                <>
                  {(activePhase === "context" || activePhase === "question") && (
                    <HswContextTab
                      phase={activePhase}
                      projectId={project.id}
                      workspaceId={workspace.id}
                      canWrite={canWrite}
                      progress={progressQuery.data}
                      canvas={canvasQuery.data}
                      handoff={handoffQuery.data}
                      onOpenHypotheses={() => handleSelectPhase("hypothesis")}
                    />
                  )}
                  {activePhase === "literature" && (
                    <HswLiteratureTab
                      running={turnRunning}
                      onStart={
                        canWrite && !agent.busyAction && !hasWaiting
                          ? () =>
                              void agent.sendText(
                                "Review the literature for the primary question. Screen studies and extract verified evidence.",
                              )
                          : undefined
                      }
                      literature={literatureQuery.data}
                      evidence={evidenceQuery.data}
                    />
                  )}
                  {activePhase === "synthesis" && (
                    <HswSynthesis
                      evidence={evidenceQuery.data}
                      handoff={handoffQuery.data}
                      literature={literatureQuery.data}
                      progress={progressQuery.data}
                      onOpenHypotheses={() => handleSelectPhase("hypothesis")}
                    />
                  )}
                  {activePhase === "hypothesis" && (
                    <HswHypothesesTab
                      projectId={project.id}
                      workspaceId={workspace.id}
                      canWrite={canWrite}
                      progress={progressQuery.data}
                    />
                  )}
                  {(activePhase === "critique" || activePhase === "handoff") && (
                    <HswHandoffTab
                      phase={activePhase}
                      evidence={evidenceQuery.data}
                      onNavigate={handleSelectPhase}
                      projectId={project.id}
                      workspaceId={workspace.id}
                      canWrite={canWrite}
                      phases={phasesQuery.data}
                      progress={progressQuery.data}
                      handoff={handoffQuery.data}
                    />
                  )}
                </>
              )}
            </StudioStepPage>
            <div
              ref={setActionHost}
              className="flex max-h-[65%] min-h-0 shrink-0 flex-col overflow-y-auto empty:hidden"
            />
          </main>
        )}
      </StudioLayout>

      <NewHswRunDialog
        projectId={project.id}
        workspaceId={workspace.id}
        workspaceName={workspace.name}
        progress={progressQuery.data}
        openRun={openRun}
        nextRunNumber={nextRunNumber}
        open={newRunOpen}
        onOpenChange={setNewRunOpen}
        onStarted={() => navigateView("run")}
      />
    </TooltipProvider>
  );
}
