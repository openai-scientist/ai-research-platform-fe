import type { ExploreStep } from "@/lib/api/services/fetch-explore";
import {
  type ExploreAnsweredFrom,
  type ExploreAskScope,
  normalizeBboxInput,
  normalizePositionedBboxesInput,
  normalizeSinglePositionedBbox,
  type PaperAnswerPayload,
  type PaperBbox,
  type PaperCitation,
  type PaperCitationSupport,
  type PaperIndexItem,
  type PaperPositionedBbox,
  type PaperSourceSnapshotEntry,
} from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";
import { displayFilename } from "@/lib/display-filename";
import { ApiError } from "@/types/api";

export const PAPER_AI_NOTICE = "Indexed documents are processed by third-party AI services.";

export const INDEXABLE_PAPER_FILE_KINDS = new Set<string>(["pdf", "docx", "text"]);

export const PAPER_UPLOAD_ACCEPT =
  ".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown";

export const UNSUPPORTED_STEP_FALLBACK_MESSAGE =
  "This question needs both data and papers, which is not supported yet. Ask about one of them.";

export interface ActivePaperCitationTarget {
  stepId: string | null;
  n: number | null;
  paperId?: string | null;
  projectFileId: string;
  title: string;
  page: number;
  bbox: PaperBbox | null;
  bboxes?: PaperBbox[];
  positionedBboxes?: PaperPositionedBbox[];
  pageWidthPt?: number | null;
  pageHeightPt?: number | null;
  quote: string;
  filename?: string | null;
  locator?: PaperCitation["locator"];
  support?: PaperCitationSupport | null;
  confirmed: boolean;
  /** Which view to emphasize when opening the Paper tab (`"guide"` from Sources, `"pdf"` from citation/page link). */
  viewMode?: "guide" | "pdf";
}

export type CitationTextSegment =
  | { kind: "text"; text: string }
  | { kind: "citation"; n: number; citation: PaperCitation };

export interface PdfViewportMetrics {
  /** Intrinsic PDF page width in PDF points (72 DPI, e.g. 612 for US Letter or 595.28 for A4). */
  pageWidthPt: number;
  /** Intrinsic PDF page height in PDF points (72 DPI, e.g. 792 for US Letter or 841.89 for A4). */
  pageHeightPt: number;
  /** Rendered canvas/page width in CSS pixels. */
  renderedWidth: number;
  /** Rendered canvas/page height in CSS pixels. */
  renderedHeight: number;
  /** Optional PDF page rotation in degrees (0, 90, 180, 270) from PDF.js. */
  rotation?: number;
  /** Optional unrotated PDF MediaBox/CropBox `[x0, y0, x1, y1]` from `page.view`. */
  viewBox?: [number, number, number, number];
  /** Optional PDF.js `PageViewport.convertToViewportRectangle` bound to the current scale & rotation. */
  convertToViewportRectangle?: (pdfRect: [number, number, number, number]) => number[];
}

export interface ScaledPdfHighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export type PaperStatusDotTone = "muted" | "working" | "pending" | "ready" | "error";

export interface PaperStatusMeta {
  tone: PaperStatusDotTone;
  label: string;
  checkable: boolean;
  inProgress: boolean;
  profilePending: boolean;
  profileFailed: boolean;
}

export interface StepSourceSnapshot {
  fileIds: string[];
  entriesByFileId: Map<string, { sha256: string | null; pipeline_version: string | null }>;
}

/** True when a file selected for paper upload has a supported extension (pdf, docx, txt, md). */
export function isPaperUploadFileAccepted(file: Pick<File, "name">): boolean {
  const lower = file.name.trim().toLowerCase();
  return lower.endsWith(".pdf") || lower.endsWith(".docx") || lower.endsWith(".txt") || lower.endsWith(".md");
}

/** True when the backend signals that the Papers integration is turned off (503 `PAPERS_OFF`). */
export function isPapersDisabledError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.code === "PAPERS_OFF" || error.status === 503;
}

/**
 * Determines whether the Papers group and paper UI should be shown:
 * hidden whenever `GET /projects/{p}/papers` reports `enabled: false` OR fails with 503 `PAPERS_OFF`.
 */
export function isPapersFeatureEnabled(input: {
  papersEnabled: boolean | null | undefined;
  papersQueryError: unknown;
}): boolean {
  if (input.papersEnabled === false) return false;
  if (isPapersDisabledError(input.papersQueryError)) return false;
  return true;
}

/**
 * Infers the `scope` parameter sent to `POST /explore/sessions/{s}/ask` (Amendment F2):
 * - both datasets and papers checked -> user's segmented control selection (`preferredScope`, default `"auto"`)
 * - only papers checked -> `"papers"`
 * - only datasets checked (or neither) -> `"data"`
 */
export function inferAskScope(input: {
  hasDatasets: boolean;
  hasPapers: boolean;
  preferredScope: ExploreAskScope;
}): ExploreAskScope {
  if (input.hasDatasets && input.hasPapers) {
    return input.preferredScope;
  }
  if (input.hasPapers) {
    return "papers";
  }
  return "data";
}

/** Segmented control (`Auto | Data | Papers`) is shown only when the session has both datasets and papers checked. */
export function shouldShowScopeSelector(input: { hasDatasets: boolean; hasPapers: boolean }): boolean {
  return input.hasDatasets && input.hasPapers;
}

/** Formats the composer placeholder describing the checked sources (e.g. `"Ask about 1 dataset and 2 papers…"`). */
export function formatCheckedSourcesPlaceholder(input: {
  datasetCount: number;
  paperCount: number;
  mode?: "answer" | "report";
}): string {
  const { datasetCount, paperCount, mode = "answer" } = input;
  const datasetPart = datasetCount > 0 ? `${datasetCount} ${datasetCount === 1 ? "dataset" : "datasets"}` : null;
  const paperPart = paperCount > 0 ? `${paperCount} ${paperCount === 1 ? "document" : "documents"}` : null;

  if (!datasetPart && !paperPart) {
    return "Add a dataset or document first, then ask your question…";
  }
  if (datasetPart && paperPart) {
    return `Ask about ${datasetPart} and ${paperPart}…`;
  }
  if (datasetPart) {
    return mode === "report" ? `Ask for a multi-chart report on ${datasetPart}…` : `Ask about ${datasetPart}…`;
  }
  return `Ask about ${paperPart}…`;
}

export function isPaperAnswerStep(step: Pick<ExploreStep, "kind"> | null | undefined): boolean {
  return step?.kind === "paper_answer";
}

export function isUnsupportedStep(step: Pick<ExploreStep, "status"> | null | undefined): boolean {
  return step?.status === "unsupported";
}

/** Resolves which branch answered a step (`"data" | "papers" | null`) for the answer chip & re-ask control. */
export function getStepAnsweredFrom(step: ExploreStep | null | undefined): ExploreAnsweredFrom | null {
  if (!step) return null;
  if (step.status === "unsupported" || step.status === "running" || step.status === "cancelled") {
    return null;
  }
  const explicit = step.answered_from ?? step.payload?.answered_from ?? step.paper_answer?.answered_from ?? null;
  if (explicit === "data" || explicit === "papers") {
    return explicit;
  }
  if (step.kind === "paper_answer") return "papers";
  if (step.status === "ok") return "data";
  return null;
}

/**
 * Extracts normalized `{ answer, citations, not_found, answered_from, source_file_ids, sources_snapshot, retrieval }`
 * from a `paper_answer` step, supporting both top-level step fields and nested `payload` / `paper_answer` objects.
 */
export function getPaperAnswerPayload(step: ExploreStep): PaperAnswerPayload {
  const nested = step.payload ?? step.paper_answer ?? null;
  const answer =
    (typeof step.answer === "string" && step.answer.length > 0 ? step.answer : null) ??
    nested?.answer ??
    step.explanation ??
    "";
  const citations =
    Array.isArray(step.citations) && step.citations.length > 0 ? step.citations : (nested?.citations ?? []);
  const notFound = typeof step.not_found === "boolean" ? step.not_found : Boolean(nested?.not_found);
  const answeredFrom = step.answered_from ?? nested?.answered_from ?? null;
  const sourceFileIds = step.source_file_ids ?? nested?.source_file_ids;
  const sourceHashes = step.source_hashes ?? nested?.source_hashes;
  const sourcesSnapshot = step.sources_snapshot ?? nested?.sources_snapshot;
  const snapshot = step.snapshot ?? nested?.snapshot ?? null;
  const retrieval = step.retrieval ?? nested?.retrieval ?? null;
  return {
    answer,
    citations,
    not_found: notFound,
    ...(nested?.clarification !== undefined ? { clarification: nested.clarification } : {}),
    answered_from: answeredFrom,
    ...(sourceFileIds ? { source_file_ids: sourceFileIds } : {}),
    ...(sourceHashes !== undefined ? { source_hashes: sourceHashes } : {}),
    ...(sourcesSnapshot ? { sources_snapshot: sourcesSnapshot } : {}),
    ...(snapshot ? { snapshot } : {}),
    retrieval,
  };
}

/** Extracts the immutable source snapshot recorded on a `paper_answer` step at ask time (Amendment F4). */
export function getStepSourceSnapshot(step: ExploreStep): StepSourceSnapshot {
  const payload = getPaperAnswerPayload(step);
  let rawSnapshot: Record<string, unknown> | null = null;
  if (payload.snapshot && typeof payload.snapshot === "object") {
    rawSnapshot = payload.snapshot;
  } else if (step.snapshot && typeof step.snapshot === "object") {
    rawSnapshot = step.snapshot;
  }

  const entriesByFileId = new Map<string, { sha256: string | null; pipeline_version: string | null }>();
  const orderedIds: string[] = [];
  const addId = (id: string) => {
    if (!id) return;
    if (!entriesByFileId.has(id)) {
      orderedIds.push(id);
      entriesByFileId.set(id, { sha256: null, pipeline_version: null });
    }
  };

  const addSnapshotEntries = (entries: readonly PaperSourceSnapshotEntry[] | undefined) => {
    if (!entries) return;
    for (const entry of entries) {
      addId(entry.project_file_id);
      const current = entriesByFileId.get(entry.project_file_id);
      if (current) {
        entriesByFileId.set(entry.project_file_id, {
          sha256: entry.sha256 ?? current.sha256,
          pipeline_version: entry.pipeline_version ?? current.pipeline_version,
        });
      }
    }
  };

  for (const id of payload.source_file_ids ?? []) addId(id);
  if (rawSnapshot && Array.isArray(rawSnapshot.source_file_ids)) {
    for (const id of rawSnapshot.source_file_ids) {
      if (typeof id === "string") addId(id);
    }
  }

  addSnapshotEntries(payload.sources_snapshot);
  if (rawSnapshot && Array.isArray(rawSnapshot.sources)) {
    for (const rawEntry of rawSnapshot.sources) {
      if (rawEntry && typeof rawEntry === "object") {
        const rec = rawEntry as Record<string, unknown>;
        let fid: string | null = null;
        if (typeof rec.project_file_id === "string" && rec.project_file_id) fid = rec.project_file_id;
        else if (typeof rec.file_id === "string" && rec.file_id) fid = rec.file_id;
        if (fid === null) continue;
        addId(fid);
        const current = entriesByFileId.get(fid);
        entriesByFileId.set(fid, {
          sha256: typeof rec.sha256 === "string" ? rec.sha256 : (current?.sha256 ?? null),
          pipeline_version:
            typeof rec.pipeline_version === "string" ? rec.pipeline_version : (current?.pipeline_version ?? null),
        });
      }
    }
  }

  const hashesRecord =
    payload.source_hashes ??
    (rawSnapshot?.source_hashes && typeof rawSnapshot.source_hashes === "object"
      ? (rawSnapshot.source_hashes as Record<string, unknown>)
      : null);
  if (hashesRecord) {
    for (const [fid, hash] of Object.entries(hashesRecord)) {
      addId(fid);
      if (typeof hash === "string" && hash.trim()) {
        const current = entriesByFileId.get(fid);
        entriesByFileId.set(fid, {
          sha256: hash,
          pipeline_version: current?.pipeline_version ?? null,
        });
      }
    }
  }

  // Fallback to cited file IDs when explicit snapshot ids weren't recorded on legacy steps.
  if (orderedIds.length === 0) {
    for (const citation of payload.citations) {
      addId(citation.project_file_id);
    }
  }

  return { fileIds: orderedIds, entriesByFileId };
}

/**
 * True when any paper in the step's ask-time snapshot was removed from the index or reindexed since the step ran.
 * Returns `false` while the project papers query is still loading so we never flash false notices.
 */
export function hasStepSourcesChanged(
  step: ExploreStep,
  papersByFileId: ReadonlyMap<string, PaperIndexItem> | undefined,
  papersLoaded: boolean,
): boolean {
  if (!papersLoaded || !papersByFileId) return false;
  const snapshot = getStepSourceSnapshot(step);
  if (snapshot.fileIds.length === 0) return false;

  const stepCreatedMs = Date.parse(step.created_at);

  for (const fileId of snapshot.fileIds) {
    const current = papersByFileId.get(fileId);
    if (!current || current.status === "deleting") {
      return true;
    }
    const recorded = snapshot.entriesByFileId.get(fileId);
    if (recorded?.sha256 && current.sha256 && recorded.sha256 !== current.sha256) {
      return true;
    }
    if (
      recorded?.pipeline_version &&
      current.pipeline_version &&
      recorded.pipeline_version !== current.pipeline_version
    ) {
      return true;
    }
    if (!recorded?.sha256 && current.indexed_at && Number.isFinite(stepCreatedMs)) {
      const indexedMs = Date.parse(current.indexed_at);
      if (Number.isFinite(indexedMs) && indexedMs > stepCreatedMs + 1_000) {
        return true;
      }
    }
  }

  return false;
}

/** The file name the researcher knows: the one it was uploaded with, not the one it was given from its content. */
export function paperFileName(paper: Pick<PaperIndexItem, "filename" | "uploaded_filename">): string {
  return paper.uploaded_filename?.trim() || paper.filename?.trim() || "";
}

/** Both names of the file, in small letters, to search in. */
export function paperFileNames(paper: Pick<PaperIndexItem, "filename" | "uploaded_filename">): string {
  return `${paper.filename ?? ""} ${paper.uploaded_filename ?? ""}`.toLowerCase();
}

export function getPaperDisplayTitle(
  paper:
    | Pick<PaperIndexItem, "title" | "filename" | "project_file_id" | "profile_preview" | "display_name">
    | null
    | undefined,
): string {
  if (!paper) return "Untitled document";
  if (paper.display_name?.trim()) return paper.display_name.trim();
  const title = paper.title?.trim() || paper.profile_preview?.title?.trim();
  if (title && title !== paper.filename?.trim()) return title;
  return paper.filename?.trim() ? displayFilename(paper.filename.trim()) : title || "Untitled document";
}

export function getCitationDisplayTitle(
  citation: Pick<PaperCitation, "title" | "paper" | "filename" | "project_file_id">,
  papersByFileId?: ReadonlyMap<string, PaperIndexItem>,
): string {
  const direct = citation.title?.trim() || citation.paper?.trim();
  if (direct && direct !== citation.filename?.trim()) return direct;
  if (citation.filename?.trim()) return displayFilename(citation.filename.trim());
  if (direct) return direct;
  const matched = papersByFileId?.get(citation.project_file_id);
  if (matched) return getPaperDisplayTitle(matched);
  return citation.project_file_id;
}

/** Formats the compact profile preview line shown under each paper in Sources (e.g. `"NLP · dense retrieval, QA"`). */
export function formatPaperProfilePreviewLine(
  paper: Pick<PaperIndexItem, "profile_preview"> | null | undefined,
): string | null {
  const preview = paper?.profile_preview;
  if (!preview) return null;
  const parts: string[] = [];
  const field = preview.field?.trim();
  if (field) parts.push(field);
  const topics = preview.topics.map((t) => t.trim()).filter(Boolean);
  if (topics.length > 0) {
    parts.push(topics.slice(0, 2).join(", "));
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * The current backend uses 0 as a placeholder and 1 only after indexing is searchable.
 * During an active phase neither is a measured percentage; accept only intermediate values.
 */
export function formatPaperProgress(progress: number | null | undefined): number | null {
  if (typeof progress !== "number" || !Number.isFinite(progress)) return null;
  if (progress <= 0 || progress === 1 || progress >= 100) return null;
  const pct = progress <= 1 ? progress * 100 : progress;
  const rounded = Math.round(pct);
  return rounded > 0 && rounded < 100 ? rounded : null;
}

/** Derives status dot tone, label, checkability, and profile pending/error flags (Amendment F1). */
export function getPaperStatusMeta(
  paper: Pick<PaperIndexItem, "status" | "progress" | "profile_error" | "document_type">,
): PaperStatusMeta {
  const hasProfileError = Boolean(paper.profile_error?.trim());
  // Only a paper gets a profile: for any other document, being searchable is the end of the road.
  if (paper.document_type === "document" && (paper.status === "searchable" || paper.status === "ready")) {
    return {
      tone: "ready",
      label: "Ready",
      checkable: true,
      inProgress: false,
      profilePending: false,
      profileFailed: false,
    };
  }
  switch (paper.status) {
    case "ready":
      return {
        tone: "ready",
        label: "Ready",
        checkable: true,
        inProgress: false,
        profilePending: false,
        profileFailed: hasProfileError,
      };
    case "profiling":
      return {
        tone: "working",
        label: "Summary pending",
        checkable: true,
        inProgress: true,
        profilePending: true,
        profileFailed: false,
      };
    case "searchable":
      return {
        tone: hasProfileError ? "ready" : "pending",
        label: hasProfileError ? "Searchable" : "Summary pending",
        checkable: true,
        inProgress: !hasProfileError,
        profilePending: !hasProfileError,
        profileFailed: hasProfileError,
      };
    case "embedding":
      return {
        tone: "working",
        label: "Preparing",
        checkable: false,
        inProgress: true,
        profilePending: false,
        profileFailed: false,
      };
    case "parsing": {
      const pct = formatPaperProgress(paper.progress);
      return {
        tone: "working",
        label: pct !== null ? `Reading ${pct}%` : "Reading",
        checkable: false,
        inProgress: true,
        profilePending: false,
        profileFailed: false,
      };
    }
    case "queued":
      return {
        tone: "muted",
        label: "Queued",
        checkable: false,
        inProgress: true,
        profilePending: false,
        profileFailed: false,
      };
    case "failed":
      return {
        tone: "error",
        label: "Failed",
        checkable: false,
        inProgress: false,
        profilePending: false,
        profileFailed: false,
      };
    case "deleting":
      return {
        tone: "muted",
        label: "Removing",
        checkable: false,
        inProgress: false,
        profilePending: false,
        profileFailed: false,
      };
    default:
      return {
        tone: "muted",
        label: String(paper.status || "Queued"),
        checkable: false,
        inProgress: false,
        profilePending: false,
        profileFailed: false,
      };
  }
}

export function hasInProgressPapers(
  papers: readonly Pick<PaperIndexItem, "status" | "progress" | "profile_error">[],
): boolean {
  return papers.some((paper) => getPaperStatusMeta(paper).inProgress);
}

/** A paper can be checked in Sources from `searchable` onward (`searchable`, `profiling`, `ready`) per Amendment F1. */
export function isPaperSelectable(
  paper: Pick<PaperIndexItem, "status" | "progress" | "profile_error"> | null | undefined,
): boolean {
  if (!paper) return false;
  return getPaperStatusMeta(paper).checkable;
}

/**
 * A document a data question may consult. A plain-text one (a data dictionary, notes) is read from
 * the file itself, so it does not wait for its search index.
 */
export function isReferenceSelectable(
  paper: Pick<PaperIndexItem, "status" | "progress" | "profile_error" | "filename"> | null | undefined,
): boolean {
  if (!paper || paper.status === "deleting") return false;
  return isPaperSelectable(paper) || /\.(txt|md|markdown)$/i.test(paper.filename ?? "");
}

/** The references a reopened analysis had: those of its last data question. A follow-up needs the same ones. */
export function lastReferences(
  steps: readonly { kind?: string; reference_documents?: Array<{ project_file_id: string }> }[],
): string[] {
  const asked = steps.findLast((step) => step.kind !== "paper_answer" && step.reference_documents);
  return asked?.reference_documents?.map((document) => document.project_file_id) ?? [];
}

/** Filters project files to pdf/docx/text documents not yet indexed in `papers`. */
export function filterIndexableProjectFiles(
  files: readonly ProjectFileItem[],
  indexedPapers: readonly Pick<PaperIndexItem, "project_file_id">[],
): ProjectFileItem[] {
  const indexedIds = new Set(indexedPapers.map((paper) => paper.project_file_id));
  return files.filter((file) => {
    if (indexedIds.has(file.id)) return false;
    if (INDEXABLE_PAPER_FILE_KINDS.has(file.kind)) return true;
    const lower = file.filename.toLowerCase();
    return lower.endsWith(".pdf") || lower.endsWith(".docx") || lower.endsWith(".txt") || lower.endsWith(".md");
  });
}

/** Builds a lookup map from citation index `n` to `PaperCitation`, preserving first occurrence per `n`. */
export function buildCitationMap(citations: readonly PaperCitation[]): Map<number, PaperCitation> {
  const map = new Map<number, PaperCitation>();
  for (const citation of citations) {
    if (!map.has(citation.n)) {
      map.set(citation.n, citation);
    }
  }
  return map;
}

/**
 * Splits a text run into literal text segments and mapped inline citation chips `[n]`.
 * Unknown `[n]` markers (not present in `citations`) are kept intact as plain text.
 */
export function parseCitationTokens(
  text: string,
  citationsOrMap: readonly PaperCitation[] | ReadonlyMap<number, PaperCitation>,
): CitationTextSegment[] {
  if (!text) return [];
  const citationMap = Array.isArray(citationsOrMap)
    ? buildCitationMap(citationsOrMap)
    : (citationsOrMap as ReadonlyMap<number, PaperCitation>);
  if (citationMap.size === 0) {
    return [{ kind: "text", text }];
  }

  const segments: CitationTextSegment[] = [];
  const regex = /\[(\d+)\]/g;
  let lastIndex = 0;

  for (const match of text.matchAll(regex)) {
    const matchIndex = match.index ?? 0;
    const num = Number.parseInt(match[1], 10);
    const citation = citationMap.get(num);
    if (!citation) {
      continue;
    }

    if (matchIndex > lastIndex) {
      segments.push({ kind: "text", text: text.slice(lastIndex, matchIndex) });
    }
    segments.push({ kind: "citation", n: num, citation });
    lastIndex = matchIndex + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ kind: "text", text: text.slice(lastIndex) });
  }

  return segments;
}

/** Returns all normalized `[x0, y0, x1, y1]` boxes for a citation, supporting 4-tuple, raw 5-tuple, and legacy `bbox`. */
export function getCitationBboxes(
  citation: { bbox?: unknown; bboxes?: unknown; positioned_bboxes?: unknown } | null | undefined,
): PaperBbox[] {
  if (!citation) return [];
  const positioned = getCitationPositionedBboxes({
    page: null,
    bbox: citation.bbox,
    bboxes: citation.bboxes,
    positioned_bboxes: citation.positioned_bboxes,
  });
  return positioned.map((entry) => entry.rect);
}

/**
 * Returns page-tagged 4-tuple bboxes for a citation so the PDF viewer can filter highlights by `currentPage`.
 * Defensively normalizes raw backend 5-tuples `[page, x0, y0, x1, y1]`, 4-tuples `[x0, y0, x1, y1]`,
 * and `{ page, rect }` / `{ page, x0, y0, x1, y1 }` entries even when a step bypassed Zod parsing.
 */
export function getCitationPositionedBboxes(
  citation: { page?: number | null; bbox?: unknown; bboxes?: unknown; positioned_bboxes?: unknown } | null | undefined,
): PaperPositionedBbox[] {
  if (!citation) return [];
  const fallbackPage =
    typeof citation.page === "number" && Number.isFinite(citation.page) && citation.page >= 1
      ? Math.trunc(citation.page)
      : null;

  const fromPositioned = normalizePositionedBboxesInput(citation.positioned_bboxes);
  if (fromPositioned.length > 0) {
    return fromPositioned.map((entry) => ({
      page: entry.page ?? fallbackPage,
      rect: entry.rect,
    }));
  }

  const fromBboxes = normalizePositionedBboxesInput(citation.bboxes);
  if (fromBboxes.length > 0) {
    return fromBboxes.map((entry) => ({
      page: entry.page ?? fallbackPage,
      rect: entry.rect,
    }));
  }

  const single = normalizeSinglePositionedBbox(citation.bbox);
  if (single) {
    return [{ page: single.page ?? fallbackPage, rect: single.rect }];
  }

  const legacyRect = normalizeBboxInput(citation.bbox);
  return legacyRect ? [{ page: fallbackPage, rect: legacyRect }] : [];
}

/** Filters page-tagged bboxes for a given 1-based PDF page (falling back to `fallbackPage` when page is null). */
export function filterBboxesForPage(
  positioned: readonly PaperPositionedBbox[],
  currentPage: number,
  fallbackPage: number,
): PaperBbox[] {
  const out: PaperBbox[] = [];
  for (const entry of positioned) {
    const normalized = normalizeSinglePositionedBbox(entry);
    if (!normalized) continue;
    const boxPage = normalized.page ?? fallbackPage;
    if (boxPage === currentPage) {
      out.push(normalized.rect);
    }
  }
  return out;
}

/**
 * Scales a `[x0, y0, x1, y1]` bounding box in PDF points (top-left origin)
 * onto the rendered PDF page viewport in CSS pixels and percentages.
 * Uses the PDF.js viewport transform when available for rotated pages or non-zero MediaBox origins.
 */
export function scalePdfBbox(
  bbox: PaperBbox | readonly number[] | null | undefined,
  viewport: PdfViewportMetrics,
): ScaledPdfHighlightRect | null {
  const normalized = normalizeSinglePositionedBbox(bbox);
  if (!normalized) return null;
  const {
    pageWidthPt,
    pageHeightPt,
    renderedWidth,
    renderedHeight,
    rotation = 0,
    viewBox,
    convertToViewportRectangle,
  } = viewport;
  if (
    !Number.isFinite(pageWidthPt) ||
    !Number.isFinite(pageHeightPt) ||
    !Number.isFinite(renderedWidth) ||
    !Number.isFinite(renderedHeight) ||
    pageWidthPt <= 0 ||
    pageHeightPt <= 0 ||
    renderedWidth <= 0 ||
    renderedHeight <= 0
  ) {
    return null;
  }

  const [rawX0, rawY0, rawX1, rawY1] = normalized.rect;
  if (![rawX0, rawY0, rawX1, rawY1].every((v) => Number.isFinite(v))) return null;

  const normalizedRotation = ((rotation % 360) + 360) % 360;
  if (convertToViewportRectangle && viewBox && viewBox.length === 4) {
    const [vx0, vy0, vx1, vy1] = viewBox;
    const rawPageW = Math.abs(vx1 - vx0);
    const rawPageH = Math.abs(vy1 - vy0);
    const matchesUnrotatedMediaBox =
      normalizedRotation === 0 || (Math.abs(pageWidthPt - rawPageW) <= 2 && Math.abs(pageHeightPt - rawPageH) <= 2);

    if (matchesUnrotatedMediaBox && rawPageW > 0 && rawPageH > 0) {
      // Top-left PDF points -> PDF user-space (bottom-left origin relative to viewBox)
      const scalePtX = rawPageW / pageWidthPt;
      const scalePtY = rawPageH / pageHeightPt;
      const pdfX0 = vx0 + Math.min(rawX0, rawX1) * scalePtX;
      const pdfX1 = vx0 + Math.max(rawX0, rawX1) * scalePtX;
      const pdfYTop = vy1 - Math.min(rawY0, rawY1) * scalePtY;
      const pdfYBottom = vy1 - Math.max(rawY0, rawY1) * scalePtY;
      const transformed = convertToViewportRectangle([pdfX0, pdfYBottom, pdfX1, pdfYTop]);
      if (transformed.length === 4 && transformed.every((n) => Number.isFinite(n))) {
        const left = Math.max(0, Math.min(renderedWidth, Math.min(transformed[0], transformed[2])));
        const right = Math.max(0, Math.min(renderedWidth, Math.max(transformed[0], transformed[2])));
        const top = Math.max(0, Math.min(renderedHeight, Math.min(transformed[1], transformed[3])));
        const bottom = Math.max(0, Math.min(renderedHeight, Math.max(transformed[1], transformed[3])));
        const width = right - left;
        const height = bottom - top;
        if (width <= 0 || height <= 0) return null;
        return {
          left,
          top,
          width,
          height,
          leftPct: (left / renderedWidth) * 100,
          topPct: (top / renderedHeight) * 100,
          widthPct: (width / renderedWidth) * 100,
          heightPct: (height / renderedHeight) * 100,
        };
      }
    }
  }

  const minX = Math.max(0, Math.min(pageWidthPt, Math.min(rawX0, rawX1)));
  const maxX = Math.max(0, Math.min(pageWidthPt, Math.max(rawX0, rawX1)));
  const minY = Math.max(0, Math.min(pageHeightPt, Math.min(rawY0, rawY1)));
  const maxY = Math.max(0, Math.min(pageHeightPt, Math.max(rawY0, rawY1)));

  const boxWidthPt = maxX - minX;
  const boxHeightPt = maxY - minY;
  if (boxWidthPt <= 0 || boxHeightPt <= 0) return null;

  const scaleX = renderedWidth / pageWidthPt;
  const scaleY = renderedHeight / pageHeightPt;

  const left = minX * scaleX;
  const top = minY * scaleY;
  const width = boxWidthPt * scaleX;
  const height = boxHeightPt * scaleY;

  return {
    left,
    top,
    width,
    height,
    leftPct: (minX / pageWidthPt) * 100,
    topPct: (minY / pageHeightPt) * 100,
    widthPct: (boxWidthPt / pageWidthPt) * 100,
    heightPct: (boxHeightPt / pageHeightPt) * 100,
  };
}

/**
 * Scales all bounding boxes for a citation, preferring payload `page_width` / `page_height` (Amendment F3)
 * and falling back to the rendered pdf.js page dimensions.
 */
export function scalePdfBboxes(
  bboxes: readonly PaperBbox[],
  viewport: PdfViewportMetrics,
  payloadPageDims?: { pageWidthPt?: number | null; pageHeightPt?: number | null },
): ScaledPdfHighlightRect[] {
  const effectiveViewport: PdfViewportMetrics = {
    ...viewport,
    pageWidthPt:
      typeof payloadPageDims?.pageWidthPt === "number" &&
      Number.isFinite(payloadPageDims.pageWidthPt) &&
      payloadPageDims.pageWidthPt > 0
        ? payloadPageDims.pageWidthPt
        : viewport.pageWidthPt,
    pageHeightPt:
      typeof payloadPageDims?.pageHeightPt === "number" &&
      Number.isFinite(payloadPageDims.pageHeightPt) &&
      payloadPageDims.pageHeightPt > 0
        ? payloadPageDims.pageHeightPt
        : viewport.pageHeightPt,
  };

  const rects: ScaledPdfHighlightRect[] = [];
  for (const box of bboxes) {
    const scaled = scalePdfBbox(box, effectiveViewport);
    if (scaled) rects.push(scaled);
  }
  return rects;
}

/** A quote as a sentence: a table read out of a PDF comes as Markdown rows, whose bars and rules are not in the page. */
export function readableQuote(quote: string): string {
  return quote
    .replace(/\|(?:\s*:?-{3,}:?\s*\|)+/g, " ; ")
    .replace(/\|\s*\|/g, " ; ")
    .replace(/\s*\|\s*/g, " · ")
    .replace(/\s+/g, " ")
    .replace(/(?:\s*[·;]\s*)*;(?:\s*[·;]\s*)*\s*/g, "; ")
    .replace(/^[\s·;]+|[\s·;]+$/g, "");
}
