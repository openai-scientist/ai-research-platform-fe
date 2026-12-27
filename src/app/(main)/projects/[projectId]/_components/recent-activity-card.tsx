"use client";

import Link from "next/link";

import { cn } from "cn";
import { formatDistanceToNow } from "date-fns";
import { ArrowRight } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiQuery } from "@/hooks/use-api";
import { workspaceKeys } from "@/lib/api/query-keys";
import { fetchWorkspaceSettings } from "@/lib/api/services/fetch-workspace-settings";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { getInitials } from "@/lib/utils";

import { SectionCard } from "../../../admin/_components/admin-primitives";
import { ACTIONS, resourceHref } from "./workspace-activity";

const LIMIT = 6;

// A category is not good or bad news, so its dot stays neutral; colour is kept for status.
const CATEGORY_DOT: Record<string, string> = {
  research: "bg-muted-foreground/60",
  data: "bg-muted-foreground/60",
  members: "bg-muted-foreground/60",
  settings: "bg-muted-foreground/60",
};

/** The latest recorded events of the project, with a link to the full list for those who may open it. */
export function RecentActivityCard({
  projectId,
  canOpenAll,
  allHref,
}: {
  readonly projectId: string;
  readonly canOpenAll: boolean;
  /** Where "View all" goes; a Project Manager's log lives in Settings, a Researcher's has its own page. */
  readonly allHref: string;
}) {
  const query = useApiQuery([...workspaceKeys.activity(projectId), "recent"], (signal) =>
    fetchWorkspaceSettings.activity(projectId, { limit: LIMIT }, signal),
  );
  const events = query.data?.data ?? [];

  return (
    <SectionCard
      title="Recent activity"
      action={
        canOpenAll ? (
          <Button asChild variant="ghost" size="sm">
            <Link prefetch={false} href={allHref}>
              View all
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        ) : undefined
      }
      className="h-full"
    >
      {query.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : events.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {query.isError ? "Recent activity is not available right now." : "Nothing has happened in this project yet."}
        </p>
      ) : (
        <ul className="divide-y">
          {events.map((event) => {
            const href = resourceHref(event);
            const what = ACTIONS[event.action] ?? event.summary;
            // "Linh joined the project · Linh" says the same name twice.
            const subject =
              event.resource.display_name === event.actor.display_name ? null : event.resource.display_name;
            return (
              <li key={event.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                <Avatar className="size-8 shrink-0">
                  <AvatarImage src={resolveAvatarUrl(event.actor.avatar_url)} alt="" crossOrigin="use-credentials" />
                  <AvatarFallback className="text-[10px]">{getInitials(event.actor.display_name)}</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="truncate text-sm" title={`${event.actor.display_name} ${what}`}>
                    <span className="font-medium">{event.actor.display_name}</span> {what}
                  </p>
                  <p className="flex items-center gap-1.5 truncate text-muted-foreground text-xs">
                    <span
                      aria-hidden="true"
                      className={cn("size-1.5 shrink-0 rounded-full", CATEGORY_DOT[event.category] ?? "bg-slate-400")}
                    />
                    <span className="shrink-0">
                      {formatDistanceToNow(new Date(event.created_at), { addSuffix: true })}
                    </span>
                    {event.resource.available && subject && (
                      <>
                        <span aria-hidden="true">·</span>
                        {href ? (
                          <Link prefetch={false} href={href} className="truncate underline-offset-2 hover:underline">
                            {subject}
                          </Link>
                        ) : (
                          <span className="truncate">{subject}</span>
                        )}
                      </>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
