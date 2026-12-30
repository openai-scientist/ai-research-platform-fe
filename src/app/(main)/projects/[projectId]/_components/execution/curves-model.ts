import type { ExecutionDesign, ExecutionFigure, Part } from "@/lib/api/services/fetch-execution";

import { axisDomain, nameOf, num } from "./figures-model";

/* The figures of a classification, a forecast, a comparison of groups or a clustering. */

export type CurveKey = "pr_curve" | "roc_curve" | "decision_curve" | "forecast";

interface CurveKind {
  x: string;
  y: string;
  xLabel: string;
  yLabel: string;
  how: string;
}

export const CURVES: Record<CurveKey, CurveKind> = {
  pr_curve: {
    x: "x",
    y: "y",
    xLabel: "Share of the cases found",
    yLabel: "Share of alarms that are right",
    how: "Higher is better. The dashed line is what flagging rows at random would reach.",
  },
  roc_curve: {
    x: "x",
    y: "y",
    xLabel: "Share of non-cases flagged by mistake",
    yLabel: "Share of the cases found",
    how: "The closer a line is to the top left corner, the better. The dashed line is what guessing would reach.",
  },
  decision_curve: {
    x: "threshold",
    y: "net_benefit",
    xLabel: "Predicted chance at which one acts",
    yLabel: "Net benefit",
    how: "Higher is better. A model is worth using where its line is above both acting on everyone (dashed) and acting on no one (zero).",
  },
  forecast: {
    x: "origin",
    y: "predicted",
    xLabel: "Test period",
    yLabel: "Average value",
    how: "Each point is the average over one test period. The closer a line is to the observed one, the better.",
  },
};

export const isCurve = (key: string | null | undefined): key is CurveKey => key != null && key in CURVES;

/** The parts of the data a figure has rows for, development first. */
export const partsOf = (figure: ExecutionFigure): Part[] =>
  (["development", "sealed"] as const).filter((part) => figure.rows?.some((r) => r.part === part));

/** The part a result is read on: the rows kept aside once they were scored. */
export const readPart = (figure: ExecutionFigure): Part => partsOf(figure).at(-1) ?? "development";

export interface CurveSeries {
  /** The field of the points that holds it; no dots, which a chart reads as a path. */
  id: string;
  name: string;
  baseline: boolean;
}

export type CurvePoint = { x: number } & Record<string, number | null>;

/** The line that is not a model: what was observed, or acting on everyone. */
export const REFERENCE = "reference";

export function curves(figure: ExecutionFigure, design: ExecutionDesign | undefined, part: Part) {
  if (!isCurve(figure.key)) return null;
  const kind = CURVES[figure.key];
  const beside = { decision_curve: "act_on_all", forecast: "observed" }[figure.key as string];
  const series = new Map<string, CurveSeries>();
  const points = new Map<number, CurvePoint>();
  for (const r of figure.rows ?? []) {
    const x = num(r[kind.x]);
    if (r.part !== part || x === null) continue;
    const id = String(r.config);
    const baseline = design?.configs.find((c) => c.id === id)?.role === "baseline";
    if (!series.has(id)) series.set(id, { id, name: nameOf(design, id), baseline });
    const point = points.get(x) ?? { x };
    point[id] = num(r[kind.y]);
    if (beside) point[REFERENCE] = num(r[beside]);
    points.set(x, point);
  }
  const lines = [...series.values()];
  const drawn = [...points.values()].sort((a, b) => a.x - b.x);
  const values = drawn.flatMap((p) => lines.map((s) => p[s.id])).filter((v): v is number => v != null);
  if (!values.length) return null;
  if (figure.key === "forecast") values.push(...drawn.map((p) => p[REFERENCE]).filter((v): v is number => v != null));
  const share = figure.key === "pr_curve" || figure.key === "roc_curve";
  // acting on everyone falls far below zero: the axis follows the models
  const floor = figure.key === "decision_curve" ? Math.min(0, ...values) : Math.min(...values);
  const cases = figure.references?.find((r) => r.kind === "share_of_cases" && (r.part ?? part) === part)?.value;
  return {
    kind,
    series: lines,
    points: drawn,
    x: figure.key === "forecast" ? null : { from: 0, to: 1, ticks: [0, 0.25, 0.5, 0.75, 1] },
    y: share ? { from: 0, to: 1, ticks: [0, 0.25, 0.5, 0.75, 1] } : axisDomain(floor, Math.max(...values)),
    /** What a random guess reaches on a precision curve. */
    chance: figure.key === "pr_curve" ? num(cases) : null,
  };
}

/* ---- the outcome in each group ---- */

export interface GroupSpread {
  name: string;
  n: number | null;
  /** The share of cases, for a yes-or-no outcome. */
  share: number | null;
  /** The shares of the group's rows over bins that every group has in common. */
  bins: { from: number; to: number; share: number | null }[];
}

/** Groups cut from an amount are named by where they end; each is read better with where it starts too. */
function ranges(groups: GroupSpread[]): GroupSpread[] {
  const ends = groups.map((g) => /^(.+) up to (-?[\d.]+)$/.exec(g.name));
  if (groups.length < 2 || ends.some((m) => !m || m[1] !== ends[0]?.[1])) return groups;
  return groups.map((g, i) => (i ? { ...g, name: `${ends[i]?.[1]} ${ends[i - 1]?.[2]} to ${ends[i]?.[2]}` } : g));
}

export function groupSpreads(figure: ExecutionFigure, part: Part): GroupSpread[] {
  const groups = new Map<string, GroupSpread>();
  for (const r of figure.rows ?? []) {
    if (r.part !== part || r.group == null) continue;
    const name = String(r.group);
    const group = groups.get(name) ?? { name: name === "all" ? "All rows" : name, n: num(r.n), share: null, bins: [] };
    const [from, to] = [num(r.from), num(r.to)];
    if (from !== null && to !== null) group.bins.push({ from, to, share: num(r.share) });
    else group.share = num(r.share);
    groups.set(name, group);
  }
  return ranges([...groups.values()].filter((g) => g.share !== null || g.bins.length));
}

/* ---- how alike the groups are ---- */

export function balanceRows(figure: ExecutionFigure, part: Part) {
  const line = Math.max(
    0,
    ...(figure.references ?? []).filter((r) => r.kind === "balance_line").map((r) => Math.abs(r.value ?? 0)),
  );
  const rows = (figure.rows ?? [])
    .flatMap((r) => {
      const apart = num(r.standardized_difference);
      return r.part === part && apart !== null ? [{ column: String(r.column), apart }] : [];
    })
    .sort((a, b) => Math.abs(b.apart) - Math.abs(a.apart));
  return { line, rows, edge: Math.max(line, ...rows.map((r) => Math.abs(r.apart))) * 1.15 || 1 };
}

/* ---- clusters ---- */

export function clusterSizes(figure: ExecutionFigure, design: ExecutionDesign | undefined, part: Part) {
  const found = new Map<string, { cluster: string; n: number | null }[]>();
  for (const r of figure.rows ?? []) {
    if (r.part !== part || r.cluster == null) continue;
    const id = String(r.config);
    found.set(id, [...(found.get(id) ?? []), { cluster: String(r.cluster), n: num(r.n) }]);
  }
  return [...found].map(([id, sizes]) => ({ id, name: nameOf(design, id), sizes }));
}

/* ---- a file of the package as a figure ---- */

/** The figure a file holds, drawn from the file itself so that the picture is what gets downloaded. */
export function figureOfFile(figure: ExecutionFigure, [head = [], ...lines]: string[][]): ExecutionFigure {
  const value = (cell: string): unknown => {
    if (cell === "") return null;
    if (/^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(cell)) return Number(cell);
    if (/^(true|false)$/i.test(cell)) return cell.toLowerCase() === "true";
    return cell;
  };
  return {
    ...figure,
    state: "delivered",
    rows: lines.map((l) => Object.fromEntries(head.map((column, at) => [column, value(l[at] ?? "")]))),
  };
}
