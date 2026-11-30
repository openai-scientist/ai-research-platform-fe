"use client";

import Link from "next/link";

import { Inbox } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useInboxQuery } from "@/hooks/use-inbox-query";

import { InboxActions } from "./inbox-actions";
import { kindOf } from "./inbox-kinds";

export function InboxList() {
  const query = useInboxQuery();
  const items = query.data?.data ?? [];

  if (query.isPending) {
    return (
      <div role="status" aria-label="Loading your inbox" className="flex flex-col gap-3">
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (query.isError && !query.data) {
    return (
      <Button variant="outline" className="self-start" onClick={() => void query.refetch()}>
        Reload inbox
      </Button>
    );
  }
  if (items.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox />
          </EmptyMedia>
          <EmptyTitle>Nothing is waiting for you</EmptyTitle>
          <EmptyDescription>
            Project invitations and requests to use your datasets show up here. Decisions in a research run are in the
            run itself.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <ul className="flex min-w-0 flex-col gap-3">
      {items.map((item) => {
        const kind = kindOf(item.kind);
        const Icon = kind.icon;
        const href = kind.href(item);
        return (
          <li
            key={`${item.kind}:${item.id}`}
            className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="break-words font-medium text-sm">{item.title}</p>
                {item.summary && (
                  <p className="line-clamp-2 break-words text-muted-foreground text-sm">{item.summary}</p>
                )}
                <p className="text-muted-foreground text-xs">
                  {kind.label}
                  {item.project_name ? ` · ${item.project_name}` : ""} ·{" "}
                  <time dateTime={item.created_at}>
                    {new Date(item.created_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
                  </time>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              {href && (
                <Button asChild variant="ghost" size="sm">
                  <Link prefetch={false} href={href}>
                    Open
                  </Link>
                </Button>
              )}
              <InboxActions item={item} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
