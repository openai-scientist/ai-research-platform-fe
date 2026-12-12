"use client";

import { useMemo } from "react";

import { cn } from "cn";
import { ArrowUpRight, BarChart3, FileText, Square, Table2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import type { ExploreReportChartBlock, ExploreReportTableBlock, ExploreStep } from "@/lib/api/services/fetch-explore";

import { AskChart } from "./ask-chart";
import { ChartInsightSection } from "./explore-chart-insight";
import { type ColumnPercentMode, formatResultCell, inferColumnPercentMode } from "./explore-format";
import { summarizeStepTables } from "./explore-model";
import { stripProgressLabelMarkdown } from "./explore-progress-timeline";
import {
  formatReportCountsLabel,
  insightTargetKey,
  parseReportMarkdown,
  planReportChartBlock,
  resolveReportTableColumns,
  summarizeReportBlocks,
} from "./explore-report";
import { ExploreMarkdownTable, FormattedRichText } from "./explore-rich-text";
import { VerificationDetails } from "./explore-verification";
import { columnMark } from "./thread-tree";

const CARD = "rounded-xl bg-card shadow-2xs ring-1 ring-foreground/10";
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";
const countFormat = new Intl.NumberFormat("en-US");

/** Renders a report markdown block using the existing `FormattedRichText` number/bold formatter. */
export function ReportMarkdownBlock({ text }: { text: string }) {
  const segments = useMemo(() => parseReportMarkdown(text), [text]);
  if (segments.length === 0) return null;

  return (
    <div className="flex min-w-0 flex-col gap-3 text-foreground/90 text-sm leading-relaxed">
      {segments.map((segment, index) => {
        if (segment.kind === "heading") {
          if (segment.level === 2) {
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
              <h3 key={index} className="pt-2 font-semibold text-base text-foreground tracking-tight">
                <FormattedRichText text={segment.text} />
              </h3>
            );
          }
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
            <h4 key={index} className="font-medium text-foreground text-xs uppercase tracking-wide">
              <FormattedRichText text={segment.text} />
            </h4>
          );
        }

        if (segment.kind === "table") {
          // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
          return <ExploreMarkdownTable key={index} table={segment.table} />;
        }

        if (segment.kind === "code") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
            <pre key={index} className="overflow-x-auto rounded-lg bg-muted/60 p-2.5 font-mono text-foreground text-xs">
              <code>{segment.text}</code>
            </pre>
          );
        }

        if (segment.kind === "list") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
            <ul key={index} className="flex list-disc flex-col gap-1 pl-5 marker:text-muted-foreground/70">
              {segment.items.map((item, itemIndex) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown list order
                <li key={itemIndex} className="min-w-0">
                  <FormattedRichText text={item} />
                </li>
              ))}
            </ul>
          );
        }

        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
          <p key={index} className="min-w-0">
            <FormattedRichText text={segment.text} />
          </p>
        );
      })}
    </div>
  );
}

/** One chart card inside a report: clicking the chart opens it in the Result tab (encoding shelf, rows, code). */
function ReportChartCard({
  block,
  chartIndex,
  insightLoading,
  insightUnavailable,
  insightAvailable,
  canExplain,
  onInspect,
  onExplain,
}: {
  block: ExploreReportChartBlock;
  chartIndex: number;
  insightLoading: boolean;
  insightUnavailable: boolean;
  insightAvailable: boolean;
  canExplain: boolean;
  onInspect: () => void;
  onExplain: () => void;
}) {
  const plan = useMemo(() => planReportChartBlock(block), [block]);
  const title = stripProgressLabelMarkdown(block.title.trim() || block.insight?.title.trim() || `Chart ${chartIndex}`);
  const totalRows = block.row_count ?? block.rows.length;

  return (
    <figure className={`flex min-w-0 flex-col gap-3 p-4 ${CARD}`}>
      <button
        type="button"
        onClick={onInspect}
        aria-label={`Inspect chart in Result tab: ${title}`}
        className={cn(
          "group/chart flex w-full min-w-0 cursor-pointer flex-col gap-3 rounded-lg text-left transition-colors",
          FOCUS,
        )}
      >
        <div className="flex min-w-0 items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <figcaption className="truncate font-semibold text-foreground text-sm group-hover/chart:text-primary">
              {chartIndex}. {title}
            </figcaption>
            {totalRows > 0 && (
              <span className="text-muted-foreground text-xs tabular-nums">
                {countFormat.format(totalRows)} {totalRows === 1 ? "row" : "rows"}
              </span>
            )}
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground text-xs transition-colors group-hover/chart:bg-muted group-hover/chart:text-foreground">
            <span className="hidden sm:inline">Inspect</span>
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </span>
        </div>

        {plan ? (
          <div className="min-w-0 overflow-hidden rounded-lg bg-card pt-1">
            <AskChart plan={plan} />
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-4 text-muted-foreground text-xs">
            <span className="inline-flex items-center gap-1.5">
              <BarChart3 className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Open in Result tab to inspect data rows and code</span>
            </span>
            <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
          </div>
        )}
      </button>

      <ChartInsightSection
        insight={block.insight}
        loading={insightLoading}
        unavailable={insightUnavailable}
        featureAvailable={insightAvailable}
        canExplain={canExplain}
        onExplain={onExplain}
      />
    </figure>
  );
}

/** One data table block inside a report. */
function ReportTableCard({ block }: { block: ExploreReportTableBlock }) {
  const columns = useMemo(() => resolveReportTableColumns(block), [block]);
  const percentModes = useMemo(
    () =>
      Object.fromEntries(
        columns.map((column) => [
          column,
          inferColumnPercentMode(
            column,
            block.rows.map((row) => row[column]),
          ),
        ]),
      ) as Record<string, ColumnPercentMode>,
    [block.rows, columns],
  );
  const marks = useMemo(
    () => Object.fromEntries(columns.map((column) => [column, columnMark(column, block.rows)])),
    [block.rows, columns],
  );
  const totalRows = block.row_count ?? block.rows.length;

  return (
    <section aria-label={block.title || "Report table"} className={`flex min-w-0 flex-col overflow-hidden ${CARD}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/25 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Table2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <h3 className="truncate font-semibold text-foreground text-xs">{block.title.trim() || "Table"}</h3>
        </div>
        <span className="text-[11px] text-muted-foreground tabular-nums">
          {countFormat.format(totalRows)} {totalRows === 1 ? "row" : "rows"}
          {columns.length > 0 ? ` × ${columns.length} ${columns.length === 1 ? "col" : "cols"}` : ""}
        </span>
      </div>

      {block.evidence?.chart_unavailable && (
        <p className="px-3.5 pt-2 text-muted-foreground text-xs">
          A chart is not available for this result. The table is shown below.
        </p>
      )}

      {columns.length > 0 && block.rows.length > 0 ? (
        <>
          <div className="max-h-80 min-w-0 overflow-auto">
            <table className="w-auto min-w-full border-separate border-spacing-0 text-xs">
              <thead className="sticky top-0 z-10 bg-card">
                <tr>
                  <th className="h-8 w-9 border-b px-2.5 text-center font-normal text-muted-foreground">#</th>
                  {columns.map((column) => {
                    const mark = marks[column];
                    const right = mark === "#" || mark === "1.2" || (percentModes[column] ?? "none") !== "none";
                    return (
                      <th
                        key={column}
                        scope="col"
                        className={cn(
                          "h-8 whitespace-nowrap border-b px-3 font-medium text-foreground",
                          right ? "text-right" : "text-left",
                        )}
                      >
                        {column}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: report table rows have no stable key
                  <tr key={rowIndex} className="hover:bg-muted/40">
                    <td className="h-8 border-b px-2.5 text-center text-muted-foreground tabular-nums">
                      {rowIndex + 1}
                    </td>
                    {columns.map((column) => {
                      const mark = marks[column];
                      const percentMode = percentModes[column] ?? "none";
                      const cell = formatResultCell(row[column], { columnName: column, percentMode });
                      const right = mark === "#" || mark === "1.2" || percentMode !== "none";
                      return (
                        <td
                          key={column}
                          title={cell.exact ?? undefined}
                          className={cn(
                            "h-8 max-w-56 truncate whitespace-nowrap border-b px-3 text-foreground/90",
                            right ? "text-right font-mono tabular-nums" : "text-left",
                            cell.exact && "cursor-help",
                          )}
                        >
                          {cell.display}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalRows > block.rows.length && (
            <div className="border-t bg-muted/35 px-3 py-1.5 text-[11px] text-muted-foreground tabular-nums">
              Showing {countFormat.format(block.rows.length)} of {countFormat.format(totalRows)} rows
            </div>
          )}
        </>
      ) : (
        <div className="px-4 py-5 text-center text-muted-foreground text-xs">No rows returned for this table.</div>
      )}
    </section>
  );
}

/**
 * Right-panel Report tab view:
 * - Report title, summary, and metadata badges (chart/table counts, exploration part, stopped/partial notice)
 * - Blocks rendered in backend order: markdown (`FormattedRichText`), interactive charts (`AskChart` + insight or
 *   "Explain this chart"), and formatted tables
 * - Clicking any chart opens it in the Result tab (encoding shelf, rows, code)
 */
export function ExploreReportView({
  step,
  stepNumber,
  loadingInsightKeys,
  unavailableInsightKeys,
  insightAvailable = true,
  canExplain = true,
  onInspectChart,
  onExplainChart,
}: {
  step: ExploreStep | null;
  stepNumber?: string | null;
  loadingInsightKeys: ReadonlySet<string>;
  unavailableInsightKeys: ReadonlySet<string>;
  insightAvailable?: boolean;
  canExplain?: boolean;
  onInspectChart: (step: ExploreStep, block: ExploreReportChartBlock) => void;
  onExplainChart: (step: ExploreStep, chartId: string) => void;
}) {
  const report = step?.report ?? null;
  const summary = useMemo(() => summarizeReportBlocks(report), [report]);

  if (!step || !report) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-6">
        <Empty className="border-0 bg-transparent">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText />
            </EmptyMedia>
            <EmptyTitle>No report selected</EmptyTitle>
            <EmptyDescription>
              Switch the composer to Report mode to generate a multi-chart analysis, or click a report card in the
              conversation.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const reportTitle = report.title.trim() || step.question;
  const countsLabel = formatReportCountsLabel(summary);
  const tableSummary = summarizeStepTables(step);
  const isCancelled = step.status === "cancelled";

  let chartCounter = 0;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b bg-background px-3">
        <span className="min-w-0 flex-1 truncate font-medium text-foreground text-xs" title={reportTitle}>
          {reportTitle}
        </span>
        <span className="shrink-0 whitespace-nowrap text-muted-foreground text-xs tabular-nums">{countsLabel}</span>
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <article className="mx-auto flex w-full min-w-0 max-w-[960px] flex-col gap-5 px-4 py-6 sm:px-6">
          <header className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {stepNumber && (
                <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10.5px]">
                  {stepNumber}
                </Badge>
              )}
              <span className="text-muted-foreground text-xs tabular-nums">{countsLabel}</span>
              {tableSummary.anyExploration && (
                <Badge variant="secondary" className="h-5 px-2 font-normal text-[10.5px]">
                  Exploration part
                </Badge>
              )}
              {isCancelled && (
                <Badge variant="secondary" className="h-5 gap-1 px-2 font-normal text-[10.5px]">
                  <Square className="size-2 fill-current" aria-hidden="true" />
                  Stopped · partial report
                </Badge>
              )}
            </div>

            <h2 className="font-semibold text-foreground text-xl leading-snug tracking-tight">{reportTitle}</h2>

            {report.summary.trim() && (
              <div className="text-foreground/90 text-sm leading-relaxed">
                <p className="text-muted-foreground text-xs">Report narrative is not verified.</p>
                <ReportMarkdownBlock text={report.summary} />
              </div>
            )}
          </header>

          {report.blocks.length > 0 ? (
            <div className="flex min-w-0 flex-col gap-4">
              {report.blocks.map((block, index) => {
                if (block.verification?.status === "blocked") {
                  return (
                    <div key={JSON.stringify(block)} className="flex flex-col gap-1">
                      <p>Report block withheld.</p>
                      <VerificationDetails verification={block.verification} />
                    </div>
                  );
                }
                if (block.type === "markdown") {
                  return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: report blocks preserve backend order
                    <div key={`md-${index}`} className="min-w-0">
                      <p className="text-muted-foreground text-xs">Report narrative is not verified.</p>
                      <ReportMarkdownBlock text={block.text} />
                      {block.verification && <VerificationDetails verification={block.verification} />}
                    </div>
                  );
                }

                if (block.type === "chart") {
                  chartCounter += 1;
                  const targetKey = insightTargetKey(step.id, block.chart_id);
                  return (
                    <div key={block.chart_id || `chart-${index}`} className="flex min-w-0 flex-col gap-2">
                      <ReportChartCard
                        key={block.chart_id || `chart-${index}`}
                        block={block}
                        chartIndex={chartCounter}
                        insightLoading={loadingInsightKeys.has(targetKey)}
                        insightUnavailable={unavailableInsightKeys.has(targetKey)}
                        insightAvailable={insightAvailable}
                        canExplain={canExplain}
                        onInspect={() => onInspectChart(step, block)}
                        onExplain={() => onExplainChart(step, block.chart_id)}
                      />
                      {block.verification && <VerificationDetails verification={block.verification} />}
                    </div>
                  );
                }

                if (block.type === "table") {
                  return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: report table blocks preserve backend order
                    <div key={`table-${index}`} className="flex min-w-0 flex-col gap-2">
                      <ReportTableCard block={block} />
                      {block.verification && <VerificationDetails verification={block.verification} />}
                    </div>
                  );
                }

                return null;
              })}
            </div>
          ) : (
            <div className={`px-4 py-6 text-center text-muted-foreground text-xs ${CARD}`}>
              {isCancelled
                ? "This report was stopped before any charts were completed."
                : "This report has no chart or table blocks."}
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
