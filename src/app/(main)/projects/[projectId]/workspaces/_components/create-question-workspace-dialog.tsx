"use client";

import { type FormEvent, useMemo, useState } from "react";

import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  Compass,
  Database,
  GitFork,
  Lightbulb,
  Lock,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { invalidateHswWorkspace } from "@/hooks/use-hsw-workflow";
import { useCreateWorkspaceMutation, workspacesKey } from "@/hooks/use-workspaces-query";
import { dswAgentChat } from "@/lib/api/services/dsw";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { hswApi, linkAndPinDataWorkspace } from "@/lib/api/services/hsw";
import { projectRefOf } from "@/lib/projects/project-ref";
import { workspaceUrl } from "@/lib/projects/project-url";

import { useDataWorkspaces } from "./data-studio/use-data-workspaces";
import { useHandoffViewer } from "./data-studio/use-handoffs";
import type { DerivedPhaseState } from "./data-studio/workflow/types";
import { formatCount, mostUrgent, runPosition, type WorkspaceSummary } from "./data-studio/workspace-model";
import { DialogPopoverContent } from "./dialog-popover-content";

const QUESTION_STEPS = ["Workspace & data", "Problem & scope", "Review & open"] as const;
const HSW_PHASES = ["Context", "Question", "Literature", "Synthesis", "Hypothesis", "Critique", "Handoff"] as const;

type StartingMode = "data" | "literature" | "decide";

const PHASE_STEP_INDEX: Record<string, number> = {
  choose: 1,
  intake: 2,
  understand: 3,
  survey: 4,
  diagnose: 5,
  treat: 6,
  explore: 7,
  verify: 8,
  validate: 8,
  handoff: 9,
};

interface DataWorkspaceProgressMeta {
  summary: WorkspaceSummary;
  states: readonly DerivedPhaseState[];
  totalSteps: number;
  doneCount: number;
  stepNum: number;
  isCompleted: boolean;
  isPublished: boolean;
  waiting: boolean;
  statusLabel: string;
  statusClass: string;
  stepLabel: string;
  stepCounter: string;
  metricsLine: string;
  sortRank: number;
}

function describeDataWorkspace(summary: WorkspaceSummary): DataWorkspaceProgressMeta {
  const urgent = mostUrgent([summary]);
  const latestRun = urgent?.run ?? summary.runs[0] ?? null;
  const states = latestRun?.states ?? [];
  const totalSteps = states.length || 9;
  const doneCount = states.filter((s) => s.status === "done").length;
  const isPublished = Boolean(latestRun?.handedOff);
  const isCompleted = Boolean(
    latestRun && (latestRun.state === "done" || isPublished || (states.length > 0 && doneCount === totalSteps)),
  );
  const waiting = Boolean(urgent?.waiting);
  const linked = summary.checked || Boolean(summary.versionId);

  const position = urgent ? runPosition(urgent.run) : latestRun && !isCompleted ? runPosition(latestRun) : null;
  const stepLabel = isCompleted
    ? isPublished
      ? "Published · All steps done"
      : "Completed"
    : (position?.label ?? (summary.setupDone ? "Ready" : linked ? "Setup" : "Not configured"));
  const stepKey = stepLabel.toLowerCase().split(" ")[0] ?? "";
  const stepNum = isCompleted
    ? totalSteps
    : (PHASE_STEP_INDEX[stepKey] ??
      (doneCount > 0 ? Math.min(totalSteps, doneCount + 1) : summary.setupDone ? 3 : linked ? 2 : 1));

  const stepCounter = isCompleted ? `${totalSteps}/${totalSteps} done` : `Step ${stepNum}/${totalSteps}`;

  let statusLabel = "Draft";
  let statusClass = "border-border bg-muted/60 text-muted-foreground";
  if (isPublished) {
    statusLabel = "Published";
    statusClass = "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300";
  } else if (isCompleted) {
    statusLabel = "Done";
    statusClass = "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300";
  } else if (waiting) {
    statusLabel = "Needs you";
    statusClass = "border-amber-600/30 bg-amber-500/12 text-amber-800 dark:text-amber-300";
  } else if (summary.status === "running") {
    statusLabel = "Running";
    statusClass = "border-sky-600/30 bg-sky-500/12 text-sky-800 dark:text-sky-300";
  } else if (summary.setupDone) {
    statusLabel = "Ready";
    statusClass = "border-emerald-600/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  }

  const metrics = [
    summary.versionChip,
    summary.rows !== null ? `${formatCount(summary.rows)} rows` : null,
    summary.columns !== null ? `${formatCount(summary.columns)} cols` : null,
  ].filter(Boolean);
  const metricsLine = metrics.length > 0 ? metrics.join(" · ") : stepLabel;

  const sortRank = isPublished ? 400 : isCompleted ? 300 : summary.setupDone ? 200 + doneCount : doneCount;

  return {
    summary,
    states,
    totalSteps,
    doneCount,
    stepNum,
    isCompleted,
    isPublished,
    waiting,
    statusLabel,
    statusClass,
    stepLabel,
    stepCounter,
    metricsLine,
    sortRank,
  };
}

function MiniDataProgressBar({ meta, loading }: { meta: DataWorkspaceProgressMeta; loading?: boolean }) {
  if (loading && meta.states.length === 0) {
    return (
      <div className="flex items-center gap-1" aria-hidden>
        {Array.from({ length: 9 }, (_, idx) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed 9-step loading strip
            key={idx}
            className="h-1 flex-1 animate-pulse rounded-full bg-muted"
          />
        ))}
      </div>
    );
  }

  if (meta.states.length > 0) {
    return (
      <div
        role="img"
        className="flex items-center gap-1"
        aria-label={
          meta.isCompleted ? `All ${meta.totalSteps} steps complete` : `Step ${meta.stepNum} of ${meta.totalSteps}`
        }
      >
        {meta.states.map((st) => (
          <span
            key={st.key}
            className={cn(
              "h-1 flex-1 rounded-full transition-colors",
              meta.isCompleted || st.status === "done"
                ? "bg-emerald-500/85"
                : st.needsYou
                  ? "bg-amber-500"
                  : st.status === "in_progress"
                    ? "bg-sky-500"
                    : "bg-muted-foreground/20",
            )}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      role="img"
      className="flex items-center gap-1"
      aria-label={meta.isCompleted ? "All 9 steps complete" : `Step ${meta.stepNum} of 9`}
    >
      {Array.from({ length: 9 }, (_, idx) => {
        const s = idx + 1;
        const done = meta.isCompleted || s < meta.stepNum;
        const current = !meta.isCompleted && s === meta.stepNum;
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed 9-step bar
            key={idx}
            className={cn(
              "h-1 flex-1 rounded-full transition-colors",
              done
                ? "bg-emerald-500/85"
                : current
                  ? meta.waiting
                    ? "bg-amber-500"
                    : "bg-sky-500"
                  : "bg-muted-foreground/20",
            )}
          />
        );
      })}
    </div>
  );
}

export function CreateQuestionWorkspaceDialog({
  projectId,
  open,
  onOpenChange,
  onCreated,
}: {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (workspace: ProjectWorkspace) => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  const handleOpenChange = (next: boolean) => {
    if (submitting) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {open && (
        <CreateQuestionWorkspaceDialogBody
          projectId={projectId}
          submitting={submitting}
          setSubmitting={setSubmitting}
          onClose={() => onOpenChange(false)}
          onCreated={onCreated}
        />
      )}
    </Dialog>
  );
}

function CreateQuestionWorkspaceDialogBody({
  projectId,
  submitting,
  setSubmitting,
  onClose,
  onCreated,
}: {
  projectId: string;
  submitting: boolean;
  setSubmitting: (value: boolean) => void;
  onClose: () => void;
  onCreated?: (workspace: ProjectWorkspace) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const create = useCreateWorkspaceMutation(projectId);
  const viewer = useHandoffViewer(projectId);
  const { summaries: dataSummaries, isPending: dataLoading } = useDataWorkspaces(projectId);

  const dataOptions = useMemo(
    () =>
      dataSummaries
        .map((summary, index) => ({ meta: describeDataWorkspace(summary), index }))
        .sort((a, b) => b.meta.sortRank - a.meta.sortRank || a.index - b.index)
        .map((entry) => entry.meta),
    [dataSummaries],
  );

  const publishedCount = useMemo(() => dataOptions.filter((m) => m.isPublished).length, [dataOptions]);

  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [name, setName] = useState("");
  const [startingMode, setStartingMode] = useState<StartingMode>("decide");
  const [linkedDataWsId, setLinkedDataWsId] = useState<string | null>(null);
  const [dataPickerOpen, setDataPickerOpen] = useState(false);
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null);

  const [problem, setProblem] = useState("");
  const [scope, setScope] = useState("");
  const [stakesOpen, setStakesOpen] = useState(false);
  const [decisionUse, setDecisionUse] = useState("");
  const [ifA, setIfA] = useState("");
  const [ifB, setIfB] = useState("");

  const selectedDataMeta =
    startingMode === "data" ? (dataOptions.find((m) => m.summary.home.id === linkedDataWsId) ?? null) : null;
  const selectedDataWs = selectedDataMeta?.summary.home ?? null;

  const startingPointLabel =
    selectedDataWs?.name ?? (startingMode === "literature" ? "Literature first" : "Decide later");

  const reference = selectedDataWs
    ? `Requested data workspace: ${selectedDataWs.name}`
    : startingMode === "literature"
      ? "Start with a literature review."
      : "";
  const studyScope = [scope.trim(), reference].filter(Boolean).join("\n");

  const hasDecisionStakes = Boolean(decisionUse.trim() || ifA.trim() || ifB.trim());
  const stakesComplete = Boolean(decisionUse.trim() && ifA.trim() && ifB.trim());

  const go = (next: number) => {
    setDir(next > step ? 1 : -1);
    setStep(next);
  };

  const canAdvanceStep0 = name.trim().length > 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || viewer.isPending || !name.trim()) return;
    setSubmitting(true);
    try {
      const ws = await create.mutateAsync({ kind: "question", name: name.trim() });

      let pinnedCard = false;
      let pendingLinkApproval = false;
      let pinNotice: string | null = null;
      if (selectedDataWs) {
        try {
          const pinRes = await linkAndPinDataWorkspace({
            projectId,
            sourceWorkspaceId: selectedDataWs.id,
            targetWorkspaceId: ws.id,
            objective: problem.trim() || null,
            userId: viewer.userId,
            canManage: viewer.canManage,
          });
          pinnedCard = pinRes.pinned;
          pendingLinkApproval = pinRes.pendingApproval;
          pinNotice = pinRes.reason ?? null;
        } catch (pinErr) {
          pinNotice =
            pinErr instanceof Error && pinErr.message ? pinErr.message : "Could not pin the Data Card automatically.";
        }
      }

      if (problem.trim() || studyScope) {
        await hswApi.saveIntake(projectId, ws.id, { problem: problem.trim(), scope: studyScope });
      }
      if (stakesComplete) {
        await hswApi.savePurpose(projectId, ws.id, {
          use: decisionUse.trim(),
          if_a: ifA.trim(),
          if_b: ifB.trim(),
          same_action: false,
        });
      }

      const promptLines = [
        "Work through the question stage: read the linked data card and context, frame the problem, and guide me through the research questions.",
      ];
      if (selectedDataWs) {
        promptLines.push(
          pinnedCard
            ? `Pinned Data Card from Data workspace: ${selectedDataWs.name}. Read the pinned handoff with read_input first.`
            : `Referenced Data workspace: ${selectedDataWs.name}.`,
        );
      } else if (startingMode === "literature") {
        promptLines.push("Start with a literature review first before pinning a dataset.");
      }
      if (problem.trim()) {
        promptLines.push(`Research problem: ${problem.trim()}`);
      }
      if (scope.trim()) {
        promptLines.push(`Scope & boundaries: ${scope.trim()}`);
      }
      try {
        const { data: session } = await dswAgentChat.openSession(projectId, ws.id, {
          mode: "together",
          role: "assistant",
        });
        await dswAgentChat.sendTurn(projectId, ws.id, session.id, promptLines.join("\n"));
      } catch {
        // Non-fatal: the user can still start the agent from Question Studio.
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workspacesKey(projectId) }),
        invalidateHswWorkspace(queryClient, projectId, ws.id),
      ]);

      toast.success(pinnedCard ? "Hypothesis workspace created & Data Card pinned" : "Hypothesis workspace created", {
        description: ws.name,
      });
      if (pendingLinkApproval) {
        toast.info("Data Card not pinned yet", {
          description: pinNotice ?? "Waiting for Project Manager approval before the Data Card is pinned.",
        });
      } else if (selectedDataWs && !pinnedCard && pinNotice) {
        toast.warning("Data Card not pinned yet", { description: pinNotice });
      }
      setSubmitting(false);
      onClose();
      onCreated?.(ws);
      router.push(workspaceUrl(projectRefOf(projectId), ws.id));
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not create Hypothesis workspace.");
      setSubmitting(false);
    }
  };

  const modeCards: readonly {
    id: StartingMode;
    label: string;
    description: string;
    icon: typeof Database;
    badge?: string;
  }[] = [
    {
      id: "decide",
      label: "Decide later",
      description: "Open Context directly and link data or literature inside.",
      icon: Compass,
    },
    {
      id: "literature",
      label: "Literature first",
      description: "Survey prior studies and gaps before pinning a dataset.",
      icon: BookOpen,
    },
    {
      id: "data",
      label: "Data workspace",
      description: "Ground questions in a prepared dataset and its Data Card.",
      icon: Database,
      badge: publishedCount > 0 ? `${publishedCount} published` : undefined,
    },
  ];

  return (
    <DialogContent
      ref={setDialogContainer}
      className="flex max-h-[calc(100%-2rem)] flex-col gap-0 overflow-visible p-0 sm:max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        {/* Header + animated stepper matching New Data workspace */}
        <DialogHeader className="gap-1 px-6 pt-5 pb-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Lightbulb className="size-4 text-teal-600 dark:text-teal-400" aria-hidden />
            New Hypothesis workspace
          </DialogTitle>
          <DialogDescription>
            Choose a starting point, frame your research problem, and open Run #001 ready for hypothesis formulation.
          </DialogDescription>

          <ol className="mt-4 flex gap-3 border-b" aria-label="Workspace setup steps">
            {QUESTION_STEPS.map((label, idx) => {
              const done = idx < step;
              const active = idx === step;
              const clickable = !submitting && (idx === 0 || canAdvanceStep0);
              const inner = (
                <>
                  <span
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-full border font-mono font-semibold text-[11px] transition-colors",
                      done && "border-foreground bg-foreground text-background",
                      active && "border-foreground text-foreground",
                      !done && !active && "border-border text-muted-foreground",
                    )}
                  >
                    {done ? <Check className="size-3" strokeWidth={3} aria-hidden /> : idx + 1}
                  </span>
                  <span className="step-label truncate">{label}</span>
                  <motion.span
                    className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-foreground"
                    initial={false}
                    animate={{ scaleX: idx <= step ? 1 : 0 }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                  />
                </>
              );

              return (
                <li
                  key={label}
                  className={cn(
                    "relative min-w-0 flex-1 pb-3 text-[13px]",
                    active ? "font-medium text-foreground" : "text-muted-foreground",
                    idx > step && "max-sm:[&_.step-label]:hidden",
                  )}
                >
                  {clickable ? (
                    <button
                      type="button"
                      onClick={() => go(idx)}
                      className="flex w-full cursor-pointer items-center gap-2 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {inner}
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 opacity-60">{inner}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </DialogHeader>

        {/* Animated step body */}
        <div className="min-h-[16rem] overflow-y-auto overflow-x-hidden px-6 py-5">
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div
              key={step}
              custom={dir}
              initial={{ opacity: 0, x: dir * 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: dir * -18 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-5"
            >
              {step === 0 && (
                <>
                  <Field>
                    <FieldLabel htmlFor="qws-name">Workspace name</FieldLabel>
                    <Input
                      id="qws-name"
                      autoFocus
                      maxLength={120}
                      autoComplete="off"
                      disabled={submitting}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Loan Approval Hypothesis Study"
                    />
                  </Field>

                  <Field>
                    <FieldLabel>Research starting point</FieldLabel>
                    <fieldset className="grid gap-2.5 border-0 p-0 sm:grid-cols-3" aria-label="Research starting point">
                      {modeCards.map((card) => {
                        const Icon = card.icon;
                        const selected = startingMode === card.id;
                        return (
                          <button
                            key={card.id}
                            type="button"
                            aria-pressed={selected}
                            disabled={submitting}
                            onClick={() => {
                              setStartingMode(card.id);
                              if (card.id === "data") {
                                if (!linkedDataWsId && dataOptions.length > 0) setDataPickerOpen(true);
                              } else {
                                setDataPickerOpen(false);
                              }
                            }}
                            className={cn(
                              "flex cursor-pointer flex-col gap-1.5 rounded-xl border p-3.5 text-left transition-[background-color,border-color,box-shadow] outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring",
                              selected
                                ? "border-foreground bg-muted/35 ring-1 ring-foreground"
                                : "border-border bg-card",
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={cn(
                                  "grid size-7 place-items-center rounded-lg border transition-colors",
                                  selected
                                    ? "border-foreground/15 bg-foreground text-background"
                                    : "border-border bg-muted/50 text-muted-foreground",
                                )}
                              >
                                <Icon className="size-3.5" aria-hidden />
                              </span>
                              {card.badge && (
                                <span className="rounded-full border border-emerald-600/25 bg-emerald-500/10 px-1.5 py-0.5 font-medium text-[10px] text-emerald-800 dark:text-emerald-300">
                                  {card.badge}
                                </span>
                              )}
                            </div>
                            <span className="font-semibold text-[13px] text-foreground">{card.label}</span>
                            <span className="text-[11.5px] text-muted-foreground leading-snug">{card.description}</span>
                          </button>
                        );
                      })}
                    </fieldset>
                  </Field>

                  {startingMode === "data" && (
                    <Field>
                      <FieldLabel htmlFor="qws-data-picker">Reference Data workspace</FieldLabel>
                      <Popover open={dataPickerOpen} onOpenChange={setDataPickerOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            id="qws-data-picker"
                            type="button"
                            variant="outline"
                            role="combobox"
                            aria-expanded={dataPickerOpen}
                            disabled={submitting}
                            className="w-full justify-between font-normal"
                          >
                            <span className="flex min-w-0 items-center gap-2 truncate">
                              <Database className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                              <span className={cn("truncate", !selectedDataMeta && "text-muted-foreground")}>
                                {selectedDataMeta
                                  ? selectedDataMeta.summary.name
                                  : dataOptions.length > 0
                                    ? "Select a Data workspace…"
                                    : "No Data workspaces in this project yet"}
                              </span>
                              {selectedDataMeta && (
                                <span
                                  className={cn(
                                    "shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none",
                                    selectedDataMeta.statusClass,
                                  )}
                                >
                                  {selectedDataMeta.statusLabel}
                                </span>
                              )}
                            </span>
                            <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" aria-hidden />
                          </Button>
                        </PopoverTrigger>
                        <DialogPopoverContent container={dialogContainer}>
                          <Command>
                            <CommandInput autoFocus placeholder="Search data workspaces…" />
                            <CommandList className="max-h-72 overflow-y-auto overscroll-contain">
                              <CommandEmpty>No matching data workspace.</CommandEmpty>
                              <CommandGroup>
                                {dataOptions.map((meta) => {
                                  const dw = meta.summary.home;
                                  return (
                                    <CommandItem
                                      key={dw.id}
                                      value={`${dw.name} ${meta.statusLabel} ${meta.metricsLine} ${dw.id}`}
                                      data-checked={linkedDataWsId === dw.id}
                                      onSelect={() => {
                                        setLinkedDataWsId(dw.id);
                                        if (!name.trim()) setName(`${dw.name} · Hypothesis`);
                                        setDataPickerOpen(false);
                                      }}
                                      className="items-start py-2.5"
                                    >
                                      <div className="flex min-w-0 flex-1 flex-col gap-1.5 pr-1">
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="truncate font-medium text-foreground">{dw.name}</span>
                                          <div className="flex shrink-0 items-center gap-1.5">
                                            <span
                                              className={cn(
                                                "inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none",
                                                meta.statusClass,
                                              )}
                                            >
                                              {meta.statusLabel}
                                            </span>
                                            <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                              {meta.stepCounter}
                                            </span>
                                          </div>
                                        </div>
                                        <MiniDataProgressBar
                                          meta={meta}
                                          loading={dataLoading && meta.summary.loading}
                                        />
                                        <span className="truncate text-[11px] text-muted-foreground">
                                          {meta.metricsLine}
                                        </span>
                                      </div>
                                    </CommandItem>
                                  );
                                })}
                              </CommandGroup>
                            </CommandList>
                          </Command>
                        </DialogPopoverContent>
                      </Popover>
                      <FieldDescription>
                        Published Data workspaces are linked and pinned automatically when you create this study.
                      </FieldDescription>

                      {selectedDataMeta && (
                        <div className="mt-2 flex flex-col gap-2.5 rounded-xl border bg-muted/30 px-3.5 py-3 text-xs">
                          <div className="flex items-center gap-3">
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg border bg-background">
                              <Database className="size-4 text-teal-600 dark:text-teal-400" aria-hidden />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate font-medium text-foreground text-sm">
                                  {selectedDataMeta.summary.name}
                                </p>
                                {selectedDataMeta.summary.sealed && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                                    <Lock className="size-3" aria-hidden />
                                    Sealed
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-muted-foreground">{selectedDataMeta.metricsLine}</p>
                            </div>
                            <Badge
                              variant="outline"
                              className={cn("shrink-0 text-[11px]", selectedDataMeta.statusClass)}
                            >
                              {selectedDataMeta.statusLabel}
                            </Badge>
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1",
                                  selectedDataMeta.isCompleted
                                    ? "font-medium text-emerald-700 dark:text-emerald-400"
                                    : "text-muted-foreground",
                                )}
                              >
                                {selectedDataMeta.isCompleted && (
                                  <CheckCircle2 className="size-3 shrink-0" aria-hidden />
                                )}
                                {selectedDataMeta.stepLabel}
                              </span>
                              <span className="font-mono text-muted-foreground tabular-nums">
                                {selectedDataMeta.stepCounter}
                              </span>
                            </div>
                            <MiniDataProgressBar
                              meta={selectedDataMeta}
                              loading={dataLoading && selectedDataMeta.summary.loading}
                            />
                          </div>
                        </div>
                      )}
                    </Field>
                  )}
                </>
              )}

              {step === 1 && (
                <>
                  {/* Context ribbon tying Step 2 back to Step 1 */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border/70 bg-muted/25 px-3.5 py-2 text-xs">
                    <span className="text-muted-foreground">
                      Workspace: <strong className="font-medium text-foreground">{name.trim()}</strong>
                    </span>
                    <span className="text-muted-foreground">
                      Starting point: <strong className="font-medium text-foreground">{startingPointLabel}</strong>
                    </span>
                    {selectedDataMeta?.summary.versionChip && (
                      <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                        {selectedDataMeta.summary.versionChip}
                      </span>
                    )}
                  </div>

                  <Field>
                    <div className="flex items-baseline justify-between gap-2">
                      <FieldLabel htmlFor="qws-problem">Research problem</FieldLabel>
                      <span className="text-[11px] text-muted-foreground">Optional</span>
                    </div>
                    <Textarea
                      id="qws-problem"
                      rows={3}
                      disabled={submitting}
                      value={problem}
                      onChange={(e) => setProblem(e.target.value)}
                      placeholder="e.g. Determine which pre-decision applicant attributes predict loan approval without leaking post-decision fields."
                      className="resize-none"
                    />
                    <FieldDescription>
                      State the phenomenon or operational question this study will investigate.
                    </FieldDescription>
                  </Field>

                  <Field>
                    <div className="flex items-baseline justify-between gap-2">
                      <FieldLabel htmlFor="qws-scope">Scope &amp; boundaries</FieldLabel>
                      <span className="text-[11px] text-muted-foreground">Optional</span>
                    </div>
                    <Textarea
                      id="qws-scope"
                      rows={2}
                      disabled={submitting}
                      value={scope}
                      onChange={(e) => setScope(e.target.value)}
                      placeholder="e.g. Retail loan applicants 2024–2025, grouped by customer_id"
                      className="min-h-16 resize-none"
                    />
                  </Field>

                  {/* Collapsible Decision Stakes card */}
                  <Collapsible
                    open={stakesOpen}
                    onOpenChange={setStakesOpen}
                    className="rounded-xl border bg-muted/20 transition-colors"
                  >
                    <CollapsibleTrigger asChild>
                      <button
                        type="button"
                        className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left outline-none hover:bg-muted/35 focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="grid size-7 shrink-0 place-items-center rounded-lg border bg-background text-muted-foreground">
                            <GitFork className="size-3.5" aria-hidden />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-[13px] text-foreground">Decision stakes</span>
                              <Badge variant="secondary" className="h-4.5 px-1.5 text-[10px] font-normal">
                                {stakesComplete ? "Configured" : hasDecisionStakes ? "Incomplete" : "Optional"}
                              </Badge>
                            </div>
                            <p className="truncate text-[11.5px] text-muted-foreground">
                              Define how different research findings will change an actual decision.
                            </p>
                          </div>
                        </div>
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0 text-muted-foreground transition-transform duration-200",
                            stakesOpen && "rotate-180",
                          )}
                          aria-hidden
                        />
                      </button>
                    </CollapsibleTrigger>

                    <CollapsibleContent className="border-t px-4 pt-3.5 pb-4">
                      <div className="flex flex-col gap-3">
                        <Field>
                          <FieldLabel htmlFor="qws-decision-use" className="text-xs">
                            Decision informed
                          </FieldLabel>
                          <Input
                            id="qws-decision-use"
                            disabled={submitting}
                            value={decisionUse}
                            onChange={(e) => setDecisionUse(e.target.value)}
                            placeholder="e.g. Automated credit screening rules"
                            className="bg-background"
                          />
                        </Field>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="flex flex-col gap-1.5 rounded-lg border bg-background p-2.5">
                            <label
                              htmlFor="qws-if-a"
                              className="flex items-center gap-1.5 font-medium text-[11px] text-emerald-700 dark:text-emerald-400"
                            >
                              <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
                              If finding A holds
                            </label>
                            <Textarea
                              id="qws-if-a"
                              rows={2}
                              disabled={submitting}
                              value={ifA}
                              onChange={(e) => setIfA(e.target.value)}
                              placeholder="Action to take…"
                              className="min-h-14 resize-none border-0 bg-muted/40 px-2.5 py-2 text-xs shadow-none"
                            />
                          </div>

                          <div className="flex flex-col gap-1.5 rounded-lg border bg-background p-2.5">
                            <label
                              htmlFor="qws-if-b"
                              className="flex items-center gap-1.5 font-medium text-[11px] text-amber-700 dark:text-amber-400"
                            >
                              <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                              If finding B holds
                            </label>
                            <Textarea
                              id="qws-if-b"
                              rows={2}
                              disabled={submitting}
                              value={ifB}
                              onChange={(e) => setIfB(e.target.value)}
                              placeholder="Different action to take…"
                              className="min-h-14 resize-none border-0 bg-muted/40 px-2.5 py-2 text-xs shadow-none"
                            />
                          </div>
                        </div>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                </>
              )}

              {step === 2 && (
                <>
                  {/* Study brief card */}
                  <div className="flex flex-col gap-4 rounded-xl border bg-muted/20 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
                      <div className="min-w-0">
                        <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                          Study brief
                        </span>
                        <h3 className="mt-0.5 truncate font-semibold text-base text-foreground">{name.trim()}</h3>
                      </div>
                      <Badge variant="outline" className="shrink-0 gap-1.5 bg-background font-normal text-xs">
                        {startingMode === "data" && selectedDataMeta ? (
                          <Database className="size-3 text-teal-600 dark:text-teal-400" aria-hidden />
                        ) : startingMode === "literature" ? (
                          <BookOpen className="size-3 text-muted-foreground" aria-hidden />
                        ) : (
                          <Compass className="size-3 text-muted-foreground" aria-hidden />
                        )}
                        {startingPointLabel}
                      </Badge>
                    </div>

                    {selectedDataMeta && (
                      <div className="flex flex-col gap-1.5 rounded-lg border bg-background px-3 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-foreground">
                            {selectedDataMeta.summary.name} ·{" "}
                            <span className="font-normal text-muted-foreground">{selectedDataMeta.metricsLine}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                            {selectedDataMeta.stepCounter}
                          </span>
                        </div>
                        <MiniDataProgressBar meta={selectedDataMeta} />
                      </div>
                    )}

                    <dl className="grid grid-cols-1 gap-3 text-xs">
                      <div>
                        <dt className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                          Research problem
                        </dt>
                        <dd className="mt-1 text-foreground/90 leading-relaxed">
                          {problem.trim() ? (
                            problem.trim()
                          ) : (
                            <span className="text-muted-foreground italic">
                              Not specified yet — can be drafted with the Hypothesis agent in Context.
                            </span>
                          )}
                        </dd>
                      </div>

                      {scope.trim() && (
                        <div>
                          <dt className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                            Scope &amp; boundaries
                          </dt>
                          <dd className="mt-1 text-foreground/90">{scope.trim()}</dd>
                        </div>
                      )}

                      {stakesComplete && (
                        <div className="rounded-lg border bg-background p-3">
                          <dt className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                            Decision stakes
                          </dt>
                          <dd className="mt-1 font-medium text-foreground">{decisionUse.trim()}</dd>
                          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div className="rounded-md bg-emerald-500/8 px-2.5 py-1.5 text-[11.5px]">
                              <span className="font-medium text-emerald-800 dark:text-emerald-300">If A → </span>
                              <span className="text-foreground/90">{ifA.trim()}</span>
                            </div>
                            <div className="rounded-md bg-amber-500/8 px-2.5 py-1.5 text-[11.5px]">
                              <span className="font-medium text-amber-800 dark:text-amber-300">If B → </span>
                              <span className="text-foreground/90">{ifB.trim()}</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </dl>
                  </div>

                  {/* 7-phase roadmap strip */}
                  <div className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-foreground">Run #001 workflow</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">7 phases</span>
                    </div>
                    <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-7">
                      {HSW_PHASES.map((phase, idx) => (
                        <li
                          key={phase}
                          className={cn(
                            "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px]",
                            idx === 0
                              ? "border-foreground/20 bg-foreground/[0.04] font-medium text-foreground"
                              : "border-border/60 bg-muted/20 text-muted-foreground",
                          )}
                        >
                          <span className="font-mono text-[10px] opacity-70 tabular-nums">{idx + 1}</span>
                          <span className="truncate">{phase}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Footer matching New Data workspace */}
        <DialogFooter className="m-0 flex-row items-center gap-2.5 border-t bg-muted/40 px-6 py-3.5 sm:justify-between">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => (step === 0 ? onClose() : go(step - 1))}
          >
            {step === 0 ? "Cancel" : "Back"}
          </Button>

          <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums max-sm:hidden">
            Step {step + 1} of {QUESTION_STEPS.length}
          </span>

          {step < QUESTION_STEPS.length - 1 ? (
            <Button type="button" disabled={step === 0 && !canAdvanceStep0} onClick={() => go(step + 1)}>
              Next: {QUESTION_STEPS[step + 1]}
              <ArrowRight />
            </Button>
          ) : (
            <Button type="submit" disabled={submitting || !canAdvanceStep0}>
              {submitting && <Spinner data-icon="inline-start" />}
              {submitting ? "Creating workspace…" : "Create & open workspace"}
            </Button>
          )}
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
