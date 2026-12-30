import { type ComponentType, createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { matchWorkspaceDatasetVersion } from "@/hooks/use-data-studio";
import type { DatasetItem, DatasetVersionItem } from "@/lib/api/services/fetch-datasets";
import { ApiError } from "@/types/api";

import { dataSteps, StudioSteps } from "../studio-steps";
import { describeStudioError } from "./data-studio-errors";
import { PhaseChipPopover } from "./phase-chip-popover";
import { StudioComposer } from "./studio-composer";
import type { ApprovalRequestItem, SystemJobItem } from "./timeline-reducer";
import { ChoosePhase } from "./workflow/phase-0-choose";
import { deriveAllPhaseStatuses } from "./workflow/phase-status";
import { WorkspaceTimeline } from "./workspace-timeline";

/** Renders a component under a fresh QueryClient (the timeline reads project members for user avatars). */
function withQueryClient<P extends object>(type: ComponentType<P>, props: P) {
  return createElement(
    QueryClientProvider,
    { client: new QueryClient() },
    createElement(TooltipProvider, null, createElement(type, props)),
  );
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
    expect(parentErr.actions).toEqual([{ kind: "clear_parent", label: "Ask about whole tables" }]);

    const sealedSeveral = describeStudioError(
      new ApiError(409, "SEALED_IN_SEVERAL", "Sealed in Workspace A, Workspace B"),
      { phase: "ask", projectId: "p1" },
    );
    expect(sealedSeveral.code).toBe("SEALED_IN_SEVERAL");
    expect(sealedSeveral.message).toBe("Sealed in Workspace A, Workspace B");
    expect(sealedSeveral.actions).toEqual([{ kind: "choose_data", label: "Choose another version" }]);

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

    const packageNotSupported = describeStudioError(
      new ApiError(409, "PACKAGE_NOT_SUPPORTED", "Opening a Workspace from a Data Package is not supported yet."),
      { phase: "checks", projectId: "p1", datasetId: "d1" },
    );
    expect(packageNotSupported.code).toBe("PACKAGE_NOT_SUPPORTED");
    expect(packageNotSupported.title).toBe("Data packages not supported yet");
    expect(packageNotSupported.message).toContain("not supported yet");
    expect(packageNotSupported.actions).toEqual([{ kind: "choose_data", label: "Choose another version" }]);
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
      previewVersionId: "ver-2",
      sourceType: "upload",
    });
    expect(matchWorkspaceDatasetVersion([dataset], new Map([["ds-1", [version("ver-1", 1)]]]), "ver-1")).toEqual({
      datasetId: "ds-1",
      datasetName: "Bank Marketing",
      versionNumber: 1,
      filename: "v1.csv",
      previewVersionId: "ver-1",
      sourceType: "upload",
    });
    expect(matchWorkspaceDatasetVersion([dataset], new Map(), null)).toBeNull();
  });
});

function renderComposer(
  composer: ReturnType<typeof createElement>,
  currentStep?: string,
  split = false,
  approvals: ApprovalRequestItem[] = [],
  gate = split,
) {
  return renderToStaticMarkup(
    withQueryClient(WorkspaceTimeline, {
      currentStep,
      agentLabel: currentStep ? "Question agent" : undefined,
      projectId: "p1",
      studioPhase: "ready",
      items: approvals,
      streaming: null,
      turnStatus: "idle",
      activeActor: null,
      streamStatus: "live",
      selection: null,
      canWrite: true,
      busyAgentAction: false,
      submittingCallId: null,
      allPhasesDone: false,
      hasAgentActivity: false,
      onStartAgent: () => undefined,
      onSelectPhaseCard: () => undefined,
      onAnswerAsk: () => undefined,
      onDecideApproval: () => undefined,
      composer,
      askComposer: split ? createElement("div", null, "Tutor input") : undefined,
      activeDecision: gate
        ? {
            id: "decision-a",
            kicker: "Action needed",
            question: "Confirm missing values?",
            options: [{ id: "keep", label: "Keep", onPick: () => undefined }],
          }
        : null,
    }),
  );
}

describe("Data studio UI rendering", () => {
  it("distinguishes the selected step from a pending decision in the workspace sidebar", () => {
    const steps = dataSteps(deriveAllPhaseStatuses(undefined));
    steps[0].status = "done";
    steps[1].status = "needs_you";
    const html = renderToStaticMarkup(
      createElement(StudioSteps, { foldable: true, steps, active: "survey", onSelect: () => undefined }),
    );
    expect(html).toContain("steps done");
    expect(html).toContain("Your turn");
    expect(html).toContain("Intake, Waiting");
    expect(html).toContain("Upload &amp; intake");
    expect(html).toContain("Prepare data");
    expect(html).toContain("Explore &amp; hand off");
    expect(html).not.toContain("Explore, Not started");
    expect(html).toContain("Survey, Not started");
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
  });

  it("shows the current question step and assistant tabs without a data agent label", () => {
    const html = renderComposer(createElement("div"), "Synthesis");
    for (const label of [
      "Synthesis",
      "Question agent",
      "Next for you",
      "Steps done",
      "Now",
      "Activity",
      "Ask the assistant",
    ])
      expect(html).toContain(label);
    expect(html).not.toContain("Data agent");
  });

  it.each(["Survey", "Synthesis"])("links Now to the canvas without duplicating decisions for %s", (step) => {
    const html = renderComposer(createElement("div", null, "Action input"), step, true);
    expect(html).not.toContain("Confirm missing values?");
    expect(html).not.toContain("Confirm selection");
    expect(html).not.toContain("Action input");
    expect(html).not.toContain("Tutor input");
    expect(html).toMatch(/aria-selected="true"[^>]*>Now/);
    expect(html).toContain("Review decision");
  });

  it.each([false, true])("routes AI approvals to Ask with a concurrent canvas gate: %s", (gate) => {
    const approval: ApprovalRequestItem = {
      kind: "approval_request",
      actor: "agent",
      id: "approval-a",
      seq: 1,
      createdAt: "2026-01-01",
      callId: "call-a",
      tool: "apply_change",
      title: "Apply proposed change?",
      why: null,
      reason: "approval",
      preview: null,
      doneList: [],
      nextTitle: null,
      state: "open",
    };
    const html = renderComposer(createElement("div", null, "Action input"), "Synthesis", true, [approval], gate);
    expect(html).toContain(gate ? "Review decision" : "Review approval");
    expect(html).not.toContain("Confirm missing values?");
    expect(html).not.toContain("Action input");
    expect(html.match(/id="decision-call-a"/g)).toHaveLength(1);
    expect(html.indexOf('id="decision-call-a"')).toBeLessThan(html.indexOf("Tutor input"));
    expect(html).toContain("Approve");
    expect(html).toContain("Reject");
  });

  it("keeps the assistant input read-only even with a pending question", () => {
    const html = renderComposer(
      createElement(StudioComposer, {
        context: "Study",
        canWrite: true,
        mode: "ask",
        setMode: () => undefined,
        canAnswer: true,
        hasOpenDecision: true,
        running: false,
        reason: null,
        error: null,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(html).toContain("the assistant explains, it changes nothing in the run");
    expect(html).toContain('aria-label="Send"');
    expect(html).not.toContain("Add context or actions");
    expect(html).not.toContain("Ask · read only");
    expect(html).not.toContain("Answer question");
    expect(html).not.toContain("Change proposal");
    expect(html).not.toContain("Branch a new run");
  });

  it("renders WorkspaceTimeline with Start the data agent CTA and link to Project Explore", () => {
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
        exploreHref: "/projects/proj-1/explore?version=ver-1",
        canWrite: true,
        busyAgentAction: false,
        submittingCallId: null,
        allPhasesDone: false,
        hasAgentActivity: false,
        onStartAgent: () => undefined,
        onSelectPhaseCard: () => undefined,
        onAnswerAsk: () => undefined,
        onDecideApproval: () => undefined,
        composer: null,
      }),
    );
    expect(startHtml).toContain("Start the data agent");
    expect(startHtml).toContain("Ask about this data in Explore →");
    expect(startHtml).toContain("/projects/proj-1/explore?version=ver-1");
  });

  it("renders agent-only StudioComposer without Explore target switch", () => {
    const blockedHtml = renderComposer(
      createElement(StudioComposer, {
        context: "Dataset",
        canWrite: true,
        mode: "guide",
        setMode: () => undefined,
        running: false,
        reason: { text: "Only the person who started this run or a Project Manager can continue it.", tone: "muted" },
        error: null,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(blockedHtml).not.toContain("Who to ask");
    expect(
      blockedHtml.match(/Only the person who started this run or a Project Manager can continue it\./g),
    ).toHaveLength(1);

    const err = describeStudioError(
      new ApiError(503, "AGENT_UNAVAILABLE", "No agent model configured on this server."),
      {
        phase: "agent",
        projectId: "p1",
      },
    );
    const errorHtml = renderComposer(
      createElement(StudioComposer, {
        context: "Dataset",
        canWrite: true,
        mode: "guide",
        setMode: () => undefined,
        running: false,
        reason: null,
        error: err,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(errorHtml).not.toContain("AGENT_UNAVAILABLE");
    // the message is a toast; only what the person can do stays on the page
    expect(errorHtml).not.toContain("No agent model configured on this server.");
    expect(errorHtml).toContain("Check again");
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
        setupChat: true,
        streaming: null,
        turnStatus: "idle",
        activeActor: null,
        streamStatus: "live",
        selection: { kind: "phase", phase: "intake" },
        canWrite: true,
        busyAgentAction: false,
        submittingCallId: null,
        allPhasesDone: false,
        hasAgentActivity: false,
        onStartAgent: () => undefined,
        onSelectPhaseCard: () => undefined,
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
        phaseStates: nineStates,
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
    expect(chooseHtml).toContain("Step 1 of 9");
    expect(chooseHtml).toContain("Step before and after");
    expect(chooseHtml).toContain("Intake");
    expect(chooseHtml).toContain("What do you want to study?");
    expect(chooseHtml).toContain("credit-g");
    expect(chooseHtml).toContain("OPENML · id 31");
    expect(chooseHtml).toContain("The data agent is waiting for your choice");
  });
});
