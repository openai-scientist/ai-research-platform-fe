"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import { useInfiniteQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowLeft, Calendar, Database, History, Link2, Lock } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { type StudyRecordItem, subscribeWorkspaceEvents } from "@/lib/api/services/dsw";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { type RunDataset, stageRuns } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { stageUrl } from "@/lib/projects/project-url";

const numFmt = new Intl.NumberFormat("en-US");

type ActivityRecord = { id: string; kind: string; seq?: number; createdAt?: string; payload: unknown };

function humanizeKind(kind: string): string {
  const cleaned = kind.replaceAll("_", " ").replaceAll(".", " · ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : "Activity";
}

function formatDateTime(value: string | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function extractReadableFacts(payload: unknown): {
  headline: string | null;
  details: Array<{ label: string; value: string }>;
} {
  if (!payload || typeof payload !== "object") {
    return { headline: typeof payload === "string" && payload.trim() ? payload.trim() : null, details: [] };
  }
  const obj = payload as Record<string, unknown>;
  const headline =
    (typeof obj.summary === "string" && obj.summary.trim()) ||
    (typeof obj.message === "string" && obj.message.trim()) ||
    (typeof obj.title === "string" && obj.title.trim()) ||
    (typeof obj.question === "string" && obj.question.trim()) ||
    (typeof obj.text === "string" && obj.text.trim()) ||
    (typeof obj.reason === "string" && obj.reason.trim()) ||
    null;

  const details: Array<{ label: string; value: string }> = [];
  for (const [key, val] of Object.entries(obj)) {
    if (["summary", "message", "title", "question", "text", "reason"].includes(key)) continue;
    if (/(^|_)id$/i.test(key) || /sha256|hash|token/i.test(key)) continue;
    if (typeof val === "string" && val.trim() && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(val.trim())) {
      const text = val.trim();
      details.push({
        label: humanizeKind(key),
        value: text.length > 120 ? `${text.slice(0, 119)}…` : text,
      });
    } else if (typeof val === "number" && Number.isFinite(val)) {
      details.push({ label: humanizeKind(key), value: numFmt.format(val) });
    } else if (typeof val === "boolean") {
      details.push({ label: humanizeKind(key), value: val ? "Yes" : "No" });
    } else if (Array.isArray(val) && val.length > 0) {
      const strs = val
        .filter((item): item is string => typeof item === "string" && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(item))
        .slice(0, 4);
      if (strs.length > 0) {
        details.push({
          label: humanizeKind(key),
          value: val.length > 4 ? `${strs.join(", ")} +${val.length - 4}` : strs.join(", "),
        });
      }
    }
    if (details.length >= 6) break;
  }

  return { headline, details };
}

function statusPillClass(status: string): string {
  if (status === "completed") {
    return "border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300";
  }
  if (status === "failed") {
    return "border-rose-500/35 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300";
  }
  if (status === "stopped") {
    return "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:border-amber-400/35 dark:text-amber-200";
  }
  return "border-border bg-muted/60 text-muted-foreground";
}

function ActivityList({ records }: { records: ActivityRecord[] }) {
  if (!records.length) {
    return (
      <Empty className="border bg-card py-10">
        <EmptyHeader>
          <History className="size-7 text-muted-foreground" aria-hidden />
          <EmptyTitle>No recorded activity</EmptyTitle>
          <EmptyDescription>No activity entries were recorded for this run.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <section aria-label="Recorded activity" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-mono font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
          Activity timeline ({records.length})
        </h2>
      </div>
      <ol className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card">
        {records.map((record) => {
          const { headline, details } = extractReadableFacts(record.payload);
          const timestamp = formatDateTime(record.createdAt);
          return (
            <li key={record.id} className="flex flex-col gap-1.5 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  {record.seq != null && (
                    <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">#{record.seq}</span>
                  )}
                  <Badge variant="secondary" className="h-5 px-2 font-medium text-[10.5px]">
                    {humanizeKind(record.kind)}
                  </Badge>
                </div>
                {timestamp && (
                  <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                    {timestamp}
                  </span>
                )}
              </div>

              {headline && <p className="text-foreground/90 leading-relaxed">{headline}</p>}

              {details.length > 0 && (
                <dl className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                  {details.map((item) => (
                    <div key={`${item.label}:${item.value}`} className="inline-flex items-baseline gap-1.5">
                      <dt className="text-muted-foreground">{item.label}:</dt>
                      <dd className="font-medium text-foreground">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function ActivityFrame({
  workspace,
  badge,
  title,
  subtitle,
  meta,
  datasets,
  children,
}: {
  workspace: ProjectWorkspace;
  badge?: { label: string; className?: string };
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  datasets?: RunDataset[];
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground hover:text-foreground">
          <Link href={stageUrl(projectRefOf(workspace.project_id), workspace.kind)}>
            <ArrowLeft data-icon="inline-start" className="size-3.5" />
            Back to stage
          </Link>
        </Button>
        <Badge variant="outline" className="gap-1.5 font-normal text-muted-foreground text-xs">
          <Lock className="size-3" aria-hidden />
          Read-only archive
        </Badge>
      </div>

      <header className="flex flex-col gap-2.5 rounded-xl border border-border/80 bg-card p-5">
        <div className="flex flex-wrap items-center gap-2">
          {badge && (
            <Badge variant="outline" className={cn("h-5 px-2 text-[10.5px] capitalize", badge.className)}>
              {badge.label}
            </Badge>
          )}
          {meta && (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
              <Calendar className="size-3" aria-hidden />
              {meta}
            </span>
          )}
        </div>
        <h1 className="font-heading font-semibold text-xl tracking-tight sm:text-2xl">{title}</h1>
        {subtitle && <p className="text-muted-foreground text-sm leading-relaxed">{subtitle}</p>}

        {datasets && datasets.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 border-border/60 border-t pt-3">
            {datasets.map((ds) => (
              <span
                key={`${ds.version_id}:${ds.role}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-muted/35 px-2.5 py-1 text-xs"
              >
                <Database className="size-3 text-muted-foreground" aria-hidden />
                <span className="font-medium text-foreground">{ds.dataset_name ?? "Dataset"}</span>
                <span className="font-mono text-[11px] text-muted-foreground">v{ds.number}</span>
                <span className="text-[10.5px] text-muted-foreground capitalize">· {ds.role}</span>
                {ds.key && (
                  <span className="inline-flex items-center gap-0.5 font-mono text-[10.5px] text-muted-foreground">
                    <Link2 className="size-2.5" aria-hidden />
                    {ds.key}
                  </span>
                )}
              </span>
            ))}
          </div>
        )}
      </header>

      {children}
    </div>
  );
}

export function LegacyWorkspaceActivity({ workspace }: { workspace: ProjectWorkspace }) {
  const [records, setRecords] = useState<StudyRecordItem[]>([]);
  const [caughtUp, setCaughtUp] = useState(false);

  useEffect(() => {
    setRecords([]);
    setCaughtUp(false);
    return subscribeWorkspaceEvents(
      workspace.project_id,
      workspace.id,
      { after: 0 },
      {
        onRecord: (record) =>
          setRecords((current) => (current.some((item) => item.id === record.id) ? current : [...current, record])),
        onDelta: () => undefined,
        onCaughtUp: () => setCaughtUp(true),
        onSessionEnded: () => toast.error("Could not load workspace activity."),
      },
    );
  }, [workspace.id, workspace.project_id]);

  return (
    <ActivityFrame
      workspace={workspace}
      badge={{ label: "Archived workspace" }}
      title={workspace.name.replace(/^\[dsw-run:[^\]]+\]\s*/i, "")}
      subtitle="Historical read-only record preserved from an earlier workspace."
    >
      {!caughtUp && records.length === 0 ? (
        <div className="flex flex-col gap-2.5" role="status" aria-label="Loading activity">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : (
        <ActivityList
          records={records.map((record) => ({
            id: record.id,
            kind: record.kind,
            seq: record.seq,
            createdAt: record.created_at,
            payload: record.payload,
          }))}
        />
      )}
    </ActivityFrame>
  );
}

export function FrozenRunActivity({ workspace, runId }: { workspace: ProjectWorkspace; runId: string }) {
  const query = useInfiniteQuery({
    queryKey: ["frozen-run-activity", workspace.project_id, workspace.id, runId],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => stageRuns.detail(workspace.project_id, workspace.id, runId, pageParam, signal),
    getNextPageParam: (lastPage) => lastPage.data.next_after ?? undefined,
  });

  useEffect(() => {
    if (query.error) {
      toast.error(query.error instanceof Error ? query.error.message : "Could not load run details.");
    }
  }, [query.error]);

  const run = query.data?.pages[0]?.data;
  const records = query.data?.pages.flatMap((page) => page.data.records) ?? [];
  const runNumber = run ? `#${String(run.number).padStart(3, "0")}` : null;
  const dateRange = run?.started_at
    ? [`Started ${formatDateTime(run.started_at)}`, run.finished_at ? `Ended ${formatDateTime(run.finished_at)}` : null]
        .filter(Boolean)
        .join(" · ")
    : null;

  return (
    <ActivityFrame
      workspace={workspace}
      badge={
        run
          ? {
              label: `${runNumber} · ${run.status.replaceAll("_", " ")}`,
              className: statusPillClass(run.status),
            }
          : undefined
      }
      title={run?.title || workspace.name.replace(/^\[dsw-run:[^\]]+\]\s*/i, "")}
      subtitle={run?.purpose}
      meta={dateRange}
      datasets={run?.datasets}
    >
      {query.isPending ? (
        <div className="flex flex-col gap-2.5" role="status" aria-label="Loading run details">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : (
        run && (
          <>
            <ActivityList
              records={records.map((record, index) => ({
                id: typeof record.id === "string" ? record.id : String(index),
                kind: typeof record.kind === "string" ? record.kind : "Record",
                seq: typeof record.seq === "number" ? record.seq : undefined,
                createdAt: typeof record.created_at === "string" ? record.created_at : undefined,
                payload: record.payload ?? record,
              }))}
            />
            {query.hasNextPage && (
              <div className="flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={query.isFetchingNextPage}
                  onClick={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage && <Spinner data-icon="inline-start" />}
                  {query.isFetchingNextPage ? "Loading more…" : "Load more activity"}
                </Button>
              </div>
            )}
          </>
        )
      )}
    </ActivityFrame>
  );
}
