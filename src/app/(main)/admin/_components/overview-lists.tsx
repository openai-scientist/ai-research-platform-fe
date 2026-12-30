"use client";

import Link from "next/link";

import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuditQuery, useProjectUsageQuery } from "@/hooks/use-admin-query";
import { mergeRepeats } from "@/lib/merge-repeats";

import { timeAgo } from "../../projects/[projectId]/_components/dataset-format";
import { actionPhrase, useAuditDirectory } from "../logs/_components/audit-directory";
import { auditActivityTone } from "../logs/_components/audit-presentation";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const PROJECTS = 5;
const EVENTS = 6;
/** More than are shown: the same thing done several times in a row is one row. */
const READ = 40;
/** What agents write on their own while a run works: thousands of rows that hide what people did. */
const AGENT_NOISE = ["study_record.appended", "data.delivered"];

const toneDot = {
  success: "bg-emerald-500",
  info: "bg-sky-500",
  warning: "bg-amber-500",
  destructive: "bg-destructive",
  neutral: "bg-muted-foreground/60",
} satisfies Record<ReturnType<typeof auditActivityTone>, string>;

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      {["a", "b", "c", "d", "e"].map((key) => (
        <Skeleton key={key} className="h-9 w-full" />
      ))}
    </div>
  );
}

function SeeAll({ href, label }: { readonly href: string; readonly label: string }) {
  return (
    <CardAction>
      <Button asChild size="sm" variant="ghost">
        <Link href={href}>{label}</Link>
      </Button>
    </CardAction>
  );
}

/** The projects that used most tokens in the range; the backend lists the largest first. */
export function TopProjects({
  enabled,
  from,
  to,
}: {
  readonly enabled: boolean;
  readonly from?: string;
  readonly to?: string;
}) {
  const usage = useProjectUsageQuery({ limit: PROJECTS, offset: 0, from, to }, { enabled });
  const rows = (usage.data?.data ?? []).filter((project) => project.tokens_used > 0);
  const most = rows[0]?.tokens_used ?? 0;

  return (
    <Card className="h-full min-w-0">
      <CardHeader>
        <CardTitle>Top projects</CardTitle>
        <CardDescription>Where most tokens went in this range.</CardDescription>
        <SeeAll href="/admin/usage" label="All usage" />
      </CardHeader>
      <CardContent className="flex-1">
        {(!enabled || usage.isPending) && <ListSkeleton />}
        {usage.data && rows.length === 0 && (
          <p className="py-8 text-center text-muted-foreground text-sm">No project used tokens in this range.</p>
        )}
        {usage.isError && (
          <p className="py-8 text-center text-muted-foreground text-sm">Project usage is unavailable.</p>
        )}
        <ul className="divide-y">
          {rows.map((project) => (
            <li key={project.project_id} className="flex min-w-0 flex-col gap-2 py-2.5 text-sm first:pt-0 last:pb-0">
              <span className="flex min-w-0 items-baseline gap-4">
                <span className="min-w-0 flex-1 truncate font-medium" title={project.project_name}>
                  {project.project_name}
                </span>
                <span className="shrink-0 tabular-nums">{compact.format(project.tokens_used)}</span>
              </span>
              <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span
                  className="block h-full rounded-full bg-foreground/60"
                  style={{ width: `${Math.max(1, (project.tokens_used / most) * 100)}%` }}
                />
              </span>
              <span className="flex justify-between gap-4 text-muted-foreground text-xs">
                <span className="truncate">{project.managers?.[0]?.display_name ?? "No manager"}</span>
                <span className="shrink-0">
                  {project.last_used_at ? `Used ${timeAgo(project.last_used_at)}` : "Not used yet"}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** What people did on the platform last. */
export function RecentActivity({ enabled }: { readonly enabled: boolean }) {
  const audit = useAuditQuery({ limit: READ, offset: 0, exclude_action: AGENT_NOISE }, { enabled });
  const directory = useAuditDirectory(enabled);
  const rows = mergeRepeats(audit.data?.data ?? [], (item) =>
    [item.action, item.actor_user_id, item.project_id, item.resource_type === "project" && item.resource_id].join("|"),
  ).slice(0, EVENTS);

  return (
    <Card className="h-full min-w-0">
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>What people did last, without the steps of the agents.</CardDescription>
        <SeeAll href="/admin/logs" label="Audit log" />
      </CardHeader>
      <CardContent className="flex-1">
        {(!enabled || audit.isPending) && <ListSkeleton />}
        {audit.data && rows.length === 0 && (
          <p className="py-8 text-center text-muted-foreground text-sm">No recorded activity yet.</p>
        )}
        {audit.isError && <p className="py-8 text-center text-muted-foreground text-sm">Activity is unavailable.</p>}
        <ul className="divide-y">
          {rows.map(({ item, times }) => {
            const event = directory.view(item);
            // An event a person did to themselves, such as signing in, already names them.
            const named = ["user", "project"].includes(item.resource_type) && item.resource_id !== item.actor_user_id;
            const where = event.project ?? (named ? event.subject : null);
            return (
              <li key={item.id} className="flex min-w-0 items-start gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                <span
                  className={cn("mt-1.5 size-2 shrink-0 rounded-full", toneDot[auditActivityTone(item)])}
                  aria-hidden="true"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">
                    <span className="font-medium">{event.actor}</span> {actionPhrase(item)}
                    {times > 1 && <span className="text-muted-foreground"> × {times}</span>}
                  </span>
                  {where && <span className="truncate text-muted-foreground text-xs">{where}</span>}
                </span>
                <time dateTime={item.created_at} className="shrink-0 text-muted-foreground text-xs">
                  {timeAgo(item.created_at)}
                </time>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
