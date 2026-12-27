"use client";

import { Fragment, useState } from "react";

import { cn } from "cn";
import { ChevronRight, History } from "lucide-react";

import { type PagedList, PageNav } from "@/components/page-nav";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AuditItem } from "@/lib/api/services/fetch-admin";
import { getInitials } from "@/lib/utils";

import { AuditDetailsDialog, type AuditEventView } from "./audit-details";
import { actionPhrase, auditCategory } from "./audit-directory";
import { auditActivityTone, auditTransition, readableValue } from "./audit-presentation";

const dayFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  year: "numeric",
  month: "long",
  day: "numeric",
});
const timeFormatter = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit" });

const toneDot = {
  success: "bg-emerald-500",
  info: "bg-sky-500",
  warning: "bg-amber-500",
  destructive: "bg-destructive",
  neutral: "bg-muted-foreground/60",
} satisfies Record<ReturnType<typeof auditActivityTone>, string>;

/** "Today", "Yesterday", or the date. */
function dayHeading(date: Date) {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const label = dayFormatter.format(date);
  if (label === dayFormatter.format(today)) return "Today";
  if (label === dayFormatter.format(yesterday)) return "Yesterday";
  return label;
}

/** The audit events of a page as a table, a thin row per day; a row opens its details on the right. */
export function AdminAuditActivity({
  paged,
  view,
  pending,
  failed,
  enabled,
  filtered,
}: {
  paged: PagedList<AuditItem>;
  view: (item: AuditItem) => AuditEventView;
  pending: boolean;
  failed: boolean;
  enabled: boolean;
  filtered: boolean;
}) {
  const rows = paged.rows;
  const [openId, setOpenId] = useState<string | null>(null);
  const openIndex = rows.findIndex((item) => item.id === openId);
  const opened = openIndex >= 0 ? view(rows[openIndex]) : null;

  if (!enabled || pending) {
    return <Skeleton role="status" aria-label="Loading activity" className="h-96 w-full rounded-xl" />;
  }

  if (rows.length === 0) {
    let title = "No recorded activity";
    let text = "Platform actions appear here as they are recorded.";
    if (failed) {
      title = "Activity is unavailable";
      text = "Refresh to try again.";
    } else if (filtered) {
      text = "No recorded events match these filters. Try another activity, project or date range.";
    }
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <History />
          </EmptyMedia>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{text}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  let lastDay = "";

  return (
    <>
      <Card className="py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-24 pl-4">Time</TableHead>
                <TableHead className="w-48">Performed by</TableHead>
                <TableHead>Activity</TableHead>
                <TableHead className="hidden lg:table-cell">Affected</TableHead>
                <TableHead className="hidden w-28 md:table-cell">Category</TableHead>
                <TableHead className="w-10 pr-4">
                  <span className="sr-only">Details</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((item) => {
                const event = view(item);
                const date = new Date(item.created_at);
                const day = dayHeading(date);
                const newDay = day !== lastDay;
                lastDay = day;
                const change = auditTransition(item);
                const label = `${event.actor} ${actionPhrase(item)}`;
                return (
                  <Fragment key={item.id}>
                    {newDay && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          colSpan={6}
                          className="bg-muted/40 py-1.5 pl-4 font-medium text-muted-foreground text-xs"
                        >
                          {day}
                        </TableCell>
                      </TableRow>
                    )}
                    <TableRow
                      data-state={item.id === openId ? "selected" : undefined}
                      className="cursor-pointer"
                      onClick={() => setOpenId(item.id)}
                    >
                      <TableCell className="pl-4 align-top">
                        <span className="flex items-center gap-2 text-muted-foreground text-xs tabular-nums">
                          <span
                            className={cn("size-1.5 shrink-0 rounded-full", toneDot[auditActivityTone(item)])}
                            aria-hidden="true"
                          />
                          <time dateTime={item.created_at}>{timeFormatter.format(date)}</time>
                        </span>
                      </TableCell>
                      <TableCell className="align-top">
                        <span className="flex min-w-0 items-center gap-2">
                          <Avatar className="size-6 shrink-0">
                            <AvatarFallback className="text-[0.625rem]">
                              {item.actor_user_id ? getInitials(event.actor) : "SY"}
                            </AvatarFallback>
                          </Avatar>
                          <span className="truncate font-medium" title={event.actorEmail}>
                            {event.actor}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-normal align-top">
                        <span className="flex flex-col gap-0.5">
                          <span className="first-letter:uppercase">{actionPhrase(item)}</span>
                          {change && (
                            <span className="text-muted-foreground text-xs">
                              {readableValue(change.before)} → {readableValue(change.after)}
                            </span>
                          )}
                          {/* Narrow screens have no Affected column: the target reads under the activity. */}
                          <span className="text-muted-foreground text-xs lg:hidden">
                            {event.subject}
                            {event.project && ` · ${event.project}`}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="hidden max-w-72 align-top lg:table-cell">
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="truncate">{event.subject}</span>
                          {event.project && (
                            <span className="truncate text-muted-foreground text-xs">{event.project}</span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="hidden align-top md:table-cell">
                        <Badge variant="secondary">{auditCategory(item)}</Badge>
                      </TableCell>
                      <TableCell className="pr-4 text-right align-top">
                        <button
                          type="button"
                          aria-label={`Details: ${label}`}
                          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                          onClick={(clickEvent) => {
                            clickEvent.stopPropagation();
                            setOpenId(item.id);
                          }}
                        >
                          <ChevronRight className="size-4" />
                        </button>
                      </TableCell>
                    </TableRow>
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <PageNav paged={paged} noun="events" />
      <AuditDetailsDialog
        event={opened}
        position={openIndex >= 0 ? `${openIndex + 1} of ${rows.length} on this page` : undefined}
        onOpenChange={(open) => !open && setOpenId(null)}
        onPrevious={openIndex > 0 ? () => setOpenId(rows[openIndex - 1].id) : undefined}
        onNext={openIndex >= 0 && openIndex < rows.length - 1 ? () => setOpenId(rows[openIndex + 1].id) : undefined}
      />
    </>
  );
}
