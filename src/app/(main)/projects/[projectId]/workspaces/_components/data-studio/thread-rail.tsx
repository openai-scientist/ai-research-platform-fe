"use client";

import { type FormEvent, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Database,
  MoreHorizontal,
  Pencil,
  Plus,
  SquarePen,
  Table2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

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
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { DataStep, DataThread } from "@/lib/api/services/fetch-data-threads";

import { planChart } from "./ask-chart-spec";
import { AskerAvatar } from "./asker-avatar";
import { ChartThumb } from "./chart-thumb";
import {
  buildRailLayout,
  PENDING_STEP_ID,
  pendingStep,
  questionCountLabel,
  type RailRow,
  threadLabel,
  threadMeta,
} from "./rail-model";
import { RailNode } from "./rail-node";
import { SourceInfoPopover, type SourcePopoverInfo } from "./source-info-popover";
import { buildThreadChain, formatStepRailSummary, type StudioPhase, type ThreadChainItem } from "./studio-model";
import { WorkingNode } from "./working-node";

import "./rail.css";

export type { SourcePopoverInfo };

export interface PendingStep {
  parentId: string | null;
  question: string;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

/** Question rows: a compact warm tint, not a card. */
const QUESTION_ROW =
  "wrap-break-word rounded-md bg-amber-500/10 px-2 py-1 text-[13px] text-foreground leading-snug dark:bg-amber-400/10";

function IconDot({ children, tone }: { children: ReactNode; tone?: "result" | "error" | "working" }) {
  return (
    <span
      className={cn(
        "grid size-5 place-items-center rounded-full bg-background ring-1",
        tone === "result" && "text-sky-600 ring-sky-500/40 dark:text-sky-400",
        tone === "error" && "text-destructive ring-destructive/40",
        tone === "working" && "text-sky-600 ring-sky-500/40 dark:text-sky-400",
        !tone && "text-muted-foreground ring-border",
      )}
    >
      {children}
    </span>
  );
}

function BranchTag() {
  return <span className="ml-1.5 align-middle font-mono text-[10px] text-muted-foreground">branch</span>;
}

function ResultNodeBody({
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
  const exploration = step.with_outcome || step.part === "exploration";

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Open result ${item.number}: ${item.title}`}
        className={cn(
          "flex w-full min-w-0 items-center gap-2.5 rounded-lg p-1.5 text-left ring-1 transition-colors",
          FOCUS,
          selected
            ? "bg-sky-500/15 ring-sky-500/50 dark:bg-sky-400/15"
            : "bg-sky-500/6 ring-sky-500/15 hover:bg-sky-500/10 dark:bg-sky-400/6 dark:hover:bg-sky-400/10",
        )}
      >
        <span className="grid h-12 w-16 shrink-0 place-items-center rounded-md bg-background/70 text-sky-600 dark:text-sky-400">
          {plan ? <ChartThumb plan={plan} /> : <Table2 className="size-5 text-muted-foreground" aria-hidden="true" />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-start gap-2">
            <span className="min-w-0 flex-1 truncate font-medium text-[13px] text-foreground" title={item.title}>
              {item.title}
            </span>
            <span className="shrink-0 pt-px font-mono text-[10px] text-muted-foreground">{item.number}</span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
            <span className="truncate">{formatStepRailSummary(step)}</span>
            {exploration && (
              <span className="shrink-0 rounded bg-background/80 px-1 font-mono text-[10px] ring-1 ring-border">
                exploration
              </span>
            )}
          </span>
        </span>
      </button>
      {item.takeaway && (
        <Tooltip>
          <TooltipTrigger asChild>
            <p className="truncate px-0.5 text-foreground/80 text-xs leading-snug">{item.takeaway}</p>
          </TooltipTrigger>
          <TooltipContent side="left" align="start" className="max-w-72">
            {item.takeaway}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

function ErrorNodeBody({
  step,
  canWrite,
  disabled,
  onRetry,
  onEdit,
}: {
  step: DataStep;
  canWrite: boolean;
  disabled: boolean;
  onRetry: (step: DataStep) => void;
  onEdit?: (step: DataStep) => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-destructive text-xs leading-relaxed ring-1 ring-destructive/30">
      <span>
        {step.message && step.message.length > 0 ? step.message : "The code Data Formulator wrote failed to run."}
      </span>
      {canWrite && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={disabled}
            onClick={() => onRetry(step)}
            className="w-fit border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            Retry
          </Button>
          {onEdit && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={disabled}
              onClick={() => onEdit(step)}
              className="w-fit text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              Edit
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function StepNodes({
  row,
  item,
  selected,
  canWrite,
  actionDisabled,
  projectId,
  userId,
  onSelect,
  onRetry,
  onEdit,
}: {
  projectId: string;
  /** The signed-in member: the asker of the running question, which has no author yet. */
  userId?: string;
  row: RailRow;
  item: ThreadChainItem | undefined;
  selected: boolean;
  canWrite: boolean;
  actionDisabled: boolean;
  onSelect: (step: DataStep) => void;
  onRetry: (step: DataStep) => void;
  onEdit?: (step: DataStep) => void;
}) {
  const { step } = row;
  const pending = step.id === PENDING_STEP_ID;
  const dark = row.onPath;
  const failed = step.status === "error";

  let body: ReactNode = null;
  if (pending) {
    body = <WorkingNode />;
  } else if (failed) {
    body = (
      <ErrorNodeBody step={step} canWrite={canWrite} disabled={actionDisabled} onRetry={onRetry} onEdit={onEdit} />
    );
  } else if (item) {
    body = <ResultNodeBody item={item} selected={selected} onSelect={() => onSelect(step)} />;
  }

  let resultIcon = <Table2 className="size-3" aria-hidden="true" />;
  if (pending) resultIcon = <span className="ds-pulse-dot size-1.5 rounded-full bg-current" aria-hidden="true" />;
  else if (failed) resultIcon = <AlertCircle className="size-3" aria-hidden="true" />;
  let resultTone: "working" | "error" | "result" = "result";
  if (pending) resultTone = "working";
  else if (failed) resultTone = "error";

  return (
    <>
      <RailNode
        lane={row.lane}
        guides={row.guides}
        elbow={row.branchStart}
        line={{ from: row.branchStart ? "mid" : "edge", to: "edge", dark }}
        icon={<AskerAvatar projectId={projectId} userId={step.created_by || userId} />}
        className="py-1.5"
      >
        <div className={QUESTION_ROW}>
          <span>{step.question}</span>
          {row.branchStart && !pending && <BranchTag />}
        </div>
        {item?.narration && <p className="px-0.5 pt-1 text-muted-foreground text-xs leading-snug">{item.narration}</p>}
      </RailNode>

      <RailNode
        lane={row.lane}
        guides={row.guides}
        line={{ from: "edge", to: row.lineBelow ? "edge" : "mid", dark }}
        icon={<IconDot tone={resultTone}>{resultIcon}</IconDot>}
      >
        {body}
      </RailNode>
    </>
  );
}

function ThreadSwitcher({
  threads,
  current,
  currentLabel,
  stepCount,
  canWrite,
  creatable,
  disabled,
  onSelectThread,
  onNewThread,
}: {
  threads: readonly DataThread[];
  current: DataThread | undefined;
  currentLabel: string;
  stepCount: number;
  canWrite: boolean;
  creatable: boolean;
  disabled: boolean;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
}) {
  const count = questionCountLabel(stepCount);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-7 min-w-0 flex-1 justify-between px-2.5 text-xs"
          disabled={disabled}
        >
          <span className="min-w-0 truncate">
            <span className="font-medium text-foreground">{currentLabel}</span>
            {count && <span className="font-normal text-muted-foreground">{` · ${count}`}</span>}
          </span>
          <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 max-w-[calc(100vw-2rem)]">
        {canWrite && (
          <>
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={!creatable} onSelect={onNewThread}>
                <SquarePen />
                New thread
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuGroup className="max-h-72 overflow-y-auto">
          {threads.length === 0 ? (
            <DropdownMenuItem disabled>No threads yet</DropdownMenuItem>
          ) : (
            threads.map((thread) => {
              const active = thread.id === current?.id;
              const meta = threadMeta(thread);
              return (
                <DropdownMenuItem key={thread.id} onSelect={() => onSelectThread(thread.id)}>
                  <Check className={cn("shrink-0", active ? "opacity-100" : "opacity-0")} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{threadLabel(thread)}</span>
                    {meta && <span className="truncate text-muted-foreground text-xs">{meta}</span>}
                  </span>
                </DropdownMenuItem>
              );
            })
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Right-side Data Formulator thread rail: a slim header (thread switcher, new thread, options), a rail that scrolls on
 * its own — a continuous line through one icon gutter, question rows, result cards with a chart thumbnail, branches
 * with an elbow — and the follow-ups box and composer pinned below it.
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
  onEditStep,
  composer,
  userId,
}: {
  /** The signed-in member, shown as the asker of a question still running. */
  userId?: string;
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
  onEditStep?: (step: DataStep) => void;
  composer: ReactNode;
}) {
  const current = threads.find((thread) => thread.id === threadId);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const [deleting, setDeleting] = useState(false);

  const chainById = useMemo(() => new Map(buildThreadChain(steps).map((item) => [item.step.id, item])), [steps]);
  const rows = useMemo(() => {
    const shown = pending ? [...steps, pendingStep(pending.parentId, pending.question, threadId ?? "")] : steps;
    return buildRailLayout(shown, selectedStepId);
  }, [steps, pending, selectedStepId, threadId]);

  const hasRows = rows.length > 0;
  const currentLabel = threadLabel(current, steps[0]?.question);

  let emptyRailText = "No questions yet. Ask below or pick a suggestion.";
  if (phase === "empty") emptyRailText = "Add data to start a thread.";
  else if (phase === "checking") emptyRailText = "Your questions will appear here.";

  // Follow the newest node, unless the reader scrolled up; another thread or a new question always follows.
  const scrollRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastId = rows[rows.length - 1]?.step.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll whenever a node is added
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && following.current) el.scrollTo({ top: el.scrollHeight });
  }, [rows.length, lastId, loading]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new question or thread resets following
  useLayoutEffect(() => {
    following.current = true;
  }, [threadId, pending !== null]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  const startRename = () => {
    if (!current) return;
    setTitle(current.title);
    setRenaming(true);
  };

  const submitRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!current || !title.trim()) return;
    try {
      await onRenameThread(current.id, title.trim());
      setRenaming(false);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message ? error.message : "Could not rename the thread. Please try again.",
      );
    }
  };

  const sourceSelected = selectedStepId === null;
  let sourceButtonTone = sourceSelected ? "bg-muted ring-foreground/20" : "bg-card ring-border hover:bg-muted/50";
  if (sourceInfo.broken) {
    sourceButtonTone = sourceSelected
      ? "bg-destructive/15 ring-destructive/60"
      : "bg-destructive/10 ring-destructive/40 hover:bg-destructive/15";
  }

  return (
    <TooltipProvider>
      <section
        aria-label="Thread"
        className="flex h-[min(36rem,80dvh)] w-full shrink-0 flex-col border-t bg-background lg:h-auto lg:min-h-0 lg:w-[24.5rem] lg:border-t-0 lg:border-l xl:w-[26rem]"
      >
        <div className="flex shrink-0 items-center gap-1.5 border-b px-3 py-2">
          <ThreadSwitcher
            threads={threads}
            current={current}
            currentLabel={currentLabel}
            stepCount={steps.length}
            canWrite={canWrite}
            creatable={!busy && phase === "ready" && !sourceInfo.broken}
            disabled={threads.length === 0 && phase === "empty"}
            onSelectThread={onSelectThread}
            onNewThread={onNewThread}
          />

          {canWrite && (
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="New thread"
              title="New thread"
              disabled={busy || phase !== "ready" || sourceInfo.broken}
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
                  <DropdownMenuItem onSelect={startRename}>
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

        <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="flex flex-col px-3 pt-3 pb-6">
            {/* Source node */}
            <RailNode
              lane={0}
              line={{ from: "mid", to: hasRows || loading ? "edge" : "none", dark: false }}
              icon={
                <IconDot tone={sourceInfo.broken ? "error" : undefined}>
                  <Database className="size-3" aria-hidden="true" />
                </IconDot>
              }
            >
              {phase === "empty" &&
                (canWrite ? (
                  <button
                    type="button"
                    onClick={onOpenAddData}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md border border-border border-dashed bg-background px-2.5 py-1.5 font-medium text-foreground text-xs transition-colors hover:bg-muted/50",
                      FOCUS,
                    )}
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
                  <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md bg-sky-500/10 px-2.5 py-1.5 font-medium text-foreground text-xs ring-1 ring-sky-500/30">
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
                    aria-pressed={sourceSelected}
                    title={datasetLabel}
                    className={cn(
                      "flex min-w-0 flex-1 flex-col rounded-md px-2 py-1 text-left ring-1 transition-colors",
                      FOCUS,
                      sourceButtonTone,
                    )}
                  >
                    <span className="truncate font-medium text-[13px] text-foreground">{datasetLabel}</span>
                    {sourceInfo.broken ? (
                      <span className="truncate font-medium text-destructive text-xs">File missing</span>
                    ) : (
                      <span className="truncate text-muted-foreground text-xs">{readLabel}</span>
                    )}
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
            </RailNode>

            {loading && phase === "ready" && (
              <div role="status" aria-label="Loading thread" className="flex flex-col gap-2 pt-2 pl-8">
                <Skeleton className="h-8 w-full rounded-md" />
                <Skeleton className="h-14 w-full rounded-lg" />
              </div>
            )}

            {!loading && !hasRows && (
              <p className="mt-2 ml-8 rounded-lg bg-muted/60 px-3 py-2.5 text-muted-foreground text-xs leading-relaxed">
                {emptyRailText}
              </p>
            )}

            {!loading &&
              rows.map((row) => (
                <StepNodes
                  key={row.step.id}
                  row={row}
                  item={chainById.get(row.step.id)}
                  selected={selectedStepId === row.step.id}
                  canWrite={canWrite}
                  actionDisabled={pending !== null || sourceInfo.broken}
                  projectId={sourceInfo.projectId}
                  userId={userId}
                  onSelect={onSelectStep}
                  onRetry={onRetryStep}
                  onEdit={onEditStep}
                />
              ))}
          </div>
        </div>

        <div className="shrink-0">{composer}</div>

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
                autoComplete="off"
                onChange={(event) => setTitle(event.target.value)}
              />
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
    </TooltipProvider>
  );
}
