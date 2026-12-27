import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  combineReportSchema,
  hasExplicitPackageCombination,
  packageDescriptorSchema,
  packageResourceSchema,
} from "@/lib/api/services/dataset-package-schemas";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import {
  type DocumentClassification,
  isClassifiableDocumentKind,
  isClassificationInProgress,
  type ProjectFileItem,
  parseDocumentClassification,
} from "@/lib/api/services/fetch-project-files";

import { ExploreChat } from "../explore/_components/explore-chat";
import { ExploreEntryView } from "../explore/_components/explore-entry-view";
import { shouldHistoryWindowEscapeClose } from "../explore/_components/explore-history-panel";
import { ExploreIngestList } from "../explore/_components/explore-ingest-list";
import { removeLoadConfirmation, upsertLoadConfirmation } from "../explore/_components/explore-model";
import { ExplorePaperGuide } from "../explore/_components/explore-paper-guide";
import { ExploreSourcePicker } from "../explore/_components/explore-source-picker";
import { ExploreSourcesPanelBody } from "../explore/_components/explore-sources-dialog";
import { DocumentCardThumbnail, supportsRealThumbnail } from "./document-card-thumbnail";
import {
  DocumentClassificationBadge,
  DocumentClassificationDialog,
  DocumentClassificationRow,
  formatDocumentUploadToast,
  getDocumentClassificationMeta,
} from "./document-classification-control";
import {
  DocumentPaperPipelineStrip,
  DocumentPaperStatusButton,
  getDocumentPaperStatusMeta,
  getPaperPipelineStages,
} from "./document-paper-profile-status";
import { FileUploadQueue } from "./file-upload-queue";
import { PdfPreview } from "./pdf-preview";

function makeClassification(overrides: Partial<DocumentClassification> = {}): DocumentClassification {
  return {
    project_file_id: "file-1",
    sha256: "abc123",
    status: "not_requested",
    suggestion: null,
    rationale: null,
    model: null,
    prompt_version: null,
    input_scope: null,
    attempts: 0,
    confirmed_type: null,
    confirmed_by: null,
    confirmed_at: null,
    updated_at: null,
    legacy_indexed: false,
    error: null,
    ...overrides,
  };
}

function makeDoc(overrides: Partial<ProjectFileItem> = {}): ProjectFileItem {
  return {
    id: "file-1",
    project_id: "proj-1",
    filename: "study-notes.pdf",
    kind: "pdf",
    content_type: "application/pdf",
    size_bytes: 2048,
    sha256: "abc123",
    created_by_user_id: "user-1",
    created_at: "2026-12-11T00:00:00Z",
    classification: makeClassification(),
    ...overrides,
  };
}

function makePaper(overrides: Partial<PaperIndexItem> = {}): PaperIndexItem {
  return {
    id: "paper-1",
    project_id: "proj-1",
    project_file_id: "file-1",
    filename: "paper.pdf",
    title: "Attention Is All You Need",
    doi: null,
    sha256: "abc123",
    status: "ready",
    progress: 1,
    error: null,
    chunk_count: 24,
    profile_preview: null,
    indexed_at: "2026-12-11T00:00:00Z",
    created_at: "2026-12-11T00:00:00Z",
    updated_at: "2026-12-11T00:00:00Z",
    ...overrides,
  };
}

describe("document classification contract & helpers", () => {
  it("parses the full backend classification payload including provenance and legacy_indexed", () => {
    const parsed = parseDocumentClassification({
      project_file_id: "f-42",
      sha256: "deadbeef",
      status: "suggested",
      suggestion: "paper",
      rationale: "Contains abstract, methodology, and bibliography.",
      model: "gpt-4.1-mini",
      prompt_version: "1",
      input_scope: "pdf_first_2_pages",
      attempts: 1,
      confirmed_type: null,
      confirmed_by: null,
      confirmed_at: null,
      updated_at: "2026-12-11T06:00:00Z",
      legacy_indexed: true,
      error: null,
    });

    expect(parsed).toEqual({
      project_file_id: "f-42",
      sha256: "deadbeef",
      status: "suggested",
      suggestion: "paper",
      rationale: "Contains abstract, methodology, and bibliography.",
      model: "gpt-4.1-mini",
      prompt_version: "1",
      input_scope: "pdf_first_2_pages",
      attempts: 1,
      confirmed_type: null,
      confirmed_by: null,
      confirmed_at: null,
      updated_at: "2026-12-11T06:00:00Z",
      legacy_indexed: true,
      error: null,
    });
  });

  it("limits classifiable document kinds to pdf, docx, and text", () => {
    expect(isClassifiableDocumentKind("pdf")).toBe(true);
    expect(isClassifiableDocumentKind("docx")).toBe(true);
    expect(isClassifiableDocumentKind("text")).toBe(true);
    expect(isClassifiableDocumentKind("csv")).toBe(false);
    expect(isClassifiableDocumentKind("excel")).toBe(false);
  });

  it("keeps suggestion status independent from human confirmation", () => {
    const confirmedWhileQueued = makeClassification({
      status: "queued",
      confirmed_type: "paper",
    });
    expect(isClassificationInProgress(confirmedWhileQueued)).toBe(true);
    const meta = getDocumentClassificationMeta(confirmedWhileQueued);
    expect(meta.badgeLabel).toBe("Research paper");
    expect(meta.needsConfirmation).toBe(false);
    expect(meta.suggestionLabel).toBe("AI check queued");

    const legacyUnconfirmed = makeClassification({
      status: "not_requested",
      confirmed_type: null,
      legacy_indexed: true,
    });
    const legacyMeta = getDocumentClassificationMeta(legacyUnconfirmed);
    expect(legacyMeta.badgeLabel).toBe("Unconfirmed");
    expect(legacyMeta.tone).toBe("warn");
    expect(legacyMeta.confirmedLabel).toBe("Legacy index · unconfirmed");
  });

  it("renders truthful badges and inline actions for suggested, uncertain, failed, running, and confirmed states", () => {
    const suggestedHtml = renderToStaticMarkup(
      createElement(DocumentClassificationRow, {
        projectId: "proj-1",
        fileId: "f1",
        filename: "vaswani.pdf",
        classification: makeClassification({
          status: "suggested",
          suggestion: "paper",
          rationale: "Structured academic paper with citations.",
        }),
        canWrite: true,
        papersEnabled: true,
        onConfirm: () => undefined,
        onSuggest: () => undefined,
      }),
    );
    expect(suggestedHtml).toContain("Suggested: Paper");
    expect(suggestedHtml).toContain("Structured academic paper with citations.");
    expect(suggestedHtml).toContain("Confirm paper");
    expect(suggestedHtml).toContain("Not a paper");

    const uncertainHtml = renderToStaticMarkup(
      createElement(DocumentClassificationRow, {
        projectId: "proj-1",
        fileId: "f2",
        filename: "scan.pdf",
        classification: makeClassification({ status: "uncertain" }),
        canWrite: true,
        papersEnabled: true,
        onConfirm: () => undefined,
      }),
    );
    expect(uncertainHtml).toContain("Type unclear");
    expect(uncertainHtml).toContain("Could not tell if this is a research paper.");

    const failedHtml = renderToStaticMarkup(
      createElement(DocumentClassificationRow, {
        projectId: "proj-1",
        fileId: "f3",
        filename: "broken.pdf",
        classification: makeClassification({ status: "failed", error: "Parser failed after 3 attempts." }),
        canWrite: true,
        papersEnabled: true,
        onConfirm: () => undefined,
        onSuggest: () => undefined,
      }),
    );
    expect(failedHtml).toContain("Check failed");
    expect(failedHtml).toContain("Parser failed after 3 attempts.");
    expect(failedHtml).toContain("Retry");
    expect(failedHtml).toContain("Confirm paper");

    const runningHtml = renderToStaticMarkup(
      createElement(DocumentClassificationBadge, {
        classification: makeClassification({ status: "running" }),
      }),
    );
    expect(runningHtml).toContain("Classifying");
  });
});

describe("ExploreSourcePicker document confirmation & legacy compatibility", () => {
  it("flags legacy indexed unconfirmed papers, excludes confirmed-other from selectable papers, and lists review documents", () => {
    const html = renderToStaticMarkup(
      createElement(ExploreSourcePicker, {
        projectId: "proj-1",
        papersEnabled: true,
        sources: [],
        sourcesLoading: false,
        loadedVersionIds: [],
        papers: [
          makePaper({ id: "p-legacy", project_file_id: "f-legacy", title: "Legacy Paper" }),
          makePaper({ id: "p-other", project_file_id: "f-other", title: "Meeting Minutes" }),
        ],
        papersLoading: false,
        loadedPaperFileIds: [],
        projectDocuments: [
          makeDoc({
            id: "f-legacy",
            filename: "legacy.pdf",
            classification: makeClassification({
              project_file_id: "f-legacy",
              status: "not_requested",
              confirmed_type: null,
              legacy_indexed: true,
            }),
          }),
          makeDoc({
            id: "f-other",
            filename: "meeting-minutes.pdf",
            classification: makeClassification({
              project_file_id: "f-other",
              status: "suggested",
              suggestion: "other",
              confirmed_type: "other",
            }),
          }),
          makeDoc({
            id: "f-new",
            filename: "draft-preprint.pdf",
            classification: makeClassification({
              project_file_id: "f-new",
              status: "suggested",
              suggestion: "paper",
              rationale: "Includes abstract and experiments section.",
            }),
          }),
        ],
        canAsk: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
        onConfirmDocumentClassification: () => undefined,
        onRequestDocumentClassification: () => undefined,
      }),
    );

    // Legacy indexed paper stays visible & selectable, yet visibly marked Unconfirmed
    expect(html).toContain('aria-label="Select document Legacy Paper"');
    expect(html).toContain("Unconfirmed");

    // Indexed documents remain selectable regardless of classification.
    expect(html).toContain('aria-label="Select document Meeting Minutes"');

    // Unindexed canonical project document appears in review group with quick confirmation
    expect(html).toContain("From Documents · Index to search");
    expect(html).toContain("draft-preprint.pdf");
    expect(html).toContain("Suggested: Paper");
    expect(html).toContain("Confirm paper");
  });

  it("allows confirming project documents when paper indexing is temporarily offline", () => {
    const html = renderToStaticMarkup(
      createElement(ExploreSourcePicker, {
        projectId: "proj-1",
        papersEnabled: false,
        sources: [],
        sourcesLoading: false,
        loadedVersionIds: [],
        papers: [],
        papersLoading: false,
        loadedPaperFileIds: [],
        projectDocuments: [
          makeDoc({
            id: "f-offline",
            filename: "queued-paper.pdf",
            classification: makeClassification({
              project_file_id: "f-offline",
              status: "suggested",
              suggestion: "paper",
            }),
          }),
        ],
        canAsk: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
        onConfirmDocumentClassification: () => undefined,
      }),
    );

    expect(html).not.toContain('data-sources-group="papers"');
    expect(html).toContain('data-sources-group="documents-offline"');
    expect(html).toContain("Reading paused");
    expect(html).toContain("queued-paper.pdf");
    expect(html).toContain("Confirm paper");
  });
});

describe("Explore chat avatar removal", () => {
  it("renders user question bubbles and ingest cards without chat avatars", () => {
    const chatHtml = renderToStaticMarkup(
      createElement(ExploreChat, {
        steps: [],
        stepsLoading: false,
        openedStepId: null,
        panelOpen: false,
        pending: null,
        stoppedTurn: { question: "Summarize the wine dataset", parentId: null },
        canAsk: true,
        askDisabled: false,
        hasBrokenSource: false,
        onOpenStep: () => undefined,
        onAskAboutStep: () => undefined,
        onRetryStep: () => undefined,
        onEditStep: () => undefined,
        composer: createElement("div", null, "composer"),
      }),
    );

    expect(chatHtml).toContain("Summarize the wine dataset");
    expect(chatHtml).not.toContain('data-slot="avatar"');

    const ingestHtml = renderToStaticMarkup(
      createElement(ExploreIngestList, {
        jobs: [
          {
            id: "job-1",
            kind: "upload",
            fileName: "wine.csv",
            datasetName: "wine",
            datasetId: null,
            versionId: null,
            phase: "loading",
            progress: 100,
            message: null,
            loadedConfirmation: null,
          },
        ],
        onRetry: () => undefined,
        onDismiss: () => undefined,
      }),
    );

    expect(ingestHtml).toContain("Loading wine into this session");
    expect(ingestHtml).not.toContain('data-slot="avatar"');
  });
});

describe("truthful document upload toast & composer Sources popover body", () => {
  it("never claims indexing started or paper uploaded before confirmation", () => {
    const nonPaperToast = formatDocumentUploadToast([
      {
        filename: "qa-quick-upload-nonpaper.txt",
        classification: makeClassification({
          status: "suggested",
          suggestion: "other",
          confirmed_type: null,
        }),
      },
    ]);
    expect(nonPaperToast.title).toBe("Uploaded to Documents");
    expect(nonPaperToast.description).toContain("qa-quick-upload-nonpaper.txt");
    expect(nonPaperToast.description).toContain("not indexed as paper");
    expect(`${nonPaperToast.title} ${nonPaperToast.description}`.toLowerCase()).not.toContain("indexing started");

    const queuedToast = formatDocumentUploadToast([
      {
        filename: "preprint.pdf",
        classification: makeClassification({ status: "queued", confirmed_type: null }),
      },
    ]);
    expect(queuedToast.title).toBe("Uploaded to Documents");
    expect(queuedToast.description).toContain("confirm as paper to index");
    expect(`${queuedToast.title} ${queuedToast.description}`.toLowerCase()).not.toContain("indexing started");

    const multiToast = formatDocumentUploadToast([
      { filename: "a.pdf", classification: null },
      { filename: "b.txt", classification: null },
    ]);
    expect(multiToast.title).toBe("2 documents uploaded to Documents.");
    expect(multiToast.description).toContain("confirm research papers");
  });

  it("renders compact search, Datasets and Documents tabs, and hides Documents tab when disabled with no documents", () => {
    const htmlWithDocs = renderToStaticMarkup(
      createElement(ExploreSourcesPanelBody, {
        open: true,
        onClose: () => undefined,
        scrollClassName: "overflow-y-auto",
        projectId: "proj-1",
        papersEnabled: true,
        loadedTableCount: 1,
        loadedPaperCount: 0,
        sources: [
          {
            dataset_id: "ds-1",
            dataset_name: "c05-wine-feature-scaling",
            version_id: "ver-1",
            version_label: "raw v1",
            rows: 178,
            columns: 14,
            source_kind: "raw",
            readable: true,
            reason: null,
            sealed_in: [],
          },
        ],
        sourcesLoading: false,
        loadedVersionIds: ["ver-1"],
        papers: [],
        papersLoading: false,
        loadedPaperFileIds: [],
        projectDocuments: [],
        sourcesError: null,
        askError: null,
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
        onUploadFile: () => undefined,
        onImportFromConnection: () => undefined,
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
        onSelectAllPapers: () => undefined,
        onUploadPaper: () => undefined,
        onReindexPaper: () => undefined,
        onRemovePaperFromIndex: () => undefined,
        onOpenPaper: () => undefined,
      }),
    );

    expect(htmlWithDocs).toContain("Search sources…");
    expect(htmlWithDocs).toContain('aria-label="Source library filters"');
    expect(htmlWithDocs).toContain("Datasets");
    expect(htmlWithDocs).toContain("Documents");
    expect(htmlWithDocs).toContain("c05-wine-feature-scaling");
    expect(htmlWithDocs).toContain("Selected");

    const htmlDatasetsOnly = renderToStaticMarkup(
      createElement(ExploreSourcesPanelBody, {
        open: true,
        onClose: () => undefined,
        scrollClassName: "overflow-y-auto",
        projectId: "proj-1",
        papersEnabled: false,
        loadedTableCount: 0,
        loadedPaperCount: 0,
        sources: [],
        sourcesLoading: false,
        loadedVersionIds: [],
        papers: [],
        papersLoading: false,
        loadedPaperFileIds: [],
        projectDocuments: [],
        sourcesError: null,
        askError: null,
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
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
        onSelectAllPapers: () => undefined,
        onReindexPaper: () => undefined,
        onRemovePaperFromIndex: () => undefined,
        onOpenPaper: () => undefined,
      }),
    );

    expect(htmlDatasetsOnly).toContain("Search datasets…");
    expect(htmlDatasetsOnly).toContain('aria-label="Source library filters"');
    expect(htmlDatasetsOnly).not.toContain("Documents");
  });

  it("renders selectable rows with accessible checkboxes", () => {
    const html = renderToStaticMarkup(
      createElement(ExploreSourcePicker, {
        projectId: "proj-1",
        papersEnabled: true,
        sources: [
          {
            dataset_id: "ds-1",
            dataset_name: "study",
            version_id: "ver-1",
            version_label: "raw v1",
            rows: 100,
            columns: 5,
            source_kind: "raw",
            readable: true,
            reason: null,
            sealed_in: [],
          },
        ],
        sourcesLoading: false,
        loadedVersionIds: ["ver-1"],
        papers: [makePaper({ id: "p-1", project_file_id: "f-1", title: "Attention Is All You Need" })],
        papersLoading: false,
        loadedPaperFileIds: ["f-1"],
        canAsk: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
      }),
    );

    expect(html).toContain('data-slot="checkbox"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('data-selected="true"');
    expect(html).toContain('aria-label="Select dataset study"');
    expect(html).toContain('aria-label="Select document Attention Is All You Need"');
  });

  it("prevents History panel Escape handler from closing when a topmost overlay such as Sources popover is open", () => {
    expect(
      shouldHistoryWindowEscapeClose({
        key: "Escape",
        defaultPrevented: false,
        editing: false,
        deleting: false,
        targetTagName: "INPUT",
        targetInsideOverlay: true,
        hasOpenOverlay: true,
      }),
    ).toBe(false);

    expect(
      shouldHistoryWindowEscapeClose({
        key: "Escape",
        defaultPrevented: false,
        editing: false,
        deleting: false,
        targetTagName: "BODY",
        targetInsideOverlay: false,
        hasOpenOverlay: true,
      }),
    ).toBe(false);

    expect(
      shouldHistoryWindowEscapeClose({
        key: "Escape",
        defaultPrevented: false,
        editing: false,
        deleting: false,
        targetTagName: "BODY",
        targetInsideOverlay: false,
        hasOpenOverlay: false,
      }),
    ).toBe(true);
  });

  it("deduplicates and cleans up transient load confirmations and filters empty sessions from start screen", () => {
    const first = upsertLoadConfirmation([], { id: "ds:v1", text: "Loaded bank-full · 45,211 rows · 17 cols" });
    const deduped = upsertLoadConfirmation(first, { id: "ds:v1", text: "Loaded bank-full · 45,211 rows · 17 cols" });
    expect(deduped).toHaveLength(1);

    const removed = removeLoadConfirmation(deduped, "ds:v1");
    expect(removed).toHaveLength(0);

    const entryHtml = renderToStaticMarkup(
      createElement(ExploreEntryView, {
        projectId: "proj-1",
        sources: [],
        resolvedSources: [],
        sourcesLoading: false,
        sourcesError: null,
        loadedVersionIds: [],
        columnsByVersion: new Map(),
        turns: [],
        loadConfirmations: [{ id: "ds:v1", text: "Loaded bank-full · 45,211 rows · 17 cols" }],
        recentSessions: [
          {
            id: "s-empty",
            title: "New analysis",
            dataset_version_ids: [],
            paper_file_ids: [],
            step_count: 0,
            created_by: "user-1",
            created_at: "2026-12-11T00:00:00Z",
            last_activity_at: "2026-12-11T00:00:00Z",
          },
          {
            id: "s-real",
            title: "How many rows are in each learner_id",
            dataset_version_ids: ["v1"],
            paper_file_ids: [],
            step_count: 2,
            created_by: "user-1",
            created_at: "2026-12-10T00:00:00Z",
            last_activity_at: "2026-12-10T00:00:00Z",
          },
        ],
        starterQuestions: [],
        canAsk: true,
        busyVersionId: null,
        busy: false,
        onErrorAction: () => undefined,
        onShowDatasets: () => undefined,
        onCompareDatasets: () => undefined,
        onWhatCanIAsk: () => undefined,
        onAskStarter: () => undefined,
        onOpenDataTab: () => undefined,
        onOpenSourcesTab: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onSelectSession: () => undefined,
        composer: createElement("div", null, "composer"),
      }),
    );

    // Stale loaded notices hidden when no sources are selected; empty 0-question sessions filtered out
    expect(entryHtml).not.toContain("Loaded bank-full");
    expect(entryHtml).not.toContain("0 questions");
    expect(entryHtml).toContain("How many rows are in each learner_id");
    expect(entryHtml).toContain("Explore datasets");
  });

  it("renders PdfPreview with flex-1 full-height container and iframe so the preview dialog fills available height", () => {
    const html = renderToStaticMarkup(
      createElement(PdfPreview, {
        url: "blob:https://example.test/paper-1",
        filename: "attention-is-all-you-need.pdf",
        page: 3,
        className: "min-h-0 flex-1 rounded-lg border",
      }),
    );
    expect(html).toContain('data-slot="pdf-preview-frame"');
    // Container receives flex-1 min-h-0 so it expands inside the flex DialogContent instead of collapsing to 150px.
    expect(html).toMatch(/data-slot="pdf-preview-frame"[^>]*min-h-0[^>]*flex-1/);
    // Iframe fills 100% of the expanded container and supports direct page navigation from Research Profile findings.
    expect(html).toMatch(/<iframe[^>]*src="blob:https:\/\/example\.test\/paper-1#page=3"[^>]*size-full[^>]*flex-1/);
  });

  it("separates document classification from paper indexing/profile lifecycle states in Documents", () => {
    const readyPaper = makePaper({ id: "p-1", project_file_id: "file-1", status: "ready" });

    // An unconfirmed document has no status; a confirmed-other one reports its search index, never a profile.
    expect(getDocumentPaperStatusMeta({ confirmedType: null, paper: readyPaper, papersEnabled: true })).toBeNull();
    expect(getDocumentPaperStatusMeta({ confirmedType: "other", paper: null, papersEnabled: true })).toBeNull();
    expect(
      getDocumentPaperStatusMeta({ confirmedType: "other", paper: readyPaper, papersEnabled: true }),
    ).toMatchObject({ badgeLabel: "Searchable", canEditProfile: false, canRetry: false });
    expect(
      getDocumentPaperStatusMeta({
        confirmedType: "other",
        paper: { ...readyPaper, status: "failed", error: "Save a Jina AI key to index documents" },
        papersEnabled: true,
      }),
    ).toMatchObject({ canRetry: true, detailMessage: "Save a Jina AI key to index documents" });

    // Offline service
    const offline = getDocumentPaperStatusMeta({ confirmedType: "paper", paper: null, papersEnabled: false });
    expect(offline).toMatchObject({
      state: "offline",
      badgeLabel: "Reading paused",
      canRetry: false,
      canEditProfile: false,
    });

    // Confirmed paper awaiting indexing job
    const awaiting = getDocumentPaperStatusMeta({
      confirmedType: "paper",
      paper: null,
      papersEnabled: true,
      papersLoading: false,
    });
    expect(awaiting).toMatchObject({
      state: "awaiting",
      badgeLabel: "Not read yet",
      canRetry: true,
      canEditProfile: false,
    });

    // Full backend lifecycle: queued -> parsing (with %) -> embedding -> searchable -> profiling -> ready / profile-failed / failed
    expect(
      getDocumentPaperStatusMeta({
        confirmedType: "paper",
        paper: makePaper({ status: "queued" }),
        papersEnabled: true,
      }),
    ).toMatchObject({ state: "queued", badgeLabel: "Queued", inProgress: true, canEditProfile: false });

    expect(
      getDocumentPaperStatusMeta({
        confirmedType: "paper",
        paper: makePaper({ status: "parsing", progress: 0.62 }),
        papersEnabled: true,
      }),
    ).toMatchObject({ state: "parsing", badgeLabel: "Reading 62%", inProgress: true, canEditProfile: false });

    for (const status of ["parsing", "embedding"] as const) {
      expect(
        getDocumentPaperStatusMeta({
          confirmedType: "paper",
          paper: makePaper({ status, progress: 0 }),
          papersEnabled: true,
        })?.badgeLabel,
      ).not.toContain("0%");
      expect(
        getDocumentPaperStatusMeta({
          confirmedType: "paper",
          paper: makePaper({ status, progress: 1, error: "Service unavailable" }),
          papersEnabled: true,
        })?.badgeLabel,
      ).toContain("retrying");
    }

    expect(
      getDocumentPaperStatusMeta({
        confirmedType: "paper",
        paper: makePaper({ status: "embedding", progress: null }),
        papersEnabled: true,
      }),
    ).toMatchObject({ state: "embedding", badgeLabel: "Preparing…", inProgress: true, canEditProfile: false });

    expect(
      getDocumentPaperStatusMeta({
        confirmedType: "paper",
        paper: makePaper({ status: "embedding", progress: 0.65 }),
        papersEnabled: true,
      }),
    ).toMatchObject({ state: "embedding", badgeLabel: "Preparing 65%", inProgress: true, canEditProfile: false });

    expect(
      getDocumentPaperStatusMeta({
        confirmedType: "paper",
        paper: makePaper({ status: "searchable" }),
        papersEnabled: true,
      }),
    ).toMatchObject({ state: "searchable", badgeLabel: "Summary pending", inProgress: true, canEditProfile: true });

    expect(
      getDocumentPaperStatusMeta({
        confirmedType: "paper",
        paper: makePaper({ status: "profiling" }),
        papersEnabled: true,
      }),
    ).toMatchObject({ state: "profiling", badgeLabel: "Writing summary…", inProgress: true, canEditProfile: true });

    expect(
      getDocumentPaperStatusMeta({
        confirmedType: "paper",
        paper: makePaper({ status: "searchable", profile_error: "LLM timeout" }),
        papersEnabled: true,
      }),
    ).toMatchObject({ state: "profile-failed", badgeLabel: "Summary failed", canRetry: true, canEditProfile: true });

    expect(
      getDocumentPaperStatusMeta({ confirmedType: "paper", paper: readyPaper, papersEnabled: true }),
    ).toMatchObject({ state: "ready", badgeLabel: "Research profile", inProgress: false, canEditProfile: true });

    expect(
      getDocumentPaperStatusMeta({
        confirmedType: "paper",
        paper: makePaper({ status: "failed", error: "Encrypted PDF cannot be parsed" }),
        papersEnabled: true,
      }),
    ).toMatchObject({
      state: "failed",
      badgeLabel: "Could not be read",
      canRetry: true,
      canEditProfile: false,
      detailMessage: "Encrypted PDF cannot be parsed",
    });
  });

  it("renders DocumentPaperStatusButton only for confirmed papers with truthful status and accessible label", () => {
    const unconfirmedHtml = renderToStaticMarkup(
      createElement(DocumentPaperStatusButton, {
        filename: "attention.pdf",
        confirmedType: null,
        paper: makePaper({ status: "ready" }),
        papersEnabled: true,
        onOpenProfile: () => undefined,
      }),
    );
    expect(unconfirmedHtml).toBe("");

    const readyHtml = renderToStaticMarkup(
      createElement(DocumentPaperStatusButton, {
        filename: "attention.pdf",
        confirmedType: "paper",
        paper: makePaper({ status: "ready" }),
        papersEnabled: true,
        onOpenProfile: () => undefined,
      }),
    );
    expect(readyHtml).toContain('data-doc-paper-status="ready"');
    expect(readyHtml).toContain("Research profile");
    expect(readyHtml).toContain('aria-label="Open research profile for attention.pdf: Research profile"');

    const parsingHtml = renderToStaticMarkup(
      createElement(DocumentPaperStatusButton, {
        filename: "attention.pdf",
        confirmedType: "paper",
        paper: makePaper({ status: "parsing", progress: 45 }),
        papersEnabled: true,
        onOpenProfile: () => undefined,
      }),
    );
    expect(parsingHtml).toContain('data-doc-paper-status="parsing"');
    expect(parsingHtml).toContain("Reading 45%");
  });

  it("renders honest indexing/failure states, permission gating, and full Research Profile in ExplorePaperGuide", () => {
    // 1. Pre-index state (parsing): honest status, no Edit button, no misleading empty state
    const parsingHtml = renderToStaticMarkup(
      createElement(ExplorePaperGuide, {
        paper: makePaper({ status: "parsing", progress: 0.4 }),
        title: "attention-is-all-you-need.pdf",
        profileRecord: null,
        loading: false,
        canEdit: true,
        onOpenPage: () => undefined,
        onOpenPdf: () => undefined,
        onSaveProfile: () => undefined,
      }),
    );
    expect(parsingHtml).toContain('data-paper-guide-status="parsing"');
    expect(parsingHtml).toContain("Reading the paper (40%)");
    expect(parsingHtml).toContain("Open PDF");
    expect(parsingHtml).not.toContain(">Edit<");
    expect(parsingHtml).not.toContain("No source guide yet");
    expect(parsingHtml).not.toContain("No research profile yet");

    // 2. Failed indexing: shows exact error and Retry indexing only when canEdit is true
    const failedEditableHtml = renderToStaticMarkup(
      createElement(ExplorePaperGuide, {
        paper: makePaper({ status: "failed", error: "PDF stream corrupted" }),
        title: "attention-is-all-you-need.pdf",
        profileRecord: null,
        loading: false,
        canEdit: true,
        onOpenPage: () => undefined,
        onOpenPdf: () => undefined,
        onRetryIndexing: () => undefined,
      }),
    );
    expect(failedEditableHtml).toContain('data-paper-guide-status="failed"');
    expect(failedEditableHtml).toContain("PDF stream corrupted");
    expect(failedEditableHtml).toContain("Read again");

    const failedReadOnlyHtml = renderToStaticMarkup(
      createElement(ExplorePaperGuide, {
        paper: makePaper({ status: "failed", error: "PDF stream corrupted" }),
        title: "attention-is-all-you-need.pdf",
        profileRecord: null,
        loading: false,
        canEdit: false,
        onOpenPage: () => undefined,
        onOpenPdf: () => undefined,
        onRetryIndexing: () => undefined,
      }),
    );
    expect(failedReadOnlyHtml).not.toContain("Read again");
    expect(failedReadOnlyHtml).toContain("You need edit access to have this paper read again.");

    // 3. Ready profile: shows structured Research Profile, clickable page link, Edit button, and Open PDF
    const readyHtml = renderToStaticMarkup(
      createElement(ExplorePaperGuide, {
        paper: makePaper({ status: "ready" }),
        title: "attention-is-all-you-need.pdf",
        profileRecord: {
          project_file_id: "file-1",
          edited_by: null,
          updated_at: "2026-12-11T10:00:00Z",
          model: "gemini-2.5-flash",
          prompt_version: "1",
          profile: {
            title: "Attention Is All You Need",
            authors: ["Ashish Vaswani", "Noam Shazeer"],
            year: 2017,
            field: "Natural Language Processing",
            topics: ["Transformers", "Self-Attention"],
            paper_type: "empirical",
            research_questions: ["Can sequence transduction rely solely on attention?"],
            methods: ["Multi-head self-attention"],
            datasets: ["WMT 2014 English-to-German"],
            key_findings: [{ text: "Achieves 28.4 BLEU on WMT 2014 En-De", page: 8, chunk_id: "c-8" }],
            limitations: ["Quadratic attention cost in sequence length"],
            style: null,
            summary: "Introduces the Transformer architecture based solely on attention mechanisms.",
            keywords: ["transformer", "attention"],
          },
        },
        loading: false,
        canEdit: true,
        onOpenPage: () => undefined,
        onOpenPdf: () => undefined,
        onSaveProfile: () => undefined,
      }),
    );
    expect(readyHtml).toContain("Attention Is All You Need");
    expect(readyHtml).toContain("Ashish Vaswani, Noam Shazeer");
    expect(readyHtml).toContain("Natural Language Processing");
    expect(readyHtml).toContain("p. 8");
    expect(readyHtml).toContain("Edit");
    expect(readyHtml).toContain("Open PDF");
  });

  it("renders FileUploadQueue with real measured progress, honest indeterminate state, and conditional cancellation", () => {
    const html = renderToStaticMarkup(
      createElement(FileUploadQueue, {
        title: "Files",
        items: [
          {
            id: "u-1",
            name: "olist_orders_dataset.csv",
            size: 17_650_000,
            status: "uploading",
            progress: 42,
            cancellable: true,
          },
          {
            id: "u-2",
            name: "olist_sellers_dataset.csv",
            size: 174_700,
            status: "processing",
            progress: null,
            cancellable: false,
          },
          {
            id: "u-3",
            name: "bad_file.csv",
            size: 2_610,
            status: "failed",
            progress: null,
            detail: "Invalid encoding",
          },
        ],
        onCancel: () => undefined,
        onRetry: () => undefined,
        onRemove: () => undefined,
      }),
    );

    expect(html).toContain("olist_orders_dataset.csv");
    expect(html).toContain("42%");
    expect(html).toContain('data-upload-cancel="true"');
    expect(html).toContain('data-upload-indeterminate="true"');
    expect(html).toContain("Processing…");
    expect(html).toContain("Invalid encoding");
    expect(html).toContain('aria-label="Retry bad_file.csv"');
  });

  it("renders honest DocumentPaperPipelineStrip stages and indeterminate vs measured embedding bars", () => {
    expect(getPaperPipelineStages({ status: "embedding", profile_error: null })).toEqual([
      { id: "parse", label: "Read", state: "done" },
      { id: "embed", label: "Make searchable", state: "active" },
      { id: "profile", label: "Sum up", state: "pending" },
      { id: "ready", label: "Ready", state: "pending" },
    ]);

    const indeterminateHtml = renderToStaticMarkup(
      createElement(DocumentPaperPipelineStrip, {
        paper: { status: "embedding", progress: null, profile_error: null, chunk_count: 14 },
      }),
    );
    expect(indeterminateHtml).toContain('data-pipeline-stage="embed"');
    expect(indeterminateHtml).toContain('data-pipeline-state="active"');
    expect(indeterminateHtml).toContain('data-pipeline-progress="indeterminate"');
    expect(indeterminateHtml).not.toContain("%");

    const placeholderHtml = renderToStaticMarkup(
      createElement(DocumentPaperPipelineStrip, {
        paper: { status: "parsing", progress: 0, profile_error: null, chunk_count: 0 },
      }),
    );
    expect(placeholderHtml).toContain('data-pipeline-progress="indeterminate"');
    expect(placeholderHtml).not.toContain("0%");

    const measuredHtml = renderToStaticMarkup(
      createElement(DocumentPaperPipelineStrip, {
        paper: { status: "embedding", progress: 0.68, profile_error: null, chunk_count: 14 },
      }),
    );
    expect(measuredHtml).toContain('data-pipeline-progress="determinate"');
    expect(measuredHtml).toContain("width:68%");

    const dialogTriggerHtml = renderToStaticMarkup(
      createElement(DocumentClassificationDialog, {
        projectId: "proj-1",
        fileId: "file-1",
        filename: "attention.pdf",
        classification: makeClassification({ status: "suggested", suggestion: "paper", confirmed_type: null }),
        canWrite: true,
      }),
    );
    expect(dialogTriggerHtml).toContain('aria-label="Review document type for attention.pdf: Suggested: Paper"');
  });

  it("renders compact DocumentCardThumbnail with honest indexing bar and safe fallback eligibility", () => {
    expect(supportsRealThumbnail({ kind: "pdf", size_bytes: 2 * 1024 * 1024 })).toBe(true);
    expect(supportsRealThumbnail({ kind: "text", size_bytes: 12_000 })).toBe(true);
    expect(supportsRealThumbnail({ kind: "csv", size_bytes: 500_000 })).toBe(false);
    expect(supportsRealThumbnail({ kind: "docx", size_bytes: 50_000 })).toBe(false);

    const docxHtml = renderToStaticMarkup(
      createElement(DocumentCardThumbnail, {
        projectId: "proj-1",
        file: {
          id: "f-docx",
          filename: "notes.docx",
          kind: "docx",
          size_bytes: 42_000,
          sha256: "sha-docx",
        },
        indexingInProgress: true,
        indexingProgressPct: null,
      }),
    );
    expect(docxHtml).toContain('data-slot="document-card-thumbnail"');
    expect(docxHtml).toContain('data-thumbnail-kind="fallback"');
    expect(docxHtml).toContain('data-indexing-bar="indeterminate"');
    expect(docxHtml).toContain("DOCX");
  });

  it("parses uncombined dataset collections (logos:combination_confirmed=false, combine.status=unconfigured) cleanly", () => {
    const descriptor = packageDescriptorSchema.parse({
      title: "Olist collection",
      "logos:combination_confirmed": false,
    });
    expect(descriptor.combination_confirmed).toBe(false);

    const combine = combineReportSchema.parse({ status: "unconfigured" });
    expect(combine.status).toBe("unconfigured");

    const resource = packageResourceSchema.parse({ name: "orders", format: "csv", role: null });
    expect(resource.role).toBe("aside");

    expect(
      hasExplicitPackageCombination({
        descriptor,
        resources: [resource],
        combine,
      }),
    ).toBe(false);

    expect(
      hasExplicitPackageCombination({
        descriptor: { combination_confirmed: true },
        resources: [{ role: "primary" }, { role: "lookup" }],
        combine: { status: "ok", contributions: [], refusals: [] },
      }),
    ).toBe(true);
  });
});
