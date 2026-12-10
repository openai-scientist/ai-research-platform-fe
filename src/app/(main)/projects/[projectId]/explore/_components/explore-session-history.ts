import type { ExploreSession, ExploreSessionTitleSource, ExploreSource } from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

import { isRouteUnavailableError } from "./explore-report";

export const DEFAULT_SESSION_TITLE = "New analysis";
export const AUTO_TITLE_POLL_TIMEOUT_MS = 20_000;

export type SessionDateGroupKey = "today" | "yesterday" | "previous_7_days" | "older";

export const SESSION_DATE_GROUP_ORDER: readonly SessionDateGroupKey[] = [
  "today",
  "yesterday",
  "previous_7_days",
  "older",
];

export const SESSION_DATE_GROUP_LABELS: Record<SessionDateGroupKey, string> = {
  today: "Today",
  yesterday: "Yesterday",
  previous_7_days: "Previous 7 days",
  older: "Older",
};

export interface SessionDateGroup<T> {
  key: SessionDateGroupKey;
  label: string;
  sessions: T[];
}

export type SessionTitlePollMode = "initial" | "regenerate";

export type SessionRenameAction = { kind: "noop" } | { kind: "reset" } | { kind: "rename"; title: string };

export type RegenerateTitleErrorOutcome =
  | { outcome: "title_is_user"; message: string }
  | { outcome: "route_unavailable"; message: string }
  | { outcome: "error"; message: string };

export type HistoryKeyboardAction =
  | { type: "noop" }
  | { type: "highlight"; sessionId: string }
  | { type: "select"; sessionId: string }
  | { type: "close" };

/**
 * Resolves unique dataset names for a session row: prefers the backend's `dataset_names`
 * array when present, and falls back defensively to looking up `dataset_version_ids`
 * in the project's `/explore/sources` map when the new field is absent.
 */
export function resolveSessionDatasetNames(
  session: Partial<Pick<ExploreSession, "dataset_names" | "dataset_version_ids">> | null | undefined,
  sourcesByVersion?: ReadonlyMap<string, Pick<ExploreSource, "dataset_name">>,
): string[] {
  if (!session) return [];
  const seen = new Set<string>();
  const names: string[] = [];

  const push = (raw: string | null | undefined) => {
    const trimmed = raw?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    names.push(trimmed);
  };

  if (Array.isArray(session.dataset_names) && session.dataset_names.length > 0) {
    for (const name of session.dataset_names) {
      push(name);
    }
    if (names.length > 0) return names;
  }

  if (sourcesByVersion && Array.isArray(session.dataset_version_ids)) {
    for (const versionId of session.dataset_version_ids) {
      push(sourcesByVersion.get(versionId)?.dataset_name);
    }
  }

  return names;
}

/** Formats dataset names into a compact fallback title (e.g. `"UCI Wine"`, `"UCI Wine, Bank +1"`). */
export function formatDatasetNamesTitle(datasetNames: readonly string[] | null | undefined): string {
  if (!datasetNames || datasetNames.length === 0) return "";
  const cleaned = datasetNames.map((name) => name.trim()).filter((name) => name.length > 0);
  if (cleaned.length === 0) return "";
  if (cleaned.length === 1) return cleaned[0];
  if (cleaned.length === 2) return `${cleaned[0]}, ${cleaned[1]}`;
  return `${cleaned[0]}, ${cleaned[1]} +${cleaned.length - 2}`;
}

/**
 * Resolves the muted one-line first-question preview for a History row.
 * Returns `null` when absent or when it would duplicate the row's display title verbatim.
 */
export function resolveSessionPreviewQuestion(
  session: Pick<ExploreSession, "first_question"> | null | undefined,
  displayTitle: string,
  fallbackFirstQuestion?: string | null,
): string | null {
  const question = session?.first_question?.trim() || fallbackFirstQuestion?.trim() || "";
  if (!question) return null;
  if (question.toLowerCase() === displayTitle.trim().toLowerCase()) return null;
  return question;
}

function startOfCalendarDayMs(timestampMs: number, utc: boolean): number {
  const date = new Date(timestampMs);
  if (utc) {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  }
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function shiftCalendarDaysMs(dayStartMs: number, deltaDays: number, utc: boolean): number {
  const date = new Date(dayStartMs);
  if (utc) {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + deltaDays);
  }
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + deltaDays).getTime();
}

/**
 * Classifies an ISO timestamp into Today / Yesterday / Previous 7 days / Older
 * using calendar-day boundaries (local by default, or UTC when `{ utc: true }` is set).
 */
export function classifySessionDateGroup(
  iso: string | null | undefined,
  now: number = Date.now(),
  options: { utc?: boolean } = {},
): SessionDateGroupKey {
  if (!iso) return "older";
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "older";

  const utc = Boolean(options.utc);
  const startOfToday = startOfCalendarDayMs(now, utc);
  if (time >= startOfToday) return "today";

  const startOfYesterday = shiftCalendarDaysMs(startOfToday, -1, utc);
  if (time >= startOfYesterday) return "yesterday";

  const startOfPrevious7Days = shiftCalendarDaysMs(startOfToday, -7, utc);
  if (time >= startOfPrevious7Days) return "previous_7_days";

  return "older";
}

function sessionActivityMs(session: Pick<ExploreSession, "last_activity_at" | "created_at">): number {
  const raw = session.last_activity_at ?? session.created_at;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

/**
 * Groups sessions into non-empty Today / Yesterday / Previous 7 days / Older buckets,
 * sorted most-recent-activity first within each bucket.
 */
export function groupExploreSessionsByDate<T extends Pick<ExploreSession, "created_at" | "last_activity_at">>(
  sessions: readonly T[],
  now: number = Date.now(),
  options: { utc?: boolean } = {},
): SessionDateGroup<T>[] {
  const buckets: Record<SessionDateGroupKey, Array<{ item: T; index: number; time: number }>> = {
    today: [],
    yesterday: [],
    previous_7_days: [],
    older: [],
  };

  sessions.forEach((item, index) => {
    const iso = item.last_activity_at ?? item.created_at;
    const key = classifySessionDateGroup(iso, now, options);
    buckets[key].push({ item, index, time: sessionActivityMs(item) });
  });

  const result: SessionDateGroup<T>[] = [];
  for (const key of SESSION_DATE_GROUP_ORDER) {
    const entries = buckets[key];
    if (entries.length === 0) continue;
    entries.sort((a, b) => {
      if (b.time !== a.time) return b.time - a.time;
      return a.index - b.index;
    });
    result.push({
      key,
      label: SESSION_DATE_GROUP_LABELS[key],
      sessions: entries.map((entry) => entry.item),
    });
  }
  return result;
}

/** True when the session title was generated automatically by the backend (`title_source === "auto"`). */
export function isAutoGeneratedTitle(session: Pick<ExploreSession, "title_source"> | null | undefined): boolean {
  return session?.title_source === "auto";
}

/**
 * True only when `title_source` is explicitly `"default"` or `"data"` — i.e., eligible to upgrade
 * to an `"auto"` title after the first answer. Returns `false` when `title_source` is absent
 * (older backend) or already `"auto"` / `"user"`.
 */
export function isPendingAutoTitleSource(source: ExploreSessionTitleSource | null | undefined): boolean {
  return source === "default" || source === "data";
}

/** Whether the UI should offer the "Regenerate title" action on this session. */
export function canRegenerateSessionTitle(
  session: Pick<ExploreSession, "title_source"> | null | undefined,
  options: { canAsk?: boolean; routeAvailable?: boolean } = {},
): boolean {
  if (options.canAsk === false || options.routeAvailable === false) return false;
  return isAutoGeneratedTitle(session);
}

/**
 * Determines whether the client should begin polling `GET /sessions/{id}` right after
 * the first answer completes to pick up the async auto-generated title.
 */
export function shouldStartInitialAutoTitlePoll(
  session: Pick<ExploreSession, "title_source"> | null | undefined,
  hadAnsweredStepsBefore: boolean,
): boolean {
  if (!session || hadAnsweredStepsBefore) return false;
  return isPendingAutoTitleSource(session.title_source);
}

/**
 * Decides whether an active session title poll should keep polling after receiving
 * the latest session snapshot. Always stops at or past `timeoutMs` (20 s), or when
 * `title_source` becomes `"user"`.
 */
export function shouldContinueTitlePoll(input: {
  session: Pick<ExploreSession, "title" | "title_source">;
  mode: SessionTitlePollMode;
  baselineTitle: string;
  elapsedMs: number;
  timeoutMs?: number;
}): boolean {
  const timeoutMs = input.timeoutMs ?? AUTO_TITLE_POLL_TIMEOUT_MS;
  if (input.elapsedMs >= timeoutMs) return false;

  const source = input.session.title_source ?? null;
  if (source === "user") return false;

  const nextTitle = input.session.title.trim();
  const baseTitle = input.baselineTitle.trim();

  if (input.mode === "initial") {
    if (!isPendingAutoTitleSource(source)) return false;
    if (nextTitle !== baseTitle && nextTitle.length > 0) return false;
    return true;
  }

  // mode === "regenerate": stop once the title changes to a different non-empty string.
  if (nextTitle !== baseTitle && nextTitle.length > 0) {
    return false;
  }
  return true;
}

/**
 * Classifies an inline rename submission:
 * - Submitting an empty string resets a user-named or non-empty title back to automatic naming (`{ kind: "reset" }`)
 * - Submitting the same trimmed title is a no-op
 * - Submitting a new non-empty string renames the session
 */
export function normalizeRenameSubmit(
  draft: string,
  session: Pick<ExploreSession, "title" | "title_source">,
): SessionRenameAction {
  const trimmed = draft.trim();
  const current = session.title.trim();

  if (trimmed.length === 0) {
    if (session.title_source === "user" || current.length > 0) {
      return { kind: "reset" };
    }
    return { kind: "noop" };
  }

  if (trimmed === current) {
    return { kind: "noop" };
  }

  return { kind: "rename", title: trimmed };
}

/** Classifies errors returned by `POST /sessions/{id}/title/regenerate` by `error.code` / HTTP status. */
export function classifyRegenerateTitleError(error: unknown): RegenerateTitleErrorOutcome {
  if (error instanceof ApiError && error.code === "TITLE_IS_USER") {
    return {
      outcome: "title_is_user",
      message: error.message || "Custom titles are not overwritten. Clear the title to restore automatic naming.",
    };
  }
  if (isRouteUnavailableError(error)) {
    return {
      outcome: "route_unavailable",
      message: "Title regeneration is not available on this server yet.",
    };
  }
  return {
    outcome: "error",
    message:
      error instanceof Error && error.message
        ? error.message
        : "Could not regenerate the session title. Please try again.",
  };
}

/**
 * Pure keyboard navigation resolver for the History panel:
 * - ArrowDown / ArrowUp / Home / End move the highlighted session
 * - Enter opens the highlighted session (unless focus is on an action button)
 * - Escape closes the panel
 * - Respects active inline rename and delete-confirmation states so they handle their own keys
 */
export function resolveHistoryKeyboardAction(input: {
  key: string;
  flatIds: readonly string[];
  activeId: string | null;
  isEditing: boolean;
  isConfirmingDelete: boolean;
  isTargetInteractiveButton?: boolean;
  isTargetTextInput?: boolean;
}): HistoryKeyboardAction {
  if (input.isConfirmingDelete || input.isEditing) {
    return { type: "noop" };
  }

  if (input.key === "Escape") {
    return { type: "close" };
  }

  const { flatIds, activeId } = input;
  if (flatIds.length === 0) {
    return { type: "noop" };
  }

  const currentIndex = activeId ? flatIds.indexOf(activeId) : -1;

  if (input.key === "ArrowDown") {
    const nextIndex = currentIndex < 0 ? 0 : Math.min(currentIndex + 1, flatIds.length - 1);
    return { type: "highlight", sessionId: flatIds[nextIndex] };
  }

  if (input.key === "ArrowUp") {
    const nextIndex = currentIndex < 0 ? flatIds.length - 1 : Math.max(currentIndex - 1, 0);
    return { type: "highlight", sessionId: flatIds[nextIndex] };
  }

  if (input.key === "Home") {
    if (input.isTargetTextInput) return { type: "noop" };
    return { type: "highlight", sessionId: flatIds[0] };
  }

  if (input.key === "End") {
    if (input.isTargetTextInput) return { type: "noop" };
    return { type: "highlight", sessionId: flatIds[flatIds.length - 1] };
  }

  if (input.key === "Enter") {
    if (input.isTargetInteractiveButton) {
      return { type: "noop" };
    }
    const targetId = currentIndex >= 0 ? flatIds[currentIndex] : flatIds[0];
    return { type: "select", sessionId: targetId };
  }

  return { type: "noop" };
}
