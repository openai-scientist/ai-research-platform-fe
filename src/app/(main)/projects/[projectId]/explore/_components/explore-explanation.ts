import type {
  ExploreExplanationDetail,
  ExploreExplanationMethodStep,
  ExploreExplanationStatus,
  ExploreStep,
} from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

import { isReportStep } from "./explore-report";

export type ExplanationLocale = "vi" | "en";

export type ExplanationSectionKey = "result" | "method" | "why" | "meaning" | "caveats";

export interface ExplanationCopy {
  blockTitle: string;
  sections: Record<ExplanationSectionKey, string>;
  pendingLabel: string;
  failedNote: string;
  retryAction: string;
  rewriteAction: string;
  rewritingAction: string;
  codeLinePrefix: string;
  codeLinesPrefix: string;
  openCodeAriaPrefix: string;
}

/**
 * Single source of truth for detailed explanation labels.
 * The app has no i18n framework yet, so Vietnamese labels are the active default
 * with English fallbacks kept alongside them here.
 */
export const DEFAULT_EXPLANATION_LOCALE: ExplanationLocale = "vi";

export const EXPLANATION_COPY: Record<ExplanationLocale, ExplanationCopy> = {
  vi: {
    blockTitle: "Giải thích chi tiết",
    sections: {
      result: "Kết quả",
      method: "Cách tính",
      why: "Vì sao ra như vậy",
      meaning: "Ý nghĩa",
      caveats: "Lưu ý",
    },
    pendingLabel: "Đang viết giải thích…",
    failedNote: "Chưa tạo được giải thích chi tiết cho câu trả lời này.",
    retryAction: "Thử lại",
    rewriteAction: "Viết lại giải thích",
    rewritingAction: "Đang yêu cầu…",
    codeLinePrefix: "Dòng",
    codeLinesPrefix: "Dòng",
    openCodeAriaPrefix: "Xem mã nguồn ở",
  },
  en: {
    blockTitle: "Detailed explanation",
    sections: {
      result: "Result",
      method: "Method",
      why: "Why this happened",
      meaning: "What it means",
      caveats: "Caveats",
    },
    pendingLabel: "Writing detailed explanation…",
    failedNote: "Could not write a detailed explanation for this answer.",
    retryAction: "Retry",
    rewriteAction: "Rewrite explanation",
    rewritingAction: "Requesting…",
    codeLinePrefix: "Line",
    codeLinesPrefix: "Lines",
    openCodeAriaPrefix: "Open code at",
  },
};

export function resolveExplanationLocale(locale?: string | null): ExplanationLocale {
  if (!locale) return DEFAULT_EXPLANATION_LOCALE;
  const normalized = locale.trim().toLowerCase();
  if (normalized === "en" || normalized.startsWith("en-")) return "en";
  if (normalized === "vi" || normalized.startsWith("vi-")) return "vi";
  return DEFAULT_EXPLANATION_LOCALE;
}

export function getExplanationCopy(locale?: string | null): ExplanationCopy {
  return EXPLANATION_COPY[resolveExplanationLocale(locale)];
}

/** Canonical display order of the five collapsible explanation sections. */
export const EXPLANATION_SECTION_ORDER: readonly ExplanationSectionKey[] = [
  "result",
  "method",
  "why",
  "meaning",
  "caveats",
] as const;

/** Default open/closed state: `Kết quả` (`result`) and `Ý nghĩa` (`meaning`) open by default. */
export const DEFAULT_EXPLANATION_OPEN_SECTIONS: Readonly<Record<ExplanationSectionKey, boolean>> = {
  result: true,
  method: false,
  why: false,
  meaning: true,
  caveats: false,
};

export function createInitialExplanationOpenState(): Record<ExplanationSectionKey, boolean> {
  return { ...DEFAULT_EXPLANATION_OPEN_SECTIONS };
}

/** Returns only sections that contain non-empty content, preserving the canonical 5-section order. */
export function getVisibleExplanationSections(detail: ExploreExplanationDetail): ExplanationSectionKey[] {
  const sections: ExplanationSectionKey[] = [];
  if (detail.result.trim().length > 0) sections.push("result");
  if (detail.method.some((step) => step.title.trim().length > 0 || step.detail.trim().length > 0)) {
    sections.push("method");
  }
  if (detail.why.trim().length > 0) sections.push("why");
  if (detail.meaning.trim().length > 0) sections.push("meaning");
  if (detail.caveats.some((item) => item.trim().length > 0)) sections.push("caveats");
  return sections;
}

export type DetailedExplanationViewState =
  | { kind: "hidden" }
  | { kind: "pending" }
  | { kind: "failed" }
  | { kind: "ready"; detail: ExploreExplanationDetail; sections: ExplanationSectionKey[] };

/** True when a step's detailed explanation is currently being generated and should be polled. */
export function isStepExplanationPending(
  step: Pick<ExploreStep, "kind" | "status" | "explanation_status"> | null | undefined,
): boolean {
  if (!step || isReportStep(step) || step.status !== "ok") return false;
  return step.explanation_status === "pending";
}

/** True when `POST .../steps/{id}/explain` returned 409 `EXPLANATION_RUNNING`. */
export function isExplanationRunningError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.code === "EXPLANATION_RUNNING";
  }
  return false;
}

/**
 * Pure state machine resolving what the `"Giải thích chi tiết"` block should display:
 * - Absent fields (`explanation_status` and `explanation_detail` both null/undefined) -> `"hidden"`
 *   so legacy steps and backends without this feature render only the short explanation as today.
 * - `pending` (or local pending override while rewrite/retry is active or on 409 `EXPLANATION_RUNNING`) -> `"pending"`
 * - `failed` -> `"failed"`
 * - `ready` with non-empty `explanation_detail` (or direct `explanation_detail` on a report chart) -> `"ready"`
 */
export function resolveDetailedExplanationState(
  step: Pick<ExploreStep, "kind" | "status" | "explanation_status" | "explanation_detail"> | null | undefined,
  options?: { forcePending?: boolean },
): DetailedExplanationViewState {
  if (!step || isReportStep(step) || step.status !== "ok") {
    return { kind: "hidden" };
  }

  if (options?.forcePending || step.explanation_status === "pending") {
    return { kind: "pending" };
  }

  if (step.explanation_status === "failed") {
    return { kind: "failed" };
  }

  const detail = step.explanation_detail ?? null;
  if (detail) {
    const sections = getVisibleExplanationSections(detail);
    if (sections.length > 0) {
      return { kind: "ready", detail, sections };
    }
  }

  return { kind: "hidden" };
}

/**
 * Pure transition helper for handling `POST .../steps/{id}/explain` outcomes:
 * - 202 step -> adopt returned step (`explanation_status: "pending"` default if omitted)
 * - 409 `EXPLANATION_RUNNING` -> keep `"pending"` (no error toast)
 * - 404 / `NOT_FOUND` -> mark explain route unavailable (hide rewrite/retry actions)
 * - Other errors -> restore previous status and surface error toast
 */
export type ExplainTriggerResult =
  | { outcome: "pending"; step?: ExploreStep }
  | { outcome: "route_unavailable" }
  | { outcome: "error"; message: string };

export function classifyExplainTriggerError(error: unknown): ExplainTriggerResult {
  if (isExplanationRunningError(error)) {
    return { outcome: "pending" };
  }
  if (error instanceof ApiError && (error.status === 404 || error.code === "NOT_FOUND")) {
    return { outcome: "route_unavailable" };
  }
  const message =
    error instanceof Error && error.message.trim().length > 0
      ? error.message
      : "Could not request a detailed explanation.";
  return { outcome: "error", message };
}

/** Counts visible lines in `code` using the exact same newline normalization as `CodeBlock`. */
export function countCodeLines(code: string | null | undefined): number {
  if (!code) return 0;
  const normalized = code.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  if (normalized.length === 0) return 0;
  return normalized.split("\n").length;
}

/**
 * Normalizes a `[start, end]` 1-based inclusive line range.
 * Swaps reversed bounds, enforces `>= 1`, and clamps to `maxLine` when provided.
 */
export function normalizeCodeLineRange(
  range: readonly [number, number] | null | undefined,
  maxLine?: number,
): [number, number] | null {
  if (range?.length !== 2) return null;
  const [rawA, rawB] = range;
  if (!Number.isFinite(rawA) || !Number.isFinite(rawB)) return null;

  const a = Math.trunc(rawA);
  const b = Math.trunc(rawB);
  let start = Math.min(a, b);
  let end = Math.max(a, b);
  if (end < 1) return null;
  start = Math.max(1, start);

  if (typeof maxLine === "number" && Number.isFinite(maxLine)) {
    if (maxLine < 1 || start > maxLine) return null;
    end = Math.min(end, maxLine);
  }

  return [start, end];
}

const MAX_EXPANDED_HIGHLIGHT_LINES = 500;

/** Maps a method step's `code_lines` tuple into 1-based line numbers for `CodeBlock`'s `highlightLines` prop. */
export function expandCodeLinesToHighlight(
  range: readonly [number, number] | null | undefined,
  code?: string | null,
): number[] {
  const maxLine = code !== undefined ? countCodeLines(code) : undefined;
  const normalized = normalizeCodeLineRange(range, maxLine);
  if (!normalized) return [];

  const [start, rawEnd] = normalized;
  const end = Math.min(rawEnd, start + MAX_EXPANDED_HIGHLIGHT_LINES - 1);
  const lines: number[] = [];
  for (let line = start; line <= end; line += 1) {
    lines.push(line);
  }
  return lines;
}

/** Formats a 1-based line range label such as `"Dòng 4–8"` or `"Dòng 4"`. */
export function formatCodeLinesLabel(
  range: readonly [number, number],
  locale: ExplanationLocale = DEFAULT_EXPLANATION_LOCALE,
): string {
  const copy = EXPLANATION_COPY[locale];
  const [start, end] = range;
  if (start === end) {
    return `${copy.codeLinePrefix} ${start}`;
  }
  return `${copy.codeLinesPrefix} ${start}–${end}`;
}

/** Filters out empty method steps while preserving original order. */
export function normalizeMethodSteps(steps: readonly ExploreExplanationMethodStep[]): ExploreExplanationMethodStep[] {
  return steps.filter((step) => step.title.trim().length > 0 || step.detail.trim().length > 0);
}

const LATEX_COMMAND_RE = /\\[a-zA-Z]{2,}|\\[%_{}]/;

export interface ParsedFormula {
  mode: "katex" | "mono";
  source: string;
}

/**
 * Classifies a `method[].formula` string:
 * - Delimited `$...$` / `$$...$$` or strings containing LaTeX commands -> KaTeX math
 * - Plain code / arithmetic expressions (e.g. `yes_count / total * 100`) -> monospace
 *   so underscores in column/variable names are never turned into math subscripts.
 */
export function parseFormulaDisplay(rawFormula: string | null | undefined): ParsedFormula | null {
  if (!rawFormula) return null;
  const trimmed = rawFormula.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length > 4) {
    return { mode: "katex", source: trimmed.slice(2, -2).trim() };
  }
  if (trimmed.startsWith("$") && trimmed.endsWith("$") && trimmed.length > 2) {
    return { mode: "katex", source: trimmed.slice(1, -1).trim() };
  }
  if (LATEX_COMMAND_RE.test(trimmed)) {
    return { mode: "katex", source: trimmed };
  }
  return { mode: "mono", source: trimmed };
}

export function normalizeExplanationStatus(
  status: ExploreExplanationStatus | null | undefined,
): ExploreExplanationStatus | null {
  return status ?? null;
}
