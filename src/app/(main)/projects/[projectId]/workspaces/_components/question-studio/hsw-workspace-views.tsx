"use client";

import { useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Flag,
  Lightbulb,
  Lock,
  Play,
  Plus,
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
import { Textarea } from "@/components/ui/textarea";
import { invalidateHswWorkspace } from "@/hooks/use-hsw-workflow";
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
import { ApiError } from "@/types/api";

import { SettingsGroup, SettingsHeading, SettingsRow } from "../../../_components/settings-panel";
import type { StudioStep } from "../studio-steps";
import { workspaceUrl } from "../workspace-links";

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
      className="hidden min-h-0 w-[21rem] shrink-0 flex-col overflow-y-auto border-l bg-background xl:flex"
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

/** Handoffs view for HSW (matches DSW HandoffsView editorial layout). */
export function HswHandoffsView({
  workspace,
  handoff,
  progress,
  openRun,
  onOpenHandoffStep,
}: {
  workspace: ProjectWorkspace;
  handoff: QuestionHandoffResponse | undefined;
  progress: QuestionProgressResponse | undefined;
  openRun: WorkspaceRunRecord | null;
  onOpenHandoffStep: () => void;
}) {
  const handed = Boolean(handoff?.handed);
  const question = handoff?.question ?? (progress?.questions ?? []).find((q) => Boolean(q.chosen || q.chosen_by));
  const hypotheses = handoff?.hypotheses ?? progress?.hypotheses ?? [];
  const hasBrief = Boolean(question && hypotheses.length > 0);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <section aria-label="Handoffs overview" className="flex flex-col gap-1.5 border-b border-border/70 pb-5">
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <span className="font-sans font-medium uppercase tracking-wider">Research transfer</span>
          <span aria-hidden>·</span>
          <span className="text-foreground/80">{workspace.name}</span>
          <Badge
            variant="outline"
            className="ml-0.5 h-4.5 border-border bg-secondary/75 px-1.5 font-mono font-normal text-[10px] tabular-nums"
          >
            {handed ? "1 published" : "0 published"}
          </Badge>
        </div>
        <h2 className="font-heading font-semibold text-2xl text-foreground tracking-tight">Handoffs</h2>
        <p className="text-muted-foreground text-[13px] leading-relaxed">
          Verified research question, falsifiable hypotheses, and methodological constraints packaged for Experiment
          Design.
        </p>
      </section>

      {!handed && !hasBrief ? (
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
              Complete Step 7 (Handoff) to assemble and publish the verified research question and hypotheses for
              Experiment Design.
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
        <section aria-label="Experiment Design brief" className="overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="flex min-w-0 flex-1 items-center gap-3.5">
              <span
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-lg border",
                  handed
                    ? "border-teal-700/25 bg-teal-500/10 text-teal-700 dark:border-teal-400/30 dark:text-teal-300"
                    : "border-amber-600/25 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:text-amber-300",
                )}
              >
                <Send aria-hidden className="size-4" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground text-sm">
                  <span>Experiment Design brief</span>
                  <ArrowRight aria-hidden className="size-3.5 text-muted-foreground" />
                  <span>Experiment Design</span>
                </div>
                <span className="truncate text-muted-foreground text-xs">
                  {openRun ? `Run ${formatRunTag(openRun.number)} · ` : ""}
                  {hypotheses.length} {hypotheses.length === 1 ? "hypothesis" : "hypotheses"}
                  {question ? ` · ${question.text}` : ""}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <Badge
                variant="outline"
                className={cn(
                  "h-6 gap-1.5 px-2 font-medium text-[11px]",
                  handed
                    ? "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                    : "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
                )}
              >
                {handed ? (
                  <CheckCircle2 className="size-3" aria-hidden />
                ) : handoff?.ready_for_design === false ? (
                  <XCircle className="size-3" aria-hidden />
                ) : (
                  <Clock className="size-3" aria-hidden />
                )}
                {handed ? "Published" : "Draft ready for review"}
              </Badge>
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-7 gap-1 text-xs"
                onClick={onOpenHandoffStep}
              >
                Open brief
                <ArrowRight className="size-3" aria-hidden />
              </Button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

function CopyWorkspaceId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-1 sm:pt-0.5">
      <code className="min-w-0 truncate font-mono text-muted-foreground text-sm">{value}</code>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="shrink-0 text-muted-foreground"
        aria-label={copied ? "Workspace ID copied" : "Copy workspace ID"}
        onClick={() =>
          navigator.clipboard.writeText(value).then(
            () => {
              setCopied(true);
              toast.success("Workspace ID copied.");
              window.setTimeout(() => setCopied(false), 1500);
            },
            () => toast.error("Could not copy to the clipboard."),
          )
        }
      >
        {copied ? <Check className="text-emerald-600" /> : <Copy />}
      </Button>
    </div>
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
  const [tab, setTab] = useState<"general" | "danger">("general");
  const pinnedData = progress?.data;
  const intake = canvas?.intake ?? handoff?.intake ?? null;
  const primaryQuestion = (progress?.questions ?? []).find((q) => Boolean(q.chosen || q.chosen_by));
  const heldOutRows = pinnedData?.held_out?.rows ?? null;

  return (
    <div className="@container/settings mx-auto flex w-full max-w-5xl flex-col gap-5 pb-8">
      <div className="flex flex-col gap-3">
        <SettingsHeading
          title="Settings"
          action={
            !canWrite ? (
              <Badge variant="outline" className="gap-1 text-muted-foreground text-xs">
                <Lock className="size-3" aria-hidden />
                Read-only
              </Badge>
            ) : undefined
          }
        />

        <div role="tablist" aria-label="Hypothesis workspace settings" className="flex items-center gap-1 border-b">
          {(
            [
              { id: "general", label: "General" },
              { id: "danger", label: "Danger zone" },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={cn(
                  "relative -mb-px inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-0 border-b-2 px-3 py-2 font-medium text-xs outline-none transition-colors focus-visible:rounded-t-sm focus-visible:ring-2 focus-visible:ring-ring/40 sm:text-[13px]",
                  active
                    ? "border-b-foreground text-foreground"
                    : "border-b-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === "general" && (
        <SettingsGroup>
          <SettingsRow label="Workspace" hint="Name & identifier for API and audit logs.">
            <div className="flex flex-wrap items-center justify-between gap-2 sm:pt-0.5">
              <span className="font-medium text-sm">{workspace.name}</span>
              <CopyWorkspaceId value={workspace.id} />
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
              <p className="text-foreground/85 text-sm leading-relaxed">{intake?.problem ?? "Not recorded"}</p>
              {intake?.scope && <p className="text-muted-foreground text-xs">{intake.scope}</p>}
            </div>
          </SettingsRow>
          <SettingsRow label="Primary question" hint="Selected research question carried into hypotheses & handoff.">
            <p className="text-muted-foreground text-sm leading-relaxed sm:pt-1">
              {primaryQuestion?.text || "Not chosen yet"}
            </p>
          </SettingsRow>
        </SettingsGroup>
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
