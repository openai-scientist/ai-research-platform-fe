"use client";

import { useMemo, useState } from "react";

import Link from "next/link";

import { Download, History, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { PageNav, useFitPageSize, useServerPages } from "@/components/page-nav";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { useMembersQuery } from "@/hooks/use-members-query";
import { workspaceKeys } from "@/lib/api/query-keys";
import {
  type ActivityCategory,
  type ActivityParams,
  fetchWorkspaceSettings,
  type ProjectActivity,
} from "@/lib/api/services/fetch-workspace-settings";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { projectRefOf } from "@/lib/projects/project-ref";
import { designUrl, projectUrl, stageUrl, withStageQuery, workspaceUrl } from "@/lib/projects/project-url";
import { getInitials } from "@/lib/utils";

import { ActivityDateFilters, type ActivityDates } from "./activity-date-filters";
import { projectDayBoundary } from "./activity-date-range";
import { saveProjectFile } from "./project-file-download";
import { timeZoneLabel } from "./workspace-settings-format";
import { WorkspaceSettingsLoading, WorkspaceSettingsReload } from "./workspace-settings-state";

const CATEGORIES: Record<ActivityCategory, string> = {
  research: "Research",
  data: "Data",
  members: "Members",
  settings: "Settings",
};
export const ACTIONS: Record<string, string> = {
  "run.created": "created a research run",
  "run.completed": "completed a research run",
  "run.failed": "had a research run fail",
  "run.stopped": "stopped a research run",
  "run.awaiting_review": "requested a review",
  "run.paused": "paused a research run",
  "run.resumed": "resumed a research run",
  "run.abandoned": "abandoned a research run",
  "run.gate_answered": "answered a research gate",
  "review.submitted": "submitted a review",
  "run.decision.answer_gate": "answered a research gate",
  "run.decision.approve": "approved a research decision",
  "run.decision.comment": "commented on a research decision",
  "run.decision.accept": "accepted research results",
  "run.decision.send_back": "sent research results back",
  "run.decision.rerun": "requested a rerun",
  "run.decision.stop": "requested a run to stop",
  "stage_run.started": "started a run",
  "stage_run.completed": "completed a run",
  "stage_run.failed": "ended a run as failed",
  "stage_run.stopped": "stopped a run",
  "stage_run.abandoned": "abandoned a run",
  "handoff.requested": "requested a handoff",
  "handoff.changes_requested": "asked for changes to a handoff",
  "handoff.approved": "approved a handoff",
  "handoff.rejected": "rejected a handoff",
  "handoff.accepted": "accepted a handoff",
  "handoff.declined": "declined a handoff",
  "handoff.withdrawn": "withdrew a handoff",
  "design.created": "created a design",
  "design.submitted": "submitted a design",
  "design.returned": "returned a design",
  "design.locked": "approved and locked a design",
  "comment.created": "added a comment",
  "comment.deleted": "deleted a comment",
  "dataset.created": "added a dataset",
  "dataset.version_added": "added a dataset version",
  "dataset.updated": "updated a dataset",
  "dataset.deleted": "deleted a dataset",
  "file.uploaded": "uploaded a document",
  "file.deleted": "deleted a document",
  "connection.created": "added a data connection",
  "connection.renamed": "renamed a data connection",
  "connection.reauthorized": "reauthorized a data connection",
  "connection.import_started": "started a data import",
  "connection.deleted": "deleted a data connection",
  "member.invited": "invited a member",
  "member.invite_resent": "resent an invitation",
  "member.invite_declined": "declined an invitation",
  "member.invite_cancelled": "cancelled an invitation",
  "member.joined": "joined the project",
  "member.role_changed": "changed a member's role",
  "member.removed": "removed a member",
  "member.left": "left the project",
  "project.ownership_transferred": "transferred project ownership",
  "project.owner_assigned": "gave the project a new owner as a Platform Admin",
  "report.commented": "commented on a report",
  "report.comment_deleted": "deleted a comment on a report",
  "report.approved": "approved a report as final",
  "report.approval_withdrawn": "withdrew the approval of a report",
  "settings.updated": "changed project settings",
  "project.settings_updated": "changed project settings",
  "project.tokens_requested": "asked for more tokens",
  "project.tokens_decided": "answered a request for tokens",
  "project.token_ceiling_set": "changed the token ceiling as a Platform Admin",
  "project.member_invited": "invited a member",
  "project.member_added": "joined a project",
  "project.created": "created a project",
  "project.deleted": "deleted a project",
  "session.reauthenticated": "confirmed their identity",
  "dataset.version_published": "published a dataset version",
  "project_file.uploaded": "uploaded a document",
  "project_file.deleted": "deleted a document",
  "access.denied": "was refused access",
  "project.updated": "updated the project",
  "project.archived": "archived the project",
  "project.restored": "restored the project",
  "project.completed": "completed the project",
  "project.reopened": "reopened the project",
  "integration.created": "connected a channel",
  "integration.updated": "updated an integration",
  "integration.deleted": "disconnected a channel",
  "integration.auto_disabled": "automatically disabled an integration",
};

export function resourceHref(event: ProjectActivity) {
  const { resource, project_id } = event;
  if (!resource.available || !resource.id) return null;
  const base = projectUrl(projectRefOf(project_id));
  switch (resource.type) {
    case "dataset":
      return `${base}/datasets/${encodeURIComponent(resource.id)}`;
    case "stage_run":
      return resource.workspace_id
        ? `${workspaceUrl(projectRefOf(project_id), resource.workspace_id)}?runId=${encodeURIComponent(resource.id)}`
        : stageUrl(projectRefOf(project_id), resource.stage);
    case "handoff":
      return withStageQuery(stageUrl(projectRefOf(project_id), resource.stage), { tab: "handoffs" });
    case "design":
      return designUrl(projectRefOf(project_id), resource.id, resource.run_id);
    case "project":
      return base;
    default:
      return null;
  }
}

function changeValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(changeValue).join(", ");
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return "—";
}

export function WorkspaceActivity({
  projectId,
  timezone,
  hideTitle = false,
}: {
  projectId: string;
  timezone: string;
  /** For a page that already has its own heading. */
  hideTitle?: boolean;
}) {
  const [category, setCategory] = useState<ActivityCategory | "all">("all");
  const [actor, setActor] = useState("all");
  const [action, setAction] = useState("all");
  const [dates, setDates] = useState<ActivityDates>({});
  const dateParams = useMemo(
    () => ({
      from: dates.from ? projectDayBoundary(dates.from, timezone) : undefined,
      // API `to` is exclusive; include the whole To date by using the next day's start.
      to: dates.to ? projectDayBoundary(dates.to, timezone, true) : undefined,
    }),
    [dates.from, dates.to, timezone],
  );
  const filters = useMemo<Omit<ActivityParams, "limit" | "offset">>(
    () => ({
      ...dateParams,
      ...(category === "all" ? {} : { category }),
      ...(actor === "all" ? {} : { actor }),
      ...(action === "all" ? {} : { action }),
    }),
    [dateParams, category, actor, action],
  );
  const people = useMembersQuery(projectId, { limit: 100 });
  const actions = useApiQuery([...workspaceKeys.activity(projectId), "actions"], (signal) =>
    fetchWorkspaceSettings.activityActions(projectId, signal),
  );
  const exportCsv = useApiMutation(() => fetchWorkspaceSettings.exportActivity(projectId, filters));
  const filtered = Object.keys(filters).length > 0;
  // An event is about two lines of text; the heading, the filters and the page bar come on top of the rows.
  const fit = useFitPageSize({ rowHeight: 110, chrome: 320, min: 8 });
  const { paged, query } = useServerPages<ProjectActivity>({
    queryKey: [...workspaceKeys.activity(projectId), filters],
    fetchPage: (page, signal) => fetchWorkspaceSettings.activity(projectId, { ...filters, ...page }, signal),
    pageSize: fit.size,
    resetKey: JSON.stringify(filters),
  });
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const time = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", minute: "2-digit" });
  const failed = !query.isPending && query.isError && !query.data;
  const settled = !query.isPending && !failed;
  const groups = new Map<string, ProjectActivity[]>();
  for (const event of paged.rows) {
    const day = formatter.format(new Date(event.created_at));
    const group = groups.get(day);
    if (group) group.push(event);
    else groups.set(day, [event]);
  }
  return (
    <section ref={fit.ref} className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {hideTitle ? (
          <p className="text-muted-foreground text-sm">Times are in {timeZoneLabel(timezone)}</p>
        ) : (
          <div className="flex flex-col gap-2">
            <h2 className="font-semibold text-lg">Activity</h2>
            <p className="text-muted-foreground text-sm">
              Everything recorded in this project, newest first. Times are in {timeZoneLabel(timezone)}.
            </p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={exportCsv.isPending || paged.rows.length === 0}
            onClick={async () => {
              const file = await exportCsv.mutateAsync().catch(() => null);
              if (!file) return;
              saveProjectFile(file, "activity.csv");
              toast.success(filtered ? "Filtered activity exported." : "Activity exported.");
            }}
          >
            <Download data-icon="inline-start" />
            Export CSV
          </Button>
          <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">
          {paged.total === null ? "Project history" : `${paged.total} recorded events`}
        </p>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
          <ActivityDateFilters
            value={dates}
            onChange={(next) => {
              if (next.from && next.to && next.from > next.to) {
                toast.error("The From date must be on or before the To date.");
                return;
              }
              setDates(next);
            }}
          />
          <Select value={actor} onValueChange={setActor}>
            <SelectTrigger aria-label="Filter by person" className="w-full sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">Everyone</SelectItem>
                {(people.data?.data ?? [])
                  .filter((member) => member.status === "active")
                  .map((member) => (
                    <SelectItem key={member.user_id} value={member.user_id}>
                      {member.display_name?.trim() || member.email}
                    </SelectItem>
                  ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select value={action} onValueChange={setAction}>
            <SelectTrigger aria-label="Filter by action" className="w-full sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">Any action</SelectItem>
                {(actions.data?.data ?? []).map((item) => (
                  <SelectItem key={item.action} value={item.action}>
                    {item.summary.charAt(0).toUpperCase() + item.summary.slice(1)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select value={category} onValueChange={(value) => setCategory(value as ActivityCategory | "all")}>
            <SelectTrigger aria-label="Filter activity" className="w-full sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">All activity</SelectItem>
                {Object.entries(CATEGORIES).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </div>
      {query.isPending && <WorkspaceSettingsLoading />}
      {failed && <WorkspaceSettingsReload pending={query.isFetching} onReload={() => void query.refetch()} />}
      {settled && paged.rows.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <History />
            </EmptyMedia>
            <EmptyTitle>No recorded activity</EmptyTitle>
            <EmptyDescription>
              {filtered
                ? "No recorded events match these filters. Try another person, action or date range."
                : "Activity will appear here as project events are recorded. Older events may not have been captured."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {settled &&
        paged.rows.length > 0 &&
        Array.from(groups, ([day, events]) => (
          <Card key={day}>
            <CardHeader>
              <CardTitle>{day}</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="divide-y">
                {events.map((event) => {
                  const href = resourceHref(event);
                  return (
                    <li key={event.id} className="flex items-start gap-3 py-4 first:pt-0 last:pb-0">
                      <Avatar className="size-9 shrink-0">
                        <AvatarImage
                          src={resolveAvatarUrl(event.actor.avatar_url)}
                          alt=""
                          crossOrigin="use-credentials"
                        />
                        <AvatarFallback>{getInitials(event.actor.display_name)}</AvatarFallback>
                      </Avatar>
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <p className="break-words text-sm">
                          <span className="font-medium">{event.actor.display_name}</span>{" "}
                          <span className="text-muted-foreground">{ACTIONS[event.action] ?? event.summary}</span>
                        </p>
                        {href ? (
                          <Link href={href} className="break-words text-sm underline-offset-4 hover:underline">
                            {event.resource.display_name}
                          </Link>
                        ) : (
                          event.resource.display_name !== event.actor.display_name && (
                            <p className="break-words text-sm">{event.resource.display_name}</p>
                          )
                        )}
                        {event.changes.length > 0 && (
                          <ul className="flex flex-col gap-1 pt-1 text-muted-foreground text-xs">
                            {event.changes.map((change) => (
                              <li key={change.field} className="break-words">
                                {change.field}:{" "}
                                {change.before === null && change.after === null
                                  ? "Changed"
                                  : `${changeValue(change.before)} → ${changeValue(change.after)}`}
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Badge variant="secondary">{CATEGORIES[event.category]}</Badge>
                          <time dateTime={event.created_at} className="text-muted-foreground text-xs tabular-nums">
                            {time.format(new Date(event.created_at))}
                          </time>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        ))}
      <PageNav paged={paged} noun="events" />
      {query.isError && query.data && (
        <WorkspaceSettingsReload pending={query.isFetching} onReload={() => void query.refetch()} />
      )}
    </section>
  );
}
