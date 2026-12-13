"use client";

import { useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { Play, Sparkles, Table2, Upload } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkspaceSchemaQuery } from "@/hooks/use-data-studio";
import type { DatasetItem } from "@/lib/api/services/fetch-datasets";

import { timeAgo } from "../../../_components/dataset-format";
import { AgentAvatar } from "../../../_components/run-studio/run-bits";
import { exploreUrl } from "../../../explore/_components/explore-url";
import { selectionOf, unavailable } from "./dataset-browser";
import { EYEBROW } from "./dossier-bits";
import { type HomeActions, shapeOf, typeSummary } from "./dossier-model";

const CHIPS = 5;

function PickCard({ item, selected, onSelect }: { item: DatasetItem; selected: boolean; onSelect: () => void }) {
  const version = item.latest_version;
  const reason = unavailable(item, version);
  const columns = version?.column_names ?? [];
  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      aria-pressed={selected}
      disabled={Boolean(reason)}
      onClick={onSelect}
      className={cn(
        "h-auto justify-start whitespace-normal flex min-w-0 cursor-pointer flex-col gap-3 rounded-xl bg-card p-4 text-left ring-1 ring-foreground/10 outline-none transition-shadow hover:ring-foreground/25 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
        selected && "ring-2 ring-foreground",
      )}
    >
      <span className="flex min-w-0 items-start gap-2.5">
        <Table2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0">
          <b className="block truncate font-medium text-sm" title={item.name}>
            {item.name}
          </b>
          <span className="text-muted-foreground text-xs">{reason ?? "Updated " + timeAgo(item.updated_at)}</span>
        </span>
      </span>
      <span className="font-mono text-xs tabular-nums">{shapeOf(version) ?? "No version"}</span>
      {columns.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {columns.slice(0, CHIPS).map((column) => (
            <Badge
              variant="secondary"
              key={column}
              className="max-w-full truncate rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
            >
              {column}
            </Badge>
          ))}
          {columns.length > CHIPS && (
            <span className="px-1 py-0.5 text-[11px] text-muted-foreground">+{columns.length - CHIPS}</span>
          )}
        </span>
      )}
    </Button>
  );
}

/** What the schema endpoint says about a dataset before any run: size, column types, the column names. */
function FirstRead({
  projectId,
  workspaceId,
  item,
  actions,
}: {
  projectId: string;
  workspaceId: string;
  item: DatasetItem;
  actions: HomeActions;
}) {
  const version = item.latest_version;
  const schema = useWorkspaceSchemaQuery(projectId, workspaceId, version?.id ?? null, Boolean(version));
  if (!version) return null;
  const columns = schema.data?.columns ?? [];
  return (
    <section
      aria-labelledby="first-read"
      className="flex flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10 motion-safe:animate-in motion-safe:fade-in-0"
    >
      <div className="flex items-center gap-2.5">
        <AgentAvatar agent="steward" />
        <h3 id="first-read" className="font-semibold text-sm">
          First read of {item.name}
        </h3>
      </div>
      {schema.isPending ? (
        <Skeleton className="h-10 w-full max-w-md" />
      ) : (
        <p className="text-sm leading-relaxed">
          {version.row_count.toLocaleString()} rows and {version.column_names.length} columns
          {columns.length > 0 && <>: {typeSummary(columns)}.</>}
          {columns.length === 0 && "."}{" "}
          <span className="text-muted-foreground">Steward reads the values and checks the data in the first step.</span>
        </p>
      )}
      {columns.length > 0 && (
        <ul className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto" aria-label="Columns">
          {columns.map((column) => (
            <li
              key={column.name}
              className="max-w-full truncate rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
            >
              {column.name}
              {column.type && <i className="ml-1.5 not-italic opacity-60">{column.type}</i>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {actions.canWrite && (
          <Button
            disabled={actions.busy}
            onClick={() => actions.onStart(selectionOf(item, version, version.column_names.length))}
          >
            <Play data-icon="inline-start" />
            Start preparing this data
          </Button>
        )}
        <Button asChild variant="ghost">
          <Link href={exploreUrl(projectId, version.id)}>Just explore it</Link>
        </Button>
        <Button variant="ghost" onClick={() => actions.onPreview(item)}>
          Preview rows
        </Button>
      </div>
    </section>
  );
}

/** A workspace with no runs: choose the data first. */
export function DossierPicker({
  projectId,
  workspaceId,
  datasets,
  loading,
  actions,
}: {
  projectId: string;
  workspaceId: string;
  datasets: readonly DatasetItem[];
  loading: boolean;
  actions: HomeActions;
}) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked = datasets.find((item) => item.id === pickedId) ?? null;
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <span className={EYEBROW}>New data workspace</span>
        <h1 className="max-w-3xl text-balance font-semibold text-xl tracking-tight">
          Pick the data for this research. Steward will read it first.
        </h1>
      </div>
      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-36 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {datasets.map((item) => (
            <PickCard key={item.id} item={item} selected={item.id === pickedId} onSelect={() => setPickedId(item.id)} />
          ))}
          {actions.canWrite && (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={actions.busy}
              onClick={actions.onUpload}
              className="h-auto justify-start whitespace-normal flex min-h-36 cursor-pointer flex-col items-start justify-center gap-1.5 rounded-xl border border-dashed p-4 text-left text-muted-foreground outline-none transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
            >
              <Upload className="size-4" aria-hidden />
              <b className="font-medium text-foreground text-sm">Upload a file</b>
              <span className="text-xs">CSV or Excel. It is saved to the project's datasets.</span>
            </Button>
          )}
        </div>
      )}
      {actions.canWrite && (
        <p className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-sm">
          Can't find the right data?
          <Button variant="ghost" size="sm" disabled={actions.busy} onClick={actions.onAskSteward}>
            <Sparkles data-icon="inline-start" />
            Ask Steward to find public data
          </Button>
        </p>
      )}
      {picked && <FirstRead projectId={projectId} workspaceId={workspaceId} item={picked} actions={actions} />}
    </div>
  );
}
