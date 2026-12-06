"use client";

import { useApiQuery } from "@/hooks/use-api";
import { adminKeys } from "@/lib/api/query-keys";
import { fetchAdmin, type ProviderMetrics } from "@/lib/api/services/fetch-admin";

export const MINUTE_MS = 60_000;
export const DAY_MS = 24 * 60 * MINUTE_MS;

export const countFormatter = new Intl.NumberFormat("en-US");
export const compactFormatter = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
export const dayFormatter = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const minuteFormatter = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

export function useProviderMetrics() {
  return useApiQuery(adminKeys.providerMetrics(), fetchAdmin.getProviderMetrics, {
    staleTime: 0,
    // A backend without provider telemetry answers null: there is nothing to poll for.
    refetchInterval: (query) => (query.state.data === null ? false : 30_000),
  });
}

export type ProviderMetricsQuery = ReturnType<typeof useProviderMetrics>;

/** Why a chart has nothing to draw, in words the admin can act on. */
export function telemetryNote(query: ProviderMetricsQuery) {
  if (query.isPending) return "Loading provider telemetry…";
  if (query.data === null) return "This backend version does not provide provider telemetry.";
  if (query.isError && !query.data) return "Provider telemetry is unavailable.";
  return "No gateway requests in this window.";
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function formatLatency(ms: number) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

/** The last 30 completed minutes, oldest first. A minute without a bucket was not observed. */
export function recentSeries(metrics: ProviderMetrics | null | undefined) {
  if (!metrics) return [];
  const through = Date.parse(metrics.through);
  const byMinute = new Map(metrics.recent_requests.map((point) => [Date.parse(point.start), point.requests]));
  return Array.from({ length: 30 }, (_, index) => {
    const minute = through - (30 - index) * MINUTE_MS;
    return { minute, requests: byMinute.get(minute) ?? null };
  });
}

/** Success rate per UTC day over the last 14 days, oldest first. */
export function reliabilitySeries(metrics: ProviderMetrics | null | undefined) {
  if (!metrics) return [];
  const through = Date.parse(metrics.through);
  const dayStart = Math.floor(through / DAY_MS) * DAY_MS - 13 * DAY_MS;
  const byDay = new Map(metrics.reliability.map((point) => [Date.parse(point.start), point]));
  return Array.from({ length: 14 }, (_, index) => {
    const day = dayStart + index * DAY_MS;
    const point = byDay.get(day);
    return {
      day,
      successRate: point?.requests ? Math.round((point.successful_requests / point.requests) * 1000) / 10 : null,
      requests: point?.requests ?? null,
    };
  });
}
