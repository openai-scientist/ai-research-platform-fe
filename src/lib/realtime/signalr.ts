// Retain the existing realtime module path. The backend handoff now uses SSE.
import { z } from "zod";

import { getApiBaseUrl } from "@/lib/api/config";
import { fetchAuth } from "@/lib/api/services/fetch-auth";
import type { NotificationSnapshot, SessionEndedCode } from "@/lib/api/services/fetch-notifications";
import { SESSION_INVALID_CODES } from "@/lib/auth/auth-config";
import { ApiError } from "@/types/api";
import { NotificationKind } from "@/types/enums";

export type NotificationConnectionStatus = "connecting" | "connected" | "reconnecting";

const KINDS = new Set<string>(Object.values(NotificationKind));
const snapshotSchema = z.object({
  // a kind this client does not know yet is left out, not the whole snapshot with it
  items: z.preprocess(
    (items) =>
      Array.isArray(items)
        ? items.filter((item) => typeof item === "object" && item !== null && KINDS.has(String(item.kind)))
        : items,
    z.array(
      z.object({
        id: z.string(),
        kind: z.enum(NotificationKind),
        project_id: z.string(),
        project_name: z.string(),
        dataset_id: z.string().nullable().optional(),
        dataset_name: z.string().nullable().optional(),
        note: z.string().nullable().optional(),
        workspace_id: z.string().nullable().optional(),
        subject_id: z.string().nullable().optional(),
        actor_user_id: z.string().nullable(),
        actor_display_name: z.string().nullable(),
        created_at: z.iso.datetime({ offset: true }),
        read_at: z.iso.datetime({ offset: true }).nullable(),
      }),
    ),
  ),
  unread_count: z.number().int().nonnegative(),
});
const sessionEndedSchema = z.object({
  code: z.enum(["SESSION_EXPIRED", "USER_SUSPENDED", "UNAUTHENTICATED"]),
});
const projectsChangedSchema = z.object({ project_ids: z.array(z.string()) });
const reconnectDelays = [1000, 2000, 5000, 10000, 30000];

interface NotificationHandlers {
  onSnapshot: (snapshot: NotificationSnapshot) => void;
  /** The work of these projects moved on; null when the stream was away and may have missed some. */
  onProjectsChanged: (projectIds: string[] | null) => void;
  onStatus: (status: NotificationConnectionStatus) => void;
  onSessionEnded: (code: SessionEndedCode) => void;
  onError: (error: Error) => void;
}

// One owner per tab. Native EventSource reconnects transient network failures;
// only CLOSED connections need an authenticated recovery attempt.
export function subscribeNotifications(userId: string, handlers: NotificationHandlers) {
  let stream: EventSource | null = null;
  let disposed = false;
  let attempt = 0;
  let connectedBefore = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();

  const closeStream = () => {
    if (!stream) return;
    stream.onopen = null;
    stream.onerror = null;
    stream.close();
    stream = null;
  };
  const handleVisibility = () => {
    if (disposed) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      clearTimeout(reconnectTimer);
      closeStream();
    } else if (!stream) {
      connect();
    }
  };
  const handlePageHide = () => {
    clearTimeout(reconnectTimer);
    closeStream();
  };
  const stop = () => {
    disposed = true;
    clearTimeout(reconnectTimer);
    controller.abort();
    closeStream();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibility);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", handlePageHide);
    }
  };
  const endSession = (code: SessionEndedCode) => {
    stop();
    handlers.onSessionEnded(code);
  };

  const scheduleRecovery = (retryAfter = 0) => {
    if (disposed) return;
    closeStream();
    clearTimeout(reconnectTimer);
    handlers.onStatus("reconnecting");
    const delay = reconnectDelays[Math.min(attempt++, reconnectDelays.length - 1)];
    const recover = async () => {
      if (disposed) return;
      try {
        const current = await fetchAuth.me(controller.signal);
        if (disposed) return;
        if (current.user.id !== userId) {
          endSession("UNAUTHENTICATED");
          return;
        }
        connect();
      } catch (error) {
        if (disposed) return;
        if (error instanceof ApiError && SESSION_INVALID_CODES.includes(error.code)) {
          endSession(error.code as SessionEndedCode);
          return;
        }
        handlers.onError(error instanceof Error ? error : new Error("Unable to reconnect live notifications."));
        scheduleRecovery(error instanceof ApiError ? (error.retryAfter ?? 0) : 0);
      }
    };
    reconnectTimer = setTimeout(() => void recover(), Math.max(delay, retryAfter * 1000));
  };

  const connect = () => {
    if (disposed) return;
    try {
      const base = new URL(`${getApiBaseUrl()}/`, window.location.origin);
      const current = new EventSource(new URL("notifications/stream?limit=50", base), { withCredentials: true });
      stream = current;
      let first = true;
      current.addEventListener("notifications", (event) => {
        if (disposed || stream !== current) return;
        try {
          const snapshot = snapshotSchema.parse(JSON.parse((event as MessageEvent<string>).data));
          attempt = 0;
          handlers.onSnapshot(snapshot);
          handlers.onStatus("connected");
          if (first && connectedBefore) handlers.onProjectsChanged(null);
          first = false;
          connectedBefore = true;
        } catch {
          handlers.onError(new Error("Unable to load live notifications. Reconnecting."));
          scheduleRecovery();
        }
      });
      current.addEventListener("projects-changed", (event) => {
        if (disposed || stream !== current) return;
        try {
          handlers.onProjectsChanged(
            projectsChangedSchema.parse(JSON.parse((event as MessageEvent<string>).data)).project_ids,
          );
        } catch {
          // The lists still read themselves again on their own timer.
        }
      });
      current.addEventListener("session-ended", (event) => {
        if (disposed || stream !== current) return;
        try {
          const { code } = sessionEndedSchema.parse(JSON.parse((event as MessageEvent<string>).data));
          endSession(code);
        } catch {
          scheduleRecovery();
        }
      });
      current.onerror = () => {
        if (disposed || stream !== current) return;
        // the browser opens the same stream again by itself: its next snapshot is a first one
        first = true;
        handlers.onStatus("reconnecting");
        if (current.readyState === EventSource.CLOSED) scheduleRecovery();
      };
    } catch {
      handlers.onError(new Error("Unable to connect live notifications. Reconnecting."));
      scheduleRecovery();
    }
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibility);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", handlePageHide);
  }

  handlers.onStatus("connecting");
  if (typeof document === "undefined" || document.visibilityState !== "hidden") {
    connect();
  }
  return stop;
}
