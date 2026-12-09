import { describe, expect, it } from "vitest";

import { formatJobErrorMessage, isBareExceptionName, jobErrorCode } from "@/lib/api/services/fetch-data-ask";
import type { DataStep } from "@/lib/api/services/fetch-data-threads";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { ApiError } from "@/types/api";

import { availableChartKinds, chartEncodingChips, planChart, withChartKind } from "./ask-chart-spec";
import {
  buildRowsHiddenSuggestions,
  buildThreadChain,
  deriveComposerReason,
  deriveSealControl,
  deriveStudioPhase,
  deriveStudioStatus,
  FULL_SCREEN_STORAGE_KEY,
  formatColumnTypeMark,
  formatSourceReadLabel,
  formatStepRailSummary,
  formatStepSubtitle,
  isNumericType,
  isStudioBroken,
  readFullScreenPreference,
  stepExplanation,
  stepTitle,
  workspaceLabel,
  writeFullScreenPreference,
} from "./studio-model";
import { columnMark } from "./thread-tree";

const makeWorkspace = (id: string, kind: string, name = id): ProjectWorkspace => ({
  id,
  project_id: "proj-1",
  kind,
  name,
  last_seq: 0,
});

const makeStep = (id: string, parentId: string | null = null, overrides: Partial<DataStep> = {}): DataStep => ({
  id,
  thread_id: "t1",
  parent_step_id: parentId,
  question: `Question ${id}`,
  status: "ok",
  message: null,
  code: "df.head()",
  rows: [
    { cls: "1", avg: 10 },
    { cls: "2", avg: 20 },
  ],
  row_count: 2,
  columns: ["cls", "avg"],
  chart: { chart_type: "Bar Chart", encodings: { x: "cls", y: "avg" }, config: {} },
  refined_goal: null,
  part: "all",
  rows_read: 178,
  with_outcome: false,
  label: null,
  df_version: "0.7.0",
  created_at: "2026-01-01T00:00:00Z",
  created_by: "u1",
  ...overrides,
});

describe("workspaceLabel", () => {
  it("numbers workspaces 1-based within each kind in list API order", () => {
    const list = [
      makeWorkspace("w1", "data", "Wine exploration"),
      makeWorkspace("w2", "question", "Main hypothesis"),
      makeWorkspace("w3", "data", "Bank marketing"),
      makeWorkspace("w4", "design", "Randomized split"),
      makeWorkspace("w5", "execution", "Primary run"),
      makeWorkspace("w6", "data", "Third dataset"),
    ];

    expect(workspaceLabel(list, list[0])).toBe("DATA-1");
    expect(workspaceLabel(list, list[1])).toBe("QUESTION-1");
    expect(workspaceLabel(list, list[2])).toBe("DATA-2");
    expect(workspaceLabel(list, list[3])).toBe("DESIGN-1");
    expect(workspaceLabel(list, list[4])).toBe("EXECUTION-1");
    expect(workspaceLabel(list, list[5])).toBe("DATA-3");
  });

  it("falls back to index 1 and uppercased prefix for unknown kinds or missing items", () => {
    const custom = makeWorkspace("wx", "custom");
    expect(workspaceLabel([], custom)).toBe("CUSTOM-1");
  });
});

describe("status and seal control derivation", () => {
  it("derives studio phase from checked, checking, and broken file state", () => {
    expect(deriveStudioPhase({ checked: false, checking: false })).toBe("empty");
    expect(deriveStudioPhase({ checked: false, checking: true })).toBe("checking");
    expect(deriveStudioPhase({ checked: true, checking: true })).toBe("checking");
    expect(deriveStudioPhase({ checked: true, checking: false })).toBe("ready");
    expect(deriveStudioPhase({ checked: false, checking: false, broken: true })).toBe("ready");
  });

  it("maps 409 DATASET_FILE_MISSING from progress to broken Needs-you state with composer reason", () => {
    const progress409 = new ApiError(
      409,
      "DATASET_FILE_MISSING",
      "The file of this dataset version is no longer in storage; upload it again.",
    );

    expect(isStudioBroken({ progressError: progress409 })).toBe(true);
    expect(isStudioBroken({ progressError: progress409, checking: true })).toBe(false);
    expect(isStudioBroken({ progressError: new ApiError(500, "INTERNAL_ERROR", "boom") })).toBe(false);
    expect(isStudioBroken({ askErrorCode: "DATASET_FILE_MISSING" })).toBe(true);

    const broken = isStudioBroken({ progressError: progress409 });
    const phase = deriveStudioPhase({ checked: false, checking: false, broken });
    expect(phase).toBe("ready");
    expect(deriveStudioStatus({ phase, working: false, broken })).toEqual({
      kind: "needs_you",
      label: "Needs you",
      pulse: true,
    });
    expect(deriveComposerReason({ phase, broken, canWrite: true })).toEqual({
      text: "The dataset file is missing. Upload it again to keep asking.",
      tone: "error",
    });
  });

  it("derives header status pill with proper precedence", () => {
    expect(deriveStudioStatus({ phase: "empty", working: false, broken: false })).toEqual({
      kind: "no_data",
      label: "No data",
      pulse: false,
    });
    expect(deriveStudioStatus({ phase: "checking", working: false, broken: false })).toEqual({
      kind: "checking",
      label: "Checking",
      pulse: true,
    });
    expect(deriveStudioStatus({ phase: "ready", working: false, broken: false })).toEqual({
      kind: "ready",
      label: "Ready",
      pulse: false,
    });
    expect(deriveStudioStatus({ phase: "ready", working: true, broken: false })).toEqual({
      kind: "working",
      label: "Working",
      pulse: true,
    });
    expect(deriveStudioStatus({ phase: "ready", working: true, broken: true })).toEqual({
      kind: "needs_you",
      label: "Needs you",
      pulse: true,
    });
  });

  it("derives header seal button states and tooltips", () => {
    expect(
      deriveSealControl({ phase: "empty", broken: false, canWrite: true, sealStatus: "not_sealed" }),
    ).toMatchObject({ label: "Not sealed", clickable: false });
    expect(
      deriveSealControl({ phase: "checking", broken: false, canWrite: true, sealStatus: "not_sealed" }),
    ).toMatchObject({ label: "Not sealed", clickable: false });
    expect(
      deriveSealControl({ phase: "ready", broken: false, canWrite: true, sealStatus: "not_sealed" }),
    ).toMatchObject({ label: "Not sealed", clickable: true, tone: "idle" });
    expect(
      deriveSealControl({ phase: "ready", broken: false, canWrite: false, sealStatus: "not_sealed" }),
    ).toMatchObject({ label: "Not sealed", clickable: false });
    expect(deriveSealControl({ phase: "ready", broken: false, canWrite: true, sealStatus: "sealed" })).toMatchObject({
      label: "Sealed",
      clickable: false,
      tone: "sealed",
    });
  });
});

describe("full-screen preference persistence", () => {
  it("reads and writes full-screen state safely and handles storage errors", () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    expect(readFullScreenPreference(fakeStorage)).toBe(false);
    writeFullScreenPreference(true, fakeStorage);
    expect(store.get(FULL_SCREEN_STORAGE_KEY)).toBe("1");
    expect(readFullScreenPreference(fakeStorage)).toBe(true);
    writeFullScreenPreference(false, fakeStorage);
    expect(readFullScreenPreference(fakeStorage)).toBe(false);

    const throwingStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(readFullScreenPreference(throwingStorage)).toBe(false);
    expect(() => writeFullScreenPreference(true, throwingStorage)).not.toThrow();
  });
});

describe("deriveComposerReason", () => {
  it("returns exactly one reason for empty, checking, broken, and read-only states", () => {
    expect(deriveComposerReason({ phase: "empty", broken: false, canWrite: true })).toEqual({
      text: "Add data first.",
      tone: "muted",
    });
    expect(deriveComposerReason({ phase: "empty", broken: false, canWrite: false })).toEqual({
      text: "No data yet. You have read-only access.",
      tone: "muted",
    });
    expect(deriveComposerReason({ phase: "checking", broken: false, canWrite: true })).toEqual({
      text: "Checks are running · asking opens in a moment.",
      tone: "working",
    });
    expect(deriveComposerReason({ phase: "ready", broken: true, canWrite: true })).toEqual({
      text: "The dataset file is missing. Upload it again to keep asking.",
      tone: "error",
    });
    expect(deriveComposerReason({ phase: "ready", broken: false, canWrite: false })).toEqual({
      text: "You have read-only access.",
      tone: "muted",
    });
    expect(deriveComposerReason({ phase: "ready", broken: false, canWrite: true })).toBeNull();
  });
});

describe("buildThreadChain", () => {
  it("numbers steps chronologically and lists follow-ups after their parent", () => {
    const steps = [
      makeStep("s1", null, { question: "How many wines per class?" }),
      makeStep("s2", "s1", {
        question: "Average alcohol per class",
        refined_goal: {
          title: "Mean alcohol by class",
          goal: "Grouping by class and averaging alcohol.",
          takeaway: "Class 1 has the highest mean alcohol.",
        },
      }),
      makeStep("s3", "s1", { question: "Average proline per class instead" }),
      makeStep("s4", "s2", { question: "Sort descending" }),
      makeStep("s5", null, { question: "Second root question" }),
    ];

    const chain = buildThreadChain(steps);
    expect(chain.map((item) => [item.number, item.parentNumber])).toEqual([
      ["Q1", null],
      ["Q2", "Q1"],
      ["Q4", "Q2"],
      ["Q3", "Q1"],
      ["Q5", null],
    ]);

    expect(chain[1].title).toBe("Mean alcohol by class");
    expect(chain[1].narration).toBe("Grouping by class and averaging alcohol.");
    expect(chain[1].takeaway).toBe("Class 1 has the highest mean alcohol.");
  });

  it("has no narration for an error step", () => {
    const chain = buildThreadChain([makeStep("e1", null, { status: "error", message: "Timed out" })]);
    expect(chain[0].narration).toBeNull();
  });

  it("uses explanation as takeaway and suppresses narration when present", () => {
    const withExplanation = makeStep("s-exp", null, {
      question: "Average alcohol per class",
      explanation: "  Class 1 averages 13.7% alcohol, higher than classes 2 and 3.  ",
      refined_goal: {
        goal: "Group by class and average alcohol.",
        takeaway: "Fallback takeaway",
      },
    });
    const withoutExplanation = makeStep("s-no-exp", null, {
      question: "Average alcohol per class",
      explanation: null,
      refined_goal: {
        goal: "Group by class and average alcohol.",
        takeaway: "Fallback takeaway",
      },
    });
    const missingExplanation = makeStep("s-missing", null, {
      question: "Average alcohol per class",
      refined_goal: { goal: "Group by class and average alcohol." },
    });

    expect(stepExplanation(withExplanation)).toBe("Class 1 averages 13.7% alcohol, higher than classes 2 and 3.");
    expect(stepExplanation(withoutExplanation)).toBeNull();
    expect(stepExplanation(missingExplanation)).toBeNull();
    expect(stepExplanation({ explanation: "   " })).toBeNull();

    const chain = buildThreadChain([withExplanation, withoutExplanation, missingExplanation]);
    expect(chain[0].takeaway).toBe("Class 1 averages 13.7% alcohol, higher than classes 2 and 3.");
    expect(chain[0].narration).toBeNull();
    expect(chain[1].takeaway).toBe("Fallback takeaway");
    expect(chain[1].narration).toBe("Group by class and average alcohol.");
    expect(chain[2].takeaway).toBeNull();
    expect(chain[2].narration).toBe("Group by class and average alcohol.");
  });
});

describe("stepTitle", () => {
  it("prefers the refined title, then the chart title, then what the chart shows, then the columns", () => {
    expect(stepTitle(makeStep("a", null, { refined_goal: { title: "Mean alcohol by class" } }))).toBe(
      "Mean alcohol by class",
    );
    expect(
      stepTitle(makeStep("b", null, { chart: { chart_type: "Bar Chart", encodings: {}, config: { title: "Wines" } } })),
    ).toBe("Wines");
    expect(stepTitle(makeStep("c", null))).toBe("avg by cls");
    expect(stepTitle(makeStep("d", null, { chart: null, columns: ["cls", "avg"] }))).toBe("Table · cls, avg");
    expect(stepTitle(makeStep("e", null, { chart: null, columns: ["a", "b", "c", "d"] }))).toBe("Table · a, b, c…");
    expect(stepTitle(makeStep("f", null, { chart: null, columns: [] }))).toBe("Result table");
  });

  it("never returns the question or the word Answer", () => {
    const step = makeStep("g", null, { question: "How many wines per class?", chart: null });
    expect(stepTitle(step)).not.toContain("How many");
    expect(stepTitle(step)).not.toBe("Answer");
  });
});

describe("rail step presentation", () => {
  it("hides generic narration and text that repeats the question or title", () => {
    const chain = buildThreadChain([
      makeStep("a", null, { question: "How many per class?", refined_goal: { goal: "Ran Python on the table." } }),
      makeStep("b", null, { question: "How many per class?", refined_goal: { goal: "How many per class" } }),
      makeStep("c", null, { question: "q", refined_goal: { title: "Mean alcohol", goal: "Mean alcohol" } }),
      makeStep("d", null, { question: "q", refined_goal: { goal: "Group by class and average alcohol." } }),
    ]);
    expect(chain.map((item) => item.narration)).toEqual([null, null, null, "Group by class and average alcohol."]);
  });

  it("marks result columns by type", () => {
    const rows = [
      { n: 1, f: 1.5, t: "a", b: true },
      { n: 2, f: 2, t: "b", b: false },
    ];
    expect(columnMark("n", rows)).toBe("#");
    expect(columnMark("f", rows)).toBe("1.2");
    expect(columnMark("t", rows)).toBe("Abc");
    expect(columnMark("b", rows)).toBe("T/F");
    expect(columnMark("t", rows, "datetime")).toBe("date");
  });
});

describe("rows_hidden helpers", () => {
  it("formats rail summary as N rows · table hidden when rows_hidden is true", () => {
    const hidden = makeStep("h1", null, { rows: [], rows_hidden: true, row_count: 178 });
    expect(formatStepRailSummary(hidden)).toBe("178 rows · table hidden");
    expect(formatStepRailSummary(makeStep("ok1"))).toBe("2 rows × 2 cols");
    expect(formatStepRailSummary(makeStep("ok2", null, { row_count: 1, columns: ["n"] }))).toBe("1 row × 1 col");
  });

  it("builds follow-up suggestions for rows_hidden answers using schema columns", () => {
    expect(
      buildRowsHiddenSuggestions(
        [
          { name: "class", type: "text" },
          { name: "alcohol", type: "number" },
        ],
        ["class", "alcohol"],
      ),
    ).toEqual(["Summarise each column", "Group by class", "Plot the distribution of alcohol"]);
  });
});

describe("helper utilities", () => {
  it("maps backend schema types and dtypes to short UI labels", () => {
    expect(formatColumnTypeMark("integer")).toBe("#");
    expect(formatColumnTypeMark("int64")).toBe("#");
    expect(isNumericType("integer")).toBe(true);
    expect(isNumericType("text")).toBe(false);
    expect(formatColumnTypeMark("number")).toBe("1.2");
    expect(formatColumnTypeMark("float64")).toBe("1.2");
    expect(formatColumnTypeMark("text")).toBe("Abc");
    expect(formatColumnTypeMark("string")).toBe("Abc");
    expect(formatColumnTypeMark("boolean")).toBe("T/F");
    expect(formatColumnTypeMark("datetime")).toBe("date");
    expect(formatColumnTypeMark("timestamp")).toBe("date");
    expect(formatColumnTypeMark(null)).toBe("col");
  });

  it("formats failed job errors including bare exception type names", () => {
    expect(isBareExceptionName("RuntimeError")).toBe(true);
    expect(isBareExceptionName("KeyError")).toBe(true);
    expect(isBareExceptionName("Dataset file missing")).toBe(false);
    expect(isBareExceptionName("bad")).toBe(false);

    expect(formatJobErrorMessage({ error: "RuntimeError" }, "Checks")).toBe("Checks failed: RuntimeError");
    expect(formatJobErrorMessage({ error: "Column class has only one value" }, "Checks")).toBe(
      "Column class has only one value",
    );
    expect(
      formatJobErrorMessage({ error: { code: "DATASET_FILE_MISSING", message: "The file is gone." } }, "Checks"),
    ).toBe("The file is gone.");
    expect(jobErrorCode({ error: { code: "DATASET_FILE_MISSING", message: "gone" } })).toBe("DATASET_FILE_MISSING");
    expect(jobErrorCode({ error: "plain" })).toBeNull();
  });

  it("formats step subtitle and source read label from step part and rows_read", () => {
    expect(formatStepSubtitle({ stepNumber: "Q1", parentNumber: null, part: "all", rowsRead: 178 })).toBe(
      "Q1 · all 178 rows read",
    );
    expect(formatStepSubtitle({ stepNumber: "Q2", parentNumber: "Q1", part: "exploration", rowsRead: 142 })).toBe(
      "Q2 · follows up Q1 · exploration part · 142 rows read",
    );
    expect(formatStepSubtitle({ stepNumber: "Q3", parentNumber: null, part: "exploration", rowsRead: 0 })).toBe(
      "Q3 · exploration part",
    );

    expect(
      formatSourceReadLabel({
        sealed: false,
        tableRows: 178,
        latestStep: { part: "all", rows_read: 178, with_outcome: false },
      }),
    ).toBe("178 rows");
    expect(
      formatSourceReadLabel({
        sealed: true,
        tableRows: 178,
        latestStep: { part: "exploration", rows_read: 142, with_outcome: true },
      }),
    ).toBe("exploration · 142 of 178 rows");
    expect(
      formatSourceReadLabel({
        sealed: true,
        tableRows: 142,
        latestStep: { part: "exploration", rows_read: 142, with_outcome: true },
      }),
    ).toBe("exploration · 142 rows");
    expect(formatSourceReadLabel({ sealed: true, tableRows: 178, latestStep: null })).toBe("exploration part");
    expect(formatSourceReadLabel({ sealed: false, tableRows: null, latestStep: null })).toBe("whole table");
  });

  it("derives chart switcher kinds and encoding chips", () => {
    const plan = planChart(
      { chart_type: "Bar Chart", encodings: { x: "cls", y: { field: "avg" } } },
      ["cls", "avg"],
      [{ cls: "1", avg: 10 }],
    );
    expect(plan).not.toBeNull();
    if (!plan) return;
    expect(availableChartKinds(plan)).toEqual(["bar", "dot", "line"]);
    expect(withChartKind(plan, "dot").kind).toBe("dot");
    expect(chartEncodingChips({ encodings: { x: "cls", y: { field: "avg" } } })).toEqual([
      { channel: "x", field: "cls" },
      { channel: "y", field: "avg" },
    ]);
  });
});
