import { describe, expect, it } from "vitest";

import { encodedField, MAX_CHART_SERIES, planChart } from "./ask-chart-spec";

const rows = [
  { g: "a", mean_v: 1.5, k: "x" },
  { g: "b", mean_v: 2, k: "x" },
  { g: "a", mean_v: 3, k: "y" },
];
const columns = ["g", "mean_v", "k"];

describe("encodedField", () => {
  it("reads a name or a field object", () => {
    expect(encodedField("g")).toBe("g");
    expect(encodedField({ field: "g" })).toBe("g");
    expect(encodedField(undefined)).toBeNull();
    expect(encodedField("")).toBeNull();
  });
});

describe("planChart", () => {
  it("maps a bar chart", () => {
    const plan = planChart({ chart_type: "Bar Chart", encodings: { x: "g", y: "mean_v" } }, columns, rows);
    expect(plan?.kind).toBe("bar");
    expect(plan?.series).toEqual([{ key: "mean_v", label: "mean_v" }]);
    expect(plan?.data[1]).toEqual({ g: "b", mean_v: 2 });
  });

  it("splits by color into one series per group", () => {
    const plan = planChart({ chart_type: "Line Chart", encodings: { x: "g", y: "mean_v", color: "k" } }, columns, rows);
    expect(plan?.kind).toBe("line");
    expect(plan?.series.map((s) => s.label)).toEqual(["x", "y"]);
    expect(plan?.data).toEqual([
      { g: "a", s0: 1.5, s1: 3 },
      { g: "b", s0: 2 },
    ]);
  });

  it("maps scatter and area, and stacks an area", () => {
    expect(
      planChart({ chart_type: "Scatter Plot", encodings: { x: "mean_v", y: "mean_v" } }, columns, rows)?.kind,
    ).toBe("scatter");
    expect(planChart({ chart_type: "Area Chart", encodings: { x: "g", y: "mean_v" } }, columns, rows)?.stacked).toBe(
      true,
    );
    expect(
      planChart({ chart_type: "Stacked Bar Chart", encodings: { x: "g", y: "mean_v" } }, columns, rows)?.stacked,
    ).toBe(true);
  });

  it("returns null for what it cannot draw", () => {
    expect(planChart(null, columns, rows)).toBeNull();
    expect(planChart({ chart_type: "Pie Chart", encodings: { x: "g", y: "mean_v" } }, columns, rows)).toBeNull();
    expect(planChart({ chart_type: "Bar Chart", encodings: { x: "g", y: "nope" } }, columns, rows)).toBeNull();
    expect(planChart({ chart_type: "Bar Chart", encodings: { x: "mean_v", y: "g" } }, columns, rows)).toBeNull();
    expect(planChart({ chart_type: "Bar Chart", encodings: { x: "g", y: "mean_v" } }, columns, [])).toBeNull();
    expect(planChart({ chart_type: "Scatter Plot", encodings: { x: "g", y: "mean_v" } }, columns, rows)).toBeNull();
  });

  it("leaves the chart out past the group limit", () => {
    const many = Array.from({ length: MAX_CHART_SERIES + 1 }, (_, i) => ({ g: "a", mean_v: i, k: `k${i}` }));
    expect(
      planChart({ chart_type: "Bar Chart", encodings: { x: "g", y: "mean_v", color: "k" } }, columns, many),
    ).toBeNull();
  });
});
