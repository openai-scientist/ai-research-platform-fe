"use client";

import { useMemo, useState } from "react";

import Link from "next/link";

import { useQueries } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, CheckCircle2, Database, Layers, LayoutGrid, List, Lock, Plus, Search } from "lucide-react";

import { EmptyState } from "@/components/affectui/empty-state-clean";
import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { type DatasetItem, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import { projectRefOf } from "@/lib/projects/project-ref";
import { workspacesUrl, workspaceUrl } from "@/lib/projects/project-url";

import { dswTone } from "./studio-tone";
import type { DerivedPhaseState } from "./workflow/types";
import {
  filterCounts,
  formatCount,
  type GalleryFilter,
  matchesFilter,
  mostUrgent,
  runPosition,
  runUrl,
  type WorkspaceSummary,
} from "./workspace-model";
import { WorkspaceStatusBadge } from "./workspace-status";

type ViewMode = "grid" | "list";

const PHASE_STEP_INDEX: Record<string, number> = {
  choose: 1,
  intake: 2,
  understand: 3,
  survey: 4,
  diagnose: 5,
  treat: 6,
  explore: 7,
  verify: 8,
  validate: 8,
  handoff: 9,
};

function resolveWorkspaceMeta(
  projectId: string,
  summary: WorkspaceSummary,
  dataset: DatasetItem | undefined,
  canWrite: boolean,
) {
  const urgent = mostUrgent([summary]);
  const latestRun = urgent?.run ?? summary.runs[0] ?? null;
  const linked = summary.checked || Boolean(summary.versionId);
  const metrics = [
    summary.rows !== null && `${formatCount(summary.rows)} rows`,
    summary.columns !== null && `${formatCount(summary.columns)} cols`,
  ].filter(Boolean);

  const states = latestRun?.states ?? [];
  const totalSteps = states.length || 9;
  const doneCount = states.filter((s) => s.status === "done").length;
  const isCompleted = Boolean(
    latestRun && (latestRun.state === "done" || latestRun.handedOff || (states.length > 0 && doneCount === totalSteps)),
  );

  let action = summary.runs.length ? "Open latest run" : "Start first run";
  if (isCompleted) action = "View handoff";
  if (!summary.setupDone) action = summary.checked ? "Review setup" : linked ? "Continue setup" : "Choose dataset";
  if (urgent) action = urgent.waiting ? "Review decision" : "View progress";
  if (!canWrite) action = "View workspace";

  const position = urgent ? runPosition(urgent.run) : latestRun && !isCompleted ? runPosition(latestRun) : null;
  const stepLabel = isCompleted
    ? latestRun?.handedOff
      ? "Published · All steps done"
      : "Completed"
    : (position?.label ?? (summary.setupDone ? "Ready" : linked ? "Setup" : "Not configured"));
  const stepKey = stepLabel.toLowerCase().split(" ")[0] ?? "";
  const stepNum = isCompleted
    ? totalSteps
    : (PHASE_STEP_INDEX[stepKey] ??
      (doneCount > 0 ? Math.min(totalSteps, doneCount + 1) : summary.setupDone ? 3 : linked ? 2 : 1));
  const stepCounterLabel = isCompleted ? `${totalSteps} / ${totalSteps} done` : `Step ${stepNum} of ${totalSteps}`;

  const subtitle = urgent
    ? [`Run ${urgent.run.tag}`, stepLabel].filter(Boolean).join(" · ")
    : (summary.description ?? stepLabel);

  const runsLabel = `${summary.runs.length} ${summary.runs.length === 1 ? "run" : "runs"}`;
  const href = urgent
    ? activeRunHref(projectId, urgent)
    : isCompleted
      ? `${workspaceUrl(projectRefOf(projectId), summary.home.id)}?view=handoffs`
      : workspaceUrl(projectRefOf(projectId), summary.home.id);
  const datasetName = dataset?.name ?? (linked ? "Workspace dataset" : "No dataset selected");

  return {
    urgent,
    linked,
    metrics,
    action,
    stepLabel,
    stepNum,
    stepCounterLabel,
    isCompleted,
    states,
    subtitle,
    runsLabel,
    href,
    datasetName,
  };
}

function activeRunHref(projectId: string, { summary, run, waiting }: NonNullable<ReturnType<typeof mostUrgent>>) {
  const url = runUrl(workspacesUrl(projectRefOf(projectId)), run, summary.home.id);
  return waiting ? url + (run.legacy ? "&" : "?") + "decision=1" : url;
}

function MiniStepProgress({
  currentStep,
  waiting,
  completed,
  states,
}: {
  currentStep: number;
  waiting: boolean;
  completed: boolean;
  states: readonly DerivedPhaseState[];
}) {
  if (states.length > 0) {
    return (
      <div
        role="img"
        className="flex items-center gap-1"
        aria-label={completed ? `All ${states.length} steps complete` : `Step ${currentStep} of ${states.length}`}
      >
        {states.map((step) => (
          <span
            key={step.key}
            title={`${step.title}: ${step.status}`}
            className={cn(
              "h-1.5 flex-1 rounded-full transition-colors",
              completed || step.status === "done"
                ? "bg-emerald-500/80"
                : step.needsYou
                  ? "bg-amber-500"
                  : step.status === "in_progress"
                    ? "bg-sky-500"
                    : "bg-muted",
            )}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      role="img"
      className="flex items-center gap-1"
      aria-label={completed ? "All 9 steps complete" : `Step ${currentStep} of 9`}
    >
      {Array.from({ length: 9 }, (_, idx) => {
        const step = idx + 1;
        const done = completed || step < currentStep;
        const current = !completed && step === currentStep;
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed 9-step bar
            key={idx}
            className={cn(
              "h-1.5 flex-1 rounded-full transition-colors",
              done ? "bg-emerald-500/80" : current ? (waiting ? "bg-amber-500" : "bg-sky-500") : "bg-muted",
            )}
          />
        );
      })}
    </div>
  );
}

function WorkspaceCard({
  projectId,
  summary,
  dataset,
  canWrite,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset?: DatasetItem;
  canWrite: boolean;
}) {
  if (summary.loading) {
    return <Skeleton className="h-48 w-full rounded-xl" />;
  }

  const {
    urgent,
    linked,
    metrics,
    action,
    stepLabel,
    stepNum,
    stepCounterLabel,
    isCompleted,
    states,
    subtitle,
    runsLabel,
    href,
    datasetName,
  } = resolveWorkspaceMeta(projectId, summary, dataset, canWrite);

  return (
    <Link
      href={href}
      className="group flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 text-sm transition-all hover:border-foreground/25 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex flex-col gap-3.5">
        {/* Top row: Workspace name + single status badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold text-base text-foreground tracking-tight" title={summary.name}>
              {summary.name}
            </h2>
            <p className="mt-0.5 truncate text-muted-foreground text-xs">{subtitle}</p>
          </div>
          <div className="shrink-0">
            {summary.setupDone ? (
              <WorkspaceStatusBadge status={summary.status} />
            ) : (
              <Badge variant="secondary">Draft</Badge>
            )}
          </div>
        </div>

        {/* Dataset metadata */}
        <div className="flex items-start gap-2.5 rounded-lg bg-muted/35 px-3 py-2.5">
          <Database
            aria-hidden
            className={cn("mt-0.5 size-4 shrink-0", linked ? dswTone.dataIcon : "text-muted-foreground")}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate font-medium text-foreground text-xs" title={datasetName}>
                {datasetName}
              </p>
              {summary.versionChip ? (
                <span className="shrink-0 rounded bg-background px-1.5 py-px font-mono text-[10px] text-muted-foreground ring-1 ring-border">
                  {summary.versionChip}
                </span>
              ) : (
                dataset?.latest_version && (
                  <span className="shrink-0 rounded bg-background px-1.5 py-px font-mono text-[10px] text-muted-foreground ring-1 ring-border">
                    v{dataset.latest_version.version_number}
                  </span>
                )
              )}
            </div>
            {linked && (
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                <span>{metrics.join(" · ") || summary.versionChip}</span>
                {summary.sealed && (
                  <span className={`inline-flex items-center gap-0.5 font-medium ${dswTone.completeIcon}`}>
                    · <Lock aria-hidden className="size-2.5" /> Sealed
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 9-step visual progress */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span
              className={cn(
                "inline-flex items-center gap-1",
                isCompleted && "font-medium text-emerald-700 dark:text-emerald-400",
              )}
            >
              {isCompleted && <CheckCircle2 className="size-3 shrink-0" aria-hidden />}
              {stepLabel}
            </span>
            <span className="font-mono tabular-nums">{stepCounterLabel}</span>
          </div>
          <MiniStepProgress
            currentStep={stepNum}
            waiting={Boolean(urgent?.waiting)}
            completed={isCompleted}
            states={states}
          />
        </div>
      </div>

      {/* Footer: Runs count + clean action */}
      <div className="flex items-center justify-between gap-2 border-t pt-3 text-xs">
        <span className="font-mono text-muted-foreground tabular-nums">{runsLabel}</span>
        <span className="inline-flex items-center gap-1 font-medium text-foreground transition-colors group-hover:text-primary">
          {action}
          <ArrowRight aria-hidden className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </span>
      </div>
    </Link>
  );
}

const rowLayout =
  "grid items-center gap-x-4 gap-y-2 px-5 @3xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.1fr)_7.5rem_5rem_9.5rem]";

function WorkspaceRow({
  projectId,
  summary,
  dataset,
  canWrite,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset?: DatasetItem;
  canWrite: boolean;
}) {
  if (summary.loading) {
    return (
      <div className="px-5 py-3.5">
        <Skeleton className="h-10 w-full rounded-lg" />
      </div>
    );
  }

  const { linked, metrics, action, subtitle, runsLabel, href, datasetName } = resolveWorkspaceMeta(
    projectId,
    summary,
    dataset,
    canWrite,
  );

  return (
    <Link
      href={href}
      className={cn(
        rowLayout,
        "group grid-cols-[minmax(0,1fr)_auto] py-3.5 text-sm transition-colors hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      )}
    >
      {/* Workspace identity (clean, no duplicate status icon box) */}
      <div className="min-w-0">
        <h2 className="truncate font-semibold text-sm text-foreground" title={summary.name}>
          {summary.name}
        </h2>
        <p className="mt-0.5 truncate text-muted-foreground text-xs">{subtitle}</p>
      </div>

      {/* Dataset info */}
      <div className="col-span-full flex min-w-0 items-center gap-2 @3xl:col-auto">
        <Database
          aria-hidden
          className={cn("size-3.5 shrink-0", linked ? dswTone.dataIcon : "text-muted-foreground")}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate font-medium text-xs text-foreground" title={datasetName}>
              {datasetName}
            </p>
            {dataset?.latest_version && (
              <span className="shrink-0 rounded bg-muted px-1.5 py-px font-mono text-[10px] text-muted-foreground">
                v{dataset.latest_version.version_number}
              </span>
            )}
          </div>
          {linked && (
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
              <span>{metrics.join(" · ") || summary.versionChip}</span>
              {summary.sealed && (
                <span className={`inline-flex items-center gap-0.5 font-medium ${dswTone.completeIcon}`}>
                  · <Lock aria-hidden className="size-2.5" /> Sealed
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Status */}
      <div className="col-start-2 row-start-1 justify-self-end @3xl:col-auto @3xl:row-auto @3xl:justify-self-start">
        {summary.setupDone ? (
          <WorkspaceStatusBadge status={summary.status} />
        ) : (
          <Badge variant="secondary">Draft</Badge>
        )}
      </div>

      {/* Runs count */}
      <span className="hidden font-mono text-muted-foreground text-xs tabular-nums @3xl:inline">{runsLabel}</span>

      {/* Next step action (clean neutral link, no competing color fill) */}
      <div className="col-span-full flex justify-end @3xl:col-auto">
        <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-foreground text-xs transition-colors group-hover:text-primary">
          {action}
          <ArrowRight aria-hidden className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </span>
      </div>
    </Link>
  );
}

export function WorkspacesGalleryView({
  projectId,
  summaries,
  loading,
  canWrite,
  onCreate,
}: {
  projectId: string;
  summaries: readonly WorkspaceSummary[];
  loading: boolean;
  canWrite: boolean;
  onCreate: () => void;
}) {
  const [filter, setFilter] = useState<GalleryFilter>("all");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");

  const datasets = useDatasetsQuery(
    projectId,
    { limit: 100 },
    {
      enabled: summaries.some((item) => Boolean(item.versionId)),
      silentErrorCodes: ["FORBIDDEN", "NOT_FOUND"],
    },
  );
  const datasetList = datasets.data?.data ?? [];
  const unmatchedVersionIds = useMemo(() => {
    const latestIds = new Set(datasetList.map((item) => item.latest_version?.id).filter(Boolean));
    return summaries.filter((s) => s.versionId && !latestIds.has(s.versionId)).length;
  }, [datasetList, summaries]);

  // Workspaces opened via /data/open pin an `intake` or `published` version id that differs from `latest_version.id`.
  const allVersionsQueries = useQueries({
    queries: datasetList.map((dataset) => ({
      queryKey: ["projects", projectId, "datasets", dataset.id, "versions", "all"],
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await fetchDatasets.getVersions(projectId, dataset.id, { limit: 100, kind: "all" }, signal)).data,
      enabled: unmatchedVersionIds > 0,
      staleTime: 60000,
      retry: false,
    })),
  });

  const byVersion = useMemo(() => {
    const map = new Map<string, DatasetItem>();
    for (let i = 0; i < datasetList.length; i += 1) {
      const item = datasetList[i];
      if (!item) continue;
      if (item.latest_version?.id) map.set(item.latest_version.id, item);
      for (const version of allVersionsQueries[i]?.data ?? []) {
        map.set(version.id, item);
      }
    }
    return map;
  }, [allVersionsQueries, datasetList]);
  const counts = filterCounts(summaries);
  const needle = search.trim().toLowerCase();
  const shown = summaries.filter((item) => {
    const dataset = item.versionId ? byVersion.get(item.versionId) : undefined;
    return (
      matchesFilter(item, filter) && [item.name, dataset?.name].some((name) => name?.toLowerCase().includes(needle))
    );
  });

  const priority = { needs_you: 0, running: 1, setup: 2, ready: 2 };
  shown.sort((a, b) => priority[a.status] - priority[b.status]);

  return (
    <div className="@container flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-heading font-semibold text-2xl tracking-tight sm:text-3xl">Data workspaces</h1>
          <p className="text-muted-foreground text-sm">
            Prepare, diagnose, and seal datasets with the data agent before running downstream studies.
          </p>
        </div>
        {canWrite && (loading || summaries.length > 0) && (
          <Button onClick={onCreate}>
            <Plus data-icon="inline-start" />
            New workspace
          </Button>
        )}
      </header>

      {/* Flat toolbar: Filter tabs on left, Search + Card/List toggle on right */}
      {summaries.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl<GalleryFilter>
            aria-label="Filter workspaces"
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: `All (${counts.all})` },
              { value: "active", label: `Active (${counts.active})` },
              { value: "needs_you", label: `Needs you (${counts.needs_you})` },
              { value: "drafts", label: `Drafts (${counts.drafts})` },
            ]}
          />

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search workspaces or datasets…"
                aria-label="Search workspaces or datasets"
                className="h-8 bg-background pl-8 text-xs"
              />
            </div>
            <fieldset
              aria-label="Layout view"
              className="inline-flex h-8 shrink-0 items-center rounded-lg border bg-muted/40 p-0.5"
            >
              <button
                type="button"
                aria-label="Card view"
                aria-pressed={viewMode === "grid"}
                onClick={() => setViewMode("grid")}
                className={cn(
                  "grid size-7 cursor-pointer place-items-center rounded-md transition-colors",
                  viewMode === "grid"
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <LayoutGrid className="size-3.5" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="List view"
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
                className={cn(
                  "grid size-7 cursor-pointer place-items-center rounded-md transition-colors",
                  viewMode === "list"
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <List className="size-3.5" aria-hidden />
              </button>
            </fieldset>
          </div>
        </div>
      )}

      {/* Content: Loading / Empty / Card Grid / Flat List */}
      {loading ? (
        viewMode === "grid" ? (
          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-48 rounded-xl" />
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-14 rounded-xl" />
            ))}
          </div>
        )
      ) : canWrite && !summaries.length ? (
        <div className="rounded-xl border border-dashed p-10">
          <EmptyState
            icon={<Layers className={`size-5 ${dswTone.dataIcon}`} />}
            title="Create your first workspace"
            text="Pick a dataset, define your research question, and let the data agent guide quality checks and holdout sealing."
            action={
              <Button onClick={onCreate}>
                <Plus data-icon="inline-start" /> New workspace
              </Button>
            }
          />
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10">
          <EmptyState
            icon={<Search className="size-5 text-muted-foreground" />}
            title="No matching workspaces"
            text={needle ? `Nothing matches “${search.trim()}”.` : "No workspace has this status right now."}
          />
        </div>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3">
          {shown.map((summary) => (
            <WorkspaceCard
              key={summary.home.id}
              projectId={projectId}
              summary={summary}
              dataset={summary.versionId ? byVersion.get(summary.versionId) : undefined}
              canWrite={canWrite}
            />
          ))}
        </div>
      ) : (
        <section aria-label="Workspace list" className="overflow-hidden rounded-xl border bg-card">
          <div className="divide-y">
            <div
              aria-hidden
              className={`${rowLayout} hidden bg-muted/30 py-2.5 font-medium text-[11px] text-muted-foreground uppercase tracking-wide @3xl:grid`}
            >
              <span>Workspace</span>
              <span>Dataset</span>
              <span>Status</span>
              <span>Runs</span>
              <span className="text-right">Next step</span>
            </div>
            {shown.map((summary) => (
              <WorkspaceRow
                key={summary.home.id}
                projectId={projectId}
                summary={summary}
                dataset={summary.versionId ? byVersion.get(summary.versionId) : undefined}
                canWrite={canWrite}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
