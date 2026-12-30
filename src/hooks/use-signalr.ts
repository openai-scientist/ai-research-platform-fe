"use client";

import { createElement, useEffect, useState } from "react";

import { useRouter } from "next/navigation";

import { matchQuery, type QueryFilters, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { NotificationToastLink } from "@/components/notification-toast-link";
import type { NotificationItem, NotificationSnapshot } from "@/lib/api/services/fetch-notifications";
import { getNotificationContent } from "@/lib/notification-content";
import {
  ANY_PROJECT_WORK,
  getNotificationQueryFilters,
  getProjectWorkFilters,
  notificationChangesMembership,
} from "@/lib/realtime/notification-queries";
import { type NotificationConnectionStatus, subscribeNotifications } from "@/lib/realtime/signalr";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { restoreSession, selectAuth } from "@/lib/redux/slices/auth-slice";
import { isRunOnScreen } from "@/lib/runs/viewed-run";
import { NotificationKind } from "@/types/enums";

import { useMarkNotificationReadMutation } from "./use-notifications-query";

interface NotificationStreamState {
  sessionKey: string;
  snapshot: NotificationSnapshot | null;
  status: NotificationConnectionStatus;
}

const TOASTED_IDS_LIMIT = 200;
const toastedIdsKey = (userId: string) => `notification-toasted:${userId}`;

function loadToastedIds(userId: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(toastedIdsKey(userId)) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function saveToastedIds(userId: string, ids: Set<string>) {
  try {
    const key = toastedIdsKey(userId);
    // Merge with other tabs' writes so parallel tabs do not re-toast each other's notifications.
    const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    if (Array.isArray(stored)) for (const id of stored) if (typeof id === "string") ids.add(id);
    window.localStorage.setItem(key, JSON.stringify([...ids].slice(-TOASTED_IDS_LIMIT)));
  } catch {
    // Storage can be blocked; in-session dedupe still applies.
  }
}

/** Existing realtime hook; the current backend transport is SSE, not a SignalR Hub. */
export function useSignalR() {
  const queryClient = useQueryClient();
  const dispatch = useAppDispatch();
  const router = useRouter();
  const { user, session, isAuthenticated } = useAppSelector(selectAuth);
  const userId = isAuthenticated ? user?.id : undefined;
  const sessionKey = userId ? `${userId}:${session?.created_at ?? ""}` : "";
  const [state, setState] = useState<NotificationStreamState | null>(null);
  const { mutate: markRead } = useMarkNotificationReadMutation();

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const seenNotificationIds = new Set<string>();
    const toastedIds = loadToastedIds(userId);
    let hasBaseline = false;
    let baseline = 0;
    let persistToasted = false;
    const toastIds = new Set<string>();
    let pendingNotifications: NotificationItem[] = [];
    // Queue bursts so notifications beyond Sonner's three visible slots get shown.
    const showPendingNotifications = () => {
      while (active && toastIds.size < 3 && pendingNotifications.length > 0) {
        const notification = pendingNotifications.shift();
        if (!notification) break;
        const invitation = notification.kind === NotificationKind.ProjectInvited;
        const { text, href } = getNotificationContent(notification);
        // the documents page shows each document's state as it changes
        if (notification.kind === NotificationKind.DocumentsRead && window.location.pathname === href) continue;
        const toastId = `notification:${notification.id}`;
        toastIds.add(toastId);
        const finish = () => {
          if (!toastIds.delete(toastId)) return;
          showPendingNotifications();
        };
        const title = createElement(
          NotificationToastLink,
          {
            href,
            text,
            onOpen: () => {
              if (active) markRead(notification.id);
              toast.dismiss(toastId);
              finish();
            },
          },
          invitation ? "Project invitation" : "New notification",
        );
        const budgetNotice =
          notification.kind === NotificationKind.BudgetWarning || notification.kind === NotificationKind.BudgetExceeded;
        const unread = notification.kind === NotificationKind.DocumentsRead && notification.note?.startsWith("failed");
        const notify =
          notification.kind === NotificationKind.IntegrationFailed || budgetNotice || unread
            ? toast.warning
            : toast.info;
        notify(title, {
          id: toastId,
          // Our motion uses wall time instead of a frozen browser animation timeline.
          className: "notification-toast transition-none! select-none",
          classNames: { description: "text-muted-foreground!" },
          description: text,
          duration: 12000,
          onAutoClose: finish,
          onDismiss: finish,
        });
      }
    };
    const readAgain = (filters: QueryFilters[]) => {
      if (filters.length === 0) return;
      // Match each cached query once, even when a snapshot contains a burst.
      void queryClient.invalidateQueries(
        { predicate: (query) => filters.some((filter) => matchQuery(filter, query)), refetchType: "active" },
        { cancelRefetch: false },
      );
    };
    const unsubscribe = subscribeNotifications(userId, {
      onSnapshot: (snapshot) => {
        if (!active) return;
        const newNotifications: NotificationItem[] = [];
        // The first snapshot is backlog: it never toasts. Later ones toast only unread items that are newer than
        // that backlog and were never toasted before, in this session or an earlier one (persisted per user).
        const isBacklog = !hasBaseline;
        for (const notification of snapshot.items) {
          if (seenNotificationIds.has(notification.id)) continue;
          seenNotificationIds.add(notification.id);
          newNotifications.push(notification);
          const createdAt = Date.parse(notification.created_at);
          if (isBacklog) {
            if (createdAt > baseline) baseline = createdAt;
            continue;
          }
          if (notification.read_at !== null || !(createdAt > baseline) || toastedIds.has(notification.id)) continue;
          toastedIds.add(notification.id);
          persistToasted = true;
          if (isRunOnScreen(notification.subject_id)) {
            // They are looking at that run: its own page says it already.
            markRead(notification.id);
            continue;
          }
          pendingNotifications.push(notification);
        }
        hasBaseline = true;
        if (persistToasted) {
          persistToasted = false;
          saveToastedIds(userId, toastedIds);
        }
        readAgain(newNotifications.flatMap(getNotificationQueryFilters));
        if (newNotifications.some(notificationChangesMembership)) {
          void dispatch(restoreSession()).then((action) => {
            if (active && restoreSession.fulfilled.match(action)) router.refresh();
          });
        }
        // Do not toast queued items that were read or removed in another tab.
        const unreadIds = new Set(snapshot.items.filter((item) => item.read_at === null).map((item) => item.id));
        pendingNotifications = pendingNotifications.filter((item) => unreadIds.has(item.id));
        // A burst arriving together becomes one summary toast instead of a stack of look-alike toasts.
        if (pendingNotifications.length > 1) {
          const count = pendingNotifications.length;
          pendingNotifications = [];
          toast.info(`${count} new notifications`, {
            id: "notification:burst",
            className: "notification-toast transition-none! select-none",
            classNames: { description: "text-muted-foreground!" },
            description: "Open the bell to review them.",
            duration: 12000,
          });
        }
        showPendingNotifications();
        setState({ sessionKey, snapshot, status: "connected" });
        toast.dismiss("notification-stream");
      },
      onProjectsChanged: (projectIds) => {
        if (active) readAgain(projectIds?.flatMap(getProjectWorkFilters) ?? [ANY_PROJECT_WORK]);
      },
      onStatus: (status) => {
        if (!active) return;
        setState((previous) => ({
          sessionKey,
          snapshot: previous?.sessionKey === sessionKey ? previous.snapshot : null,
          status,
        }));
      },
      onSessionEnded: (code) => {
        if (!active) return;
        setState(null);
        if (code === "USER_SUSPENDED") toast.error("Your account has been suspended.");
        window.dispatchEvent(new Event("auth:expired"));
      },
      onError: (error) => {
        if (active) toast.error(error.message, { id: "notification-stream" });
      },
    });
    const stop = () => {
      active = false;
      unsubscribe();
      setState(null);
      toast.dismiss("notification-stream");
      for (const id of toastIds) toast.dismiss(id);
    };
    // Close immediately, including while a local logout awaits the next render.
    window.addEventListener("auth:expired", stop);
    return () => {
      stop();
      window.removeEventListener("auth:expired", stop);
    };
  }, [userId, sessionKey, markRead, queryClient, dispatch, router]);

  const current = state?.sessionKey === sessionKey ? state : null;
  return {
    items: current?.snapshot?.items ?? [],
    unreadCount: current?.snapshot?.unread_count ?? 0,
    hasSnapshot: current?.snapshot != null,
    status: current?.status ?? "connecting",
    isAuthenticated: Boolean(userId),
  };
}
