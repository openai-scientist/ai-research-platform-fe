import { describe, expect, it, vi } from "vitest";

import {
  analyzeChartColumns,
  areEncodingsEqual,
  buildChartSpec,
  type ChartEncoding,
  chartEncodingStorageKey,
  encodedField,
  encodingFromChart,
  getAggregateDisabledReason,
  getChartKindDisabledReason,
  getColorColumnDisabledReason,
  getSortDisabledReason,
  getXColumnDisabledReason,
  getYColumnDisabledReason,
  hasRepeatedXValues,
  MAX_CHART_SERIES,
  planChart,
  readChartEncoding,
  suggestDefaultEncoding,
  writeChartEncoding,
} from "./ask-chart-spec";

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

  it("fits a categorical X column to bars even when Formulator suggests a line", () => {
    const plan = planChart({ chart_type: "Line Chart", encodings: { x: "g", y: "mean_v", color: "k" } }, columns, rows);
    expect(plan?.kind).toBe("bar");
    expect(plan?.series.map((s) => s.label)).toEqual(["x", "y"]);
    expect(plan?.data).toEqual([
      { g: "a", s0: 1.5, s1: 3 },
      { g: "b", s0: 2 },
    ]);
  });

  it("maps scatter and fits categorical area suggestions to bars", () => {
    expect(
      planChart({ chart_type: "Scatter Plot", encodings: { x: "mean_v", y: "mean_v" } }, columns, rows)?.kind,
    ).toBe("scatter");
    expect(planChart({ chart_type: "Area Chart", encodings: { x: "g", y: "mean_v" } }, columns, rows)).toMatchObject({
      kind: "bar",
      stacked: false,
    });
    expect(
      planChart({ chart_type: "Stacked Bar Chart", encodings: { x: "g", y: "mean_v" } }, columns, rows)?.stacked,
    ).toBe(true);
  });

  it("renders from backend chart.data when table rows are hidden", () => {
    const plan = planChart(
      {
        chart_type: "Bar Chart",
        encodings: { x: "g", y: "mean_v" },
        data: [
          { g: "a", mean_v: 4 },
          { g: "b", mean_v: 7 },
        ],
      },
      columns,
      [],
    );
    expect(plan?.kind).toBe("bar");
    expect(plan?.data).toEqual([
      { g: "a", mean_v: 4 },
      { g: "b", mean_v: 7 },
    ]);
  });

  it("returns null for what it cannot draw", () => {
    expect(planChart(null, columns, rows)).toBeNull();
    expect(planChart({ chart_type: "World Map", encodings: { x: "g", y: "mean_v" } }, columns, rows)).toBeNull();
    expect(planChart({ chart_type: "Bar Chart", encodings: { x: "g", y: "nope" } }, columns, rows)).toBeNull();
    expect(planChart({ chart_type: "Bar Chart", encodings: { x: "g", y: "mean_v" } }, columns, [])).toBeNull();
    expect(planChart({ chart_type: "Scatter Plot", encodings: { x: "g", y: "mean_v" } }, columns, rows)).toBeNull();
  });

  it("draws a regression as points with a trend line", () => {
    const points = Array.from({ length: 10 }, (_, i) => ({ hours: i + 1, ms: 300 - 5 * (i + 1) }));
    const chart = {
      chart_type: "Regression",
      encodings: { x: "hours", y: "ms" },
      config: { regressionMethod: "linear" },
    };
    const plan = planChart(chart, ["hours", "ms"], points);
    expect(plan?.kind).toBe("scatter");
    expect(plan?.trends?.[0].fit.slope).toBeCloseTo(-5);
    expect(plan?.trends?.[0].fit.explained).toBeCloseTo(1);
    expect(plan?.trends?.[0].fit.line).toHaveLength(2);
    const curve = planChart({ ...chart, config: { regressionMethod: "quad" } }, ["hours", "ms"], points);
    expect(curve?.trends?.[0].fit.slope).toBeNull();
  });

  it("takes the line and the boxes the server worked out over every row", () => {
    const line = [
      { x: 1, y: 9 },
      { x: 3, y: 5 },
    ];
    const trends = [{ label: null, slope: -2, explained: 0.5, count: 480, line }];
    const points = [
      { hours: 1, ms: 9 },
      { hours: 2, ms: 9 },
      { hours: 3, ms: 9 },
    ];
    const chart = { chart_type: "Regression", encodings: { x: "hours", y: "ms" }, config: { trends, averaged: true } };
    const plan = planChart(chart, ["hours", "ms"], points);
    expect(plan?.trends).toEqual([{ key: "s0", label: "ms", fit: { slope: -2, explained: 0.5, count: 480, line } }]);
    expect(plan?.averaged).toBe(true);

    const summed = [
      { office: "East", lowest: 1, lower_quarter: 2, median: 3, upper_quarter: 4, highest: 5, rows: 160 },
    ];
    const boxes = planChart(
      { chart_type: "Boxplot", encodings: { x: "office", y: "median" }, config: { measure: "ms" } },
      Object.keys(summed[0]),
      summed,
    );
    expect(boxes).toMatchObject({ kind: "box", yKey: "ms" });
    expect(boxes?.data).toEqual([{ office: "East", low: 1, q1: 2, middle: 3, q3: 4, high: 5, rows: 160 }]);
  });

  it("draws the other charts an answer may name", () => {
    const plan = (chart_type: string, encodings: Record<string, string>, data: Record<string, unknown>[] = rows) =>
      planChart({ chart_type, encodings }, Object.keys(data[0]), data);

    expect(plan("Pie Chart", { size: "mean_v", color: "g" })).toMatchObject({ kind: "bar", xKey: "g", yKey: "mean_v" });
    expect(plan("Bar Chart", { x: "mean_v", y: "g" })).toMatchObject({ kind: "bar", xKey: "g", yKey: "mean_v" });
    expect(plan("Grouped Bar Chart", { x: "g", y: "mean_v", group: "k" })?.series.map((s) => s.label)).toEqual([
      "x",
      "y",
    ]);
    expect(plan("Bar Chart", { x: "g", y: "mean_v", color: "g" })?.series).toHaveLength(1);
    expect(plan("Lollipop Chart", { x: "g", y: "mean_v" })?.kind).toBe("dot");

    const boxes = plan("Boxplot", { x: "g", y: "mean_v" });
    expect(boxes?.kind).toBe("box");
    expect(boxes?.data[0]).toEqual({ g: "a", low: 1.5, q1: 1.875, middle: 2.25, q3: 2.625, high: 3, rows: 2 });

    const ages = Array.from({ length: 50 }, (_, i) => ({ age: 20 + i }));
    const spread = plan("Density Plot", { x: "age" }, ages);
    expect(spread?.kind).toBe("hist");
    expect(spread?.data.reduce((sum, bar) => sum + Number(bar.rows), 0)).toBe(50);
  });

  it("keeps a scatter whose color has too many values, without the color", () => {
    const points = Array.from({ length: 20 }, (_, i) => ({ a: i, b: i * 2, age: i }));
    const plan = planChart(
      { chart_type: "Scatter Plot", encodings: { x: "a", y: "b", color: "age" } },
      ["a", "b", "age"],
      points,
    );
    expect(plan?.series).toHaveLength(1);
  });

  it("leaves the chart out past the group limit", () => {
    const many = Array.from({ length: MAX_CHART_SERIES + 1 }, (_, i) => ({ g: "a", mean_v: i, k: `k${i}` }));
    expect(
      planChart({ chart_type: "Bar Chart", encodings: { x: "g", y: "mean_v", color: "k" } }, columns, many),
    ).toBeNull();
  });
});

describe("buildChartSpec aggregation", () => {
  const repeatedRows = [
    { group: "B", score: 10, region: "North" },
    { group: "A", score: 4, region: "North" },
    { group: "A", score: 6, region: "North" },
    { group: "A", score: 20, region: "South" },
    { group: "B", score: 30, region: "South" },
  ];
  const repeatedCols = ["group", "score", "region"];

  it("aggregates repeated x values using sum, mean, count, min, and max", () => {
    const base: ChartEncoding = {
      kind: "bar",
      x: "group",
      y: "score",
      color: null,
      aggregate: "sum",
      sort: "none",
    };

    const sumPlan = buildChartSpec(repeatedCols, repeatedRows, { ...base, aggregate: "sum" });
    expect(sumPlan?.yLabel).toBe("sum(score)");
    expect(sumPlan?.data).toEqual([
      { group: "B", score: 40 },
      { group: "A", score: 30 },
    ]);

    const meanPlan = buildChartSpec(repeatedCols, repeatedRows, { ...base, aggregate: "mean" });
    expect(meanPlan?.yLabel).toBe("mean(score)");
    expect(meanPlan?.data).toEqual([
      { group: "B", score: 20 },
      { group: "A", score: 10 },
    ]);

    const countPlan = buildChartSpec(repeatedCols, repeatedRows, { ...base, aggregate: "count" });
    expect(countPlan?.data).toEqual([
      { group: "B", score: 2 },
      { group: "A", score: 3 },
    ]);

    const minPlan = buildChartSpec(repeatedCols, repeatedRows, { ...base, aggregate: "min" });
    expect(minPlan?.data).toEqual([
      { group: "B", score: 10 },
      { group: "A", score: 4 },
    ]);

    const maxPlan = buildChartSpec(repeatedCols, repeatedRows, { ...base, aggregate: "max" });
    expect(maxPlan?.data).toEqual([
      { group: "B", score: 30 },
      { group: "A", score: 20 },
    ]);
  });

  it("aggregates within (x, color) buckets when color is encoded", () => {
    const plan = buildChartSpec(repeatedCols, repeatedRows, {
      kind: "bar",
      x: "group",
      y: "score",
      color: "region",
      aggregate: "mean",
      sort: "x",
    });

    expect(plan?.yLabel).toBe("mean(score)");
    expect(plan?.series).toEqual([
      { key: "s0", label: "North" },
      { key: "s1", label: "South" },
    ]);
    expect(plan?.data).toEqual([
      { group: "A", s0: 5, s1: 20 },
      { group: "B", s0: 10, s1: 30 },
    ]);
  });
});

describe("buildChartSpec sorting", () => {
  const sortRows = [
    { cat: "C", day: "2026-01-10", val: 5 },
    { cat: "A", day: "2026-01-02", val: 30 },
    { cat: "B", day: "2026-01-05", val: 12 },
  ];
  const sortCols = ["cat", "day", "val"];

  it("sorts by x (text and date) and by y asc / y desc", () => {
    const byCat = buildChartSpec(sortCols, sortRows, {
      kind: "bar",
      x: "cat",
      y: "val",
      color: null,
      aggregate: "none",
      sort: "x",
    });
    expect(byCat?.data.map((r) => r.cat)).toEqual(["A", "B", "C"]);

    const byDate = buildChartSpec(
      sortCols,
      sortRows,
      { kind: "line", x: "day", y: "val", color: null, aggregate: "none", sort: "x" },
      [{ name: "day", type: "datetime" }],
    );
    expect(byDate?.data.map((r) => r.day)).toEqual(["2026-01-02", "2026-01-05", "2026-01-10"]);

    const byYAsc = buildChartSpec(sortCols, sortRows, {
      kind: "bar",
      x: "cat",
      y: "val",
      color: null,
      aggregate: "none",
      sort: "y_asc",
    });
    expect(byYAsc?.data.map((r) => r.val)).toEqual([5, 12, 30]);

    const byYDesc = buildChartSpec(sortCols, sortRows, {
      kind: "bar",
      x: "cat",
      y: "val",
      color: null,
      aggregate: "none",
      sort: "y_desc",
    });
    expect(byYDesc?.data.map((r) => r.val)).toEqual([30, 12, 5]);
  });
});

describe("encoding type guards and defaults", () => {
  it("reports disabled reasons for invalid chart kinds, columns, aggregates, and sort", () => {
    const infos = analyzeChartColumns(columns, rows, [
      { name: "g", type: "text" },
      { name: "mean_v", type: "number" },
      { name: "k", type: "text" },
    ]);
    const barEncoding: ChartEncoding = {
      kind: "bar",
      x: "g",
      y: "mean_v",
      color: null,
      aggregate: "none",
      sort: "none",
    };

    expect(getChartKindDisabledReason("scatter", barEncoding, infos, rows)).toContain("numeric X");
    expect(getChartKindDisabledReason("area", barEncoding, infos, rows)).toBeNull();
    const oneRow = [{ g: "a", mean_v: 1, k: "x" }];
    const oneRowInfos = analyzeChartColumns(columns, oneRow);
    expect(getChartKindDisabledReason("line", barEncoding, oneRowInfos, oneRow)).toContain("at least 2");
    expect(getChartKindDisabledReason("area", barEncoding, oneRowInfos, oneRow)).toContain("at least 2");

    const gInfo = infos[0];
    const vInfo = infos[1];
    expect(getXColumnDisabledReason(gInfo, "scatter")).toContain("numeric X");
    expect(getXColumnDisabledReason(gInfo, "bar")).toBeNull();
    expect(getYColumnDisabledReason(gInfo)).toContain("numeric");
    expect(getYColumnDisabledReason(vInfo)).toBeNull();

    const manyColor = analyzeChartColumns(
      ["c"],
      Array.from({ length: MAX_CHART_SERIES + 1 }, (_, i) => ({ c: `g${i}` })),
    )[0];
    expect(getColorColumnDisabledReason(manyColor)).toContain(`max ${MAX_CHART_SERIES}`);

    expect(hasRepeatedXValues(rows, "g", null)).toBe(true);
    expect(hasRepeatedXValues(rows, "g", "k")).toBe(false);
    expect(getAggregateDisabledReason(barEncoding, rows)).toBeNull();
    expect(getAggregateDisabledReason({ ...barEncoding, color: "k" }, rows)).toContain("unique");

    const scatterEncoding: ChartEncoding = {
      kind: "scatter",
      x: "mean_v",
      y: "mean_v",
      color: null,
      aggregate: "none",
      sort: "none",
    };
    expect(getAggregateDisabledReason(scatterEncoding, rows)).toContain("Scatter");
    expect(getSortDisabledReason(scatterEncoding)).toContain("Scatter");
    expect(getSortDisabledReason(barEncoding)).toBeNull();
  });

  it("returns null fallback suggestion for table-only non-numeric data", () => {
    const textOnlyRows = [
      { country: "VN", status: "ok" },
      { country: "US", status: "ok" },
    ];
    expect(suggestDefaultEncoding(["country", "status"], textOnlyRows)).toBeNull();
    expect(suggestDefaultEncoding(columns, rows)).toMatchObject({ kind: "bar", x: "g", y: "mean_v" });
  });
});

describe("encoding reset and sessionStorage persistence", () => {
  it("extracts default encoding, detects edits, and persists/resets per step safely", () => {
    const initial = encodingFromChart({ chart_type: "Bar Chart", encodings: { x: "g", y: "mean_v" } }, columns, rows);
    expect(initial).toEqual({
      kind: "bar",
      x: "g",
      y: "mean_v",
      color: null,
      aggregate: "none",
      sort: "none",
      stacked: false,
    });

    const edited: ChartEncoding = { ...(initial as ChartEncoding), kind: "area", aggregate: "mean", sort: "y_desc" };
    expect(areEncodingsEqual(initial, edited)).toBe(false);
    expect(areEncodingsEqual(initial, { ...(initial as ChartEncoding) })).toBe(true);

    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    };

    writeChartEncoding("step-1", edited, fakeStorage);
    expect(store.has(chartEncodingStorageKey("step-1"))).toBe(true);
    expect(readChartEncoding("step-1", columns, fakeStorage)).toEqual(edited);
    expect(readChartEncoding("step-1", ["other"], fakeStorage)).toBeNull();

    // Reset clears stored override
    writeChartEncoding("step-1", null, fakeStorage);
    expect(readChartEncoding("step-1", columns, fakeStorage)).toBeNull();

    // Handles storage errors gracefully
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error("denied");
      }),
      setItem: vi.fn(() => {
        throw new Error("quota");
      }),
      removeItem: vi.fn(() => {
        throw new Error("denied");
      }),
    };
    expect(readChartEncoding("step-1", columns, throwingStorage)).toBeNull();
    expect(() => writeChartEncoding("step-1", edited, throwingStorage)).not.toThrow();
    expect(() => writeChartEncoding("step-1", null, throwingStorage)).not.toThrow();
  });
});
