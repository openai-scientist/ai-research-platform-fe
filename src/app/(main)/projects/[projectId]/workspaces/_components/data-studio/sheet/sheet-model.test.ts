import { createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { FindingCard, FindingItem, StepItem } from "@/lib/api/services/dsw";

import { deriveUnifiedComposerReason, type TimelineItem } from "../timeline-reducer";
import { formatToolDuration, groupTimelineEntries, toolActionLabel } from "../tool-call-group";
import { WorkspaceTimeline } from "../workspace-timeline";
import {
  computeColumnSparkline,
  computeTreatDiff,
  dedupeDecisionContext,
  deriveDiagnoseHoverPreview,
  deriveFindingDecisionCopy,
  deriveHoverPreviewFromAskOption,
  deriveSealHoverPreview,
  deriveSheetCells,
  deriveSheetMode,
  detectQuestionColumn,
  inferColumnTypeTag,
  resolveDecisionKeyAction,
} from "./sheet-model";

const sampleFinding = (overrides: Partial<FindingItem>): FindingItem => ({
  type: "Finding",
  id: "f-1",
  version: 1,
  based_on: [],
  check: "range_check",
  check_version: "1",
  kind: "out_of_range",
  params: { min: 0, max: 100 },
  seed: null,
  columns: ["Exam_Score"],
  counts: { n_rows: 1 },
  statistics: {},
  status: "unknown",
  part: "all",
  reads_outcome: false,
  source: "library",
  reason: null,
  attempts: {},
  ...overrides,
});

const sampleStep = (overrides: Partial<StepItem>): StepItem => ({
  id: "step-1",
  kind: "clip",
  step_class: "value",
  columns: ["Exam_Score"],
  params: { min: 0, max: 100 },
  derived_from: [],
  findings: [],
  reason: "Scores are on a 0–100 scale",
  proposed_by: "agent",
  state: "proposed",
  reviewer: null,
  review_reason: null,
  learns: null,
  learned_from: null,
  locality: { local: true },
  looks: 0,
  label: null,
  ...overrides,
});

describe("deriveSheetMode", () => {
  it("maps checking and every workflow phase to its expected sheet mode and header band", () => {
    expect(deriveSheetMode("intake", { checking: true })).toMatchObject({
      mode: "reading",
      eyebrowPrefix: "02 · TAKING IN",
      headerBand: "status",
    });

    expect(deriveSheetMode("choose").headerBand).toBe("status");
    expect(deriveSheetMode("intake").headerBand).toBe("status");
    expect(deriveSheetMode("understand")).toMatchObject({
      headerBand: "dictionary",
      columnClickAction: "pick_outcome_or_role",
    });
    expect(deriveSheetMode("survey").headerBand).toBe("sparkline");
    expect(deriveSheetMode("diagnose")).toMatchObject({
      headerBand: "diagnose",
      columnClickAction: "focus_finding",
    });
    expect(deriveSheetMode("treat").headerBand).toBe("treat_diff");
    expect(deriveSheetMode("explore")).toMatchObject({
      headerBand: "outcome_gate",
      showOutcomeRelation: true,
      columnClickAction: "predict_or_chart",
    });
    expect(deriveSheetMode("verify")).toMatchObject({
      headerBand: "verify_diff",
      showVersionToggle: true,
    });
    expect(deriveSheetMode("handoff")).toMatchObject({
      headerBand: "handoff_roles",
      showForbiddenStripes: true,
    });
  });
});

describe("deriveSheetCells", () => {
  const columns = ["Hours_Studied", "Teacher_Quality", "Exam_Score"];
  const rows = [
    ["12", "High", "88"],
    ["15", "", "101"],
    ["9", "Low", "72"],
  ];

  it("masks locked outcome values, marks empty cells rose, marks odd values amber, and never exceeds 40 rows", () => {
    const manyRows = Array.from({ length: 65 }, (_, i) => [
      String(i + 1),
      i === 1 ? "" : "High",
      i === 1 ? "101" : "80",
    ]);
    const result = deriveSheetCells({
      columns,
      rows: manyRows,
      mode: deriveSheetMode("survey"),
      declaredOutcome: "Exam_Score",
      outcomeUnlocked: false,
      findings: [sampleFinding({ columns: ["Exam_Score"], kind: "out_of_range", params: { min: 0, max: 100 } })],
      dictionary: [],
      constraints: [],
      scannedColumns: 3,
      scanningColumnIndex: null,
      landedRows: 65,
      focusedColumn: null,
      hoverPreview: null,
    });

    expect(result.rows).toHaveLength(40);
    expect(result.emptyColumnsCount).toBe(1);

    // Outcome column is locked and values are masked as "•••"
    expect(result.headers[2].locked).toBe(true);
    expect(result.rows[0].cells[2].displayValue).toBe("•••");
    expect(result.rows[0].cells[2].tone).toBe("locked");
    // Odd value (101 > 100) still shows amber odd tone while staying masked
    expect(result.rows[1].cells[2].displayValue).toBe("•••");
    expect(result.rows[1].cells[2].tone).toBe("odd");

    // Empty cell is rose ("empty")
    expect(result.rows[1].cells[1].displayValue).toBe("—");
    expect(result.rows[1].cells[1].tone).toBe("empty");
    expect(result.headers[1].subtext).toBe("1 empty in preview");

    // Survey mode computes mini sparklines for non-locked columns
    expect(result.headers[0].sparkline?.bars.length).toBeGreaterThan(0);
    expect(result.headers[2].sparkline).toBeNull();
  });

  it("outlines empty cells on focused diagnose column and previews fix / Missing on hover", () => {
    const base = {
      columns,
      rows,
      mode: deriveSheetMode("diagnose"),
      declaredOutcome: "Exam_Score",
      outcomeUnlocked: false,
      findings: [],
      dictionary: [],
      constraints: [],
      scannedColumns: 3,
      scanningColumnIndex: null,
      landedRows: 3,
      focusedColumn: "Teacher_Quality",
    };

    const hoverFix = deriveSheetCells({
      ...base,
      hoverPreview: deriveDiagnoseHoverPreview("Teacher_Quality", "error"),
    });
    expect(hoverFix.headers[1].highlight).toBe("focus");
    expect(hoverFix.headers[1].subtext).toBe("in question ↓");
    expect(hoverFix.rows[1].cells[1].tone).toBe("focus_empty");
    expect(hoverFix.rows[1].cells[1].outlined).toBe(true);
    expect(hoverFix.rows[1].cells[1].displayValue).toBe("fix");

    const hoverSignal = deriveSheetCells({
      ...base,
      hoverPreview: deriveDiagnoseHoverPreview("Teacher_Quality", "signal"),
    });
    expect(hoverSignal.rows[1].cells[1].displayValue).toBe("Missing");

    const answered = deriveSheetCells({
      ...base,
      focusedColumn: null,
      hoverPreview: null,
      columnAnswers: new Map([["Teacher_Quality", "error"]]),
    });
    expect(answered.headers[1].subtext).toBe("error · fix in Treat");
    expect(answered.headers[1].subTone).toBe("emerald");
  });

  it("renders Treat before/after cell diffs, added columns, and dropped duplicate rows", () => {
    const dupRows = [
      ["12", "N/A", "88"],
      ["12", "N/A", "88"],
      ["15", "High", "101"],
    ];
    const diff = computeTreatDiff(columns, dupRows, [
      sampleStep({ id: "s1", kind: "drop_duplicates", columns: [] }),
      sampleStep({ id: "s2", kind: "to_missing", columns: ["Teacher_Quality"], params: { values: ["N/A"] } }),
      sampleStep({ id: "s3", kind: "clip", columns: ["Exam_Score"], params: { min: 0, max: 100 } }),
      sampleStep({
        id: "s4",
        kind: "flag_value",
        columns: ["Exam_Score"],
        params: { flag_column: "Exam_Score_flagged" },
      }),
    ]);

    expect(diff.droppedRows.has(1)).toBe(true);
    expect(diff.addedColumns).toEqual(["Exam_Score_flagged"]);
    expect(diff.changedCells.get("0:Teacher_Quality")).toEqual({ oldVal: "N/A", newVal: "—" });
    expect(diff.changedCells.get("2:Exam_Score")).toEqual({ oldVal: "101", newVal: "100" });

    const rendered = deriveSheetCells({
      columns,
      rows: dupRows,
      mode: deriveSheetMode("treat"),
      declaredOutcome: "Exam_Score",
      outcomeUnlocked: true,
      findings: [],
      dictionary: [],
      constraints: [],
      scannedColumns: 3,
      scanningColumnIndex: null,
      landedRows: 3,
      focusedColumn: null,
      hoverPreview: null,
      treatDiff: diff,
    });

    expect(rendered.headers).toHaveLength(4);
    expect(rendered.headers[3]).toMatchObject({ name: "Exam_Score_flagged", isAdded: true, highlight: "added" });
    expect(rendered.rows[1].dropped).toBe(true);
    expect(rendered.rows[0].cells[1]).toMatchObject({ tone: "diff_changed", oldValue: "N/A", displayValue: "—" });
    expect(rendered.rows[2].cells[2]).toMatchObject({ tone: "diff_changed", oldValue: "101", displayValue: "100" });
  });

  it("stripes forbidden columns and marks time-ordered columns in Handoff", () => {
    const rendered = deriveSheetCells({
      columns: ["Recorded_At", "Post_Exam_Notes", "Exam_Score"],
      rows: [["2026-01-01", "passed", "88"]],
      mode: deriveSheetMode("handoff"),
      declaredOutcome: "Exam_Score",
      outcomeUnlocked: true,
      findings: [],
      dictionary: [],
      constraints: [
        {
          kind: "forbidden_column",
          columns: ["Post_Exam_Notes"],
          value: true,
          binding: true,
          rule: "After outcome",
          based_on: [],
        },
        {
          kind: "time_index",
          columns: ["Recorded_At"],
          value: true,
          binding: true,
          rule: "Keep time order",
          based_on: [],
        },
      ],
      scannedColumns: 3,
      scanningColumnIndex: null,
      landedRows: 1,
      focusedColumn: null,
      hoverPreview: null,
    });

    expect(rendered.headers[0]).toMatchObject({ isTimeIndex: true, subtext: "time-ordered index" });
    expect(rendered.headers[1]).toMatchObject({ isForbidden: true, highlight: "forbidden" });
    expect(rendered.rows[0].cells[1].tone).toBe("forbidden");
  });
});

describe("hover preview & column detection", () => {
  it("computes seal preview counts without inventing per-row indices", () => {
    expect(deriveSealHoverPreview(6607, "random", 0.3)).toEqual({
      kind: "seal",
      method: "random",
      fraction: 0.3,
      explorationRows: 4625,
      confirmationRows: 1982,
    });
    expect(deriveSealHoverPreview(6607, "none", 0.3)).toEqual({
      kind: "seal",
      method: "none",
      fraction: 0,
      explorationRows: 6607,
      confirmationRows: 0,
    });
  });

  it("infers hover previews from agent ask_researcher options", () => {
    expect(
      deriveHoverPreviewFromAskOption({
        optionLabel: "Seal 30% at random",
        optionConsequence: "Keep 30% hidden for confirmation",
        targetColumn: null,
        phase: "intake",
        totalRows: 1000,
      }),
    ).toEqual({
      kind: "seal",
      method: "random",
      fraction: 0.3,
      explorationRows: 700,
      confirmationRows: 300,
    });

    expect(
      deriveHoverPreviewFromAskOption({
        optionLabel: "An error",
        optionConsequence: "fix it in Treat",
        targetColumn: "Teacher_Quality",
        phase: "diagnose",
        totalRows: 1000,
      }),
    ).toEqual({
      kind: "diagnose",
      column: "Teacher_Quality",
      classification: "error",
      cellPreviewText: "fix",
    });
  });

  it("detects the longest matching column name referenced in an agent question", () => {
    expect(
      detectQuestionColumn("Parental_Education_Level is empty in 90 rows. Did families skip it?", null, [
        "Parental",
        "Parental_Education_Level",
        "Exam_Score",
      ]),
    ).toBe("Parental_Education_Level");
    expect(detectQuestionColumn("Keep some rows aside?", null, ["Exam_Score"])).toBeNull();
  });

  it("infers column type tags and sparkline histograms cleanly", () => {
    expect(inferColumnTypeTag("integer", "Attendance", ["95", "80"])).toEqual({ tag: "%", numeric: true });
    expect(inferColumnTypeTag("text", "Internet_Access", ["Yes", "No", "Yes"])).toEqual({ tag: "T/F", numeric: false });
    expect(computeColumnSparkline(["10", "20", "30", "30", "50"], true).bars).toHaveLength(7);
  });
});

describe("resolveDecisionKeyAction", () => {
  it("picks enabled options 1–3, ignores disabled options, modifier keys, and form inputs", () => {
    expect(resolveDecisionKeyAction({ key: "1" }, 3)).toEqual({ type: "pick", index: 0 });
    expect(resolveDecisionKeyAction({ key: "3" }, 3)).toEqual({ type: "pick", index: 2 });
    expect(resolveDecisionKeyAction({ key: "4" }, 3)).toBeNull();
    expect(resolveDecisionKeyAction({ key: "2" }, 3, new Set([1]))).toBeNull();
    expect(resolveDecisionKeyAction({ key: "1", ctrlKey: true }, 3)).toBeNull();
    expect(resolveDecisionKeyAction({ key: "1", targetTagName: "INPUT" }, 3)).toBeNull();
    expect(resolveDecisionKeyAction({ key: "1", targetTagName: "TEXTAREA" }, 3)).toBeNull();
    expect(resolveDecisionKeyAction({ key: "1", isContentEditable: true }, 3)).toBeNull();
    expect(resolveDecisionKeyAction({ key: "Escape" }, 3)).toEqual({ type: "clear_hover" });
  });
});

describe("affectUI timeline grouping & composer free-text answers", () => {
  it("prefers human-readable action descriptions and humanizes tool identifiers as a fallback", () => {
    expect(toolActionLabel({ tool: "profile_columns", title: "Profile columns", subtitle: "Completed" })).toBe(
      "Profile columns",
    );
    expect(
      toolActionLabel({ tool: "check_missing", title: "check_missing", subtitle: "Checking missing values" }),
    ).toBe("Checking missing values");
    expect(toolActionLabel({ tool: "check_missing", title: "check_missing", subtitle: "Running…" })).toBe(
      "Check missing",
    );
  });
  it("collapses repeated seal events without hiding failures or later retries", () => {
    const job = {
      id: "job1",
      seq: 1,
      createdAt: "2026-12-09T10:00:00Z",
      actor: "steward",
      phase: "intake",
      kind: "system_job",
      jobId: "seal1",
      jobKind: "seal",
      label: "Seal finished",
      status: "finished",
    } as const;
    const grouped = groupTimelineEntries([
      job,
      { ...job, id: "job2", jobId: "seal2", seq: 2 },
      { ...job, id: "job3", status: "failed", seq: 3, label: "Seal failed" },
      { ...job, id: "job4", seq: 4 },
    ]);
    expect(grouped).toHaveLength(3);
    expect(grouped[0]).toMatchObject({ repeats: 2, item: { id: "job2" } });
    expect(grouped[1]).toMatchObject({ item: { status: "failed" } });
  });
  it("groups consecutive tool_card items by actor and formats durations", () => {
    const items: TimelineItem[] = [
      {
        id: "t1",
        seq: 1,
        createdAt: "2026-12-09T10:00:00Z",
        actor: "steward",
        phase: "intake",
        kind: "tool_card",
        callId: "c1",
        tool: "read_file",
        title: "Read file",
        subtitle: "CSV",
        durationMs: 800,
        status: "ran",
        clickable: true,
        artifactPhase: "intake",
      },
      {
        id: "t2",
        seq: 2,
        createdAt: "2026-12-09T10:00:01Z",
        actor: "steward",
        phase: "intake",
        kind: "tool_card",
        callId: "c2",
        tool: "parse_table",
        title: "Parse table",
        subtitle: "6,607 rows",
        durationMs: 1400,
        status: "ran",
        clickable: true,
        artifactPhase: "intake",
      },
      {
        id: "m1",
        seq: 3,
        createdAt: "2026-12-09T10:00:02Z",
        actor: "steward",
        kind: "agent_message",
        turnId: "turn-1",
        text: "File is readable.",
      },
    ];

    const grouped = groupTimelineEntries(items);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].kind).toBe("tool_group");
    if (grouped[0].kind === "tool_group") {
      expect(grouped[0].tools).toHaveLength(2);
    }
    expect(grouped[1].kind).toBe("single");
    expect(formatToolDuration(800)).toBe("800ms");
    expect(formatToolDuration(5100)).toBe("5.1s");
  });

  it("keeps the composer enabled for free-text answers while an ask_question is open", () => {
    expect(
      deriveUnifiedComposerReason({
        phase: "ready",
        broken: false,
        canWrite: true,
        hasPendingApproval: true,
        hasOpenAskQuestion: true,
        agentModelUnavailable: false,
      }),
    ).toBeNull();
  });
});

describe("decision copy deduplication, finding-kind phrasing & rail Decision Card", () => {
  it("suppresses duplicate context matching the question and falls through to distinct explanation", () => {
    const sentence = "22.9% of the rows of Tutoring_Sessions (1,513 of 6,607 rows) sit at its lowest value.";
    expect(dedupeDecisionContext(sentence, sentence, sentence)).toBeNull();
    expect(dedupeDecisionContext(sentence, `  ${sentence}  `, "Check whether 0 means no tutoring.")).toBe(
      "Check whether 0 means no tutoring.",
    );
  });

  it("phrases a tailored question and real-values options for a floor/lowest-value pile-up without repeating context", () => {
    const observed = "22.9% of the rows of Tutoring_Sessions (1,513 of 6,607 rows) sit at its lowest value.";
    const finding = sampleFinding({
      id: "f-floor",
      kind: "floor_ceiling",
      check: "floor_ceiling",
      columns: ["Tutoring_Sessions"],
      statistics: { min: 0 },
    });
    const card: FindingCard = {
      id: "f-floor",
      kind: "floor_ceiling",
      columns: ["Tutoring_Sessions"],
      observed,
      numbers: { share: 0.229, count: 1513, total: 6607 },
      readings: null,
      status: "unknown",
      status_basis: "default",
      explanation: { short: observed, paragraph: observed, technical: { text: "", sources: [] } },
      missing: {},
    };

    const copy = deriveFindingDecisionCopy({
      finding,
      card,
      previewColumnValues: ["0", "2", "0", "4"],
    });

    expect(copy.question).toBe("Is a value of 0 in Tutoring_Sessions real, or a placeholder?");
    expect(copy.context).toBe(observed);
    expect(copy.options.map((o) => `${o.label} · ${o.consequence}`)).toEqual([
      "An error · fix it in Treat",
      "Real values · keep them",
      "Not sure · record a limitation",
    ]);
  });

  it("keeps missingness gap wording for missing-cell findings", () => {
    const finding = sampleFinding({
      id: "f-miss",
      kind: "missing",
      check: "missing",
      columns: ["Teacher_Quality"],
    });
    const copy = deriveFindingDecisionCopy({ finding, card: null });
    expect(copy.question).toBe("Why are values missing in Teacher_Quality?");
    expect(copy.options[1]).toMatchObject({
      status: "signal",
      label: "It means something",
      consequence: "keep the gap as a signal",
    });
  });

  it("highlights lowest-value pile-up cells on the sheet and previews fix without overwriting real values with Missing", () => {
    const floorFinding = sampleFinding({
      id: "f-floor-2",
      kind: "floor_ceiling",
      check: "floor_ceiling",
      columns: ["Tutoring_Sessions"],
      statistics: {},
    });
    const base = {
      columns: ["Hours_Studied", "Tutoring_Sessions"],
      rows: [
        ["10", "0"],
        ["12", "3"],
        ["8", "0"],
      ],
      mode: deriveSheetMode("diagnose"),
      declaredOutcome: null,
      outcomeUnlocked: false,
      findings: [floorFinding],
      dictionary: [],
      constraints: [],
      scannedColumns: 2,
      scanningColumnIndex: null,
      landedRows: 3,
      focusedColumn: "Tutoring_Sessions",
    };

    const hoverError = deriveSheetCells({
      ...base,
      hoverPreview: deriveDiagnoseHoverPreview("Tutoring_Sessions", "error", "floor_ceiling"),
    });
    expect(hoverError.rows[0].cells[1]).toMatchObject({ tone: "odd", outlined: true, displayValue: "fix" });
    expect(hoverError.rows[1].cells[1]).toMatchObject({ tone: "focus", outlined: false, displayValue: "3" });

    const hoverReal = deriveSheetCells({
      ...base,
      hoverPreview: deriveDiagnoseHoverPreview("Tutoring_Sessions", "signal", "floor_ceiling"),
    });
    expect(hoverReal.rows[0].cells[1]).toMatchObject({ tone: "odd", outlined: true, displayValue: "0" });
  });

  it("renders the decision inline once before the composer", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const openAskItem: TimelineItem = {
      id: "ask-1",
      seq: 1,
      createdAt: "2026-12-09T10:00:00Z",
      actor: "agent",
      phase: "diagnose",
      kind: "ask_question",
      callId: "call-1",
      question: "Is a value of 0 in Tutoring_Sessions real, or a placeholder?",
      questionKind: "finding",
      contextSeen: "22.9% of the rows of Tutoring_Sessions (1,513 of 6,607 rows) sit at its lowest value.",
      contextRefs: [],
      explanation: null,
      safeDefault: null,
      options: [
        { label: "An error", consequence: "fix it in Treat", recommended: false },
        { label: "Real values", consequence: "keep them", recommended: true },
      ],
      responses: ["choose", "answer"],
      state: "open",
    };

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          TooltipProvider,
          null,
          createElement(WorkspaceTimeline, {
            projectId: "p1",
            userId: "u1",
            studioPhase: "ready",
            items: [openAskItem],
            streaming: null,
            turnStatus: "waiting_approval",
            activeActor: "agent",
            streamStatus: "live",
            selection: { kind: "phase", phase: "diagnose" },
            canWrite: true,
            busyAgentAction: false,
            submittingCallId: null,
            allPhasesDone: false,
            hasAgentActivity: true,
            activeDecision: {
              id: "call-1",
              kicker: "Data agent asks you · Diagnose",
              counter: "1 of 3",
              question: openAskItem.question,
              context: openAskItem.contextSeen,
              options: [
                { id: "o1", label: "An error", consequence: "fix it in Treat", onPick: () => undefined },
                {
                  id: "o2",
                  label: "Real values",
                  consequence: "keep them",
                  recommended: true,
                  onPick: () => undefined,
                },
              ],
            },
            onStartAgent: () => undefined,
            onSelectPhaseCard: () => undefined,
            onAnswerAsk: () => undefined,
            onDecideApproval: () => undefined,
            composer: createElement("div", { "data-testid": "composer" }, "Composer slot"),
          }),
        ),
      ),
    );

    expect(html).toContain("Data agent asks you · Diagnose");
    expect(html).toContain("1 of 3");
    expect(html).toContain("recommended");
    expect(html).not.toContain("answer on the sheet");
    // Question appears once (in the docked rail card), not duplicated in the scrollable stream
    expect(html.split(openAskItem.question).length - 1).toBe(1);
    // Decision card sits before the composer slot
    expect(html.indexOf("Data agent asks you · Diagnose")).toBeLessThan(html.indexOf("Composer slot"));
  });
});
