import type { ExploreStep } from "@/lib/api/services/fetch-explore";
import type {
  ExploreAskScope,
  PaperAnswerPayload,
  PaperBbox,
  PaperCitation,
  PaperIndexItem,
} from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";
import { ApiError } from "@/types/api";

export const PAPER_AI_NOTICE = "Indexed documents are processed by third-party AI services.";

export const INDEXABLE_PAPER_FILE_KINDS = new Set<string>(["pdf", "docx", "text"]);

export interface ActivePaperCitationTarget {
  stepId: string | null;
  n: number | null;
  projectFileId: string;
  title: string;
  page: number;
  bbox: PaperBbox | null;
  quote: string;
  confirmed: boolean;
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

/** True when the backend signals that the Papers / RAGFlow integration is turned off (503 `PAPERS_OFF`). */
export function isPapersDisabledError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.code === "PAPERS_OFF" || error.status === 503;
}

/**
 * Determines whether the Papers tab and paper UI should be shown:
 * hidden whenever `GET /projects/{p}/papers` reports `enabled: false` OR fails with 503 `PAPERS_OFF`
 * (or 404 before the backend route is deployed).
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
 * Infers the `scope` parameter sent to `POST /explore/sessions/{s}/ask`:
 * - both datasets and papers selected -> user's segmented control selection (`preferredScope`)
 * - only papers selected -> `"papers"`
 * - only datasets (or neither) -> `"data"`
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

/** Segmented control ("Ask about: Papers | Data") is shown only when the session has both datasets and papers. */
export function shouldShowScopeSelector(input: { hasDatasets: boolean; hasPapers: boolean }): boolean {
  return input.hasDatasets && input.hasPapers;
}

export function isPaperAnswerStep(step: Pick<ExploreStep, "kind"> | null | undefined): boolean {
  return step?.kind === "paper_answer";
}

/**
 * Extracts normalized `{ answer, citations, not_found, retrieval }` from a `paper_answer` step,
 * supporting both top-level step fields and nested `payload` / `paper_answer` objects.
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
  const retrieval = step.retrieval ?? nested?.retrieval ?? null;
  return {
    answer,
    citations,
    not_found: notFound,
    retrieval,
  };
}

export function getPaperDisplayTitle(
  paper: Pick<PaperIndexItem, "title" | "filename" | "project_file_id"> | null | undefined,
): string {
  if (!paper) return "Untitled document";
  return paper.title?.trim() || paper.filename?.trim() || paper.project_file_id;
}

export function getCitationDisplayTitle(
  citation: Pick<PaperCitation, "title" | "paper" | "filename" | "project_file_id">,
  papersByFileId?: ReadonlyMap<string, PaperIndexItem>,
): string {
  const direct = citation.title?.trim() || citation.paper?.trim() || citation.filename?.trim();
  if (direct) return direct;
  const matched = papersByFileId?.get(citation.project_file_id);
  if (matched) return getPaperDisplayTitle(matched);
  return citation.project_file_id;
}

/**
 * Normalizes a backend parse progress value into an integer percentage `0..100`:
 * accepts either a `0..1` fraction (e.g. `0.62` -> `62`) or a `0..100` percentage (e.g. `62` -> `62`).
 */
export function formatPaperProgress(progress: number | null | undefined): number | null {
  if (typeof progress !== "number" || !Number.isFinite(progress)) return null;
  if (progress <= 0) return 0;
  const pct = progress <= 1 ? progress * 100 : progress;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

export function hasInProgressPapers(papers: readonly Pick<PaperIndexItem, "status">[]): boolean {
  return papers.some((paper) => paper.status === "queued" || paper.status === "parsing");
}

export function isPaperSelectable(paper: Pick<PaperIndexItem, "status"> | null | undefined): boolean {
  return paper?.status === "ready";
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

/**
 * Scales a `[x0, y0, x1, y1]` bounding box in PDF points (top-left origin as returned by RagFlow)
 * onto the rendered PDF page viewport in CSS pixels and percentages.
 */
export function scalePdfBbox(
  bbox: PaperBbox | null | undefined,
  viewport: PdfViewportMetrics,
): ScaledPdfHighlightRect | null {
  if (bbox?.length !== 4) return null;
  const { pageWidthPt, pageHeightPt, renderedWidth, renderedHeight } = viewport;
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

  const [rawX0, rawY0, rawX1, rawY1] = bbox;
  if (![rawX0, rawY0, rawX1, rawY1].every((v) => Number.isFinite(v))) return null;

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
