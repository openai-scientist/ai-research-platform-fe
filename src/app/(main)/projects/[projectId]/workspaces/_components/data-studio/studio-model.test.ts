import { describe, expect, it } from "vitest";

import { formatJobErrorMessage, isBareExceptionName, jobErrorCode } from "@/lib/api/services/fetch-data-ask";
import type { DataStep } from "@/lib/api/services/fetch-data-threads";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import { availableChartKinds, chartEncodingChips, planChart, withChartKind } from "./ask-chart-spec";
import {
  buildStudioActivity,
  buildThreadChain,
  deriveComposerReason,
  deriveNowCard,
  deriveStudioPhase,
  deriveStudioStatus,
  formatColumnTypeMark,
  formatSourceReadLabel,
  formatStepSubtitle,
  workspaceLabel,
} from "./studio-model";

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

describe("status derivation", () => {
  it("derives studio phase from checked and checking flags", () => {
    expect(deriveStudioPhase({ checked: false, checking: false })).toBe("empty");
    expect(deriveStudioPhase({ checked: false, checking: true })).toBe("checking");
    expect(deriveStudioPhase({ checked: true, checking: true })).toBe("checking");
    expect(deriveStudioPhase({ checked: true, checking: false })).toBe("ready");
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
  it("numbers steps chronologically, indents follow-ups, and labels 2nd+ children as branch", () => {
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
    expect(chain.map((item) => [item.number, item.depth, item.isBranch, item.parentNumber])).toEqual([
      ["Q1", 0, false, null],
      ["Q2", 1, false, "Q1"],
      ["Q4", 2, false, "Q2"],
      ["Q3", 1, true, "Q1"],
      ["Q5", 0, false, null],
    ]);

    expect(chain[1].title).toBe("Mean alcohol by class");
    expect(chain[1].narration).toBe("Grouping by class and averaging alcohol.");
    expect(chain[1].takeaway).toBe("Class 1 has the highest mean alcohol.");
    expect(chain[1].miniBars).toEqual([
      { label: "1", heightPct: 50 },
      { label: "2", heightPct: 100 },
    ]);
  });

  it("omits miniBars for error steps", () => {
    const err = makeStep("e1", null, { status: "error", message: "Timed out" });
    const chain = buildThreadChain([err]);
    expect(chain[0].miniBars).toEqual([]);
    expect(chain[0].narration).toBe("Trying to answer with Python on the table.");
  });
});

describe("deriveNowCard and buildStudioActivity", () => {
  it("derives Now card copy across studio states", () => {
    expect(
      deriveNowCard({ phase: "empty", broken: false, working: false, selectedStep: null, selectedStepNumber: null }),
    ).toMatchObject({ title: "Waiting for data" });

    expect(
      deriveNowCard({ phase: "checking", broken: false, working: false, selectedStep: null, selectedStepNumber: null }),
    ).toMatchObject({ title: "Checking the table" });

    expect(
      deriveNowCard({ phase: "ready", broken: true, working: false, selectedStep: null, selectedStepNumber: null }),
    ).toMatchObject({ title: "Waiting for the dataset file" });

    expect(
      deriveNowCard({ phase: "ready", broken: false, working: true, selectedStep: null, selectedStepNumber: null }),
    ).toMatchObject({ title: "Writing Python code…" });

    const s1 = makeStep("s1", null, { refined_goal: { takeaway: "Class 2 has 71 rows." } });
    expect(
      deriveNowCard({ phase: "ready", broken: false, working: false, selectedStep: s1, selectedStepNumber: "Q1" }),
    ).toEqual({ title: "Q1 answered", text: "Class 2 has 71 rows." });
  });

  it("builds reverse-chronological activity with steps, seal, checks, and dataset load", () => {
    const items = buildStudioActivity({
      phase: "ready",
      broken: false,
      sealed: true,
      datasetLabel: "UCI Wine v1",
      sourceOriginLabel: "From project datasets",
      steps: [makeStep("s1"), makeStep("s2", "s1", { status: "error" })],
      pendingQuestion: "Compare hue",
    });

    expect(items.map((i) => [i.tag, i.title])).toEqual([
      ["Q3", "Q3 is running"],
      ["Q2", "Q2 could not be answered"],
      ["Q1", "Q1 answered"],
      ["SL", "Sealed"],
      ["CK", "Checks passed"],
      ["DS", "Loaded UCI Wine v1"],
    ]);
  });
});

describe("helper utilities", () => {
  it("maps backend schema types and dtypes to short UI labels", () => {
    expect(formatColumnTypeMark("integer")).toBe("1.2");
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
