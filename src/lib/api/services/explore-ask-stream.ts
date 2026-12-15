import { z } from "zod";

import { ApiError } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";
import {
  type AskExploreInput,
  EXPLORE_ASK_TIMEOUT_MS,
  type ExploreProgressSource,
  type ExploreReportProgressItem,
  type ExploreStep,
  exploreProgressSourceSchema,
  exploreReportProgressSchema,
  exploreStepSchema,
} from "./fetch-explore";

export const exploreAskStreamStartSchema = z.object({
  request_id: z.string().min(1),
});

export interface ExploreAskStreamStartEvent {
  request_id: string;
}

export const exploreAskStreamErrorSchema = z.object({
  code: z.string().optional().default("STREAM_ERROR"),
  message: z.string().optional().default("The server encountered an error. Please try again."),
  status: z.number().int().optional(),
  request_id: z.string().nullable().optional(),
  reason: z.string().nullable().optional(),
});

export interface ExploreAskStreamErrorEvent {
  code: string;
  message: string;
  status?: number;
  request_id?: string | null;
  reason?: string | null;
}

export type ExploreAskStreamEvent =
  | { event: "start"; data: ExploreAskStreamStartEvent }
  | { event: "progress"; data: ExploreReportProgressItem }
  /** A piece of the answer as the model writes it; the saved answer arrives with `result`. */
  | { event: "draft"; data: { text: string } }
  /** A piece of what the data analysis model writes (its plan, then its code); `reset` starts over. */
  | { event: "code"; data: { text: string | null } }
  /** A piece of the detailed explanation's JSON as the model writes it; `null` starts over. */
  | { event: "explanation"; data: { text: string | null } }
  | { event: "result"; data: ExploreStep }
  | { event: "error"; data: ExploreAskStreamErrorEvent };

export interface RawSseFrame {
  event: string;
  data: string;
  id?: string;
}

export interface StreamExploreAskHandlers {
  onStart?: (event: ExploreAskStreamStartEvent) => void;
  onProgress?: (event: ExploreReportProgressItem) => void;
  /** Each piece of the answer as the model writes it (document answers). */
  onDraft?: (text: string) => void;
  /** Each piece of the analysis code as the model writes it; null when it starts writing again. */
  onCode?: (text: string | null) => void;
  /** Each piece of the detailed explanation's JSON as the model writes it; null when it starts again. */
  onExplanation?: (text: string | null) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface StreamExploreAskResult {
  step: ExploreStep;
  requestId: string | null;
}

/** True when `/ask/stream` is not deployed on this backend yet and caller should fall back to `POST /ask`. */
export function isStreamEndpointUnavailableError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 404 || error.status === 405 || error.status === 501;
}

/**
 * Stateful WHATWG-compliant SSE frame parser supporting chunk-split UTF-8 text,
 * `\r\n` / `\n` / `\r` line endings, comment lines (`: keepalive`), and multi-line `data:` fields.
 */
export class SseFrameParser {
  private buffer = "";
  private eventName: string | null = null;
  private dataLines: string[] = [];
  private lastEventId: string | undefined;

  push(chunk: string): RawSseFrame[] {
    if (!chunk) return [];
    this.buffer += chunk;
    const frames: RawSseFrame[] = [];

    let start = 0;
    for (let i = 0; i < this.buffer.length; i += 1) {
      const ch = this.buffer.charCodeAt(i);
      if (ch === 13 || ch === 10) {
        const line = this.buffer.slice(start, i);
        // Handle CRLF as a single line break (defer if CR is the very last char in the chunk).
        if (ch === 13) {
          if (i + 1 === this.buffer.length) {
            // Keep trailing CR in buffer so a leading LF in the next chunk merges cleanly.
            this.buffer = this.buffer.slice(start);
            return frames;
          }
          if (this.buffer.charCodeAt(i + 1) === 10) {
            i += 1;
          }
        }
        start = i + 1;
        const emitted = this.processLine(line);
        if (emitted) frames.push(emitted);
      }
    }

    this.buffer = this.buffer.slice(start);
    return frames;
  }

  flush(): RawSseFrame[] {
    const frames: RawSseFrame[] = [];
    if (this.buffer.endsWith("\r")) {
      const trailing = this.buffer.slice(0, -1);
      this.buffer = "";
      const emitted = this.processLine(trailing);
      if (emitted) frames.push(emitted);
    }
    // An event without its terminating blank line is incomplete at EOF.
    this.buffer = "";
    this.eventName = null;
    this.dataLines = [];
    return frames;
  }

  private processLine(line: string): RawSseFrame | null {
    if (line === "") {
      return this.dispatchCurrent();
    }
    // Comment / heartbeat line
    if (line.startsWith(":")) {
      return null;
    }

    const colonIndex = line.indexOf(":");
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex);
    let value = colonIndex === -1 ? "" : line.slice(colonIndex + 1);
    if (value.startsWith(" ")) {
      value = value.slice(1);
    }

    if (field === "event") {
      this.eventName = value.trim() || null;
    } else if (field === "data") {
      this.dataLines.push(value);
    } else if (field === "id" && !value.includes("\0")) {
      this.lastEventId = value;
    }
    return null;
  }

  private dispatchCurrent(): RawSseFrame | null {
    const hasData = this.dataLines.length > 0;
    const event = this.eventName ?? "message";
    const data = this.dataLines.join("\n");
    const id = this.lastEventId;

    this.eventName = null;
    this.dataLines = [];

    if (!hasData) return null;
    return { event, data, ...(id !== undefined ? { id } : {}) };
  }
}

function normalizeProgressSources(raw: unknown): ExploreProgressSource[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ExploreProgressSource[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const parsed = exploreProgressSourceSchema.safeParse(item);
    if (!parsed.success) continue;
    const label = parsed.data.label.trim();
    if (!label) continue;
    const key = `${parsed.data.kind}:${parsed.data.id || label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...parsed.data, label });
  }
  return out.length > 0 ? out : undefined;
}

function unwrapStepPayload(raw: unknown): ExploreStep | null {
  const direct = exploreStepSchema.safeParse(raw);
  if (direct.success) return direct.data as ExploreStep;

  if (raw && typeof raw === "object") {
    const record = raw as Record<string, unknown>;
    if ("data" in record) {
      const nested = exploreStepSchema.safeParse(record.data);
      if (nested.success) return nested.data as ExploreStep;
    }
    if ("step" in record) {
      const nested = exploreStepSchema.safeParse(record.step);
      if (nested.success) return nested.data as ExploreStep;
    }
  }
  return null;
}

function unwrapErrorPayload(raw: unknown): ExploreAskStreamErrorEvent {
  if (raw && typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    const nestedError = rec.error && typeof rec.error === "object" ? (rec.error as Record<string, unknown>) : null;
    const code =
      (typeof rec.code === "string" && rec.code.trim()) ||
      (nestedError && typeof nestedError.code === "string" && nestedError.code.trim()) ||
      "STREAM_ERROR";
    const message =
      (typeof rec.message === "string" && rec.message.trim()) ||
      (nestedError && typeof nestedError.message === "string" && nestedError.message.trim()) ||
      "The server encountered an error. Please try again.";
    const status = typeof rec.status === "number" && Number.isFinite(rec.status) ? rec.status : undefined;
    let requestId: string | null = null;
    if (typeof rec.request_id === "string") {
      requestId = rec.request_id;
    } else if (
      rec.meta &&
      typeof rec.meta === "object" &&
      typeof (rec.meta as Record<string, unknown>).request_id === "string"
    ) {
      requestId = (rec.meta as Record<string, unknown>).request_id as string;
    }
    const reason = typeof rec.reason === "string" ? rec.reason : nestedError?.reason;
    return { code, message, status, request_id: requestId, reason: typeof reason === "string" ? reason : null };
  }
  return { code: "STREAM_ERROR", message: "The server encountered an error. Please try again." };
}

/** Parses one decoded SSE frame into a typed `ExploreAskStreamEvent`, or returns `null` for ignored/unknown frames. */
export function parseExploreAskStreamFrame(frame: RawSseFrame): ExploreAskStreamEvent | null {
  const trimmedData = frame.data.trim();
  if (!trimmedData) return null;

  let json: unknown;
  try {
    json = JSON.parse(trimmedData);
  } catch {
    return null;
  }

  if (frame.event === "start") {
    const parsed = exploreAskStreamStartSchema.safeParse(json);
    if (parsed.success) {
      return { event: "start", data: parsed.data };
    }
    return null;
  }

  if (frame.event === "progress") {
    const parsed = exploreReportProgressSchema.safeParse(json);
    if (parsed.success) {
      const label = parsed.data.label.trim();
      if (!label) return null;
      const sources = normalizeProgressSources(
        json && typeof json === "object" ? (json as Record<string, unknown>).sources : undefined,
      );
      return {
        event: "progress",
        data: {
          at: parsed.data.at,
          type: parsed.data.type,
          label,
          ...(sources ? { sources } : {}),
        },
      };
    }
    return null;
  }

  if (frame.event === "draft") {
    const text = json && typeof json === "object" ? (json as Record<string, unknown>).text : undefined;
    return typeof text === "string" && text ? { event: "draft", data: { text } } : null;
  }

  if (frame.event === "explanation") {
    const data = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
    if (data.reset === true) return { event: "explanation", data: { text: null } };
    return typeof data.text === "string" && data.text ? { event: "explanation", data: { text: data.text } } : null;
  }

  if (frame.event === "code") {
    const data = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
    if (data.reset === true) return { event: "code", data: { text: null } };
    return typeof data.text === "string" && data.text ? { event: "code", data: { text: data.text } } : null;
  }

  if (frame.event === "result") {
    const step = unwrapStepPayload(json);
    if (step) {
      return { event: "result", data: step };
    }
    return null;
  }

  if (frame.event === "error") {
    const err = unwrapErrorPayload(json);
    const parsed = exploreAskStreamErrorSchema.safeParse(err);
    return { event: "error", data: parsed.success ? parsed.data : err };
  }

  return null;
}

function areProgressSourcesEqual(
  left: readonly ExploreProgressSource[] | undefined,
  right: readonly ExploreProgressSource[] | undefined,
): boolean {
  const a = left ?? [];
  const b = right ?? [];
  if (a.length !== b.length) return false;
  return a.every((item, index) => {
    const other = b[index];
    return item.id === other.id && item.label === other.label && item.kind === other.kind;
  });
}

/**
 * Appends a real streamed progress event onto the pending timeline without duplicating
 * identical consecutive `{ at, type, label, sources }` entries.
 */
export function appendExploreProgress(
  current: readonly ExploreReportProgressItem[] | undefined,
  next: ExploreReportProgressItem,
): ExploreReportProgressItem[] {
  const list = current ? [...current] : [];
  const last = list[list.length - 1];
  if (
    last &&
    last.at === next.at &&
    last.type === next.type &&
    last.label === next.label &&
    areProgressSourcesEqual(last.sources, next.sources)
  ) {
    return list;
  }
  list.push(next);
  return list;
}

/**
 * Streams `POST /projects/{p}/explore/sessions/{s}/ask/stream` using the standard ask payload and CSRF token.
 * Emits `onStart` / `onProgress` callbacks as SSE events arrive and resolves with the persisted `ExploreStep`
 * when the `result` event lands.
 */
export async function streamExploreAsk(
  streamPath: string,
  input: AskExploreInput,
  handlers: StreamExploreAskHandlers = {},
): Promise<StreamExploreAskResult> {
  const body: AskExploreInput = {
    question: input.question,
  };
  if (input.reference_document_ids?.length) body.reference_document_ids = input.reference_document_ids;
  if (input.parent_step_id) body.parent_step_id = input.parent_step_id;
  if (input.request_id) body.request_id = input.request_id;
  if (input.scope) body.scope = input.scope;
  if (input.clarification_confirmation) body.clarification_confirmation = input.clarification_confirmation;

  const timeoutMs = handlers.timeoutMs ?? EXPLORE_ASK_TIMEOUT_MS;
  const combinedController = new AbortController();
  let timedOut = false;

  const onOuterAbort = () => combinedController.abort();
  if (handlers.signal) {
    if (handlers.signal.aborted) {
      combinedController.abort();
    } else {
      handlers.signal.addEventListener("abort", onOuterAbort, { once: true });
    }
  }

  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const resetIdleTimer = () => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    if (timeoutMs > 0) {
      idleTimer = setTimeout(() => {
        timedOut = true;
        combinedController.abort();
      }, timeoutMs);
    }
  };
  const clearIdleTimer = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  resetIdleTimer();

  try {
    const response = await apiService.fetchStream(streamPath, {
      method: "POST",
      data: body,
      signal: combinedController.signal,
      headers: {
        Accept: "text/event-stream",
        "Cache-Control": "no-cache",
      },
    });

    resetIdleTimer();

    // Defensive fallback: if a proxy or backend replies with JSON directly, parse it cleanly.
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (contentType.includes("application/json")) {
      const json = (await response.json()) as unknown;
      const step = unwrapStepPayload(json);
      if (step) {
        return { step, requestId: input.request_id ?? null };
      }
      const err = unwrapErrorPayload(json);
      throw new ApiError(
        err.status ?? response.status,
        err.code,
        err.message,
        [],
        err.request_id ?? null,
        null,
        err.reason ?? null,
      );
    }

    if (!response.body) {
      throw new ApiError(0, "STREAM_INCOMPLETE", "The stream closed without a response body.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    const parser = new SseFrameParser();

    let serverRequestId: string | null = input.request_id ?? null;
    let finalStep: ExploreStep | null = null;
    let streamError: ExploreAskStreamErrorEvent | null = null;

    const handleFrames = (frames: readonly RawSseFrame[]) => {
      for (const frame of frames) {
        if (combinedController.signal.aborted || finalStep || streamError) break;
        const parsed = parseExploreAskStreamFrame(frame);
        if (!parsed) continue;
        if (parsed.event === "start") {
          serverRequestId = parsed.data.request_id;
          handlers.onStart?.(parsed.data);
        } else if (parsed.event === "progress") {
          handlers.onProgress?.(parsed.data);
        } else if (parsed.event === "draft") {
          handlers.onDraft?.(parsed.data.text);
        } else if (parsed.event === "code") {
          handlers.onCode?.(parsed.data.text);
        } else if (parsed.event === "explanation") {
          handlers.onExplanation?.(parsed.data.text);
        } else if (parsed.event === "result") {
          finalStep = parsed.data;
        } else if (parsed.event === "error") {
          streamError = parsed.data;
        }
      }
    };

    try {
      let reading = true;
      while (reading) {
        const { done, value } = await reader.read();
        if (combinedController.signal.aborted) {
          throw new DOMException("The operation was aborted.", "AbortError");
        }
        resetIdleTimer();
        if (done) {
          handleFrames(parser.push(decoder.decode()));
          handleFrames(parser.flush());
          reading = false;
          continue;
        }
        if (value && value.byteLength > 0) {
          handleFrames(parser.push(decoder.decode(value, { stream: true })));
        }
        if (combinedController.signal.aborted) {
          throw new DOMException("The operation was aborted.", "AbortError");
        }
        if (finalStep || streamError) {
          // Terminal event received; close the stream reader cleanly.
          await reader.cancel().catch(() => undefined);
          reading = false;
        }
      }
    } finally {
      if (combinedController.signal.aborted) void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }

    if (combinedController.signal.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }

    if (streamError !== null) {
      const err = streamError as ExploreAskStreamErrorEvent;
      throw new ApiError(
        err.status ?? 500,
        err.code,
        err.message,
        [],
        err.request_id ?? serverRequestId,
        null,
        err.reason ?? null,
      );
    }

    if (finalStep !== null) {
      return { step: finalStep, requestId: serverRequestId };
    }

    if (handlers.signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }

    throw new ApiError(0, "STREAM_INCOMPLETE", "The stream ended before an answer arrived.");
  } catch (error) {
    if (timedOut && !handlers.signal?.aborted) {
      throw new ApiError(0, "ASK_STREAM_TIMEOUT", "The connection timed out before a reply arrived.");
    }
    throw error;
  } finally {
    clearIdleTimer();
    handlers.signal?.removeEventListener("abort", onOuterAbort);
  }
}

/** Convenience wrapper calling `POST /projects/{p}/explore/sessions/{s}/ask/stream`. */
export function askExploreStream(
  projectId: string,
  sessionId: string,
  input: AskExploreInput,
  handlers?: StreamExploreAskHandlers,
): Promise<StreamExploreAskResult> {
  return streamExploreAsk(
    `${projectPath(projectId)}/explore/sessions/${encodeURIComponent(sessionId)}/ask/stream`,
    input,
    handlers,
  );
}
