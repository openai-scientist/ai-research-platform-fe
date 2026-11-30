"use client";

import Link from "next/link";

import { Inbox } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useInboxQuery } from "@/hooks/use-inbox-query";

import { inboxCountLabel } from "../../inbox/_components/inbox-kinds";

/** The header entry to the inbox, with the number of items waiting. */
export function InboxLink() {
  const query = useInboxQuery();
  const count = query.data?.meta?.pagination?.total ?? query.data?.data.length ?? 0;
  return (
    <Button asChild variant="ghost" size="icon" className="relative">
      <Link prefetch={false} href="/inbox" aria-label={inboxCountLabel(count)}>
        <Inbox aria-hidden="true" className="size-5" />
        {count > 0 && (
          <Badge
            className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-0.5 py-0 text-[10px] ring-2 ring-background"
            aria-hidden="true"
          >
            {count > 99 ? "99+" : count}
          </Badge>
        )}
      </Link>
    </Button>
  );
}
