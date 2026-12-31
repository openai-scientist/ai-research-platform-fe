"use client";

import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  AlertCircle,
  ArrowDown,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronRight,
  CircleAlert,
  Clock,
  Code2,
  Copy,
  CornerDownRight,
  Database,
  EyeOff,
  FileText,
  Info,
  Layers,
  PanelRightOpen,
  RotateCw,
  ShieldAlert,
  Square,
  Table2,
} from "lucide-react";

import { CodeBlock } from "@/components/affectui/code-block";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { ExploreReportProgressItem, ExploreStep } from "@/lib/api/services/fetch-explore";
import type { ExploreAskScope, PaperCitation, PaperIndexItem } from "@/lib/api/services/fetch-papers";

import { ChatCopyButton, ChatProgressToggle, UserQuestionBubble } from "../../_components/chat-primitives";
import type { StudioErrorAction, StudioInlineError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorActions } from "../../workspaces/_components/data-studio/studio-error-alert";
import { AskChart } from "./ask-chart";
import { CHART_KIND_LABEL, planChart } from "./ask-chart-spec";
import { ChartThumb } from "./chart-thumb";
import { DataAnswerText } from "./explore-data-answer";
import type { DraftStream } from "./explore-draft-stream";
import { formatResultCell, inferColumnPercentMode } from "./explore-format";
import type { ExploreIngestJob } from "./explore-ingest";
import { ExploreIngestList } from "./explore-ingest-list";
import { ExploreCodeStream, ExploreDraftAnswer, ExploreLiveActivity } from "./explore-live-activity";
import {
  buildThreadChain,
  type ExploreComposerMode,
  type ExploreLoadConfirmation,
  formatStepRailSummary,
  type PendingExploreStep,
  readableTitle,
  summarizeStepTables,
  type ThreadChainItem,
} from "./explore-model";
import { ExplorePaperAnswer } from "./explore-paper-answer";
import {
  getStepAnsweredFrom,
  isPaperAnswerStep,
  isUnsupportedStep,
  UNSUPPORTED_STEP_FALLBACK_MESSAGE,
} from "./explore-papers";
import { ExploreProgressTimeline, stripProgressLabelMarkdown } from "./explore-progress-timeline";
import {
  columnNames,
  formatReportCountsLabel,
  hasOpenableReport,
  isCancelledReportStep,
  isReportStep,
  isRunningReportStep,
  reportHeading,
  summarizeReportBlocks,
} from "./explore-report";
import { ReportMarkdownBlock } from "./explore-report-view";
import { personalDataNotice, plainStepError, waitsForPersonalData } from "./explore-step-words";
import { formatStepTime, formatWorkedLabel } from "./explore-timer";
import { isAuthorizedMetricSelection } from "./explore-verification";
import { WorkingNode } from "./working-node";

import "../../workspaces/_components/data-studio/rail.css";

export interface ExploreAskFailure {
  question: string | null;
  parentId: string | null;
  mode?: ExploreComposerMode;
  reportRequestId?: string;
  confirmation?: { source_id: string; metric_column: string; confirmed: true };
  error: StudioInlineError;
}

export interface ExploreStoppedTurn {
  question: string;
  parentId: string | null;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";
const MINI_TABLE_ROWS = 3;
const MINI_TABLE_COLS = 4;

/**
 * Compact `"Worked 0:22"` / step line above an answer:
 * - Defensively hides the timing text when `duration_ms` is null/absent (legacy rows)
 * - Collapsible to show generated Python code when `code` is present and/or persisted real progress steps
 */
function StepWorkSummary({
  durationMs,
  createdAt,
  code,
  progress,
  showDataChip = false,
}: {
  durationMs?: number | null;
  createdAt?: string | null;
  code: string | null;
  progress?: readonly ExploreReportProgressItem[];
  showDataChip?: boolean;
}) {
  const [codeOpen, setCodeOpen] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);
  const workedLabel = formatWorkedLabel(durationMs);
  const stepTimeLabel = formatStepTime(createdAt);
  const hasCode = Boolean(code && code.trim().length > 0);
  const progressItems = progress ?? [];
  const hasProgress = progressItems.length > 0;

  if (!workedLabel && !stepTimeLabel && !hasCode && !hasProgress && !showDataChip) return null;

  const dataChip = showDataChip ? (
    <Badge
      variant="secondary"
      data-answered-from="data"
      className="h-5 gap-1 border border-teal-500/25 bg-teal-500/10 px-1.5 font-medium text-[10.5px] text-teal-800 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-200"
    >
      <Database className="size-3 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
      Data
    </Badge>
  ) : null;

  const timeTag =
    stepTimeLabel && createdAt ? (
      <time dateTime={createdAt} title={createdAt} className="text-[11px] text-muted-foreground tabular-nums">
        {stepTimeLabel}
      </time>
    ) : null;

  if (!hasCode && !hasProgress) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
        {dataChip}
        {workedLabel && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{workedLabel}</span>
          </span>
        )}
        {timeTag}
      </div>
    );
  }

  const stepsLabel = `${progressItems.length} ${progressItems.length === 1 ? "step" : "steps"}`;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {dataChip}
        {hasCode && (
          <button
            type="button"
            aria-expanded={codeOpen}
            onClick={() => setCodeOpen((prev) => !prev)}
            className={cn(
              "inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-muted-foreground text-xs transition-colors hover:bg-muted/60 hover:text-foreground",
              FOCUS,
            )}
          >
            <Code2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">{workedLabel ? `${workedLabel} · Code` : "Generated code"}</span>
            <ChevronRight
              className={cn("size-3.5 shrink-0 transition-transform", codeOpen && "rotate-90")}
              aria-hidden="true"
            />
          </button>
        )}
        {hasProgress && (
          <ChatProgressToggle
            expanded={progressOpen}
            onClick={() => setProgressOpen((prev) => !prev)}
            className={cn(
              "inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-muted-foreground text-xs transition-colors hover:bg-muted/60 hover:text-foreground",
              FOCUS,
            )}
          >
            <Clock className="size-3 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {!hasCode && workedLabel ? `${workedLabel} · ${stepsLabel}` : stepsLabel}
            </span>
            <ChevronRight
              className={cn("size-3 shrink-0 transition-transform", progressOpen && "rotate-90")}
              aria-hidden="true"
            />
          </ChatProgressToggle>
        )}
        {timeTag}
      </div>
      {hasProgress && progressOpen && (
        <div className="explore-collapsible-enter w-full rounded-xl border border-border bg-card px-3 py-2.5 shadow-2xs dark:border-border/65 dark:bg-muted/25 dark:shadow-none">
          <ExploreProgressTimeline items={progressItems} />
        </div>
      )}
      {hasCode && codeOpen && code && (
        <div className="explore-collapsible-enter w-full">
          <CodeBlock code={code} language="python" maxHeight={260} />
        </div>
      )}
    </div>
  );
}

/** Compact mini table preview rendered inside a result card when the step has rows and no chart. */
function ResultMiniTable({ step }: { step: ExploreStep }) {
  const cols = step.columns.slice(0, MINI_TABLE_COLS);
  const previewRows = step.rows.slice(0, MINI_TABLE_ROWS);
  const extraCols = Math.max(0, step.columns.length - cols.length);

  const percentModes = useMemo(
    () =>
      Object.fromEntries(
        cols.map((col) => [
          col,
          inferColumnPercentMode(
            col,
            previewRows.map((row) => row[col]),
          ),
        ]),
      ),
    [cols, previewRows],
  );

  if (cols.length === 0 || previewRows.length === 0) return null;

  return (
    <div className="overflow-hidden border-t bg-background/60">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b bg-muted/30">
            {cols.map((col) => (
              <th
                key={col}
                scope="col"
                className="max-w-32 truncate px-2.5 py-1.5 text-left font-medium text-[11px] text-muted-foreground"
              >
                {col}
              </th>
            ))}
            {extraCols > 0 && (
              <th scope="col" className="px-2 py-1.5 text-right font-normal text-[10.5px] text-muted-foreground">
                +{extraCols}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {previewRows.map((row, rowIndex) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: preview rows have no stable id
            <tr key={rowIndex} className="border-b last:border-b-0">
              {cols.map((col) => {
                const cell = formatResultCell(row[col], { columnName: col, percentMode: percentModes[col] });
                return (
                  <td
                    key={col}
                    className="max-w-32 truncate px-2.5 py-1.5 font-mono text-[11px] text-foreground/90 tabular-nums"
                  >
                    {cell.display}
                  </td>
                );
              })}
              {extraCols > 0 && <td className="px-2 py-1.5 text-right text-[10.5px] text-muted-foreground">…</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Inline clickable artifact / result card in the Julius conversation stream. */
function ResultArtifactCard({ item, opened, onOpen }: { item: ThreadChainItem; opened: boolean; onOpen: () => void }) {
  const { step } = item;
  const plan = useMemo(() => planChart(step.chart, step.columns, step.rows), [step.chart, step.columns, step.rows]);
  const tableSummary = summarizeStepTables(step);
  const summaryLine = formatStepRailSummary(step);
  const hasMiniTable = !plan && !step.rows_hidden && step.rows.length > 0 && step.columns.length > 0;
  let thumbNode: ReactNode = <Table2 className="size-4 text-teal-700 dark:text-teal-300" aria-hidden="true" />;
  let thumbTone =
    "bg-teal-500/10 text-teal-700 ring-teal-500/25 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/30";
  if (plan) {
    thumbNode = <BarChart3 className="size-4" aria-hidden="true" />;
    thumbTone = "bg-sky-500/10 text-sky-700 ring-sky-500/25 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30";
  } else if (step.rows_hidden) {
    thumbNode = <EyeOff className="size-4 text-muted-foreground" aria-hidden="true" />;
    thumbTone = "bg-secondary/80 text-muted-foreground ring-border dark:bg-muted/45 dark:ring-border/70";
  }

  const header = (
    <button
      type="button"
      onClick={onOpen}
      aria-pressed={opened}
      aria-label={`Open result ${item.number}: ${item.title}`}
      className={cn(
        "group/card flex w-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl text-left transition-colors duration-150 ease-out dark:hover:bg-accent/15",
        FOCUS,
      )}
    >
      <div className="flex min-w-0 items-center gap-3 px-3.5 py-2.5">
        <span
          className={cn(
            plan ? "h-9 w-9" : "h-12 w-16",
            "grid shrink-0 grid-cols-1 place-items-center overflow-hidden rounded-lg ring-1",
            thumbTone,
          )}
        >
          {thumbNode}
        </span>

        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate font-medium text-foreground text-sm" title={item.title}>
              {item.title}
            </span>
            {plan && (
              <Badge
                variant="secondary"
                className="h-4.5 shrink-0 border border-sky-500/25 bg-sky-500/10 px-1.5 font-normal text-[10px] text-sky-800 capitalize dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-200"
              >
                {CHART_KIND_LABEL[plan.kind]}
              </Badge>
            )}
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
            <span className="truncate tabular-nums">{summaryLine}</span>
            {tableSummary.anyExploration && (
              <span className="shrink-0 rounded bg-muted px-1.5 py-px font-mono text-[10px] text-foreground/80 ring-1 ring-border">
                exploration
              </span>
            )}
          </span>
        </span>

        <span className="inline-flex shrink-0 items-center gap-1 text-muted-foreground text-xs transition-colors group-hover/card:text-foreground">
          <span className="hidden sm:inline">{opened ? "Opened" : "Open"}</span>
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </span>
      </div>

      {hasMiniTable && <ResultMiniTable step={step} />}
    </button>
  );

  return (
    <div
      className={cn(
        "flex w-full min-w-0 flex-col rounded-xl border bg-card transition-[border-color,box-shadow] duration-150 ease-out",
        opened
          ? "border-sky-500/45 shadow-sm ring-1 ring-sky-500/20 dark:border-sky-400/50 dark:shadow-xs dark:ring-sky-400/20"
          : "border-border shadow-xs hover:border-foreground/25 hover:shadow-sm dark:border-border/70 dark:shadow-2xs dark:hover:border-foreground/20",
      )}
    >
      {header}
      {plan && (
        <div className="min-w-0 px-2.5 pt-1 pb-2">
          <AskChart
            plan={plan}
            rowsBehind={step.row_count ?? undefined}
            names={columnNames(step.refined_goal)}
            className="h-60"
          />
        </div>
      )}
    </div>
  );
}

/** Compact action row under a completed answer: Copy, Ask about this, Open. */
function AnswerActions({
  item,
  canAsk,
  askDisabled,
  canReaskWithPapers = false,
  onAskAbout,
  onOpen,
  onReaskWithPapers,
}: {
  item: ThreadChainItem;
  canAsk: boolean;
  askDisabled: boolean;
  canReaskWithPapers?: boolean;
  onAskAbout: () => void;
  onOpen: () => void;
  onReaskWithPapers?: () => void;
}) {
  const parts = [item.title, item.takeaway].filter((value): value is string => Boolean(value?.trim()));
  const copyText = parts.join("\n\n") || item.step.question;

  return (
    <div className="flex flex-wrap items-center gap-1 pt-0.5">
      <ChatCopyButton text={copyText} />

      {canAsk && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={askDisabled}
          onClick={onAskAbout}
          className="h-7 gap-1 px-2 text-foreground/75 text-xs hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
        >
          <CornerDownRight data-icon="inline-start" />
          <span>Ask about this</span>
        </Button>
      )}

      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={onOpen}
        className="h-7 gap-1 px-2 text-foreground/75 text-xs hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
      >
        <PanelRightOpen data-icon="inline-start" />
        <span>Open</span>
      </Button>

      {canAsk && canReaskWithPapers && onReaskWithPapers && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={askDisabled}
          onClick={onReaskWithPapers}
          className="h-7 gap-1 whitespace-nowrap px-2 text-foreground/75 text-xs hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
        >
          <RotateCw data-icon="inline-start" />
          <span>Ask again with Documents</span>
        </Button>
      )}
    </div>
  );
}

/**
 * Pending assistant block while asking:
 * - When real SSE `progress` events arrive from `POST .../ask/stream`, renders a truthful collapsible
 *   vertical timeline with authorized source chips and live elapsed time (no fabricated steps).
 * - Before the first progress event arrives (or on non-streaming fallback), shows only a truthful
 *   initial waiting line + `WorkingNode`.
 */
function PendingAnswerBlock({
  startedAtMs,
  mode = "answer",
  progress,
  drafting = false,
  draftStream = null,
  coding = false,
  codeStream = null,
  explaining = false,
  explanationStream = null,
  stopping = false,
}: {
  startedAtMs: number;
  mode?: ExploreComposerMode;
  scope?: ExploreAskScope;
  progress?: readonly ExploreReportProgressItem[];
  paperCount?: number;
  drafting?: boolean;
  draftStream?: DraftStream | null;
  coding?: boolean;
  codeStream?: DraftStream | null;
  explaining?: boolean;
  explanationStream?: DraftStream | null;
  stopping?: boolean;
}) {
  const progressItems = progress ?? [];
  if (mode === "report" && progressItems.length === 0) {
    return (
      <div className="explore-message-enter flex flex-col gap-2" aria-live="polite">
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <FileText className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Starting report</span>
        </div>
        <WorkingNode statusLabel="Starting multi-step report…" />
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ExploreLiveActivity
        startedAtMs={startedAtMs}
        items={progressItems}
        stopping={stopping}
        analysisDetail={
          coding && codeStream ? <ExploreCodeStream stream={codeStream} writing={!drafting && !stopping} /> : null
        }
      />
      {[drafting, explaining].some(Boolean) && draftStream && (
        <ExploreDraftAnswer
          stream={draftStream}
          explanation={explaining ? explanationStream : null}
          writing={!stopping}
        />
      )}
    </div>
  );
}

/** Julius-style live progress list for a running report step ("Running 3 steps" + vertical rail + WorkingNode). */
function RunningReportBlock({ step }: { step: ExploreStep }) {
  const progress = step.progress ?? [];
  const stepCount = Math.max(1, progress.length);
  const latest = progress.length > 0 ? progress[progress.length - 1] : null;

  return (
    <div className="explore-message-enter flex min-w-0 flex-col gap-2.5" aria-live="polite">
      <div className="flex flex-col gap-2 text-xs">
        <div className="flex items-center gap-2 font-medium text-muted-foreground">
          <Layers className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">
            Running {stepCount} {stepCount === 1 ? "step" : "steps"}
          </span>
        </div>

        {progress.length > 0 && <ExploreProgressTimeline items={progress} activeLast />}
      </div>

      <WorkingNode statusLabel={latest?.label ?? "Exploring your dataset…"} />
    </div>
  );
}

/** Collapsible worked duration + progress log on completed, stopped, or failed steps. */
function ReportProgressSummary({
  durationMs,
  progress,
  leading,
  trailing,
}: {
  durationMs?: number | null;
  progress?: readonly ExploreReportProgressItem[];
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const workedLabel = formatWorkedLabel(durationMs);
  const items = progress ?? [];

  if (!leading && !trailing && !workedLabel && items.length === 0) return null;

  if (items.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {leading}
        {workedLabel && (
          <span className="inline-flex items-center gap-1 text-muted-foreground text-xs tabular-nums">
            <Clock className="size-3 shrink-0" aria-hidden="true" />
            <span>{workedLabel}</span>
          </span>
        )}
        {trailing}
      </div>
    );
  }

  const label = workedLabel
    ? `${workedLabel} · ${items.length} ${items.length === 1 ? "step" : "steps"}`
    : `${items.length} ${items.length === 1 ? "step" : "steps"}`;

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex w-full min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {leading}
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className={cn(
              "inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-foreground/70 text-xs transition-colors hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground",
              FOCUS,
            )}
          >
            <Clock className="size-3 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">{label}</span>
            <ChevronRight
              className={cn("size-3 shrink-0 transition-transform duration-150", open && "rotate-90")}
              aria-hidden="true"
            />
          </button>
        </CollapsibleTrigger>
        {trailing}
      </div>
      <CollapsibleContent className="w-full min-w-0">
        <div className="explore-collapsible-enter w-full rounded-xl border border-border bg-card px-3 py-2.5 shadow-2xs dark:border-border/65 dark:bg-muted/25 dark:shadow-none">
          <ExploreProgressTimeline items={items} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Finished (or stopped-with-partial-charts) report presentation in the chat column:
 * - "Made 1 artifact" (or "Stopped" badge when cancelled)
 * - Report title and summary
 * - Clickable artifact card that opens the right panel's Report tab
 */
function ReportChatBlock({
  step,
  item,
  opened,
  canAsk,
  askDisabled,
  onOpenReport,
  onAskAbout,
}: {
  step: ExploreStep;
  item: ThreadChainItem;
  opened: boolean;
  canAsk: boolean;
  askDisabled: boolean;
  onOpenReport: () => void;
  onAskAbout: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const cancelled = isCancelledReportStep(step);
  const report = step.report ?? null;
  const openable = hasOpenableReport(step);
  const summary = useMemo(() => summarizeReportBlocks(report), [report]);
  const countsLabel = formatReportCountsLabel(summary);
  const tableSummary = summarizeStepTables(step);
  const reportTitle = report ? reportHeading(report, item.step.question) : item.title;
  const reportSummary = report?.summary.trim() || "";
  const stepTimeLabel = formatStepTime(step.created_at);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = () => {
    const parts = [reportTitle, reportSummary].filter(Boolean);
    const text = parts.join("\n\n") || step.question;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(() => setCopied(true));
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ReportProgressSummary
        durationMs={step.duration_ms}
        progress={step.progress}
        leading={
          cancelled ? (
            <span
              role="status"
              className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted/70 px-2.5 py-1 text-muted-foreground text-xs"
            >
              <Square className="size-2.5 fill-current" aria-hidden="true" />
              <span>Stopped</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground/75 text-xs dark:text-muted-foreground">
              <FileText className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Made a report</span>
            </span>
          )
        }
        trailing={
          stepTimeLabel ? (
            <time
              dateTime={step.created_at}
              title={step.created_at}
              className="text-[11px] text-muted-foreground tabular-nums"
            >
              {stepTimeLabel}
            </time>
          ) : null
        }
      />

      {openable && (
        <>
          <div className="flex min-w-0 flex-col gap-1.5">
            <h3 className="font-semibold text-base text-foreground leading-snug tracking-tight">{reportTitle}</h3>
            {reportSummary && <ReportMarkdownBlock text={reportSummary} />}
          </div>

          <button
            type="button"
            onClick={onOpenReport}
            aria-pressed={opened}
            aria-label={`Open report ${item.number}: ${reportTitle}`}
            className={cn(
              "group/card flex w-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border bg-card text-left transition-[background-color,border-color,box-shadow,transform] duration-150 ease-out active:scale-[0.995] motion-reduce:transform-none",
              FOCUS,
              opened
                ? "border-indigo-500/45 shadow-sm ring-1 ring-indigo-500/20 dark:border-indigo-400/50 dark:shadow-xs dark:ring-indigo-400/20"
                : "border-border shadow-xs hover:border-foreground/25 hover:bg-card hover:shadow-sm dark:border-border/70 dark:shadow-2xs dark:hover:border-foreground/20 dark:hover:bg-accent/15",
            )}
          >
            <div className="flex min-w-0 items-center justify-between gap-2 border-border/80 border-b bg-secondary/65 px-3.5 py-2 dark:border-border/70 dark:bg-muted/25">
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="size-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                <span className="truncate font-medium text-foreground text-xs">{reportTitle}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-foreground/70 text-xs transition-colors group-hover/card:text-foreground dark:text-muted-foreground">
                <span>{opened ? "Opened" : "Open report"}</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </span>
            </div>

            <div className="flex min-w-0 items-center gap-3 px-3.5 py-3">
              <span className="grid h-12 w-16 shrink-0 grid-cols-1 place-items-center overflow-hidden rounded-lg bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/25 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30">
                {summary.firstChartPlan ? (
                  <ChartThumb plan={summary.firstChartPlan} />
                ) : (
                  <FileText className="size-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                )}
              </span>

              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-medium text-foreground text-sm">
                  {readableTitle(
                    stripProgressLabelMarkdown(summary.firstChartBlock?.title.trim() || reportTitle),
                    summary.firstChartBlock?.evidence?.refined_goal,
                  )}
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
                  <span className="tabular-nums">{cancelled ? `Partial · ${countsLabel}` : countsLabel}</span>
                  {tableSummary.anyExploration && (
                    <span className="shrink-0 rounded bg-muted px-1.5 py-px font-mono text-[10px] text-foreground/80 ring-1 ring-border">
                      exploration
                    </span>
                  )}
                </span>
                {summary.firstChartBlock?.insight?.title && (
                  <span className="line-clamp-1 text-muted-foreground text-xs">
                    Insight: {summary.firstChartBlock.insight.title}
                  </span>
                )}
              </span>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={handleCopy}
              className="h-7 gap-1 px-2 text-foreground/75 text-xs hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
            >
              {copied ? (
                <Check data-icon="inline-start" className="text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy data-icon="inline-start" />
              )}
              <span>{copied ? "Copied" : "Copy"}</span>
            </Button>

            {canAsk && !cancelled && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={askDisabled}
                onClick={onAskAbout}
                className="h-7 gap-1 px-2 text-foreground/75 text-xs hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
              >
                <CornerDownRight data-icon="inline-start" />
                <span>Ask about this</span>
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onOpenReport}
              className="h-7 gap-1 px-2 text-foreground/75 text-xs hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
            >
              <PanelRightOpen data-icon="inline-start" />
              <span>Open report</span>
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Julius-style conversation column:
 * - Centred (max ~760px) when no right panel is open; narrows cleanly to the left column when open
 * - Question bubbles with user's avatar, compact collapsible "Worked m:ss" / code line, clickable result card,
 *   Markdown lead + bullets explanation, and Copy / Ask about this / Open actions
 * - Pending state with "Running 1 step" -> "Generating code" + existing WorkingNode loader
 * - Quiet "Stopped" notice when cancelled (no error card), error cards in flow for real failures
 */
function MetricClarification({
  step,
  disabled,
  onConfirm,
}: {
  step: ExploreStep;
  disabled: boolean;
  onConfirm: (source: string, column: string) => void;
}) {
  const [sourceId, setSourceId] = useState("");
  const [column, setColumn] = useState("");
  const sources = (step.provenance?.loaded_sources ?? []).flatMap((source) => {
    if (typeof source.source_id !== "string" || !Array.isArray(source.columns)) return [];
    const columns = source.columns.filter((value): value is string => typeof value === "string" && value.length > 0);
    return [
      {
        id: source.source_id,
        label: typeof source.resource_name === "string" ? source.resource_name : source.source_id,
        columns,
      },
    ];
  });
  const selected = sources.find((source) => source.id === sourceId);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={sourceId}
        onValueChange={(value) => {
          setSourceId(value);
          setColumn("");
        }}
        disabled={disabled}
      >
        <SelectTrigger aria-label="Select source">
          <SelectValue placeholder="Select source" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {sources.map((source) => (
              <SelectItem key={source.id} value={source.id}>
                {source.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Select value={column} onValueChange={setColumn} disabled={disabled || !selected}>
        <SelectTrigger aria-label="Select metric column">
          <SelectValue placeholder="Select column" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {selected?.columns.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Button
        type="button"
        size="sm"
        disabled={disabled || !isAuthorizedMetricSelection(step, sourceId, column)}
        onClick={() => {
          if (isAuthorizedMetricSelection(step, sourceId, column)) onConfirm(sourceId, column);
        }}
      >
        Confirm metric
      </Button>
    </div>
  );
}

export function ExploreChat({
  revealStepId = null,
  projectId,
  draftStream = null,
  codeStream = null,
  explanationStream = null,
  steps,
  stepsLoading,
  onReloadSteps,
  openedStepId,
  openedReportStepId = null,
  activeCitationKey = null,
  papersEnabled = false,
  papersLoaded = false,
  hasBothSourceKinds = false,
  papersByFileId,
  confirmingCitationKeys,
  panelOpen,
  pending,
  stoppedTurn = null,
  askFailure = null,
  loadConfirmations = [],
  ingestJobs = [],
  canAsk,
  askDisabled,
  hasBrokenSource,
  explainAvailable = true,
  pendingExplainStepIds,
  requestingExplainStepIds,
  onOpenStep,
  onOpenReport,
  onOpenPaperCitation,
  onConfirmPaperCitation,
  onReaskWithScope,
  onOpenSources,
  onAskAboutStep,
  staleClarificationIds,
  onConfirmClarification,
  onExplainStep,
  onRetryStep,
  onCheckPersonalData,
  onEditStep,
  onAskErrorAction,
  onDismissAskFailure,
  onRetryIngest,
  onDismissIngest,
  composer,
}: {
  /** The step just answered in this tab, whose answer is typed out once. */
  revealStepId?: string | null;
  /** The answer the running ask is writing, read only by the part that shows it. */
  draftStream?: DraftStream | null;
  /** The code the running ask's analysis model is writing. */
  codeStream?: DraftStream | null;
  /** The detailed explanation the running ask is writing after its answer. */
  explanationStream?: DraftStream | null;
  projectId?: string;
  userId?: string;
  steps: readonly ExploreStep[];
  stepsLoading: boolean;
  /** Given when the conversation could not be read. */
  onReloadSteps?: () => void;
  openedStepId: string | null;
  openedReportStepId?: string | null;
  activeCitationKey?: string | null;
  papersEnabled?: boolean;
  papersLoaded?: boolean;
  hasBothSourceKinds?: boolean;
  papersByFileId?: ReadonlyMap<string, PaperIndexItem>;
  confirmingCitationKeys?: ReadonlySet<string>;
  panelOpen: boolean;
  pending: PendingExploreStep | null;
  stoppedTurn?: ExploreStoppedTurn | null;
  askFailure?: ExploreAskFailure | null;
  loadConfirmations?: readonly ExploreLoadConfirmation[];
  ingestJobs?: readonly ExploreIngestJob[];
  canAsk: boolean;
  askDisabled: boolean;
  hasBrokenSource: boolean;
  explainAvailable?: boolean;
  pendingExplainStepIds?: ReadonlySet<string>;
  requestingExplainStepIds?: ReadonlySet<string>;
  onOpenStep: (step: ExploreStep) => void;
  onOpenStepCodeLines?: (step: ExploreStep, range: [number, number]) => void;
  onOpenReport?: (step: ExploreStep) => void;
  onOpenPaperCitation?: (step: ExploreStep, citation: PaperCitation) => void;
  onConfirmPaperCitation?: (step: ExploreStep, citation: PaperCitation) => Promise<void> | void;
  onReaskWithScope?: (step: ExploreStep, scope: "data" | "papers") => void;
  onOpenSources?: () => void;
  onAskAboutStep: (step: ExploreStep) => void;
  staleClarificationIds?: ReadonlySet<string>;
  onConfirmClarification?: (step: ExploreStep, source: string, column: string) => void;
  onExplainStep?: (step: ExploreStep) => void;
  onRetryStep: (step: ExploreStep) => void;
  /** Opens the list of columns the answer could not read, then asks again. */
  onCheckPersonalData?: (step: ExploreStep) => void;
  onEditStep: (step: ExploreStep) => void;
  onAskErrorAction?: (action: StudioErrorAction) => void;
  onDismissAskFailure?: () => void;
  onRetryIngest?: (job: ExploreIngestJob) => void;
  onDismissIngest?: (jobId: string) => void;
  composer: ReactNode;
}) {
  const chain = useMemo(() => buildThreadChain(steps), [steps]);
  const numberById = useMemo(() => new Map(chain.map((item) => [item.step.id, item.number])), [chain]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followingRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const lastStep = steps[steps.length - 1] ?? null;
  const lastStepId = lastStep?.id ?? null;
  const lastStepStatus = lastStep?.status ?? null;
  const lastStepExplanationStatus = lastStep?.explanation_status ?? null;
  const lastProgressCount = lastStep?.progress?.length ?? 0;

  // biome-ignore lint/correctness/useExhaustiveDependencies: follow stream on new steps, report progress, explanation arrival, pending state, stopped turn, or errors
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && followingRef.current) {
      el.scrollTo({ top: el.scrollHeight });
    }
  }, [
    steps.length,
    lastStepId,
    lastStepStatus,
    lastStepExplanationStatus,
    lastProgressCount,
    pending?.requestId,
    stoppedTurn?.question,
    askFailure,
  ]);

  // An answer being written (or typed out) grows without a new step: keep the bottom in view
  // while the reader is following it.
  useEffect(() => {
    const el = scrollRef.current;
    const content = el?.firstElementChild;
    if (!el || !content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (followingRef.current) el.scrollTo({ top: el.scrollHeight });
    });
    observer.observe(content);
    observer.observe(el); // the composer growing or shrinking changes the visible height
    return () => observer.disconnect();
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: always re-anchor when a new ask begins
  useLayoutEffect(() => {
    if (pending) {
      followingRef.current = true;
      setShowScrollBottom(false);
    }
  }, [pending?.requestId]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distFromBottom < 64;
    // Only the reader scrolling up stops following; content or the composer resizing does not.
    const scrolledUp = el.scrollTop < lastScrollTopRef.current - 2;
    lastScrollTopRef.current = el.scrollTop;
    if (isNearBottom) followingRef.current = true;
    else if (scrolledUp) followingRef.current = false;
    setShowScrollBottom(!isNearBottom && el.scrollHeight > el.clientHeight + 120);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    followingRef.current = true;
    setShowScrollBottom(false);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion ? "instant" : "smooth" });
  };

  // a loaded dataset is a chip in the composer already
  const openIngestJobs = ingestJobs.filter((job) => job.phase !== "loaded");
  const columnWidthClass = panelOpen ? "max-w-[760px]" : "max-w-[760px]";

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pt-5 pb-8 sm:px-6"
        >
          <div className={cn("mx-auto flex w-full min-w-0 flex-col gap-6", columnWidthClass)}>
            {stepsLoading && steps.length === 0 && (
              <div role="status" aria-label="Loading conversation" className="flex flex-col gap-3">
                <Skeleton className="ml-auto h-9 w-2/3 rounded-2xl" />
                <Skeleton className="h-24 w-full rounded-xl" />
                <Skeleton className="h-4 w-5/6 rounded" />
              </div>
            )}

            {onReloadSteps && steps.length === 0 && (
              <div className="flex flex-col items-center gap-3 py-10 text-center">
                <p className="text-muted-foreground text-sm">This analysis is saved, but it did not load.</p>
                <Button size="sm" variant="outline" onClick={onReloadSteps}>
                  <RotateCw data-icon="inline-start" /> Load again
                </Button>
              </div>
            )}

            {chain.map((item) => {
              const { step } = item;
              const reportStep = isReportStep(step);
              const paperAnswerStep = isPaperAnswerStep(step);
              const unsupportedStep = isUnsupportedStep(step);
              const runningReport = isRunningReportStep(step);
              const failed = step.status === "error";
              const answeredFrom = getStepAnsweredFrom(step);
              const hasPaperContext = papersEnabled ? true : Boolean(step.answered_from);
              const showDataChip = hasPaperContext && answeredFrom === "data";
              const isOpened = panelOpen && openedStepId === step.id;
              // Just answered here: it may reach the list while its waiting turn is still shown.
              const fresh =
                revealStepId === step.id ||
                (pending !== null &&
                  !pending.drafting &&
                  !pending.explaining &&
                  step.question === pending.question &&
                  item === chain[chain.length - 1]);
              const isReportOpened = panelOpen && openedReportStepId === step.id;

              let assistantBody: ReactNode;
              if (step.outcome === "clarification" && step.clarification) {
                assistantBody = (
                  <Alert>
                    <Info />
                    <AlertTitle>More information needed</AlertTitle>
                    <AlertDescription className="flex flex-col gap-2">
                      <span>{step.clarification.question}</span>
                      {step.clarification.choices.map((choice) => (
                        <span key={choice}>{choice}</span>
                      ))}
                      {step.clarification.kind === "metric_definition" ? (
                        <>
                          <MetricClarification
                            step={step}
                            disabled={
                              !canAsk ||
                              askDisabled ||
                              hasBrokenSource ||
                              Boolean(staleClarificationIds?.has(step.id)) ||
                              !onConfirmClarification
                            }
                            onConfirm={(source, column) => onConfirmClarification?.(step, source, column)}
                          />
                          {staleClarificationIds?.has(step.id) && (
                            <span>
                              Sources changed or could not be verified. Remove and reselect the source, choose a
                              specific table when available, then start a new analysis.
                            </span>
                          )}
                        </>
                      ) : (
                        <span>Rephrase your question to start a new analysis.</span>
                      )}
                    </AlertDescription>
                  </Alert>
                );
              } else if (
                step.outcome === "insufficient_evidence" ||
                step.outcome === "permission_denied" ||
                step.verification?.status === "blocked"
              ) {
                assistantBody = (
                  <Alert>
                    <Info />
                    <AlertTitle>
                      {step.outcome === "permission_denied" ? "Access denied" : "Insufficient evidence"}
                    </AlertTitle>
                    <AlertDescription className="flex flex-col items-start gap-2.5">
                      <span>
                        {waitsForPersonalData(step.message)
                          ? personalDataNotice(step.message)
                          : step.message ||
                            step.verification?.reasons.join(" ") ||
                            "This result cannot be published with the available evidence."}
                      </span>
                      {waitsForPersonalData(step.message) && canAsk && onCheckPersonalData && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={askDisabled || hasBrokenSource}
                          onClick={() => onCheckPersonalData(step)}
                        >
                          <ShieldAlert data-icon="inline-start" />
                          Check the columns
                        </Button>
                      )}
                    </AlertDescription>
                  </Alert>
                );
              } else if (unsupportedStep) {
                const noticeText = step.message?.trim() || UNSUPPORTED_STEP_FALLBACK_MESSAGE;
                assistantBody = (
                  <Alert data-step-status="unsupported" className="rounded-xl bg-muted/35">
                    <Info />
                    <AlertTitle>Choose one source to answer</AlertTitle>
                    <AlertDescription className="flex flex-col gap-2.5">
                      <span>{noticeText}</span>
                      {canAsk && onReaskWithScope && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={askDisabled || hasBrokenSource}
                            onClick={() => onReaskWithScope(step, "data")}
                            className="h-7 whitespace-nowrap"
                          >
                            <Database data-icon="inline-start" />
                            Ask with Data
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={askDisabled}
                            onClick={() => onReaskWithScope(step, "papers")}
                            className="h-7 whitespace-nowrap"
                          >
                            <FileText data-icon="inline-start" />
                            Ask with Documents
                          </Button>
                        </div>
                      )}
                    </AlertDescription>
                  </Alert>
                );
              } else if (failed) {
                let fallbackErrorMessage = "The code Data Formulator wrote failed to run.";
                if (reportStep) {
                  fallbackErrorMessage = "The report failed to finish.";
                } else if (paperAnswerStep) {
                  fallbackErrorMessage = "Could not answer this question from the selected documents.";
                }
                let errorMessage = plainStepError(step.message) || fallbackErrorMessage;
                if (step.error_code === "REPORT_TIMEOUT") errorMessage = "The report timed out. Please try again.";
                assistantBody = (
                  <div className="flex min-w-0 flex-col gap-2">
                    {step.progress && step.progress.length > 0 && (
                      <ReportProgressSummary durationMs={step.duration_ms} progress={step.progress} />
                    )}
                    <div
                      role="alert"
                      className="flex min-w-0 flex-col gap-2.5 rounded-xl bg-destructive/10 px-3.5 py-3 text-destructive text-xs leading-relaxed ring-1 ring-destructive/30"
                    >
                      <div className="flex items-start gap-2">
                        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1">{errorMessage}</span>
                      </div>
                      {canAsk && (
                        <div className="flex flex-wrap items-center gap-1.5 pl-6">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={askDisabled || hasBrokenSource}
                            onClick={() => onRetryStep(step)}
                            className="h-6 border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive"
                          >
                            Retry
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            disabled={askDisabled || hasBrokenSource}
                            onClick={() => onEditStep(step)}
                            className="h-6 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          >
                            Edit
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              } else if (runningReport) {
                assistantBody = <RunningReportBlock step={step} />;
              } else if (reportStep) {
                assistantBody = (
                  <ReportChatBlock
                    step={step}
                    item={item}
                    opened={isReportOpened}
                    canAsk={canAsk}
                    askDisabled={askDisabled || hasBrokenSource}
                    onOpenReport={() => (onOpenReport ?? onOpenStep)(step)}
                    onAskAbout={() => onAskAboutStep(step)}
                  />
                );
              } else if (paperAnswerStep) {
                assistantBody = (
                  <ExplorePaperAnswer
                    step={step}
                    reveal={fresh}
                    papersByFileId={papersByFileId}
                    papersLoaded={papersLoaded}
                    activeCitationKey={activeCitationKey}
                    confirmingCitationKeys={confirmingCitationKeys}
                    canAsk={canAsk}
                    askDisabled={askDisabled}
                    canReaskWithData={Boolean(hasBothSourceKinds && canAsk && onReaskWithScope)}
                    onOpenCitation={(targetStep, citation) => onOpenPaperCitation?.(targetStep, citation)}
                    onConfirmCitation={onConfirmPaperCitation}
                    onAskAbout={() => onAskAboutStep(step)}
                    onOpenSources={onOpenSources}
                    onReaskWithData={onReaskWithScope ? () => onReaskWithScope(step, "data") : undefined}
                  />
                );
              } else {
                assistantBody = (
                  <div className="flex min-w-0 flex-col gap-2.5">
                    <StepWorkSummary
                      durationMs={step.duration_ms}
                      createdAt={step.created_at}
                      code={step.code}
                      progress={step.progress}
                      showDataChip={showDataChip}
                    />

                    <ResultArtifactCard item={item} opened={isOpened} onOpen={() => onOpenStep(step)} />

                    <DataAnswerText
                      step={step}
                      takeaway={item.takeaway}
                      fresh={fresh}
                      projectId={projectId}
                      forcePending={pendingExplainStepIds?.has(step.id) ?? false}
                      canExplain={Boolean(canAsk && explainAvailable)}
                      requesting={requestingExplainStepIds?.has(step.id) ?? false}
                      onExplain={onExplainStep ? () => onExplainStep(step) : undefined}
                    />

                    <AnswerActions
                      item={item}
                      canAsk={canAsk}
                      askDisabled={askDisabled || hasBrokenSource}
                      canReaskWithPapers={Boolean(hasBothSourceKinds && canAsk && onReaskWithScope)}
                      onAskAbout={() => onAskAboutStep(step)}
                      onOpen={() => onOpenStep(step)}
                      onReaskWithPapers={onReaskWithScope ? () => onReaskWithScope(step, "papers") : undefined}
                    />
                  </div>
                );
              }

              return (
                <article key={step.id} className="explore-message-enter flex min-w-0 flex-col gap-3">
                  <UserQuestionBubble question={step.question} parentNumber={item.parentNumber} />

                  {assistantBody}
                </article>
              );
            })}

            {pending && (
              <div className="explore-message-enter flex min-w-0 flex-col gap-3">
                <UserQuestionBubble
                  question={pending.question}
                  parentNumber={pending.parentId ? (numberById.get(pending.parentId) ?? null) : null}
                />
                <PendingAnswerBlock
                  startedAtMs={pending.startedAtMs}
                  mode={pending.mode}
                  scope={pending.scope}
                  progress={pending.progress}
                  paperCount={pending.paperCount}
                  drafting={pending.drafting}
                  draftStream={draftStream}
                  coding={pending.coding}
                  codeStream={codeStream}
                  explaining={pending.explaining}
                  explanationStream={explanationStream}
                  stopping={pending.stopping}
                />
              </div>
            )}

            {stoppedTurn && !pending && (
              <div className="explore-message-enter flex min-w-0 flex-col gap-2">
                <UserQuestionBubble
                  question={stoppedTurn.question}
                  parentNumber={stoppedTurn.parentId ? (numberById.get(stoppedTurn.parentId) ?? null) : null}
                />
                <div
                  role="status"
                  className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted/70 px-2.5 py-1 text-muted-foreground text-xs"
                >
                  <Square className="size-2.5 fill-current" aria-hidden="true" />
                  <span>Stopped</span>
                </div>
              </div>
            )}

            {askFailure && !pending && (
              <div className="explore-message-enter flex min-w-0 flex-col gap-2.5">
                {askFailure.question && (
                  <UserQuestionBubble
                    question={askFailure.question}
                    parentNumber={askFailure.parentId ? (numberById.get(askFailure.parentId) ?? null) : null}
                  />
                )}
                {/* what went wrong is said in a toast; here stays what can be done about it */}
                <div className="flex min-w-0 flex-wrap items-center gap-2 text-muted-foreground text-xs">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/70 px-2.5 py-1">
                    <CircleAlert className="size-3" aria-hidden="true" />
                    {askFailure.question ? "Not answered" : "Not done"}
                  </span>
                  <StudioErrorActions actions={askFailure.error.actions} onAction={onAskErrorAction} />
                  {onDismissAskFailure && !askFailure.error.actions.some((a) => a.label === "Dismiss") && (
                    <Button type="button" size="xs" variant="ghost" onClick={onDismissAskFailure}>
                      Dismiss
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {showScrollBottom && (
          <Button
            type="button"
            size="icon-sm"
            variant="secondary"
            aria-label="Scroll to latest"
            onClick={scrollToBottom}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border shadow-sm"
          >
            <ArrowDown className="size-4" />
          </Button>
        )}
      </div>

      <div className="shrink-0 bg-gradient-to-t from-background via-background/95 to-transparent px-4 pt-3 pb-4 sm:px-6">
        <div className={cn("mx-auto w-full", columnWidthClass)}>
          {/* beside the composer, not in the thread: a long conversation would scroll them out of sight */}
          {(loadConfirmations.length > 0 || openIngestJobs.length > 0) && (
            <div className="mb-2 flex max-h-40 flex-col gap-2 overflow-y-auto p-px">
              {loadConfirmations.map((item) => (
                <div
                  key={item.id}
                  className="explore-message-enter flex items-center gap-1.5 text-muted-foreground text-xs"
                >
                  <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="truncate">{item.text}</span>
                </div>
              ))}
              <ExploreIngestList
                jobs={openIngestJobs}
                onRetry={onRetryIngest ?? (() => undefined)}
                onDismiss={onDismissIngest ?? (() => undefined)}
              />
            </div>
          )}
          {composer}
        </div>
      </div>
    </div>
  );
}
