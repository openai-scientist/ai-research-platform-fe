"use client";

import Link from "next/link";

import { ArrowUpRight, Database, Lock, LockOpen, Play } from "lucide-react";

import { EmptyState } from "@/components/affectui/empty-state-clean";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import { workspacesUrl } from "../workspace-links";
import { setupFor, startedAt } from "./run-adapter";
import { dswTone } from "./studio-tone";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { useSealCounts, useSetupNotes } from "./workspace-adapter";
import { displayOf, formatCount, runUrl, type WorkspaceSummary } from "./workspace-model";

/** "published v2" for the n-th handed-off run (oldest first), the lineage name used by the Versions view. */
export function outputOf(summary: WorkspaceSummary, runId: string) {
  const handed = summary.runs.filter((run) => run.handedOff).reverse();
  const index = handed.findIndex((run) => run.run.id === runId);
  return index < 0 ? null : `published v${index + 1}`;
}

function ago(stamp: string | null) {
  if (!stamp) return "—";
  const minutes = Math.round((Date.now() - Date.parse(stamp)) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(stamp).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function IdentityCard({
  projectId,
  summary,
  dataset,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
}) {
  const note = useSetupNotes(projectId)[summary.home.id];
  const locks = [...setupFor(summary.runs).locks, ...(note?.locks ?? [])];
  const rows = summary.rows;
  const counts = useSealCounts(projectId, summary.home.id, summary.sealed ? summary.versionId : null);
  const protectedRows = counts?.confirmation ?? null;
  const working = counts?.exploration ?? null;
  const workingPct =
    counts && counts.exploration + counts.confirmation > 0
      ? Math.round((counts.exploration / (counts.exploration + counts.confirmation)) * 100)
      : null;
  const holdoutPct = workingPct !== null ? 100 - workingPct : null;

  return (
    <section
      aria-label="Dataset identity"
      className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-teal-500/[0.04] px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`grid size-9 shrink-0 place-items-center rounded-xl border ${dswTone.data}`}>
            <Database aria-hidden className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate font-semibold text-sm">{dataset.info?.datasetName ?? "Workspace dataset"}</h2>
              {summary.versionChip && (
                <Badge variant="secondary" className={`h-5 px-1.5 font-mono text-[10.5px] ${dswTone.data}`}>
                  {summary.versionChip}
                </Badge>
              )}
            </div>
            {(note?.purpose || note?.outcome) && (
              <p className="truncate text-muted-foreground text-xs">
                {note?.outcome ? `Target: ${note.outcome}` : null}
                {note?.outcome && note?.purpose ? " · " : null}
                {note?.purpose ?? null}
              </p>
            )}
          </div>
        </div>

        <Badge variant="secondary" className={summary.sealed ? dswTone.complete : dswTone.attention}>
          {summary.sealed ? <Lock data-icon="inline-start" /> : <LockOpen data-icon="inline-start" />}
          {summary.sealed
            ? summary.inheritedFrom
              ? `Seal inherited from ${summary.inheritedFrom}`
              : "Holdout sealed"
            : "Not sealed"}
        </Badge>
      </div>

      <dl className="grid grid-cols-2 divide-x divide-y border-b sm:grid-cols-4 sm:divide-y-0">
        {[
          ["Rows", formatCount(rows)],
          ["Columns", summary.columns === null ? "—" : String(summary.columns)],
          ["Holdout", protectedRows === null ? "—" : formatCount(protectedRows) + " rows"],
          ["Runs", String(summary.runs.length)],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col gap-0.5 px-5 py-3">
            <dt className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">{label}</dt>
            <dd className="font-mono font-semibold text-base tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-col gap-3 px-5 py-3.5">
        {working !== null && protectedRows !== null && workingPct !== null && holdoutPct !== null ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full bg-teal-500/80 transition-[width]" style={{ width: `${workingPct}%` }} />
              <div className="h-full bg-amber-500/80 transition-[width]" style={{ width: `${holdoutPct}%` }} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span className="text-muted-foreground">
                <strong className={`font-medium ${dswTone.dataIcon}`}>{workingPct}%</strong> for analysis (
                {formatCount(working)} rows)
              </span>
              <span className="text-muted-foreground">
                <strong className={`font-medium ${dswTone.attentionIcon}`}>{holdoutPct}%</strong> protected holdout (
                {formatCount(protectedRows)} rows)
              </span>
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">
            Working and protected row counts appear once the holdout split is sealed.
          </p>
        )}

        {locks.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
            <span className="mr-1 font-medium text-[11px] text-muted-foreground">Locked constraints:</span>
            <ul className="flex flex-wrap gap-1.5" aria-label="Locked constraints">
              {locks.map((rule) => (
                <li key={rule}>
                  <Badge variant="secondary" className={`h-5 px-2 text-[11px] ${dswTone.attention}`}>
                    <Lock data-icon="inline-start" className="size-3" />
                    {rule}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

export function RunsTable({
  projectId,
  summary,
  dataset,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
}) {
  const base = workspacesUrl(projectId);
  if (summary.runs.length === 0) {
    return (
      <div className="rounded-2xl bg-card p-6 shadow-2xs ring-1 ring-border">
        <EmptyState
          icon={<Play className={`size-5 ${dswTone.analysisIcon}`} />}
          title="No runs yet"
          text="Start your first run using the New run button above to clean, diagnose, and explore this dataset."
        />
      </div>
    );
  }
  const input = (versionId: string | null | undefined) => {
    const version = dataset.versions.find((item) => item.id === (versionId ?? summary.versionId));
    return version ? `v${version.version_number}` : "—";
  };
  return (
    <section
      aria-label="Run history"
      className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border"
    >
      <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
        <h2 className="font-semibold text-sm">Runs</h2>
        <span className="font-mono text-muted-foreground text-xs tabular-nums">
          {summary.runs.length} {summary.runs.length === 1 ? "run" : "runs"}
        </span>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/35 hover:bg-muted/35">
              <TableHead className="pl-5 text-xs">Run</TableHead>
              <TableHead className="text-xs">Goal</TableHead>
              <TableHead className="text-xs">Input</TableHead>
              <TableHead className="text-xs">Output</TableHead>
              <TableHead className="text-xs">Status</TableHead>
              <TableHead className="pr-5 text-right text-xs">Started</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {summary.runs.map((run) => {
              const href = runUrl(base, run, summary.home.id);
              const output = outputOf(summary, run.run.id);
              return (
                <TableRow key={run.run.id} className="group transition-colors hover:bg-muted/30">
                  <TableCell className="pl-5 font-mono text-xs">
                    <Link
                      href={href}
                      className={`inline-flex items-center gap-1 font-medium underline-offset-4 group-hover:underline ${dswTone.analysisIcon}`}
                    >
                      Run {run.tag}
                      <ArrowUpRight className="size-3 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </Link>
                  </TableCell>
                  <TableCell className="max-w-72 truncate text-sm" title={run.title}>
                    {run.title}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10.5px] tabular-nums">
                      {input(run.versionId)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    {output ? (
                      <Badge variant="secondary" className={`h-5 px-1.5 font-mono text-[10.5px] ${dswTone.complete}`}>
                        {output}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>{run.loading ? "…" : <StatusPill status={displayOf(run)} />}</TableCell>
                  <TableCell className="pr-5 text-right font-mono text-muted-foreground text-xs tabular-nums">
                    {ago(startedAt(run.run))}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

export function RunHistoryView(props: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
}) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <IdentityCard {...props} />
      <RunsTable {...props} />
    </div>
  );
}
