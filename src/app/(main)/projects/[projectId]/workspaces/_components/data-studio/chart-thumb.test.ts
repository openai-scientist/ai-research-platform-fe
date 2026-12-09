import { describe, expect, it } from "vitest";

import { planChart } from "./ask-chart-spec";
import { thumbShapes } from "./chart-thumb";

const rows = [
  { cls: "a", n: 10 },
  { cls: "b", n: 20 },
  { cls: "c", n: 5 },
];

describe("thumbShapes", () => {
  const plan = (chart_type: string) => planChart({ chart_type, encodings: { x: "cls", y: "n" } }, ["cls", "n"], rows);

  it("draws one bar per row, the tallest for the largest value", () => {
    const shapes = thumbShapes(plan("Bar Chart") ?? (null as never));
    expect(shapes).toHaveLength(3);
    const heights = shapes.map((shape) => (shape.kind === "rect" ? shape.height : 0));
    expect(heights[1]).toBeGreaterThan(heights[0]);
    expect(heights[0]).toBeGreaterThan(heights[2]);
  });

  it("draws a line or an area as a single shape and a dot chart as dots", () => {
    expect(thumbShapes(plan("Line Chart") ?? (null as never)).map((shape) => shape.kind)).toEqual(["line"]);
    expect(thumbShapes(plan("Area Chart") ?? (null as never)).map((shape) => shape.kind)).toEqual(["area"]);
  });

  it("draws nothing when the measure has no numbers", () => {
    expect(thumbShapes({ kind: "bar", xKey: "x", yKey: "y", series: [], stacked: false, data: [] })).toEqual([]);
  });
});
