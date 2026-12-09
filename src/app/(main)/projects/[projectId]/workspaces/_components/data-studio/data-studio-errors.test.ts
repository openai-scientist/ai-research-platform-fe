import { type ComponentType, createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { matchWorkspaceDatasetVersion } from "@/hooks/use-data-studio";
import type { DataStep } from "@/lib/api/services/fetch-data-threads";
import type { DatasetItem, DatasetVersionItem } from "@/lib/api/services/fetch-datasets";
import { ApiError } from "@/types/api";

import { describeStudioError } from "./data-studio-errors";
import { PhaseChipPopover } from "./phase-chip-popover";
import { StepResult } from "./step-result";
import { StudioComposer } from "./studio-composer";
import { mergeTimelineWithExplore, type SystemJobItem } from "./timeline-reducer";
import { ChoosePhase } from "./workflow/phase-0-choose";
import { deriveAllPhaseStatuses } from "./workflow/phase-status";
import { WorkspaceTimeline } from "./workspace-timeline";

/** Renders a component under a fresh QueryClient (the timeline reads project members for user avatars). */
function withQueryClient<P extends object>(type: ComponentType<P>, props: P) {
  return createElement(QueryClientProvider, { client: new QueryClient() }, createElement(type, props));
}

describe("describeStudioError", () => {
  it("preserves 409 DATASET_FILE_MISSING message and links Upload again to the dataset", () => {
    const backendMessage = "The file of this dataset version is no longer in storage; upload it again.";
    const err = new ApiError(409, "DATASET_FILE_MISSING", backendMessage);
    const result = describeStudioError(err, {
      phase: "checks",
      projectId: "proj-1",
      datasetId: "ds-9",
    });
    expect(result.code).toBe("DATASET_FILE_MISSING");
    expect(result.message).toBe(backendMessage);
    expect(result.actions).toEqual([
      { kind: "upload_dataset", label: "Upload again", href: "/projects/proj-1/datasets/ds-9" },
      { kind: "choose_data", label: "Choose another version" },
    ]);
  });

  it("handles 422 PLATFORM_STORAGE_REQUIRED, 409 PARENT_UNREADABLE, and 409 NOT_SEALED", () => {
    const storage = describeStudioError(
      new ApiError(422, "PLATFORM_STORAGE_REQUIRED", "Only a version stored on the platform"),
      { phase: "checks", projectId: "p1", datasetId: "d1" },
    );
    expect(storage.message).toBe("Only a version stored on the platform");
    expect(storage.actions[0]).toEqual({
      kind: "upload_dataset",
      label: "Upload to platform",
      href: "/projects/p1/datasets/d1",
    });

    const parent = describeStudioError(
      new ApiError(409, "PARENT_UNREADABLE", "Parent revision table could not be read"),
      { phase: "checks", projectId: "p1", datasetId: "d1" },
    );
    expect(parent.message).toBe("Parent revision table could not be read");
    expect(parent.actions.map((a) => a.kind)).toEqual(["choose_data", "upload_dataset"]);

    const notSealed = describeStudioError(new ApiError(409, "NOT_SEALED", "Decide a seal before reading the outcome"), {
      phase: "ask",
      projectId: "p1",
    });
    expect(notSealed.actions).toEqual([{ kind: "open_seal", label: "Decide seal" }]);
  });

  it("handles 409 DATA_REFUSED, 409 PARENT_NOT_ANSWERED, and 503 FORMULATOR_OFF", () => {
    const refusedUnsealed = describeStudioError(new ApiError(409, "DATA_REFUSED", "the outcome is not declared"), {
      phase: "ask",
      projectId: "p1",
      checked: true,
      sealed: false,
    });
    expect(refusedUnsealed.message).toBe("the outcome is not declared");
    expect(refusedUnsealed.actions.map((a) => a.kind)).toEqual(["open_seal", "choose_data"]);

    const parentErr = describeStudioError(
      new ApiError(409, "PARENT_NOT_ANSWERED", "A follow-up needs a parent step that was answered"),
      { phase: "ask", projectId: "p1" },
    );
    expect(parentErr.actions).toEqual([{ kind: "clear_parent", label: "Ask about workspace table" }]);

    const off = describeStudioError(
      new ApiError(503, "FORMULATOR_OFF", "Data Formulator has no model on this server."),
      { phase: "ask", projectId: "p1" },
    );
    expect(off.code).toBe("FORMULATOR_OFF");
    expect(off.message).toBe("Data Formulator has no model on this server.");
    expect(off.actions).toEqual([{ kind: "retry", label: "Check again" }]);
  });

  it("handles data agent chat error codes inline with backend message", () => {
    const unavailable = describeStudioError(
      new ApiError(503, "AGENT_UNAVAILABLE", "The agent model is not configured"),
      { phase: "agent", projectId: "p1" },
    );
    expect(unavailable.code).toBe("AGENT_UNAVAILABLE");
    expect(unavailable.title).toBe("No agent model configured");
    expect(unavailable.message).toBe("The agent model is not configured");

    const prediction = describeStudioError(
      new ApiError(422, "PREDICTION_REQUIRED", "State a prediction before approving: c1"),
      { phase: "agent", projectId: "p1" },
    );
    expect(prediction.code).toBe("PREDICTION_REQUIRED");
    expect(prediction.title).toBe("Prediction required");
  });

  it("handles schema preview 404/409/422 errors and 409 OUTCOME_REQUIRED", () => {
    const missingSchema = describeStudioError(
      new ApiError(409, "DATASET_FILE_MISSING", "The file of this version is missing."),
      { phase: "schema", projectId: "p1", datasetId: "d1" },
    );
    expect(missingSchema.actions[0]).toEqual({
      kind: "upload_dataset",
      label: "Upload it again",
      href: "/projects/p1/datasets/d1",
    });

    const notFound = describeStudioError(new ApiError(404, "NOT_FOUND", "Dataset version not found"), {
      phase: "schema",
      projectId: "p1",
      datasetId: "d1",
    });
    expect(notFound.code).toBe("NOT_FOUND");
    expect(notFound.actions).toEqual([{ kind: "choose_data", label: "Choose another dataset" }]);

    const outcomeRequired = describeStudioError(
      new ApiError(
        409,
        "OUTCOME_REQUIRED",
        "Choose the outcome column before sealing: the seal keeps part of its rows apart.",
      ),
      { phase: "seal", projectId: "p1" },
    );
    expect(outcomeRequired.code).toBe("OUTCOME_REQUIRED");
    expect(outcomeRequired.message).toContain("Choose the outcome column before sealing");
  });
});

describe("matchWorkspaceDatasetVersion", () => {
  const version = (id: string, num: number): DatasetVersionItem => ({
    id,
    dataset_id: "ds-1",
    version_number: num,
    original_filename: `v${num}.csv`,
    size_bytes: 100,
    sha256: "a".repeat(64),
    row_count: 50,
    column_names: ["x", "y"],
    created_by_user_id: "u1",
    created_at: "2026-01-01T00:00:00Z",
    source_type: "upload",
    source: null,
  });

  const dataset: Pick<DatasetItem, "id" | "name" | "latest_version"> = {
    id: "ds-1",
    name: "Bank Marketing",
    latest_version: version("ver-2", 2),
  };

  it("matches latest version directly or falls back to older version list", () => {
    expect(matchWorkspaceDatasetVersion([dataset], new Map(), "ver-2")).toEqual({
      datasetId: "ds-1",
      datasetName: "Bank Marketing",
      versionNumber: 2,
      filename: "v2.csv",
      sourceType: "upload",
    });
    expect(matchWorkspaceDatasetVersion([dataset], new Map([["ds-1", [version("ver-1", 1)]]]), "ver-1")).toEqual({
      datasetId: "ds-1",
      datasetName: "Bank Marketing",
      versionNumber: 1,
      filename: "v1.csv",
      sourceType: "upload",
    });
    expect(matchWorkspaceDatasetVersion([dataset], new Map(), null)).toBeNull();
  });
});

describe("Data studio UI rendering", () => {
  it("renders WorkspaceTimeline with Start the data agent CTA when ready and empty, and interleaved Explore steps", () => {
    const startHtml = renderToStaticMarkup(
      withQueryClient(WorkspaceTimeline, {
        projectId: "proj-1",
        userId: "u1",
        studioPhase: "ready",
        items: [],
        streaming: null,
        turnStatus: "idle",
        activeActor: null,
        streamStatus: "live",
        selection: { kind: "phase", phase: "intake" },
        pendingExplore: null,
        canWrite: true,
        busyAgentAction: false,
        submittingCallId: null,
        allPhasesDone: false,
        hasAgentActivity: false,
        onStartAgent: () => undefined,
        onSelectPhaseCard: () => undefined,
        onSelectExploreStep: () => undefined,
        onRetryExploreStep: () => undefined,
        onAnswerAsk: () => undefined,
        onDecideApproval: () => undefined,
        composer: null,
      }),
    );
    expect(startHtml).toContain("Start the data agent");

    const baseStep = (id: string, status: "ok" | "error" = "ok", overrides: Partial<DataStep> = {}): DataStep => ({
      id,
      thread_id: "t1",
      parent_step_id: null,
      question: `Question ${id}`,
      status,
      message: status === "error" ? "Column foo does not exist" : null,
      code: "df.head()",
      rows: [{ a: "1", b: 12 }],
      row_count: 12,
      columns: ["a", "b"],
      chart: null,
      refined_goal: null,
      part: "exploration",
      rows_read: 800,
      with_outcome: true,
      label: "khám phá",
      df_version: "0.7.0",
      created_at: "2026-01-01T00:00:00Z",
      created_by: "u",
      ...overrides,
    });
    const merged = mergeTimelineWithExplore(
      [],
      [
        baseStep("s1", "ok"),
        baseStep("s2", "ok", { rows: [], rows_hidden: true, row_count: 178 }),
        baseStep("s3", "error"),
      ],
    );

    const html = renderToStaticMarkup(
      withQueryClient(WorkspaceTimeline, {
        projectId: "proj-1",
        userId: "u1",
        studioPhase: "ready",
        items: merged,
        streaming: { turnId: "t1", actor: "agent", text: "Checking columns…", createdAt: "2026-01-01T00:00:05Z" },
        turnStatus: "working",
        activeActor: "agent",
        streamStatus: "live",
        selection: { kind: "explore", stepId: "s1", threadId: "t1" },
        pendingExplore: { parentId: null, question: "Group by age" },
        canWrite: true,
        busyAgentAction: false,
        submittingCallId: null,
        allPhasesDone: false,
        hasAgentActivity: true,
        onStartAgent: () => undefined,
        onSelectPhaseCard: () => undefined,
        onSelectExploreStep: () => undefined,
        onRetryExploreStep: () => undefined,
        onEditExploreStep: () => undefined,
        onAnswerAsk: () => undefined,
        onDecideApproval: () => undefined,
        composer: null,
      }),
    );

    expect(html).toContain("Data agent");
    expect(html).toContain("Table · a, b");
    expect(html).toContain("12 rows × 2 cols");
    expect(html).toContain("178 rows · table hidden");
    expect(html).toContain("Column foo does not exist");
    expect(html).toContain("Retry");
    expect(html).toContain("Edit");
    expect(html).toContain("Checking columns…");
    expect(html).toContain("Reading the columns…");
  });

  it("renders StudioComposer with dual target switch, one blocked reason, or context chip + inline error alert", () => {
    const blockedHtml = renderToStaticMarkup(
      createElement(StudioComposer, {
        target: "agent",
        onTargetChange: () => undefined,
        datasetLabel: "UCI Wine",
        selectedStepTitle: null,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: { text: "Add data first.", tone: "muted" },
        error: null,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(blockedHtml).toContain("Data agent");
    expect(blockedHtml).toContain("Explore");
    expect(blockedHtml.match(/Add data first\./g)).toHaveLength(1);

    const err = describeStudioError(
      new ApiError(503, "FORMULATOR_OFF", "Data Formulator is not available on this server."),
      { phase: "ask", projectId: "p1" },
    );
    const errorHtml = renderToStaticMarkup(
      createElement(StudioComposer, {
        target: "explore",
        onTargetChange: () => undefined,
        datasetLabel: "UCI Wine",
        selectedStepTitle: "Wines per class",
        selectedStepNumber: "Q1",
        followUps: ["Sort this from high to low"],
        showFollowUps: true,
        onHideFollowUps: () => undefined,
        running: false,
        reason: null,
        error: err,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(errorHtml).toContain("FORMULATOR_OFF");
    expect(errorHtml).toContain("Data Formulator is not available on this server.");
    expect(errorHtml).toContain("Check again");
  });

  it("renders StepResult rows_hidden notice and follow-up suggestions in place of the table", () => {
    const hiddenStep: DataStep = {
      id: "s-hidden",
      thread_id: "t1",
      parent_step_id: null,
      question: "Show the whole dataset",
      status: "ok",
      message: "This answer is the table itself; ask for a summary, a grouping or a chart.",
      code: "df",
      rows: [],
      rows_hidden: true,
      row_count: 178,
      columns: ["class", "alcohol"],
      chart: null,
      refined_goal: null,
      part: "all",
      rows_read: 178,
      with_outcome: false,
      label: null,
      df_version: "0.7.0",
      created_at: "2026-01-01",
      created_by: "u",
    };

    const html = renderToStaticMarkup(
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

    expect(html).toContain("178 rows · table hidden");
    expect(html).toContain("This answer is the table itself; ask for a summary, a grouping or a chart.");
    expect(html).toContain("Summarise each column");
    expect(html).toContain("Group by class");
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Explanation");
  });

  it("renders StepResult explanation and encoding shelf, disabling shelf when rows_hidden has backend chart data", () => {
    const chartStep: DataStep = {
      id: "s-chart",
      thread_id: "t1",
      parent_step_id: null,
      question: "Average alcohol by class",
      status: "ok",
      message: null,
      code: "df.groupby('class')['alcohol'].mean()",
      rows: [
        { class: "1", alcohol: 13.7 },
        { class: "2", alcohol: 12.2 },
      ],
      row_count: 2,
      columns: ["class", "alcohol"],
      chart: { chart_type: "Bar Chart", encodings: { x: "class", y: "alcohol" }, config: {} },
      explanation: "Class 1 has the highest average alcohol content at 13.7.",
      refined_goal: null,
      part: "all",
      rows_read: 178,
      with_outcome: false,
      label: null,
      df_version: "0.7.0",
      created_at: "2026-01-01",
      created_by: "u",
    };

    const html = renderToStaticMarkup(
      createElement(StepResult, {
        step: chartStep,
        stepNumber: "Q1",
        parentNumber: null,
        tabs: null,
        schemaColumns: [
          { name: "class", type: "text" },
          { name: "alcohol", type: "number" },
        ],
      }),
    );

    expect(html).toContain("Explanation");
    expect(html).toContain("Class 1 has the highest average alcohol content at 13.7.");
    expect(html).toContain("Chart encoding controls");
    expect(html).toContain("Area");
    expect(html).toContain("Scatter");
    expect(html).toContain("PNG");

    const hiddenChartHtml = renderToStaticMarkup(
      createElement(StepResult, {
        step: {
          ...chartStep,
          id: "s-hidden-chart",
          rows: [],
          rows_hidden: true,
          chart: {
            chart_type: "Bar Chart",
            encodings: { x: "class", y: "alcohol" },
            data: [
              { class: "1", alcohol: 13.7 },
              { class: "2", alcohol: 12.2 },
            ],
          },
        },
        stepNumber: "Q2",
        parentNumber: null,
        tabs: null,
      }),
    );

    expect(hiddenChartHtml).toContain("Chart encoding controls");
    expect(hiddenChartHtml).toContain('aria-label="X axis column"');
    expect(hiddenChartHtml).toContain("disabled");
  });

  it("renders PhaseChipPopover with n/9 progress and 9 dots, SystemJobItem under Steward (not You), and ChoosePhase catalogue candidates", () => {
    const nineStates = deriveAllPhaseStatuses({
      phases: [
        {
          phase: 0,
          key: "choose",
          name: "Chọn dữ liệu",
          goal: "Choose dataset",
          state: "done",
          current: false,
          exit: [{ key: "data_version", text: "a data version is chosen", met: true }],
          data_version: "dv-1",
        },
        {
          phase: 1,
          key: "intake",
          name: "Tiếp nhận",
          goal: "Seal rows",
          state: "in_progress",
          current: true,
          exit: [{ key: "seal_decided", text: "the seal is decided", met: false }],
          sealed: false,
        },
      ],
      critique: null,
      critique_limitations: [],
      constraints: [],
      readiness: null,
      verification: null,
      label: null,
      coverage: null,
      clean_version: "cv-1",
    });

    const chipHtml = renderToStaticMarkup(
      createElement(PhaseChipPopover, {
        currentPhase: "intake",
        viewingPhase: "intake",
        states: nineStates,
        doneCount: 1,
        onSelectPhase: () => undefined,
      }),
    );
    expect(chipHtml).toContain("02");
    expect(chipHtml).toContain("Intake");
    expect(chipHtml).toContain("1/9");
    expect(chipHtml.match(/size-1\.5 rounded-full/g)).toHaveLength(9);

    const jobItem: SystemJobItem = {
      id: "job-rec-1",
      seq: 2,
      createdAt: "2026-12-09T10:00:00Z",
      actor: "steward",
      phase: "survey",
      kind: "system_job",
      jobId: "j-1",
      jobKind: "checks",
      status: "finished",
      label: "Checks finished",
      detail: "12 findings",
      artifactPhase: "survey",
    };

    const timelineHtml = renderToStaticMarkup(
      withQueryClient(WorkspaceTimeline, {
        projectId: "proj-1",
        userId: "u1",
        studioPhase: "ready",
        items: [jobItem],
        streaming: null,
        turnStatus: "idle",
        activeActor: null,
        streamStatus: "live",
        selection: { kind: "phase", phase: "intake" },
        pendingExplore: null,
        canWrite: true,
        busyAgentAction: false,
        submittingCallId: null,
        allPhasesDone: false,
        hasAgentActivity: false,
        onStartAgent: () => undefined,
        onSelectPhaseCard: () => undefined,
        onSelectExploreStep: () => undefined,
        onRetryExploreStep: () => undefined,
        onAnswerAsk: () => undefined,
        onDecideApproval: () => undefined,
        composer: null,
      }),
    );
    expect(timelineHtml).toContain("Steward");
    expect(timelineHtml).toContain("Checks finished");
    expect(timelineHtml).toContain("12 findings");
    expect(timelineHtml).not.toContain(">You<");

    const chooseHtml = renderToStaticMarkup(
      withQueryClient(ChoosePhase, {
        project: {
          id: "p1",
          name: "Study",
          description: null,
          status: "active",
          role: "owner",
          created_at: "2026-01-01",
          updated_at: "2026-01-01",
        } as never,
        workspace: { id: "w1", name: "testr2", kind: "data" } as never,
        canWrite: true,
        progress: {
          phases: [],
          critique: null,
          critique_limitations: [],
          constraints: [],
          readiness: null,
          verification: null,
          label: null,
          coverage: null,
          clean_version: null,
        },
        phaseItem: null,
        phaseState: nineStates[0],
        handoff: undefined,
        handoffLoading: false,
        datasetInfo: undefined,
        datasetInfoLoading: false,
        schema: undefined,
        schemaLoading: false,
        onSelectPhase: () => undefined,
        onOpenAddData: () => undefined,
        onOpenSeal: () => undefined,
        onRunChecks: async () => undefined,
        checkingJob: null,
        isChecking: false,
        chooseArtifacts: {
          searches: [
            {
              id: "s1",
              seq: 1,
              query: "credit-g",
              createdAt: "2026-12-09T10:00:00Z",
              candidates: [
                {
                  key: "openml:31",
                  name: "credit-g",
                  version: 1,
                  source: "openml",
                  rows: 1000,
                  columns: 21,
                  licence: "Public",
                  url: null,
                },
              ],
            },
          ],
          choices: [],
          hasPendingChoiceQuestion: true,
        },
        onAskAgent: () => undefined,
      }),
    );
    expect(chooseHtml).toContain("What do you want to study?");
    expect(chooseHtml).toContain("credit-g");
    expect(chooseHtml).toContain("OPENML · id 31");
    expect(chooseHtml).toContain("The data agent is waiting for your choice");
  });
});
