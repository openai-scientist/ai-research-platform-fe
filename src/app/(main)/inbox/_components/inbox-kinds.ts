import { Database, type LucideIcon, Mail } from "lucide-react";

import type { InboxItem } from "@/lib/api/services/fetch-inbox";

/**
 * How the inbox shows each kind of item. A service that adds a kind to the backend inbox adds an
 * entry here (and, when the item can be answered in place, an action in `inbox-actions.tsx`); a kind
 * with no entry is still listed, by its `title` and `summary`.
 */
export interface InboxKind {
  label: string;
  icon: LucideIcon;
  /** Where "Open" goes; null when the item is answered in the list. */
  href: (item: InboxItem) => string | null;
}

export const INBOX_KINDS: Record<string, InboxKind> = {
  project_invitation: { label: "Invitation", icon: Mail, href: () => null },
  data_use_request: {
    label: "Data use",
    icon: Database,
    href: (item) =>
      item.project_id && typeof item.data.dataset_id === "string"
        ? `/projects/${item.project_id}/datasets/${item.data.dataset_id}`
        : null,
  },
};

export const UNKNOWN_KIND: InboxKind = {
  label: "Request",
  icon: Mail,
  href: (item) => (item.project_id ? `/projects/${item.project_id}` : null),
};

export function kindOf(kind: string): InboxKind {
  return INBOX_KINDS[kind] ?? UNKNOWN_KIND;
}

/** The label of the badge on the header link. */
export function inboxCountLabel(count: number): string {
  if (count <= 0) return "Inbox, nothing waiting";
  return `Inbox, ${count} waiting`;
}
