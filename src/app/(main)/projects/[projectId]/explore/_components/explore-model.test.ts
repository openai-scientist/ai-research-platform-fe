import { type ComponentType, createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ExploreSession, ExploreSource, ExploreStep } from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

import { describeStudioError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { availableChartKinds, chartEncodingChips, planChart, withChartKind } from "./ask-chart-spec";
import { ExploreAccessDenied } from "./explore-access-denied";
import { ExploreChat } from "./explore-chat";
import { ExploreComposer } from "./explore-composer";
import { ExploreDetailPanel } from "./explore-detail-panel";
import { ExploreEntryView } from "./explore-entry-view";
import {
  applySourceMentionToDraft,
  buildExploreStarterQuestions,
  buildNextDatasetResources,
  buildRowsHiddenSuggestions,
  buildThreadChain,
  canSaveSourceSelection,
  countLoadedTables,
  deriveExploreComposerReason,
  detectComposerSourceMention,
  filterExploreSessions,
  filterExploreSourceGroups,
  filterExploreSources,
  findActiveSessionDataEntry,
  formatExploreContextLabel,
  formatLoadedConfirmation,
  formatSessionHeaderLabel,
  formatSessionTime,
  formatSourceDimensions,
  formatSourceUnreadableReason,
  formatStepRailSummary,
  formatStepSubtitle,
  formatTableDimensionsLine,
  formatThreadSourceMeta,
  getSourceDisabledReason,
  getSourceSealInfo,
  groupExploreSources,
  groupSessionDataTables,
  inferPreviewColumnMark,
  isExploreAccessDenied,
  isSourceSelectable,
  isTableLimitReached,
  isUncombinedCollectionSource,
  MAX_EXPLORE_TABLES,
  openingSession,
  readableTitle,
  resolveAutoSelectedCollectionResource,
  resolveExploreLayoutState,
  resolveInitialGroupVersionId,
  resolveThreadSources,
  sessionLabel,
  sessionMeta,
  sessionPopoverMeta,
  shouldSendDatasetResources,
  shouldShowSessionSearch,
  stepExplanation,
  stepTitle,
  summarizeStepTables,
  toggleSourceSelection,
  usedSessions,
} from "./explore-model";
import { ExploreSessionControls } from "./explore-session-controls";
import { ExploreSourcePicker, ExploreTablePickerList } from "./explore-source-picker";
import { ExploreSourcesPanelBody } from "./explore-sources-dialog";
import { exploreUrl } from "./explore-url";
import { StepResult } from "./step-result";
import { columnMark } from "./thread-tree";

function withQueryClient<P extends object>(type: ComponentType<P>, props: P) {
  return createElement(QueryClientProvider, { client: new QueryClient() }, createElement(type, props));
}

const makeSource = (overrides: Partial<ExploreSource> = {}): ExploreSource => ({
  dataset_id: "ds-1",
  dataset_name: "UCI Wine",
  version_id: "ver-1",
  version_label: "v1",
  rows: 178,
  columns: 14,
  source_kind: "upload",
  readable: true,
  reason: null,
  sealed_in: [],
  ...overrides,
});

const makeStep = (id: string, parentId: string | null = null, overrides: Partial<ExploreStep> = {}): ExploreStep => ({
  id,
  session_id: "sess-1",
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
  tables: [{ dataset_version_id: "ver-1", name: "UCI Wine", part: "all", rows_read: 178, with_outcome: false }],
  df_version: "0.7.0",
  created_at: "2026-01-01T00:00:00Z",
  created_by: "u1",
  ...overrides,
});

describe("which analysis Explore opens on", () => {
  const list = [
    { id: "empty", step_count: 0 },
    { id: "used", step_count: 2 },
  ];
  it("goes on with the one open last, else the latest that was used", () => {
    expect(openingSession(list, "empty")).toBe("empty");
    expect(openingSession(list, "gone")).toBe("used");
    expect(openingSession(list.slice(0, 1), null)).toBe("empty");
    expect(openingSession([], null)).toBeNull();
  });
  it("leaves the never used ones out of the history, except the open one", () => {
    expect(usedSessions(list, null).map((s) => s.id)).toEqual(["used"]);
    expect(usedSessions(list, "empty").map((s) => s.id)).toEqual(["empty", "used"]);
  });
});

describe("source picker state, sealed, and unreadable rules", () => {
  it("explains unreadable reasons and disables unreadable sources (respecting both readable and reason)", () => {
    const missing = makeSource({ version_id: "v-miss", readable: false, reason: "DATASET_FILE_MISSING" });
    const localOnly = makeSource({ version_id: "v-loc", readable: false, reason: "PLATFORM_STORAGE_REQUIRED" });
    const custom = makeSource({ version_id: "v-custom", readable: false, reason: "Corrupted header" });
    const reasonOnly = makeSource({ version_id: "v-reason", readable: true, reason: "PACKAGE_SEALED_UNSUPPORTED" });
    const unreadableNoReason = makeSource({ version_id: "v-noreason", readable: false, reason: null });

    expect(isSourceSelectable(missing)).toBe(false);
    expect(isSourceSelectable(reasonOnly)).toBe(false);
    expect(isSourceSelectable(unreadableNoReason)).toBe(false);
    expect(getSourceDisabledReason(missing, [])).toContain("missing");
    expect(getSourceDisabledReason(reasonOnly, [])).toContain("Sealed Data Packages");
    expect(formatSourceUnreadableReason(localOnly.reason)).toContain("platform-stored");
    expect(formatSourceUnreadableReason(custom.reason)).toBe("Corrupted header");
    expect(toggleSourceSelection([], missing)).toEqual([]);
    expect(toggleSourceSelection([], reasonOnly)).toEqual([]);
  });

  it("handles unsealed, single-workspace sealed, and multi-workspace sealed sources", () => {
    const unsealed = makeSource({ version_id: "v-open", sealed_in: [] });
    const sealedOne = makeSource({
      version_id: "v-one",
      sealed_in: [{ workspace_id: "w-1", workspace_name: "Wine Main" }],
    });
    const sealedTwo = makeSource({
      version_id: "v-two",
      sealed_in: [
        { workspace_id: "w-1", workspace_name: "Wine Main" },
        { workspace_id: "w-2", workspace_name: "Wine Replication" },
      ],
    });

    expect(getSourceSealInfo(unsealed)).toEqual({ kind: "unsealed" });
    expect(isSourceSelectable(unsealed)).toBe(true);

    const oneInfo = getSourceSealInfo(sealedOne);
    expect(oneInfo.kind).toBe("sealed_one");
    if (oneInfo.kind === "sealed_one") {
      expect(oneInfo.badge).toBe("Sealed in Wine Main");
      expect(oneInfo.explanation).toContain("exploration rows");
      expect(oneInfo.explanation).toContain("recorded as a look");
    }
    expect(isSourceSelectable(sealedOne)).toBe(true);
    expect(getSourceDisabledReason(sealedOne, [])).toBeNull();

    const twoInfo = getSourceSealInfo(sealedTwo);
    expect(twoInfo.kind).toBe("sealed_several");
    if (twoInfo.kind === "sealed_several") {
      expect(twoInfo.badge).toBe("Sealed in 2 workspaces");
      expect(twoInfo.explanation).toContain("Wine Main, Wine Replication");
    }
    expect(isSourceSelectable(sealedTwo)).toBe(false);
    expect(getSourceDisabledReason(sealedTwo, [])).toContain("Wine Main, Wine Replication");
    expect(toggleSourceSelection([], sealedTwo)).toEqual([]);
  });

  it("enforces the 1 to 10 table limit (counting package resources as tables) and allows unchecking already-selected items", () => {
    const elevenSources = Array.from({ length: 11 }, (_, i) =>
      makeSource({ version_id: `v-${i + 1}`, dataset_name: `Dataset ${i + 1}` }),
    );
    const tenIds = elevenSources.slice(0, MAX_EXPLORE_TABLES).map((s) => s.version_id);

    expect(getSourceDisabledReason(elevenSources[10], tenIds, elevenSources)).toContain("up to 5 dataset versions");
    expect(toggleSourceSelection(tenIds, elevenSources[10], elevenSources)).toEqual(tenIds);
    expect(toggleSourceSelection(tenIds, elevenSources[0], elevenSources)).toEqual(tenIds.slice(1));

    expect(canSaveSourceSelection([], elevenSources).ok).toBe(false);
    expect(canSaveSourceSelection(tenIds.slice(0, 5), elevenSources)).toEqual({ ok: true, reason: null });
    expect(canSaveSourceSelection(tenIds, elevenSources).ok).toBe(false);
    expect(canSaveSourceSelection([...tenIds, "v-11"], elevenSources).ok).toBe(false);

    // Packages count each resource as one table against the limit of 10
    const pkgFour = makeSource({
      dataset_id: "ds-pkg-4",
      dataset_name: "Survey Bundle",
      version_id: "v-pkg-4",
      layout: "package",
      resources: [
        { name: "main", role: "primary", row_count: 500 },
        { name: "regions", role: "lookup", row_count: 12 },
        { name: "2024", role: "stack", row_count: 250 },
        { name: "2025", role: "stack", row_count: 250 },
      ],
    });
    const pkgSeven = makeSource({
      dataset_id: "ds-pkg-7",
      dataset_name: "Large Bundle",
      version_id: "v-pkg-7",
      layout: "package",
      resources: Array.from({ length: 7 }, (_, i) => ({
        name: `t_${i + 1}`,
        role: i === 0 ? "primary" : "lookup",
        row_count: 100,
      })),
    });
    const mixedSources = [pkgFour, pkgSeven, ...elevenSources];

    expect(countLoadedTables(["v-pkg-4", "v-1", "v-2"], mixedSources)).toBe(6);
    expect(isTableLimitReached(["v-pkg-4", "v-1", "v-2"], mixedSources)).toBe(false);
    // 4 + 7 = 11 > 10 -> blocked even though only 1 version is currently loaded
    expect(getSourceDisabledReason(pkgSeven, ["v-pkg-4"], mixedSources)).toContain("exceeds the limit of 10 tables");
    expect(toggleSourceSelection(["v-pkg-4"], pkgSeven, mixedSources)).toEqual(["v-pkg-4"]);
    expect(canSaveSourceSelection(["v-pkg-4", "v-pkg-7"], mixedSources).ok).toBe(false);
    // 7 + 3 = 10 -> allowed
    expect(canSaveSourceSelection(["v-pkg-7", "v-1", "v-2", "v-3"], mixedSources)).toEqual({ ok: true, reason: null });
    expect(isTableLimitReached(["v-pkg-7", "v-1", "v-2", "v-3"], mixedSources)).toBe(true);
  });

  it("filters sources by dataset name, version label, source kind, and sealed workspace name", () => {
    const sources = [
      makeSource({ dataset_name: "Credit Risk", version_id: "v1", version_label: "v3", source_kind: "upload" }),
      makeSource({
        dataset_name: "Hospital Visits",
        version_id: "v2",
        version_label: "v1",
        source_kind: "connection",
        sealed_in: [{ workspace_id: "w1", workspace_name: "Clinical Trial" }],
      }),
    ];

    expect(filterExploreSources(sources, "")).toHaveLength(2);
    expect(filterExploreSources(sources, "credit").map((s) => s.version_id)).toEqual(["v1"]);
    expect(filterExploreSources(sources, "v3").map((s) => s.version_id)).toEqual(["v1"]);
    expect(filterExploreSources(sources, "clinical").map((s) => s.version_id)).toEqual(["v2"]);
    expect(filterExploreSources(sources, "connection").map((s) => s.version_id)).toEqual(["v2"]);
  });

  it("resolves thread sources in order and preserves missing version placeholders", () => {
    const s1 = makeSource({ version_id: "v1" });
    expect(resolveThreadSources(["v1", "v-gone"], [s1])).toEqual([
      { versionId: "v1", source: s1 },
      { versionId: "v-gone", source: null },
    ]);
  });

  it("groups raw and intake versions by dataset with the latest readable version first and others under Other versions", () => {
    const sources: ExploreSource[] = [
      // Dataset A: upload yields intake + raw (latest readable is intake v1)
      makeSource({
        dataset_id: "ds-a",
        dataset_name: "Bank",
        version_id: "a-intake-1",
        version_label: "intake v1",
        source_kind: "intake",
        readable: true,
      }),
      makeSource({
        dataset_id: "ds-a",
        dataset_name: "Bank",
        version_id: "a-raw-1",
        version_label: "raw v1",
        source_kind: "raw",
        readable: true,
      }),
      // Dataset B: latest version unreadable, older version readable -> latest readable promoted to primary
      makeSource({
        dataset_id: "ds-b",
        dataset_name: "Clinical",
        version_id: "b-intake-2",
        version_label: "intake v2",
        source_kind: "intake",
        readable: false,
        reason: "PARENT_UNREADABLE",
      }),
      makeSource({
        dataset_id: "ds-b",
        dataset_name: "Clinical",
        version_id: "b-raw-1",
        version_label: "raw v1",
        source_kind: "raw",
        readable: true,
      }),
      // Dataset C: all versions unreadable -> latest version stays primary
      makeSource({
        dataset_id: "ds-c",
        dataset_name: "Missing",
        version_id: "c-raw-2",
        version_label: "raw v2",
        source_kind: "raw",
        readable: false,
        reason: "DATASET_FILE_MISSING",
      }),
      makeSource({
        dataset_id: "ds-c",
        dataset_name: "Missing",
        version_id: "c-raw-1",
        version_label: "raw v1",
        source_kind: "raw",
        readable: false,
        reason: "DATASET_FILE_MISSING",
      }),
    ];

    const groups = groupExploreSources(sources);
    expect(groups.map((g) => g.datasetId)).toEqual(["ds-a", "ds-b", "ds-c"]);
    expect(groups[0].primary.version_id).toBe("a-intake-1");
    expect(groups[0].others.map((v) => v.version_id)).toEqual(["a-raw-1"]);

    expect(groups[1].primary.version_id).toBe("b-raw-1");
    expect(groups[1].others.map((v) => v.version_id)).toEqual(["b-intake-2"]);

    expect(groups[2].primary.version_id).toBe("c-raw-2");
    expect(groups[2].others.map((v) => v.version_id)).toEqual(["c-raw-1"]);

    // Search matching an "other" version expands Other versions automatically
    const rawSearch = filterExploreSourceGroups(groups, "raw");
    expect(rawSearch[0].datasetId).toBe("ds-a");
    expect(rawSearch[0].autoExpandOthers).toBe(true);
    expect(rawSearch[0].others.map((v) => v.version_id)).toEqual(["a-raw-1"]);

    // Search matching dataset name keeps the group collapsed
    const nameSearch = filterExploreSourceGroups(groups, "bank");
    expect(nameSearch).toHaveLength(1);
    expect(nameSearch[0].autoExpandOthers).toBe(false);
  });

  it("detects 403 dataset-reader access denial from access context or API errors", () => {
    expect(isExploreAccessDenied({ canReadRawDatasets: false })).toBe(true);
    expect(isExploreAccessDenied({ canReadRawDatasets: true, errors: [] })).toBe(false);
    expect(
      isExploreAccessDenied({
        errors: [new ApiError(403, "DATASET_ACCESS_DENIED", "You do not have access to the datasets")],
      }),
    ).toBe(true);
    expect(isExploreAccessDenied({ errors: [new ApiError(403, "FORBIDDEN", "Forbidden")] })).toBe(true);
    expect(isExploreAccessDenied({ errors: [new ApiError(503, "FORMULATOR_OFF", "Off")] })).toBe(false);
  });
});

describe("thread source labels and composer context chip", () => {
  it("formats dimensions, rail source metadata, and exploration part when sealed", () => {
    expect(formatSourceDimensions({ rows: 1200, columns: 8 })).toBe("1,200 × 8");
    expect(formatSourceDimensions({ rows: 1, columns: null })).toBe("1 row");
    expect(formatSourceDimensions({ rows: null, columns: 5 })).toBe("5 cols");

    expect(formatThreadSourceMeta(makeSource({ version_label: "v2", rows: 1200, sealed_in: [] }))).toBe(
      "v2 · 1,200 rows",
    );
    expect(
      formatThreadSourceMeta(
        makeSource({
          version_label: "v2",
          rows: 1200,
          sealed_in: [{ workspace_id: "w1", workspace_name: "Study 1" }],
        }),
      ),
    ).toBe("v2 · 1,200 rows · exploration part");
  });

  it("formats the composer context chip for selected step, 1 dataset, or multiple datasets", () => {
    const s1 = makeSource({ dataset_name: "UCI Wine" });
    const s2 = makeSource({ dataset_name: "Grape Harvest", version_id: "ver-2" });

    expect(formatExploreContextLabel([s1, s2], "Mean alcohol by class")).toBe("Mean alcohol by class");
    expect(formatExploreContextLabel([], null)).toBe("No datasets selected");
    expect(formatExploreContextLabel([s1], null)).toBe("UCI Wine · whole table");
    expect(formatExploreContextLabel([s1, s2], null)).toBe("2 datasets · whole tables");
  });

  it("builds Explore URLs with optional pre-selected dataset version", () => {
    expect(exploreUrl({ id: "proj-1" })).toBe("/projects/proj-1/explore");
    expect(exploreUrl({ id: "proj-1" }, "ver-42")).toBe("/projects/proj-1/explore?load=ver-42");
  });
});

describe("starter questions built from chosen datasets' column names", () => {
  it("returns 3 column-aware questions for a single dataset", () => {
    const questions = buildExploreStarterQuestions([
      { datasetName: "Sales", columns: ["id", "region", "revenue", "profit"] },
    ]);
    expect(questions).toHaveLength(3);
    expect(questions[0]).toBe("How many rows are in each region?");
    expect(questions[1]).toBe("Compare revenue across region");
    expect(questions[2]).toBe("Plot the distribution of profit by region");
  });

  it("uses shared join keys when multiple datasets share a column", () => {
    const questions = buildExploreStarterQuestions([
      { datasetName: "Patients", columns: ["patient_id", "age", "ward"] },
      { datasetName: "Labs", columns: ["patient_id", "glucose", "collected_at"] },
    ]);
    expect(questions).toHaveLength(3);
    expect(questions[0]).toContain("joined on patient_id");
    expect(questions[1]).toContain("age");
    expect(questions[1]).toContain("patient_id");
    expect(questions[2]).toContain("glucose");
  });

  it("handles multiple datasets without shared columns and fallback when columns are empty", () => {
    const disjoint = buildExploreStarterQuestions([
      { datasetName: "Orders", columns: ["order_total", "channel"] },
      { datasetName: "Weather", columns: ["temp_c", "city"] },
    ]);
    expect(disjoint).toHaveLength(3);
    expect(disjoint[0]).toContain("order_total");
    expect(disjoint[0]).toContain("temp_c");

    const noCols = buildExploreStarterQuestions([{ datasetName: "Mystery", columns: [] }]);
    expect(noCols).toHaveLength(3);
    expect(noCols[0]).toContain("row counts");

    const none = buildExploreStarterQuestions([]);
    expect(none).toHaveLength(3);
  });
});

describe("step helpers, thread chain, and composer reasons", () => {
  it("numbers steps chronologically, resolves titles and takeaways, and summarizes multi-table reads", () => {
    const steps = [
      makeStep("s1", null, { question: "How many wines per class?" }),
      makeStep("s2", "s1", {
        question: "Average alcohol per class",
        explanation: "Class 1 averages 13.7% alcohol.",
        refined_goal: { title: "Mean alcohol by class", goal: "Group by class." },
      }),
    ];
    const chain = buildThreadChain(steps);
    expect(chain.map((item) => [item.number, item.parentNumber])).toEqual([
      ["Q1", null],
      ["Q2", "Q1"],
    ]);
    expect(chain[1].title).toBe("Mean alcohol by class");
    expect(chain[1].takeaway).toBe("Class 1 averages 13.7% alcohol.");
    expect(chain[1].narration).toBeNull();
    expect(stepExplanation(steps[1])).toBe("Class 1 averages 13.7% alcohol.");
    expect(stepTitle(makeStep("c", null))).toBe("avg by cls");
    // bars that lie flat have the names on y: the title still says the measure first
    const flat = makeStep("f", null, {
      columns: ["exam_score", "student_id"],
      rows: [
        { student_id: "S001", exam_score: 71 },
        { student_id: "S002", exam_score: 64 },
      ],
      chart: { chart_type: "Bar Chart", encodings: { x: "exam_score", y: "student_id" }, config: {} },
    });
    expect(stepTitle(flat)).toBe("Exam score by student id");
    expect(readableTitle("reaction_ms by office")).toBe("Reaction (ms) by office");
    expect(readableTitle("sleep_hours, age")).toBe("Sleep hours, age");
    expect(readableTitle("Mean reaction_ms by office", { field_display_names: { reaction_ms: "Reaction time" } })).toBe(
      "Mean reaction time by office",
    );
    const noted = { field_display_names: { reaction_ms: "Reaction time (ms; lower is faster)" } };
    expect(readableTitle("How does reaction_ms differ by office?", noted)).toBe(
      "How does reaction time differ by office?",
    );
    expect(readableTitle("reaction_ms by office", noted)).toBe("Reaction time (ms) by office");
    expect(stepTitle(makeStep("d", null, { chart: null, columns: ["cls", "avg"] }))).toBe("Table · cls, avg");

    const multi = summarizeStepTables({
      tables: [
        { dataset_version_id: "v1", name: "Wine", part: "all", rows_read: 178, with_outcome: false },
        { dataset_version_id: "v2", name: "Sealed", part: "exploration", rows_read: 120, with_outcome: true },
      ],
    });
    expect(multi).toEqual({ part: "exploration", anyExploration: true, totalRowsRead: 298, tableCount: 2 });
    expect(
      formatStepSubtitle({
        stepNumber: "Q2",
        parentNumber: "Q1",
        part: multi.part,
        rowsRead: multi.totalRowsRead,
        tableCount: multi.tableCount,
      }),
    ).toBe("Q2 · follows up Q1 · exploration part · 298 rows read across 2 tables");

    expect(formatStepRailSummary(makeStep("h1", null, { rows: [], rows_hidden: true, row_count: 178 }))).toBe(
      "178 rows · table hidden",
    );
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

  it("derives composer blocking reasons for read-only, empty, multi-sealed, unreadable, and FORMULATOR_OFF", () => {
    expect(
      deriveExploreComposerReason({
        canAsk: false,
        selectedCount: 1,
        hasUnreadableSelected: false,
        hasMultiSealedSelected: false,
        formulatorUnavailable: false,
      }),
    ).toEqual({ text: "You have read-only access and cannot ask questions.", tone: "muted" });

    expect(
      deriveExploreComposerReason({
        canAsk: true,
        selectedCount: 1,
        hasUnreadableSelected: false,
        hasMultiSealedSelected: false,
        formulatorUnavailable: true,
      }),
    ).toEqual({ text: "Data Formulator is not available on this server.", tone: "error" });

    expect(
      deriveExploreComposerReason({
        canAsk: true,
        selectedCount: 0,
        hasUnreadableSelected: false,
        hasMultiSealedSelected: false,
        formulatorUnavailable: false,
      }),
    ).toEqual({ text: "Choose at least one dataset version to start asking.", tone: "muted" });

    expect(
      deriveExploreComposerReason({
        canAsk: true,
        selectedCount: 2,
        hasUnreadableSelected: false,
        hasMultiSealedSelected: false,
        formulatorUnavailable: false,
      }),
    ).toBeNull();
  });

  it("keeps chart helper and column mark utilities working", () => {
    const plan = planChart(
      { chart_type: "Bar Chart", encodings: { x: "cls", y: { field: "avg" } } },
      ["cls", "avg"],
      [{ cls: "1", avg: 10 }],
    );
    expect(plan).not.toBeNull();
    if (plan) {
      expect(availableChartKinds(plan)).toEqual(["bar", "dot", "line"]);
      expect(withChartKind(plan, "dot").kind).toBe("dot");
    }
    expect(chartEncodingChips({ encodings: { x: "cls", y: { field: "avg" } } })).toEqual([
      { channel: "x", field: "cls" },
      { channel: "y", field: "avg" },
    ]);
    expect(columnMark("n", [{ n: 1 }, { n: 2 }])).toBe("#");
  });
});

describe("Explore UI rendering", () => {
  it("renders ExploreTablePickerList with one preview per dataset, version dropdown, Load/Loaded actions, Show preview, seal badge, and unreadable link", () => {
    const sources: ExploreSource[] = [
      makeSource({
        dataset_id: "ds-1",
        version_id: "v-ok",
        dataset_name: "Wine Sealed",
        version_label: "intake v1",
        source_kind: "intake",
        rows: 178,
        columns: 14,
        sealed_in: [{ workspace_id: "w1", workspace_name: "Study A" }],
      }),
      makeSource({
        dataset_id: "ds-1",
        version_id: "v-raw-sibling",
        dataset_name: "Wine Sealed",
        version_label: "raw v1",
        source_kind: "raw",
        rows: 178,
        columns: 14,
        sealed_in: [],
      }),
      makeSource({
        dataset_id: "ds-2",
        version_id: "v-unloaded",
        dataset_name: "StudentPerformanceFactors",
        version_label: "intake v1",
        source_kind: "intake",
        rows: 6607,
        columns: 20,
        sealed_in: [],
      }),
      makeSource({
        dataset_id: "ds-3",
        version_id: "v-multi",
        dataset_name: "Shared Data",
        version_label: "raw v1",
        source_kind: "raw",
        sealed_in: [
          { workspace_id: "w1", workspace_name: "Study A" },
          { workspace_id: "w2", workspace_name: "Study B" },
        ],
      }),
      makeSource({
        dataset_id: "ds-9",
        version_id: "v-missing",
        dataset_name: "Missing File",
        version_label: "raw v1",
        source_kind: "raw",
        readable: false,
        reason: "DATASET_FILE_MISSING",
      }),
    ];

    const html = renderToStaticMarkup(
      createElement(ExploreTablePickerList, {
        projectId: "proj-1",
        sources,
        loading: false,
        loadedVersionIds: ["v-ok"],
        canAsk: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
      }),
    );

    expect(html).toContain("Wine Sealed");
    expect(html).toContain("178 rows · 14 cols");
    expect(html).toContain("Sealed in Study A");
    expect(html).toContain("Loaded");
    expect(html).toContain("Remove");
    expect(html).toContain("StudentPerformanceFactors");
    expect(html).toContain("6,607 rows · 20 cols");
    expect(html).toContain("Load table");
    expect(html).toContain("Show preview");
    expect(html).not.toContain("Other versions");
    expect(html).not.toContain('role="checkbox"');
    expect(html).not.toContain("Limit of 10 tables reached");
    expect(html).toContain("Sealed in 2 workspaces");
    expect(html).toContain("Study A, Study B");
    expect(html).toContain("Upload again");
    expect(html).toContain("/projects/proj-1/datasets/ds-9");

    // 10-table limit inline note appears only when reached
    const limitHtml = renderToStaticMarkup(
      createElement(ExploreTablePickerList, {
        projectId: "proj-1",
        sources,
        loading: false,
        loadedVersionIds: ["v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8", "v9", "v10"],
        canAsk: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
      }),
    );
    expect(limitHtml).toContain("Limit of 10 tables reached");

    const deniedHtml = renderToStaticMarkup(createElement(ExploreAccessDenied));
    expect(deniedHtml).toContain("You do not have access to the datasets");
  });

  it("shows one shared question list and prioritizes follow-ups over source suggestions", () => {
    const render = (showFollowUps: boolean) =>
      renderToStaticMarkup(
        createElement(ExploreComposer, {
          variant: "floating",
          contextLabel: "2 papers",
          hasSelectedStep: showFollowUps,
          selectedStepNumber: showFollowUps ? "1" : null,
          followUps: ["Explain the method"],
          suggestions: ["First", "Second", "Third", "Fourth"].map((text) => ({ text })),
          showFollowUps,
          onHideFollowUps: () => undefined,
          running: false,
          reason: null,
          error: null,
          onClearContext: () => undefined,
          onSubmit: () => undefined,
          onStop: () => undefined,
        }),
      );
    const suggestions = render(false);
    const followUps = render(true);
    for (const html of [suggestions, followUps]) {
      expect(html.match(/data-composer-suggestions="true"/g)).toHaveLength(1);
      expect(html).toContain("<ul");
    }
    expect(suggestions).toContain("Hide suggested questions");
    expect(suggestions).toContain("Fourth");
    expect(followUps).toContain("Hide follow-ups");
    expect(followUps).toContain("Explain the method");
    expect(followUps).not.toContain("Fourth");
  });

  it("renders ExploreComposer with multi-dataset context chip, read-only reason, and FORMULATOR_OFF alert", () => {
    const readOnlyHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        contextLabel: "2 datasets · whole tables",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: { text: "You have read-only access and cannot ask questions.", tone: "muted" },
        error: null,
        onClearContext: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(readOnlyHtml).toContain("You have read-only access and cannot ask questions.");

    const err = describeStudioError(new ApiError(503, "FORMULATOR_OFF", "Data Formulator has no model configured."), {
      phase: "ask",
      projectId: "proj-1",
    });
    const activeHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        contextLabel: "2 datasets · whole tables",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: null,
        error: err,
        onClearContext: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    // what went wrong is said in a toast, not in the composer
    expect(activeHtml).not.toContain("FORMULATOR_OFF");

    const workingFloatingHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        variant: "floating",
        contextLabel: "UCI Wine · whole table",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: true,
        runningStartedAtMs: Date.now() - 22_000,
        reason: null,
        error: null,
        onClearContext: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(workingFloatingHtml).not.toContain("Working"); // progress shows in the chat, not the composer
    expect(workingFloatingHtml).toContain('aria-label="Stop"');
    expect(workingFloatingHtml).not.toContain("Agent is working…");
  });

  it("renders ExploreChat with Worked duration, collapsible code, result card, actions, Thinking loader, and Stopped notice", () => {
    const step1 = makeStep("s1", null, {
      question: "Average alcohol by class",
      duration_ms: 22_000,
      code: "df.groupby('class')['alcohol'].mean()",
      explanation: "Class 1 leads at 13.74%.\n- Class 2 averages 12.28%.",
      tables: [
        { dataset_version_id: "ver-1", name: "UCI Wine", part: "exploration", rows_read: 142, with_outcome: true },
      ],
    });
    const legacyStep = makeStep("s2", "s1", {
      question: "Sort descending",
      duration_ms: null,
      code: null,
    });

    const chatHtml = renderToStaticMarkup(
      withQueryClient(ExploreChat, {
        projectId: "proj-1",
        userId: "u1",
        steps: [step1, legacyStep],
        stepsLoading: false,
        openedStepId: "s1",
        panelOpen: true,
        pending: {
          parentId: "s1",
          question: "Compare flavanoids across classes",
          requestId: "req-1",
          startedAtMs: Date.now() - 5_000,
        },
        stoppedTurn: null,
        loadConfirmations: [{ id: "c-1", text: "Loaded UCI Wine · 178 rows · 14 cols" }],
        canAsk: true,
        askDisabled: true,
        hasBrokenSource: false,
        onOpenStep: () => undefined,
        onAskAboutStep: () => undefined,
        onRetryStep: () => undefined,
        onEditStep: () => undefined,
        composer: null,
      }),
    );

    expect(chatHtml).toContain("Average alcohol by class");
    expect(chatHtml).toContain("Worked 0:22");
    expect(chatHtml).toContain("Ask about this");
    expect(chatHtml).toContain("Copy");
    expect(chatHtml).toContain("Opened");
    expect(chatHtml).toContain("Sort descending");
    expect(chatHtml).toContain("Follow-up to Q1");
    expect(chatHtml).toContain("Compare flavanoids across classes");
    expect(chatHtml).toContain("Thinking");
    expect(chatHtml).toContain('data-live-progress="true"');
    expect(chatHtml).not.toContain("Thread - 1");

    const stoppedHtml = renderToStaticMarkup(
      withQueryClient(ExploreChat, {
        projectId: "proj-1",
        userId: "u1",
        steps: [legacyStep],
        stepsLoading: false,
        openedStepId: null,
        panelOpen: false,
        pending: null,
        stoppedTurn: { question: "Heavy query", parentId: null },
        canAsk: true,
        askDisabled: false,
        hasBrokenSource: false,
        onOpenStep: () => undefined,
        onAskAboutStep: () => undefined,
        onRetryStep: () => undefined,
        onEditStep: () => undefined,
        composer: null,
      }),
    );
    expect(stoppedHtml).toContain("Heavy query");
    expect(stoppedHtml).toContain("Stopped");
    // Legacy step with duration_ms=null and code=null hides the Worked line defensively
    expect(stoppedHtml).not.toContain("Worked ");
  });

  it("renders StepResult with explanation, encoding shelf, and rows_hidden notice", () => {
    const hiddenStep = makeStep("s-hidden", null, {
      question: "Show the whole dataset",
      message: "This answer is the table itself; ask for a summary, a grouping or a chart.",
      code: "df",
      rows: [],
      rows_hidden: true,
      row_count: 178,
      columns: ["class", "alcohol"],
      chart: null,
    });
    const hiddenHtml = renderToStaticMarkup(
      createElement(StepResult, {
        step: hiddenStep,
        stepNumber: "Q1",
        parentNumber: null,
        tabs: null,
        schemaColumns: [
          { name: "class", type: "text" },
          { name: "alcohol", type: "number" },
        ],
        canWrite: true,
        onAskSuggestion: () => undefined,
      }),
    );
    expect(hiddenHtml).toContain("178 rows · table hidden");
    expect(hiddenHtml).toContain("Summarise each column");
    expect(hiddenHtml).not.toContain("<table");

    const chartStep = makeStep("s-chart", null, {
      explanation: "Class 1 has the highest average alcohol.",
    });
    const chartHtml = renderToStaticMarkup(
      createElement(StepResult, {
        step: chartStep,
        stepNumber: "Q1",
        parentNumber: null,
        tabs: null,
      }),
    );
    expect(chartHtml).toContain("Explanation");
    expect(chartHtml.replace(/<[^>]+>/g, "")).toContain("Class 1 has the highest average alcohol.");
    expect(chartHtml).toContain("Chart encoding controls");
    expect(chartHtml).toContain("PNG");
  });
});

describe("session label/time formatting, entry vs loaded layout state, and chat source picking", () => {
  it("formats session timestamps as HH:mm D MMM and builds header labels and metadata", () => {
    expect(formatSessionTime("2026-12-09T17:19:00Z", "UTC")).toBe("17:19 9 Dec");
    expect(formatSessionTime("2026-01-03T00:05:00Z", "UTC")).toBe("00:05 3 Jan");
    expect(formatSessionTime("invalid", "UTC")).toBe("");
    expect(formatSessionTime(null, "UTC")).toBe("");

    const untitledSession: ExploreSession = {
      id: "sess-1",
      title: "",
      created_at: "2026-12-09T17:19:00Z",
      created_by: "u-1",
      last_activity_at: null,
      dataset_version_ids: ["v1", "v2"],
      step_count: 5,
    };
    expect(sessionLabel(untitledSession)).toBe("New analysis");
    expect(formatSessionHeaderLabel(untitledSession, null, "UTC")).toBe("New analysis · 17:19 9 Dec");
    expect(sessionMeta(untitledSession, "UTC")).toBe("17:19 9 Dec · 2 tables · 5 questions");

    const namedSession: ExploreSession = { ...untitledSession, title: "Wine study" };
    expect(sessionLabel(namedSession)).toBe("Wine study");
    expect(formatSessionHeaderLabel(namedSession, null, "UTC")).toBe("Wine study · 17:19 9 Dec");
    expect(formatSessionHeaderLabel(null, "2026-12-09T17:19:00Z", "UTC")).toBe("New analysis · 17:19 9 Dec");
  });

  it("distinguishes entry vs loaded layout state from active dataset version ids", () => {
    expect(resolveExploreLayoutState([])).toBe("entry");
    expect(resolveExploreLayoutState(["ver-1"])).toBe("loaded");
    expect(resolveExploreLayoutState(["ver-1", "ver-2"])).toBe("loaded");
  });

  it("detects @ and dataset-name mentions in the composer and cleans up the draft on pick", () => {
    const sources = [
      makeSource({ dataset_id: "ds-1", dataset_name: "UCI Wine", version_id: "ver-1" }),
      makeSource({ dataset_id: "ds-2", dataset_name: "Bank Marketing", version_id: "ver-2" }),
    ];

    const atAll = detectComposerSourceMention("@", sources, []);
    expect(atAll?.trigger).toBe("@");
    expect(atAll?.matches.map((s) => s.version_id)).toEqual(["ver-1", "ver-2"]);

    const atFiltered = detectComposerSourceMention("Compare @bank", sources, []);
    expect(atFiltered?.trigger).toBe("@");
    expect(atFiltered?.query).toBe("bank");
    expect(atFiltered?.matches.map((s) => s.version_id)).toEqual(["ver-2"]);
    if (atFiltered) {
      expect(applySourceMentionToDraft("Compare @bank", atFiltered, "Bank Marketing")).toBe("Compare Bank Marketing ");
    }

    const nameMatchEntry = detectComposerSourceMention("wine", sources, []);
    expect(nameMatchEntry?.trigger).toBe("name");
    expect(nameMatchEntry?.matches.map((s) => s.version_id)).toEqual(["ver-1"]);
    if (nameMatchEntry) {
      expect(applySourceMentionToDraft("wine", nameMatchEntry, "UCI Wine")).toBe("");
    }

    // Already-loaded datasets are not auto-suggested on plain name typing (only via @)
    expect(detectComposerSourceMention("wine", sources, ["ver-1"])).toBeNull();
    expect(detectComposerSourceMention("bank", sources, ["ver-1"])?.matches.map((s) => s.version_id)).toEqual([
      "ver-2",
    ]);
  });

  it("maps SESSION_HAS_NO_DATA, TOO_MANY_TABLES, and PACKAGE_SEALED_UNSUPPORTED to clear inline errors", () => {
    const inline = describeStudioError(new ApiError(409, "SESSION_HAS_NO_DATA", "Load a dataset first."), {
      phase: "ask",
      projectId: "proj-1",
    });
    expect(inline.code).toBe("SESSION_HAS_NO_DATA");
    expect(inline.actions[0]).toEqual({ kind: "choose_data", label: "Choose data" });

    const tooMany = describeStudioError(new ApiError(409, "TOO_MANY_TABLES", "Session exceeds 10 tables."), {
      phase: "ask",
      projectId: "proj-1",
    });
    expect(tooMany.code).toBe("TOO_MANY_TABLES");
    expect(tooMany.title).toBe("Too many tables in session");
    expect(tooMany.message).toBe("Session exceeds 10 tables.");
    expect(tooMany.actions[0]).toEqual({ kind: "choose_data", label: "Manage sources" });

    const tooManyFallback = describeStudioError(new ApiError(409, "TOO_MANY_TABLES", ""), {
      phase: "ask",
      projectId: "proj-1",
    });
    expect(tooManyFallback.message).toContain("at most 10 tables");

    const sealedPkg = describeStudioError(
      new ApiError(409, "PACKAGE_SEALED_UNSUPPORTED", "Sealed packages are not supported in Explore yet."),
      {
        phase: "ask",
        projectId: "proj-1",
      },
    );
    expect(sealedPkg.code).toBe("PACKAGE_SEALED_UNSUPPORTED");
    expect(sealedPkg.title).toBe("Sealed package not supported");
    expect(sealedPkg.message).toBe("Sealed packages are not supported in Explore yet.");
    expect(sealedPkg.actions[0]).toEqual({ kind: "choose_data", label: "Choose another version" });

    const sealedPkgFallback = describeStudioError(new ApiError(409, "PACKAGE_SEALED_UNSUPPORTED", ""), {
      phase: "ask",
      projectId: "proj-1",
    });
    expect(sealedPkgFallback.message).toContain("Sealed Data Packages");
  });

  it("renders package sources as Package · N files with resources/roles and groups package tables in Data tab", () => {
    const pkgSource = makeSource({
      dataset_id: "ds-pkg",
      dataset_name: "Clinical Bundle",
      version_id: "v-pkg",
      version_label: "raw v2",
      source_kind: "raw",
      layout: "package",
      resources: [
        { name: "patients", role: "primary", row_count: 420 },
        { name: "clinics", role: "lookup", row_count: 15 },
      ],
    });
    const brokenPkg = makeSource({
      dataset_id: "ds-pkg-bad",
      dataset_name: "Missing Bundle",
      version_id: "v-pkg-bad",
      version_label: "raw v1",
      source_kind: "raw",
      layout: "package",
      readable: false,
      reason: "DATASET_FILE_MISSING",
      resources: [{ name: "main", role: "primary", row_count: 100 }],
    });
    const plainSource = makeSource({
      dataset_id: "ds-plain",
      dataset_name: "UCI Wine",
      version_id: "v-plain",
      version_label: "raw v1",
      rows: 178,
      columns: 14,
    });

    const pickerHtml = renderToStaticMarkup(
      createElement(ExploreTablePickerList, {
        projectId: "proj-1",
        sources: [pkgSource, brokenPkg, plainSource],
        loading: false,
        loadedVersionIds: [],
        canAsk: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
      }),
    );
    expect(pickerHtml).toContain("Clinical Bundle");
    expect(pickerHtml).toContain("Package · 2 files");
    expect(pickerHtml).toContain("patients");
    expect(pickerHtml).toContain("Main table");
    expect(pickerHtml).toContain("420 rows");
    expect(pickerHtml).toContain("clinics");
    expect(pickerHtml).toContain("Extra details");
    expect(pickerHtml).toContain("15 rows");
    expect(pickerHtml).toContain("Load package");
    // Unreadable package shows reason and Upload again link, never a Load button for it
    expect(pickerHtml).toContain("Missing Bundle");
    expect(pickerHtml).toContain("Dataset file is missing from storage");
    expect(pickerHtml).toContain("Upload again");
    // Plain dataset without layout/resources behaves as before
    expect(pickerHtml).toContain("UCI Wine");
    expect(pickerHtml).toContain("Load table");
    expect(pickerHtml).toContain("Show preview");

    // Search matches package resource names and roles
    const grouped = groupExploreSources([pkgSource, plainSource]);
    expect(filterExploreSourceGroups(grouped, "clinics").map((g) => g.datasetId)).toEqual(["ds-pkg"]);
    expect(filterExploreSourceGroups(grouped, "lookup").map((g) => g.datasetId)).toEqual(["ds-pkg"]);

    // Data tab groups package tables under the package and resolves active selection by entry key or versionId
    const sourcesByVersion = new Map<string, ExploreSource>([
      ["v-pkg", pkgSource],
      ["v-plain", plainSource],
    ]);
    const sessionTables = [
      {
        dataset_version_id: "v-pkg",
        dataset_name: "Clinical Bundle",
        table: "patients",
        row_count: 420,
        part: "all" as const,
        columns: [{ name: "patient_id", dtype: "int64", hidden: false }],
        preview: [{ patient_id: 1 }],
        error: null,
      },
      {
        dataset_version_id: "v-pkg",
        dataset_name: "Clinical Bundle",
        table: "clinics",
        row_count: 15,
        part: "all" as const,
        columns: [{ name: "clinic_id", dtype: "int64", hidden: false }],
        preview: [{ clinic_id: 9 }],
        error: null,
      },
      {
        dataset_version_id: "v-plain",
        dataset_name: "UCI Wine",
        table: "wine",
        row_count: 178,
        part: "all" as const,
        columns: [{ name: "alcohol", dtype: "float64", hidden: false }],
        preview: [{ alcohol: 13.5 }],
        error: null,
      },
    ];

    const dataGroups = groupSessionDataTables(sessionTables, sourcesByVersion);
    expect(dataGroups).toHaveLength(2);
    expect(dataGroups[0].isPackage).toBe(true);
    expect(dataGroups[0].entries.map((e) => [e.label, e.role])).toEqual([
      ["patients", "primary"],
      ["clinics", "lookup"],
    ]);
    expect(dataGroups[1].isPackage).toBe(false);

    // Selecting the second table in the package by entry key works distinctly from the first
    const secondKey = dataGroups[0].entries[1].key;
    expect(findActiveSessionDataEntry(dataGroups, secondKey)?.entry.label).toBe("clinics");
    // Selecting by raw versionId opens the package's first table
    expect(findActiveSessionDataEntry(dataGroups, "v-pkg")?.entry.label).toBe("patients");

    const dataTabHtml = renderToStaticMarkup(
      withQueryClient(ExploreDetailPanel, {
        projectId: "proj-1",
        activeTab: "data",
        onTabChange: () => undefined,
        onClose: () => undefined,
        step: null,
        chainItem: null,
        schemaColumns: [],
        sessionData: { status: "ready", tables: sessionTables },
        sessionDataLoading: false,
        sessionDataError: null,
        selectedDataVersionId: secondKey,
        onSelectDataVersionId: () => undefined,
        sources: [pkgSource, plainSource],
        sourcesByVersion,
        sourcesLoading: false,
        sourcesError: null,
        loadedVersionIds: ["v-pkg", "v-plain"],
        columnsByVersion: new Map(),
        canAsk: true,
        canUploadFiles: true,
        onErrorAction: () => undefined,
        onAskQuestion: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
      }),
    );
    expect(dataTabHtml).toContain("Clinical Bundle");
    expect(dataTabHtml).toContain("Package · 2 files");
    expect(dataTabHtml).toContain("patients");
    expect(dataTabHtml).toContain("clinics");
    expect(dataTabHtml).toContain("Extra details");
    expect(dataTabHtml).toContain("clinic_id");
    // Sources tab badge counts tables (2 + 1 = 3), not versions (2)
    expect(dataTabHtml).toContain(">3<");
  });

  it("renders ExploreSessionControls history popover, ExploreEntryView, and ExploreDetailPanel", () => {
    const session: ExploreSession = {
      id: "sess-1",
      title: "",
      first_question: "Average alcohol by class",
      created_at: "2026-12-09T17:19:00Z",
      created_by: "u-1",
      last_activity_at: "2026-12-09T17:25:00Z",
      dataset_version_ids: ["ver-1"],
      step_count: 3,
    };
    const namedSession: ExploreSession = {
      id: "sess-2",
      title: "Wine study",
      created_at: "2026-12-09T16:00:00Z",
      created_by: "u-1",
      last_activity_at: null,
      dataset_version_ids: ["ver-1"],
      step_count: 0,
    };

    const now = Date.parse("2026-12-09T17:30:00Z");
    expect(sessionLabel(session)).toBe("Average alcohol by class");
    expect(sessionPopoverMeta(session, now)).toBe("5 minutes ago · 3 questions");
    expect(sessionPopoverMeta(namedSession, now)).toContain("0 questions");
    expect(shouldShowSessionSearch(8)).toBe(false);
    expect(shouldShowSessionSearch(9)).toBe(true);
    expect(filterExploreSessions([session, namedSession], "wine").map((s) => s.id)).toEqual(["sess-2"]);
    expect(filterExploreSessions([session, namedSession], "alcohol").map((s) => s.id)).toEqual(["sess-1"]);

    const controlsHtml = renderToStaticMarkup(
      createElement(ExploreSessionControls, {
        currentSession: namedSession,
        draftCreatedAt: "2026-12-09T17:19:00Z",
        historyOpen: true,
        canAsk: true,
        busy: false,
        onHistoryOpenChange: () => undefined,
        historyContent: null,
        onNewSession: () => undefined,
      }),
    );
    expect(controlsHtml).toContain("Wine study");
    expect(controlsHtml).toContain('aria-label="Session history"');
    expect(controlsHtml).toContain('aria-expanded="true"');
    expect(controlsHtml).toContain('aria-label="New analysis"');
    expect(controlsHtml).toContain('data-slot="popover-trigger"');
    expect(controlsHtml).not.toContain("Export");
    expect(controlsHtml).not.toContain("Explore /");

    const entryEmptyHtml = renderToStaticMarkup(
      createElement(ExploreEntryView, {
        projectId: "proj-1",
        sources: [],
        sourcesLoading: false,
        sourcesError: null,
        turns: [],
        canAsk: true,
        onErrorAction: () => undefined,
        onShowDatasets: () => undefined,
        onCompareDatasets: () => undefined,
        onWhatCanIAsk: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        composer: createElement(ExploreComposer, {
          variant: "entry",
          projectId: "proj-1",
          contextLabel: "No datasets selected",
          hasSelectedStep: false,
          selectedStepNumber: null,
          followUps: [],
          showFollowUps: false,
          onHideFollowUps: () => undefined,
          running: false,
          reason: null,
          error: null,
          onClearContext: () => undefined,
          onLoadVersion: () => undefined,
          onRemoveVersion: () => undefined,
          onTabPrompt: () => undefined,
          onIdeaClick: () => undefined,
          onSubmit: () => undefined,
          onStop: () => undefined,
        }),
      }),
    );
    expect(entryEmptyHtml).toContain("What would you like to explore in your data?");
    expect(entryEmptyHtml).toContain("Explore datasets");
    expect(entryEmptyHtml).toContain("Compare datasets");
    expect(entryEmptyHtml).toContain("What can I ask?");

    const loadedSource = makeSource({
      dataset_id: "ds-1",
      dataset_name: "UCI Wine",
      version_id: "v-1",
      version_label: "intake v1",
      rows: 178,
      columns: 14,
      sealed_in: [{ workspace_id: "w-1", workspace_name: "Wine Study" }],
    });
    const entryWithLoadedSourcesHtml = renderToStaticMarkup(
      createElement(ExploreEntryView, {
        projectId: "proj-1",
        sources: [loadedSource],
        resolvedSources: [{ versionId: "v-1", source: loadedSource }],
        sourcesLoading: false,
        sourcesError: null,
        loadedVersionIds: ["v-1"],
        turns: [],
        starterQuestions: ["How many rows are in each class?", "Compare alcohol across class"],
        canAsk: true,
        onErrorAction: () => undefined,
        onShowDatasets: () => undefined,
        onCompareDatasets: () => undefined,
        onWhatCanIAsk: () => undefined,
        onAskStarter: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        composer: null,
      }),
    );
    expect(entryWithLoadedSourcesHtml).toContain("What would you like to explore?");
    expect(entryWithLoadedSourcesHtml).toContain("UCI Wine");
    expect(entryWithLoadedSourcesHtml).toContain("How many rows are in each class?");
    expect(entryWithLoadedSourcesHtml).toContain("Add data");

    const chatSources = [
      makeSource({
        dataset_id: "ds-1",
        dataset_name: "UCI Wine",
        version_id: "v-1",
        version_label: "intake v1",
        rows: 178,
        columns: 14,
        sealed_in: [{ workspace_id: "w-1", workspace_name: "Wine Study" }],
      }),
      makeSource({
        dataset_id: "ds-2",
        dataset_name: "Broken CSV",
        version_id: "v-2",
        version_label: "raw v1",
        readable: false,
        reason: "DATASET_FILE_MISSING",
      }),
    ];
    const chatTurnHtml = renderToStaticMarkup(
      createElement(ExploreEntryView, {
        projectId: "proj-1",
        sources: chatSources,
        sourcesLoading: false,
        sourcesError: null,
        loadedVersionIds: [],
        turns: [
          {
            id: "t-1",
            userPrompt: "Show me the datasets in this project",
            kind: "sources",
            assistantText: "Here are the datasets available in this project:",
          },
        ],
        canAsk: true,
        onErrorAction: () => undefined,
        onShowDatasets: () => undefined,
        onCompareDatasets: () => undefined,
        onWhatCanIAsk: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        composer: null,
      }),
    );
    expect(chatTurnHtml).toContain("UCI Wine");
    expect(chatTurnHtml).toContain("178 rows · 14 cols");
    expect(chatTurnHtml).toContain("Sealed in Wine Study");
    expect(chatTurnHtml).toContain("Load table");
    expect(chatTurnHtml).toContain("Show preview");
    expect(chatTurnHtml).toContain("Broken CSV");
    expect(chatTurnHtml).toContain("Upload again");

    const viewerStep = makeStep("s-view", null, { explanation: "Alcohol peaks in class 1." });
    const viewerChain = buildThreadChain([viewerStep]);
    const panelBaseProps = {
      projectId: "proj-1",
      onTabChange: () => undefined,
      onClose: () => undefined,
      step: viewerStep,
      chainItem: viewerChain[0],
      schemaColumns: [{ name: "class", type: "text" }],
      sessionData: {
        status: "ready" as const,
        tables: [
          {
            dataset_version_id: "v-1",
            dataset_name: "UCI Wine",
            table: "wine",
            row_count: 142,
            part: "exploration" as const,
            columns: [
              { name: "alcohol", dtype: "float64", hidden: false },
              { name: "target", dtype: "int64", hidden: true },
            ],
            preview: [{ alcohol: 13.74 }],
            error: null,
          },
        ],
      },
      sessionDataLoading: false,
      sessionDataError: null,
      selectedDataVersionId: "v-1",
      onSelectDataVersionId: () => undefined,
      sources: chatSources,
      sourcesByVersion: new Map([
        ["v-1", chatSources[0]],
        ["v-2", chatSources[1]],
      ]),
      sourcesLoading: false,
      sourcesError: null,
      loadedVersionIds: ["v-1"],
      columnsByVersion: new Map([["v-1", ["class", "alcohol", "malic_acid"]]]),
      canAsk: true,
      canUploadFiles: true,
      acceptedTypesLabel: "CSV, Parquet",
      onErrorAction: () => undefined,
      onAskQuestion: () => undefined,
      onLoadVersion: () => undefined,
      onRemoveVersion: () => undefined,
    };

    const resultPanelHtml = renderToStaticMarkup(
      withQueryClient(ExploreDetailPanel, {
        ...panelBaseProps,
        activeTab: "result",
      }),
    );
    expect(resultPanelHtml).toContain("Result");
    expect(resultPanelHtml).toContain("Data");
    expect(resultPanelHtml).toContain("Sources");
    expect(resultPanelHtml).toContain("avg by cls");
    expect(resultPanelHtml.replace(/<[^>]+>/g, "")).toContain("Alcohol peaks in class 1.");

    const dataPanelHtml = renderToStaticMarkup(
      withQueryClient(ExploreDetailPanel, {
        ...panelBaseProps,
        activeTab: "data",
      }),
    );
    expect(dataPanelHtml).toContain("UCI Wine");
    expect(dataPanelHtml).toContain("Exploration part");
    expect(dataPanelHtml).toContain(">number<");
    expect(dataPanelHtml).toContain("target");
    expect(dataPanelHtml).toContain("1 hidden outcome");
    expect(dataPanelHtml).toContain("13.74");

    const unavailableDataHtml = renderToStaticMarkup(
      withQueryClient(ExploreDetailPanel, {
        ...panelBaseProps,
        activeTab: "data",
        sessionData: { status: "unavailable", tables: [] },
      }),
    );
    expect(unavailableDataHtml).toContain("Data preview not available yet");

    const errorTableDataHtml = renderToStaticMarkup(
      withQueryClient(ExploreDetailPanel, {
        ...panelBaseProps,
        activeTab: "data",
        selectedDataVersionId: "v-2",
        sessionData: {
          status: "ready",
          tables: [
            {
              dataset_version_id: "v-2",
              dataset_name: "Broken CSV",
              table: "broken",
              row_count: null,
              part: "all",
              columns: [],
              preview: [],
              error: "DATASET_FILE_MISSING",
            },
          ],
        },
      }),
    );
    expect(errorTableDataHtml).toContain("Dataset file missing");
    expect(errorTableDataHtml).toContain("Upload again");

    const sourcesPanelHtml = renderToStaticMarkup(
      withQueryClient(ExploreDetailPanel, {
        ...panelBaseProps,
        activeTab: "sources",
      }),
    );
    expect(sourcesPanelHtml).toContain("Session sources");
    expect(sourcesPanelHtml).toContain("1 of 10 tables loaded in this session");
    expect(sourcesPanelHtml).toContain("UCI Wine");

    // Inline table preview helpers: dimensions, confirmation line, initial version, limit, preview column type marks
    expect(formatTableDimensionsLine({ rows: 6607, columns: 20 })).toBe("6,607 rows · 20 cols");
    expect(
      formatLoadedConfirmation(makeSource({ dataset_name: "StudentPerformanceFactors", rows: 6607, columns: 20 })),
    ).toBe("Loaded StudentPerformanceFactors · 6,607 rows · 20 cols");
    expect(isTableLimitReached(["v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8", "v9"])).toBe(false);
    expect(isTableLimitReached(["v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8", "v9", "v10"])).toBe(true);
    const grouped = groupExploreSources([
      makeSource({ dataset_id: "ds-a", version_id: "a-intake", version_label: "intake v1" }),
      makeSource({ dataset_id: "ds-a", version_id: "a-raw", version_label: "raw v1" }),
    ]);
    expect(resolveInitialGroupVersionId(grouped[0], [])).toBe("a-intake");
    expect(resolveInitialGroupVersionId(grouped[0], ["a-raw"])).toBe("a-raw");
    expect(
      inferPreviewColumnMark(
        [
          ["10", "3.14", "true", "2026-01-01", "[REDACTED]"],
          ["20", "2.5", "false", "2026-01-02", "Alice"],
        ],
        0,
      ),
    ).toBe("#");
    expect(inferPreviewColumnMark([["3.14"], ["2.5"]], 0)).toBe("1.2");
    expect(inferPreviewColumnMark([["true"], ["false"]], 0)).toBe("T/F");
    expect(inferPreviewColumnMark([["2026-01-01"], ["2026-01-02"]], 0)).toBe("date");
    expect(inferPreviewColumnMark([["[REDACTED]"], ["Alice"]], 0)).toBe("Abc");
  });

  it("handles 1-table and multi-table uncombined collections, dataset_resources snapshots, deselection, and capacity", () => {
    const singleFile = makeSource({ version_id: "v-file", layout: "file", resources: null });
    const oneTableCollection = makeSource({
      dataset_id: "ds-one",
      dataset_name: "Single CSV Collection",
      version_id: "v-one-col",
      layout: "package",
      combination_confirmed: false,
      resource_count: 1,
      resources: [{ name: "sales", role: "aside", row_count: 120 }],
    });
    const oneTableAsideImplicit = makeSource({
      dataset_id: "ds-one-imp",
      dataset_name: "Implicit Single Collection",
      version_id: "v-one-imp",
      layout: "package",
      resource_count: 1,
      resources: [{ name: "metrics", role: "aside", row_count: 50 }],
    });
    const multiTableCollection = makeSource({
      dataset_id: "ds-multi",
      dataset_name: "Uncombined Multi",
      version_id: "v-multi-col",
      layout: "package",
      combine_status: "unconfigured",
      resource_count: 12,
      resources: Array.from({ length: 12 }, (_, idx) => ({
        name: `table_${idx + 1}`,
        role: "aside",
        row_count: 10 + idx,
      })),
    });
    const legacyConfirmedPackage = makeSource({
      dataset_id: "ds-legacy",
      dataset_name: "Confirmed Olist",
      version_id: "v-legacy-pkg",
      layout: "package",
      resource_count: 2,
      resources: [
        { name: "orders", role: "primary", row_count: 1000 },
        { name: "customers", role: "lookup", row_count: 500 },
      ],
    });

    // Classification & sole-resource auto-selection
    expect(isUncombinedCollectionSource(singleFile)).toBe(false);
    expect(resolveAutoSelectedCollectionResource(singleFile)).toBeNull();

    expect(isUncombinedCollectionSource(oneTableCollection)).toBe(true);
    expect(resolveAutoSelectedCollectionResource(oneTableCollection)).toBe("sales");

    expect(isUncombinedCollectionSource(oneTableAsideImplicit)).toBe(true);
    expect(resolveAutoSelectedCollectionResource(oneTableAsideImplicit)).toBe("metrics");

    expect(isUncombinedCollectionSource(multiTableCollection)).toBe(true);
    expect(resolveAutoSelectedCollectionResource(multiTableCollection)).toBeNull();

    expect(isUncombinedCollectionSource(legacyConfirmedPackage)).toBe(false);
    expect(resolveAutoSelectedCollectionResource(legacyConfirmedPackage)).toBeNull();

    // Uncombined 12-table collection counts as 1 table (never blocked by 10-table cap)
    const allSources = [singleFile, oneTableCollection, multiTableCollection, legacyConfirmedPackage];
    expect(getSourceDisabledReason(multiTableCollection, [], allSources)).toBeNull();
    expect(countLoadedTables(["v-multi-col"], allSources, { "v-multi-col": ["table_1"] })).toBe(1);
    expect(countLoadedTables(["v-legacy-pkg"], allSources)).toBe(2);

    // Snapshot builder: attach sole resource, retain across independent dataset, switch version, deselect cleanly
    const afterAddOne = buildNextDatasetResources(["v-one-col"], {}, { "v-one-col": ["sales"] });
    expect(afterAddOne).toEqual({ "v-one-col": ["sales"] });
    expect(shouldSendDatasetResources({}, afterAddOne)).toBe(true);

    const afterAddIndependent = buildNextDatasetResources(["v-one-col", "v-file"], afterAddOne);
    expect(afterAddIndependent).toEqual({ "v-one-col": ["sales"] });

    const afterVersionSwap = buildNextDatasetResources(["v-multi-col", "v-file"], afterAddIndependent, {
      "v-multi-col": ["table_3"],
    });
    expect(afterVersionSwap).toEqual({ "v-multi-col": ["table_3"] });

    const afterRemoveAllCollections = buildNextDatasetResources(["v-file"], afterVersionSwap);
    expect(afterRemoveAllCollections).toEqual({});
    expect(shouldSendDatasetResources(afterVersionSwap, afterRemoveAllCollections)).toBe(true);
    expect(shouldSendDatasetResources({}, {})).toBe(false);

    // Picker renders recovery table picker for a 1-table uncombined collection missing dataset_resources
    const brokenSingleCollectionHtml = renderToStaticMarkup(
      withQueryClient(ExploreSourcePicker, {
        projectId: "proj-1",
        papersEnabled: false,
        sources: [oneTableCollection, legacyConfirmedPackage],
        sourcesLoading: false,
        loadedVersionIds: ["v-one-col"],
        datasetResources: {},
        papers: [],
        papersLoading: false,
        loadedPaperFileIds: [],
        canAsk: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onSelectDatasetResource: () => undefined,
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
      }),
    );
    expect(brokenSingleCollectionHtml).toContain('data-collection-tables="v-one-col"');
    expect(brokenSingleCollectionHtml).toContain("Select a table from this collection before asking");
    expect(brokenSingleCollectionHtml).toContain("sales");
    expect(brokenSingleCollectionHtml).toContain("Choose a single table (2)");

    // When properly selected, shows the selected resource badge on the row and aria-pressed="true"
    const selectedSingleCollectionHtml = renderToStaticMarkup(
      withQueryClient(ExploreSourcePicker, {
        projectId: "proj-1",
        papersEnabled: false,
        sources: [oneTableCollection],
        sourcesLoading: false,
        loadedVersionIds: ["v-one-col"],
        datasetResources: { "v-one-col": ["sales"] },
        papers: [],
        papersLoading: false,
        loadedPaperFileIds: [],
        canAsk: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onSelectDatasetResource: () => undefined,
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
      }),
    );
    expect(selectedSingleCollectionHtml).toContain('data-collection-tables="v-one-col"');
    expect(selectedSingleCollectionHtml).not.toContain("Select a table from this collection before asking");
    expect(selectedSingleCollectionHtml).toContain("sales");

    // Compact Sources popover body matches compact header/search/tabs, dense review row, selected count, Done, no checkboxes
    const compactSourcesHtml = renderToStaticMarkup(
      withQueryClient(ExploreSourcesPanelBody, {
        open: true,
        onClose: () => undefined,
        scrollClassName: "overflow-y-auto",
        projectId: "proj-1",
        papersEnabled: true,
        loadedTableCount: 1,
        loadedPaperCount: 0,
        sources: [oneTableCollection],
        sourcesLoading: false,
        loadedVersionIds: ["v-one-col"],
        datasetResources: { "v-one-col": ["sales"] },
        defaultTab: "documents",
        papers: [],
        papersLoading: false,
        loadedPaperFileIds: [],
        projectDocuments: [
          {
            id: "doc-1",
            project_id: "proj-1",
            filename: "C05 Wine Codebook.txt",
            kind: "text",
            content_type: "text/plain",
            size_bytes: 512,
            sha256: "abc",
            created_by_user_id: "u-1",
            created_at: "2026-12-11T10:00:00Z",
            classification: {
              project_file_id: "doc-1",
              sha256: "abc",
              status: "suggested",
              suggestion: "other",
              confirmed_type: null,
              rationale: "Codebook table",
              input_scope: null,
              model: null,
              prompt_version: null,
              attempts: 1,
              error: null,
              confirmed_by: null,
              confirmed_at: null,
              updated_at: null,
              legacy_indexed: false,
            },
          },
        ],
        sourcesError: null,
        ingestJobs: [],
        canAsk: true,
        busyVersionId: null,
        busyPaperId: null,
        uploadingPaper: false,
        busy: false,
        onErrorAction: () => undefined,
        onRetryIngest: () => undefined,
        onDismissIngest: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onSelectDatasetResource: () => undefined,
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
        onSelectAllPapers: () => undefined,
        onReindexPaper: () => undefined,
        onRemovePaperFromIndex: () => undefined,
        onOpenPaper: () => undefined,
      }),
    );
    expect(compactSourcesHtml).toContain("Search sources…");
    expect(compactSourcesHtml).toContain("Datasets");
    expect(compactSourcesHtml).toContain("Documents");
    expect(compactSourcesHtml).toContain("1 selected");
    expect(compactSourcesHtml).toContain("Done");
    expect(compactSourcesHtml).not.toContain('role="checkbox"');
  });
});
