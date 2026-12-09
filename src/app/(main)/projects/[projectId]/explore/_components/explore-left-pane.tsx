"use client";

import { type CSSProperties, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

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
  PanelRight,
  Plus,
  Table2,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExploreSource, ExploreStep } from "@/lib/api/services/fetch-explore";

import { AskerAvatar } from "../../workspaces/_components/data-studio/asker-avatar";
import {
  datasetDetailHref,
  type StudioErrorAction,
  type StudioInlineError,
} from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import { planChart } from "./ask-chart-spec";
import { ChartThumb } from "./chart-thumb";
import { ExploreAgentAvatar } from "./explore-agent-avatar";
import { flattenExplanationForChain, parseExplanation } from "./explore-format";
import type { ExploreIngestJob } from "./explore-ingest";
import { ExploreIngestList } from "./explore-ingest-list";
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
import { FormattedRichText } from "./explore-rich-text";
import { buildRailLayout, PENDING_STEP_ID, pendingStep, type RailRow } from "./rail-model";
import { RailNode } from "./rail-node";
import { WorkingNode } from "./working-node";

import "../../workspaces/_components/data-studio/rail.css";

export interface ExploreAskFailure {
  question: string | null;
  parentId: string | null;
  error: StudioInlineError;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";
const QUESTION_ROW =
  "wrap-break-word rounded-md bg-amber-500/10 px-2.5 py-1.5 text-[13px] text-foreground leading-snug dark:bg-amber-400/10";

/** Collapsible WORKSPACE tree listing the session's loaded tables and `+ Add more data`. */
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
    <section aria-label="Workspace tables" className="flex min-w-0 flex-col pb-3">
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
        <div className="mt-1 ml-2 flex min-w-0 flex-col border-border/80 border-l pl-3">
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
              <div key={versionId} className="my-0.5 flex min-w-0 flex-col">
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

/** Explanation under a result card in the chain: clamped to 3 lines with a 'Show more' / 'Show less' toggle. */
function ClampedChainExplanation({ text }: { readonly text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const clampRef = useRef<HTMLParagraphElement>(null);

  const flatSummary = useMemo(() => flattenExplanationForChain(text), [text]);
  const parsed = useMemo(() => parseExplanation(text), [text]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when text changes or collapses
  useLayoutEffect(() => {
    if (expanded) return;
    const el = clampRef.current;
    if (!el) return;
    const measure = () => {
      setOverflows(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [flatSummary, expanded]);

  if (!flatSummary) return null;

  return (
    <div className="flex min-w-0 max-w-md flex-col gap-1 px-0.5">
      {expanded && parsed.bullets.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-1 text-foreground/85 text-xs leading-snug">
          <p className="font-medium text-foreground">
            <FormattedRichText text={parsed.lead} />
          </p>
          <ul className="flex list-disc flex-col gap-0.5 pl-4 marker:text-muted-foreground/70">
            {parsed.bullets.map((bullet, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static parsed bullet order
              <li key={index} className="min-w-0">
                <FormattedRichText text={bullet} />
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p
          ref={clampRef}
          className={cn("min-w-0 text-foreground/80 text-xs leading-snug", !expanded && "line-clamp-3")}
        >
          <FormattedRichText text={flatSummary} />
        </p>
      )}
      {(overflows || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className={cn("w-fit cursor-pointer rounded-xs font-medium text-[11px] text-primary hover:underline", FOCUS)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

/** One result card in the session conversation chain with a real chart thumbnail and takeaway. */
function ResultStepCard({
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
    <div className="flex min-w-0 flex-col gap-1">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Open result ${item.number}: ${item.title}`}
        className={cn(
          "flex w-full min-w-0 max-w-md cursor-pointer items-center gap-3 rounded-lg p-2 text-left ring-1 transition-colors",
          FOCUS,
          selected
            ? "bg-sky-500/12 ring-2 ring-sky-500/60 dark:bg-sky-400/15"
            : "bg-card ring-border hover:bg-accent/40 hover:ring-sky-500/40",
        )}
      >
        <span className="grid h-14 w-20 shrink-0 place-items-center overflow-hidden rounded-md bg-muted/30 px-1 text-sky-600 dark:text-sky-400">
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
              <span className="shrink-0 rounded bg-muted px-1 font-mono text-[10px] ring-1 ring-border">
                exploration
              </span>
            )}
          </span>
        </span>
      </button>
      {item.takeaway && <ClampedChainExplanation text={item.takeaway} />}
    </div>
  );
}

/** One step pair (question + result/working/error) on the unified session conversation rail. */
function SessionStepNodes({
  projectId,
  userId,
  row,
  item,
  selected,
  canAsk,
  actionDisabled,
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
  onEdit: (step: ExploreStep) => void;
}) {
  const { step } = row;
  const isPending = step.id === PENDING_STEP_ID;
  const failed = step.status === "error";
  const dark = row.onPath;

  let body: ReactNode = null;
  if (isPending) {
    body = <WorkingNode />;
  } else if (failed) {
    body = (
      <div className="flex max-w-md flex-col gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-destructive text-xs leading-relaxed ring-1 ring-destructive/30">
        <span>
          {step.message && step.message.length > 0 ? step.message : "The code Data Formulator wrote failed to run."}
        </span>
        {canAsk && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={actionDisabled}
              onClick={() => onRetry(step)}
              className="h-6 border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              Retry
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={actionDisabled}
              onClick={() => onEdit(step)}
              className="h-6 text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              Edit
            </Button>
          </div>
        )}
      </div>
    );
  } else if (item) {
    body = <ResultStepCard item={item} selected={selected} onSelect={() => onSelect(step)} />;
  }

  const answerIcon = failed ? (
    <span className="grid size-5 place-items-center rounded-md bg-background text-destructive ring-1 ring-destructive/40">
      <AlertCircle className="size-3" aria-hidden="true" />
    </span>
  ) : (
    <ExploreAgentAvatar size="xs" />
  );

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
          {row.branchStart && !isPending && (
            <span className="ml-1.5 align-middle font-mono text-[10px] text-muted-foreground">branch</span>
          )}
        </div>
        {item?.narration && <p className="px-0.5 pt-1 text-muted-foreground text-xs leading-snug">{item.narration}</p>}
      </RailNode>

      <RailNode
        lane={row.lane}
        guides={row.guides}
        line={{ from: "edge", to: row.lineBelow ? "edge" : "mid", dark }}
        icon={answerIcon}
      >
        {body}
      </RailNode>
    </>
  );
}

/**
 * Data Formulator-style LEFT pane (~half width on desktop, full width on mobile):
 * - Collapsible `WORKSPACE` tree at top with loaded tables + `+ Add more data`
 * - One-line load confirmations below the tree
 * - Single unified session conversation chain (follow-ups inline, branches indented with elbows,
 *   inline `WorkingNode` at the running question's position) — no thread headers or thread switcher
 * - Starter questions shown right under the workspace tree before the first question
 * - Floating wide composer centred at the bottom
 */
export function ExploreLeftPane({
  projectId,
  userId,
  resolvedSources,
  columnsByVersion,
  focusedTableVersionId,
  steps,
  stepsLoading,
  selectedStepId,
  pending,
  askFailure = null,
  loadConfirmations,
  ingestJobs = [],
  starterQuestions,
  canAsk,
  busy,
  askDisabled,
  hasBrokenSource,
  onOpenTableTab,
  onAddMoreData,
  onRemoveVersion,
  onSelectStep,
  onNewRootQuestion,
  onAskStarter,
  onRetryStep,
  onEditStep,
  onAskErrorAction,
  onDismissAskFailure,
  onRetryIngest,
  onDismissIngest,
  openTabCount = 0,
  onOpenMobileViewer,
  sessionControls,
  composer,
  style,
}: {
  projectId: string;
  userId?: string;
  resolvedSources: readonly ResolvedThreadSource[];
  columnsByVersion: ReadonlyMap<string, readonly string[]>;
  focusedTableVersionId: string | null;
  steps: readonly ExploreStep[];
  stepsLoading: boolean;
  selectedStepId: string | null;
  pending: PendingExploreStep | null;
  askFailure?: ExploreAskFailure | null;
  loadConfirmations: readonly ExploreLoadConfirmation[];
  ingestJobs?: readonly ExploreIngestJob[];
  starterQuestions: readonly string[];
  canAsk: boolean;
  busy: boolean;
  askDisabled: boolean;
  hasBrokenSource: boolean;
  onOpenTableTab: (versionId: string) => void;
  onAddMoreData: () => void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
  onSelectStep: (step: ExploreStep) => void;
  onNewRootQuestion: () => void;
  onAskStarter: (question: string) => void;
  onRetryStep: (step: ExploreStep) => void;
  onEditStep: (step: ExploreStep) => void;
  onAskErrorAction?: (action: StudioErrorAction) => void;
  onDismissAskFailure?: () => void;
  onRetryIngest?: (job: ExploreIngestJob) => void;
  onDismissIngest?: (jobId: string) => void;
  openTabCount?: number;
  onOpenMobileViewer?: () => void;
  sessionControls?: ReactNode;
  composer: ReactNode;
  style?: CSSProperties;
}) {
  const chainById = useMemo(() => new Map(buildThreadChain(steps).map((item) => [item.step.id, item])), [steps]);
  const rows = useMemo(() => {
    const shown = pending ? [...steps, pendingStep(pending.parentId, pending.question, "")] : steps;
    return buildRailLayout(shown, selectedStepId);
  }, [pending, selectedStepId, steps]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastId = rows[rows.length - 1]?.step.id;

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll smoothly when a new step, WorkingNode, or error card lands
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && following.current) el.scrollTo({ top: el.scrollHeight });
  }, [rows.length, lastId, stepsLoading, askFailure]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: always re-anchor when a new question starts running
  useLayoutEffect(() => {
    following.current = true;
  }, [pending !== null]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  const hasRows = rows.length > 0;

  return (
    <TooltipProvider>
      <div
        style={style}
        className="explore-left-pane relative flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden bg-background"
      >
        {(sessionControls || onOpenMobileViewer) && (
          <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-2 pb-0.5 sm:px-4">
            {onOpenMobileViewer ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenMobileViewer}
                className="h-7 gap-1.5 whitespace-nowrap px-2 text-xs lg:hidden"
              >
                <PanelRight data-icon="inline-start" />
                <span>Viewer</span>
                {openTabCount > 0 && (
                  <Badge variant="secondary" className="h-4 px-1 font-mono text-[10px] tabular-nums">
                    {openTabCount}
                  </Badge>
                )}
              </Button>
            ) : (
              <span />
            )}

            {sessionControls && <div className="ml-auto min-w-0">{sessionControls}</div>}
          </div>
        )}

        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pt-1 pb-6"
        >
          <div className="mx-auto flex w-full min-w-0 max-w-[640px] flex-col gap-2">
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
              <div className="flex flex-col gap-1 pl-1">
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

            {ingestJobs.length > 0 && (
              <ExploreIngestList
                jobs={ingestJobs}
                onRetry={onRetryIngest ?? (() => undefined)}
                onDismiss={onDismissIngest ?? (() => undefined)}
              />
            )}

            {stepsLoading && !hasRows && (
              <div role="status" aria-label="Loading conversation" className="flex flex-col gap-2 pt-2 pl-6">
                <Skeleton className="h-8 w-3/4 rounded-md" />
                <Skeleton className="h-16 w-full max-w-md rounded-lg" />
              </div>
            )}

            {/* Starter questions under the workspace tree before the first question */}
            {!stepsLoading && !hasRows && starterQuestions.length > 0 && (
              <section aria-label="Starter questions" className="mt-2 flex flex-col gap-2.5 border-t pt-4">
                <div className="flex items-center gap-2">
                  <ExploreAgentAvatar size="xs" />
                  <h2 className="font-medium text-foreground text-xs">Try asking about your data</h2>
                </div>
                <div className="flex flex-col gap-1.5 pl-7">
                  {starterQuestions.map((question) => (
                    <Button
                      key={question}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canAsk || askDisabled}
                      onClick={() => onAskStarter(question)}
                      className="h-auto w-fit max-w-full justify-start whitespace-normal rounded-xl bg-card px-3.5 py-2 text-left font-normal text-foreground text-xs leading-snug hover:bg-accent/50"
                    >
                      {question}
                    </Button>
                  ))}
                  {!canAsk && (
                    <p className="text-muted-foreground text-xs">
                      You have read-only access. Use the Sessions button to review saved results.
                    </p>
                  )}
                </div>
              </section>
            )}

            {/* Single unified session conversation chain */}
            {(hasRows || askFailure) && (
              <div className="flex min-w-0 flex-col border-t pt-3">
                {rows.map((row) => (
                  <SessionStepNodes
                    key={row.step.id}
                    projectId={projectId}
                    userId={userId}
                    row={row}
                    item={chainById.get(row.step.id)}
                    selected={selectedStepId === row.step.id}
                    canAsk={canAsk}
                    actionDisabled={pending !== null || hasBrokenSource}
                    onSelect={onSelectStep}
                    onRetry={onRetryStep}
                    onEdit={onEditStep}
                  />
                ))}

                {askFailure && (
                  <>
                    {askFailure.question && (
                      <RailNode
                        lane={0}
                        line={{ from: hasRows ? "edge" : "mid", to: "edge", dark: false }}
                        icon={<AskerAvatar projectId={projectId} userId={userId} />}
                        className="py-1.5"
                      >
                        <div className={QUESTION_ROW}>{askFailure.question}</div>
                      </RailNode>
                    )}
                    <RailNode
                      lane={0}
                      line={{ from: askFailure.question || hasRows ? "edge" : "mid", to: "mid", dark: false }}
                      icon={
                        <span className="grid size-5 place-items-center rounded-md bg-background text-destructive ring-1 ring-destructive/40">
                          <AlertCircle className="size-3" aria-hidden="true" />
                        </span>
                      }
                    >
                      <div className="flex min-w-0 max-w-md flex-col gap-1.5">
                        <StudioErrorAlert error={askFailure.error} onAction={onAskErrorAction} />
                        {onDismissAskFailure && !askFailure.error.actions.some((a) => a.label === "Dismiss") && (
                          <button
                            type="button"
                            onClick={onDismissAskFailure}
                            className={cn(
                              "w-fit cursor-pointer rounded-xs px-1 text-[11px] text-muted-foreground hover:text-foreground",
                              FOCUS,
                            )}
                          >
                            Dismiss
                          </button>
                        )}
                      </div>
                    </RailNode>
                  </>
                )}

                {canAsk && selectedStepId && !pending && (
                  <div className="pt-2 pl-8">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={onNewRootQuestion}
                      className="h-6 whitespace-nowrap px-2 text-muted-foreground text-xs hover:text-foreground"
                    >
                      <Plus data-icon="inline-start" />
                      New question on the whole table
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Composer docked in normal flex flow at the bottom of the left pane so it never overlaps the chain */}
        <div className="shrink-0 border-border/60 border-t bg-background px-4 pt-2.5 pb-3">
          <div className="mx-auto w-full min-w-0 max-w-[600px]">{composer}</div>
        </div>
      </div>
    </TooltipProvider>
  );
}
