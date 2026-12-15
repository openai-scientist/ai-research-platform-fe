"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  Circle,
  Flag,
  HelpCircle,
  Lock,
  Play,
  Send,
  Settings,
  Table2,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  hswRootKey,
  useHswCanvas,
  useHswEvidence,
  useHswHandoff,
  useHswLiterature,
  useHswPhases,
  useHswProgress,
} from "@/hooks/use-hsw-workflow";
import { useWorkspaceAgent } from "@/hooks/use-workspace-agent";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import type { QuestionPhaseKey } from "@/lib/api/services/hsw";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { LiveAgentStrip } from "../../../_components/run-studio/scenes/stage-live-ui";
import { affectTheme } from "../data-studio/affect-theme";
import { reviews } from "../data-studio/run-adapter";
import { RunBar } from "../data-studio/run-bar";
import { StudioComposer } from "../data-studio/studio-composer";
import { dswTone } from "../data-studio/studio-tone";
import type { TimelineItem } from "../data-studio/timeline-reducer";
import { WorkspaceTimeline } from "../data-studio/workspace-timeline";
import { StudioNavigation } from "../studio-navigation";
import { workspacesUrl } from "../workspace-links";
import { HswContextTab } from "./hsw-context-tab";
import { HswHandoffTab } from "./hsw-handoff-tab";
import { HswHypothesesTab } from "./hsw-hypotheses-tab";
import { HswLiteratureTab } from "./hsw-literature-tab";

type HswTabKey = "context" | "literature" | "hypotheses" | "handoff";

const PHASE_ORDER: Array<{
  num: number;
  key: QuestionPhaseKey;
  label: string;
  tab: HswTabKey;
  headline: string;
  subtitle: string;
}> = [
  {
    num: 1,
    key: "context",
    label: "Context",
    tab: "context",
    headline: "Frame the problem & research context",
    subtitle: "Define the decision this study informs, pin its data card, and record research questions.",
  },
  {
    num: 2,
    key: "question",
    label: "Question",
    tab: "context",
    headline: "Define & select the primary research question",
    subtitle: "Propose candidate questions, name threats and rivals, and choose the primary question.",
  },
  {
    num: 3,
    key: "literature",
    label: "Literature",
    tab: "literature",
    headline: "Survey prior work & screen evidence",
    subtitle: "Record the review protocol, search runs, screening decisions, and verified source quotes.",
  },
  {
    num: 4,
    key: "synthesis",
    label: "Synthesis",
    tab: "literature",
    headline: "Synthesize evidence & identify gaps",
    subtitle: "Connect verified source cards into research gaps, theory candidates, and conceptual links.",
  },
  {
    num: 5,
    key: "hypothesis",
    label: "Hypothesis",
    tab: "hypotheses",
    headline: "State formal hypotheses & falsification rules",
    subtitle: "Write testable hypotheses and rival explanations with explicit refutation criteria.",
  },
  {
    num: 6,
    key: "critique",
    label: "Critique",
    tab: "handoff",
    headline: "Independent critique & readiness review",
    subtitle: "Audit exit conditions, answer objections, and carry remaining limitations transparently.",
  },
  {
    num: 7,
    key: "handoff",
    label: "Handoff",
    tab: "handoff",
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
  const queryClient = useQueryClient();
  const phasesQuery = useHswPhases(project.id, workspace.id);
  const progressQuery = useHswProgress(project.id, workspace.id);
  const canvasQuery = useHswCanvas(project.id, workspace.id);
  const literatureQuery = useHswLiterature(project.id, workspace.id);
  const evidenceQuery = useHswEvidence(project.id, workspace.id);
  const handoffQuery = useHswHandoff(project.id, workspace.id);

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
  const [phasePopoverOpen, setPhasePopoverOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<string>("ask");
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
  const activeTab = activePhaseMeta.tab;
  const currentPhaseRecord = phaseMap.get(activePhase);

  const openAsk = useMemo(
    () =>
      agent.timeline.items.findLast(
        (item): item is Extract<TimelineItem, { kind: "ask_question" }> =>
          item.kind === "ask_question" && item.state === "open",
      ) ?? null,
    [agent.timeline.items],
  );
  const openApproval = useMemo(
    () =>
      agent.timeline.items.findLast(
        (item): item is Extract<TimelineItem, { kind: "approval_request" }> =>
          item.kind === "approval_request" && item.state === "open",
      ) ?? null,
    [agent.timeline.items],
  );
  const tutorRunning = agent.tutorBusy || agent.timeline.tutor.turnStatus !== "idle";
  const hasWaiting = Boolean(openAsk || openApproval);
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
    setPhasePopoverOpen(false);
  };

  const handleTabChange = (tab: string) => {
    const first = PHASE_ORDER.find((phase) => phase.tab === tab);
    if (first) handleSelectPhase(first.key);
  };

  const visibleQueries = [progressQuery, phasesQuery];
  const activeQueries = [
    ...visibleQueries,
    ...(activeTab === "context" ? [canvasQuery] : []),
    ...(activeTab === "literature" ? [literatureQuery, evidenceQuery] : []),
    ...(activeTab === "handoff" ? [handoffQuery] : []),
  ];
  const missingQueries = activeQueries.filter((query) => query.isError && !query.data);
  const galleryHref = `${workspacesUrl(project.id)}?module=question`;
  const pinnedData = progressQuery.data?.data;

  const composer = !canWrite ? (
    <p className="border-t p-3 text-xs text-muted-foreground">Read-only workspace</p>
  ) : (
    <StudioComposer
      context={`${workspace.name} · ${activePhaseMeta.label}`}
      canWrite={canWrite}
      mode={composerMode}
      setMode={setComposerMode}
      allowBranch={false}
      running={composerMode === "ask" ? tutorRunning : turnRunning}
      canQueueWhileRunning={composerMode !== "ask" && turnRunning}
      canAnswer={Boolean(openAsk)}
      hasOpenDecision={hasWaiting}
      reason={null}
      error={null}
      onErrorAction={() => agent.clearError()}
      onSubmit={(text, attachedContext) => {
        if (composerMode === "ask") {
          const now = new Date().toISOString();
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
                  waiting: openAsk ? [openAsk.question] : openApproval ? [openApproval.title] : [],
                }
              : null,
          );
          return;
        }
        if (!canWrite) return;
        if (composerMode === "answer" && openAsk) {
          void agent.answerAsk(openAsk.callId, { response: "answer", answer: text });
          setComposerMode("ask");
          return;
        }
        if (composerMode === "change") {
          if (openAsk) void agent.answerAsk(openAsk.callId, { response: "clarify", answer: text });
          else if (openApproval)
            void agent.decideApproval({ callId: openApproval.callId, approve: false, rejectReason: text });
          setComposerMode("ask");
          return;
        }
        void agent.sendText(text);
      }}
      onStop={() => void agent.cancelTurn()}
    />
  );

  return (
    <TooltipProvider>
      <section
        aria-label={`${workspace.name} question workspace`}
        data-workspace-studio=""
        className="fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-background xl:flex-row"
      >
        {/* ==================================================================
         * LEFT SIDEBAR — Identical to DSW WorkspaceExplorer
         * ================================================================ */}
        <StudioNavigation>
          <nav aria-label="Workspace" className="flex min-h-0 w-60 flex-1 flex-col bg-muted/30">
            {/* Top back link + Workspace Identity */}
            <div className="flex flex-col gap-3 border-b p-3">
              <Link
                href={galleryHref}
                className="inline-flex items-center gap-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
              >
                <ChevronLeft className="size-3.5" aria-hidden />
                <span>Question workspaces</span>
              </Link>
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                  <HelpCircle className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-sm text-foreground">{workspace.name}</div>
                  <div className="truncate text-muted-foreground text-xs">
                    {pinnedData?.domain ?? "Hypothesis workspace"}
                  </div>
                </div>
                {pinnedData?.workspace_id && (
                  <span title="Pinned to Data Card" className="text-emerald-700 dark:text-emerald-400">
                    <Lock className="size-3.5" aria-hidden />
                  </span>
                )}
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-3">
              {/* NEEDS YOU */}
              {hasWaiting && (
                <div className="flex flex-col gap-1.5">
                  <h2 className="flex items-center justify-between px-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
                    <span>Needs you</span>
                    <span className="font-mono tabular-nums">{(openAsk ? 1 : 0) + (openApproval ? 1 : 0)}</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => setOpenDecision((n) => n + 1)}
                    className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                  >
                    <Flag className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 font-medium text-foreground">
                        {openAsk?.question ?? openApproval?.title ?? "Decision waiting"}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">Run #001</div>
                    </div>
                  </button>
                </div>
              )}

              {/* RUNS + Compact 7-step progress popover */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between px-1">
                  <h2 className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider">Runs</h2>
                  {canWrite && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={turnRunning || agent.busyAction}
                      onClick={() =>
                        void agent.sendText(
                          "Work through the question stage: read the linked data card and context, frame the problem, and guide me through the research questions.",
                        )
                      }
                      title="Run Question Agent"
                      aria-label="Run Question Agent"
                      className="size-5 text-muted-foreground hover:text-foreground"
                    >
                      <Play className="size-3" />
                    </Button>
                  )}
                </div>

                <div className="flex items-center gap-2 rounded-lg bg-sky-500/12 px-2.5 py-2 text-xs font-medium text-sky-900 dark:text-sky-200">
                  <PulseDot
                    className={cn(
                      "size-2 shrink-0",
                      turnRunning ? "bg-sky-500" : hasWaiting ? "bg-amber-500" : "bg-emerald-500",
                    )}
                    pulse={turnRunning}
                  />
                  <span className="font-mono text-[11px] opacity-75">#001</span>
                  <span className="truncate">Initial hypothesis framing</span>
                </div>

                {/* Compact 7-step popover (exact DSW PhaseStepper pattern) */}
                <div className="mt-1 ml-2 pl-2">
                  <Popover open={phasePopoverOpen} onOpenChange={setPhasePopoverOpen}>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="flex w-full cursor-pointer flex-col gap-1.5 rounded-lg border bg-background/70 px-2.5 py-2 text-left transition-colors hover:bg-muted/60"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate font-medium text-foreground">
                            {activePhaseMeta.num} · {activePhaseMeta.label}
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-muted-foreground tabular-nums">
                            {doneCount}/7 done
                            <ChevronDown className="size-3" aria-hidden />
                          </span>
                        </div>
                        <div
                          role="img"
                          className="flex h-1.5 w-full gap-0.5"
                          aria-label={`${doneCount} of 7 steps done`}
                        >
                          {PHASE_ORDER.map((step) => {
                            const st = phaseMap.get(step.key)?.state;
                            const isCurrent = step.key === activePhase;
                            return (
                              <span
                                key={step.key}
                                className={cn(
                                  "h-full flex-1 rounded-full transition-colors",
                                  st === "done"
                                    ? "bg-emerald-500"
                                    : isCurrent
                                      ? "bg-sky-500"
                                      : "bg-muted-foreground/20",
                                )}
                              />
                            );
                          })}
                        </div>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" side="right" className="w-64 p-2">
                      <div className="mb-1.5 flex items-center justify-between px-2 py-1 text-[11px]">
                        <span className="font-medium text-foreground">7-step workflow</span>
                        <span className="font-mono text-muted-foreground tabular-nums">{doneCount} / 7 done</span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        {PHASE_ORDER.map((step) => {
                          const st = phaseMap.get(step.key)?.state ?? "not_started";
                          const isSelected = step.key === activePhase;
                          return (
                            <button
                              key={step.key}
                              type="button"
                              onClick={() => handleSelectPhase(step.key)}
                              className={cn(
                                "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                                isSelected
                                  ? dswTone.selected
                                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                              )}
                            >
                              <span className="inline-flex items-center gap-2">
                                {st === "done" ? (
                                  <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
                                ) : (
                                  <Circle className="size-3 text-muted-foreground/50" aria-hidden />
                                )}
                                <span>
                                  {step.num} · {step.label}
                                </span>
                              </span>
                              <span className="font-mono text-[10.5px]">
                                {st === "done" ? "Done" : st === "in_progress" ? "In progress" : "Not started"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              {/* WORKSPACE links (same visual rhythm as DSW) */}
              <div className="flex flex-col gap-1">
                <h2 className="px-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
                  Workspace
                </h2>
                <button
                  type="button"
                  onClick={() => handleSelectPhase("context")}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Table2 className="size-3.5" aria-hidden />
                  <span>Questions &amp; Context</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectPhase("handoff")}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Send className="size-3.5" aria-hidden />
                  <span>Handoff brief</span>
                </button>
                <Link
                  href={galleryHref}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Settings className="size-3.5" aria-hidden />
                  <span>All workspaces</span>
                </Link>
              </div>
            </div>
          </nav>
        </StudioNavigation>

        {/* ==================================================================
         * MAIN STUDIO BODY — Exact DSW RunBar + Center Canvas + Right Timeline
         * ================================================================ */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background" style={affectTheme}>
          <RunBar
            runLabel="Run #001"
            title={workspace.name}
            status={runDisplayStatus}
            galleryHref={galleryHref}
            agentMode={agent.mode}
            onAgentModeChange={(nextMode) => void agent.changeMode(nextMode)}
            canWrite={canWrite}
            running={turnRunning}
            stopping={agent.busyAction}
            onStop={() => void agent.cancelTurn()}
          />

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
            {/* CENTER CANVAS */}
            <main
              aria-label="Question studio canvas"
              className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-muted/20"
            >
              <Tabs value={activeTab} onValueChange={handleTabChange} className="flex min-h-0 flex-1 flex-col">
                {/* Single-row 4-tab deliverable bar (exact DSW RunEditor style) */}
                <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b bg-card px-4">
                  <TabsList className="h-11 min-w-0 max-w-full justify-start gap-1 overflow-x-auto overflow-y-hidden rounded-none bg-transparent p-0">
                    <TabsTrigger
                      value="context"
                      className="h-11 shrink-0 rounded-none border-0 border-b-2 border-transparent px-3 text-xs data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                    >
                      Context &amp; Questions
                    </TabsTrigger>
                    <TabsTrigger
                      value="literature"
                      className="h-11 shrink-0 rounded-none border-0 border-b-2 border-transparent px-3 text-xs data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                    >
                      Literature &amp; Synthesis
                    </TabsTrigger>
                    <TabsTrigger
                      value="hypotheses"
                      className="h-11 shrink-0 rounded-none border-0 border-b-2 border-transparent px-3 text-xs data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                    >
                      Hypotheses
                    </TabsTrigger>
                    <TabsTrigger
                      value="handoff"
                      className="h-11 shrink-0 rounded-none border-0 border-b-2 border-transparent px-3 text-xs data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                    >
                      Handoff Brief
                    </TabsTrigger>
                  </TabsList>
                </div>

                {/* Editorial Stage Header (matching DSW DataSheetCanvas header) */}
                <header className="shrink-0 border-b bg-background px-5 py-4 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[11px] text-muted-foreground">
                        Viewing {activePhaseMeta.num} of 7 · {activePhaseMeta.label} · {workspace.name}
                      </div>
                      <h2 className="mt-1 font-heading font-semibold text-xl text-foreground tracking-tight">
                        {activePhaseMeta.headline}
                      </h2>
                      <p className="mt-0.5 text-muted-foreground text-xs">{activePhaseMeta.subtitle}</p>
                    </div>
                    <span className="shrink-0 rounded-full border bg-muted/40 px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground capitalize">
                      {currentPhaseRecord?.state?.replaceAll("_", " ") ?? "—"}
                    </span>
                  </div>

                  {turnRunning && (
                    <div className="mt-3">
                      <LiveAgentStrip
                        actorLabel={
                          "Question agent · " +
                          (phaseMap.get(phasesQuery.data?.current ?? activePhase)?.name ?? "Working")
                        }
                        action={activeLiveStep?.label ?? "Working on the research question"}
                        detail={activeLiveStep?.detail ?? undefined}
                        working
                        orbStep="understand"
                      />
                    </div>
                  )}
                </header>

                {/* Scrollable full-width content */}
                <div key={activeTab} className="min-h-0 flex-1 overflow-y-auto bg-background [overflow-wrap:anywhere]">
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
                      <TabsContent value="context" className="m-0">
                        <HswContextTab
                          projectId={project.id}
                          workspaceId={workspace.id}
                          canWrite={canWrite}
                          progress={progressQuery.data}
                          canvas={canvasQuery.data}
                          onOpenHypotheses={() => handleTabChange("hypotheses")}
                        />
                      </TabsContent>

                      <TabsContent value="literature" className="m-0">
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
                      </TabsContent>

                      <TabsContent value="hypotheses" className="m-0">
                        <HswHypothesesTab
                          projectId={project.id}
                          workspaceId={workspace.id}
                          canWrite={canWrite}
                          progress={progressQuery.data}
                        />
                      </TabsContent>

                      <TabsContent value="handoff" className="m-0">
                        <HswHandoffTab
                          evidence={evidenceQuery.data}
                          onNavigate={handleSelectPhase}
                          projectId={project.id}
                          workspaceId={workspace.id}
                          canWrite={canWrite}
                          phases={phasesQuery.data}
                          progress={progressQuery.data}
                          handoff={handoffQuery.data}
                        />
                      </TabsContent>
                    </>
                  )}
                </div>
              </Tabs>
            </main>

            {/* RIGHT RAIL — Exact DSW WorkspaceTimeline + StudioComposer */}
            <div className="contents">
              <WorkspaceTimeline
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
                composer={composer}
                context={{
                  version: pinnedData?.readiness ? `Data Card · ${pinnedData.readiness}` : null,
                  sealed: (pinnedData?.held_out?.rows ?? 0) > 0,
                  locks: [],
                  review: reviews[agent.mode],
                  pending: (openAsk ? 1 : 0) + (openApproval ? 1 : 0),
                }}
                completedCopy="All seven question phases are complete. Review the handoff brief for Experiment Design."
                readyCopy={{
                  title: "Workspace ready for the Question agent",
                  description: "The agent works through all 7 phases and stops whenever a decision is yours.",
                  cta: "Start the Question agent",
                }}
              />
            </div>
          </div>
        </div>
      </section>
    </TooltipProvider>
  );
}
