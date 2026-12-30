"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { ArrowLeft, BarChart3, CalendarDays, Code2, Download, EyeOff, ImageDown } from "lucide-react";
import { toast } from "sonner";

import { CodeBlock } from "@/components/affectui/code-block";
import { Button } from "@/components/ui/button";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import type { ExploreStep } from "@/lib/api/services/fetch-explore";

import { AskChart } from "./ask-chart";
import {
  analyzeChartColumns,
  areEncodingsEqual,
  buildChartSpec,
  type ChartEncoding,
  encodingFromChart,
  planChart,
  readChartEncoding,
  suggestDefaultEncoding,
  withServerFacts,
  writeChartEncoding,
} from "./ask-chart-spec";
import { ChartEncodingShelf } from "./chart-encoding-shelf";
import { ChartInsightSection } from "./explore-chart-insight";
import { DetailedExplanationBlock } from "./explore-detailed-explanation";
import { expandCodeLinesToHighlight } from "./explore-explanation";
import { type ColumnPercentMode, formatResultCell, inferColumnPercentMode, parseExplanation } from "./explore-format";
import {
  buildRowsHiddenSuggestions,
  formatStepSubtitle,
  stepExplanation,
  stepTitle,
  summarizeStepTables,
} from "./explore-model";
import { columnNames } from "./explore-report";
import { FormattedRichText } from "./explore-rich-text";
import { FindingActions } from "./finding-actions";
import { type ColumnMark, csvFileName, toCsv } from "./thread-tree";

const SURFACE = "rounded-xl border border-border/80 bg-muted/20 dark:border-border/65 dark:bg-muted/15";

function TypeMark({ mark }: { mark: ColumnMark }) {
  if (mark === "date") return <CalendarDays className="size-3 shrink-0 text-muted-foreground" aria-label="date" />;
  return <span className="shrink-0 font-mono font-normal text-[10px] text-muted-foreground">{mark}</span>;
}

const count = new Intl.NumberFormat("en-US");

function pngFileName(question: string): string {
  return csvFileName(question).replace(/\.csv$/i, ".png");
}

function downloadCsv(step: ExploreStep) {
  const blob = new Blob([toCsv(step.columns, step.rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = csvFileName(step.question);
  link.click();
  URL.revokeObjectURL(url);
  toast.success("CSV downloaded", { description: link.download });
}

function ExplanationBlock({ text }: { readonly text: string }) {
  const parsed = useMemo(() => parseExplanation(text), [text]);
  if (!parsed.lead) return null;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="font-medium text-[11px] text-muted-foreground">Explanation</span>
      <p className="font-medium text-[15px] text-foreground leading-snug">
        <FormattedRichText text={parsed.lead} />
      </p>
      {parsed.bullets.length > 0 && (
        <ul className="flex list-disc flex-col gap-1.5 pl-4.5 text-foreground/90 text-sm leading-relaxed marker:text-muted-foreground/70">
          {parsed.bullets.map((bullet, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static parsed bullet order
            <li key={index} className="min-w-0">
              <FormattedRichText text={bullet} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One selected step's result in the centre pane. A single toolbar row on top holds the open result tabs (left) and
 * the Code toggle, PNG and CSV downloads (right); below it a centred column (max 960px) shows the chart card with its
 * explanation and interactive encoding shelf, the optional Python code, and the typed result table.
 */
export function StepResult({
  step,
  stepNumber,
  parentNumber,
  projectId,
  tabs = null,
  schemaColumns = [],
  canWrite = false,
  askDisabled = false,
  insightLoading = false,
  insightUnavailable = false,
  insightAvailable = true,
  highlightedCodeLines,
  codeHighlightToken = 0,
  explainAvailable = true,
  explainPending = false,
  explainRequesting = false,
  backToReportLabel = null,
  onBackToReport,
  onExplainChart,
  onExplainStep,
  onSelectCodeLines,
  onAskSuggestion,
}: {
  step: ExploreStep;
  stepNumber: string;
  parentNumber: string | null;
  /** Given when the answer can be taken on into a research run. */
  projectId?: string;
  tabs?: ReactNode;
  schemaColumns?: readonly SchemaColumn[];
  canWrite?: boolean;
  askDisabled?: boolean;
  insightLoading?: boolean;
  insightUnavailable?: boolean;
  insightAvailable?: boolean;
  highlightedCodeLines?: readonly number[];
  codeHighlightToken?: number;
  explainAvailable?: boolean;
  explainPending?: boolean;
  explainRequesting?: boolean;
  backToReportLabel?: string | null;
  onBackToReport?: () => void;
  onExplainChart?: () => void;
  onExplainStep?: () => void;
  onSelectCodeLines?: (range: [number, number]) => void;
  onAskSuggestion?: (question: string) => void;
}) {
  const [codeOpen, setCodeOpen] = useState(() => Boolean(step.code && highlightedCodeLines?.length));
  const [localHighlightLines, setLocalHighlightLines] = useState<number[]>(() =>
    highlightedCodeLines ? [...highlightedCodeLines] : [],
  );
  const [exportingPng, setExportingPng] = useState(false);
  const chartCaptureRef = useRef<HTMLDivElement>(null);
  const codeBlockRef = useRef<HTMLDivElement>(null);
  const [scrollCodeSeq, setScrollCodeSeq] = useState(0);

  useEffect(() => {
    if (codeHighlightToken <= 0 || !highlightedCodeLines || highlightedCodeLines.length === 0 || !step.code) return;
    setLocalHighlightLines([...highlightedCodeLines]);
    setCodeOpen(true);
    setScrollCodeSeq((seq) => seq + 1);
  }, [codeHighlightToken, highlightedCodeLines, step.code]);

  useEffect(() => {
    if (!codeOpen || scrollCodeSeq === 0) return;
    const container = codeBlockRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>("[data-marked]") ?? container;
    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [codeOpen, scrollCodeSeq]);

  const handleOpenCodeLines = (range: [number, number]) => {
    const lines = expandCodeLinesToHighlight(range, step.code);
    if (lines.length === 0) return;
    setLocalHighlightLines(lines);
    setCodeOpen(true);
    setScrollCodeSeq((seq) => seq + 1);
    onSelectCodeLines?.(range);
  };

  const rowsHidden = step.rows_hidden === true;
  const basePlan = useMemo(() => planChart(step.chart, step.columns, step.rows), [step]);
  const defaultEncoding = useMemo(
    () => encodingFromChart(step.chart, step.columns, step.rows),
    [step.chart, step.columns, step.rows],
  );
  const suggestedEncoding = useMemo(
    () => (rowsHidden || defaultEncoding ? null : suggestDefaultEncoding(step.columns, step.rows, schemaColumns)),
    [rowsHidden, defaultEncoding, step.columns, step.rows, schemaColumns],
  );
  const columnInfos = useMemo(
    () => analyzeChartColumns(step.columns, step.rows, schemaColumns),
    [step.columns, step.rows, schemaColumns],
  );

  const [encodingOverride, setEncodingOverride] = useState<ChartEncoding | null>(null);

  useEffect(() => {
    if (rowsHidden) {
      setEncodingOverride(null);
      return;
    }
    const stored = readChartEncoding(step.id, step.columns);
    if (stored && buildChartSpec(step.columns, step.rows, stored, schemaColumns)) {
      setEncodingOverride(stored);
    } else {
      setEncodingOverride(null);
    }
  }, [step.id, step.columns, step.rows, rowsHidden, schemaColumns]);

  const activeEncoding = rowsHidden ? defaultEncoding : (encodingOverride ?? defaultEncoding);
  const activePlan = useMemo(() => {
    if (rowsHidden) return basePlan;
    if (!activeEncoding) return basePlan;
    const built = buildChartSpec(step.columns, step.rows, activeEncoding, schemaColumns);
    return withServerFacts(built, activeEncoding, step.chart) ?? basePlan;
  }, [rowsHidden, activeEncoding, step.columns, step.rows, step.chart, schemaColumns, basePlan]);

  const isEncodingModified =
    !rowsHidden && encodingOverride !== null && !areEncodingsEqual(encodingOverride, defaultEncoding);

  const handleEncodingChange = (next: ChartEncoding) => {
    if (rowsHidden) return;
    if (areEncodingsEqual(next, defaultEncoding)) {
      setEncodingOverride(null);
      writeChartEncoding(step.id, null);
      return;
    }
    setEncodingOverride(next);
    writeChartEncoding(step.id, next);
  };

  const handleResetEncoding = () => {
    setEncodingOverride(null);
    writeChartEncoding(step.id, null);
  };

  const handleDownloadPng = async () => {
    const node = chartCaptureRef.current;
    if (!node || !activePlan) return;
    setExportingPng(true);
    try {
      const { toPng } = await import("html-to-image");
      const bg = getComputedStyle(node).backgroundColor;
      const dataUrl = await toPng(node, {
        backgroundColor: bg && bg !== "rgba(0, 0, 0, 0)" ? bg : undefined,
        pixelRatio: 2,
      });
      const fileName = pngFileName(step.question);
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = fileName;
      link.click();
      toast.success("PNG downloaded", { description: fileName });
    } catch {
      toast.error("Couldn't export the chart as PNG.");
    } finally {
      setExportingPng(false);
    }
  };

  const marks = useMemo(
    () => Object.fromEntries(columnInfos.map((info) => [info.name, info.mark])) as Record<string, ColumnMark>,
    [columnInfos],
  );
  const percentModes = useMemo(
    () =>
      Object.fromEntries(
        step.columns.map((column) => [
          column,
          inferColumnPercentMode(
            column,
            step.rows.map((row) => row[column]),
          ),
        ]),
      ) as Record<string, ColumnPercentMode>,
    [step.columns, step.rows],
  );

  const title = stepTitle(step);
  const explanation = stepExplanation(step);
  const tableSummary = summarizeStepTables(step);
  const isExplore = tableSummary.anyExploration;
  const subtitle = formatStepSubtitle({
    stepNumber,
    parentNumber,
    part: tableSummary.part,
    rowsRead: tableSummary.totalRowsRead,
    tableCount: tableSummary.tableCount,
  });
  const total = step.row_count ?? step.rows.length;
  const rowsHiddenMessage =
    step.message && step.message.trim().length > 0
      ? step.message
      : "This answer is the table itself; ask for a summary, a grouping or a chart.";
  const hiddenSuggestions = useMemo(
    () => (rowsHidden ? buildRowsHiddenSuggestions(schemaColumns, step.columns) : []),
    [rowsHidden, schemaColumns, step.columns],
  );

  const subtitleRow = (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
      {subtitle}
      {isExplore && (
        <span className="inline-flex h-5 items-center rounded-full bg-muted px-2 font-medium text-[11px] text-foreground/80">
          Exploration part
        </span>
      )}
    </span>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b bg-background px-3">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {onBackToReport && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onBackToReport}
              className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-muted-foreground text-xs hover:text-foreground"
            >
              <ArrowLeft data-icon="inline-start" />
              <span>{backToReportLabel ?? "Report"}</span>
            </Button>
          )}
          <div className="min-w-0 flex-1">
            {tabs ?? (
              <span className="block truncate font-medium text-foreground text-xs" title={title}>
                {title}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!activePlan && suggestedEncoding && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleEncodingChange(suggestedEncoding)}
              className="h-7"
            >
              <BarChart3 data-icon="inline-start" />
              Chart
            </Button>
          )}
          {step.code && (
            <Button
              type="button"
              variant={codeOpen ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={codeOpen}
              onClick={() => setCodeOpen((open) => !open)}
              className="h-7"
            >
              <Code2 data-icon="inline-start" />
              Code
            </Button>
          )}
          {activePlan && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={exportingPng}
              onClick={() => void handleDownloadPng()}
              className="h-7"
            >
              <ImageDown data-icon="inline-start" />
              PNG
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={rowsHidden || step.rows.length === 0}
            onClick={() => downloadCsv(step)}
            className="h-7"
          >
            <Download data-icon="inline-start" />
            CSV
          </Button>
        </div>
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden" role="tabpanel">
        <div className="mx-auto flex w-full min-w-0 max-w-[960px] flex-col gap-5 px-4 py-5 sm:px-6">
          {activePlan ? (
            <figure className="flex min-w-0 flex-col gap-3.5">
              <figcaption className="flex flex-col gap-1">
                <b className="font-semibold text-[15px] text-foreground leading-snug">{title}</b>
                {subtitleRow}
              </figcaption>
              {explanation && <ExplanationBlock text={explanation} />}
              <div className={`flex min-w-0 flex-col gap-3 p-3.5 ${SURFACE}`}>
                {/* Averages of neighbouring rows cannot be counted or grouped another way. */}
                {activeEncoding && !basePlan?.averaged && (
                  <ChartEncodingShelf
                    encoding={activeEncoding}
                    columnInfos={columnInfos}
                    rows={step.rows}
                    disabled={rowsHidden}
                    isModified={isEncodingModified}
                    onChange={handleEncodingChange}
                    onReset={handleResetEncoding}
                  />
                )}
                <div ref={chartCaptureRef} className="min-w-0 overflow-hidden rounded-lg bg-card p-1.5">
                  <AskChart
                    plan={activePlan}
                    rowsBehind={step.row_count ?? undefined}
                    names={columnNames(step.refined_goal)}
                  />
                </div>
                <ChartInsightSection
                  insight={step.insight}
                  loading={insightLoading}
                  unavailable={insightUnavailable}
                  featureAvailable={insightAvailable}
                  canExplain={canWrite}
                  onExplain={onExplainChart}
                />
              </div>
            </figure>
          ) : (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-col gap-1">
                <b className="font-semibold text-[15px] text-foreground leading-snug">{title}</b>
                {subtitleRow}
              </div>
              {explanation && <ExplanationBlock text={explanation} />}
            </div>
          )}

          {codeOpen && step.code && (
            <div ref={codeBlockRef} className="min-w-0">
              <CodeBlock
                code={step.code}
                language="python"
                showLineNumbers
                highlightLines={localHighlightLines.length > 0 ? localHighlightLines : undefined}
                maxHeight={360}
              />
            </div>
          )}

          <DetailedExplanationBlock
            step={step}
            canExplain={canWrite}
            explainAvailable={explainAvailable}
            forcePending={explainPending}
            requesting={explainRequesting}
            onExplain={onExplainStep}
            onOpenCodeLines={step.code ? handleOpenCodeLines : undefined}
          />

          {rowsHidden && (
            <div role="status" className={`flex flex-col gap-3 px-4 py-3.5 ${SURFACE}`}>
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
                  <EyeOff className="size-3.5" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="font-medium text-foreground text-xs">{count.format(total)} rows · table hidden</p>
                  <p className="text-muted-foreground text-xs leading-relaxed">{rowsHiddenMessage}</p>
                </div>
              </div>
              {hiddenSuggestions.length > 0 && onAskSuggestion && (
                <div className="flex flex-wrap gap-2 pl-8.5">
                  {hiddenSuggestions.map((suggestion) => (
                    <Button
                      key={suggestion}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canWrite || askDisabled}
                      onClick={() => onAskSuggestion(suggestion)}
                      className="h-auto whitespace-normal rounded-full bg-background px-3 py-1 font-normal text-xs"
                    >
                      {suggestion}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!rowsHidden && step.rows.length > 0 && (
            <div className="flex w-fit min-w-0 max-w-full flex-col overflow-hidden rounded-xl border border-border/80 bg-background/60 dark:border-border/65">
              <div className="max-h-96 min-w-0 overflow-auto">
                <table className="w-auto min-w-full border-separate border-spacing-0 text-sm">
                  <thead className="sticky top-0 z-10 bg-muted/70 backdrop-blur-xs dark:bg-muted/45">
                    <tr>
                      <th className="h-9 w-10 border-b px-3 text-center font-normal text-muted-foreground text-xs">
                        #
                      </th>
                      {step.columns.map((column) => {
                        const mark = marks[column];
                        const right = mark === "#" || mark === "1.2";
                        return (
                          <th
                            key={column}
                            scope="col"
                            className={`h-9 whitespace-nowrap border-b px-3 font-medium text-foreground text-xs ${right ? "text-right" : "text-left"}`}
                          >
                            <span className={`inline-flex items-center gap-1.5 ${right ? "flex-row-reverse" : ""}`}>
                              <TypeMark mark={mark} />
                              {column}
                            </span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {step.rows.map((row, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: result rows have no stable key
                      <tr key={index} className="hover:bg-muted/45">
                        <td className="h-9 border-b px-3 text-center text-muted-foreground text-xs tabular-nums">
                          {index + 1}
                        </td>
                        {step.columns.map((column) => {
                          const mark = marks[column];
                          const percentMode = percentModes[column] ?? "none";
                          const cell = formatResultCell(row[column], { columnName: column, percentMode });
                          const right = mark === "#" || mark === "1.2" || percentMode !== "none";
                          return (
                            <td
                              key={column}
                              title={cell.exact ?? undefined}
                              className={`h-9 whitespace-nowrap border-b px-3 text-xs ${right ? "text-right font-mono tabular-nums" : "text-left"} ${cell.exact ? "cursor-help" : ""}`}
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
              <div className="border-t bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                {count.format(step.rows.length)} of {count.format(total)} rows
              </div>
            </div>
          )}

          {!rowsHidden && step.rows.length === 0 && (
            <div className="border-border/75 border-t py-6 text-center text-muted-foreground text-sm">
              The query returned no rows.
            </div>
          )}

          {projectId && canWrite && <FindingActions projectId={projectId} step={step} />}
        </div>
      </div>
    </div>
  );
}
