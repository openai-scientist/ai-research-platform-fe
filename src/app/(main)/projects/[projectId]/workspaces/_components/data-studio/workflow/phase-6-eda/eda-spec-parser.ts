import type { EdaItem, EdaLayerStatus, EdaStoryResult, OutcomeViewResponse } from "@/lib/api/services/dsw";
import { ApiError } from "@/types/api";

import { datasetDetailHref, datasetsListHref, type StudioInlineError } from "../../data-studio-errors";

export interface EdaLayerMeta {
  key: string;
  code: string;
  label: string;
  shortLabel: string;
  description: string;
}

export const EDA_LAYER_META: Record<string, EdaLayerMeta> = {
  structure: {
    key: "structure",
    code: "L0",
    label: "L0 · Structure & understand",
    shortLabel: "L0 · Structure",
    description: "Table shape, column kinds, key candidates, and unit of observation.",
  },
  columns: {
    key: "columns",
    code: "L1",
    label: "L1 · Univariate columns",
    shortLabel: "L1 · Univariate",
    description: "Per-column distributions (Freedman–Diaconis histograms, boxplots, and frequency bars).",
  },
  quality: {
    key: "quality",
    code: "L1/L2",
    label: "L1/L2 · Data quality",
    shortLabel: "Quality",
    description: "Empty cells, disguised missing words/codes, extreme values, and duplicate rows.",
  },
  relations: {
    key: "relations",
    code: "L2",
    label: "L2 · Bivariate (no outcome)",
    shortLabel: "L2 · Bivariate",
    description: "Feature-to-feature correlation matrix and strongest non-outcome pairs.",
  },
  multivariate: {
    key: "multivariate",
    code: "L3",
    label: "L3 · Multivariate & structure",
    shortLabel: "L3 · Multivariate",
    description: "Principal component scree plot, 2D projection density, and Hopkins clustering tendency.",
  },
  time_and_groups: {
    key: "time_and_groups",
    code: "L5",
    label: "L5 · Time, order & groups",
    shortLabel: "L5 · Time & groups",
    description: "Row-order or time drift and repeated measurement units.",
  },
  outcome: {
    key: "outcome",
    code: "L4",
    label: "L4 · Outcome relations (gated)",
    shortLabel: "L4 · Outcome",
    description: "Prediction-gated feature relations against the permutation noise bar.",
  },
};

export const EDA_LAYER_ORDER = [
  "structure",
  "columns",
  "quality",
  "relations",
  "multivariate",
  "time_and_groups",
  "outcome",
] as const;

export function getLayerMeta(layer: string): EdaLayerMeta {
  return (
    EDA_LAYER_META[layer] ?? {
      key: layer,
      code: "EDA",
      label: layer,
      shortLabel: layer,
      description: "Deterministic EDA layer.",
    }
  );
}

// ---- Parsed Vega-Lite 5 chart models (matching logos_data/charts.py) ----

export interface SpecMeta {
  title: string | null;
  subtitles: string[];
  n: number | null;
  part: string | null;
  logScale: boolean;
  mergedLevels: number;
}

export interface HorizontalBarChartModel {
  kind: "bars";
  meta: SpecMeta;
  labelTitle: string;
  valueTitle: string;
  isPercent: boolean;
  stacked: boolean;
  seriesKeys: string[];
  rows: Record<string, string | number>[];
}

export interface HistogramBin {
  start: number;
  end: number;
  count: number;
  rangeLabel: string;
}

export interface BoxSummary {
  lo: number;
  q1: number;
  median: number;
  q3: number;
  hi: number;
}

export interface HistogramChartModel {
  kind: "histogram";
  meta: SpecMeta;
  xTitle: string;
  yTitle: string;
  logScale: boolean;
  bins: HistogramBin[];
  box: BoxSummary | null;
}

export interface GroupBoxRow extends BoxSummary {
  group: string;
  count: number | null;
}

export interface GroupBoxesChartModel {
  kind: "group_boxes";
  meta: SpecMeta;
  groupTitle: string;
  valueTitle: string;
  rows: GroupBoxRow[];
}

export interface StackedSharesChartModel {
  kind: "stacked_shares";
  meta: SpecMeta;
  groupTitle: string;
  levelTitle: string;
  levels: string[];
  rows: Record<string, string | number>[];
}

export interface CountGridCell {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  count: number;
}

export interface CountGridChartModel {
  kind: "count_grid";
  meta: SpecMeta;
  xTitle: string;
  yTitle: string;
  cells: CountGridCell[];
}

export interface MatrixCell {
  a: string;
  b: string;
  value: number | null;
}

export interface MatrixChartModel {
  kind: "matrix";
  meta: SpecMeta;
  valueTitle: string;
  labels: string[];
  cells: MatrixCell[];
}

export interface LinesChartModel {
  kind: "lines";
  meta: SpecMeta;
  xTitle: string;
  yTitle: string;
  series: string[];
  rows: Record<string, number | null>[];
}

export interface ScreePoint {
  component: string;
  share: number;
  cumulative: number;
}

export interface ScreeChartModel {
  kind: "scree";
  meta: SpecMeta;
  points: ScreePoint[];
}

export interface RelationRecord {
  column: string;
  strength: number;
  pValue: number | null;
  rows: number | null;
  aboveNoise: boolean;
  capped: boolean;
}

export interface RelationChartModel {
  kind: "relation";
  meta: SpecMeta;
  xTitle: string;
  cap: number;
  noiseBar: number | null;
  records: RelationRecord[];
}

export interface PanelBarRecord {
  panel: number;
  group: string;
  value: number;
}

export interface PanelsChartModel {
  kind: "panels";
  meta: SpecMeta;
  groupTitle: string;
  valueTitle: string;
  isPercent: boolean;
  panels: number[];
  records: PanelBarRecord[];
}

export type ParsedEdaChart =
  | HorizontalBarChartModel
  | HistogramChartModel
  | GroupBoxesChartModel
  | StackedSharesChartModel
  | CountGridChartModel
  | MatrixChartModel
  | LinesChartModel
  | ScreeChartModel
  | RelationChartModel
  | PanelsChartModel;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asString(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function markTypeOf(node: Record<string, unknown>): string {
  const mark = node.mark;
  if (typeof mark === "string") return mark;
  const markObj = asRecord(mark);
  return typeof markObj?.type === "string" ? markObj.type : "";
}

function inlineValues(node: Record<string, unknown> | null): Record<string, unknown>[] {
  if (!node) return [];
  const data = asRecord(node.data);
  return asArray(data?.values)
    .map(asRecord)
    .filter((r): r is Record<string, unknown> => r !== null);
}

export function extractSpecMeta(spec: Record<string, unknown>): SpecMeta {
  const rawTitle = spec.title;
  let title: string | null = null;
  let subtitles: string[] = [];

  if (typeof rawTitle === "string") {
    title = rawTitle;
  } else {
    const titleObj = asRecord(rawTitle);
    if (titleObj) {
      title = asString(titleObj.text);
      const sub = titleObj.subtitle;
      if (typeof sub === "string" && sub.trim()) {
        subtitles = [sub];
      } else if (Array.isArray(sub)) {
        subtitles = sub.map(asString).filter((s): s is string => Boolean(s?.trim()));
      }
    }
  }

  const usermeta = asRecord(spec.usermeta);
  const logos = asRecord(usermeta?.logos);

  return {
    title,
    subtitles,
    n: asNumber(logos?.n),
    part: asString(logos?.part),
    logScale: Boolean(logos?.log_scale),
    mergedLevels: asNumber(logos?.merged_levels) ?? 0,
  };
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs === 0) return "0";
  if (abs >= 1_000_000) return `${(value / 1_000_000).toPrecision(3)}M`;
  if (abs >= 10_000) return `${(value / 1_000).toPrecision(3)}k`;
  if (abs < 0.001) return value.toExponential(1);
  return Number(value.toPrecision(4)).toString();
}

function parseHistogram(spec: Record<string, unknown>, meta: SpecMeta): HistogramChartModel | null {
  const vconcat = asArray(spec.vconcat)
    .map(asRecord)
    .filter((v): v is Record<string, unknown> => v !== null);
  if (vconcat.length === 0) return null;

  const histView = vconcat[0];
  const histEnc = asRecord(histView.encoding);
  const xEnc = asRecord(histEnc?.x);
  const yEnc = asRecord(histEnc?.y);
  const xScale = asRecord(xEnc?.scale);

  const rawBins = inlineValues(histView);
  const bins: HistogramBin[] = [];
  for (const r of rawBins) {
    const start = asNumber(r.start);
    const end = asNumber(r.end);
    const count = asNumber(r.count);
    if (start === null || end === null || count === null) continue;
    bins.push({
      start,
      end,
      count,
      rangeLabel: `${formatCompactNumber(start)}–${formatCompactNumber(end)}`,
    });
  }
  if (bins.length === 0) return null;

  let box: BoxSummary | null = null;
  if (vconcat.length >= 2) {
    const boxRecord = inlineValues(vconcat[1])[0];
    if (boxRecord) {
      const lo = asNumber(boxRecord.lo);
      const q1 = asNumber(boxRecord.q1);
      const median = asNumber(boxRecord.median);
      const q3 = asNumber(boxRecord.q3);
      const hi = asNumber(boxRecord.hi);
      if (lo !== null && q1 !== null && median !== null && q3 !== null && hi !== null) {
        box = { lo, q1, median, q3, hi };
      }
    }
  }

  return {
    kind: "histogram",
    meta,
    xTitle: asString(xEnc?.title) ?? "Value",
    yTitle: asString(yEnc?.title) ?? "Rows",
    logScale: meta.logScale || xScale?.type === "log",
    bins,
    box,
  };
}

function parseRelation(spec: Record<string, unknown>, meta: SpecMeta): RelationChartModel | null {
  const layers = asArray(spec.layer)
    .map(asRecord)
    .filter((v): v is Record<string, unknown> => v !== null);
  if (layers.length === 0) return null;

  const barLayer = layers[0];
  const barEnc = asRecord(barLayer.encoding);
  const xEnc = asRecord(barEnc?.x);
  const xScale = asRecord(xEnc?.scale);
  const domain = asArray(xScale?.domain);
  const capFromDomain = domain.length >= 2 ? asNumber(domain[1]) : null;

  const rawRecords = inlineValues(barLayer);
  const records: RelationRecord[] = [];
  for (const r of rawRecords) {
    const column = asString(r.column);
    const strength = asNumber(r.strength);
    if (!column || strength === null) continue;
    records.push({
      column,
      strength,
      pValue: asNumber(r.p_value),
      rows: asNumber(r.rows),
      aboveNoise: r.above_noise === "yes" || r.above_noise === true,
      capped: r.capped === "yes" || r.capped === true,
    });
  }
  if (records.length === 0) return null;

  let noiseBar: number | null = null;
  if (layers.length >= 2) {
    const ruleRec = inlineValues(layers[1])[0];
    noiseBar = asNumber(ruleRec?.noise_bar);
  }

  const maxStrength = Math.max(...records.map((r) => r.strength), noiseBar ?? 0, 1);

  return {
    kind: "relation",
    meta,
    xTitle: asString(xEnc?.title) ?? "-log10 p value",
    cap: capFromDomain ?? Math.ceil(maxStrength),
    noiseBar,
    records,
  };
}

function parseScree(spec: Record<string, unknown>, meta: SpecMeta): ScreeChartModel | null {
  const raw = inlineValues(spec);
  const points: ScreePoint[] = [];
  for (const r of raw) {
    const comp = asString(r.component);
    const share = asNumber(r.share);
    const cumulative = asNumber(r.cumulative);
    if (!comp || share === null || cumulative === null) continue;
    points.push({ component: `PC${comp}`, share, cumulative });
  }
  if (points.length === 0) return null;
  return { kind: "scree", meta, points };
}

function parseGroupBoxes(spec: Record<string, unknown>, meta: SpecMeta): GroupBoxesChartModel | null {
  const layers = asArray(spec.layer)
    .map(asRecord)
    .filter((v): v is Record<string, unknown> => v !== null);
  const firstEnc = asRecord(layers[0]?.encoding);
  const xEnc = asRecord(firstEnc?.x);
  const yEnc = asRecord(firstEnc?.y);

  const raw = inlineValues(spec);
  const rows: GroupBoxRow[] = [];
  for (const r of raw) {
    const group = asString(r.group);
    const lo = asNumber(r.lo);
    const q1 = asNumber(r.q1);
    const median = asNumber(r.median);
    const q3 = asNumber(r.q3);
    const hi = asNumber(r.hi);
    if (!group || lo === null || q1 === null || median === null || q3 === null || hi === null) continue;
    rows.push({ group, lo, q1, median, q3, hi, count: asNumber(r.count) });
  }
  if (rows.length === 0) return null;

  return {
    kind: "group_boxes",
    meta,
    groupTitle: asString(yEnc?.title) ?? "Group",
    valueTitle: asString(xEnc?.title) ?? "Value",
    rows,
  };
}

function parseStackedShares(spec: Record<string, unknown>, meta: SpecMeta): StackedSharesChartModel | null {
  const enc = asRecord(spec.encoding);
  const yEnc = asRecord(enc?.y);
  const colorEnc = asRecord(enc?.color);
  const raw = inlineValues(spec);
  if (raw.length === 0) return null;

  const levels: string[] = [];
  const levelSet = new Set<string>();
  const byGroup = new Map<string, Record<string, string | number>>();

  for (const r of raw) {
    const group = asString(r.group);
    const level = asString(r.level);
    const share = asNumber(r.share);
    if (!group || !level || share === null) continue;
    if (!levelSet.has(level)) {
      levelSet.add(level);
      levels.push(level);
    }
    const row = byGroup.get(group) ?? { group };
    row[level] = share;
    byGroup.set(group, row);
  }

  if (byGroup.size === 0 || levels.length === 0) return null;
  return {
    kind: "stacked_shares",
    meta,
    groupTitle: asString(yEnc?.title) ?? "Group",
    levelTitle: asString(colorEnc?.title) ?? "Level",
    levels,
    rows: [...byGroup.values()],
  };
}

function parseBars(spec: Record<string, unknown>, meta: SpecMeta): HorizontalBarChartModel | null {
  const enc = asRecord(spec.encoding);
  const xEnc = asRecord(enc?.x);
  const yEnc = asRecord(enc?.y);
  const colorEnc = asRecord(enc?.color);
  const xAxis = asRecord(xEnc?.axis);

  const labelField = asString(yEnc?.field) ?? "label";
  const valueField = asString(xEnc?.field) ?? "count";
  const colorField = asString(colorEnc?.field);
  const isPercent = xAxis?.format === ".0%" || valueField === "share";

  const raw = inlineValues(spec);
  if (raw.length === 0) return null;

  if (!colorField) {
    const rows: Record<string, string | number>[] = [];
    for (const r of raw) {
      const label = asString(r[labelField]);
      const val = asNumber(r[valueField]);
      if (label === null || val === null) continue;
      rows.push({ label, [valueField]: val });
    }
    if (rows.length === 0) return null;
    return {
      kind: "bars",
      meta,
      labelTitle: asString(yEnc?.title) ?? labelField,
      valueTitle: asString(xEnc?.title) ?? valueField,
      isPercent,
      stacked: false,
      seriesKeys: [valueField],
      rows,
    };
  }

  const seriesKeys: string[] = [];
  const keySet = new Set<string>();
  const byLabel = new Map<string, Record<string, string | number>>();

  for (const r of raw) {
    const label = asString(r[labelField]);
    const series = asString(r[colorField]);
    const val = asNumber(r[valueField]);
    if (label === null || series === null || val === null) continue;
    if (!keySet.has(series)) {
      keySet.add(series);
      seriesKeys.push(series);
    }
    const row = byLabel.get(label) ?? { label };
    row[series] = ((row[series] as number | undefined) ?? 0) + val;
    byLabel.set(label, row);
  }

  if (byLabel.size === 0 || seriesKeys.length === 0) return null;
  return {
    kind: "bars",
    meta,
    labelTitle: asString(yEnc?.title) ?? labelField,
    valueTitle: asString(xEnc?.title) ?? valueField,
    isPercent,
    stacked: true,
    seriesKeys,
    rows: [...byLabel.values()],
  };
}

function parseRect(spec: Record<string, unknown>, meta: SpecMeta): CountGridChartModel | MatrixChartModel | null {
  const enc = asRecord(spec.encoding);
  const xEnc = asRecord(enc?.x);
  const yEnc = asRecord(enc?.y);
  const colorEnc = asRecord(enc?.color);
  const raw = inlineValues(spec);
  if (raw.length === 0) return null;

  const xField = asString(xEnc?.field);
  if (xField === "a") {
    const labels: string[] = [];
    const seen = new Set<string>();
    const cells: MatrixCell[] = [];
    for (const r of raw) {
      const a = asString(r.a);
      const b = asString(r.b);
      if (!a || !b) continue;
      if (!seen.has(a)) {
        seen.add(a);
        labels.push(a);
      }
      cells.push({ a, b, value: asNumber(r.value) });
    }
    if (cells.length === 0) return null;
    return {
      kind: "matrix",
      meta,
      valueTitle: asString(colorEnc?.title) ?? "Correlation",
      labels,
      cells,
    };
  }

  const cells: CountGridCell[] = [];
  for (const r of raw) {
    const x0 = asNumber(r.x0);
    const x1 = asNumber(r.x1);
    const y0 = asNumber(r.y0);
    const y1 = asNumber(r.y1);
    const count = asNumber(r.count);
    if (x0 === null || x1 === null || y0 === null || y1 === null || count === null) continue;
    cells.push({ x0, x1, y0, y1, count });
  }
  if (cells.length === 0) return null;
  return {
    kind: "count_grid",
    meta,
    xTitle: asString(xEnc?.title) ?? "X",
    yTitle: asString(yEnc?.title) ?? "Y",
    cells,
  };
}

function parseLines(spec: Record<string, unknown>, meta: SpecMeta): LinesChartModel | null {
  const enc = asRecord(spec.encoding);
  const xEnc = asRecord(enc?.x);
  const yEnc = asRecord(enc?.y);
  const raw = inlineValues(spec);
  if (raw.length === 0) return null;

  const series: string[] = [];
  const seriesSet = new Set<string>();
  const byX = new Map<number, Record<string, number | null>>();

  for (const r of raw) {
    const name = asString(r.series) ?? "value";
    const x = asNumber(r.x);
    const y = asNumber(r.y);
    if (x === null) continue;
    if (!seriesSet.has(name)) {
      seriesSet.add(name);
      series.push(name);
    }
    const row = byX.get(x) ?? { x };
    row[name] = y;
    byX.set(x, row);
  }

  const rows = [...byX.entries()].sort((a, b) => a[0] - b[0]).map(([, row]) => row);
  if (rows.length === 0 || series.length === 0) return null;

  return {
    kind: "lines",
    meta,
    xTitle: asString(xEnc?.title) ?? "Block",
    yTitle: asString(yEnc?.title) ?? "Value",
    series,
    rows,
  };
}

function parsePanels(spec: Record<string, unknown>, meta: SpecMeta): PanelsChartModel | null {
  const inner = asRecord(spec.spec);
  const enc = asRecord(inner?.encoding);
  const xEnc = asRecord(enc?.x);
  const yEnc = asRecord(enc?.y);
  const yAxis = asRecord(yEnc?.axis);
  const raw = inlineValues(spec);
  if (raw.length === 0) return null;

  const panelsSet = new Set<number>();
  const records: PanelBarRecord[] = [];
  for (const r of raw) {
    const panel = asNumber(r.panel);
    const group = asString(r.group);
    const value = asNumber(r.value);
    if (panel === null || !group || value === null) continue;
    panelsSet.add(panel);
    records.push({ panel, group, value });
  }
  if (records.length === 0) return null;

  return {
    kind: "panels",
    meta,
    groupTitle: asString(xEnc?.title) ?? "Group",
    valueTitle: asString(yEnc?.title) ?? "Value",
    isPercent: yAxis?.format === ".0%",
    panels: [...panelsSet].sort((a, b) => a - b),
    records,
  };
}

/**
 * Pure parser turning a backend Vega-Lite 5 spec (from `logos_data/charts.py`) into a typed
 * rendering model. Returns `null` when `spec` is null or unrecognized.
 */
export function parseEdaSpec(spec: Record<string, unknown> | null | undefined): ParsedEdaChart | null {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return null;
  const meta = extractSpecMeta(spec);

  if (Array.isArray(spec.vconcat)) {
    return parseHistogram(spec, meta);
  }

  if (asRecord(spec.facet) && asRecord(spec.spec)) {
    return parsePanels(spec, meta);
  }

  if (Array.isArray(spec.layer)) {
    const layers = spec.layer.map(asRecord).filter((v): v is Record<string, unknown> => v !== null);
    const first = layers[0];
    if (!first) return null;
    const firstMark = markTypeOf(first);
    const firstEnc = asRecord(first.encoding);
    const yField = asString(asRecord(firstEnc?.y)?.field);
    const xField = asString(asRecord(firstEnc?.x)?.field);

    if (firstMark === "bar" && yField === "column") {
      return parseRelation(spec, meta);
    }
    if (firstMark === "bar" && xField === "component") {
      return parseScree(spec, meta);
    }
    if (firstMark === "rule") {
      return parseGroupBoxes(spec, meta);
    }
    return null;
  }

  const mark = markTypeOf(spec);
  if (mark === "bar") {
    const enc = asRecord(spec.encoding);
    const yField = asString(asRecord(enc?.y)?.field);
    const colorField = asString(asRecord(enc?.color)?.field);
    if (yField === "group" && colorField === "level") {
      return parseStackedShares(spec, meta);
    }
    return parseBars(spec, meta);
  }

  if (mark === "rect") {
    return parseRect(spec, meta);
  }

  if (mark === "line") {
    return parseLines(spec, meta);
  }

  return null;
}

// ---- Grouping & filtering helpers ----

export function groupItemsByLayer(items: readonly EdaItem[]): Map<string, EdaItem[]> {
  const map = new Map<string, EdaItem[]>();
  for (const item of items) {
    const list = map.get(item.layer) ?? [];
    list.push(item);
    map.set(item.layer, list);
  }
  return map;
}

export function sortLayerStatuses(layers: readonly EdaLayerStatus[]): EdaLayerStatus[] {
  const order = new Map<string, number>(EDA_LAYER_ORDER.map((k, idx) => [k, idx]));
  return [...layers].sort((a, b) => (order.get(a.layer) ?? 99) - (order.get(b.layer) ?? 99));
}

export function splitMoreItems(more: readonly EdaItem[]): {
  extraCharts: EdaItem[];
  heldBack: EdaItem[];
} {
  const extraCharts: EdaItem[] = [];
  const heldBack: EdaItem[] = [];
  for (const item of more) {
    if (item.held_back.length > 0) {
      heldBack.push(item);
    } else {
      extraCharts.push(item);
    }
  }
  return { extraCharts, heldBack };
}

// ---- Error description (inline errors, never generic toast) ----

export type EdaErrorArea = "eda" | "outcome" | "features" | "patterns";

export function describeEdaError(
  error: unknown,
  context: { area: EdaErrorArea; projectId: string; datasetId?: string | null },
): StudioInlineError {
  const code = error instanceof ApiError ? error.code : null;
  const message =
    error instanceof Error && error.message.trim()
      ? error.message.trim()
      : typeof error === "string" && error.trim()
        ? error.trim()
        : "The EDA request could not be completed.";
  const datasetHref = context.datasetId
    ? datasetDetailHref(context.projectId, context.datasetId)
    : datasetsListHref(context.projectId);

  switch (code) {
    case "NOT_SEALED":
      return {
        code,
        title: "Confirmation seal required before viewing outcome relations",
        message,
        actions: [{ kind: "open_seal", label: "Decide seal" }],
      };

    case "PREDICTION_REQUIRED":
      return {
        code,
        title: "State your prediction first",
        message,
        actions: [],
      };

    case "DATASET_FILE_MISSING":
      return {
        code,
        title: "Dataset file missing",
        message,
        actions: [
          { kind: "upload_dataset", label: "Upload dataset again", href: datasetHref },
          { kind: "choose_data", label: "Switch dataset version" },
        ],
      };

    case "FORBIDDEN":
    case "PROJECT_NOT_WRITABLE":
      return {
        code,
        title: "Write access required",
        message,
        actions: [],
      };

    case "DATA_REFUSED": {
      const titles: Record<EdaErrorArea, string> = {
        eda: "EDA story could not run",
        outcome: "Outcome relation chart refused",
        features: "Could not read features",
        patterns: "Could not read patterns",
      };
      return {
        code,
        title: titles[context.area],
        message,
        actions: [],
      };
    }

    default: {
      const fallbackTitles: Record<EdaErrorArea, string> = {
        eda: "EDA job failed",
        outcome: "Could not open outcome chart",
        features: "Could not load features",
        patterns: "Could not load patterns",
      };
      return {
        code,
        title: fallbackTitles[context.area],
        message,
        actions: [{ kind: "retry", label: "Try again" }],
      };
    }
  }
}

// ---- Session cache (summary specs only; never raw rows) ----

function edaCacheKey(kind: "story" | "outcome", workspaceId: string, cleanVersion: string): string {
  return `dsw:phase6:${kind}:${workspaceId}:${cleanVersion}`;
}

export function readCachedEdaStory(workspaceId: string, cleanVersion: string | null): EdaStoryResult | null {
  if (!cleanVersion || typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(edaCacheKey("story", workspaceId, cleanVersion));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    const rec = asRecord(parsed);
    if (!rec || !Array.isArray(rec.items) || !Array.isArray(rec.layers)) return null;
    return parsed as EdaStoryResult;
  } catch {
    return null;
  }
}

export function writeCachedEdaStory(workspaceId: string, cleanVersion: string | null, story: EdaStoryResult): void {
  if (!cleanVersion || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(edaCacheKey("story", workspaceId, cleanVersion), JSON.stringify(story));
  } catch {
    // Ignore storage quota or private mode errors.
  }
}

export function readCachedOutcomeView(workspaceId: string, cleanVersion: string | null): OutcomeViewResponse | null {
  if (!cleanVersion || typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(edaCacheKey("outcome", workspaceId, cleanVersion));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    const rec = asRecord(parsed);
    if (!rec || !asRecord(rec.item) || typeof rec.look !== "string") return null;
    return parsed as OutcomeViewResponse;
  } catch {
    return null;
  }
}

export function writeCachedOutcomeView(
  workspaceId: string,
  cleanVersion: string | null,
  view: OutcomeViewResponse,
): void {
  if (!cleanVersion || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(edaCacheKey("outcome", workspaceId, cleanVersion), JSON.stringify(view));
  } catch {
    // Ignore storage quota or private mode errors.
  }
}
