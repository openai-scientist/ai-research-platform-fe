import { createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { matchWorkspaceDatasetVersion } from "@/hooks/use-data-studio";
import type { DataStep, DataThread } from "@/lib/api/services/fetch-data-threads";
import type { DatasetItem, DatasetVersionItem } from "@/lib/api/services/fetch-datasets";
import { ApiError } from "@/types/api";

import { ColumnsTab, columnRoleTone } from "./columns-tab";
import { describeStudioError } from "./data-studio-errors";
import { DataWorkspaceSetup } from "./data-workspace-setup";
import { StudioComposer } from "./studio-composer";
import { ThreadPanel } from "./thread-panel";
import { WorkspacePanel } from "./workspace-panel";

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
});

describe("matchWorkspaceDatasetVersion & columnRoleTone", () => {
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
    });
    expect(matchWorkspaceDatasetVersion([dataset], new Map([["ds-1", [version("ver-1", 1)]]]), "ver-1")).toEqual({
      datasetId: "ds-1",
      datasetName: "Bank Marketing",
      versionNumber: 1,
      filename: "v1.csv",
    });
    expect(matchWorkspaceDatasetVersion([dataset], new Map(), null)).toBeNull();
  });

  it("classifies column roles", () => {
    expect(columnRoleTone("outcome")).toBe("outcome");
    expect(columnRoleTone("time")).toBe("structural");
    expect(columnRoleTone("measure")).toBe("default");
    expect(columnRoleTone(null)).toBeNull();
  });
});

describe("Data studio UI rendering", () => {
  it("renders WorkspacePanel summary card with dataset+version, badges, and treeitem source node", () => {
    const html = renderToStaticMarkup(
      createElement(WorkspacePanel, {
        projectId: "proj-1",
        state: { checked: true, sealed: true, sealStatus: "exploratory", outcome: "y" },
        datasetInfo: {
          datasetId: "ds-1",
          datasetName: "Clinical Survey",
          versionNumber: 3,
          filename: "survey.csv",
          rows: 1200,
          columns: 8,
          positiveClass: "yes",
        },
        columnCount: 8,
        loading: false,
        canWrite: true,
        selected: true,
        onSelect: () => undefined,
        onPrepareData: () => undefined,
        onPrepareSeal: () => undefined,
      }),
    );
    expect(html).toContain("Clinical Survey");
    expect(html).toContain("v3");
    expect(html).toContain("y = yes");
    expect(html).toContain("1,200 rows");
    expect(html).toContain("Checked");
    expect(html).toContain("Exploratory");
    expect(html).toContain('role="treeitem"');
    expect(html).toContain("Workspace table");
    expect(html).toContain("8 cols");
  });

  it("renders ThreadPanel step chain, branches, pending state, and non-selectable error steps", () => {
    const threads: DataThread[] = [
      { id: "t1", title: "Thread 1", created_at: "2026-01-01", created_by: "u", step_count: 3, last_step_at: null },
    ];
    const baseStep = (id: string, parent: string | null, status: "ok" | "error" = "ok"): DataStep => ({
      id,
      thread_id: "t1",
      parent_step_id: parent,
      question: `Question ${id}`,
      status,
      message: status === "error" ? "Column foo does not exist" : null,
      code: "df.head()",
      rows: [{ a: 1 }],
      row_count: 12,
      columns: ["a", "b"],
      chart: null,
      refined_goal: null,
      part: "exploration",
      rows_read: 800,
      with_outcome: true,
      label: "khám phá",
      df_version: "0.7.0",
      created_at: "2026-01-01",
      created_by: "u",
    });
    const steps = [baseStep("s1", null, "ok"), baseStep("s2", "s1", "ok"), baseStep("s3", "s1", "error")];

    const html = renderToStaticMarkup(
      createElement(ThreadPanel, {
        threads,
        threadId: "t1",
        steps,
        loading: false,
        canWrite: true,
        selectedStepId: "s1",
        pending: { parentId: null, question: "Group by age" },
        busy: false,
        onSelectThread: () => undefined,
        onNewThread: () => undefined,
        onRename: async () => undefined,
        onDelete: async () => undefined,
        onSelectStep: () => undefined,
      }),
    );

    expect(html).toContain("Thread 1");
    expect(html).toContain("2 branches");
    expect(html).toContain("12 rows · 2 cols");
    expect(html).toContain("khám phá");
    expect(html).toContain("Column foo does not exist");
    expect(html).toContain("writing Python code…");
  });

  it("renders StudioComposer with a single disabled message or inline error alert", () => {
    const disabledHtml = renderToStaticMarkup(
      createElement(StudioComposer, {
        contextQuestion: null,
        running: false,
        disabledReason: "Read-only access",
        error: null,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(disabledHtml.match(/Read-only access/g)).toHaveLength(1);

    const err = describeStudioError(
      new ApiError(503, "FORMULATOR_OFF", "Data Formulator is not available on this server."),
      { phase: "ask", projectId: "p1" },
    );
    const errorHtml = renderToStaticMarkup(
      createElement(StudioComposer, {
        contextQuestion: null,
        running: false,
        disabledReason: "Read-only access",
        error: err,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(errorHtml).toContain("Data Formulator is not available on this server.");
    expect(errorHtml).toContain("Check again");
    expect(errorHtml).not.toContain("Read-only access");
  });

  it("renders ColumnsTab dictionary fields and a one-line hint when empty", () => {
    const emptyHtml = renderToStaticMarkup(createElement(ColumnsTab, { columns: [], loading: false }));
    expect(emptyHtml).toContain("No column descriptions yet");

    const tableHtml = renderToStaticMarkup(
      createElement(ColumnsTab, {
        loading: false,
        columns: [
          {
            name: "age",
            role: "measure",
            meaning: "Patient age at baseline",
            unit: "years",
            source: "có nguồn",
            sourced: true,
            type: null,
            missing: null,
          },
          {
            name: "y",
            role: "outcome",
            meaning: "Subscribed to term deposit",
            unit: null,
            source: "chưa có nguồn",
            sourced: false,
            type: null,
            missing: null,
          },
        ],
      }),
    );
    expect(tableHtml).toContain("Patient age at baseline");
    expect(tableHtml).toContain("years");
    expect(tableHtml).toContain("có nguồn");
    expect(tableHtml).toContain("outcome");
    expect(tableHtml).toContain("raw source rows are never shown");
    expect(tableHtml).not.toContain(">Type<");
    expect(tableHtml).not.toContain(">Missing<");
  });

  it("renders DataWorkspaceSetup 3-step stepper for writers and read-only card for readers", () => {
    const workspace = { id: "ws-1", project_id: "proj-1", kind: "data", name: "Intake", last_seq: 0 };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const writerHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(DataWorkspaceSetup, {
          projectId: "proj-1",
          workspace,
          canWrite: true,
          onReady: () => undefined,
        }),
      ),
    );
    expect(writerHtml).toContain("Choose data");
    expect(writerHtml).toContain("Run checks");
    expect(writerHtml).toContain("Seal or skip");

    const readerHtml = renderToStaticMarkup(
      createElement(DataWorkspaceSetup, {
        projectId: "proj-1",
        workspace,
        canWrite: false,
        onReady: () => undefined,
      }),
    );
    expect(readerHtml).toContain("Workspace not set up yet");
    expect(readerHtml).toContain("read-only access");
  });
});
