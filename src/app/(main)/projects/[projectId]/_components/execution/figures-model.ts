import type { ExecutionContents, ExecutionDesign, ExecutionFigure, Part } from "@/lib/api/services/fetch-execution";

import { comparisonName, configName, metricOf, plain } from "./execution-model";

/* The figures the locked plan asked for, from the numbers the backend already made for them. */

type Row = Record<string, unknown>;
export const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** The figure of one kind of a design, when its numbers were delivered. */
export const figureOf = (contents: ExecutionContents | undefined, design: string, key: string) =>
  contents?.figures.find((f) => f.design === design && f.key === key && f.state === "delivered" && f.rows?.length);

export const nameOf = (design: ExecutionDesign | undefined, id: string) => {
  const config = design?.configs.find((c) => c.id === id);
  return config ? configName(config, design?.configs) : id;
};

/** "…/development/C2-C1" or "C2-C1", as the comparison it names. */
function comparisonOf(result: unknown, design: ExecutionDesign | undefined) {
  const key =
    String(result ?? "")
      .split("/")
      .at(-1) ?? "";
  const [compared = "", reference = ""] = key.split("-");
  // one estimate: named by what it is of
  if (!reference) return { key, compared: design?.estimand?.contrast ?? compared, reference: "" };
  return { key, compared: nameOf(design, compared), reference: nameOf(design, reference) };
}

export const marginOf = (figure: ExecutionFigure): number | null => {
  const at = figure.references?.find((r) => r.kind === "smallest_difference")?.value;
  return typeof at === "number" ? Math.abs(at) : null;
};

/* ---- from the data to the analysis ---- */

export interface FlowStep {
  key: string;
  label: string;
  rows: number;
  /** What left at this step; null when nothing did. */
  left: string | null;
}

const LEFT: Record<string, { label: string; why: string }> = {
  outside_groups: { label: "In the groups compared", why: "in neither group" },
  exposure_missing: { label: "With a known amount", why: "with no amount" },
  outcome_missing: { label: "With a known outcome", why: "with no outcome" },
};

export function flowSteps(figure: ExecutionFigure, part: Part): FlowStep[] {
  return (figure.rows ?? [])
    .filter((r) => r.part === part)
    .sort((a, b) => Number(a.order) - Number(b.order))
    .flatMap((r): FlowStep[] => {
      const rows = num(r.rows);
      const step = String(r.step);
      if (rows === null) return [];
      if (step === "version") return [{ key: step, label: "All rows of the data", rows, left: null }];
      const other = part === "development" ? "kept aside for the final test" : "used for development";
      const said =
        step === "other_part"
          ? { label: part === "development" ? "Development rows" : "Rows kept aside", why: other }
          : (LEFT[step] ?? { label: plain(step.replaceAll("_", " ")), why: "left out" });
      const dropped = num(r.dropped);
      let left: string | null = null;
      // too few to count without pointing at someone: the backend holds the number back
      if (dropped === null) left = `a few rows ${said.why}`;
      else if (dropped > 0) left = `${dropped.toLocaleString("en-US")} ${dropped === 1 ? "row" : "rows"} ${said.why}`;
      return [{ key: step, label: said.label, rows, left }];
    });
}

/* ---- each configuration ---- */

export interface ConfigScore {
  id: string;
  name: string;
  baseline: boolean;
  mean: number;
  low: number | null;
  high: number | null;
  folds: number | null;
}

export function configScores(figure: ExecutionFigure, design: ExecutionDesign | undefined, part: Part): ConfigScore[] {
  return (figure.rows ?? []).flatMap((r) => {
    const mean = num(r.mean);
    if (r.part !== part || mean === null) return [];
    const id = String(r.config);
    const folds = num(r.folds);
    const spread = (folds ?? 1) > 1;
    return [
      {
        id,
        name: nameOf(design, id),
        baseline: r.role === "baseline",
        mean,
        low: spread ? num(r.lowest_fold) : null,
        high: spread ? num(r.highest_fold) : null,
        folds,
      },
    ];
  });
}

export function configsReading(scores: readonly ConfigScore[], design: ExecutionDesign | undefined): string {
  if (!design || scores.length < 2) return "";
  const better = design.rule.higher_is_better ? Math.max : Math.min;
  const best = scores.find((s) => s.mean === better(...scores.map((x) => x.mean)));
  const word = design.rule.higher_is_better ? "highest" : "lowest";
  return best
    ? `${best.name} has the ${word} average ${metricOf(design.metric).short}, the best of the ${scores.length}.`
    : "";
}

/* ---- the difference on each test split ---- */

export interface FoldRow {
  key: string;
  label: string;
  reading: string;
  points: { fold: number; difference: number; better: boolean }[];
  mean: number;
}

/** `order`: the comparisons as the answers list them ("C3-C2"); those it does not name come last. */
export function foldRows(
  figure: ExecutionFigure,
  design: ExecutionDesign | undefined,
  order: readonly string[] = [],
): FoldRow[] {
  const groups = new Map<string, Row[]>();
  for (const r of figure.rows ?? [])
    if (num(r.difference) !== null) groups.set(String(r.result), [...(groups.get(String(r.result)) ?? []), r]);
  const higher = design?.rule.higher_is_better ?? false;
  const place = (result: string) => order.indexOf(comparisonOf(result, design).key) + 1 || order.length + 1;
  const listed = [...groups].sort(([a], [b]) => place(a) - place(b));
  return listed.map(([key, rows]) => {
    const { compared, reference } = comparisonOf(key, design);
    const points = rows.map((r) => {
      const difference = Number(r.difference);
      return { fold: Number(r.fold), difference, better: higher ? difference > 0 : difference < 0 };
    });
    const won = points.filter((p) => p.better).length;
    return {
      key,
      label: comparisonName({ compared, reference }),
      reading: `${compared} did better on ${won} of ${points.length} test splits.`,
      points,
      mean: points.reduce((sum, p) => sum + p.difference, 0) / points.length,
    };
  });
}

/* ---- predicted against observed ---- */

export interface FitPoint {
  predicted: number;
  observed: number;
  low: number | null;
  high: number | null;
  n: number | null;
}

/** One panel per configuration, on the rows kept aside once they were scored. */
export function fitPanels(figure: ExecutionFigure, design: ExecutionDesign | undefined, only?: Part) {
  const rows = figure.rows ?? [];
  const part: Part = only ?? (rows.some((r) => r.part === "sealed") ? "sealed" : "development");
  const panels = new Map<string, FitPoint[]>();
  for (const r of rows) {
    const predicted = num(r.predicted);
    const observed = num(r.observed);
    if (r.part !== part || predicted === null || observed === null) continue;
    const point = { predicted, observed, low: num(r.low), high: num(r.high), n: num(r.n) };
    panels.set(String(r.config), [...(panels.get(String(r.config)) ?? []), point]);
  }
  const all = [...panels.values()].flat().flatMap((p) => [p.predicted, p.observed, p.low, p.high]);
  const values = all.filter((v): v is number => v !== null);
  return {
    part,
    panels: [...panels].map(([id, points]) => ({ id, name: nameOf(design, id), points })),
    domain: axisDomain(Math.min(...values), Math.max(...values)),
  };
}

/** Round ends around the values, and the ticks between them. */
export function axisDomain(min: number, max: number): { from: number; to: number; ticks: number[] } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { from: 0, to: 1, ticks: [0, 1] };
  const rough = (max - min || Math.abs(max) || 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5, 10].find((m) => m * power >= rough) ?? 10) * power;
  const from = Math.floor(min / step) * step;
  const count = Math.max(1, Math.ceil(max / step - from / step - 1e-9));
  const ticks = Array.from({ length: count + 1 }, (_, i) => Number((from + i * step).toPrecision(10)));
  return { from: ticks[0], to: ticks.at(-1) as number, ticks };
}

/* ---- the main analysis beside the others ---- */

export interface OtherAnalyses {
  key: string;
  label: string;
  rows: { label: string; estimate: number; low: number | null; high: number | null; main: boolean; part: string }[];
}

/** The main result of each comparison with the same comparison under every other choice that was run. */
export function otherAnalyses(figure: ExecutionFigure, design: ExecutionDesign | undefined): OtherAnalyses[] {
  const groups = new Map<string, OtherAnalyses>();
  // the relation read in two parts comes as two lines of one name: the lower amounts, then the higher ones
  const parts = new Map<string, number>();
  for (const r of figure.rows ?? []) {
    const estimate = num(r.estimate);
    if (estimate === null || !r.result) continue;
    const { key, compared, reference } = comparisonOf(r.result, design);
    const group = groups.get(key) ?? { key, label: comparisonName({ compared, reference }), rows: [] };
    const main = r.analysis === "main";
    let name = main ? "Main analysis" : plain(String(r.name ?? r.analysis).replaceAll("_", " "));
    if (r.analysis === "straight_line") {
      const at = `${key}/${r.part}`;
      const nth = parts.get(at) ?? 0;
      parts.set(at, nth + 1);
      name = nth === 0 ? "Lower amounts only" : "Higher amounts only";
    }
    const row = {
      label: `${name.replace(/^\w/, (c) => c.toUpperCase())} · ${r.part === "sealed" ? "rows kept aside" : "development rows"}`,
      estimate,
      low: num(r.low),
      high: num(r.high),
      main,
      part: String(r.part),
    };
    // two limits of the data can lead to the same choice: it is one line, not the same line twice
    const same = (x: typeof row) =>
      x.label === row.label && x.estimate === row.estimate && x.low === row.low && x.high === row.high;
    if (!group.rows.some(same)) group.rows.push(row);
    groups.set(key, group);
  }
  return (
    [...groups.values()]
      .filter((g) => g.rows.some((r) => !r.main))
      // the main result only on the rows the others were run on
      .map((g) => ({ ...g, rows: g.rows.filter((r) => !r.main || g.rows.some((x) => !x.main && x.part === r.part)) }))
      .map((g) => ({ ...g, rows: g.rows.sort((a, b) => Number(b.main) - Number(a.main)) }))
  );
}

/* ---- the numbers themselves ---- */

/** Kinds drawn by a figure of their own, here or in the result cards. */
const DRAWN = new Set(["flow", "effect", "ablation", "folds", "configs", "residuals", "robustness"]);

export const undrawnFigures = (contents: ExecutionContents | undefined, design: string) =>
  (contents?.figures ?? []).filter(
    (f) => f.design === design && f.state === "delivered" && f.rows?.length && !DRAWN.has(f.key ?? ""),
  );

/** A figure's rows as a table: no internal keys, configurations by their name. */
export function numbersTable(figure: ExecutionFigure, design: ExecutionDesign | undefined) {
  const skipped = new Set(["order", "level", "why", "not_carried_out", "label", "by"]);
  const rows = figure.rows ?? [];
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter(
    (c) => !skipped.has(c) && rows.some((r) => r[c] !== null && r[c] !== undefined),
  );
  const cell = (column: string, value: unknown): string => {
    if (value === null || value === undefined) return "–";
    if (typeof value === "number") return Number.isInteger(value) ? value.toLocaleString("en-US") : value.toFixed(3);
    if (typeof value === "boolean") return value ? "yes" : "no";
    const text = String(value);
    if (column === "part") return text === "sealed" ? "kept aside" : text;
    if (column === "config") return nameOf(design, text);
    if (column === "result") {
      const { compared, reference } = comparisonOf(text, design);
      return comparisonName({ compared, reference });
    }
    if (column === "metric") return metricOf(text).short;
    return plain(text.replaceAll("_", " "));
  };
  return {
    columns: columns.map((c) => c.replaceAll("_", " ").replace(/^\w/, (x) => x.toUpperCase())),
    rows: rows.map((r) => columns.map((c) => cell(c, r[c]))),
    numeric: columns.map((c) => rows.some((r) => typeof r[c] === "number")),
  };
}
