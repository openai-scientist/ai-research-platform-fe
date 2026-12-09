"use client";

import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Lock,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExploreSource, ExploreStep, ExploreThread } from "@/lib/api/services/fetch-explore";

import { AskerAvatar } from "../../workspaces/_components/data-studio/asker-avatar";
import { datasetDetailHref } from "../../workspaces/_components/data-studio/data-studio-errors";
import { planChart } from "./ask-chart-spec";
import { ChartThumb } from "./chart-thumb";
import {
  buildThreadChain,
  type ExploreLoadConfirmation,
  formatSourceDimensions,
  formatSourceUnreadableReason,
  formatStepRailSummary,
  getSourceSealInfo,
  type PendingExploreStep,
  type ResolvedThreadSource,
  summarizeStepTables,
  type ThreadChainItem,
} from "./explore-model";
import { buildRailLayout, PENDING_STEP_ID, pendingStep } from "./rail-model";
import { RailNode } from "./rail-node";

import "../../workspaces/_components/data-studio/rail.css";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";
const DEFAULT_THREAD_TITLE = /^thread\s+\d+$/i;

export interface SessionThreadBlockData {
  thread: ExploreThread;
  /** 1-based display index (`THREAD - 1`, `THREAD - 2`, …). */
  index: number;
  steps: readonly ExploreStep[];
  loading: boolean;
}

/** Live elapsed seconds indicator (`4s`, `1m12s`) adapted from Data Formulator's `DataThread.tsx` `LiveStatus`. */
function LiveElapsed({ active }: { active: boolean }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!active) {
      setSeconds(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setSeconds(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active || seconds <= 0) return null;
  const label = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m${seconds % 60}s`;
  return <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{label}</span>;
}

/** Collapsible WORKSPACE tree adapted from Data Formulator's `DataThread.tsx` WorkspacePanel + `SourceTableShelf.tsx`. */
function WorkspaceTableTree({
  projectId,
  resolvedSources,
  columnsByVersion,
  focusedTableVersionId,
  canAsk,
  busy,
  onOpenTableTab,
  onAddMoreData,
  onRemoveVersion,
}: {
  projectId: string;
  resolvedSources: readonly ResolvedThreadSource[];
  columnsByVersion: ReadonlyMap<string, readonly string[]>;
  focusedTableVersionId: string | null;
  canAsk: boolean;
  busy: boolean;
  onOpenTableTab: (versionId: string) => void;
  onAddMoreData: () => void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [expandedColumnsIds, setExpandedColumnsIds] = useState<Set<string>>(() => new Set());

  const toggleColumns = (versionId: string) => {
    setExpandedColumnsIds((prev) => {
      const next = new Set(prev);
      if (next.has(versionId)) next.delete(versionId);
      else next.add(versionId);
      return next;
    });
  };

  return (
    <section aria-label="Workspace tables" className="flex flex-col pb-3">
      {/* WORKSPACE header row */}
      <div className="flex items-center justify-between gap-2 py-1">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 font-semibold text-[11px] text-muted-foreground uppercase tracking-wider transition-colors hover:bg-muted/60 hover:text-foreground",
            FOCUS,
          )}
        >
          {expanded ? (
            <ChevronDown className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5" aria-hidden="true" />
          )}
          <span>Workspace</span>
          <span className="ml-0.5 font-mono font-normal text-[10.5px] tabular-nums">({resolvedSources.length})</span>
        </button>

        {canAsk && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={onAddMoreData}
            className="h-6 whitespace-nowrap px-1.5 font-medium text-primary text-xs hover:bg-primary/8 hover:text-primary"
          >
            <Plus data-icon="inline-start" />
            Add more data
          </Button>
        )}
      </div>

      {expanded && (
        <div className="mt-1 ml-2 flex flex-col border-border/80 border-l pl-3">
          {resolvedSources.map(({ versionId, source }) => {
            if (!source) {
              return (
                <div
                  key={versionId}
                  className="my-0.5 flex items-center gap-2 rounded-md bg-destructive/8 px-2.5 py-1.5 text-destructive text-xs ring-1 ring-destructive/30"
                >
                  <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate font-mono">Missing version ({versionId})</span>
                </div>
              );
            }

            const active = focusedTableVersionId === versionId;
            const dimensions = formatSourceDimensions(source);
            const sealInfo = getSourceSealInfo(source);
            const columns = columnsByVersion.get(versionId) ?? [];
            const colsOpen = expandedColumnsIds.has(versionId);
            const showUploadLink =
              !source.readable && (source.reason === "DATASET_FILE_MISSING" || source.reason === "PARENT_UNREADABLE");

            return (
              <div key={versionId} className="my-0.5 flex flex-col">
                <div
                  className={cn(
                    "group/ws-row flex items-center gap-1.5 rounded-md px-2 py-1.5 transition-colors",
                    active ? "bg-primary/10 ring-1 ring-primary/35" : "hover:bg-muted/60",
                    (!source.readable || sealInfo.kind === "sealed_several") && "opacity-75",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onOpenTableTab(versionId)}
                    aria-pressed={active}
                    className={cn("flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left", FOCUS)}
                  >
                    <Table2
                      className={cn("size-3.5 shrink-0", active ? "text-primary" : "text-muted-foreground")}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 truncate font-medium text-foreground text-xs" title={source.dataset_name}>
                      {source.dataset_name}
                    </span>
                    <span className="shrink-0 rounded bg-muted px-1 py-px font-mono text-[10px] text-muted-foreground">
                      {source.version_label}
                    </span>
                    {dimensions && (
                      <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                        {dimensions}
                      </span>
                    )}
                  </button>

                  {source.readable && sealInfo.kind === "sealed_one" && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Badge variant="secondary" className="h-4.5 shrink-0 gap-1 px-1.5 font-normal text-[10px]">
                          <Lock className="size-2.5" aria-hidden="true" />
                          {sealInfo.badge}
                        </Badge>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-xs">
                        {sealInfo.explanation}
                      </TooltipContent>
                    </Tooltip>
                  )}

                  {source.readable && sealInfo.kind === "sealed_several" && (
                    <Badge
                      variant="outline"
                      className="h-4.5 shrink-0 gap-1 border-destructive/40 px-1.5 text-[10px] text-destructive"
                    >
                      <Lock className="size-2.5" aria-hidden="true" />
                      {sealInfo.badge}
                    </Badge>
                  )}

                  {!source.readable && (
                    <Badge variant="destructive" className="h-4.5 shrink-0 px-1.5 text-[10px]">
                      Unreadable
                    </Badge>
                  )}

                  {columns.length > 0 && (
                    <button
                      type="button"
                      aria-label={
                        colsOpen ? `Hide columns of ${source.dataset_name}` : `Show columns of ${source.dataset_name}`
                      }
                      aria-expanded={colsOpen}
                      onClick={() => toggleColumns(versionId)}
                      className={cn(
                        "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-background hover:text-foreground",
                        FOCUS,
                      )}
                    >
                      <ChevronRight
                        className={cn("size-3 transition-transform", colsOpen && "rotate-90")}
                        aria-hidden="true"
                      />
                    </button>
                  )}

                  {canAsk && (
                    <button
                      type="button"
                      aria-label={`Remove ${source.dataset_name} from session`}
                      disabled={busy}
                      onClick={() => void onRemoveVersion(source)}
                      className={cn(
                        "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover/ws-row:opacity-100",
                        FOCUS,
                      )}
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>

                {!source.readable && (
                  <div className="flex flex-wrap items-center gap-2 pb-1 pl-7 text-[11px] text-destructive">
                    <span>{formatSourceUnreadableReason(source.reason)}</span>
                    {showUploadLink && (
                      <Link
                        href={datasetDetailHref(projectId, source.dataset_id)}
                        className="inline-flex items-center gap-0.5 font-medium underline underline-offset-2"
                      >
                        Upload again
                        <ArrowUpRight className="size-3" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                )}

                {colsOpen && columns.length > 0 && (
                  <div className="flex flex-wrap gap-1 py-1 pl-7">
                    {columns.map((col) => (
                      <span
                        key={col}
                        className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85 ring-1 ring-border/70"
                      >
                        {col}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {/* Subtle dashed "+ Add more data" button aligned to the bottom of the workspace tree */}
          {canAsk && (
            <button
              type="button"
              disabled={busy}
              onClick={onAddMoreData}
              className={cn(
                "mt-1.5 flex w-fit cursor-pointer items-center gap-1.5 rounded-md border border-border border-dashed px-2.5 py-1 text-muted-foreground text-xs transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary",
                FOCUS,
              )}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Add more data</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** One chart/result thumbnail tile inside a thread's 2–4 column thumbnail grid (adapted from `DataThreadCards.tsx`). */
function StepThumbCard({
  item,
  selected,
  onSelect,
}: {
  item: ThreadChainItem;
  selected: boolean;
  onSelect: () => void;
}) {
  const { step } = item;
  const plan = useMemo(() => planChart(step.chart, step.columns, step.rows), [step.chart, step.columns, step.rows]);
  const tableSummary = summarizeStepTables(step);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`Open result ${item.number}: ${item.title}`}
      className={cn(
        "group/thumb flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg bg-card p-2 text-left ring-1 transition-all hover:ring-primary/50",
        FOCUS,
        selected ? "ring-2 ring-primary" : "ring-border/90",
      )}
    >
      <div className="flex h-20 w-full items-center justify-center overflow-hidden rounded-md bg-muted/25 px-1.5 py-1 text-sky-600 dark:text-sky-400">
        {plan ? (
          <ChartThumb plan={plan} />
        ) : (
          <div className="flex flex-col items-center gap-1 text-muted-foreground">
            <Table2 className="size-5" aria-hidden="true" />
            <span className="font-mono text-[10px]">
              {step.columns.length} {step.columns.length === 1 ? "col" : "cols"}
            </span>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate font-medium text-foreground text-xs" title={item.title}>
            {item.title}
          </span>
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{item.number}</span>
        </div>
        <div className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground">
          <span className="min-w-0 truncate">{formatStepRailSummary(step)}</span>
          {tableSummary.anyExploration && (
            <span className="shrink-0 rounded bg-muted px-1 font-mono text-[9.5px]">exploration</span>
          )}
        </div>
      </div>
    </button>
  );
}

/** One stacked thread block (`THREAD - 1 >` + left vertical guide line + question + thumbnail grid + expandable chain). */
function StackedThreadSection({
  projectId,
  userId,
  data,
  isTargetThread,
  selectedStepId,
  pending,
  canAsk,
  busy,
  hasBrokenSource,
  onTargetThread,
  onSelectStep,
  onRenameThread,
  onDeleteThread,
  onRetryStep,
  onEditStep,
}: {
  projectId: string;
  userId?: string;
  data: SessionThreadBlockData;
  isTargetThread: boolean;
  selectedStepId: string | null;
  pending: PendingExploreStep | null;
  canAsk: boolean;
  busy: boolean;
  hasBrokenSource: boolean;
  onTargetThread: () => void;
  onSelectStep: (step: ExploreStep, threadId: string) => void;
  onRenameThread: (threadId: string, title: string) => Promise<void>;
  onDeleteThread: (threadId: string) => Promise<void>;
  onRetryStep: (step: ExploreStep, threadId: string) => void;
  onEditStep: (step: ExploreStep, threadId: string) => void;
}) {
  const { thread, index, steps, loading } = data;
  const [sectionOpen, setSectionOpen] = useState(true);
  const [chainExpanded, setChainExpanded] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [deleting, setDeleting] = useState(false);

  const chainItems = useMemo(() => buildThreadChain(steps), [steps]);
  const okItems = useMemo(() => chainItems.filter((item) => item.step.status === "ok"), [chainItems]);
  const errorSteps = useMemo(() => steps.filter((step) => step.status === "error"), [steps]);
  const railRows = useMemo(() => {
    const shown = pending ? [...steps, pendingStep(pending.parentId, pending.question, thread.id)] : steps;
    return buildRailLayout(shown, selectedStepId);
  }, [pending, selectedStepId, steps, thread.id]);
  const chainById = useMemo(() => new Map(chainItems.map((item) => [item.step.id, item])), [chainItems]);

  const isHighlighted = isTargetThread || steps.some((step) => step.id === selectedStepId);
  const customTitle =
    thread.title.trim() && !DEFAULT_THREAD_TITLE.test(thread.title.trim()) ? thread.title.trim() : null;
  const leadQuestion = pending?.question ?? steps[0]?.question ?? null;
  const latestTakeaway = [...chainItems].reverse().find((item) => item.takeaway)?.takeaway ?? null;

  const submitRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!renameDraft.trim()) return;
    try {
      await onRenameThread(thread.id, renameDraft.trim());
      setRenaming(false);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message ? error.message : "Could not rename the thread. Please try again.",
      );
    }
  };

  return (
    <section aria-label={`Thread ${index}`} className="flex flex-col py-1.5">
      {/* Thread header: circular dot + THREAD - N > + custom title + right chat/menu buttons */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "ml-1 size-2 shrink-0 rounded-full border-2 bg-background",
              isHighlighted ? "border-primary" : "border-muted-foreground/35",
            )}
          />
          <button
            type="button"
            onClick={() => {
              onTargetThread();
              setSectionOpen((prev) => !prev);
            }}
            aria-expanded={sectionOpen}
            className={cn(
              "inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 text-left transition-colors hover:bg-muted/60",
              FOCUS,
            )}
          >
            <span
              className={cn(
                "shrink-0 font-bold text-[11px] uppercase tracking-wider",
                isHighlighted ? "text-primary" : "text-muted-foreground",
              )}
            >
              {`Thread - ${index}`}
            </span>
            {customTitle && (
              <span className="min-w-0 truncate font-medium text-foreground/80 text-xs">{customTitle}</span>
            )}
            <ChevronRight
              className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", sectionOpen && "rotate-90")}
              aria-hidden="true"
            />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {canAsk && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={isTargetThread ? "secondary" : "ghost"}
                  size="icon-sm"
                  aria-label={`Ask in Thread ${index}`}
                  onClick={onTargetThread}
                  className="size-6 text-muted-foreground hover:text-foreground"
                >
                  <MessageSquarePlus className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">Ask in this thread</TooltipContent>
            </Tooltip>
          )}

          {canAsk && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Thread ${index} options`}
                  disabled={busy}
                  className="size-6 text-muted-foreground hover:text-foreground"
                >
                  <MoreHorizontal className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-40">
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    onSelect={() => {
                      setRenameDraft(thread.title);
                      setRenaming(true);
                    }}
                  >
                    <Pencil />
                    Rename thread
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
                    <Trash2 />
                    Delete thread
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* Body indented behind the thin vertical left guide line */}
      {sectionOpen && (
        <div
          className={cn(
            "mt-1 ml-2 flex flex-col gap-2.5 border-l-2 pt-1 pb-2 pl-3.5 transition-colors",
            isHighlighted ? "border-primary/45" : "border-border/80",
          )}
        >
          {loading && steps.length === 0 && (
            <div role="status" aria-label="Loading thread" className="flex flex-col gap-2">
              <Skeleton className="h-4 w-48 rounded" />
              <div className="grid grid-cols-2 gap-2">
                <Skeleton className="h-28 w-full rounded-lg" />
                <Skeleton className="h-28 w-full rounded-lg" />
              </div>
            </div>
          )}

          {!loading && steps.length === 0 && !pending && (
            <p className="text-muted-foreground text-xs">No questions yet. Type below to ask in this thread.</p>
          )}

          {/* Compact Data Formulator summary: question prompt + 2–4 column chart thumbnail grid */}
          {!chainExpanded && (
            <>
              {leadQuestion && (
                <p className="wrap-break-word text-foreground text-xs leading-relaxed">{leadQuestion}</p>
              )}

              {okItems.length > 0 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {okItems.map((item) => (
                    <StepThumbCard
                      key={item.step.id}
                      item={item}
                      selected={selectedStepId === item.step.id}
                      onSelect={() => onSelectStep(item.step, thread.id)}
                    />
                  ))}
                </div>
              )}

              {latestTakeaway && (
                <p className="line-clamp-2 text-muted-foreground text-xs leading-snug">{latestTakeaway}</p>
              )}

              {errorSteps.map((failedStep) => (
                <div
                  key={failedStep.id}
                  className="flex flex-col gap-1.5 rounded-lg bg-destructive/10 px-2.5 py-2 text-destructive text-xs ring-1 ring-destructive/30"
                >
                  <span>
                    {failedStep.message && failedStep.message.length > 0
                      ? failedStep.message
                      : "The code Data Formulator wrote failed to run."}
                  </span>
                  {canAsk && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={pending !== null || hasBrokenSource}
                        onClick={() => onRetryStep(failedStep, thread.id)}
                        className="h-6 border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        Retry
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={pending !== null || hasBrokenSource}
                        onClick={() => onEditStep(failedStep, thread.id)}
                        className="h-6 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        Edit
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </>
          )}

          {/* Inline running status ("The AI model is busy…") matching Data Formulator's DataThread */}
          {pending && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col gap-1 rounded-lg bg-muted/40 px-2.5 py-2 ring-1 ring-border/70"
            >
              <span className="wrap-break-word text-foreground text-xs">{pending.question}</span>
              <div className="flex items-center gap-2">
                <span className="ds-pulse-dot size-1.5 rounded-full bg-primary" aria-hidden="true" />
                <span className="ds-shimmer font-medium text-xs">The AI model is busy…</span>
                <LiveElapsed active />
              </div>
            </div>
          )}

          {/* Expandable full chain (shows every question, follow-up, and branch elbow) */}
          {steps.length > 1 && (
            <Collapsible open={chainExpanded} onOpenChange={setChainExpanded}>
              <CollapsibleTrigger
                type="button"
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-sm text-[11px] text-muted-foreground transition-colors hover:text-foreground",
                  FOCUS,
                )}
              >
                <ChevronRight
                  className={cn("size-3 transition-transform", chainExpanded && "rotate-90")}
                  aria-hidden="true"
                />
                <span>{chainExpanded ? "Collapse chain" : `Expand (${steps.length} steps)`}</span>
              </CollapsibleTrigger>

              <CollapsibleContent className="mt-2 flex flex-col">
                {railRows.map((row) => {
                  const item = chainById.get(row.step.id);
                  const isPendingRow = row.step.id === PENDING_STEP_ID;
                  const failed = row.step.status === "error";
                  return (
                    <div key={row.step.id} className="flex flex-col">
                      <RailNode
                        lane={row.lane}
                        guides={row.guides}
                        elbow={row.branchStart}
                        line={{ from: row.branchStart ? "mid" : "edge", to: "edge", dark: row.onPath }}
                        icon={<AskerAvatar projectId={projectId} userId={row.step.created_by || userId} />}
                        className="py-1"
                      >
                        <div className="wrap-break-word rounded-md bg-amber-500/10 px-2 py-1 text-foreground text-xs leading-snug dark:bg-amber-400/10">
                          <span>{row.step.question}</span>
                          {row.branchStart && !isPendingRow && (
                            <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">branch</span>
                          )}
                        </div>
                      </RailNode>

                      {!isPendingRow && (
                        <RailNode
                          lane={row.lane}
                          guides={row.guides}
                          line={{ from: "edge", to: row.lineBelow ? "edge" : "mid", dark: row.onPath }}
                          icon={
                            <span
                              className={cn(
                                "grid size-5 place-items-center rounded-full bg-background ring-1",
                                failed
                                  ? "text-destructive ring-destructive/40"
                                  : "text-sky-600 ring-sky-500/40 dark:text-sky-400",
                              )}
                            >
                              {failed ? (
                                <AlertCircle className="size-3" aria-hidden="true" />
                              ) : (
                                <Table2 className="size-3" aria-hidden="true" />
                              )}
                            </span>
                          }
                        >
                          {failed ? (
                            <div className="flex flex-col gap-1.5 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-destructive text-xs ring-1 ring-destructive/30">
                              <span>{row.step.message || "The code Data Formulator wrote failed to run."}</span>
                            </div>
                          ) : (
                            item && (
                              <div className="max-w-60">
                                <StepThumbCard
                                  item={item}
                                  selected={selectedStepId === row.step.id}
                                  onSelect={() => onSelectStep(row.step, thread.id)}
                                />
                              </div>
                            )
                          )}
                        </RailNode>
                      )}
                    </div>
                  );
                })}
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      )}

      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={submitRename} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Rename thread</DialogTitle>
              <DialogDescription>Give this exploration thread a clear name.</DialogDescription>
            </DialogHeader>
            <Input
              value={renameDraft}
              maxLength={200}
              aria-label="Thread name"
              autoComplete="off"
              onChange={(event) => setRenameDraft(event.target.value)}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!renameDraft.trim()}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this thread?"
        description="The thread and all of its steps are removed. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => void onDeleteThread(thread.id)}
      />
    </section>
  );
}

/**
 * Data Formulator-style LEFT pane (~half width on desktop, full width on mobile):
 * - Collapsible `WORKSPACE` tree at top with loaded tables + `+ Add more data`
 * - One-line load confirmations below the tree
 * - Vertically stacked `THREAD - 1`, `THREAD - 2` blocks with thin left vertical guide lines,
 *   question text, 2–4 column chart thumbnail grids, inline running state, and expandable step chains
 * - Floating wide composer centred at the bottom over a soft scroll-fade gradient
 */
export function ExploreLeftPane({
  projectId,
  userId,
  resolvedSources,
  columnsByVersion,
  focusedTableVersionId,
  threads,
  activeThreadId,
  creatingNewThread,
  selectedStepId,
  pending,
  pendingThreadId,
  loadConfirmations,
  canAsk,
  busy,
  hasBrokenSource,
  onOpenTableTab,
  onAddMoreData,
  onRemoveVersion,
  onTargetThread,
  onNewThread,
  onSelectStep,
  onRenameThread,
  onDeleteThread,
  onRetryStep,
  onEditStep,
  composer,
}: {
  projectId: string;
  userId?: string;
  resolvedSources: readonly ResolvedThreadSource[];
  columnsByVersion: ReadonlyMap<string, readonly string[]>;
  focusedTableVersionId: string | null;
  threads: readonly SessionThreadBlockData[];
  activeThreadId: string | null;
  creatingNewThread: boolean;
  selectedStepId: string | null;
  pending: PendingExploreStep | null;
  pendingThreadId: string | null;
  loadConfirmations: readonly ExploreLoadConfirmation[];
  canAsk: boolean;
  busy: boolean;
  hasBrokenSource: boolean;
  onOpenTableTab: (versionId: string) => void;
  onAddMoreData: () => void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
  onTargetThread: (threadId: string) => void;
  onNewThread: () => void;
  onSelectStep: (step: ExploreStep, threadId: string) => void;
  onRenameThread: (threadId: string, title: string) => Promise<void>;
  onDeleteThread: (threadId: string) => Promise<void>;
  onRetryStep: (step: ExploreStep, threadId: string) => void;
  onEditStep: (step: ExploreStep, threadId: string) => void;
  composer: ReactNode;
}) {
  const showPendingDraftThread = Boolean(pending && !pendingThreadId);

  return (
    <TooltipProvider>
      <div className="relative flex min-h-0 w-full flex-1 flex-col bg-background lg:w-[48%] lg:flex-none lg:border-r xl:w-[46%]">
        {/* Scrollable WORKSPACE + stacked THREADS */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-44">
          <div className="mx-auto flex w-full max-w-[640px] flex-col gap-1">
            <WorkspaceTableTree
              projectId={projectId}
              resolvedSources={resolvedSources}
              columnsByVersion={columnsByVersion}
              focusedTableVersionId={focusedTableVersionId}
              canAsk={canAsk}
              busy={busy}
              onOpenTableTab={onOpenTableTab}
              onAddMoreData={onAddMoreData}
              onRemoveVersion={onRemoveVersion}
            />

            {loadConfirmations.length > 0 && (
              <div className="mb-2 flex flex-col gap-1 pl-1">
                {loadConfirmations.map((item) => (
                  <div
                    key={item.id}
                    className="explore-message-enter flex items-center gap-1.5 text-muted-foreground text-xs"
                  >
                    <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span className="truncate">{item.text}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col divide-y divide-border/50">
              {threads.map((item) => {
                const threadPending = pending && pendingThreadId === item.thread.id ? pending : null;
                return (
                  <StackedThreadSection
                    key={item.thread.id}
                    projectId={projectId}
                    userId={userId}
                    data={item}
                    isTargetThread={!creatingNewThread && activeThreadId === item.thread.id}
                    selectedStepId={selectedStepId}
                    pending={threadPending}
                    canAsk={canAsk}
                    busy={busy}
                    hasBrokenSource={hasBrokenSource}
                    onTargetThread={() => onTargetThread(item.thread.id)}
                    onSelectStep={onSelectStep}
                    onRenameThread={onRenameThread}
                    onDeleteThread={onDeleteThread}
                    onRetryStep={onRetryStep}
                    onEditStep={onEditStep}
                  />
                );
              })}

              {/* Pending first question of a brand-new thread before its ID comes back */}
              {showPendingDraftThread && pending && (
                <section aria-label={`Thread ${threads.length + 1}`} className="flex flex-col py-1.5">
                  <div className="flex items-center gap-2">
                    <span className="ml-1 size-2 shrink-0 rounded-full border-2 border-primary bg-background" />
                    <span className="font-bold text-[11px] text-primary uppercase tracking-wider">
                      {`Thread - ${threads.length + 1}`}
                    </span>
                  </div>
                  <div className="mt-1 ml-2 flex flex-col gap-1 border-primary/45 border-l-2 py-2 pl-3.5">
                    <span className="wrap-break-word text-foreground text-xs">{pending.question}</span>
                    <div role="status" aria-live="polite" className="flex items-center gap-2">
                      <span className="ds-pulse-dot size-1.5 rounded-full bg-primary" aria-hidden="true" />
                      <span className="ds-shimmer font-medium text-xs">The AI model is busy…</span>
                      <LiveElapsed active />
                    </div>
                  </div>
                </section>
              )}

              {/* Ready draft thread slot when user clicked New thread */}
              {creatingNewThread && !showPendingDraftThread && (
                <section aria-label={`Thread ${threads.length + 1}`} className="flex flex-col py-1.5">
                  <div className="flex items-center gap-2">
                    <span className="ml-1 size-2 shrink-0 rounded-full border-2 border-primary bg-background" />
                    <span className="font-bold text-[11px] text-primary uppercase tracking-wider">
                      {`Thread - ${threads.length + 1}`}
                    </span>
                    <span className="text-[11px] text-muted-foreground">new</span>
                  </div>
                  <div className="mt-1 ml-2 border-primary/45 border-l-2 py-1.5 pl-3.5 text-muted-foreground text-xs">
                    Ask a question below to start this thread.
                  </div>
                </section>
              )}
            </div>

            {canAsk && !creatingNewThread && threads.length > 0 && (
              <div className="pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={busy || pending !== null}
                  onClick={onNewThread}
                  className="h-7 gap-1.5 whitespace-nowrap px-2 text-muted-foreground text-xs hover:text-foreground"
                >
                  <Plus data-icon="inline-start" />
                  New thread
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Floating centred composer docked at the bottom of the left pane */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-background via-background/95 to-transparent px-4 pt-6 pb-3">
          <div className="pointer-events-auto mx-auto w-full max-w-[600px]">{composer}</div>
        </div>
      </div>
    </TooltipProvider>
  );
}
