import type { AskRow, FormulatorChart } from "@/lib/api/services/fetch-data-ask";

export type ChartKind = "bar" | "line" | "area" | "scatter" | "dot";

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
  /** More than one when a `color` field splits the values into groups. */
  series: ChartSeries[];
  /** Bars of one x stacked on each other rather than side by side. */
  stacked: boolean;
  data: Record<string, string | number | null>[];
}

/** Past this many groups the colors stop being tellable apart, so the chart is left out. */
export const MAX_CHART_SERIES = 8;

const KIND_BY_TYPE: [RegExp, ChartKind][] = [
  [/bar|column/i, "bar"],
  [/line/i, "line"],
  [/area/i, "area"],
  [/scatter|point|dot/i, "scatter"],
];

/** The column an encoding points at: Data Formulator writes it as a name, or as `{ field }`. */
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

/** Lists the chart types the toolbar can switch to for a planned chart. */
export function availableChartKinds(plan: ChartPlan): ChartKind[] {
  if (plan.kind === "scatter") return ["scatter", "line"];
  if (plan.kind === "line") return ["line", "bar", "dot"];
  if (plan.kind === "area") return ["area", "bar", "line"];
  return ["bar", "dot", "line"];
}

/** Human-readable short label for each switchable chart type. */
export const CHART_KIND_LABEL: Record<ChartKind, string> = {
  bar: "Bar",
  dot: "Dot",
  line: "Line",
  area: "Area",
  scatter: "Scatter",
};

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

/**
 * Turns a Data Formulator chart spec and the rows it describes into what recharts draws.
 * Returns `null` for a chart this page cannot draw (histograms, maps, a missing column, a non-numeric
 * measure, too many groups), so the caller shows the table alone.
 */
export function planChart(
  chart: FormulatorChart | null | undefined,
  columns: readonly string[],
  rows: readonly AskRow[],
): ChartPlan | null {
  if (!chart?.chart_type || !chart.encodings || rows.length === 0) return null;
  const kind = KIND_BY_TYPE.find(([pattern]) => pattern.test(chart.chart_type ?? ""))?.[1];
  if (!kind) return null;

  const xKey = encodedField(chart.encodings.x);
  const yKey = encodedField(chart.encodings.y);
  const colorKey = encodedField(chart.encodings.color);
  if (!xKey || !yKey || !columns.includes(xKey) || !columns.includes(yKey)) return null;
  if (colorKey && !columns.includes(colorKey)) return null;
  if (rows.some((row) => row[yKey] !== null && row[yKey] !== undefined && toNumber(row[yKey]) === null)) return null;
  if (rows.every((row) => toNumber(row[yKey]) === null)) return null;

  const stacked = /stack/i.test(chart.chart_type) || kind === "area";
  const groups = colorKey ? [...new Set(rows.map((row) => toLabel(row[colorKey])))] : [];
  if (groups.length > MAX_CHART_SERIES) return null;

  if (kind === "scatter") {
    if (rows.some((row) => row[xKey] !== null && row[xKey] !== undefined && toNumber(row[xKey]) === null)) return null;
    const keyOf = (index: number) => `s${index}`;
    const names = colorKey ? groups : [yKey];
    const data = rows.flatMap((row) => {
      const x = toNumber(row[xKey]);
      const y = toNumber(row[yKey]);
      if (x === null || y === null) return [];
      const index = colorKey ? groups.indexOf(toLabel(row[colorKey])) : 0;
      return [{ [xKey]: x, [yKey]: y, group: keyOf(index) }];
    });
    return {
      kind,
      xKey,
      yKey,
      stacked: false,
      series: names.map((label, index) => ({ key: keyOf(index), label })),
      data,
    };
  }

  if (!colorKey) {
    return {
      kind,
      xKey,
      yKey,
      stacked,
      series: [{ key: yKey, label: yKey }],
      data: rows.map((row) => ({ [xKey]: toLabel(row[xKey]), [yKey]: toNumber(row[yKey]) })),
    };
  }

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
    stacked,
    series: groups.map((label, index) => ({ key: `s${index}`, label })),
    data: [...byX.values()],
  };
}
