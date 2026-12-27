import type { AskRow, FormulatorChart } from "@/lib/api/services/fetch-data-ask";
import type {
  ExploreChartSpec,
  ExploreReport,
  ExploreReportChartBlock,
  ExploreReportTableBlock,
  ExploreStep,
  ExploreStepKind,
} from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

import {
  analyzeChartColumns,
  buildChartSpec,
  type ChartPlan,
  encodedField,
  planChart,
  suggestDefaultEncoding,
} from "./ask-chart-spec";
import { normalizeCollapsedGfmTables, type ParsedMarkdownTable, parseGfmTableAt } from "./explore-markdown-tables";

/** Returns `"report"` or `"answer"`, defaulting defensively to `"answer"` when `kind` is absent. */
export function getStepKind(step: Pick<ExploreStep, "kind"> | null | undefined): ExploreStepKind {
  return step?.kind === "report" ? "report" : "answer";
}

export function isReportStep(step: Pick<ExploreStep, "kind"> | null | undefined): boolean {
  return getStepKind(step) === "report";
}

export function isRunningReportStep(step: Pick<ExploreStep, "kind" | "status"> | null | undefined): boolean {
  return isReportStep(step) && step?.status === "running";
}

export function isCancelledReportStep(step: Pick<ExploreStep, "kind" | "status"> | null | undefined): boolean {
  return isReportStep(step) && step?.status === "cancelled";
}

/** True when a report step can be opened in the Report panel (has report content or finished/cancelled report). */
export function hasOpenableReport(step: Pick<ExploreStep, "kind" | "status" | "report"> | null | undefined): boolean {
  if (!step || !isReportStep(step)) return false;
  if (!step.report) return false;
  return step.report.blocks.length > 0 || Boolean(step.report.title.trim()) || Boolean(step.report.summary.trim());
}

/** True when an endpoint returned 404 (defensive signal that the new backend route is not live yet). */
export function isRouteUnavailableError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.status === 404 || error.code === "NOT_FOUND";
  }
  return false;
}

/** True when `POST .../insight` returned 422 `INSIGHT_UNAVAILABLE`. */
export function isInsightUnavailableError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.code === "INSIGHT_UNAVAILABLE" || (error.status === 422 && error.code !== "VALIDATION_ERROR");
  }
  return false;
}

/** True when `POST .../steps/{id}/cancel` reported that the step is no longer running. */
export function isStepNotRunningError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.code === "STEP_NOT_RUNNING" || error.status === 404;
  }
  return false;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function extractVegaMarkType(rawMark: unknown): string | null {
  if (typeof rawMark === "string" && rawMark.trim()) return rawMark.trim().toLowerCase();
  if (isPlainRecord(rawMark) && typeof rawMark.type === "string" && rawMark.type.trim()) {
    return rawMark.type.trim().toLowerCase();
  }
  return null;
}

function mapVegaMarkToChartType(mark: string): string {
  if (mark === "bar" || mark === "rect") return "Bar Chart";
  if (mark === "line") return "Line Chart";
  if (mark === "area") return "Area Chart";
  if (mark === "point" || mark === "circle" || mark === "square" || mark === "tick") return "Scatter Plot";
  return mark;
}

function extractVegaTitle(rawTitle: unknown): string | null {
  if (typeof rawTitle === "string" && rawTitle.trim()) return rawTitle.trim();
  if (isPlainRecord(rawTitle) && typeof rawTitle.text === "string" && rawTitle.text.trim()) {
    return rawTitle.text.trim();
  }
  return null;
}

function deriveEffectiveColumns(columns: readonly string[], rows: readonly AskRow[]): readonly string[] {
  if (columns.length > 0) return columns;
  if (rows.length > 0) return Object.keys(rows[0] ?? {});
  return [];
}

function extractVegaDataRows(rawSpec: Record<string, unknown>): AskRow[] | null {
  if (isPlainRecord(rawSpec.data) && Array.isArray(rawSpec.data.values)) {
    const rows = rawSpec.data.values.filter(isPlainRecord);
    return rows.length > 0 ? rows : null;
  }
  return null;
}

/**
 * Normalizes either a native `FormulatorChart` or a Vega-Lite spec (including single-view and layered specs,
 * plus horizontal bar charts where `x` is quantitative and `y` is categorical) into a `FormulatorChart`
 * consumable by the existing `planChart` / `AskChart` / `ChartEncodingShelf` pipeline.
 */
export function normalizeChartToFormulator(
  chart: ExploreChartSpec | null | undefined,
  columns: readonly string[],
  rows: readonly AskRow[],
): FormulatorChart | null {
  if (!chart || !isPlainRecord(chart)) return null;

  // Already a Data Formulator chart spec
  if (typeof chart.chart_type === "string" && isPlainRecord(chart.encodings)) {
    return chart as FormulatorChart;
  }

  // Extract mark + encoding from top-level Vega-Lite spec or first visual layer
  let mark = extractVegaMarkType(chart.mark);
  let encoding: Record<string, unknown> = isPlainRecord(chart.encoding) ? { ...chart.encoding } : {};

  if ((!mark || Object.keys(encoding).length === 0) && Array.isArray(chart.layer)) {
    for (const layerItem of chart.layer) {
      if (!isPlainRecord(layerItem)) continue;
      const layerMark = extractVegaMarkType(layerItem.mark);
      if (layerMark === "text" || layerMark === "rule") continue;
      if (!mark && layerMark) mark = layerMark;
      if (isPlainRecord(layerItem.encoding)) {
        encoding = { ...encoding, ...layerItem.encoding };
      }
      if (mark && (encoding.x || encoding.y)) break;
    }
  }

  if (!mark) return null;

  const vegaRows = extractVegaDataRows(chart);
  const effectiveRows = rows.length > 0 ? rows : (vegaRows ?? []);
  const effectiveColumns = deriveEffectiveColumns(columns, effectiveRows);

  let xChannel = encoding.x;
  let yChannel = encoding.y;
  const xField = encodedField(xChannel);
  const yField = encodedField(yChannel);

  // Horizontal bar/line/area charts in Vega-Lite put categories on y and measure on x;
  // swap x/y when x is numeric and y is categorical so Recharts draws a valid chart.
  if (xField && yField && effectiveRows.length > 0) {
    const infos = analyzeChartColumns(effectiveColumns, effectiveRows);
    const xInfo = infos.find((item) => item.name === xField);
    const yInfo = infos.find((item) => item.name === yField);
    if (xInfo?.isNumeric && yInfo && !yInfo.isNumeric) {
      const tmp = xChannel;
      xChannel = yChannel;
      yChannel = tmp;
    }
  }

  const normalizedEncodings: Record<string, unknown> = {};
  if (xChannel !== undefined) normalizedEncodings.x = xChannel;
  if (yChannel !== undefined) normalizedEncodings.y = yChannel;
  if (encoding.color !== undefined) normalizedEncodings.color = encoding.color;

  const title = extractVegaTitle(chart.title);
  return {
    chart_type: mapVegaMarkToChartType(mark),
    encodings: normalizedEncodings,
    config: title ? { title } : {},
    ...(vegaRows ? { data: vegaRows } : {}),
  };
}

/** Plans a `ChartPlan` for a report chart block, supporting Vega-Lite specs, Formulator specs, and fallback encodings. */
export function planReportChartBlock(
  block: Pick<ExploreReportChartBlock, "chart" | "columns" | "rows">,
): ChartPlan | null {
  const normalized = normalizeChartToFormulator(block.chart, block.columns, block.rows);
  const effectiveRows = block.rows.length > 0 ? block.rows : (normalized?.data ?? []);
  const effectiveColumns = deriveEffectiveColumns(block.columns, effectiveRows);

  const planned = planChart(normalized, effectiveColumns, effectiveRows);
  if (planned) return planned;

  const fallbackEncoding = suggestDefaultEncoding(effectiveColumns, effectiveRows);
  if (!fallbackEncoding) return null;
  return buildChartSpec(effectiveColumns, effectiveRows, fallbackEncoding);
}

/** Synthesizes an `ExploreStep` representing one chart block inside a report so `StepResult` can inspect it fully. */
export function reportChartBlockToStep(reportStep: ExploreStep, block: ExploreReportChartBlock): ExploreStep {
  const normalizedChart = normalizeChartToFormulator(block.chart, block.columns, block.rows);
  const effectiveRows = block.rows.length > 0 ? block.rows : (normalizedChart?.data ?? []);
  const effectiveColumns = [...deriveEffectiveColumns(block.columns, effectiveRows)];

  return {
    ...reportStep,
    id: `${reportStep.id}::${block.chart_id}`,
    kind: "answer",
    status: "ok",
    question: block.title || reportStep.question,
    rows: effectiveRows,
    rows_hidden: false,
    row_count: block.row_count ?? effectiveRows.length,
    columns: effectiveColumns,
    chart: normalizedChart,
    code: block.code ?? null,
    explanation: null,
    explanation_status: block.explanation_status ?? null,
    explanation_detail: block.explanation_detail ?? null,
    insight: block.insight ?? null,
    refined_goal: block.title
      ? { title: block.title, field_display_names: columnNames(block.evidence?.refined_goal) }
      : reportStep.refined_goal,
    report: null,
    progress: [],
  };
}

export interface ReportBlocksSummary {
  chartCount: number;
  tableCount: number;
  markdownCount: number;
  firstChartBlock: ExploreReportChartBlock | null;
  firstChartPlan: ChartPlan | null;
}

const OPENING_HEADING = /^\s*#{1,2}[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n|$)/;

const plainHeading = (text: string) => text.replace(/\*\*|__|`/g, "").trim();

/** The heading the report wrote for itself. Its `title` is only the request ("Write a report …"). */
export function reportHeading(report: Pick<ExploreReport, "title" | "blocks">, question: string): string {
  const opening = report.blocks[0];
  const written = opening?.type === "markdown" ? opening.text.match(OPENING_HEADING)?.[1] : null;
  const title = report.title.trim();
  if (title && title.toLowerCase() !== question.trim().toLowerCase()) return title;
  return (written && plainHeading(written)) || title || question;
}

/** The first block without the heading and the paragraph already shown at the top of the report. */
export function withoutRepeatedOpening(text: string, title: string, summary: string): string {
  const heading = text.match(OPENING_HEADING);
  const body = (heading && plainHeading(heading[1]) === title ? text.slice(heading[0].length) : text).trimStart();
  const shown = summary.trim();
  return shown && body.startsWith(shown) ? body.slice(shown.length).trimStart() : body;
}

/** Readable column names given with an answer's chart, if any. */
export function columnNames(goal: unknown): Record<string, string> | undefined {
  const names = goal && typeof goal === "object" ? (goal as Record<string, unknown>).field_display_names : null;
  if (!names || typeof names !== "object") return undefined;
  return Object.fromEntries(
    Object.entries(names).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""),
  );
}

/** Summarizes a report's blocks for the chat artifact card and resolves the first plannable chart for its thumbnail. */
export function summarizeReportBlocks(report: ExploreReport | null | undefined): ReportBlocksSummary {
  if (!report) {
    return {
      chartCount: 0,
      tableCount: 0,
      markdownCount: 0,
      firstChartBlock: null,
      firstChartPlan: null,
    };
  }

  let chartCount = 0;
  let tableCount = 0;
  let markdownCount = 0;
  let firstChartBlock: ExploreReportChartBlock | null = null;
  let firstChartPlan: ChartPlan | null = null;

  for (const block of report.blocks) {
    if (block.type === "chart") {
      chartCount += 1;
      if (!firstChartBlock) firstChartBlock = block;
      if (!firstChartPlan) {
        const plan = planReportChartBlock(block);
        if (plan) {
          firstChartBlock = block;
          firstChartPlan = plan;
        }
      }
    } else if (block.type === "table") {
      tableCount += 1;
    } else if (block.type === "markdown") {
      markdownCount += 1;
    }
  }

  return {
    chartCount,
    tableCount,
    markdownCount,
    firstChartBlock,
    firstChartPlan,
  };
}

/** Formats a compact `"4 charts · 1 table"` summary line for report cards and headers. */
export function formatReportCountsLabel(summary: Pick<ReportBlocksSummary, "chartCount" | "tableCount">): string {
  const parts: string[] = [];
  if (summary.chartCount > 0) {
    parts.push(`${summary.chartCount} ${summary.chartCount === 1 ? "chart" : "charts"}`);
  }
  if (summary.tableCount > 0) {
    parts.push(`${summary.tableCount} ${summary.tableCount === 1 ? "table" : "tables"}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "Summary report";
}

/** Resolves effective columns for a report table block when `columns` is omitted. */
export function resolveReportTableColumns(block: Pick<ExploreReportTableBlock, "columns" | "rows">): string[] {
  if (block.columns.length > 0) return block.columns;
  if (block.rows.length > 0) return Object.keys(block.rows[0] ?? {});
  return [];
}

export type ReportMarkdownSegment =
  | { kind: "heading"; level: 2 | 3; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "table"; table: ParsedMarkdownTable }
  | { kind: "code"; text: string };

const HEADING_RE = /^(#{1,6})\s+(.+)$/;
const LIST_ITEM_RE = /^(?:[-*•]|\d+[.)])\s+(.+)$/;
const REPORT_FENCE_RE = /^(`{3,}|~{3,})/;

/**
 * Splits a report markdown block into structured headings, paragraphs, bullet lists,
 * GFM tables (including collapsed single-line tables), and fenced code blocks.
 */
export function parseReportMarkdown(text: string): ReportMarkdownSegment[] {
  const normalized = normalizeCollapsedGfmTables(text);
  const lines = normalized.split(/\r?\n/);
  const segments: ReportMarkdownSegment[] = [];
  let paragraphLines: string[] = [];
  let listItems: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    segments.push({ kind: "paragraph", text: paragraphLines.join(" ") });
    paragraphLines = [];
  };

  const flushList = () => {
    if (listItems.length === 0) return;
    segments.push({ kind: "list", items: listItems });
    listItems = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const fenceMatch: RegExpExecArray | null = REPORT_FENCE_RE.exec(trimmed);
    if (fenceMatch !== null) {
      flushParagraph();
      flushList();
      const fenceMarker = fenceMatch[1];
      const fenceChar = fenceMarker[0];
      const codeLines: string[] = [];
      let cursor = i + 1;
      while (cursor < lines.length) {
        const closeMatch: RegExpExecArray | null = REPORT_FENCE_RE.exec(lines[cursor].trim());
        if (closeMatch !== null && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceMarker.length) {
          break;
        }
        codeLines.push(lines[cursor]);
        cursor += 1;
      }
      segments.push({ kind: "code", text: codeLines.join("\n") });
      i = cursor;
      continue;
    }

    const parsedTable = parseGfmTableAt(lines, i);
    if (parsedTable) {
      flushParagraph();
      flushList();
      segments.push({ kind: "table", table: parsedTable.table });
      i = parsedTable.nextIndex - 1;
      continue;
    }

    const headingMatch: RegExpExecArray | null = HEADING_RE.exec(trimmed);
    if (headingMatch !== null) {
      flushParagraph();
      flushList();
      const level = headingMatch[1].length <= 2 ? 2 : 3;
      segments.push({ kind: "heading", level, text: headingMatch[2].trim() });
      continue;
    }

    const listMatch: RegExpExecArray | null = LIST_ITEM_RE.exec(trimmed);
    if (listMatch !== null) {
      flushParagraph();
      listItems.push(listMatch[1].trim());
      continue;
    }

    if (listItems.length > 0) {
      listItems[listItems.length - 1] = `${listItems[listItems.length - 1]} ${trimmed}`;
    } else {
      paragraphLines.push(trimmed);
    }
  }

  flushParagraph();
  flushList();
  return segments;
}

/** Unique lookup key for tracking per-chart insight loading / 422 unavailable state. */
export function insightTargetKey(stepId: string, chartId?: string | null): string {
  return chartId ? `${stepId}::${chartId}` : stepId;
}

/** Parses a step's `started_at` or `created_at` ISO timestamp into epoch ms, falling back to `fallbackMs`. */
export function resolveStepStartedAtMs(
  step: Pick<ExploreStep, "started_at" | "created_at"> | null | undefined,
  fallbackMs: number = Date.now(),
): number {
  const iso = step?.started_at ?? step?.created_at;
  if (iso) {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallbackMs;
}
