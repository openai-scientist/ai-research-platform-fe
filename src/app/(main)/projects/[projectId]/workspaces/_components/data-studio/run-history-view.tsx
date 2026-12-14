"use client";

import Link from "next/link";

import { Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import { workspacesUrl } from "../workspace-links";
import { setupFor, startedAt } from "./run-adapter";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { useSetupNotes } from "./workspace-adapter";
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
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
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
  const fraction = note?.fraction ?? null;
  const protectedRows = rows !== null && fraction !== null ? Math.round(rows * fraction) : null;
  const working = rows !== null && protectedRows !== null ? rows - protectedRows : null;
  return (
    <section aria-label="Dataset identity" className="flex flex-col gap-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium">{dataset.info?.datasetName ?? "Workspace dataset"}</h2>
        {summary.versionChip && <Badge variant="outline">{summary.versionChip}</Badge>}
        {summary.sealed && (
          <Badge variant="outline">
            <Lock data-icon="inline-start" />
            {summary.inheritedFrom ? `Seal inherited from ${summary.inheritedFrom}` : "Sealed"}
          </Badge>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Rows", formatCount(rows)],
          ["Columns", summary.columns === null ? "—" : String(summary.columns)],
          ["Holdout", fraction === null ? "—" : `${Math.round(fraction * 100)}%`],
          ["Runs", String(summary.runs.length)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted-foreground text-xs">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {working !== null && protectedRows !== null && rows ? (
        <div className="flex flex-col gap-1.5">
          <Progress value={(working / rows) * 100} aria-label="Working rows" />
          <p className="flex justify-between text-muted-foreground text-xs tabular-nums">
            <span>Working {formatCount(working)}</span>
            <span>Protected {formatCount(protectedRows)}</span>
          </p>
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">Working and protected row counts appear once the seal is read.</p>
      )}
      {locks.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Locked constraints">
          {locks.map((rule) => (
            <li key={rule}>
              <Badge variant="secondary">
                <Lock data-icon="inline-start" />
                {rule}
              </Badge>
            </li>
          ))}
        </ul>
      )}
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
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>No runs yet</EmptyTitle>
          <EmptyDescription>Start the first run from the explorer.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const input = (versionId: string | null | undefined) => {
    const version = dataset.versions.find((item) => item.id === (versionId ?? summary.versionId));
    return version ? `v${version.version_number}` : "—";
  };
  return (
    <div className="rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Run</TableHead>
            <TableHead>Goal</TableHead>
            <TableHead>Input version</TableHead>
            <TableHead>Output version</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Started</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {summary.runs.map((run) => {
            const href = runUrl(base, run, summary.home.id);
            const output = outputOf(summary, run.run.id);
            return (
              <TableRow key={run.run.id}>
                <TableCell className="font-mono text-xs">
                  <Link href={href} className="underline-offset-4 hover:underline">
                    Run {run.tag}
                  </Link>
                </TableCell>
                <TableCell className="max-w-72 truncate" title={run.title}>
                  {run.title}
                </TableCell>
                <TableCell className="tabular-nums">{input(run.versionId)}</TableCell>
                <TableCell className={output ? "tabular-nums" : "text-muted-foreground"}>
                  {output ?? "No output yet"}
                </TableCell>
                <TableCell>{run.loading ? "…" : <StatusPill status={displayOf(run)} />}</TableCell>
                <TableCell className="text-muted-foreground text-xs">{ago(startedAt(run.run))}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

export function RunHistoryView(props: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
}) {
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <IdentityCard {...props} />
      <RunsTable {...props} />
    </div>
  );
}
