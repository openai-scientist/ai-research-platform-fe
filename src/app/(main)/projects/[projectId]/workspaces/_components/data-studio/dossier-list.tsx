"use client";

import Link from "next/link";

import { cn } from "cn";
import { ChevronRight, Play, Table2 } from "lucide-react";

import { Button } from "@/components/ui/button";

import { workspaceUrl } from "../workspace-links";
import { selectionOf, unavailable } from "./dataset-browser";
import { ReadinessPill, StewardNote } from "./dossier-bits";
import {
  type DatasetEntry,
  datasetSource,
  type HomeActions,
  type RunItem,
  readDataset,
  shapeOf,
} from "./dossier-model";

export function runHref(run: RunItem) {
  return workspaceUrl(run.run.project_id, run.run.id) + (run.legacy ? "?studio=1" : "");
}

const AMBER = "bg-amber-500 text-amber-950 hover:bg-amber-500/85";

/** The run to pick up again, as one line. */
export function UnfinishedStrip({ run, datasetName }: { run: RunItem; datasetName: string | null }) {
  const waiting = run.state === "waiting";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted px-4 py-2.5 text-sm">
      <span
        aria-hidden
        className={cn(
          "size-2 shrink-0 rounded-full",
          waiting ? "bg-amber-500" : "bg-sky-500",
          "motion-safe:animate-pulse",
        )}
      />
      <span className="min-w-0 flex-1">
        Unfinished: <b className="font-mono font-semibold text-[12.5px]">{run.tag}</b>
        {datasetName && <> on {datasetName}</>} stopped at <b className="font-medium">{run.phaseText}</b>
        {waiting && run.open[0] ? ", " + run.open[0] : ""}
      </span>
      <Button asChild size="sm" variant={waiting ? "default" : "outline"} className={waiting ? AMBER : undefined}>
        <Link href={runHref(run)}>
          Continue <ChevronRight data-icon="inline-end" />
        </Link>
      </Button>
    </div>
  );
}

function DossierCard({ entry, actions, onOpen }: { entry: DatasetEntry; actions: HomeActions; onOpen: () => void }) {
  const { item, unfinished } = entry;
  const version = item.latest_version;
  const reading = readDataset(entry);
  const blocked = unavailable(item, version);
  return (
    <article className="grid gap-x-6 gap-y-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10 transition-shadow hover:ring-foreground/25 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1.4fr)_auto]">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <Table2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <h3 className="min-w-0 truncate font-semibold text-[15.5px]" title={item.name}>
            {item.name}
          </h3>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-0.5 text-muted-foreground text-xs">
          {version && (
            <span>
              Version <b className="font-mono font-medium text-foreground">v{version.version_number}</b>
            </span>
          )}
          {shapeOf(version) && <span className="font-mono tabular-nums">{shapeOf(version)}</span>}
          {datasetSource(version) && <span>{datasetSource(version)}</span>}
        </div>
        <div className="mt-2.5">
          <ReadinessPill readiness={entry.readiness} />
        </div>
      </div>
      <StewardNote intro={reading.intro} points={reading.points} className="min-w-0" />
      <div className="flex flex-wrap items-start gap-2 lg:flex-col lg:items-stretch">
        {actions.canWrite &&
          (unfinished ? (
            <Button asChild size="sm" className={unfinished.state === "waiting" ? AMBER : undefined}>
              <Link href={runHref(unfinished)}>Continue {unfinished.tag}</Link>
            </Button>
          ) : (
            version && (
              <Button
                size="sm"
                disabled={Boolean(blocked) || actions.busy}
                onClick={() => actions.onStart(selectionOf(item, version, version.column_names.length))}
              >
                <Play data-icon="inline-start" />
                {entry.runs.length ? "Improve further" : "Start run"}
              </Button>
            )
          ))}
        <Button size="sm" variant="outline" onClick={() => actions.onPreview(item)}>
          Preview rows
        </Button>
        <Button size="sm" variant="ghost" onClick={onOpen}>
          History <ChevronRight data-icon="inline-end" />
        </Button>
      </div>
    </article>
  );
}

/** Two or more datasets in use: one dossier card each. */
export function DossierList({
  entries,
  actions,
  onOpen,
}: {
  entries: readonly DatasetEntry[];
  actions: HomeActions;
  onOpen: (datasetId: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3.5">
      {entries.map((entry) => (
        <DossierCard key={entry.item.id} entry={entry} actions={actions} onOpen={() => onOpen(entry.item.id)} />
      ))}
    </div>
  );
}
