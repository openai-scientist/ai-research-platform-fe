import type { AskRow, FormulatorChart, SchemaColumn } from "@/lib/api/services/fetch-data-ask";

import { fitTrend, readTrends, type TrendFit, type TrendMethod, trendFromConfig } from "./chart-trend";
import { type ColumnMark, columnMark } from "./thread-tree";

export type ChartKind = "bar" | "line" | "area" | "scatter" | "dot" | "hist" | "box";

export type ChartAggregate = "none" | "sum" | "mean" | "count" | "min" | "max";

export type ChartSort = "none" | "x" | "y_asc" | "y_desc";

export interface ChartEncoding {
  kind: ChartKind;
  x: string;
  y: string;
  color: string | null;
  aggregate: ChartAggregate;
  sort: ChartSort;
  stacked?: boolean;
  /** The line drawn through a scatter's points, when the answer asked for one. */
  trend?: { method: TrendMethod; order: number } | null;
}

export interface ChartColumnInfo {
  name: string;
  mark: ColumnMark;
  isNumeric: boolean;
  distinctCount: number;
}

export interface ChartEncodingChip {
  channel: string;
  field: string;
}

export interface ChartSeries {
  /** The key this series' values sit under in each `data` row. */
  key: string;
  label: string;
}

export interface ChartPlan {
  kind: ChartKind;
  xKey: string;
  yKey: string;
  /** Display title for the Y axis (e.g. `mean(alcohol)` when aggregated). */
  yLabel?: string;
  /** More than one when a `color` field splits the values into groups. */
  series: ChartSeries[];
  /** Bars of one x stacked on each other rather than side by side. */
  stacked: boolean;
  data: Record<string, string | number | null>[];
  /** Scatter only: one fitted line per series that has enough points. */
  trends?: { key: string; label: string; fit: TrendFit }[];
  /** Scatter only: each point is the average of neighbouring rows. */
  averaged?: boolean;
}

/** Past this many groups the colors stop being tellable apart, so the chart is left out. */
export const MAX_CHART_SERIES = 8;

/** Past this many categories the boxes are too thin to read. */
export const MAX_CHART_BOXES = 24;

export const ALL_CHART_KINDS: readonly ChartKind[] = ["bar", "dot", "line", "area", "scatter", "hist", "box"];
export const CHART_AGGREGATES: readonly ChartAggregate[] = ["none", "sum", "mean", "count", "min", "max"];
export const CHART_SORTS: readonly ChartSort[] = ["none", "x", "y_asc", "y_desc"];

/** Every chart Data Formulator may name, by the drawing here that says the same thing. First match wins. */
const KIND_BY_TYPE: [RegExp, ChartKind][] = [
  [/regress|trend/i, "scatter"],
  [/histogram|density/i, "hist"],
  [/box ?plot|strip/i, "box"],
  [/lollipop|ranged dot/i, "dot"],
  [/bar|column|pie|donut|rose|radar|pyramid|waterfall|heatmap/i, "bar"],
  [/stream/i, "area"],
  [/bump/i, "line"],
  [/line/i, "line"],
  [/area/i, "area"],
  [/scatter|point|dot/i, "scatter"],
];

/** Human-readable short label for each switchable chart type. */
export const CHART_KIND_LABEL: Record<ChartKind, string> = {
  bar: "Bar",
  dot: "Dot",
  line: "Line",
  area: "Area",
  scatter: "Scatter",
  hist: "Histogram",
  box: "Box",
};

export const CHART_AGGREGATE_LABEL: Record<ChartAggregate, string> = {
  none: "None",
  sum: "Sum",
  mean: "Mean",
  count: "Count",
  min: "Min",
  max: "Max",
};

export const CHART_SORT_LABEL: Record<ChartSort, string> = {
  none: "None",
  x: "X",
  y_asc: "Y asc",
  y_desc: "Y desc",
};

/** The column an encoding points at: Data Formulator writes it as a name, or as `{ field }`. */
/**
 * What a chart shows, in the order it is said: "exam score by student id" even when the bars lie flat and the names
 * stand on the y axis.
 */
export function axesInWords(x: string, y: string, rows: readonly AskRow[] = [], names = { x, y }): string {
  const values = (key: string) => rows.map((row) => row[key]).filter((value) => value !== null && value !== undefined);
  const xs = values(x);
  const ys = values(y);
  const flat =
    ys.length > 0 &&
    xs.length > 0 &&
    ys.every((value) => typeof value === "string" && !Number.isFinite(Number(value))) &&
    xs.every((value) => typeof value === "number");
  return flat ? `${names.x} by ${names.y}` : `${names.y} by ${names.x}`;
}

export function encodedField(value: unknown): string | null {
  if (typeof value === "string") return value || null;
  if (value && typeof value === "object" && "field" in value) {
    const field = (value as { field?: unknown }).field;
    return typeof field === "string" && field ? field : null;
  }
  return null;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const toLabel = (value: unknown): string => (value === null || value === undefined ? "(empty)" : String(value));

const cleanNumber = (value: number): number => Number(value.toPrecision(12));

function isColumnNumeric(column: string, rows: readonly AskRow[]): boolean {
  if (rows.length === 0) return false;
  if (rows.some((row) => row[column] !== null && row[column] !== undefined && toNumber(row[column]) === null)) {
    return false;
  }
  return rows.some((row) => toNumber(row[column]) !== null);
}

function aggregateNumbers(values: readonly number[], aggregate: Exclude<ChartAggregate, "none">): number | null {
  if (values.length === 0) return null;
  if (aggregate === "count") return values.length;
  if (aggregate === "sum") {
    return cleanNumber(values.reduce((total, value) => total + value, 0));
  }
  if (aggregate === "mean") {
    const sum = values.reduce((total, value) => total + value, 0);
    return cleanNumber(sum / values.length);
  }
  if (aggregate === "min") return Math.min(...values);
  return Math.max(...values);
}

function resolveChartRows(
  chart: FormulatorChart | null | undefined,
  columns: readonly string[],
  rows: readonly AskRow[],
): { effectiveColumns: readonly string[]; effectiveRows: readonly AskRow[] } {
  if (rows.length > 0) {
    return { effectiveColumns: columns, effectiveRows: rows };
  }
  if (Array.isArray(chart?.data) && chart.data.length > 0) {
    const derivedColumns = columns.length > 0 ? columns : Object.keys(chart.data[0] ?? {});
    return { effectiveColumns: derivedColumns, effectiveRows: chart.data };
  }
  return { effectiveColumns: columns, effectiveRows: rows };
}

/** Profiles every column of the returned result for the encoding shelf's selects and type guards. */
export function analyzeChartColumns(
  columns: readonly string[],
  rows: readonly AskRow[],
  schemaColumns: readonly SchemaColumn[] = [],
): ChartColumnInfo[] {
  const typeByName = new Map(schemaColumns.map((column) => [column.name, column.type]));
  return columns.map((name) => {
    const distinct = new Set(rows.map((row) => toLabel(row[name])));
    return {
      name,
      mark: columnMark(name, rows, typeByName.get(name)),
      isNumeric: isColumnNumeric(name, rows),
      distinctCount: rows.length === 0 ? 0 : distinct.size,
    };
  });
}

/** True when at least one X (or X + color pair) appears in more than one row, making Y aggregation meaningful. */
export function hasRepeatedXValues(rows: readonly AskRow[], x: string, color: string | null): boolean {
  if (rows.length < 2) return false;
  const seen = new Set<string>();
  for (const row of rows) {
    const xLabel = toLabel(row[x]);
    const key = color ? `${xLabel}\u0000${toLabel(row[color])}` : xLabel;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

/** Lists the chart types the toolbar can switch to for a planned chart. */
export function availableChartKinds(plan: ChartPlan): ChartKind[] {
  if (plan.kind === "scatter") return ["scatter", "line"];
  if (plan.kind === "line") return ["line", "bar", "dot"];
  if (plan.kind === "area") return ["area", "bar", "line"];
  return ["bar", "dot", "line"];
}

/** Returns a new plan using a different mark kind when compatible. */
export function withChartKind(plan: ChartPlan, kind: ChartKind): ChartPlan {
  if (plan.kind === kind) return plan;
  let stacked = false;
  if (kind === "area") stacked = true;
  else if (kind === "bar") stacked = plan.stacked;
  return { ...plan, kind, stacked };
}

/** Extracts displayable `{ channel, field }` chips from a Data Formulator chart spec. */
export function chartEncodingChips(chart: FormulatorChart | null | undefined): ChartEncodingChip[] {
  if (!chart?.encodings) return [];
  const chips: ChartEncodingChip[] = [];
  for (const [channel, raw] of Object.entries(chart.encodings)) {
    const field = encodedField(raw);
    if (field) chips.push({ channel, field });
  }
  return chips;
}

/** Extracts an initial encoding from Data Formulator's chart spec when plannable against the returned rows. */
export function encodingFromChart(
  chart: FormulatorChart | null | undefined,
  columns: readonly string[],
  rows: readonly AskRow[],
): ChartEncoding | null {
  const { effectiveColumns, effectiveRows } = resolveChartRows(chart, columns, rows);
  if (!chart?.chart_type || !chart.encodings || effectiveRows.length === 0) return null;
  const type = chart.chart_type;
  const kind = KIND_BY_TYPE.find(([pattern]) => pattern.test(type))?.[1];
  if (!kind) return null;
  // Already summed up into boxes: there are no single values left to draw another way.
  if (kind === "box" && BOX_COLUMNS.every((column) => effectiveColumns.includes(column))) return null;

  const infos = analyzeChartColumns(effectiveColumns, effectiveRows);
  const isNumber = (name: string | null) => infos.some((info) => info.name === name && info.isNumeric);
  const channel = (name: string) => encodedField(chart.encodings?.[name]);
  let x = channel("x");
  let y = channel("y");
  let color = channel("color") ?? channel("group") ?? channel("strokeDash") ?? channel("facet");

  // A pie names its slices by color and their size by size.
  if (/pie|donut|rose/i.test(type) && channel("size")) {
    x = x ?? color;
    y = channel("size");
    color = null;
  }
  // A heatmap's cell value sits on color: its rows become the groups.
  if (/heatmap/i.test(type) && y && isNumber(color)) [y, color] = [color, y];
  if (kind === "hist") {
    x = isNumber(x) ? x : y;
    y = x;
    color = null;
  }
  if (!x || !y) return null;
  // Bars lying on their side carry the names on y; they are drawn standing here.
  if (kind !== "scatter" && kind !== "hist" && isNumber(x) && !isNumber(y)) [x, y] = [y, x];
  // Coloring each bar by its own name adds no group.
  if (color === x || kind === "box") color = null;
  // A color with too many values would leave a scatter out altogether; its points still say something.
  const colorName = color;
  if (kind === "scatter" && colorName) {
    const groups = infos.find((info) => info.name === colorName)?.distinctCount ?? 0;
    if (groups > MAX_CHART_SERIES) color = null;
  }

  const xName = x;
  const xInfo = infos.find((info) => info.name === xName);
  const fittedKind =
    (kind === "line" || kind === "area") && xInfo && !xInfo.isNumeric && xInfo.mark !== "date" ? "bar" : kind;

  const encoding: ChartEncoding = {
    kind: fittedKind,
    x,
    y,
    color,
    aggregate: "none",
    sort: "none",
    stacked: /stack/i.test(type) || fittedKind === "area",
    ...(/regress|trend/i.test(type) && { trend: trendFromConfig(chart.config) }),
  };

  return buildChartSpec(effectiveColumns, effectiveRows, encoding) ? encoding : null;
}

/** Suggests a valid fallback encoding for a table that has chartable columns when Data Formulator returned no chart. */
export function suggestDefaultEncoding(
  columns: readonly string[],
  rows: readonly AskRow[],
  schemaColumns: readonly SchemaColumn[] = [],
): ChartEncoding | null {
  if (rows.length === 0 || columns.length === 0) return null;
  const infos = analyzeChartColumns(columns, rows, schemaColumns);
  const numeric = infos.filter((info) => info.isNumeric);
  if (numeric.length === 0) return null;

  const nonNumeric = infos.find((info) => !info.isNumeric);
  const xInfo = nonNumeric ?? numeric[0];
  const yInfo = numeric.find((info) => info.name !== xInfo.name) ?? numeric[0];

  let kind: ChartKind = "bar";
  if (xInfo.isNumeric && yInfo.isNumeric && xInfo.name !== yInfo.name) {
    kind = "scatter";
  } else if (xInfo.mark === "date" && xInfo.distinctCount >= 2) {
    kind = "line";
  }

  return {
    kind,
    x: xInfo.name,
    y: yInfo.name,
    color: null,
    aggregate: "none",
    sort: "none",
    stacked: false,
  };
}

/** Reason why a chart kind cannot be selected for the current encoding, or null when valid. */
export function getChartKindDisabledReason(
  kind: ChartKind,
  encoding: ChartEncoding,
  columnInfos: readonly ChartColumnInfo[],
  rows: readonly AskRow[],
): string | null {
  if (rows.length === 0) return "No rows available to chart.";
  const byName = new Map(columnInfos.map((info) => [info.name, info]));
  const xInfo = byName.get(encoding.x);
  const yInfo = byName.get(encoding.y);
  if (kind === "hist") return xInfo?.isNumeric ? null : "A histogram requires a numeric X column.";
  if (kind === "box" && (xInfo?.distinctCount ?? 0) > MAX_CHART_BOXES) {
    return `Too many X values for boxes (${xInfo?.distinctCount}; max ${MAX_CHART_BOXES}).`;
  }
  if (!yInfo?.isNumeric) return "Requires a numeric Y column.";
  if (kind === "scatter" && !xInfo?.isNumeric) return "Scatter requires a numeric X column.";
  if (kind === "line" || kind === "area") {
    const distinctX = new Set(rows.map((row) => toLabel(row[encoding.x]))).size;
    if (distinctX < 2) return "Needs at least 2 distinct X values.";
  }
  return null;
}

export function getXColumnDisabledReason(column: ChartColumnInfo, kind: ChartKind): string | null {
  if (kind === "scatter" && !column.isNumeric) return "Scatter requires a numeric X column.";
  if (kind === "hist" && !column.isNumeric) return "A histogram requires a numeric X column.";
  if (kind === "box" && column.distinctCount > MAX_CHART_BOXES) return "Too many values for boxes.";
  return null;
}

export function getYColumnDisabledReason(column: ChartColumnInfo): string | null {
  if (!column.isNumeric) return "Y axis requires a numeric column.";
  return null;
}

export function getColorColumnDisabledReason(column: ChartColumnInfo): string | null {
  if (column.distinctCount === 0) return "Column has no values.";
  if (column.distinctCount > MAX_CHART_SERIES) {
    return `Too many groups (${column.distinctCount}; max ${MAX_CHART_SERIES}).`;
  }
  return null;
}

export function getAggregateDisabledReason(encoding: ChartEncoding, rows: readonly AskRow[]): string | null {
  if (encoding.kind === "scatter") return "Scatter plots individual points.";
  if (encoding.kind === "hist") return "A histogram counts the rows itself.";
  if (encoding.kind === "box") return "A box shows the spread of all values.";
  if (!hasRepeatedXValues(rows, encoding.x, encoding.color)) {
    return encoding.color ? "Each X and color pair is already unique." : "Each X value is already unique.";
  }
  return null;
}

export function getSortDisabledReason(encoding: ChartEncoding): string | null {
  if (encoding.kind === "scatter") return "Scatter positions points by their X and Y values.";
  if (encoding.kind === "hist") return "A histogram keeps its X values in order.";
  return null;
}

function rowNumericTotal(row: Record<string, string | number | null>, series: readonly ChartSeries[]): number | null {
  let sum = 0;
  let found = false;
  for (const item of series) {
    const value = row[item.key];
    if (typeof value === "number" && Number.isFinite(value)) {
      sum += value;
      found = true;
    }
  }
  return found ? sum : null;
}

function compareXValues(
  aValue: string | number | null,
  bValue: string | number | null,
  xInfo: ChartColumnInfo | undefined,
): number {
  const aStr = aValue === null || aValue === undefined ? "" : String(aValue);
  const bStr = bValue === null || bValue === undefined ? "" : String(bValue);
  if (xInfo?.isNumeric) {
    const aNum = toNumber(aValue);
    const bNum = toNumber(bValue);
    if (aNum !== null && bNum !== null) return aNum - bNum;
  }
  if (xInfo?.mark === "date") {
    const aTime = Date.parse(aStr);
    const bTime = Date.parse(bStr);
    if (Number.isFinite(aTime) && Number.isFinite(bTime)) return aTime - bTime;
  }
  return aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: "base" });
}

function sortChartRows(
  data: Record<string, string | number | null>[],
  encoding: ChartEncoding,
  series: readonly ChartSeries[],
  xInfo: ChartColumnInfo | undefined,
): Record<string, string | number | null>[] {
  if (encoding.sort === "none" || encoding.kind === "scatter") return data;
  const copy = [...data];
  if (encoding.sort === "x") {
    copy.sort((a, b) => compareXValues(a[encoding.x] ?? null, b[encoding.x] ?? null, xInfo));
    return copy;
  }
  const direction = encoding.sort === "y_asc" ? 1 : -1;
  copy.sort((a, b) => {
    const aScore = rowNumericTotal(a, series);
    const bScore = rowNumericTotal(b, series);
    if (aScore === null && bScore === null) return 0;
    if (aScore === null) return 1;
    if (bScore === null) return -1;
    return (aScore - bScore) * direction;
  });
  return copy;
}

const STEP_SIZES = [1, 2, 2.5, 5, 10];

/** A round step that cuts `span` in about `parts` pieces. */
function niceStep(span: number, parts: number, whole: boolean): number {
  const raw = span / parts;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = (STEP_SIZES.find((size) => size * unit >= raw) ?? 10) * unit;
  return whole ? Math.max(1, Math.round(step)) : step;
}

/** Counts the rows in equal steps of one numeric column. */
function histogramPlan(rows: readonly AskRow[], xKey: string): ChartPlan | null {
  if (!isColumnNumeric(xKey, rows)) return null;
  const values = rows.map((row) => toNumber(row[xKey])).filter((value): value is number => value !== null);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const base = { kind: "hist" as const, xKey, yKey: "rows", yLabel: "rows", stacked: false };
  const series = [{ key: "rows", label: "rows" }];
  if (low === high) return { ...base, series, data: [{ [xKey]: String(low), rows: values.length }] };

  const step = niceStep(
    high - low,
    Math.min(20, Math.max(5, Math.ceil(Math.sqrt(values.length)))),
    values.every(Number.isInteger),
  );
  const first = Math.floor(low / step);
  const counts = Array.from({ length: Math.floor(high / step) - first + 1 }, () => 0);
  for (const value of values) counts[Math.min(counts.length - 1, Math.floor(value / step + 1e-9) - first)] += 1;
  const from = (index: number) => cleanNumber((first + index) * step);
  const single = step === 1 && values.every(Number.isInteger);
  return {
    ...base,
    series,
    data: counts.map((rowsIn, index) => ({
      [xKey]: single ? String(from(index)) : `${from(index)}–${from(index + 1)}`,
      rows: rowsIn,
    })),
  };
}

/** The columns a box plot answer comes with when the server summed it up over every row. */
const BOX_COLUMNS = ["lowest", "lower_quarter", "median", "upper_quarter", "highest", "rows"] as const;

/** The boxes of an answer that is summed up already, or null when its rows are plain values. */
function summedBoxPlan(chart: FormulatorChart, columns: readonly string[], rows: readonly AskRow[]): ChartPlan | null {
  const xKey = encodedField(chart.encodings?.x);
  if (!xKey || BOX_COLUMNS.some((column) => !columns.includes(column))) return null;
  const data = rows.map((row) => {
    const [low, q1, middle, q3, high, count] = BOX_COLUMNS.map((column) => toNumber(row[column]) ?? 0);
    const unusual = toNumber(row.unusual_rows);
    return { [xKey]: toLabel(row[xKey]), low, q1, middle, q3, high, rows: count, ...(unusual !== null && { unusual }) };
  });
  const measure = typeof chart.config?.measure === "string" ? chart.config.measure : "value";
  return {
    kind: "box",
    xKey,
    yKey: measure,
    yLabel: measure,
    stacked: false,
    series: [{ key: "middle", label: `middle ${measure}` }],
    data,
  };
}

function quantile(sorted: readonly number[], share: number): number {
  const at = (sorted.length - 1) * share;
  const below = Math.floor(at);
  const next = sorted[Math.min(sorted.length - 1, below + 1)];
  return cleanNumber(sorted[below] + (next - sorted[below]) * (at - below));
}

/** One box per x: lowest, quarter, middle, three quarters and highest of its values. */
function boxPlan(
  rows: readonly AskRow[],
  encoding: ChartEncoding,
  xInfo: ChartColumnInfo | undefined,
): ChartPlan | null {
  const { x: xKey, y: yKey } = encoding;
  const byX = new Map<string, number[]>();
  for (const row of rows) {
    const value = toNumber(row[yKey]);
    if (value === null) continue;
    const name = toLabel(row[xKey]);
    byX.set(name, [...(byX.get(name) ?? []), value]);
  }
  if (byX.size === 0 || byX.size > MAX_CHART_BOXES) return null;
  const data = [...byX.entries()].map(([name, values]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return {
      [xKey]: name,
      low: sorted[0],
      q1: quantile(sorted, 0.25),
      middle: quantile(sorted, 0.5),
      q3: quantile(sorted, 0.75),
      high: sorted[sorted.length - 1],
      rows: sorted.length,
    };
  });
  const series = [{ key: "middle", label: `middle ${yKey}` }];
  const sort = encoding.sort === "none" && xInfo?.isNumeric ? "x" : encoding.sort;
  return {
    kind: "box",
    xKey,
    yKey,
    yLabel: yKey,
    stacked: false,
    series,
    data: sortChartRows(data, { ...encoding, sort }, series, xInfo),
  };
}

/**
 * Pure spec builder turning returned columns, rows, and a user or Data Formulator encoding into a Recharts `ChartPlan`.
 * Handles scatter validation, color grouping, Y aggregation, and X/Y sorting. Returns `null` when invalid.
 */
export function buildChartSpec(
  columns: readonly string[],
  rows: readonly AskRow[],
  encoding: ChartEncoding,
  schemaColumns: readonly SchemaColumn[] = [],
): ChartPlan | null {
  if (rows.length === 0) return null;
  const { kind, x: xKey, y: yKey, color: colorKey } = encoding;
  if (!xKey || !yKey || !columns.includes(xKey) || !columns.includes(yKey)) return null;
  if (colorKey && !columns.includes(colorKey)) return null;
  if (kind === "hist") return histogramPlan(rows, xKey);
  if (!isColumnNumeric(yKey, rows)) return null;
  if (kind === "box") return boxPlan(rows, encoding, analyzeChartColumns([xKey], rows, schemaColumns)[0]);

  const groups = colorKey ? [...new Set(rows.map((row) => toLabel(row[colorKey])))] : [];
  if (groups.length > MAX_CHART_SERIES) return null;

  if (kind === "scatter") {
    if (!isColumnNumeric(xKey, rows)) return null;
    const keyOf = (index: number) => `s${index}`;
    const names = colorKey ? groups : [yKey];
    const data = rows.flatMap((row) => {
      const x = toNumber(row[xKey]);
      const y = toNumber(row[yKey]);
      if (x === null || y === null) return [];
      const index = colorKey ? groups.indexOf(toLabel(row[colorKey])) : 0;
      return [{ [xKey]: x, [yKey]: y, group: keyOf(index) }];
    });
    if (data.length === 0) return null;
    const series = names.map((label, index) => ({ key: keyOf(index), label }));
    const { trend } = encoding;
    const trends = trend
      ? series.flatMap(({ key, label }) => {
          const points = data
            .filter((point) => point.group === key)
            .map((point) => ({ x: Number(point[xKey]), y: Number(point[yKey]) }));
          const fit = fitTrend(points, trend.method, trend.order);
          return fit ? [{ key, label, fit }] : [];
        })
      : [];
    return {
      kind,
      xKey,
      yKey,
      yLabel: yKey,
      stacked: false,
      series,
      data,
      ...(trends.length > 0 && { trends }),
    };
  }

  const effectiveAggregate: ChartAggregate = encoding.aggregate;
  const yLabel = effectiveAggregate === "none" ? yKey : `${effectiveAggregate}(${yKey})`;
  let stacked = false;
  if (kind === "area") stacked = true;
  else if (kind === "bar") stacked = Boolean(encoding.stacked);

  const xInfo = analyzeChartColumns([xKey], rows, schemaColumns)[0];

  if (!colorKey) {
    const series: ChartSeries[] = [{ key: yKey, label: yLabel }];
    let data: Record<string, string | number | null>[];
    if (effectiveAggregate === "none") {
      data = rows.map((row) => ({ [xKey]: toLabel(row[xKey]), [yKey]: toNumber(row[yKey]) }));
    } else {
      const buckets = new Map<string, number[]>();
      for (const row of rows) {
        const x = toLabel(row[xKey]);
        const list = buckets.get(x) ?? [];
        const numeric = toNumber(row[yKey]);
        if (numeric !== null) list.push(numeric);
        buckets.set(x, list);
      }
      data = [...buckets.entries()].map(([x, values]) => ({
        [xKey]: x,
        [yKey]: aggregateNumbers(values, effectiveAggregate),
      }));
    }
    return {
      kind,
      xKey,
      yKey,
      yLabel,
      stacked,
      series,
      data: sortChartRows(data, encoding, series, xInfo),
    };
  }

  const series: ChartSeries[] = groups.map((label, index) => ({ key: `s${index}`, label }));

  if (effectiveAggregate === "none") {
    // One row per x, one column per group.
    const byX = new Map<string, Record<string, string | number | null>>();
    for (const row of rows) {
      const x = toLabel(row[xKey]);
      const entry = byX.get(x) ?? { [xKey]: x };
      entry[`s${groups.indexOf(toLabel(row[colorKey]))}`] = toNumber(row[yKey]);
      byX.set(x, entry);
    }
    return {
      kind,
      xKey,
      yKey,
      yLabel,
      stacked,
      series,
      data: sortChartRows([...byX.values()], encoding, series, xInfo),
    };
  }

  const bucketsByX = new Map<string, Map<string, number[]>>();
  for (const row of rows) {
    const x = toLabel(row[xKey]);
    const seriesKey = `s${groups.indexOf(toLabel(row[colorKey]))}`;
    const perSeries = bucketsByX.get(x) ?? new Map<string, number[]>();
    const list = perSeries.get(seriesKey) ?? [];
    const numeric = toNumber(row[yKey]);
    if (numeric !== null) list.push(numeric);
    perSeries.set(seriesKey, list);
    bucketsByX.set(x, perSeries);
  }

  const data = [...bucketsByX.entries()].map(([x, perSeries]) => {
    const entry: Record<string, string | number | null> = { [xKey]: x };
    for (const [seriesKey, values] of perSeries.entries()) {
      entry[seriesKey] = aggregateNumbers(values, effectiveAggregate);
    }
    return entry;
  });

  return {
    kind,
    xKey,
    yKey,
    yLabel,
    stacked,
    series,
    data: sortChartRows(data, encoding, series, xInfo),
  };
}

/**
 * Turns a Data Formulator chart spec and the rows it describes into what recharts draws.
 * Returns `null` for a chart this page cannot draw (maps, big-number tiles, a missing column, a non-numeric
 * measure, too many groups), so the caller shows the table alone.
 */
export function planChart(
  chart: FormulatorChart | null | undefined,
  columns: readonly string[],
  rows: readonly AskRow[],
): ChartPlan | null {
  const { effectiveColumns, effectiveRows } = resolveChartRows(chart, columns, rows);
  if (chart && /box ?plot|strip/i.test(chart.chart_type ?? "")) {
    const boxes = summedBoxPlan(chart, effectiveColumns, effectiveRows);
    if (boxes) return boxes;
  }
  const encoding = encodingFromChart(chart, effectiveColumns, effectiveRows);
  if (!encoding) return null;
  return withServerFacts(buildChartSpec(effectiveColumns, effectiveRows, encoding), encoding, chart);
}

/**
 * What the server worked out over every row, put on a scatter of the same two columns: the rows on this page are only
 * the first of them, so a line fitted here would describe a part.
 */
export function withServerFacts(
  plan: ChartPlan | null,
  encoding: Pick<ChartEncoding, "x" | "y">,
  chart: FormulatorChart | null | undefined,
): ChartPlan | null {
  if (
    plan?.kind !== "scatter" ||
    encodedField(chart?.encodings?.x) !== encoding.x ||
    encodedField(chart?.encodings?.y) !== encoding.y
  ) {
    return plan;
  }
  const trends = readTrends(chart?.config).flatMap(({ label, fit }) => {
    const series = plan.series.find((item) => label === null || item.label === label);
    return series ? [{ key: series.key, label: series.label, fit }] : [];
  });
  return {
    ...plan,
    ...(trends.length > 0 && { trends }),
    ...(chart?.config?.averaged === true && { averaged: true }),
  };
}

export function areEncodingsEqual(a: ChartEncoding | null, b: ChartEncoding | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.kind === b.kind &&
    a.x === b.x &&
    a.y === b.y &&
    a.color === b.color &&
    a.aggregate === b.aggregate &&
    a.sort === b.sort
  );
}

export function chartEncodingStorageKey(stepId: string): string {
  return `data-studio:chart-encoding:${stepId}`;
}

function isChartKind(value: unknown): value is ChartKind {
  return typeof value === "string" && (ALL_CHART_KINDS as readonly string[]).includes(value);
}

function isChartAggregate(value: unknown): value is ChartAggregate {
  return typeof value === "string" && (CHART_AGGREGATES as readonly string[]).includes(value);
}

function isChartSort(value: unknown): value is ChartSort {
  return typeof value === "string" && (CHART_SORTS as readonly string[]).includes(value);
}

function resolveSessionStorage<T extends Pick<Storage, "getItem"> | Pick<Storage, "setItem" | "removeItem">>(
  storage?: T | null,
): T | Storage | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  return window.sessionStorage;
}

/** Reads a persisted chart encoding override for one step from sessionStorage, validating against current columns. */
export function readChartEncoding(
  stepId: string,
  columns: readonly string[],
  storage?: Pick<Storage, "getItem"> | null,
): ChartEncoding | null {
  try {
    const target = resolveSessionStorage(storage);
    if (!target) return null;
    const raw = target.getItem(chartEncodingStorageKey(stepId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (!isChartKind(record.kind)) return null;
    if (typeof record.x !== "string" || !columns.includes(record.x)) return null;
    if (typeof record.y !== "string" || !columns.includes(record.y)) return null;
    let color: string | null;
    if (record.color === null || record.color === undefined) {
      color = null;
    } else if (typeof record.color === "string" && columns.includes(record.color)) {
      color = record.color;
    } else {
      return null;
    }
    const aggregate = isChartAggregate(record.aggregate) ? record.aggregate : "none";
    const sort = isChartSort(record.sort) ? record.sort : "none";
    const stacked = typeof record.stacked === "boolean" ? record.stacked : undefined;
    const given = record.trend as { method?: unknown; order?: unknown } | null | undefined;
    const trend = given ? trendFromConfig({ regressionMethod: given.method, polyOrder: given.order }) : undefined;
    return { kind: record.kind, x: record.x, y: record.y, color, aggregate, sort, stacked, ...(trend && { trend }) };
  } catch {
    return null;
  }
}

/** Saves or clears a step's chart encoding override in sessionStorage, ignoring storage failures. */
export function writeChartEncoding(
  stepId: string,
  encoding: ChartEncoding | null,
  storage?: Pick<Storage, "setItem" | "removeItem"> | null,
): void {
  try {
    const target = resolveSessionStorage(storage);
    if (!target) return;
    const key = chartEncodingStorageKey(stepId);
    if (!encoding) {
      target.removeItem(key);
      return;
    }
    target.setItem(key, JSON.stringify(encoding));
  } catch {
    // Ignore private mode / quota / disabled storage errors.
  }
}
