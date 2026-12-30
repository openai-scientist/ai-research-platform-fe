import type { MonitoringEvent } from "@/lib/api/services/admin-monitoring-types";

/** The same error on the same page, once: `events` come newest first, and so do the groups. */
export function groupScreenErrors(events: readonly MonitoringEvent[]) {
  const groups = new Map<
    string,
    { key: string; error: string; page: string; frame: string; version: string; count: number; last: string }
  >();
  for (const { attributes = {}, created_at } of events) {
    const [error, page, frame, version] = ["error_class", "page", "frame", "version"].map((name) =>
      String(attributes[name] ?? ""),
    );
    const key = [error, page, frame, version].join("|");
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { key, error, page, frame, version, count: 1, last: created_at });
  }
  return [...groups.values()];
}
