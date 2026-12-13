"use client";

import Link from "next/link";

import { ChevronRight, FileText, Plus, Table2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { DatasetItem } from "@/lib/api/services/fetch-datasets";

import { timeAgo } from "../../../_components/dataset-format";
import { selectionOf } from "./dataset-browser";
import { DecisionRow, EYEBROW, ReadinessPill, StepList, StewardNote, VersionTrail } from "./dossier-bits";
import { runHref } from "./dossier-list";
import { type DatasetEntry, datasetSource, type HomeActions, readDataset, shapeOf } from "./dossier-model";
import { useExportMethods } from "./use-export-methods";
import { runDecisions, useRunSteps } from "./use-run-decisions";

const AMBER = "bg-amber-500 text-amber-950 hover:bg-amber-500/85";

/** Exactly one dataset in use: its dossier is the Home. */
export function DossierSingle({
  projectId,
  entry,
  others,
  actions,
  onOpen,
}: {
  projectId: string;
  entry: DatasetEntry;
  /** Project datasets not used here yet. */
  others: readonly DatasetItem[];
  actions: HomeActions;
  onOpen: () => void;
}) {
  const { item, unfinished } = entry;
  const version = item.latest_version;
  const focus = unfinished ?? entry.runs[0];
  const reading = readDataset(entry);
  const steps = useRunSteps(projectId, [focus], true);
  const decisions = runDecisions(focus, steps.steps(focus.run.id));
  const methods = useExportMethods(projectId);
  const source = datasetSource(version);
  return (
    <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <section className="flex flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <Table2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <h2 className="min-w-0 break-words font-semibold text-lg" title={item.name}>
                  {item.name}
                </h2>
                <ReadinessPill
                  readiness={entry.readiness}
                  detail={entry.readiness === "in_progress" ? focus.title : undefined}
                />
              </div>
              <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-0.5 text-muted-foreground text-xs">
                {version && (
                  <span>
                    Version <b className="font-mono font-medium text-foreground">v{version.version_number}</b>
                  </span>
                )}
                {shapeOf(version) && <span className="font-mono tabular-nums">{shapeOf(version)}</span>}
                {source && <span>{source}</span>}
                {version && <span>Added {timeAgo(version.created_at)}</span>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => actions.onPreview(item)}>
                Preview rows
              </Button>
              {unfinished ? (
                <Button asChild className={unfinished.state === "waiting" ? AMBER : undefined}>
                  <Link href={runHref(unfinished)}>
                    Continue {unfinished.title.toLowerCase()} <ChevronRight data-icon="inline-end" />
                  </Link>
                </Button>
              ) : (
                actions.canWrite &&
                version && (
                  <Button
                    disabled={actions.busy}
                    onClick={() => actions.onStart(selectionOf(item, version, version.column_names.length))}
                  >
                    New run on v{version.version_number}
                  </Button>
                )
              )}
            </div>
          </div>
          <StewardNote className="border-border/60 border-t pt-4" intro={reading.intro} points={reading.points} />
        </section>

        <div className="grid gap-4 xl:grid-cols-2">
          <section
            aria-labelledby="where-run"
            className="flex flex-col gap-3.5 rounded-xl bg-card p-5 ring-1 ring-foreground/10"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="where-run" className={EYEBROW}>
                Where this run is
              </h3>
              <Button asChild variant="ghost" size="xs">
                <Link href={runHref(focus)}>
                  {focus.action} <ChevronRight data-icon="inline-end" />
                </Link>
              </Button>
            </div>
            {focus.states.length ? <StepList states={focus.states} /> : <Skeleton className="h-48 w-full" />}
          </section>
          <section
            aria-labelledby="decisions"
            className="flex flex-col gap-1 rounded-xl bg-card p-5 ring-1 ring-foreground/10"
          >
            <div className="flex items-center justify-between gap-2 pb-1">
              <h3 id="decisions" className={EYEBROW}>
                Decisions so far
              </h3>
              <Button
                variant="ghost"
                size="xs"
                disabled={methods.exporting}
                onClick={() => void methods.exportMethods(entry.runs)}
              >
                <FileText data-icon="inline-start" />
                Export as Methods
              </Button>
            </div>
            {steps.loading && !decisions.length ? (
              <Skeleton className="h-24 w-full" />
            ) : decisions.length ? (
              decisions.map((decision) => <DecisionRow key={decision.key} decision={decision} />)
            ) : (
              <p className="py-2 text-muted-foreground text-sm">
                Nothing decided yet. Each step adds its decisions here.
              </p>
            )}
            <Button variant="ghost" size="xs" className="mt-1 self-start text-muted-foreground" onClick={onOpen}>
              All history <ChevronRight data-icon="inline-end" />
            </Button>
          </section>
        </div>
      </div>

      <aside className="flex flex-col gap-6 lg:border-border/60 lg:border-l lg:pl-6">
        <section aria-labelledby="versions" className="flex flex-col gap-3">
          <h3 id="versions" className={EYEBROW}>
            Versions
          </h3>
          <VersionTrail
            versions={[
              ...(version
                ? [
                    {
                      key: version.id,
                      label: "v" + version.version_number,
                      note: "Added " + timeAgo(version.created_at),
                      best: true,
                    },
                  ]
                : []),
              ...(unfinished
                ? [
                    {
                      key: "next",
                      label: "v" + ((version?.version_number ?? 0) + 1),
                      note: "Created when " + unfinished.title.toLowerCase() + " hands off",
                      future: true,
                    },
                  ]
                : []),
            ]}
          />
        </section>
        {(others.length > 0 || actions.canWrite) && (
          <section aria-labelledby="more-data" className="flex flex-col gap-2">
            <h3 id="more-data" className={EYEBROW}>
              Add more data
            </h3>
            {others.slice(0, 3).map((other) => {
              const latest = other.latest_version;
              return (
                <div
                  key={other.id}
                  className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 border-border/60 border-b py-2 last:border-b-0"
                >
                  <Table2 className="size-4 text-muted-foreground" aria-hidden />
                  <span className="min-w-0">
                    <b className="block truncate font-medium text-[13px]" title={other.name}>
                      {other.name}
                    </b>
                    <small className="font-mono text-[11.5px] text-muted-foreground tabular-nums">
                      {shapeOf(latest)}
                    </small>
                  </span>
                  {actions.canWrite && latest && (
                    <Button
                      size="icon-sm"
                      variant="outline"
                      disabled={actions.busy}
                      aria-label={"Start a run on " + other.name}
                      title="Start a run on this data"
                      onClick={() => actions.onStart(selectionOf(other, latest, latest.column_names.length))}
                    >
                      <Plus />
                    </Button>
                  )}
                </div>
              );
            })}
            {actions.canWrite && (
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2 self-start text-muted-foreground"
                onClick={actions.onUpload}
              >
                Upload a file
              </Button>
            )}
          </section>
        )}
      </aside>
    </div>
  );
}
