"use client";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, History, Plus, Search, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { DatasetItem } from "@/lib/api/services/fetch-datasets";
import { projectRefOf } from "@/lib/projects/project-ref";
import { workspaceUrl } from "@/lib/projects/project-url";

import { type RunItem, runDatasetName, runLine, runMeta } from "./home-model";
import { dswTone } from "./studio-tone";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

export function runHref(run: RunItem) {
  return workspaceUrl(projectRefOf(run.run.project_id), run.run.id) + (run.legacy ? "?studio=1" : "");
}

/** The dataset a run worked on, as Explore shows a session's datasets. */
export function DatasetChip({ name }: { name: string }) {
  return (
    <Badge
      variant="secondary"
      className={`h-4.5 max-w-[9.5rem] border px-1.5 font-medium text-[10.5px] ${dswTone.data}`}
      title={name}
    >
      <span className="truncate">{name}</span>
    </Badge>
  );
}

/** A run in the sidebar, laid out like an Explore history item. */
function RunListItem({ run, datasets }: { run: RunItem; datasets: readonly DatasetItem[] }) {
  const dataset = runDatasetName(run, datasets);
  const line = runLine(run);
  const meta = runMeta(run);
  const waiting = run.state === "waiting";
  return (
    <li>
      <Link
        href={runHref(run)}
        className={cn(
          "flex min-w-0 flex-col gap-1 rounded-lg px-2.5 py-2 transition-colors hover:bg-muted/60",
          waiting && "bg-amber-500/10 ring-1 ring-amber-500/30 hover:bg-amber-500/15",
          FOCUS,
        )}
      >
        <span className="truncate font-medium text-[13px] text-foreground leading-snug">{run.title}</span>
        {line && <span className="truncate text-foreground/75 text-xs leading-snug">{line}</span>}
        {dataset && (
          <span className="flex pt-0.5">
            <DatasetChip name={dataset} />
          </span>
        )}
        {run.loading ? (
          <Skeleton className="h-3 w-28" />
        ) : (
          meta && (
            <span
              className={cn(
                "truncate text-[11px] text-foreground/60 tabular-nums dark:text-muted-foreground",
                waiting && dswTone.attentionIcon,
              )}
            >
              {meta}
            </span>
          )
        )}
      </Link>
    </li>
  );
}

/** Runs of the workspace: unfinished ones first, then finished ones. Only the list scrolls. */
export function RunsSidebar({
  runs,
  datasets,
  search,
  onSearch,
  canWrite,
  busy,
  onNewRun,
  onClose,
}: {
  runs: readonly RunItem[];
  datasets: readonly DatasetItem[];
  search: string;
  onSearch: (text: string) => void;
  canWrite: boolean;
  busy: boolean;
  onNewRun: () => void;
  onClose: () => void;
}) {
  const needle = search.trim().toLowerCase();
  const visible = runs.filter(
    (run) =>
      !needle ||
      (run.title + " " + run.run.name + " " + (runDatasetName(run, datasets) ?? "")).toLowerCase().includes(needle),
  );
  const groups = [
    { key: "open", label: "Open", items: visible.filter((run) => run.state !== "done") },
    { key: "done", label: "Finished", items: visible.filter((run) => run.state === "done") },
  ].filter((group) => group.items.length > 0);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3.5 pt-3 pb-2">
        <h2 className="font-semibold text-sm">Runs</h2>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{runs.length}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="ml-auto text-muted-foreground"
          aria-label="Hide runs"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {runs.length === 0 ? (
        <p className="px-4 py-6 text-center text-muted-foreground text-sm leading-relaxed">
          No runs yet. Pick a dataset to start the first one.
        </p>
      ) : (
        <>
          <div className="flex shrink-0 items-center gap-2 px-3.5 pb-3">
            <div className="flex h-7.5 min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-border/80 bg-muted/35 px-2 transition-[background-color,border-color,box-shadow] focus-within:border-foreground/30 focus-within:bg-background focus-within:ring-2 focus-within:ring-ring/20">
              <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <Input
                type="search"
                value={search}
                onChange={(event) => onSearch(event.target.value)}
                placeholder="Search runs…"
                aria-label="Search runs"
                className="h-auto flex-1 rounded-none border-0 bg-transparent! p-0 text-foreground text-xs focus-visible:ring-0 md:text-xs [&::-webkit-search-cancel-button]:hidden"
              />
            </div>
            {canWrite && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={onNewRun}
                className="h-7.5 shrink-0 gap-1 whitespace-nowrap rounded-lg border-border/80 bg-background px-2.5 font-medium text-foreground text-xs shadow-2xs"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                New run
              </Button>
            )}
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain p-2.5 pt-0">
            {groups.length === 0 && <p className="px-2 py-4 text-muted-foreground text-xs">No runs match.</p>}
            {groups.map((group) => (
              <section key={group.key} aria-label={group.label} className="flex flex-col gap-1">
                <h3 className="px-2 pb-0.5 font-medium text-[11px] text-muted-foreground/85 uppercase tracking-wider">
                  {group.label}
                </h3>
                <ul className="flex flex-col gap-1">
                  {group.items.map((run) => (
                    <RunListItem key={run.run.id} run={run} datasets={datasets} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** The few most recent runs under the picker, like Explore's "Recent analyses". */
export function RecentRuns({
  runs,
  datasets,
  onAll,
}: {
  runs: readonly RunItem[];
  datasets: readonly DatasetItem[];
  onAll: () => void;
}) {
  if (!runs.length) return null;
  return (
    <section aria-label="Recent runs" className="mt-1 flex w-full flex-col gap-1 border-border/55 border-t pt-3.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="flex items-center gap-1.5 font-medium text-muted-foreground text-xs">
          <History className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Recent runs</span>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={onAll}
          className="h-6 whitespace-nowrap px-1.5 font-normal text-[11px] text-muted-foreground hover:text-foreground"
        >
          All runs
          <ArrowRight data-icon="inline-end" />
        </Button>
      </div>
      <ul className="flex flex-col gap-0.5">
        {runs.slice(0, 3).map((run) => {
          const dataset = runDatasetName(run, datasets);
          const meta = runMeta(run);
          return (
            <li key={run.run.id}>
              <Link
                href={runHref(run)}
                className={cn(
                  "group flex w-full min-w-0 items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-muted/50",
                  FOCUS,
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-foreground/90 text-xs group-hover:text-foreground">{run.title}</span>
                  {dataset && <DatasetChip name={dataset} />}
                </span>
                {run.loading ? (
                  <Skeleton className="h-3 w-24 shrink-0" />
                ) : (
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{meta}</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
