import { ApiError } from "@/types/api";

/**
 * Formats a duration in milliseconds as `m:ss` (e.g. `0:22`, `1:05`, `12:03`).
 * Returns `null` when `durationMs` is null, undefined, negative, or non-finite so callers
 * can hide timing lines cleanly on older rows.
 */
export function formatDurationMmSs(durationMs: number | null | undefined): string | null {
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) {
    return null;
  }
  const totalSeconds = Math.floor(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Compact `"Worked 0:22"` label shown on completed steps.
 * Returns `null` when `duration_ms` is absent or null (defensive for legacy rows).
 */
export function formatWorkedLabel(durationMs: number | null | undefined): string | null {
  const formatted = formatDurationMmSs(durationMs);
  return formatted ? `Worked ${formatted}` : null;
}

/** Formats live elapsed time for the `"Working 0:22"` composer bar. */
export function formatWorkingElapsed(startedAtMs: number, nowMs: number): string {
  const elapsed = Math.max(0, nowMs - startedAtMs);
  return formatDurationMmSs(elapsed) ?? "0:00";
}

const stepTimeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
});

/**
 * Formats a persisted step's ISO timestamp as a concise clock time (e.g. `11:15 AM`).
 * Returns `null` when missing or invalid so callers can omit it cleanly.
 */
export function formatStepTime(isoTimestamp: string | null | undefined): string | null {
  if (!isoTimestamp) return null;
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return null;
  return stepTimeFormatter.format(date);
}

/** Generates a client UUID v4 `request_id` for each `/ask` request so it can be cancelled. */
export function generateAskRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

/** True when an `/ask` rejection is a backend `409 ASK_CANCELLED` response. */
export function isAskCancelledError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.code === "ASK_CANCELLED";
  }
  return false;
}

/** True when a `/cancel` call returned 404 (not running or endpoint not yet available on the backend). */
export function isCancelUnavailableError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.status === 404 || error.code === "ASK_NOT_RUNNING" || error.code === "NOT_FOUND";
  }
  return false;
}

export type CancelAskResult = "server_cancelled" | "client_aborted";

/**
 * Cancels an active ask by calling `POST /sessions/{id}/ask/{request_id}/cancel`.
 * Defensively falls back to a client-only abort if `/cancel` returns 404 (route absent or
 * ask not registered yet) or fails over the network.
 */
export async function cancelAskWithFallback(options: {
  cancelRequest: () => Promise<{ cancelled: boolean }>;
  abortClient: () => void;
}): Promise<CancelAskResult> {
  try {
    const result = await options.cancelRequest();
    if (result.cancelled) {
      return "server_cancelled";
    }
    options.abortClient();
    return "client_aborted";
  } catch (error) {
    options.abortClient();
    if (isCancelUnavailableError(error)) {
      return "client_aborted";
    }
    return "client_aborted";
  }
}
