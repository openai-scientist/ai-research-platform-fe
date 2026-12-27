import type { ChartPlan } from "./ask-chart-spec";

const WIDTH = 64;
const HEIGHT = 44;
const PAD = 4;
const MAX_POINTS = 24;

export type ThumbShape =
  | { kind: "rect"; x: number; y: number; width: number; height: number }
  | { kind: "dot"; x: number; y: number }
  | { kind: "line"; points: string }
  | { kind: "area"; points: string };

/** The marks of a tiny, unlabelled drawing of a planned chart: the first series only, at most 24 points. */
export function thumbShapes(plan: ChartPlan): ThumbShape[] {
  const key = plan.series[0]?.key;
  if (!key) return [];
  const rows = plan.data.filter((row) => plan.kind !== "scatter" || row.group === key).slice(0, MAX_POINTS);
  const ys = rows.map((row) =>
    typeof row[plan.kind === "scatter" ? plan.yKey : key] === "number"
      ? Number(row[plan.kind === "scatter" ? plan.yKey : key])
      : null,
  );
  const known = ys.filter((value): value is number => value !== null);
  if (known.length === 0) return [];

  const innerW = WIDTH - PAD * 2;
  const innerH = HEIGHT - PAD * 2;
  const lo = Math.min(0, ...known);
  const hi = Math.max(0, ...known);
  const span = hi - lo || 1;
  const yAt = (value: number) => PAD + innerH - ((value - lo) / span) * innerH;
  const base = yAt(0);

  if (plan.kind === "scatter") {
    const xs = rows.map((row) => Number(row[plan.xKey]));
    const xLo = Math.min(...xs);
    const xSpan = Math.max(...xs) - xLo || 1;
    return rows.flatMap((_, index) =>
      ys[index] === null
        ? []
        : [{ kind: "dot" as const, x: PAD + ((xs[index] - xLo) / xSpan) * innerW, y: yAt(ys[index] as number) }],
    );
  }

  const step = innerW / Math.max(rows.length, 1);
  if (plan.kind === "bar" || plan.kind === "hist") {
    const barW = Math.min(12, step * 0.7);
    return ys.flatMap((value, index) => {
      if (value === null) return [];
      const top = Math.min(yAt(value), base);
      return [
        {
          kind: "rect" as const,
          x: PAD + index * step + (step - barW) / 2,
          y: top,
          width: barW,
          height: Math.max(1, Math.abs(base - yAt(value))),
        },
      ];
    });
  }

  const at = (index: number) => (rows.length === 1 ? WIDTH / 2 : PAD + (index / (rows.length - 1)) * innerW);
  const coords = ys.flatMap((value, index) => (value === null ? [] : [[at(index), yAt(value)] as const]));
  if (plan.kind === "dot" || plan.kind === "box") return coords.map(([x, y]) => ({ kind: "dot" as const, x, y }));
  const points = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`);
  if (plan.kind === "area" && coords.length > 1) {
    const first = coords[0][0].toFixed(1);
    const last = coords[coords.length - 1][0].toFixed(1);
    return [
      { kind: "area", points: [`${first},${base.toFixed(1)}`, ...points, `${last},${base.toFixed(1)}`].join(" ") },
    ];
  }
  return [{ kind: "line", points: points.join(" ") }];
}

/** A small decorative drawing of a result's chart for a chat card; it takes the text color of its parent. */
export function ChartThumb({ plan }: { plan: ChartPlan }) {
  const shapes = thumbShapes(plan);
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-11 w-16 max-w-full shrink-0"
      aria-hidden="true"
      focusable="false"
    >
      {shapes.map((shape, index) => {
        const key = `${shape.kind}-${index}`;
        if (shape.kind === "rect")
          return (
            <rect
              key={key}
              x={shape.x}
              y={shape.y}
              width={shape.width}
              height={shape.height}
              rx={Math.min(1, shape.width / 4)}
              fill="currentColor"
            />
          );
        if (shape.kind === "dot") return <circle key={key} cx={shape.x} cy={shape.y} r={2.2} fill="currentColor" />;
        if (shape.kind === "area")
          return (
            <polygon
              key={key}
              points={shape.points}
              fill="currentColor"
              fillOpacity={0.25}
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
          );
        return (
          <polyline
            key={key}
            points={shape.points}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}
    </svg>
  );
}
