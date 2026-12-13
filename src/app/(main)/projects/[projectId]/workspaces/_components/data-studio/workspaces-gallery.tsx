"use client";

import { useState } from "react";

import Link from "next/link";

import { ChevronRight, Lock, Plus, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { AgentAvatar } from "../../../_components/run-studio/run-bits";
import { workspacesUrl, workspaceUrl } from "../workspace-links";
import { WorkspaceCover } from "./workspace-cover";
import {
  filterCounts,
  formatCount,
  type GalleryFilter,
  matchesFilter,
  mostUrgent,
  runLine,
  runPosition,
  runUrl,
  type WorkspaceSummary,
} from "./workspace-model";
import { WorkspaceStatusBadge } from "./workspace-status";

const FILTERS: readonly { value: GalleryFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "needs_you", label: "Needs you" },
  { value: "drafts", label: "Drafts" },
];

function Hero({ projectId, summaries }: { projectId: string; summaries: readonly WorkspaceSummary[] }) {
  const urgent = mostUrgent(summaries);
  if (!urgent) return null;
  const { summary, run, waiting } = urgent;
  const position = runPosition(run);
  const base = workspacesUrl(projectId);
  const href = runUrl(base, run, summary.home.id) + (waiting ? (run.legacy ? "&" : "?") + "decision=1" : "");
  return (
    <section
      aria-label="Continue with Steward"
      className="grid overflow-hidden rounded-xl border bg-card md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]"
    >
      <div className="flex min-w-0 flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
          <AgentAvatar agent="steward" size="sm" />
          <span>Continue with Steward</span>
          <WorkspaceStatusBadge status={summary.status} />
        </div>
        <h2 className="font-heading text-2xl tracking-tight">{summary.name}</h2>
        <p className="max-w-2xl text-sm">
          {waiting ? "Steward is waiting for your decision: " : "Steward is working: "}
          {runLine(run) ?? "the run is in progress."}
        </p>
        <p className="text-muted-foreground text-xs">
          Run {run.tag}
          {position.label && ` · ${position.label} · ${position.number} / ${position.total}`}
        </p>
        <Button asChild className="w-fit">
          <Link href={href}>
            Resume
            <ChevronRight data-icon="inline-end" />
          </Link>
        </Button>
      </div>
      <WorkspaceCover profile={summary.profile} className="min-h-40" />
    </section>
  );
}

function WorkspaceCard({ projectId, summary }: { projectId: string; summary: WorkspaceSummary }) {
  return (
    <Link
      href={workspaceUrl(projectId, summary.home.id)}
      className="group flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="relative">
        <WorkspaceCover profile={summary.profile} className="h-36" />
        <div className="absolute inset-x-2 top-2 flex items-center justify-between gap-2">
          {summary.versionChip ? (
            <Badge variant="outline" className="bg-card">
              {summary.versionChip}
            </Badge>
          ) : (
            <Badge variant="outline" className="bg-card">
              Not configured
            </Badge>
          )}
          {summary.sealed && (
            <Badge variant="outline" className="bg-card">
              <Lock data-icon="inline-start" />
              Sealed
            </Badge>
          )}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 break-words font-medium">{summary.name}</h3>
          {summary.loading ? (
            <Skeleton className="h-6 w-20 rounded-full" />
          ) : (
            <WorkspaceStatusBadge status={summary.status} />
          )}
        </div>
        <p className="line-clamp-2 text-muted-foreground text-sm">
          {summary.description ?? (summary.setupDone ? "No description yet." : "Choose and seal a dataset to begin.")}
        </p>
        <dl className="mt-auto flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-muted-foreground text-xs">
          <div className="flex gap-1">
            <dd className="tabular-nums">{summary.rows === null ? "—" : formatCount(summary.rows)}</dd>
            <dt>rows</dt>
          </div>
          <div className="flex gap-1">
            <dd className="tabular-nums">{summary.runs.length}</dd>
            <dt>{summary.runs.length === 1 ? "run" : "runs"}</dt>
          </div>
          <div className="flex gap-1">
            <dd className="tabular-nums">{summary.columns ?? "—"}</dd>
            <dt>columns</dt>
          </div>
        </dl>
      </div>
    </Link>
  );
}

/** The Data page: every Data workspace as a card, with the most urgent one lifted into a hero. */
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
  const counts = filterCounts(summaries);
  const needle = search.trim().toLowerCase();
  const shown = summaries.filter((s) => matchesFilter(s, filter) && s.name.toLowerCase().includes(needle));

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-heading text-3xl tracking-tight">Data workspaces</h1>
          <p className="text-muted-foreground text-sm">A space for every dataset you prepare with the agents.</p>
        </div>
        {canWrite && (
          <Button onClick={onCreate}>
            <Plus data-icon="inline-start" />
            New workspace
          </Button>
        )}
      </header>

      {loading ? <Skeleton className="h-44 w-full rounded-xl" /> : <Hero projectId={projectId} summaries={summaries} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={filter} onValueChange={(value) => setFilter(value as GalleryFilter)}>
          <TabsList aria-label="Filter workspaces">
            {FILTERS.map((item) => (
              <TabsTrigger key={item.value} value={item.value}>
                {item.label}
                <span className="text-muted-foreground tabular-nums">{counts[item.value]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative w-full sm:w-72">
          <Search aria-hidden className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search workspaces"
            aria-label="Search workspaces"
            className="pl-8"
          />
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-72 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {shown.map((summary) => (
            <WorkspaceCard key={summary.home.id} projectId={projectId} summary={summary} />
          ))}
          {canWrite && filter === "all" && !needle && (
            <Button
              type="button"
              variant="outline"
              onClick={onCreate}
              className="h-full min-h-60 flex-col gap-1 rounded-xl border-dashed text-muted-foreground"
            >
              <Plus />
              <span className="font-medium text-foreground">Create workspace</span>
              <span className="font-normal text-xs">Start something new</span>
            </Button>
          )}
          {shown.length === 0 && (summaries.length > 0 || !canWrite) && (
            <Empty className="col-span-full border">
              <EmptyHeader>
                <EmptyTitle>No workspaces here</EmptyTitle>
                <EmptyDescription>
                  {needle ? `Nothing matches “${search.trim()}”.` : "No workspace has this state right now."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      )}
    </div>
  );
}
