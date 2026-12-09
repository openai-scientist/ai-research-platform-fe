"use client";

import { type FormEvent, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  AlertCircle,
  BarChart3,
  Check,
  ChevronDown,
  Database,
  Info,
  MoreHorizontal,
  Pencil,
  Plus,
  Table2,
  Trash2,
  User,
} from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import type { WorkspaceDatasetInfo } from "@/hooks/use-data-studio";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import type { DataStep, DataThread } from "@/lib/api/services/fetch-data-threads";

import { datasetDetailHref, datasetsListHref } from "./data-studio-errors";
import {
  buildThreadChain,
  formatColumnTypeMark,
  formatStepRailSummary,
  type StudioPhase,
  type ThreadChainItem,
} from "./studio-model";

export interface PendingStep {
  parentId: string | null;
  question: string;
}

export interface SourcePopoverInfo {
  projectId: string;
  datasetInfo: WorkspaceDatasetInfo | undefined;
  datasetLoading: boolean;
  columns: readonly SchemaColumn[];
  columnsLoading: boolean;
  outcome: string | null;
  broken: boolean;
}

const count = new Intl.NumberFormat("en-US");

function SourceInfoPopover({
  phase,
  checkProgressLabel,
  info,
  canWrite,
  onOpenAddData,
}: {
  phase: StudioPhase;
  checkProgressLabel: string;
  info: SourcePopoverInfo;
  canWrite: boolean;
  onOpenAddData: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { projectId, datasetInfo, datasetLoading, columns, columnsLoading, outcome, broken } = info;
  const datasetName = datasetInfo?.datasetName ?? datasetInfo?.filename ?? "Workspace dataset";
  const versionTag =
    datasetInfo?.versionNumber !== null && datasetInfo?.versionNumber !== undefined
      ? `v${datasetInfo.versionNumber}`
      : null;
  const colCount = columns.length || datasetInfo?.columns || null;
  const uploadHref = datasetInfo?.datasetId
    ? datasetDetailHref(projectId, datasetInfo.datasetId)
    : datasetsListHref(projectId);

  const metaParts: string[] = [];
  if (datasetInfo?.rows !== null && datasetInfo?.rows !== undefined) {
    metaParts.push(`${count.format(datasetInfo.rows)} rows`);
  }
  if (colCount !== null) {
    metaParts.push(`${count.format(colCount)} columns`);
  }

  let checkBadgeTone = "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  let checkBadgeText = "Checks passed";
  if (broken) {
    checkBadgeTone = "bg-destructive/15 text-destructive";
    checkBadgeText = "File missing";
  } else if (phase === "checking") {
    checkBadgeTone = "bg-sky-500/12 text-sky-700 dark:text-sky-300";
    checkBadgeText = checkProgressLabel;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Dataset details and columns"
          title="Dataset details and columns"
          className="size-7.5 shrink-0 text-muted-foreground hover:text-foreground"
        >
          <Info className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-3 p-3.5 sm:w-96">
        <div
          className={cn(
            "flex flex-col gap-2 rounded-lg p-2.5 ring-1",
            broken ? "bg-destructive/10 ring-destructive/40" : "bg-muted/35 ring-border",
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Database className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            {datasetLoading ? (
              <Skeleton className="h-4 w-32" />
            ) : (
              <b className="min-w-0 flex-1 truncate font-semibold text-foreground text-xs" title={datasetName}>
                {datasetName}
              </b>
            )}
            {versionTag && <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{versionTag}</span>}
          </div>

          {metaParts.length > 0 && <span className="text-muted-foreground text-xs">{metaParts.join(" · ")}</span>}

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn("inline-flex h-5.5 items-center rounded-full px-2 font-medium text-[11px]", checkBadgeTone)}
            >
              {checkBadgeText}
            </span>

            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenAddData();
                }}
                className="text-sky-700 text-xs underline underline-offset-2 transition-colors hover:text-sky-900 dark:text-sky-400 dark:hover:text-sky-300"
              >
                Change data
              </button>
            )}
          </div>

          {broken && (
            <div className="flex flex-col gap-2 pt-0.5">
              <span className="text-destructive text-xs leading-relaxed">
                The file of this version is no longer in storage.
              </span>
              <Button asChild size="xs" variant="destructive" className="w-fit">
                <Link href={uploadHref} onClick={() => setOpen(false)}>
                  Upload again
                </Link>
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <p className="flex items-center justify-between font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
            <span>Columns</span>
            <span className="font-medium font-mono normal-case tracking-normal">
              {colCount !== null ? count.format(colCount) : "—"}
            </span>
          </p>

          {columnsLoading && (
            <div className="flex flex-col gap-1.5" role="status" aria-label="Loading columns">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          )}

          {!columnsLoading && columns.length === 0 && (
            <p className="text-muted-foreground text-xs">
              {phase === "checking" ? "Checking columns…" : "No column schema available for this version."}
            </p>
          )}

          {!columnsLoading && columns.length > 0 && (
            <ul className="flex max-h-56 flex-col overflow-y-auto pr-1">
              {columns.map((column) => {
                const isOutcome = outcome !== null && column.name === outcome;
                return (
                  <li key={column.name} className="flex min-w-0 items-center gap-2 py-1 text-xs" title={column.name}>
                    <span className="w-8 shrink-0 font-mono text-[10px] text-muted-foreground">
                      {formatColumnTypeMark(column.type)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-foreground">{column.name}</span>
                    {isOutcome && (
                      <span className="inline-flex h-4.5 shrink-0 items-center rounded-full bg-amber-500/15 px-1.5 font-medium text-[10px] text-amber-800 dark:text-amber-300">
                        outcome
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <p className="pt-1 text-[11px] text-muted-foreground leading-relaxed">
            Raw rows are never shown in this studio.
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const QUESTION_CARD = "wrap-break-word rounded-md bg-muted/50 px-2 py-1 text-foreground text-xs leading-snug";

function UserNode() {
  return (
    <span className="relative z-10 grid size-5.5 place-items-center rounded-full bg-background text-muted-foreground ring-1 ring-border">
      <User className="size-3" aria-hidden="true" />
    </span>
  );
}

function PendingRailItem({ question, depth }: { question: string; depth: number }) {
  const indent = Math.min(depth, 3) * 16;
  return (
    <div
      className="relative flex flex-col gap-1.5"
      style={indent > 0 ? { marginLeft: `${indent}px` } : undefined}
      role="status"
      aria-live="polite"
    >
      <div className="relative grid grid-cols-[22px_minmax(0,1fr)] items-start gap-2">
        <UserNode />
        <div className={QUESTION_CARD}>{question}</div>
      </div>
      <div className="grid grid-cols-[22px_minmax(0,1fr)] items-center gap-2">
        <span className="relative z-10 grid size-5.5 place-items-center rounded-md bg-sky-500/15 text-sky-700 dark:text-sky-300">
          <Spinner className="size-3" />
        </span>
        <span className="text-sky-700 text-xs dark:text-sky-300">Writing Python code…</span>
      </div>
    </div>
  );
}

function RailStepItem({
  item,
  selected,
  canWrite,
  running,
  onSelect,
  onRetry,
}: {
  item: ThreadChainItem;
  selected: boolean;
  canWrite: boolean;
  running: boolean;
  onSelect: () => void;
  onRetry: (step: DataStep) => void;
}) {
  const { step } = item;
  const indent = Math.min(item.depth, 3) * 16;
  const summary = formatStepRailSummary(step);
  const isExplore = step.with_outcome || step.part === "exploration";
  const ResultIcon = step.chart ? BarChart3 : Table2;

  return (
    <div className="relative flex flex-col gap-1.5" style={indent > 0 ? { marginLeft: `${indent}px` } : undefined}>
      <div className="relative grid grid-cols-[22px_minmax(0,1fr)] items-start gap-2">
        <UserNode />
        <div className={QUESTION_CARD}>
          <span>{step.question}</span>
          {item.isBranch && (
            <span className="ml-1.5 inline-flex items-center rounded bg-background px-1.5 py-px font-mono text-[10px] text-muted-foreground ring-1 ring-border">
              branch
            </span>
          )}
        </div>
      </div>

      {item.narration && (
        <div className="grid grid-cols-[22px_minmax(0,1fr)] gap-2">
          <span aria-hidden="true" />
          <p className="text-muted-foreground text-xs leading-snug">{item.narration}</p>
        </div>
      )}

      {step.status === "error" ? (
        <div className="grid grid-cols-[22px_minmax(0,1fr)] items-start gap-2">
          <span className="relative z-10 grid size-5.5 place-items-center rounded-md bg-destructive/15 text-destructive">
            <AlertCircle className="size-3.5" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-destructive text-xs leading-relaxed">
            <span>
              {step.message && step.message.length > 0 ? step.message : "The code Data Formulator wrote failed to run."}
            </span>
            {canWrite && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={running}
                onClick={() => onRetry(step)}
                className="w-fit border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                Retry
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[22px_minmax(0,1fr)] items-start gap-2">
            <span className="relative z-10 grid size-5.5 place-items-center rounded-md bg-background text-foreground/80 ring-1 ring-border">
              <ResultIcon className="size-3" aria-hidden="true" />
            </span>
            <button
              type="button"
              onClick={onSelect}
              aria-pressed={selected}
              className={cn(
                "flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2 py-1 text-left ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                selected ? "bg-sky-500/8 ring-sky-500/40" : "bg-card ring-border hover:bg-muted/50",
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate font-medium text-xs">
                  {item.titleIsQuestion ? "Answer" : item.title}
                </span>
                {isExplore && (
                  <span className="shrink-0 rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
                    exploration
                  </span>
                )}
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{item.number}</span>
              </span>
              <span className="flex min-w-0 items-center justify-between gap-2">
                <span className="truncate text-[11px] text-muted-foreground">{summary}</span>
                {item.miniBars.length > 0 && (
                  <span aria-hidden="true" className="flex h-6 w-14 shrink-0 items-end gap-px">
                    {item.miniBars.map((bar, idx) => (
                      <span
                        // biome-ignore lint/suspicious/noArrayIndexKey: mini preview bars are purely positional
                        key={`${bar.label}-${idx}`}
                        className="max-w-2 flex-1 rounded-t-xs bg-sky-500/80"
                        style={{ height: `${bar.heightPct}%` }}
                      />
                    ))}
                  </span>
                )}
              </span>
            </button>
          </div>

          {item.takeaway && (
            <div className="grid grid-cols-[22px_minmax(0,1fr)] gap-2">
              <span aria-hidden="true" />
              <p className="text-foreground/80 text-xs leading-snug">{item.takeaway}</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Right-side Data Formulator thread rail: thread switcher + new thread at top, vertical connector
 * starting from the dataset source node (with a separate info Popover trigger), chronological and
 * branched question-result chain, follow-ups box, and pinned composer at the bottom.
 */
export function ThreadRail({
  phase,
  datasetLabel,
  readLabel,
  checkProgressLabel,
  sourceInfo,
  threads,
  threadId,
  steps,
  loading,
  canWrite,
  selectedStepId,
  pending,
  busy,
  onOpenAddData,
  onSelectSource,
  onSelectThread,
  onNewThread,
  onRenameThread,
  onDeleteThread,
  onSelectStep,
  onRetryStep,
  composer,
}: {
  phase: StudioPhase;
  datasetLabel: string;
  readLabel: string;
  checkProgressLabel: string;
  sourceInfo: SourcePopoverInfo;
  threads: DataThread[];
  threadId: string | null;
  steps: DataStep[];
  loading: boolean;
  canWrite: boolean;
  selectedStepId: string | null;
  pending: PendingStep | null;
  busy: boolean;
  onOpenAddData: () => void;
  onSelectSource: () => void;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onRenameThread: (id: string, title: string) => Promise<void>;
  onDeleteThread: (id: string) => Promise<void>;
  onSelectStep: (step: DataStep) => void;
  onRetryStep: (step: DataStep) => void;
  composer: React.ReactNode;
}) {
  const current = threads.find((thread) => thread.id === threadId);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const chain = buildThreadChain(steps);
  const stepCount = steps.length;
  const pendingParentDepth = pending?.parentId
    ? (chain.find((item) => item.step.id === pending.parentId)?.depth ?? -1) + 1
    : 0;

  let emptyRailText = "No questions yet. Ask below or pick a suggestion.";
  if (phase === "empty") emptyRailText = "Add data to start a thread.";
  else if (phase === "checking") emptyRailText = "Your questions will appear here.";

  const submitRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!current || !title.trim()) return;
    setRenameError(null);
    try {
      await onRenameThread(current.id, title.trim());
      setRenaming(false);
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : "Could not rename thread. Please try again.");
    }
  };

  return (
    <section
      aria-label="Thread"
      className="flex min-h-[24rem] w-full shrink-0 flex-col border-t bg-background lg:min-h-0 lg:w-[24.5rem] lg:border-t-0 lg:border-l xl:w-[26rem]"
    >
      <div className="flex shrink-0 items-center gap-1.5 border-b px-3 py-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-7 min-w-0 flex-1 justify-between px-2.5 text-xs"
              disabled={threads.length === 0 && phase === "empty"}
            >
              <span className="min-w-0 truncate">
                <span className="font-medium text-foreground">{current?.title ?? "Thread 1"}</span>
                <span className="font-normal text-muted-foreground">
                  {` · ${stepCount} ${stepCount === 1 ? "question" : "questions"}`}
                </span>
              </span>
              <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-60">
            <DropdownMenuGroup>
              {threads.length === 0 ? (
                <DropdownMenuItem disabled>No threads yet</DropdownMenuItem>
              ) : (
                threads.map((thread) => {
                  const active = thread.id === current?.id;
                  return (
                    <DropdownMenuItem key={thread.id} onSelect={() => onSelectThread(thread.id)}>
                      <Check className={cn("shrink-0", active ? "opacity-100" : "opacity-0")} />
                      <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                      <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                        {thread.step_count} {thread.step_count === 1 ? "q" : "qs"}
                      </span>
                    </DropdownMenuItem>
                  );
                })
              )}
            </DropdownMenuGroup>
            {canWrite && current && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    onSelect={() => {
                      setTitle(current.title);
                      setRenameError(null);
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
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {canWrite && (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="New thread"
            title="New thread"
            disabled={busy || phase !== "ready"}
            onClick={onNewThread}
            className="size-7 shrink-0"
          >
            <Plus />
          </Button>
        )}

        {canWrite && current && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Thread options"
                title="Thread options"
                disabled={busy}
                className="size-7 shrink-0"
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuGroup>
                <DropdownMenuItem
                  onSelect={() => {
                    setTitle(current.title);
                    setRenameError(null);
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

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-2">
        <div className="relative flex flex-col gap-3">
          <span aria-hidden="true" className="absolute top-3 bottom-2 left-[10.5px] w-px bg-border" />

          {/* Source node */}
          <div className="relative grid grid-cols-[22px_minmax(0,1fr)] items-center gap-2">
            <span className="relative z-10 grid size-5.5 place-items-center rounded-md bg-background text-foreground/80 ring-1 ring-border">
              <Database className="size-3" aria-hidden="true" />
            </span>

            {phase === "empty" &&
              (canWrite ? (
                <button
                  type="button"
                  onClick={onOpenAddData}
                  className="flex w-full items-center gap-2 rounded-md border border-border border-dashed bg-background px-2.5 py-1.5 font-medium text-foreground text-xs transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Add data</span>
                </button>
              ) : (
                <div className="flex w-full items-center gap-2 rounded-md border border-border border-dashed px-2.5 py-1.5 text-muted-foreground text-xs">
                  No data yet
                </div>
              ))}

            {phase === "checking" && (
              <div className="flex min-w-0 items-center gap-1">
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 font-medium text-foreground text-xs">
                  <Spinner className="size-3.5 shrink-0 text-sky-700 dark:text-sky-300" />
                  <span className="min-w-0 flex-1 truncate">{datasetLabel}</span>
                  <span className="shrink-0 font-normal text-[11px] text-sky-700 dark:text-sky-300">
                    {checkProgressLabel}
                  </span>
                </div>
                <SourceInfoPopover
                  phase={phase}
                  checkProgressLabel={checkProgressLabel}
                  info={sourceInfo}
                  canWrite={canWrite}
                  onOpenAddData={onOpenAddData}
                />
              </div>
            )}

            {phase === "ready" && (
              <div className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  onClick={onSelectSource}
                  aria-pressed={selectedStepId === null}
                  title={datasetLabel}
                  className={cn(
                    "flex min-w-0 flex-1 flex-col rounded-md px-2 py-1 text-left ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                    selectedStepId === null ? "bg-sky-500/8 ring-sky-500/40" : "bg-card ring-border hover:bg-muted/50",
                  )}
                >
                  <span className="truncate font-medium text-foreground text-xs">{datasetLabel}</span>
                  <span className="truncate text-[11px] text-muted-foreground">{readLabel}</span>
                </button>
                <SourceInfoPopover
                  phase={phase}
                  checkProgressLabel={checkProgressLabel}
                  info={sourceInfo}
                  canWrite={canWrite}
                  onOpenAddData={onOpenAddData}
                />
              </div>
            )}
          </div>

          {loading && phase === "ready" && (
            <div role="status" className="ml-7.5 flex flex-col gap-2" aria-label="Loading thread">
              <Skeleton className="h-10 w-full rounded-md" />
              <Skeleton className="h-12 w-full rounded-md" />
            </div>
          )}

          {!loading && chain.length === 0 && !pending && (
            <div className="ml-7.5 rounded-lg bg-muted/60 px-3 py-2.5 text-muted-foreground text-xs leading-relaxed">
              {emptyRailText}
            </div>
          )}

          {!loading &&
            chain.map((item) => (
              <div key={item.step.id} className="flex flex-col gap-3">
                <RailStepItem
                  item={item}
                  selected={selectedStepId === item.step.id}
                  canWrite={canWrite}
                  running={pending !== null}
                  onSelect={() => onSelectStep(item.step)}
                  onRetry={onRetryStep}
                />
                {pending && pending.parentId === item.step.id && (
                  <PendingRailItem question={pending.question} depth={item.depth + 1} />
                )}
              </div>
            ))}

          {pending && pending.parentId === null && (
            <PendingRailItem question={pending.question} depth={pendingParentDepth} />
          )}
        </div>
      </div>

      <div className="shrink-0 pt-1">{composer}</div>

      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={submitRename} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Rename thread</DialogTitle>
              <DialogDescription>Give this exploration thread a clear name.</DialogDescription>
            </DialogHeader>
            <Input
              value={title}
              maxLength={200}
              aria-label="Thread name"
              aria-invalid={Boolean(renameError) || undefined}
              autoComplete="off"
              onChange={(event) => {
                setTitle(event.target.value);
                setRenameError(null);
              }}
            />
            {renameError && (
              <p role="alert" className="text-destructive text-xs">
                {renameError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!title.trim()}>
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
        onConfirm={() => current && void onDeleteThread(current.id)}
      />
    </section>
  );
}
