import { type ComponentType, createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createReportStepPoller,
  patchExploreStepInsightInDetail,
  upsertExploreStepInDetail,
} from "@/hooks/use-explore";
import type {
  ExploreReport,
  ExploreReportChartBlock,
  ExploreSessionDetail,
  ExploreStep,
} from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

import { describeStudioError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { ExploreChat } from "./explore-chat";
import { ExploreComposer } from "./explore-composer";
import { ExploreDetailPanel } from "./explore-detail-panel";
import { ExploreEntryView } from "./explore-entry-view";
import { buildExploreStarterPrompts, stepTitle } from "./explore-model";
import {
  columnNames,
  formatReportCountsLabel,
  getStepKind,
  hasOpenableReport,
  insightTargetKey,
  isInsightUnavailableError,
  isRouteUnavailableError,
  normalizeChartToFormulator,
  parseReportMarkdown,
  planReportChartBlock,
  reportChartBlockToStep,
  reportHeading,
  summarizeReportBlocks,
  withoutRepeatedOpening,
} from "./explore-report";
import { ExploreReportView } from "./explore-report-view";
import { StepResult } from "./step-result";

function withQueryClient<P extends object>(type: ComponentType<P>, props: P) {
  return createElement(QueryClientProvider, { client: new QueryClient() }, createElement(type, props));
}

function makeReportBlockChart(overrides: Partial<ExploreReportChartBlock> = {}): ExploreReportChartBlock {
  return {
    type: "chart",
    chart_id: "chart-1",
    title: "Target distribution",
    chart: {
      $schema: "https://vega.github.io/schema/vega-lite/v5.json",
      mark: "bar",
      encoding: {
        x: { field: "outcome", type: "nominal" },
        y: { field: "share", type: "quantitative" },
      },
    },
    rows: [
      { outcome: "Did not subscribe", share: 88.3 },
      { outcome: "Subscribed", share: 11.7 },
    ],
    row_count: 2,
    columns: ["outcome", "share"],
    code: "df.groupby('y').size()",
    insight: {
      title: "Only 5,289 of 45,211 records are subscriptions (11.7%).",
      takeaways: ["Did not subscribe accounts for 88.3% of all rows."],
    },
    ...overrides,
  };
}

function makeReportStep(overrides: Partial<ExploreStep> = {}): ExploreStep {
  const report: ExploreReport = {
    title: "Bank Marketing EDA Dashboard",
    summary: "The dashboard uses all **45,211** rows from the dataset.",
    blocks: [
      {
        type: "markdown",
        text: "## Key takeaways\n- Subscription rate averages **11.7%** across all contacts.\n- Students convert at **28.7%**.",
      },
      makeReportBlockChart(),
      makeReportBlockChart({
        chart_id: "chart-2",
        title: "Subscription by job",
        chart: {
          mark: { type: "bar" },
          encoding: {
            y: { field: "job", type: "nominal" },
            x: { field: "rate", type: "quantitative" },
          },
        },
        rows: [
          { job: "student", rate: 28.7 },
          { job: "retired", rate: 22.8 },
        ],
        columns: ["job", "rate"],
        insight: null,
      }),
      {
        type: "table",
        title: "Top segments",
        rows: [
          { job: "student", count: 938, rate: 0.287 },
          { job: "retired", count: 2264, rate: 0.228 },
        ],
        row_count: 12,
        columns: ["job", "count", "rate"],
      },
    ],
  };

  return {
    id: "rep-1",
    session_id: "sess-1",
    parent_step_id: null,
    kind: "report",
    question: "Give me an overview of this dataset",
    status: "ok",
    message: null,
    code: null,
    rows: [],
    row_count: null,
    columns: [],
    chart: null,
    refined_goal: null,
    df_version: "0.7.0",
    duration_ms: 48_000,
    progress: [
      { at: "2026-12-09T10:00:01Z", type: "explore", label: "Exploring the age column" },
      { at: "2026-12-09T10:00:05Z", type: "chart", label: "Chart: subscription rate by job" },
      { at: "2026-12-09T10:00:12Z", type: "report", label: "Writing final report" },
    ],
    report,
    created_at: "2026-12-09T10:00:00Z",
    created_by: "u-1",
    ...overrides,
  };
}

describe("report polling and cancel state transitions", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("polls every 1.5 s while running, pauses when tab is hidden, resumes immediately on focus, and stops on settled", async () => {
    vi.useFakeTimers();
    let hidden = false;
    const seenStatuses: string[] = [];
    const settledSteps: ExploreStep[] = [];

    const running1 = makeReportStep({
      status: "running",
      report: null,
      progress: [{ at: "t1", type: "explore", label: "Exploring age" }],
    });
    const running2 = makeReportStep({
      status: "running",
      report: null,
      progress: [
        { at: "t1", type: "explore", label: "Exploring age" },
        { at: "t2", type: "chart", label: "Chart: rate by job" },
      ],
    });
    const finished = makeReportStep({ status: "ok" });

    const responses = [running1, running2, finished];
    const fetchStep = vi.fn(async () => responses.shift() ?? finished);

    const poller = createReportStepPoller({
      fetchStep,
      intervalMs: 1500,
      isHidden: () => hidden,
      onStep: (step) => seenStatuses.push(`${step.status}:${step.progress?.length ?? 0}`),
      onSettled: (step) => settledSteps.push(step),
    });

    poller.start();
    expect(fetchStep).not.toHaveBeenCalled();

    // First poll at 1.5 s
    await vi.advanceTimersByTimeAsync(1500);
    expect(fetchStep).toHaveBeenCalledTimes(1);
    expect(seenStatuses).toEqual(["running:1"]);

    // Tab becomes hidden -> pauses polling; advancing time triggers no fetches
    hidden = true;
    poller.pause();
    await vi.advanceTimersByTimeAsync(6000);
    expect(fetchStep).toHaveBeenCalledTimes(1);

    // Tab regains visibility/focus -> resumes and polls immediately
    hidden = false;
    poller.resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchStep).toHaveBeenCalledTimes(2);
    expect(seenStatuses).toEqual(["running:1", "running:2"]);

    // Next poll at +1.5 s returns terminal status "ok" and stops polling
    await vi.advanceTimersByTimeAsync(1500);
    expect(fetchStep).toHaveBeenCalledTimes(3);
    expect(settledSteps).toHaveLength(1);
    expect(poller.isActive()).toBe(false);

    // No further polls after settled
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchStep).toHaveBeenCalledTimes(3);
  });

  it("stops polling immediately on cancelled status with partial charts preserved and on unmount/404", async () => {
    vi.useFakeTimers();

    const cancelledPartial = makeReportStep({
      status: "cancelled",
      report: {
        title: "Partial Bank Overview",
        summary: "Stopped after 1 chart.",
        blocks: [makeReportBlockChart()],
      },
    });
    const settled: ExploreStep[] = [];
    const fetchCancel = vi.fn(async () => cancelledPartial);

    const poller = createReportStepPoller({
      fetchStep: fetchCancel,
      intervalMs: 1500,
      onStep: () => undefined,
      onSettled: (step) => settled.push(step),
    });
    poller.start();
    poller.pollNow();
    await vi.advanceTimersByTimeAsync(0);

    expect(settled).toHaveLength(1);
    expect(settled[0].status).toBe("cancelled");
    expect(settled[0].report?.blocks).toHaveLength(1);
    expect(poller.isActive()).toBe(false);

    // Defensive 404 stops polling and calls onRouteUnavailable
    const onUnavailable = vi.fn();
    const fetch404 = vi.fn(async () => {
      throw new ApiError(404, "NOT_FOUND", "Not found");
    });
    const poller404 = createReportStepPoller({
      fetchStep: fetch404,
      intervalMs: 1500,
      onStep: () => undefined,
      onRouteUnavailable: onUnavailable,
    });
    poller404.start();
    await vi.advanceTimersByTimeAsync(1500);
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    expect(poller404.isActive()).toBe(false);

    // Unmount stop cancels timers cleanly
    const fetchNever = vi.fn(async () => cancelledPartial);
    const pollerStop = createReportStepPoller({
      fetchStep: fetchNever,
      intervalMs: 1500,
      onStep: () => undefined,
    });
    pollerStop.start();
    pollerStop.stop();
    await vi.advanceTimersByTimeAsync(4500);
    expect(fetchNever).not.toHaveBeenCalled();
  });

  it("upserts polled steps and patches stored insights on both answer steps and report chart blocks", () => {
    const baseDetail: ExploreSessionDetail = {
      session: {
        id: "sess-1",
        title: "Session 1",
        created_at: "2026-12-09T10:00:00Z",
        created_by: "u-1",
        last_activity_at: null,
        dataset_version_ids: ["v-1"],
        step_count: 1,
      },
      steps: [makeReportStep({ status: "running", report: null })],
    };

    const completed = makeReportStep({ status: "ok" });
    const afterUpsert = upsertExploreStepInDetail(baseDetail, completed);
    expect(afterUpsert?.steps).toHaveLength(1);
    expect(afterUpsert?.steps[0].status).toBe("ok");

    const afterPatch = patchExploreStepInsightInDetail(
      afterUpsert,
      "rep-1",
      { title: "Students lead conversion at 28.7%.", takeaways: ["Retired follows at 22.8%."] },
      "chart-2",
    );
    const patchedChart2 = afterPatch?.steps[0].report?.blocks.find(
      (b): b is ExploreReportChartBlock => b.type === "chart" && b.chart_id === "chart-2",
    );
    expect(patchedChart2?.insight?.title).toBe("Students lead conversion at 28.7%.");
  });
});

describe("Vega-Lite normalization, starter prompts, and defensive helpers", () => {
  it("normalizes vertical, horizontal, and layered Vega-Lite specs into plannable charts and synthetic Result steps", () => {
    const horizontalBlock = makeReportBlockChart({
      chart_id: "chart-h",
      title: "Subscription by job",
      chart: {
        mark: "bar",
        encoding: {
          y: { field: "job", type: "nominal" },
          x: { field: "rate", type: "quantitative" },
        },
      },
      rows: [
        { job: "student", rate: 28.7 },
        { job: "retired", rate: 22.8 },
      ],
      columns: ["job", "rate"],
    });

    const normalized = normalizeChartToFormulator(horizontalBlock.chart, horizontalBlock.columns, horizontalBlock.rows);
    expect(normalized?.chart_type).toBe("Bar Chart");
    expect(normalized?.encodings?.x).toEqual({ field: "job", type: "nominal" });
    expect(normalized?.encodings?.y).toEqual({ field: "rate", type: "quantitative" });

    const plan = planReportChartBlock(horizontalBlock);
    expect(plan).not.toBeNull();
    expect(plan?.kind).toBe("bar");
    expect(plan?.xKey).toBe("job");
    expect(plan?.yKey).toBe("rate");

    // Layered Vega-Lite spec with embedded data.values
    const layered = normalizeChartToFormulator(
      {
        title: { text: "Layered trend" },
        data: {
          values: [
            { month: "Jan", total: 10 },
            { month: "Feb", total: 22 },
          ],
        },
        layer: [
          { mark: { type: "line" }, encoding: { x: { field: "month" }, y: { field: "total" } } },
          { mark: "text", encoding: { text: { field: "total" } } },
        ],
      },
      [],
      [],
    );
    expect(layered?.chart_type).toBe("Line Chart");
    expect(layered?.config?.title).toBe("Layered trend");

    const step = makeReportStep();
    const synthetic = reportChartBlockToStep(step, horizontalBlock);
    expect(synthetic.id).toBe("rep-1::chart-h");
    expect(synthetic.kind).toBe("answer");
    expect(synthetic.columns).toEqual(["job", "rate"]);
    expect(synthetic.code).toBe(horizontalBlock.code);

    expect(getStepKind({ kind: undefined })).toBe("answer");
    expect(getStepKind({ kind: "report" })).toBe("report");
    expect(stepTitle(step)).toBe("Bank Marketing EDA Dashboard");
    expect(hasOpenableReport(step)).toBe(true);
    expect(formatReportCountsLabel(summarizeReportBlocks(step.report))).toBe("2 charts · 1 table");
    expect(parseReportMarkdown("## Heading\nParagraph text\n- Item 1\n- Item 2").map((s) => s.kind)).toEqual([
      "heading",
      "paragraph",
      "list",
    ]);
    expect(isRouteUnavailableError(new ApiError(404, "NOT_FOUND", "missing"))).toBe(true);
    expect(isInsightUnavailableError(new ApiError(422, "INSIGHT_UNAVAILABLE", "no vision"))).toBe(true);
  });

  it("includes report starter prompts by default and omits them when reports are unavailable", () => {
    const withReports = buildExploreStarterPrompts([{ datasetName: "Bank", columns: ["job", "balance"] }]);
    expect(withReports.some((p) => p.mode === "report" && p.text === "Give me an overview of this dataset")).toBe(true);
    expect(withReports.filter((p) => p.mode === "report").length).toBe(2);

    const withoutReports = buildExploreStarterPrompts([{ datasetName: "Bank", columns: ["job", "balance"] }], {
      includeReports: false,
    });
    expect(withoutReports.every((p) => p.mode === "answer")).toBe(true);
  });

  it("maps 409 REPORT_RUNNING and EXPLORER_BUSY into clear inline error alerts", () => {
    const running = describeStudioError(
      new ApiError(409, "REPORT_RUNNING", "Another report is already running for this session."),
      { phase: "ask", projectId: "p-1" },
    );
    expect(running.code).toBe("REPORT_RUNNING");
    expect(running.title).toBe("A report is already running");
    expect(running.message).toBe("Another report is already running for this session.");

    const busy = describeStudioError(new ApiError(409, "EXPLORER_BUSY", "Explorer service is busy."), {
      phase: "ask",
      projectId: "p-1",
    });
    expect(busy.code).toBe("EXPLORER_BUSY");
    expect(busy.title).toBe("Explorer is busy");
    expect(busy.actions.some((a) => a.label === "Try again")).toBe(true);
  });
});

describe("report & insight UI rendering", () => {
  it("renders running report progress steps with WorkingNode, cancelled report with partial charts, and finished report card in chat", () => {
    const running = makeReportStep({
      id: "rep-run",
      status: "running",
      report: null,
      progress: [
        { at: "t1", type: "explore", label: "Exploring the age column" },
        { at: "t2", type: "chart", label: "Chart: subscription rate by job" },
        { at: "t3", type: "report", label: "Synthesizing report narrative" },
      ],
    });
    const cancelled = makeReportStep({
      id: "rep-cancel",
      status: "cancelled",
      report: {
        title: "Partial EDA",
        summary: "Stopped midway with 1 chart.",
        blocks: [makeReportBlockChart()],
      },
    });
    const finished = makeReportStep({ id: "rep-done", status: "ok" });

    const html = renderToStaticMarkup(
      withQueryClient(ExploreChat, {
        projectId: "proj-1",
        steps: [running, cancelled, finished],
        stepsLoading: false,
        openedStepId: null,
        openedReportStepId: "rep-done",
        panelOpen: true,
        pending: null,
        canAsk: true,
        askDisabled: false,
        hasBrokenSource: false,
        onOpenStep: () => undefined,
        onOpenReport: () => undefined,
        onAskAboutStep: () => undefined,
        onRetryStep: () => undefined,
        onEditStep: () => undefined,
        composer: createElement("div"),
      }),
    );

    // Running report
    expect(html).toContain("Running 3 steps");
    expect(html).toContain("Exploring the age column");
    expect(html).toContain("Chart: subscription rate by job");
    expect(html).toContain("Synthesizing report narrative");
    expect(html).toContain("ds-working");

    // Cancelled report with partial chart
    expect(html).toContain("Stopped");
    expect(html).toContain("Partial EDA");
    expect(html).toContain("Partial · 1 chart");

    // Finished report
    expect(html).toContain("Made a report");
    expect(html).toContain("Bank Marketing EDA Dashboard");
    expect(html).toContain("2 charts · 1 table");
    expect(html).toContain("Opened");
    expect(html).toContain("Open report Q");
    expect(html).not.toContain("Preview report artifact:");
  });

  it("renders Report tab blocks in order with stored insights, Explain button, 422 quiet note, and formatted tables", () => {
    const step = makeReportStep();
    const html = renderToStaticMarkup(
      createElement(ExploreReportView, {
        step,
        stepNumber: "Q1",
        loadingInsightKeys: new Set<string>(),
        unavailableInsightKeys: new Set<string>(),
        insightAvailable: true,
        canExplain: true,
        onInspectChart: () => undefined,
        onExplainChart: () => undefined,
      }),
    );

    expect(html).toContain("Bank Marketing EDA Dashboard");
    expect(html).toContain("Key takeaways");
    expect(html).toContain("1. Target distribution");
    expect(html).toContain("Insight:");
    expect(html).toContain("Only");
    expect(html).toContain("2. Subscription by job");
    expect(html).toContain("Explain this chart");
    expect(html).toContain("Top segments");
    expect(html).toContain("28.7%");
    expect(html).toContain("Showing 2 of 12 rows");

    // 422 INSIGHT_UNAVAILABLE shows a quiet note, never an error card
    const unavailableHtml = renderToStaticMarkup(
      createElement(ExploreReportView, {
        step,
        stepNumber: "Q1",
        loadingInsightKeys: new Set<string>(),
        unavailableInsightKeys: new Set<string>([insightTargetKey("rep-1", "chart-2")]),
        insightAvailable: true,
        canExplain: true,
        onInspectChart: () => undefined,
        onExplainChart: () => undefined,
      }),
    );
    expect(unavailableHtml).toContain("Chart insight is not available for this chart.");
    expect(unavailableHtml).not.toContain("Explain this chart");
    expect(unavailableHtml).not.toContain('role="alert"');
  });

  it("renders Answer step stored insight, Explain button, and 422 quiet note in StepResult, plus Report tab in ExploreDetailPanel", () => {
    const answerWithInsight: ExploreStep = {
      id: "ans-1",
      session_id: "sess-1",
      parent_step_id: null,
      kind: "answer",
      question: "Subscription by job",
      status: "ok",
      message: null,
      code: "df.groupby('job')['y'].mean()",
      rows: [
        { job: "student", rate: 28.7 },
        { job: "retired", rate: 22.8 },
      ],
      row_count: 2,
      columns: ["job", "rate"],
      chart: { chart_type: "Bar Chart", encodings: { x: "job", y: "rate" }, config: {} },
      refined_goal: null,
      df_version: "0.7.0",
      insight: {
        title: "Students have the highest subscription rate at 28.7%.",
        takeaways: ["Retired is second at 22.8%."],
      },
      created_at: "2026-12-09T10:00:00Z",
      created_by: "u-1",
    };

    const withInsightHtml = renderToStaticMarkup(
      createElement(StepResult, {
        step: answerWithInsight,
        stepNumber: "Q1",
        parentNumber: null,
        canWrite: true,
        onExplainChart: () => undefined,
      }),
    );
    expect(withInsightHtml).toContain("Insight:");
    expect(withInsightHtml).toContain("Students have the highest subscription rate");

    const withoutInsightHtml = renderToStaticMarkup(
      createElement(StepResult, {
        step: { ...answerWithInsight, insight: null },
        stepNumber: "Q1",
        parentNumber: null,
        canWrite: true,
        onExplainChart: () => undefined,
      }),
    );
    expect(withoutInsightHtml).toContain("Explain this chart");

    const quiet422Html = renderToStaticMarkup(
      createElement(StepResult, {
        step: { ...answerWithInsight, insight: null },
        stepNumber: "Q1",
        parentNumber: null,
        canWrite: true,
        insightUnavailable: true,
        onExplainChart: () => undefined,
      }),
    );
    expect(quiet422Html).toContain("Chart insight is not available for this chart.");
    expect(quiet422Html).not.toContain('role="alert"');

    // Detail panel shows Report tab when available and hides it defensively when unavailable
    const panelWithReport = renderToStaticMarkup(
      createElement(ExploreDetailPanel, {
        projectId: "proj-1",
        activeTab: "report",
        onTabChange: () => undefined,
        onClose: () => undefined,
        step: null,
        chainItem: null,
        reportStep: makeReportStep(),
        reportAvailable: true,
        schemaColumns: [],
        sessionData: { status: "ready", tables: [] },
        sessionDataLoading: false,
        sessionDataError: null,
        selectedDataVersionId: null,
        onSelectDataVersionId: () => undefined,
        sources: [],
        sourcesByVersion: new Map(),
        sourcesLoading: false,
        sourcesError: null,
        loadedVersionIds: [],
        columnsByVersion: new Map(),
        canAsk: true,
        canUploadFiles: false,
        onErrorAction: () => undefined,
        onAskQuestion: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
      }),
    );
    expect(panelWithReport).toContain("Report");
    expect(panelWithReport).toContain("Bank Marketing EDA Dashboard");
  });

  it("keeps report starter prompts while the composer uses a single Ask action", () => {
    const withToggle = renderToStaticMarkup(
      createElement(ExploreComposer, {
        contextLabel: "Bank · whole table",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: null,
        error: null,
        workspaceModeSelector: createElement("span", { "data-testid": "workspace-mode" }, "Data / Papers"),
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(withToggle).not.toContain('aria-label="Response mode"');
    expect(withToggle).toContain('aria-label="Ask"');
    expect(withToggle).toContain('data-testid="workspace-mode"');

    const hiddenToggle = renderToStaticMarkup(
      createElement(ExploreComposer, {
        contextLabel: "Bank · whole table",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: null,
        error: null,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(hiddenToggle).not.toContain('aria-label="Response mode"');
    expect(hiddenToggle).toContain('aria-label="Ask"');

    const entryHtml = renderToStaticMarkup(
      createElement(ExploreEntryView, {
        projectId: "proj-1",
        sources: [],
        sourcesLoading: false,
        sourcesError: null,
        loadedVersionIds: ["v-1"],
        turns: [],
        starterPrompts: buildExploreStarterPrompts([{ datasetName: "Bank", columns: ["age", "balance"] }]),
        canAsk: true,
        onErrorAction: () => undefined,
        onShowDatasets: () => undefined,
        onCompareDatasets: () => undefined,
        onWhatCanIAsk: () => undefined,
        onAskStarter: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        composer: createElement("div"),
      }),
    );
    expect(entryHtml).toContain("Give me an overview of this dataset");
    expect(entryHtml).toContain("Report");
  });
});

describe("report opening", () => {
  const summary = "Times were **similar**.";
  const text = `# Reaction time across **offices**\n\n${summary}\n\n| Office |\n`;
  const report = { title: "Write a report", blocks: [{ type: "markdown" as const, text }] };

  it("is titled by its own heading, not by the request", () => {
    expect(reportHeading(report, "write a report")).toBe("Reaction time across offices");
    expect(reportHeading({ ...report, title: "Offices" }, "write a report")).toBe("Offices");
    expect(reportHeading({ ...report, blocks: [] }, "write a report")).toBe("Write a report");
  });

  it("does not repeat the heading and the summary", () => {
    expect(withoutRepeatedOpening(text, "Reaction time across offices", summary)).toBe("| Office |\n");
    expect(withoutRepeatedOpening(text, "Offices", "Other")).toBe(text);
  });

  it("reads the readable column names", () => {
    expect(columnNames({ field_display_names: { ms: "Time (ms)", x: 1 } })).toEqual({ ms: "Time (ms)" });
    expect(columnNames("goal")).toBeUndefined();
  });
});
