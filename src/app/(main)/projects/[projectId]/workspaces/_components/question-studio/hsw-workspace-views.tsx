"use client";

import { useMemo, useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  ExternalLink,
  Flag,
  Lightbulb,
  Lock,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  XCircle,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  invalidateHswWorkspace,
  useHswCanvas,
  useHswEvidence,
  useHswHandoff,
  useHswPhases,
  useHswProgress,
} from "@/hooks/use-hsw-workflow";
import { useWorkspaceConfigQuery } from "@/hooks/use-workspace-configuration";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import {
  hswApi,
  type QuestionCanvasResponse,
  type QuestionEvidenceResponse,
  type QuestionHandoffResponse,
  type QuestionPhaseKey,
  type QuestionPhasesResponse,
  type QuestionProgressResponse,
  type WorkspaceRunRecord,
} from "@/lib/api/services/hsw";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { ApiError } from "@/types/api";

import { SettingsGroup, SettingsHeading, SettingsRow } from "../../../_components/settings-panel";
import { stripInternalIdsFromCopy, summarizeQuestionRefs } from "../data-studio/timeline-reducer";
import { decideHandoff, resetHandoffDecision, useHandoffApprovals } from "../data-studio/workspace-adapter";
import { useStudioPanel } from "../studio-layout";
import type { StudioStep } from "../studio-steps";
import { WorkspaceConfigSettings } from "../workspace-config-settings";
import { workspaceUrl } from "../workspace-links";
import { parseCarriedLimitation, renderLimitationHighlights } from "./hsw-handoff-tab";

export function formatRunTag(number: number): string {
  return `#${String(number).padStart(3, "0")}`;
}

function formatRunDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function runStatusMeta(status: string, waiting: boolean): { label: string; badgeClass: string; dotClass: string } {
  if (status === "running" && waiting) {
    return {
      label: "Waiting for you",
      badgeClass: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
      dotClass: "bg-amber-500",
    };
  }
  switch (status) {
    case "running":
      return {
        label: "Open",
        badgeClass: "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
        dotClass: "bg-teal-600 dark:bg-teal-400",
      };
    case "completed":
      return {
        label: "Completed",
        badgeClass: "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
        dotClass: "bg-teal-600 dark:bg-teal-400",
      };
    case "stopped":
      return {
        label: "Stopped",
        badgeClass: "border-border bg-secondary text-muted-foreground",
        dotClass: "bg-muted-foreground/60",
      };
    case "failed":
      return {
        label: "Failed",
        badgeClass: "border-rose-700/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300",
        dotClass: "bg-rose-600 dark:bg-rose-400",
      };
    case "abandoned":
      return {
        label: "Abandoned",
        badgeClass: "border-border bg-secondary text-muted-foreground",
        dotClass: "bg-muted-foreground/50",
      };
    default:
      return {
        label: status,
        badgeClass: "border-border bg-secondary text-muted-foreground",
        dotClass: "bg-muted-foreground/60",
      };
  }
}

function StepMiniBars({ steps }: { steps: readonly StudioStep<QuestionPhaseKey>[] }) {
  return (
    <div role="img" className="flex items-center gap-1" aria-label={`Progress across ${steps.length} steps`}>
      {steps.map((step) => (
        <span
          key={step.key}
          title={`${step.label}: ${step.status}`}
          className={cn(
            "h-1.5 flex-1 rounded-full transition-colors",
            step.status === "done"
              ? "bg-teal-600/80 dark:bg-teal-400/80"
              : step.status === "needs_you"
                ? "bg-amber-500"
                : step.status === "in_progress"
                  ? "bg-sky-600/80 dark:bg-sky-400/80"
                  : "bg-border",
          )}
        />
      ))}
    </div>
  );
}

/** Persistent right contract sidebar for HSW Run history, Handoffs, and Settings (matches DSW WorkspaceContractAside). */
export function HswContractAside({
  projectId,
  workspace,
  progress,
  phases,
  evidence,
  doneCount,
  stepCount,
  onSelectPhase,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  progress: QuestionProgressResponse | undefined;
  phases: QuestionPhasesResponse | undefined;
  evidence: QuestionEvidenceResponse | undefined;
  doneCount: number;
  stepCount: number;
  onSelectPhase: (phase: QuestionPhaseKey) => void;
}) {
  const inStudio = Boolean(useStudioPanel());
  const pinnedData = progress?.data;
  const primaryQuestion = (progress?.questions ?? []).find((q) => Boolean(q.chosen || q.chosen_by));
  const hypothesesCount = (progress?.hypotheses ?? []).length;
  const sourcesCount = (evidence?.entries ?? []).filter((e) => e.type === "literature").length;
  const openBlockers = (progress?.open_blockers ?? progress?.blockers ?? []).length;
  const heldOutRows = pinnedData?.held_out?.rows ?? null;
  const currentPhase = phases?.current ?? "context";

  return (
    <aside
      aria-label="Hypothesis workspace summary"
      className={cn(
        "min-h-0 flex-col overflow-y-auto",
        inStudio ? "hidden w-[21rem] shrink-0 border-l bg-background xl:flex" : "flex w-full bg-card",
      )}
    >
      {/* 1. Workspace & Linked Data Contract */}
      <div className="flex flex-col gap-3 border-b border-border/70 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
            Hypothesis contract
          </span>
          {pinnedData?.readiness && (
            <Badge
              variant="outline"
              className="h-5 gap-1 border-teal-700/30 bg-teal-500/10 px-1.5 font-medium text-[10.5px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
            >
              <ShieldCheck className="size-3" aria-hidden />
              {pinnedData.readiness}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-teal-700/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
            <Lightbulb aria-hidden className="size-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold text-foreground text-sm">{workspace.name}</div>
            <div className="truncate text-[11px] text-muted-foreground">
              {pinnedData?.domain ?? "Hypothesis workspace"}
            </div>
          </div>
        </div>

        {pinnedData?.workspace_id && (
          <Link
            href={workspaceUrl(projectId, pinnedData.workspace_id)}
            className="flex items-center justify-between gap-2 rounded-lg border border-teal-700/20 bg-teal-500/[0.06] px-2.5 py-1.5 text-xs transition-colors hover:bg-teal-500/12 dark:border-teal-400/25"
          >
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Database className="size-3.5 text-teal-700 dark:text-teal-300" aria-hidden />
              <span>Linked Data Card</span>
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-teal-900 dark:text-teal-200">
              Open
              <ArrowRight className="size-3" aria-hidden />
            </span>
          </Link>
        )}

        {heldOutRows !== null && heldOutRows > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/25 px-2.5 py-1.5 text-xs">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Lock className="size-3 text-teal-700 dark:text-teal-400" aria-hidden />
              <span>Sealed holdout</span>
            </span>
            <span className="font-mono font-medium text-foreground tabular-nums">
              {heldOutRows.toLocaleString("en-US")} rows
            </span>
          </div>
        )}
      </div>

      {/* 2. Study Progress Metrics */}
      <div className="flex flex-col gap-2.5 border-b border-border/70 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
            Stage progress
          </span>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {doneCount}/{stepCount} steps
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border bg-card px-2.5 py-2">
            <div className="font-mono font-semibold text-base text-foreground tabular-nums">
              {(progress?.questions ?? []).length}
            </div>
            <div className="text-[11px] text-muted-foreground">Questions</div>
          </div>
          <div className="rounded-lg border bg-card px-2.5 py-2">
            <div className="font-mono font-semibold text-base text-foreground tabular-nums">{hypothesesCount}</div>
            <div className="text-[11px] text-muted-foreground">Hypotheses</div>
          </div>
          <div className="rounded-lg border bg-card px-2.5 py-2">
            <div className="font-mono font-semibold text-base text-foreground tabular-nums">{sourcesCount}</div>
            <div className="text-[11px] text-muted-foreground">Verified sources</div>
          </div>
          <div className="rounded-lg border bg-card px-2.5 py-2">
            <div
              className={cn(
                "font-mono font-semibold text-base tabular-nums",
                openBlockers > 0 ? "text-amber-700 dark:text-amber-300" : "text-foreground",
              )}
            >
              {openBlockers}
            </div>
            <div className="text-[11px] text-muted-foreground">Open blockers</div>
          </div>
        </div>
      </div>

      {/* 3. Primary Research Question */}
      <div className="flex flex-col gap-2 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
            Primary question
          </span>
          <button
            type="button"
            onClick={() => onSelectPhase(primaryQuestion ? "question" : currentPhase)}
            className="cursor-pointer font-medium text-[11px] text-teal-800 hover:underline dark:text-teal-300"
          >
            Inspect
          </button>
        </div>
        {primaryQuestion ? (
          <p className="line-clamp-4 text-foreground/85 text-xs leading-relaxed">{primaryQuestion.text}</p>
        ) : (
          <p className="text-muted-foreground text-xs">No primary research question chosen yet.</p>
        )}
      </div>
    </aside>
  );
}

/** Run History view for HSW matching DSW RunHistoryView (editorial header + clean list view). */
export function HswRunHistoryView({
  projectId,
  workspace,
  runs,
  runsLoading,
  steps,
  doneCount,
  currentPhaseLabel,
  hasWaiting,
  progress,
  canvas,
  handoff,
  canWrite,
  onOpenRun,
  onNewRun,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  runs: readonly WorkspaceRunRecord[];
  runsLoading: boolean;
  steps: readonly StudioStep<QuestionPhaseKey>[];
  doneCount: number;
  currentPhaseLabel: string;
  hasWaiting: boolean;
  progress: QuestionProgressResponse | undefined;
  canvas: QuestionCanvasResponse | undefined;
  handoff?: QuestionHandoffResponse | undefined;
  canWrite: boolean;
  onOpenRun: () => void;
  onNewRun: () => void;
}) {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [endingId, setEndingId] = useState<string | null>(null);

  const pinnedData = progress?.data;
  const problemText = (canvas?.intake?.problem ?? handoff?.intake?.problem ?? "").trim();
  const isLongProblem = problemText.length > 180;
  const openRunCount = runs.filter((r) => r.status === "running").length;

  const handleStopRun = async (run: WorkspaceRunRecord) => {
    if (!canWrite || endingId) return;
    setEndingId(run.id);
    try {
      await hswApi.finishRun(projectId, workspace.id, run.id, {
        status: "stopped",
        reason: "Stopped by researcher from Run history.",
      });
      toast.success(`Run ${formatRunTag(run.number)} stopped.`);
      await invalidateHswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      toast.error(error instanceof ApiError && error.message ? error.message : "Could not stop this run.");
    } finally {
      setEndingId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {/* Editorial Header */}
      <section aria-label="Workspace overview" className="flex flex-col gap-3 border-b border-border/70 pb-5">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
            <span className="font-sans font-medium uppercase tracking-wider">Hypothesis workspace</span>
            {pinnedData?.readiness && (
              <>
                <span aria-hidden>·</span>
                <Badge
                  variant="outline"
                  className="h-4.5 border-border bg-secondary/75 px-1.5 font-mono font-normal text-[10px]"
                >
                  {pinnedData.readiness}
                </Badge>
              </>
            )}
            <span aria-hidden>·</span>
            <span className="tabular-nums">
              {doneCount}/{steps.length} steps done
            </span>
          </div>
          <h2 className="font-heading font-semibold text-2xl text-foreground tracking-tight">{workspace.name}</h2>
        </div>

        {problemText && (
          <div className="flex flex-col gap-1.5 rounded-r-lg border-l-2 border-teal-700/45 bg-muted/30 px-3.5 py-2.5 dark:border-teal-400/45">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wider">
                Problem statement
              </span>
              {isLongProblem && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="cursor-pointer font-medium text-[11px] text-teal-800 transition-colors hover:text-teal-950 dark:text-teal-300 dark:hover:text-teal-100"
                >
                  {expanded ? "Show less" : "Read full statement"}
                </button>
              )}
            </div>
            <p
              className={cn(
                "text-[13px] text-foreground/85 leading-relaxed",
                !expanded && isLongProblem && "line-clamp-2",
              )}
            >
              {problemText}
            </p>
          </div>
        )}
      </section>

      {/* Runs List (matches DSW clean gallery-style list) */}
      <section aria-label="Hypothesis runs" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-foreground text-sm">Hypothesis runs</h3>
            <span className="rounded bg-secondary px-1.5 py-px font-mono text-[11px] text-muted-foreground tabular-nums">
              {runs.length}
            </span>
            {openRunCount > 0 && hasWaiting && (
              <Badge
                variant="outline"
                className="h-5 gap-1 border-amber-600/30 bg-amber-500/10 px-1.5 font-medium text-[10.5px] text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
              >
                <Flag className="size-2.5" aria-hidden />1 waiting
              </Badge>
            )}
          </div>
          {canWrite && (
            <Button type="button" size="xs" variant="outline" className="h-7 gap-1 text-xs" onClick={onNewRun}>
              <Plus className="size-3.5" aria-hidden />
              New run
            </Button>
          )}
        </div>

        {runsLoading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : runs.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-muted/20 px-6 py-10 text-center">
            <span className="grid size-10 place-items-center rounded-xl border border-teal-700/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
              <Lightbulb className="size-4.5" aria-hidden />
            </span>
            <div className="flex max-w-md flex-col gap-1">
              <h4 className="font-semibold text-foreground text-sm">No hypothesis runs yet</h4>
              <p className="text-muted-foreground text-xs leading-relaxed">
                Start a run to track framing, literature synthesis, and falsifiable hypotheses in an immutable study
                record.
              </p>
            </div>
            {canWrite && (
              <Button type="button" size="sm" onClick={onNewRun}>
                <Plus data-icon="inline-start" className="size-3.5" />
                Start Run #001
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="divide-y">
              {runs.map((run) => {
                const isOpen = run.status === "running";
                const meta = runStatusMeta(run.status, isOpen && hasWaiting);
                return (
                  <div
                    key={run.id}
                    className="group flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-muted/30"
                  >
                    <button
                      type="button"
                      onClick={onOpenRun}
                      className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1 text-left"
                    >
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
                          Run {formatRunTag(run.number)}
                        </span>
                        <span className="truncate font-semibold text-foreground text-sm group-hover:text-primary">
                          {run.title}
                        </span>
                      </div>
                      <p className="truncate text-muted-foreground text-xs">
                        {run.purpose ||
                          run.reason ||
                          `Started ${formatRunDate(run.started_at)}${run.trigger ? ` · Trigger: ${run.trigger}` : ""}`}
                      </p>
                    </button>

                    <div className="flex w-36 shrink-0 flex-col gap-1">
                      <div className="flex items-center justify-between text-[10.5px] text-muted-foreground tabular-nums">
                        <span className="truncate">{isOpen ? currentPhaseLabel : formatRunDate(run.finished_at)}</span>
                        {isOpen && (
                          <span className="font-mono">
                            {doneCount}/{steps.length}
                          </span>
                        )}
                      </div>
                      {isOpen ? (
                        <StepMiniBars steps={steps} />
                      ) : (
                        <div className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          seq {run.seq?.from ?? "—"}–{run.seq?.to ?? "—"}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <Badge
                        variant="outline"
                        className={cn("h-6 gap-1.5 px-2 font-medium text-[11px]", meta.badgeClass)}
                      >
                        <span className={cn("size-1.5 rounded-full", meta.dotClass)} aria-hidden />
                        {meta.label}
                      </Badge>

                      {isOpen && canWrite && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          disabled={endingId === run.id}
                          onClick={() => void handleStopRun(run)}
                          className="h-7 gap-1 text-muted-foreground text-xs hover:text-destructive"
                          title="Stop this open run"
                        >
                          <Square className="size-3" aria-hidden />
                          {endingId === run.id ? "Stopping…" : "End"}
                        </Button>
                      )}

                      <Button
                        type="button"
                        size="xs"
                        variant={isOpen && hasWaiting ? "outline" : "ghost"}
                        onClick={onOpenRun}
                        className={cn(
                          "h-7 gap-1 text-xs",
                          isOpen && hasWaiting
                            ? "border-amber-600/35 bg-amber-500/10 text-amber-900 hover:bg-amber-500/18 dark:border-amber-400/35 dark:text-amber-200"
                            : "text-foreground hover:text-primary",
                        )}
                      >
                        {isOpen && hasWaiting ? "Review" : "Open"}
                        <ArrowRight className="size-3.5" aria-hidden />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

interface HswHandoffEntry {
  id: string;
  workspaceId: string;
  runId: string | null;
  runTag: string;
  label: string;
  published: boolean;
  readyForDesign: boolean;
  hypothesesCount: number | null;
  questionText: string | null;
  datasetLabel: string | null;
}

function hasQuestionHandoffProduct(run: StageRun): boolean {
  const products = (run.outputs as { products?: unknown } | null | undefined)?.products;
  if (!Array.isArray(products)) return false;
  return products.some((item) => {
    if (!item || typeof item !== "object") return false;
    const kind = String((item as Record<string, unknown>).kind ?? "").toLowerCase();
    return (
      kind.includes("handoff") || kind.includes("question") || kind.includes("brief") || kind.includes("hypothesis")
    );
  });
}

function buildHswHandoffEntries({
  workspaceId,
  runs,
  stageRunsList,
  handoff,
  progress,
  openRun,
}: {
  workspaceId: string;
  runs: readonly WorkspaceRunRecord[];
  stageRunsList?: readonly StageRun[];
  handoff: QuestionHandoffResponse | undefined;
  progress: QuestionProgressResponse | undefined;
  openRun: WorkspaceRunRecord | null;
}): HswHandoffEntry[] {
  const out: HswHandoffEntry[] = [];
  const seen = new Set<string>();
  const question = handoff?.question ?? (progress?.questions ?? []).find((q) => Boolean(q.chosen || q.chosen_by));
  const hypotheses = handoff?.hypotheses ?? progress?.hypotheses ?? [];

  for (const run of stageRunsList ?? []) {
    if (run.status !== "completed" && !hasQuestionHandoffProduct(run)) continue;
    if (seen.has(run.id)) continue;
    seen.add(run.id);
    const primaryDataset = (run.datasets ?? []).find((d) => d.role === "primary") ?? run.datasets?.[0] ?? null;
    const datasetLabel = primaryDataset?.dataset_name
      ? `${primaryDataset.dataset_name}${primaryDataset.number != null ? ` v${primaryDataset.number}` : ""}`
      : null;
    out.push({
      id: run.id,
      workspaceId: run.workspace_id,
      runId: run.id,
      runTag: formatRunTag(run.number),
      label: run.title || "Experiment Design brief",
      published: true,
      readyForDesign: true,
      hypothesesCount: run.workspace_id === workspaceId && openRun?.id === run.id ? hypotheses.length : null,
      questionText: run.purpose?.trim() || (run.workspace_id === workspaceId ? (question?.text ?? null) : null),
      datasetLabel,
    });
  }

  for (const run of runs) {
    if (run.status !== "completed" || seen.has(run.id)) continue;
    seen.add(run.id);
    out.push({
      id: run.id,
      workspaceId,
      runId: run.id,
      runTag: formatRunTag(run.number),
      label: run.title || "Experiment Design brief",
      published: true,
      readyForDesign: true,
      hypothesesCount: openRun?.id === run.id ? hypotheses.length : null,
      questionText: run.purpose?.trim() || question?.text || null,
      datasetLabel: null,
    });
  }

  const handed = Boolean(handoff?.handed);
  const hasBrief = Boolean(question && hypotheses.length > 0);
  if (out.length === 0 && (handed || hasBrief)) {
    const targetRun = openRun ?? runs[0] ?? null;
    const runId = targetRun?.id ?? `${workspaceId}:brief`;
    out.push({
      id: runId,
      workspaceId,
      runId: targetRun?.id ?? null,
      runTag: targetRun ? formatRunTag(targetRun.number) : "#001",
      label: handed ? "Published brief" : "Experiment Design brief",
      published: handed,
      readyForDesign: handoff?.ready_for_design !== false,
      hypothesesCount: hypotheses.length,
      questionText: question?.text ?? null,
      datasetLabel: null,
    });
  }

  return out;
}

/** Handoffs view for HSW (matches DSW HandoffsView 1:1: full-width list, click any brief to review & approve in dialog). */
export function HswHandoffsView({
  projectId,
  workspace,
  runs,
  stageRunsList,
  handoff,
  progress,
  openRun,
  canWrite,
  selectedId,
  onSelect,
  onOpenHandoffStep,
  onNewRun,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  runs: readonly WorkspaceRunRecord[];
  stageRunsList?: readonly StageRun[];
  handoff: QuestionHandoffResponse | undefined;
  progress: QuestionProgressResponse | undefined;
  openRun: WorkspaceRunRecord | null;
  canWrite: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenHandoffStep: () => void;
  onNewRun?: () => void;
}) {
  const panel = useStudioPanel();
  const approvals = useHandoffApprovals(projectId);
  const entries = useMemo(
    () => buildHswHandoffEntries({ workspaceId: workspace.id, runs, stageRunsList, handoff, progress, openRun }),
    [workspace.id, runs, stageRunsList, handoff, progress, openRun],
  );
  const publishedCount = entries.filter((e) => e.published).length;
  const pendingCount = entries.filter((e) => (approvals[e.id]?.state ?? "pending") === "pending").length;

  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-5", panel && "mx-auto max-w-5xl")}>
      {/* Editorial header (mirrors DSW HandoffsView) */}
      <section aria-label="Handoffs overview" className="flex flex-col gap-1.5 border-b border-border/70 pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
              <span className="font-sans font-medium uppercase tracking-wider">Research transfer</span>
              <span aria-hidden>·</span>
              <span className="text-foreground/80">{workspace.name}</span>
              <Badge
                variant="outline"
                className="ml-0.5 h-4.5 border-border bg-secondary/75 px-1.5 font-mono font-normal text-[10px] tabular-nums"
              >
                {publishedCount > 0 ? `${publishedCount} published` : `${entries.length} ready`}
              </Badge>
              {pendingCount > 0 && (
                <Badge
                  variant="outline"
                  className="h-4.5 border-amber-600/30 bg-amber-500/10 px-1.5 font-medium text-[10px] text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
                >
                  {pendingCount} waiting for approval
                </Badge>
              )}
            </div>
            <h2 className="font-heading font-semibold text-2xl text-foreground tracking-tight">Handoffs</h2>
            <p className="text-muted-foreground text-[13px] leading-relaxed">
              Click any Experiment Design brief to inspect its research question, hypotheses, data locks, and
              limitations, then approve or reject it for downstream transfer.
            </p>
          </div>
          {onNewRun && (
            <Button type="button" size="sm" className="mt-1 shrink-0" onClick={onNewRun}>
              <Plus data-icon="inline-start" />
              New run
            </Button>
          )}
        </div>
      </section>

      {entries.length === 0 ? (
        <section
          aria-label="No handoffs yet"
          className="flex flex-col items-center gap-3.5 rounded-xl border border-dashed border-border bg-muted/20 px-6 py-10 text-center"
        >
          <span className="grid size-10 place-items-center rounded-xl border border-teal-700/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
            <Send aria-hidden className="size-4.5" />
          </span>
          <div className="flex max-w-md flex-col gap-1">
            <h3 className="font-semibold text-foreground text-sm">No Experiment Design brief published yet</h3>
            <p className="text-muted-foreground text-xs leading-relaxed">
              When a hypothesis run finishes Step 7 (Handoff), its verified question and falsifiable hypotheses appear
              here for review and downstream transfer.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-1 h-8 gap-1.5 text-xs"
            onClick={onOpenHandoffStep}
          >
            {openRun ? `Continue Run ${formatRunTag(openRun.number)} (Handoff)` : "Open Step 7 (Handoff)"}
            <ArrowRight className="size-3.5" aria-hidden />
          </Button>
        </section>
      ) : (
        <section aria-label="Published handoffs" className="overflow-hidden rounded-xl border border-border/80 bg-card">
          <Table>
            <TableHeader>
              <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                <TableHead className="h-9 px-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Brief
                </TableHead>
                <TableHead className="h-9 px-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Destination
                </TableHead>
                <TableHead className="h-9 px-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Contents
                </TableHead>
                <TableHead className="h-9 px-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Status
                </TableHead>
                <TableHead className="h-9 px-4 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Action
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => {
                const state = approvals[entry.id]?.state ?? "pending";
                const isSelected = selectedId === entry.id;
                const isPending = state === "pending";
                const badgeClass =
                  state === "approved"
                    ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-300"
                    : state === "rejected"
                      ? "border-rose-600/30 bg-rose-500/10 text-rose-700 dark:border-rose-400/30 dark:text-rose-300"
                      : "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:text-amber-300";
                const dotClass =
                  state === "approved" ? "bg-emerald-500" : state === "rejected" ? "bg-rose-500" : "bg-amber-500";

                return (
                  <TableRow
                    key={entry.id}
                    className={cn("border-border/70 hover:bg-muted/25", isSelected && "bg-muted/40")}
                  >
                    <TableCell
                      className={cn(
                        "max-w-[30rem] whitespace-normal px-4 py-3",
                        isPending && "border-l-2 border-l-amber-500/80 pl-[14px]",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{entry.runTag}</span>
                        <button
                          type="button"
                          onClick={() => onSelect(entry.id)}
                          className="min-w-0 cursor-pointer truncate text-left font-semibold text-foreground text-[13px] leading-snug hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          title={entry.questionText ? `${entry.label} · ${entry.questionText}` : entry.label}
                        >
                          {entry.label}
                        </button>
                      </div>
                      {entry.questionText && (
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{entry.questionText}</p>
                      )}
                    </TableCell>

                    <TableCell className="px-4 py-3 text-xs text-foreground">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Send className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                        Experiment Design
                      </span>
                    </TableCell>

                    <TableCell className="px-4 py-3 font-mono text-[11px] text-foreground/90 tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        {entry.hypothesesCount !== null ? (
                          <>
                            <Lightbulb className="size-3 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
                            {entry.hypothesesCount} {entry.hypothesesCount === 1 ? "hypothesis" : "hypotheses"}
                          </>
                        ) : entry.datasetLabel ? (
                          <>
                            <Database className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                            {entry.datasetLabel}
                          </>
                        ) : (
                          <>
                            <Lightbulb className="size-3 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
                            {entry.published ? "Published brief" : "Draft brief"}
                          </>
                        )}
                      </span>
                    </TableCell>

                    <TableCell className="px-4 py-3">
                      <Badge variant="outline" className={cn("h-5 shrink-0 gap-1.5 px-1.5 text-[10px]", badgeClass)}>
                        <span className={cn("inline-flex size-1.5 rounded-full", dotClass)} aria-hidden />
                        {isPending ? "Waiting for approval" : state === "approved" ? "Approved" : "Rejected"}
                      </Badge>
                    </TableCell>

                    <TableCell className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        size="xs"
                        variant={canWrite && isPending ? "default" : "outline"}
                        className="h-7 gap-1 whitespace-nowrap"
                        onClick={() => onSelect(entry.id)}
                      >
                        {canWrite && isPending ? "Review" : "Inspect"}
                        <ArrowRight data-icon="inline-end" className="size-3" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </section>
      )}
    </div>
  );
}

/** Review dialog for HSW Handoffs: Step 7 Brief Passport, Exit Criteria, Primary Question, Hypotheses, Data Locks, Limitations & footer approval controls. */
export function HswHandoffDetailDialog({
  open,
  onOpenChange,
  projectId,
  workspace,
  runs,
  stageRunsList,
  progress,
  phases,
  canvas,
  evidence,
  handoff,
  doneCount,
  stepCount,
  selectedId,
  canWrite,
  onSelectPhase,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspace: ProjectWorkspace;
  runs: readonly WorkspaceRunRecord[];
  stageRunsList?: readonly StageRun[];
  progress: QuestionProgressResponse | undefined;
  phases: QuestionPhasesResponse | undefined;
  canvas: QuestionCanvasResponse | undefined;
  evidence: QuestionEvidenceResponse | undefined;
  handoff: QuestionHandoffResponse | undefined;
  doneCount: number;
  stepCount: number;
  selectedId: string | null;
  canWrite: boolean;
  onSelectPhase?: (phase: QuestionPhaseKey) => void;
}) {
  const openRun = runs.find((r) => r.status === "running") ?? null;
  const entries = useMemo(
    () => buildHswHandoffEntries({ workspaceId: workspace.id, runs, stageRunsList, handoff, progress, openRun }),
    [workspace.id, runs, stageRunsList, handoff, progress, openRun],
  );
  const selectedEntry = selectedId ? (entries.find((e) => e.id === selectedId) ?? null) : null;

  if (!open || !selectedEntry) {
    return null;
  }

  return (
    <HswHandoffDetailDialogBody
      open={open}
      onOpenChange={onOpenChange}
      projectId={projectId}
      workspace={workspace}
      selectedEntry={selectedEntry}
      fallbackProgress={progress}
      fallbackPhases={phases}
      fallbackCanvas={canvas}
      fallbackEvidence={evidence}
      fallbackHandoff={handoff}
      fallbackDoneCount={doneCount}
      fallbackStepCount={stepCount}
      canWrite={canWrite}
      onSelectPhase={onSelectPhase}
    />
  );
}

function HswHandoffDetailDialogBody({
  open,
  onOpenChange,
  projectId,
  workspace,
  selectedEntry,
  fallbackProgress,
  fallbackPhases,
  fallbackCanvas,
  fallbackEvidence,
  fallbackHandoff,
  fallbackDoneCount,
  fallbackStepCount,
  canWrite,
  onSelectPhase,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspace: ProjectWorkspace;
  selectedEntry: HswHandoffEntry;
  fallbackProgress: QuestionProgressResponse | undefined;
  fallbackPhases: QuestionPhasesResponse | undefined;
  fallbackCanvas: QuestionCanvasResponse | undefined;
  fallbackEvidence: QuestionEvidenceResponse | undefined;
  fallbackHandoff: QuestionHandoffResponse | undefined;
  fallbackDoneCount: number;
  fallbackStepCount: number;
  canWrite: boolean;
  onSelectPhase?: (phase: QuestionPhaseKey) => void;
}) {
  const approvals = useHandoffApprovals(projectId);
  const [checksOpen, setChecksOpen] = useState(false);
  const [showAllLimitations, setShowAllLimitations] = useState(false);

  const scopedProgress = useHswProgress(projectId, selectedEntry.workspaceId, selectedEntry.runId);
  const scopedPhases = useHswPhases(projectId, selectedEntry.workspaceId, selectedEntry.runId);
  const scopedCanvas = useHswCanvas(projectId, selectedEntry.workspaceId, selectedEntry.runId);
  const scopedEvidence = useHswEvidence(projectId, selectedEntry.workspaceId, selectedEntry.runId);
  const scopedHandoff = useHswHandoff(projectId, selectedEntry.workspaceId, selectedEntry.runId);

  const progress = scopedProgress.data ?? fallbackProgress;
  const phases = scopedPhases.data ?? fallbackPhases;
  const canvas = scopedCanvas.data ?? fallbackCanvas;
  const evidence = scopedEvidence.data ?? fallbackEvidence;
  const handoff = scopedHandoff.data ?? fallbackHandoff;

  const phaseList = phases?.phases ?? [];
  const doneCount = phaseList.length > 0 ? phaseList.filter((p) => p.state === "done").length : fallbackDoneCount;
  const stepCount = phaseList.length > 0 ? phaseList.length : fallbackStepCount;
  const allExits = useMemo(
    () => phaseList.flatMap((p) => p.exit.map((e) => ({ ...e, phaseName: p.name.split(":")[0] ?? p.key }))),
    [phaseList],
  );
  const metExits = allExits.filter((e) => e.met).length;

  const primaryQuestion =
    handoff?.question ?? (progress?.questions ?? []).find((q) => Boolean(q.chosen || q.chosen_by)) ?? null;
  const hypotheses = handoff?.hypotheses ?? progress?.hypotheses ?? [];
  const pinnedData = progress?.data;
  const sealedRows = pinnedData?.held_out?.rows ?? pinnedData?.held_out?.unseen ?? null;
  const verifiedSourcesCount = (evidence?.entries ?? []).filter(
    (e) => e.verification === "verified" && !e.stale,
  ).length;
  const activeCritique = handoff?.critique ?? canvas?.critique ?? null;
  const critiqueObjections = activeCritique?.objections ?? [];
  const resolvedObjections = critiqueObjections.filter((o) => Boolean(o.answer?.outcome)).length;

  const carriedLimits = useMemo(() => {
    const out: Array<{ text: string; source: string }> = [];
    const seen = new Set<string>();
    for (const raw of phases?.limitations ?? []) {
      const text =
        typeof raw === "string"
          ? raw.trim()
          : String(
              (raw as Record<string, unknown>)?.text ??
                (raw as Record<string, unknown>)?.reason ??
                (raw as Record<string, unknown>)?.summary ??
                "",
            ).trim();
      if (!text || seen.has(text.toLowerCase())) continue;
      seen.add(text.toLowerCase());
      out.push({ text, source: "Study" });
    }
    for (const obj of critiqueObjections) {
      if (obj.answer?.outcome?.toLowerCase() !== "limitation") continue;
      const text = (obj.text ?? "").trim();
      if (!text || seen.has(text.toLowerCase())) continue;
      seen.add(text.toLowerCase());
      out.push({ text, source: "Critique" });
    }
    return out;
  }, [phases?.limitations, critiqueObjections]);

  const step7Href = selectedEntry.runId
    ? `${workspaceUrl(projectId, selectedEntry.workspaceId)}?runId=${encodeURIComponent(selectedEntry.runId)}`
    : workspaceUrl(projectId, selectedEntry.workspaceId);

  const state = approvals[selectedEntry.id]?.state ?? "pending";
  const StateIcon = state === "approved" ? CheckCircle2 : state === "rejected" ? XCircle : Clock;
  const approvalBadgeClass =
    state === "approved"
      ? "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
      : state === "rejected"
        ? "border-rose-700/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
        : "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300";

  const rolesEntries = Object.entries(pinnedData?.roles ?? {});
  const visibleLimitations = showAllLimitations ? carriedLimits : carriedLimits.slice(0, 4);
  const otherConsideredQuestions = (handoff?.considered ?? []).filter((item) => item.kind === "question" && !item.kept);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        {/* 1. Fixed Passport Header */}
        <DialogHeader className="shrink-0 gap-2 border-b px-6 py-4 pr-12">
          <div className="flex flex-wrap items-center gap-1.5">
            <DialogTitle className="font-(family-name:--font-lora) font-normal text-[19px] text-foreground leading-snug">
              {workspace.name} · Run {selectedEntry.runTag}
            </DialogTitle>
            <Badge
              variant="outline"
              className={cn(
                "h-5 px-1.5 text-[10.5px]",
                selectedEntry.published
                  ? "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                  : "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
              )}
            >
              {selectedEntry.published ? "Published" : "Draft brief"}
            </Badge>
            {handoff?.schema_version && (
              <span className="rounded-md border border-border/80 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                v{handoff.schema_version}
              </span>
            )}
            <Badge variant="outline" className={cn("h-5 gap-1 px-1.5 font-medium text-[10.5px]", approvalBadgeClass)}>
              <StateIcon className="size-3" aria-hidden />
              {state === "pending" ? "Waiting for approval" : state === "approved" ? "Approved" : "Rejected"}
            </Badge>
          </div>
          <DialogDescription asChild>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary/75 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground/85">
                <ShieldCheck className="size-3" aria-hidden />
                {pinnedData?.readiness ?? "Exploratory"}
                {allExits.length > 0 && ` · ${metExits}/${allExits.length}`}
              </span>
              <span>{(progress?.questions ?? []).length} questions</span>
              <span aria-hidden>·</span>
              <span>{hypotheses.length} hypotheses</span>
              <span aria-hidden>·</span>
              <span>{verifiedSourcesCount} verified sources</span>
              {sealedRows !== null && sealedRows > 0 && (
                <>
                  <span aria-hidden>·</span>
                  <span className="inline-flex items-center gap-1 text-foreground">
                    <Lock className="size-3 text-teal-700 dark:text-teal-400" aria-hidden />
                    {sealedRows} sealed
                  </span>
                </>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        {/* 2. Scrollable Brief Body */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
          {/* 2. Readiness Strip + Expandable Exit Requirements */}
          <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-background/80 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "font-medium",
                    selectedEntry.readyForDesign
                      ? "text-teal-800 dark:text-teal-300"
                      : "text-amber-800 dark:text-amber-300",
                  )}
                >
                  {selectedEntry.readyForDesign ? "Ready for Experiment Design" : "Review open gates"}
                </span>
                <span className="truncate text-muted-foreground">
                  {doneCount}/{stepCount} phases completed
                  {activeCritique ? ` · Critique ${resolvedObjections}/${critiqueObjections.length} resolved` : ""}
                </span>
              </div>
              {allExits.length > 0 && (
                <button
                  type="button"
                  onClick={() => setChecksOpen((prev) => !prev)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-muted-foreground text-[11px] hover:text-foreground"
                >
                  {checksOpen ? (
                    <ChevronDown className="size-3.5" aria-hidden />
                  ) : (
                    <ChevronRight className="size-3.5" aria-hidden />
                  )}
                  {metExits}/{allExits.length} exit criteria
                </button>
              )}
            </div>

            {checksOpen && phaseList.length > 0 && (
              <div className="grid grid-cols-1 gap-2 border-border/60 border-t pt-2.5 sm:grid-cols-2">
                {phaseList.map((p) => {
                  const phaseMet = p.exit.filter((e) => e.met).length;
                  return (
                    <div key={p.key} className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-card p-2.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-[11.5px] text-foreground capitalize">
                          {p.name.split(":")[0] ?? p.key}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                          {phaseMet}/{p.exit.length}
                        </span>
                      </div>
                      <ul className="flex flex-col gap-1">
                        {p.exit.map((cond) => (
                          <li key={cond.key} className="flex items-start gap-1 text-[11px] leading-snug">
                            <span
                              className={
                                cond.met ? "text-teal-700 dark:text-teal-400" : "text-amber-600 dark:text-amber-400"
                              }
                              aria-hidden
                            >
                              {cond.met ? "✓" : "○"}
                            </span>
                            <span className={cond.met ? "text-foreground/90" : "text-muted-foreground"}>
                              {cond.description || cond.key.replaceAll("_", " ")}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Primary Research Question Card */}
          {primaryQuestion && (
            <section
              aria-label="Primary research question"
              className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                  Primary research question
                </span>
                <span className="rounded bg-secondary px-1.5 py-px font-mono text-[10px] text-foreground capitalize">
                  {primaryQuestion.family}
                </span>
              </div>
              <p className="font-heading font-medium text-[13px] text-foreground leading-snug">
                {stripInternalIdsFromCopy(primaryQuestion.text)}
              </p>
              {primaryQuestion.unit && (
                <span className="font-mono text-[11px] text-muted-foreground">Unit: {primaryQuestion.unit}</span>
              )}
            </section>
          )}

          {/* 4. Formal Hypotheses Card */}
          {hypotheses.length > 0 && (
            <section
              aria-label="Testable hypotheses"
              className="flex flex-col gap-2.5 rounded-xl border border-border/80 bg-card p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                  Testable hypotheses
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {hypotheses.length} in package
                </span>
              </div>
              <ol className="flex flex-col gap-2">
                {hypotheses.map((h, idx) => (
                  <li
                    key={h.id}
                    className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-foreground px-1.5 py-px font-mono text-[10px] font-semibold text-background">
                          H{idx + 1}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground capitalize">{h.form}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {h.sesoi && typeof h.sesoi.value === "number" && (
                          <span className="rounded-full border border-teal-600/30 bg-teal-500/10 px-2 py-px font-mono text-[10px] text-teal-800 tabular-nums dark:text-teal-300">
                            SESOI {h.sesoi.value}
                          </span>
                        )}
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-px font-mono text-[10px]",
                            h.rival
                              ? "bg-amber-500/14 text-amber-800 dark:text-amber-300"
                              : "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
                          )}
                        >
                          {h.rival ? "Rival" : "In set"}
                        </span>
                      </div>
                    </div>
                    <p className="text-foreground text-xs leading-snug">{stripInternalIdsFromCopy(h.statement)}</p>
                    {h.refuted_if && (
                      <p className="border-l-2 border-rose-500/50 pl-2 text-[11px] text-muted-foreground leading-snug">
                        <span className="font-medium text-rose-700 dark:text-rose-300">Wrong if:</span>{" "}
                        {stripInternalIdsFromCopy(h.refuted_if)}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* 4B. Other Directions Considered (Handoff schema 1.1.0) */}
          {otherConsideredQuestions.length > 0 && (
            <section
              aria-label="Other directions considered"
              className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                  Other directions considered
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {otherConsideredQuestions.length}
                </span>
              </div>
              <ul className="divide-y divide-border/60">
                {otherConsideredQuestions.map((item) => {
                  const refLabels = summarizeQuestionRefs(item.refs);
                  const cleanWhyNot = item.why_not ? stripInternalIdsFromCopy(item.why_not) : "";
                  return (
                    <li key={item.id} className="flex flex-col gap-1 py-2.5 first:pt-0.5 last:pb-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="font-medium text-foreground/90 leading-snug">{item.text}</p>
                        {item.family && (
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground capitalize">
                            {item.family}
                          </span>
                        )}
                      </div>
                      {cleanWhyNot && (
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          <span className="font-medium text-foreground/75">Why not chosen:</span> {cleanWhyNot}
                        </p>
                      )}
                      {refLabels.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5 font-mono text-[10px]">
                          {refLabels.map((label) => (
                            <span
                              key={label}
                              className="rounded border border-border/70 bg-muted/40 px-1.5 py-px text-muted-foreground"
                            >
                              {label}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* 5. Linked Data Contract & Guardrails */}
          {pinnedData && (
            <section
              aria-label="Linked data contract"
              className="flex flex-col gap-2.5 rounded-xl border border-border/80 bg-card p-3.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                  <Database className="size-3 text-teal-700 dark:text-teal-400" aria-hidden />
                  Inherited data contract
                </span>
                {pinnedData.workspace_id && (
                  <Link
                    href={workspaceUrl(projectId, pinnedData.workspace_id)}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-teal-800 hover:underline dark:text-teal-300"
                  >
                    Data workspace
                    <ArrowRight className="size-3" aria-hidden />
                  </Link>
                )}
              </div>
              {rolesEntries.length > 0 && (
                <div className="flex flex-wrap gap-1 font-mono text-[10.5px]">
                  {rolesEntries.slice(0, 12).map(([col, role]) => (
                    <span
                      key={col}
                      className={cn(
                        "rounded border px-1.5 py-0.5",
                        String(role).toLowerCase() === "outcome" || String(role).toLowerCase() === "target"
                          ? "border-foreground bg-foreground text-background"
                          : "border-border/80 bg-muted/40 text-foreground/85",
                      )}
                    >
                      {col}
                    </span>
                  ))}
                  {rolesEntries.length > 12 && (
                    <span className="px-1 py-0.5 text-muted-foreground">+{rolesEntries.length - 12} more</span>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 6. Carried Limitations */}
          {carriedLimits.length > 0 && (
            <section
              aria-label="Carried limitations"
              className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                  Carried limitations
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{carriedLimits.length}</span>
              </div>
              <ul className="divide-y divide-border/60">
                {visibleLimitations.map((lim) => {
                  const parsed = parseCarriedLimitation(lim.text, lim.source);
                  const isFail = parsed.kind === "fail";
                  return (
                    <li
                      key={lim.text}
                      className="flex flex-col gap-1 py-2.5 text-[11.5px] leading-snug first:pt-0.5 last:pb-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {parsed.stage && <span className="font-semibold text-foreground">{parsed.stage}</span>}
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 font-mono text-[10px]",
                              isFail
                                ? "text-rose-700/90 dark:text-rose-300/90"
                                : "text-amber-700/90 dark:text-amber-300/90",
                            )}
                          >
                            <span
                              aria-hidden
                              className={cn("size-1.5 rounded-full", isFail ? "bg-rose-500/80" : "bg-amber-500/80")}
                            />
                            {isFail ? "Unmet" : parsed.kind === "open" ? "Left open" : "Caveat"}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{parsed.source}</span>
                      </div>
                      <p className="text-foreground/90 leading-relaxed">
                        {renderLimitationHighlights(parsed.headline)}
                      </p>
                    </li>
                  );
                })}
              </ul>
              {carriedLimits.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllLimitations((v) => !v)}
                  className="self-start cursor-pointer font-mono text-[11px] text-muted-foreground hover:text-foreground"
                >
                  {showAllLimitations ? "Show fewer" : `Show all ${carriedLimits.length} limitations`}
                </button>
              )}
            </section>
          )}
        </div>

        {/* 3. Sticky Footer with Step 7 link & Approval Actions */}
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t bg-muted/40 px-6 py-3.5">
          {onSelectPhase ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="gap-1.5 text-muted-foreground hover:text-foreground"
              onClick={() => {
                onOpenChange(false);
                onSelectPhase("handoff");
              }}
            >
              <span>Open Step 7 brief</span>
              <ExternalLink data-icon="inline-end" className="size-3.5" />
            </Button>
          ) : (
            <Button asChild size="sm" variant="ghost" className="gap-1.5 text-muted-foreground hover:text-foreground">
              <Link href={step7Href} onClick={() => onOpenChange(false)}>
                <span>Open Step 7 brief</span>
                <ExternalLink data-icon="inline-end" className="size-3.5" />
              </Link>
            </Button>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            {canWrite && state === "pending" && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5 border-rose-500/35 text-rose-700 hover:bg-rose-500/10 hover:text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
                  onClick={() => {
                    decideHandoff(projectId, selectedEntry.id, "rejected");
                    toast.success("Handoff rejected", {
                      description: "Brief stays in this workspace. You can restore it anytime.",
                    });
                    onOpenChange(false);
                  }}
                >
                  <XCircle data-icon="inline-start" className="size-3.5" />
                  Reject
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    decideHandoff(projectId, selectedEntry.id, "approved");
                    toast.success("Handoff approved", {
                      description: `${workspace.name} brief is cleared for Experiment Design.`,
                    });
                    onOpenChange(false);
                  }}
                >
                  <CheckCircle2 data-icon="inline-start" className="size-3.5" />
                  Approve handoff
                </Button>
              </>
            )}
            {canWrite && state === "rejected" && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => {
                    resetHandoffDecision(projectId, selectedEntry.id);
                    toast.success("Handoff restored to pending review", {
                      description: `${workspace.name} brief is ready for approval again.`,
                    });
                  }}
                >
                  <RotateCcw data-icon="inline-start" className="size-3.5" />
                  Restore
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    decideHandoff(projectId, selectedEntry.id, "approved");
                    toast.success("Handoff approved", {
                      description: `${workspace.name} brief is cleared for Experiment Design.`,
                    });
                    onOpenChange(false);
                  }}
                >
                  <CheckCircle2 data-icon="inline-start" className="size-3.5" />
                  Approve handoff
                </Button>
              </>
            )}
            {canWrite && state === "approved" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => {
                  resetHandoffDecision(projectId, selectedEntry.id);
                  toast.success("Handoff re-opened for review", {
                    description: `${workspace.name} brief is back to waiting for approval.`,
                  });
                }}
              >
                <RotateCcw data-icon="inline-start" className="size-3.5" />
                Re-open for review
              </Button>
            )}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

/** Settings view for HSW matching DSW SettingsView (Project Settings primitives, max-w-5xl). */
export function HswSettingsView({
  projectId,
  workspace,
  progress,
  canvas,
  handoff,
  canWrite,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  progress: QuestionProgressResponse | undefined;
  canvas: QuestionCanvasResponse | undefined;
  handoff?: QuestionHandoffResponse | undefined;
  canWrite: boolean;
}) {
  const inStudio = Boolean(useStudioPanel());
  const [tab, setTab] = useState<"general" | "research" | "agent" | "danger">("general");
  const configQuery = useWorkspaceConfigQuery(projectId, workspace.id, true);
  const pinnedData = progress?.data;
  const intake = canvas?.intake ?? handoff?.intake ?? null;
  const primaryQuestion = (progress?.questions ?? []).find((q) => Boolean(q.chosen || q.chosen_by));
  const heldOutRows = pinnedData?.held_out?.rows ?? null;

  const researchOverrides = (configQuery.data?.settings ?? []).filter(
    (s) => s.set_here && (s.key.startsWith("question.") || s.key.startsWith("literature.")),
  ).length;
  const agentOverrides = (configQuery.data?.settings ?? []).filter(
    (s) => s.set_here && (s.key.startsWith("agent.") || s.key.startsWith("critic.")),
  ).length;

  const navItems: readonly {
    id: "general" | "research" | "agent" | "danger";
    label: string;
    group: "workspace" | "danger";
    count?: number;
  }[] = [
    { id: "general", label: "General", group: "workspace" },
    {
      id: "research",
      label: "Research & literature",
      group: "workspace",
      count: researchOverrides > 0 ? researchOverrides : undefined,
    },
    {
      id: "agent",
      label: "Agent & reviewer",
      group: "workspace",
      count: agentOverrides > 0 ? agentOverrides : undefined,
    },
    { id: "danger", label: "Danger zone", group: "danger" },
  ];

  const activeTitle = navItems.find((item) => item.id === tab)?.label ?? "Settings";
  const readOnlyBadge = !canWrite ? (
    <Badge variant="outline" className="gap-1 text-muted-foreground text-xs">
      <Lock className="size-3" aria-hidden />
      Read-only
    </Badge>
  ) : undefined;

  const renderNavItem = (item: (typeof navItems)[number]) => {
    const active = tab === item.id;
    const danger = item.group === "danger";
    return (
      <button
        key={item.id}
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={() => setTab(item.id)}
        className={cn(
          "flex h-8 w-full shrink-0 cursor-pointer items-center justify-between gap-2 whitespace-nowrap rounded-md px-2.5 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          active && "bg-sidebar-accent font-medium",
          !active && "hover:bg-sidebar-accent/60",
          danger && "text-destructive",
          !danger && active && "text-sidebar-accent-foreground",
          !danger && !active && "text-muted-foreground hover:text-foreground",
        )}
      >
        <span className="truncate">{item.label}</span>
        {item.count !== undefined && (
          <span className="shrink-0 rounded bg-secondary px-1.5 py-px font-mono text-[10px] text-muted-foreground tabular-nums">
            {item.count}
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      className={cn(
        "grid w-full gap-6 pb-8 lg:grid-cols-[12.5rem_minmax(0,1fr)] lg:gap-10",
        inStudio && "mx-auto max-w-5xl",
      )}
    >
      <nav aria-label="Hypothesis workspace settings" className="min-w-0">
        <ul className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:hidden">
          {navItems.map((item) => (
            <li key={item.id} className="shrink-0">
              {renderNavItem(item)}
            </li>
          ))}
        </ul>

        <div className="sticky top-6 hidden flex-col gap-5 lg:flex">
          <div className="flex flex-col gap-0.5">
            <p className="px-2.5 pb-1 font-semibold text-foreground text-xs uppercase tracking-wide">Workspace</p>
            <ul className="flex flex-col gap-0.5">
              {navItems
                .filter((item) => item.group === "workspace")
                .map((item) => (
                  <li key={item.id}>{renderNavItem(item)}</li>
                ))}
            </ul>
          </div>

          <div className="flex flex-col gap-0.5 border-t pt-5">
            <ul className="flex flex-col gap-0.5">
              {navItems
                .filter((item) => item.group === "danger")
                .map((item) => (
                  <li key={item.id}>{renderNavItem(item)}</li>
                ))}
            </ul>
          </div>
        </div>
      </nav>

      <div
        key={tab}
        className="@container/settings fade-in-0 flex min-w-0 animate-in flex-col gap-5 duration-200 motion-reduce:animate-none"
      >
        <SettingsHeading title={activeTitle} action={readOnlyBadge} />

        {tab === "general" && (
          <SettingsGroup>
            <SettingsRow label="Workspace" hint="Display name for this workspace.">
              <div className="flex flex-wrap items-center gap-2 sm:pt-0.5">
                <span className="font-medium text-sm">{workspace.name}</span>
              </div>
            </SettingsRow>
            <SettingsRow label="Linked Data Card" hint="Source data contract and holdout protection.">
              <div className="flex flex-wrap items-center gap-2 sm:pt-1">
                {pinnedData?.workspace_id ? (
                  <Link
                    href={workspaceUrl(projectId, pinnedData.workspace_id)}
                    className="inline-flex items-center gap-1.5 font-medium text-sm text-teal-800 hover:underline dark:text-teal-300"
                  >
                    <Database className="size-3.5" aria-hidden />
                    Open linked Data workspace
                  </Link>
                ) : (
                  <span className="text-muted-foreground text-sm">Not pinned</span>
                )}
                {pinnedData?.readiness && (
                  <Badge variant="secondary" className="h-5 font-mono text-[11px]">
                    {pinnedData.readiness}
                  </Badge>
                )}
                {heldOutRows !== null && heldOutRows > 0 && (
                  <span className="font-mono text-muted-foreground text-xs tabular-nums">
                    {heldOutRows.toLocaleString("en-US")} rows sealed
                  </span>
                )}
              </div>
            </SettingsRow>
            <SettingsRow label="Problem & scope" hint="Initial intake recorded for this research line.">
              <div className="flex flex-col gap-1 sm:pt-1">
                <p className="text-foreground/85 text-sm leading-relaxed">
                  {intake?.problem ? stripInternalIdsFromCopy(intake.problem) : "Not recorded"}
                </p>
                {intake?.scope && (
                  <p className="text-muted-foreground text-xs">{stripInternalIdsFromCopy(intake.scope)}</p>
                )}
              </div>
            </SettingsRow>
            <SettingsRow label="Primary question" hint="Selected research question carried into hypotheses & handoff.">
              <p className="text-muted-foreground text-sm leading-relaxed sm:pt-1">
                {primaryQuestion?.text ? stripInternalIdsFromCopy(primaryQuestion.text) : "Not chosen yet"}
              </p>
            </SettingsRow>
          </SettingsGroup>
        )}

        {tab === "research" && (
          <WorkspaceConfigSettings
            projectId={projectId}
            workspaceId={workspace.id}
            section="research"
            canWrite={canWrite}
          />
        )}

        {tab === "agent" && (
          <WorkspaceConfigSettings
            projectId={projectId}
            workspaceId={workspace.id}
            section="agent"
            canWrite={canWrite}
          />
        )}

        {tab === "danger" && (
          <SettingsGroup className="border-destructive/30">
            <SettingsRow
              inline
              label="Archive workspace"
              hint="Runs and hypothesis records stay readable, while no new runs can start. Archiving is not available yet."
            >
              <Button type="button" variant="outline" size="sm" disabled>
                Archive
              </Button>
            </SettingsRow>
          </SettingsGroup>
        )}
      </div>
    </div>
  );
}

type HswAgentMode = "guided" | "together" | "auto";

const HSW_WIZARD_STEPS = ["Goal & scope", "Review mode", "Plan & start"] as const;

const HSW_MODE_OPTIONS: readonly {
  mode: HswAgentMode;
  label: string;
  detail: string;
  recommended?: boolean;
}[] = [
  {
    mode: "guided",
    label: "Guided",
    detail: "Stops at every stage for your sign-off.",
  },
  {
    mode: "together",
    label: "Together",
    detail: "Stops at primary question selection, hypothesis set approval, and handoff brief.",
    recommended: true,
  },
  {
    mode: "auto",
    label: "Auto",
    detail: "Never stops. Every stage decision stays logged so you can review or branch from it.",
  },
];

const HSW_EXECUTION_PHASES: readonly { key: QuestionPhaseKey; title: string; togetherStop: boolean }[] = [
  { key: "context", title: "Context", togetherStop: false },
  { key: "question", title: "Question", togetherStop: true },
  { key: "literature", title: "Literature", togetherStop: false },
  { key: "synthesis", title: "Synthesis", togetherStop: false },
  { key: "hypothesis", title: "Hypothesis", togetherStop: true },
  { key: "critique", title: "Critique", togetherStop: false },
  { key: "handoff", title: "Handoff", togetherStop: true },
];

function planHswPhases(mode: HswAgentMode) {
  return HSW_EXECUTION_PHASES.map((phase) => ({
    ...phase,
    stop: mode === "guided" ? true : mode === "together" ? phase.togetherStop : false,
  }));
}

/** 3-step New Run dialog aligned with DSW NewRunSheet & NewRunForm. */
export function NewHswRunDialog({
  projectId,
  workspaceId,
  workspaceName,
  progress,
  openRun,
  nextRunNumber,
  open,
  onOpenChange,
  onStarted,
}: {
  projectId: string;
  workspaceId: string;
  workspaceName: string;
  progress: QuestionProgressResponse | undefined;
  openRun: WorkspaceRunRecord | null;
  nextRunNumber: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: () => void;
}) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [mode, setMode] = useState<HswAgentMode>("together");
  const [closeReason, setCloseReason] = useState("Superseded by a new hypothesis run.");
  const [submitting, setSubmitting] = useState(false);

  const move = (to: number) => {
    setDir(to > step ? 1 : -1);
    setStep(to);
  };

  const resetWizard = () => {
    setStep(0);
    setDir(1);
  };

  const handleOpenChange = (isOpen: boolean) => {
    if (submitting) return;
    if (!isOpen) resetWizard();
    onOpenChange(isOpen);
  };

  const derivedTitle = title.trim() || goal.trim().split(/\r?\n/)[0]?.slice(0, 72).trim() || "";

  const pinnedData = progress?.data;
  const unseenRows = pinnedData?.held_out?.rows ?? null;
  const inheritedItems = [
    pinnedData?.domain ? `Domain: ${pinnedData.domain}` : null,
    pinnedData?.readiness ? `${pinnedData.readiness} ceiling` : null,
    unseenRows != null ? `${unseenRows} sealed holdout rows` : null,
    pinnedData?.workspace_id ? "Pinned Data Card active" : null,
  ].filter((v): v is string => Boolean(v));

  const plannedSteps = planHswPhases(mode);
  const stopCount = plannedSteps.filter((s) => s.stop).length;
  const modeLabel = HSW_MODE_OPTIONS.find((o) => o.mode === mode)?.label ?? "Together";
  const nextTag = formatRunTag(nextRunNumber);

  const handleNext = () => {
    if (step === 0) {
      if (!goal.trim() && !title.trim()) {
        toast.warning("Describe what this run should achieve.");
        return;
      }
      if (openRun && !closeReason.trim()) {
        toast.warning("Enter a brief reason for closing the currently open run.");
        return;
      }
    }
    move(step + 1);
  };

  const handleStart = async () => {
    const finalTitle = derivedTitle;
    if (!finalTitle) {
      toast.warning("Describe what this run should achieve.");
      return;
    }
    if (openRun && !closeReason.trim()) {
      toast.warning("Enter a brief reason for closing the currently open run.");
      return;
    }

    setSubmitting(true);
    try {
      if (openRun) {
        await hswApi.finishRun(projectId, workspaceId, openRun.id, {
          status: "stopped",
          reason: closeReason.trim(),
        });
      }
      const res = await hswApi.startRun(projectId, workspaceId, {
        title: finalTitle,
        purpose: goal.trim() || null,
        mode,
      });
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
      toast.success(`Run ${formatRunTag(res.data.number)} started`, { description: finalTitle });
      setTitle("");
      setGoal("");
      resetWizard();
      onOpenChange(false);
      onStarted();
    } catch (error) {
      toast.error(error instanceof ApiError && error.message ? error.message : "Could not start a new run.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        {/* Header + 3-step horizontal wizard stepper (matches DSW NewRunSheet) */}
        <DialogHeader className="gap-1 px-5.5 pt-5">
          <DialogTitle className="text-base">New run</DialogTitle>
          <DialogDescription>
            {workspaceName} · Run {nextTag}
          </DialogDescription>
          <div className="mt-4">
            <ol className="flex gap-3 border-b">
              {HSW_WIZARD_STEPS.map((stepLabel, i) => {
                const clickable = i < step && !submitting;
                const inner = (
                  <>
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border font-mono font-semibold text-[11px] transition-colors",
                        i < step && "border-foreground bg-foreground text-background",
                        i === step && "border-foreground",
                      )}
                    >
                      {i < step ? <Check className="size-3" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className="step-label truncate">{stepLabel}</span>
                    <motion.span
                      className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-foreground"
                      initial={false}
                      animate={{ scaleX: i <= step ? 1 : 0 }}
                      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                    />
                  </>
                );
                return (
                  <li
                    key={stepLabel}
                    className={cn(
                      "relative min-w-0 flex-1 pb-3 text-[13px]",
                      i === step ? "font-medium text-foreground" : "text-muted-foreground",
                      i > step && "max-sm:[&_.step-label]:hidden",
                    )}
                  >
                    {clickable ? (
                      <button
                        type="button"
                        onClick={() => move(i)}
                        className="flex w-full cursor-pointer items-center gap-2 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {inner}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">{inner}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        </DialogHeader>

        {/* Step body */}
        <div className="min-h-[300px] flex-1 overflow-y-auto overflow-x-hidden px-5.5 py-5">
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div
              key={step}
              custom={dir}
              initial={{ opacity: 0, x: dir * 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: dir * -18 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-4.5"
            >
              {step === 0 && (
                <>
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="hsw-run-goal">What should this run achieve?</FieldLabel>
                      <Textarea
                        id="hsw-run-goal"
                        value={goal}
                        rows={3}
                        autoFocus
                        disabled={submitting}
                        onChange={(e) => setGoal(e.target.value)}
                        placeholder="For example: refine affordability hypotheses, re-verify literature quotes, and resolve critique objections before handoff."
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="hsw-run-title">Run title (optional)</FieldLabel>
                      <Input
                        id="hsw-run-title"
                        value={title}
                        maxLength={120}
                        disabled={submitting}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Leave blank to use the first line of your goal"
                      />
                      <FieldDescription>
                        Appears in the run switcher and run history to distinguish iterations.
                      </FieldDescription>
                    </Field>
                  </FieldGroup>

                  {/* Inherited configuration card (matches DSW InheritedConfig) */}
                  <div className="flex gap-3 rounded-xl border border-teal-500/25 bg-teal-500/5 p-3.5">
                    <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-teal-700 dark:text-teal-400" />
                    <div className="flex min-w-0 flex-col gap-0.5 text-xs">
                      <b className="font-medium text-sm">Inherited configuration</b>
                      <p className="text-muted-foreground leading-relaxed">
                        {inheritedItems.join(" · ") ||
                          "Pinned Data Card, holdout seal, and study scope come from this workspace."}{" "}
                        This run cannot change these.
                      </p>
                    </div>
                  </div>

                  {openRun && (
                    <div className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                      <p className="text-amber-900 text-xs leading-relaxed dark:text-amber-200">
                        Run {formatRunTag(openRun.number)} ({openRun.title}) is still open. Starting Run {nextTag} will
                        close it first and preserve its immutable record.
                      </p>
                      <Input
                        aria-label="Reason for closing current run"
                        value={closeReason}
                        onChange={(e) => setCloseReason(e.target.value)}
                        placeholder="Reason for closing the open run…"
                        disabled={submitting}
                        className="h-8 bg-background text-xs"
                      />
                    </div>
                  )}
                </>
              )}

              {step === 1 && (
                <>
                  <Field>
                    <FieldLabel id="hsw-run-mode-label">How often should the agent stop and ask you?</FieldLabel>
                    <RadioGroup
                      aria-labelledby="hsw-run-mode-label"
                      value={mode}
                      onValueChange={(value) => setMode(value as HswAgentMode)}
                      disabled={submitting}
                      className="grid gap-2"
                    >
                      {HSW_MODE_OPTIONS.map((option) => {
                        const optionStops = planHswPhases(option.mode).filter((s) => s.stop).length;
                        return (
                          <label
                            key={option.mode}
                            htmlFor={`hsw-run-mode-${option.mode}`}
                            className={cn(
                              "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                              mode === option.mode && "border-foreground ring-1 ring-foreground",
                            )}
                          >
                            <RadioGroupItem
                              id={`hsw-run-mode-${option.mode}`}
                              value={option.mode}
                              className="row-span-2 mt-0.5"
                            />
                            <span className="flex items-center gap-2 font-semibold text-sm">
                              {option.label}
                              {option.recommended && (
                                <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[11px] text-muted-foreground">
                                  Recommended
                                </span>
                              )}
                              <span className="ml-auto font-mono font-normal text-[11px] text-muted-foreground">
                                {optionStops ? `${optionStops} stop${optionStops > 1 ? "s" : ""}` : "0 stops"}
                              </span>
                            </span>
                            <span className="text-muted-foreground text-xs leading-snug">{option.detail}</span>
                          </label>
                        );
                      })}
                    </RadioGroup>
                  </Field>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                    <span>
                      In <strong className="font-medium text-foreground">{modeLabel}</strong> mode, the agent stops at{" "}
                      <strong className="font-medium text-foreground">{stopCount} of 7 phases</strong>.
                    </span>
                    <span>You can switch modes mid-run.</span>
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border/70 bg-muted/25 px-3.5 py-2.5 text-xs">
                    <span className="text-muted-foreground">
                      Run: <strong className="font-mono font-medium text-foreground">{nextTag}</strong>
                    </span>
                    <span className="text-muted-foreground">
                      Mode: <strong className="font-medium text-foreground">{modeLabel}</strong>
                    </span>
                    <span className="text-muted-foreground">
                      Output: <strong className="font-medium text-foreground">Experiment Design Brief</strong>
                    </span>
                    <p className="w-full pt-0.5 font-medium text-foreground text-sm leading-snug">{derivedTitle}</p>
                    {goal.trim() && goal.trim() !== derivedTitle && (
                      <p className="w-full text-muted-foreground text-xs leading-relaxed">{goal.trim()}</p>
                    )}
                  </div>

                  {openRun && (
                    <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
                      Run {formatRunTag(openRun.number)} will be closed (“{closeReason.trim()}”) right before Run{" "}
                      {nextTag} starts.
                    </p>
                  )}

                  <section aria-label="Run plan" className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-foreground">7-phase execution plan</span>
                      <span className="text-muted-foreground">
                        {stopCount ? `${stopCount} checkpoint${stopCount > 1 ? "s" : ""}` : "Runs straight through"}
                      </span>
                    </div>

                    <ol className="divide-y rounded-xl border bg-card px-3.5">
                      {plannedSteps.map((s, index) => (
                        <li key={s.key} className="flex items-center gap-3 py-2 text-xs">
                          <span className="w-5 font-mono text-[11px] text-muted-foreground tabular-nums">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <span className="min-w-0 flex-1 font-medium text-foreground">{s.title}</span>
                          {s.stop ? (
                            <Badge
                              variant="secondary"
                              className="h-5 bg-amber-500/15 text-[10.5px] text-amber-800 dark:text-amber-300"
                            >
                              <Flag data-icon="inline-start" className="size-3" />
                              Stops for you
                            </Badge>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">Runs on its own</span>
                          )}
                        </li>
                      ))}
                    </ol>
                  </section>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Footer matching DSW NewRunForm */}
        <div className="flex flex-row items-center gap-2.5 border-t bg-muted/40 px-5.5 py-3.5 sm:justify-between">
          {step === 0 ? (
            <Button type="button" variant="outline" disabled={submitting} onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled={submitting} onClick={() => move(step - 1)}>
              Back
            </Button>
          )}
          <span className="ml-auto text-muted-foreground text-xs max-sm:hidden">
            Step {step + 1} of {HSW_WIZARD_STEPS.length}
          </span>
          {step < HSW_WIZARD_STEPS.length - 1 ? (
            <Button type="button" disabled={submitting} onClick={handleNext}>
              Next: {HSW_WIZARD_STEPS[step + 1]}
              <ArrowRight />
            </Button>
          ) : (
            <Button type="button" disabled={submitting} onClick={() => void handleStart()}>
              {submitting ? <Spinner data-icon="inline-start" /> : <Play data-icon="inline-start" />}
              {submitting ? "Starting…" : `Start Run ${nextTag}`}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
