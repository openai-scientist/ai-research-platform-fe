"use client";

import { useState } from "react";

import Link from "next/link";

import { useQueries } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, FileText, Play } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useDatasetVersionsQuery } from "@/hooks/use-datasets-query";
import { dswHandoff } from "@/lib/api/services/dsw";
import type { DatasetVersionItem } from "@/lib/api/services/fetch-datasets";

import { timeAgo } from "../../../_components/dataset-format";
import { selectionOf, unavailable } from "./dataset-browser";
import { DecisionRow, EYEBROW, ReadinessPill, VersionTrail } from "./dossier-bits";
import { runHref } from "./dossier-list";
import { type DatasetEntry, type HomeActions, type RunItem, shapeOf } from "./dossier-model";
import { useExportMethods } from "./use-export-methods";
import { runDecisions, useRunSteps } from "./use-run-decisions";

const VERSION_LIMIT = 50;
const LINEAGE_LIMIT = 8;
const COLUMN_CHIPS = 14;

/** One dataset in full: what was done to it, run by run, and the versions that came out. */
export function DossierDetail({
  projectId,
  entry,
  allRuns,
  actions,
  onBack,
}: {
  projectId: string;
  entry: DatasetEntry;
  /** Every run of the workspace, to name the run a version came from. */
  allRuns: readonly RunItem[];
  actions: HomeActions;
  onBack: () => void;
}) {
  const { item } = entry;
  const versionsQuery = useDatasetVersionsQuery(projectId, item.id, { limit: VERSION_LIMIT, offset: 0 });
  const versions: DatasetVersionItem[] = versionsQuery.data?.data ?? (item.latest_version ? [item.latest_version] : []);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const latest = item.latest_version ?? versions[0] ?? null;
  const version = versions.find((v) => v.id === pickedId) ?? latest;
  const blocked = unavailable(item, version);
  const steps = useRunSteps(projectId, entry.runs, true);
  const methods = useExportMethods(projectId);
  const lineage = useQueries({
    queries: versions.slice(0, LINEAGE_LIMIT).map((v) => ({
      queryKey: ["dsw-home", "lineage", projectId, item.id, v.id],
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await dswHandoff.getDatasetVersionLineage(projectId, item.id, v.id, signal)).data,
      retry: false,
      staleTime: 60000,
    })),
  });
  const note = (v: DatasetVersionItem, index: number) => {
    const found = lineage[index]?.data;
    const made = found?.workspaces
      .map((w) => allRuns.find((run) => run.run.id === w.workspace_id)?.title)
      .find((title) => Boolean(title));
    const from = found?.parent ? "from v" + found.parent.version_number : null;
    const added = "added " + timeAgo(v.created_at);
    return [made ? "used by " + made : null, from, added].filter(Boolean).join(" · ");
  };
  const columns = version?.column_names ?? [];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button variant="ghost" size="sm" className="-ml-2.5" onClick={onBack}>
          <ArrowLeft data-icon="inline-start" />
          All data
        </Button>
        <h2 className="min-w-0 break-words font-semibold text-lg" title={item.name}>
          {item.name}
        </h2>
        {versions.length > 0 && version && (
          <Select value={version.id} onValueChange={setPickedId}>
            <SelectTrigger size="sm" aria-label="Dataset version" className="font-mono text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {versions.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    v{v.version_number}
                    {v.id === latest?.id ? " · latest" : ""}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
        <ReadinessPill readiness={entry.readiness} />
        <span className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" disabled={methods.exporting} onClick={() => void methods.exportMethods(entry.runs)}>
            <FileText data-icon="inline-start" />
            Export as Methods
          </Button>
          {actions.canWrite && version && (
            <Button
              disabled={Boolean(blocked) || actions.busy}
              onClick={() => actions.onStart(selectionOf(item, version, version.column_names.length))}
            >
              <Play data-icon="inline-start" />
              New run on v{version.version_number}
            </Button>
          )}
        </span>
      </div>

      <div className="grid gap-x-8 gap-y-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-1">
            <span className={EYEBROW}>What was done to this data</span>
            <p className="text-muted-foreground text-sm">
              Every change and who decided it, run by run. Export it as the text for your Methods section.
            </p>
          </div>
          {entry.runs.map((run) => {
            const decisions = runDecisions(run, steps.steps(run.run.id));
            return (
              <section key={run.run.id} aria-label={run.title}>
                <div className="flex items-center gap-2.5 border-border/60 border-b pb-2">
                  <b className="font-mono font-semibold text-xs">{run.tag}</b>
                  <span className="text-muted-foreground text-xs">{run.phaseText}</span>
                  <Button asChild variant="ghost" size="xs" className="ml-auto">
                    <Link href={runHref(run)}>
                      Open run <ChevronRight data-icon="inline-end" />
                    </Link>
                  </Button>
                </div>
                {steps.loading && !decisions.length ? (
                  <Skeleton className="mt-3 h-16 w-full" />
                ) : decisions.length ? (
                  decisions.map((decision) => <DecisionRow key={decision.key} decision={decision} />)
                ) : (
                  <p className="py-3 text-muted-foreground text-sm">No decisions recorded yet.</p>
                )}
              </section>
            );
          })}
        </div>

        <aside className="flex flex-col gap-6 lg:border-border/60 lg:border-l lg:pl-6">
          <section aria-labelledby="trail" className="flex flex-col gap-3">
            <h3 id="trail" className={EYEBROW}>
              Versions
            </h3>
            {versionsQuery.isPending ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <VersionTrail
                versions={versions.map((v, index) => ({
                  key: v.id,
                  label: "v" + v.version_number,
                  note: note(v, index),
                  best: v.id === latest?.id,
                  selected: v.id === version?.id,
                  onSelect: () => setPickedId(v.id),
                }))}
              />
            )}
          </section>
          {columns.length > 0 && (
            <section aria-labelledby="cols" className="flex flex-col gap-3">
              <h3 id="cols" className={EYEBROW}>
                Columns{shapeOf(version) ? " · " + shapeOf(version) : ""}
              </h3>
              <ul className="flex flex-wrap gap-1.5">
                {columns.slice(0, COLUMN_CHIPS).map((column) => (
                  <li
                    key={column}
                    className="max-w-full truncate rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                  >
                    {column}
                  </li>
                ))}
                {columns.length > COLUMN_CHIPS && (
                  <li className="px-1 py-0.5 text-[11px] text-muted-foreground">+{columns.length - COLUMN_CHIPS}</li>
                )}
              </ul>
            </section>
          )}
          <Button variant="outline" onClick={() => actions.onPreview(item, version?.id)}>
            Preview rows
          </Button>
        </aside>
      </div>
    </div>
  );
}
