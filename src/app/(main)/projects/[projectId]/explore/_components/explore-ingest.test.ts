import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { ExploreSource } from "@/lib/api/services/fetch-explore";

import { ExploreEntryView } from "./explore-entry-view";
import {
  createConnectionIngestJob,
  createUploadIngestJob,
  findReadableSourceForIngest,
  pollReadableExploreSource,
  resolveIngestSessionCapacity,
  transitionIngestJob,
} from "./explore-ingest";
import { ExploreIngestList } from "./explore-ingest-list";
import {
  exploreUrl,
  parseExploreBootstrapVersionId,
  resolveDatasetExploreAction,
  resolveVersionExploreAction,
  stripExploreBootstrapQuery,
} from "./explore-url";

const makeSource = (overrides: Partial<ExploreSource> = {}): ExploreSource => ({
  dataset_id: "ds-1",
  dataset_name: "Grades",
  version_id: "ver-1",
  version_label: "v1",
  rows: 6607,
  columns: 20,
  source_kind: "raw",
  readable: true,
  reason: null,
  sealed_in: [],
  ...overrides,
});

describe("Explore ingest state machine (drop / upload / connection -> wait for version -> load)", () => {
  it("transitions uploading -> waiting_version -> loading -> loaded with confirmation line", () => {
    const file = new File(["a,b\n1,2\n"], "grades.csv", { type: "text/csv" });
    const source = makeSource({ dataset_id: "ds-1", dataset_name: "Grades", version_id: "ver-1" });

    let job = createUploadIngestJob({ id: "job-1", file, datasetName: "Grades" });
    expect(job.phase).toBe("uploading");
    expect(job.progress).toBe(0);

    job = transitionIngestJob(job, { type: "UPLOAD_PROGRESS", progress: 48.6 });
    expect(job.progress).toBe(49);

    job = transitionIngestJob(job, {
      type: "UPLOAD_SUCCEEDED",
      datasetId: "ds-1",
      datasetName: "Grades",
      versionId: "ver-1",
    });
    expect(job.phase).toBe("waiting_version");
    expect(job.progress).toBe(100);
    expect(job.datasetId).toBe("ds-1");

    job = transitionIngestJob(job, { type: "VERSION_READY", source });
    expect(job.phase).toBe("loading");

    job = transitionIngestJob(job, { type: "LOAD_SUCCEEDED", source });
    expect(job.phase).toBe("loaded");
    expect(job.loadedConfirmation).toBe("Loaded Grades · 6,607 rows · 20 cols");
  });

  it("handles failure and retries from uploading or waiting_version depending on whether dataset exists", () => {
    const file = new File(["a,b\n1,2\n"], "grades.csv", { type: "text/csv" });
    let job = createUploadIngestJob({ id: "job-2", file, datasetName: "Grades" });

    job = transitionIngestJob(job, { type: "FAILED", message: "File exceeds 50 MiB." });
    expect(job.phase).toBe("failed");
    expect(job.message).toBe("File exceeds 50 MiB.");

    job = transitionIngestJob(job, { type: "RETRY" });
    expect(job.phase).toBe("uploading");
    expect(job.progress).toBe(0);
    expect(job.message).toBeNull();

    // After upload succeeded, retry resumes at waiting_version without re-uploading the file
    job = transitionIngestJob(job, {
      type: "UPLOAD_SUCCEEDED",
      datasetId: "ds-1",
      datasetName: "Grades",
      versionId: "ver-1",
    });
    job = transitionIngestJob(job, { type: "FAILED", message: "Timed out waiting for version." });
    expect(job.phase).toBe("failed");

    job = transitionIngestJob(job, { type: "RETRY" });
    expect(job.phase).toBe("waiting_version");
    expect(job.datasetId).toBe("ds-1");
  });

  it("enforces the 10-table session limit (counting package resources) by adding to the project without loading into a full session", () => {
    expect(resolveIngestSessionCapacity(["v1", "v2"], "v3")).toEqual({
      kind: "load",
      nextVersionIds: ["v1", "v2", "v3"],
    });
    expect(resolveIngestSessionCapacity(["v1", "v2"], "v2")).toEqual({
      kind: "already_loaded",
      nextVersionIds: ["v1", "v2"],
    });
    const tenVersions = ["v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8", "v9", "v10"];
    expect(resolveIngestSessionCapacity(tenVersions, "v11")).toEqual({
      kind: "limit_reached",
      nextVersionIds: tenVersions,
    });

    // Package with 3 resources cannot be loaded when 8 tables are already present (8 + 3 = 11 > 10)
    const eightVersions = ["v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8"];
    const threeTablePkg = makeSource({
      version_id: "v-pkg",
      layout: "package",
      resources: [
        { name: "main", role: "primary", row_count: 10 },
        { name: "lookup", role: "lookup", row_count: 5 },
        { name: "extra", role: "stack", row_count: 10 },
      ],
    });
    expect(resolveIngestSessionCapacity(eightVersions, "v-pkg", [threeTablePkg], threeTablePkg)).toEqual({
      kind: "limit_reached",
      nextVersionIds: eightVersions,
    });

    const connJob = createConnectionIngestJob({
      id: "job-3",
      datasetId: "ds-6",
      datasetName: "Extra Table",
      versionId: "v6",
    });
    const limited = transitionIngestJob(connJob, { type: "LIMIT_REACHED", datasetName: "Extra Table" });
    expect(limited.phase).toBe("added_limit_reached");
    expect(limited.message).toContain("Added Extra Table to this project");
    expect(limited.message).toContain("10 tables");
  });

  it("polls explore sources until a readable version appears, or fails with unreadable reason", async () => {
    const wait = vi.fn(async () => undefined);
    const pendingSource = makeSource({ dataset_id: "ds-9", version_id: "v-9", readable: false, reason: "PROCESSING" });
    const readySource = makeSource({ dataset_id: "ds-9", version_id: "v-9", readable: true, reason: null });

    const fetchSources = vi
      .fn<() => Promise<readonly ExploreSource[]>>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([pendingSource])
      .mockResolvedValueOnce([readySource]);

    const res = await pollReadableExploreSource({
      fetchSources,
      datasetId: "ds-9",
      versionId: "v-9",
      maxAttempts: 5,
      intervalMs: 10,
      wait,
    });
    expect(res).toEqual({ kind: "ready", source: readySource });
    expect(fetchSources).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);

    // Falls back to another readable version for the same dataset (e.g. intake sibling)
    const intake = makeSource({ dataset_id: "ds-9", version_id: "v-9-intake", readable: true });
    expect(findReadableSourceForIngest([intake], { datasetId: "ds-9", versionId: "v-9-raw" })).toEqual({
      kind: "ready",
      source: intake,
    });

    // Timeout surfaces the unreadable reason if present
    const missing = makeSource({
      dataset_id: "ds-bad",
      version_id: "v-bad",
      readable: false,
      reason: "DATASET_FILE_MISSING",
    });
    const failed = await pollReadableExploreSource({
      fetchSources: async () => [missing],
      datasetId: "ds-bad",
      versionId: "v-bad",
      maxAttempts: 2,
      intervalMs: 1,
      wait,
    });
    expect(failed.kind).toBe("failed");
    if (failed.kind === "failed") {
      expect(failed.message).toContain("missing from storage");
    }
  });

  it("renders inline upload progress, loaded confirmation, 5-table limit notice, and error Try again", () => {
    const file = new File(["a\n1\n"], "sales.csv", { type: "text/csv" });
    const uploading = transitionIngestJob(createUploadIngestJob({ id: "u1", file, datasetName: "sales" }), {
      type: "UPLOAD_PROGRESS",
      progress: 65,
    });
    const loaded = transitionIngestJob(
      createConnectionIngestJob({ id: "u2", datasetId: "ds-1", datasetName: "Grades", versionId: "ver-1" }),
      { type: "LOAD_SUCCEEDED", source: makeSource() },
    );
    const limited = transitionIngestJob(
      createConnectionIngestJob({ id: "u3", datasetId: "ds-2", datasetName: "Overflow", versionId: "ver-2" }),
      { type: "LIMIT_REACHED", datasetName: "Overflow" },
    );
    const failed = transitionIngestJob(createUploadIngestJob({ id: "u4", file, datasetName: "broken" }), {
      type: "FAILED",
      message: "CSV header is missing.",
    });

    const html = renderToStaticMarkup(
      createElement(ExploreIngestList, {
        jobs: [uploading, loaded, limited, failed],
        onRetry: () => undefined,
        onDismiss: () => undefined,
      }),
    );

    expect(html).toContain("Uploading sales.csv…");
    expect(html).toContain("65%");
    expect(html).toContain("Loaded Grades · 6,607 rows · 20 cols");
    expect(html).toContain("Added Overflow to this project");
    expect(html).toContain("CSV header is missing.");
    expect(html).toContain("Try again");
  });

  it("shows drop hint only to writers on the simplified start screen, hiding it for read-only members", () => {
    const writerHtml = renderToStaticMarkup(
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
        onUploadFile: () => undefined,
        onImportFromConnection: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        composer: null,
      }),
    );
    expect(writerHtml).toContain("or drop a file here");
    expect(writerHtml).toContain("Explore datasets");
    expect(writerHtml).toContain("Compare datasets");
    expect(writerHtml).not.toContain("Upload a file");
    expect(writerHtml).not.toContain("Import from a connection");

    const viewerHtml = renderToStaticMarkup(
      createElement(ExploreEntryView, {
        projectId: "proj-1",
        sources: [],
        sourcesLoading: false,
        sourcesError: null,
        turns: [],
        canAsk: false,
        onErrorAction: () => undefined,
        onShowDatasets: () => undefined,
        onCompareDatasets: () => undefined,
        onWhatCanIAsk: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        composer: null,
      }),
    );
    expect(viewerHtml).not.toContain("or drop a file here");
    expect(viewerHtml).not.toContain("Upload a file");
    expect(viewerHtml).not.toContain("Import from a connection");
  });
});

describe("Datasets -> Explore jump URLs, ?load= query-param bootstrap, and readability guards", () => {
  it("parses ?load= and legacy ?version= params and strips them cleanly from the URL", () => {
    expect(exploreUrl({ id: "proj-1" }, "ver-99")).toBe("/projects/proj-1/explore?load=ver-99");
    expect(parseExploreBootstrapVersionId({ load: "ver-99" })).toBe("ver-99");
    expect(parseExploreBootstrapVersionId({ load: ["ver-99", "ver-100"] })).toBe("ver-99");
    expect(parseExploreBootstrapVersionId({ version: "ver-legacy" })).toBe("ver-legacy");
    expect(parseExploreBootstrapVersionId({ load: "   " })).toBeNull();
    expect(parseExploreBootstrapVersionId({})).toBeNull();

    expect(stripExploreBootstrapQuery("https://app.example.com/projects/p1/explore?load=ver-99")).toBe(
      "/projects/p1/explore",
    );
    expect(stripExploreBootstrapQuery("https://app.example.com/projects/p1/explore?load=ver-99&tab=1#top")).toBe(
      "/projects/p1/explore?tab=1#top",
    );
    expect(stripExploreBootstrapQuery("https://app.example.com/projects/p1/explore?version=v1")).toBe(
      "/projects/p1/explore",
    );
  });

  it("picks the latest readable version for dataset actions and disables with reason when unreadable or denied", () => {
    const dataset = {
      id: "ds-1",
      latest_version: {
        id: "ver-2",
        dataset_id: "ds-1",
        version_number: 2,
        original_filename: "a.csv",
        size_bytes: 100,
        sha256: "abc",
        row_count: 10,
        storage: "platform" as const,
        column_names: ["x"],
        created_by_user_id: "u-1",
        created_at: "2026-12-09T00:00:00Z",
        source_type: "upload" as const,
        source: null,
      },
    };

    // Newest version missing, older version readable -> picks older readable version automatically
    const sources: ExploreSource[] = [
      makeSource({ dataset_id: "ds-1", version_id: "ver-2", readable: false, reason: "DATASET_FILE_MISSING" }),
      makeSource({ dataset_id: "ds-1", version_id: "ver-1", readable: true, reason: null }),
    ];
    expect(resolveDatasetExploreAction({ projectId: "p1", dataset, sources, canReadDatasets: true })).toEqual({
      href: "/projects/p1/explore?load=ver-1",
      disabledReason: null,
    });

    // Specific unreadable version row is disabled with clear reason
    const ver2Action = resolveVersionExploreAction({
      projectId: "p1",
      version: dataset.latest_version,
      sources,
      canReadDatasets: true,
    });
    expect(ver2Action.href).toBeNull();
    expect(ver2Action.disabledReason).toContain("missing from storage");

    // Denied dataset-reader access disables both dataset and version actions
    const denied = resolveDatasetExploreAction({ projectId: "p1", dataset, sources, canReadDatasets: false });
    expect(denied.href).toBeNull();
    expect(denied.disabledReason).toContain("do not have access");

    // Local-storage version cannot be explored
    const localAction = resolveVersionExploreAction({
      projectId: "p1",
      version: { id: "ver-local", storage: "local" },
      sources: [],
      canReadDatasets: true,
    });
    expect(localAction.href).toBeNull();
    expect(localAction.disabledReason).toContain("platform-stored");

    // Source with non-empty reason (even if readable is true) is never offered as a link
    const sealedPkgSources: ExploreSource[] = [
      makeSource({
        dataset_id: "ds-1",
        version_id: "ver-2",
        layout: "package",
        readable: true,
        reason: "PACKAGE_SEALED_UNSUPPORTED",
      }),
    ];
    const datasetBlockedByReason = resolveDatasetExploreAction({
      projectId: "p1",
      dataset,
      sources: sealedPkgSources,
      canReadDatasets: true,
    });
    expect(datasetBlockedByReason.href).toBeNull();
    expect(datasetBlockedByReason.disabledReason).toContain("Sealed Data Packages");

    const versionBlockedByReason = resolveVersionExploreAction({
      projectId: "p1",
      version: dataset.latest_version,
      sources: sealedPkgSources,
      canReadDatasets: true,
    });
    expect(versionBlockedByReason.href).toBeNull();
    expect(versionBlockedByReason.disabledReason).toContain("Sealed Data Packages");

    // Package with missing file (readable: false + reason) disables Open in Explore with reason tooltip
    const missingPkgSources: ExploreSource[] = [
      makeSource({
        dataset_id: "ds-1",
        version_id: "ver-2",
        layout: "package",
        readable: false,
        reason: "DATASET_FILE_MISSING",
      }),
    ];
    const datasetMissingPkg = resolveDatasetExploreAction({
      projectId: "p1",
      dataset,
      sources: missingPkgSources,
      canReadDatasets: true,
    });
    expect(datasetMissingPkg.href).toBeNull();
    expect(datasetMissingPkg.disabledReason).toContain("missing from storage");
  });
});
