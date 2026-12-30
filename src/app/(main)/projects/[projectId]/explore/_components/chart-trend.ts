export type TrendMethod = "linear" | "log" | "exp" | "pow" | "poly";

export interface TrendPoint {
  x: number;
  y: number;
}

export interface TrendFit {
  /** How much y changes for one more of x; only a straight line has one number for it. */
  slope: number | null;
  /** Share of the spread in y the line accounts for, 0 to 1. */
  explained: number | null;
  count: number;
  /** The line itself, ready to draw: two points when it is straight. */
  line: TrendPoint[];
}

const LINE_STEPS = 40;
const MAX_ORDER = 6;

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Solves `matrix · result = target` by elimination, or null when the points do not settle it. */
function solve(matrix: number[][], target: number[]): number[] | null {
  const size = target.length;
  const rows = matrix.map((row, index) => [...row, target[index]]);
  for (let col = 0; col < size; col++) {
    let best = col;
    for (let row = col + 1; row < size; row++) if (Math.abs(rows[row][col]) > Math.abs(rows[best][col])) best = row;
    if (Math.abs(rows[best][col]) < 1e-9) return null;
    [rows[col], rows[best]] = [rows[best], rows[col]];
    for (let row = 0; row < size; row++) {
      if (row === col) continue;
      const factor = rows[row][col] / rows[col][col];
      for (let k = col; k <= size; k++) rows[row][k] -= factor * rows[col][k];
    }
  }
  return rows.map((row, index) => row[size] / row[index]);
}

/** Least squares through the points: a straight line for order 1, a curve above it. */
function fitCurve(points: readonly TrendPoint[], order: number): ((x: number) => number) | null {
  const xs = points.map((point) => point.x);
  const centre = mean(xs);
  const scale = Math.max(...xs.map((x) => Math.abs(x - centre)));
  if (!(scale > 0) || new Set(xs).size <= order) return null;
  const powers = points.map((point) => {
    const z = (point.x - centre) / scale;
    return Array.from({ length: order + 1 }, (_, power) => z ** power);
  });
  const matrix = Array.from({ length: order + 1 }, (_, row) =>
    Array.from({ length: order + 1 }, (_unused, col) => powers.reduce((sum, p) => sum + p[row] * p[col], 0)),
  );
  const target = Array.from({ length: order + 1 }, (_, row) =>
    powers.reduce((sum, p, index) => sum + p[row] * points[index].y, 0),
  );
  const weights = solve(matrix, target);
  if (!weights) return null;
  return (x) => {
    const z = (x - centre) / scale;
    return weights.reduce((sum, weight, power) => sum + weight * z ** power, 0);
  };
}

function curveFor(points: readonly TrendPoint[], method: TrendMethod, order: number) {
  if (method === "log") {
    if (points.some((point) => point.x <= 0)) return null;
    const inner = fitCurve(
      points.map((point) => ({ x: Math.log(point.x), y: point.y })),
      1,
    );
    return inner && ((x: number) => inner(Math.log(x)));
  }
  if (method === "exp") {
    if (points.some((point) => point.y <= 0)) return null;
    const inner = fitCurve(
      points.map((point) => ({ x: point.x, y: Math.log(point.y) })),
      1,
    );
    return inner && ((x: number) => Math.exp(inner(x)));
  }
  if (method === "pow") {
    if (points.some((point) => point.x <= 0 || point.y <= 0)) return null;
    const inner = fitCurve(
      points.map((point) => ({ x: Math.log(point.x), y: Math.log(point.y) })),
      1,
    );
    return inner && ((x: number) => Math.exp(inner(Math.log(x))));
  }
  return fitCurve(points, method === "poly" ? Math.min(MAX_ORDER, Math.max(1, Math.round(order))) : 1);
}

const isPoint = (value: unknown): value is TrendPoint =>
  Boolean(value) &&
  typeof value === "object" &&
  Number.isFinite((value as TrendPoint).x) &&
  Number.isFinite((value as TrendPoint).y);

/** The lines the server fitted over every row, one per group; empty when the answer carries none. */
export function readTrends(config: unknown): { label: string | null; fit: TrendFit }[] {
  const given = config && typeof config === "object" ? (config as Record<string, unknown>).trends : null;
  if (!Array.isArray(given)) return [];
  return given.flatMap((item: Record<string, unknown> | null) => {
    const line = Array.isArray(item?.line) ? item.line.filter(isPoint) : [];
    if (!item || line.length < 2) return [];
    return [
      {
        label: typeof item.label === "string" ? item.label : null,
        fit: {
          slope: typeof item.slope === "number" ? item.slope : null,
          explained: typeof item.explained === "number" ? item.explained : null,
          count: typeof item.count === "number" ? item.count : 0,
          line,
        },
      },
    ];
  });
}

/** The trend line through the points, or null when there are too few to say anything. */
export function fitTrend(points: readonly TrendPoint[], method: TrendMethod, order = 2): TrendFit | null {
  if (points.length < 3) return null;
  const at = curveFor(points, method, order);
  if (!at) return null;

  const straight = method === "linear" || (method === "poly" && order === 1);
  const xs = points.map((point) => point.x);
  const from = Math.min(...xs);
  const to = Math.max(...xs);
  const steps = straight ? 1 : LINE_STEPS;
  const line = Array.from({ length: steps + 1 }, (_, index) => {
    const x = from + ((to - from) * index) / steps;
    return { x, y: at(x) };
  });
  if (line.some((point) => !Number.isFinite(point.y))) return null;

  const middle = mean(points.map((point) => point.y));
  const spread = points.reduce((sum, point) => sum + (point.y - middle) ** 2, 0);
  const left = points.reduce((sum, point) => sum + (point.y - at(point.x)) ** 2, 0);
  return {
    slope: straight ? (line[1].y - line[0].y) / (to - from) : null,
    explained: spread > 0 ? Math.min(1, Math.max(0, 1 - left / spread)) : null,
    count: points.length,
    line,
  };
}

/** Data Formulator's `config` of a Regression chart, read as one of the lines drawn here. */
export function trendFromConfig(config: unknown): { method: TrendMethod; order: number } {
  const given = config && typeof config === "object" ? (config as Record<string, unknown>) : {};
  const method = String(given.regressionMethod ?? "linear").toLowerCase();
  const order = Number(given.polyOrder);
  if (method === "quad") return { method: "poly", order: 2 };
  if (method === "poly") return { method, order: Number.isFinite(order) && order >= 1 ? order : 3 };
  if (method === "log" || method === "exp" || method === "pow") return { method, order: 1 };
  return { method: "linear", order: 1 };
}

const short = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 });

/** What the trend line says, in a sentence a reader can repeat. */
export function trendWords(x: string, y: string, trends: readonly { label: string; fit: TrendFit }[]): string | null {
  if (trends.length === 0) return null;
  if (trends.length > 1) {
    const slopes = trends.filter((trend) => trend.fit.slope !== null);
    if (slopes.length === 0) return "Each line is the trend of one group.";
    const each = slopes.map(({ label, fit }) => {
      const slope = fit.slope ?? 0;
      return `${label} ${slope > 0 ? "+" : ""}${short.format(slope)}`;
    });
    return `Trend lines: the change in ${y} for each extra 1 in ${x} is ${each.join(", ")}.`;
  }
  const { fit } = trends[0];
  const share =
    fit.explained === null ? "" : ` It accounts for about ${Math.round(fit.explained * 100)}% of the spread in ${y}.`;
  if (fit.slope === null) return `The curve is the trend through ${short.format(fit.count)} points.${share}`;
  const way = fit.slope < 0 ? "goes down" : "goes up";
  return `Trend line: for each extra 1 in ${x}, ${y} ${way} by about ${short.format(Math.abs(fit.slope))} on average.${share}`;
}
