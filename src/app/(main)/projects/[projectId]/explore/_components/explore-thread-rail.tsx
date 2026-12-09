"use client";

import { type FormEvent, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Database,
  Lock,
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExploreStep, ExploreThread } from "@/lib/api/services/fetch-explore";

import { AskerAvatar } from "../../workspaces/_components/data-studio/asker-avatar";
import { planChart } from "./ask-chart-spec";
import { ChartThumb } from "./chart-thumb";
import {
  buildThreadChain,
  formatStepRailSummary,
  formatThreadSourceMeta,
  getSourceSealInfo,
  type ResolvedThreadSource,
  summarizeStepTables,
  type ThreadChainItem,
} from "./explore-model";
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
import { WorkingNode } from "./working-node";

import "../../workspaces/_components/data-studio/rail.css";

export interface PendingExploreStep {
  parentId: string | null;
  question: string;
}

export interface ExploreLoadConfirmation {
  id: string;
  text: string;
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
  const tableSummary = summarizeStepTables(step);

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Open result ${item.number}: ${item.title}`}
        className={cn(
          "flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg p-1.5 text-left ring-1 transition-colors",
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
            {tableSummary.anyExploration && (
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
  canAsk,
  disabled,
  onRetry,
  onEdit,
}: {
  step: ExploreStep;
  canAsk: boolean;
  disabled: boolean;
  onRetry: (step: ExploreStep) => void;
  onEdit?: (step: ExploreStep) => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-destructive text-xs leading-relaxed ring-1 ring-destructive/30">
      <span>
        {step.message && step.message.length > 0 ? step.message : "The code Data Formulator wrote failed to run."}
      </span>
      {canAsk && (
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
  canAsk,
  actionDisabled,
  projectId,
  userId,
  onSelect,
  onRetry,
  onEdit,
}: {
  projectId: string;
  userId?: string;
  row: RailRow;
  item: ThreadChainItem | undefined;
  selected: boolean;
  canAsk: boolean;
  actionDisabled: boolean;
  onSelect: (step: ExploreStep) => void;
  onRetry: (step: ExploreStep) => void;
  onEdit?: (step: ExploreStep) => void;
}) {
  const { step } = row;
  const pending = step.id === PENDING_STEP_ID;
  const dark = row.onPath;
  const failed = step.status === "error";

  let body: ReactNode = null;
  if (pending) {
    body = <WorkingNode />;
  } else if (failed) {
    body = <ErrorNodeBody step={step} canAsk={canAsk} disabled={actionDisabled} onRetry={onRetry} onEdit={onEdit} />;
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
  canAsk,
  disabled,
  onSelectThread,
  onNewThread,
}: {
  threads: readonly ExploreThread[];
  current: ExploreThread | undefined;
  currentLabel: string;
  stepCount: number;
  canAsk: boolean;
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
        {canAsk && (
          <>
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={onNewThread}>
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
 * Right-side Data Formulator thread rail for Project Explore:
 * - Slim header with thread switcher, New thread, Rename / Delete thread
 * - Source node at the top listing the thread's 1–5 datasets + "Add data" picker trigger
 * - Continuous rail with question rows, result cards with real chart thumbnails, branches with elbows
 * - Follow-ups box and composer pinned at the bottom
 */
export function ExploreThreadRail({
  projectId,
  userId,
  resolvedSources,
  threads,
  threadId,
  steps,
  loading,
  canAsk,
  selectedStepId,
  pending,
  busy,
  loadConfirmations = [],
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
}: {
  projectId: string;
  userId?: string;
  resolvedSources: readonly ResolvedThreadSource[];
  threads: readonly ExploreThread[];
  threadId: string | null;
  steps: readonly ExploreStep[];
  loading: boolean;
  canAsk: boolean;
  selectedStepId: string | null;
  pending: PendingExploreStep | null;
  busy: boolean;
  loadConfirmations?: readonly ExploreLoadConfirmation[];
  onOpenAddData: () => void;
  onSelectSource: () => void;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onRenameThread: (id: string, title: string) => Promise<void>;
  onDeleteThread: (id: string) => Promise<void>;
  onSelectStep: (step: ExploreStep) => void;
  onRetryStep: (step: ExploreStep) => void;
  onEditStep?: (step: ExploreStep) => void;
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
  const hasConfirmations = loadConfirmations.length > 0;
  const currentLabel = threadLabel(current, steps[0]?.question);
  const hasBrokenSource = resolvedSources.some((entry) => !entry.source?.readable || entry.source.sealed_in.length > 1);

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
  let sourceCardTone = sourceSelected ? "bg-muted/80 ring-foreground/20" : "bg-card ring-border";
  if (hasBrokenSource) {
    sourceCardTone = sourceSelected ? "bg-destructive/12 ring-destructive/50" : "bg-destructive/6 ring-destructive/35";
  }

  let emptyRailText = "No questions in this thread yet.";
  if (canAsk) {
    emptyRailText =
      resolvedSources.length === 0
        ? "Choose one or more datasets to start exploring."
        : "No questions yet. Ask below or pick a starter question.";
  }

  let sourceNodeBody: ReactNode;
  if (resolvedSources.length === 0 && canAsk) {
    sourceNodeBody = (
      <button
        type="button"
        onClick={onOpenAddData}
        className={cn(
          "flex w-full cursor-pointer items-center gap-2 rounded-md border border-border border-dashed bg-background px-2.5 py-1.5 font-medium text-foreground text-xs transition-colors hover:bg-muted/50",
          FOCUS,
        )}
      >
        <Plus className="size-3.5 shrink-0" aria-hidden="true" />
        <span>Add data</span>
      </button>
    );
  } else if (resolvedSources.length === 0) {
    sourceNodeBody = (
      <div className="flex w-full items-center gap-2 rounded-md border border-border border-dashed px-2.5 py-1.5 text-muted-foreground text-xs">
        No datasets attached
      </div>
    );
  } else {
    sourceNodeBody = (
      <div className={cn("flex flex-col gap-1.5 rounded-lg p-2 ring-1 transition-colors", sourceCardTone)}>
        <button
          type="button"
          onClick={onSelectSource}
          aria-pressed={sourceSelected}
          className={cn("flex flex-col gap-1 text-left", FOCUS)}
        >
          {resolvedSources.map(({ versionId, source }) => {
            if (!source) {
              return (
                <div key={versionId} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-mono text-destructive">Missing version</span>
                </div>
              );
            }
            const sealInfo = getSourceSealInfo(source);
            const meta = formatThreadSourceMeta(source);
            const unusable = !source.readable || sealInfo.kind === "sealed_several";
            return (
              <div key={versionId} className="flex min-w-0 flex-col">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="min-w-0 truncate font-medium text-[12.5px] text-foreground"
                    title={source.dataset_name}
                  >
                    {source.dataset_name}
                  </span>
                  {sealInfo.kind === "sealed_one" && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-background/80 px-1 py-px font-mono text-[10px] text-muted-foreground ring-1 ring-border">
                          <Lock className="size-2.5" aria-hidden="true" />
                          exploration
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="left" className="max-w-xs">
                        {sealInfo.explanation}
                      </TooltipContent>
                    </Tooltip>
                  )}
                  {unusable && (
                    <span className="shrink-0 rounded bg-destructive/15 px-1 py-px font-mono text-[10px] text-destructive">
                      {!source.readable ? "unreadable" : "several seals"}
                    </span>
                  )}
                </div>
                {meta && <span className="truncate text-[11px] text-muted-foreground">{meta}</span>}
              </div>
            );
          })}
        </button>

        {canAsk && (
          <div className="flex items-center justify-between border-t pt-1.5">
            <span className="text-[11px] text-muted-foreground">
              {resolvedSources.length} {resolvedSources.length === 1 ? "dataset" : "datasets"}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy || pending !== null}
              onClick={onOpenAddData}
              className="h-6 px-2 text-xs"
            >
              <Plus data-icon="inline-start" />
              Add data
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <TooltipProvider>
      <section
        aria-label="Thread"
        className="flex min-h-0 w-full flex-1 flex-col bg-background lg:w-[24.5rem] lg:flex-none lg:shrink-0 lg:border-l xl:w-[26rem]"
      >
        {/* Thread header */}
        <div className="flex shrink-0 items-center gap-1.5 border-b px-3 py-2">
          <ThreadSwitcher
            threads={threads}
            current={current}
            currentLabel={currentLabel}
            stepCount={steps.length}
            canAsk={canAsk}
            disabled={threads.length === 0 && !canAsk}
            onSelectThread={onSelectThread}
            onNewThread={onNewThread}
          />

          {canAsk && (
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="New thread"
              title="New thread"
              disabled={busy}
              onClick={onNewThread}
              className="size-7 shrink-0"
            >
              <Plus />
            </Button>
          )}

          {canAsk && current && (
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

        {/* Scrollable rail */}
        <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="flex flex-col px-3 pt-3 pb-6">
            {/* Source node listing the thread's datasets */}
            <RailNode
              lane={0}
              line={{ from: "mid", to: hasRows || hasConfirmations || loading ? "edge" : "none", dark: false }}
              icon={
                <IconDot tone={hasBrokenSource ? "error" : undefined}>
                  <Database className="size-3" aria-hidden="true" />
                </IconDot>
              }
            >
              {sourceNodeBody}
            </RailNode>

            {loadConfirmations.map((confirmation, index) => (
              <RailNode
                key={confirmation.id}
                lane={0}
                line={{
                  from: "edge",
                  to: hasRows || loading || index < loadConfirmations.length - 1 ? "edge" : "mid",
                  dark: false,
                }}
                icon={
                  <span className="grid size-5 place-items-center rounded-full bg-background text-emerald-600 ring-1 ring-emerald-500/40 dark:text-emerald-400">
                    <Check className="size-3" aria-hidden="true" />
                  </span>
                }
                className="py-1"
              >
                <p className="explore-message-enter text-muted-foreground text-xs leading-snug">{confirmation.text}</p>
              </RailNode>
            ))}

            {loading && (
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
                  canAsk={canAsk}
                  actionDisabled={pending !== null || hasBrokenSource}
                  projectId={projectId}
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
