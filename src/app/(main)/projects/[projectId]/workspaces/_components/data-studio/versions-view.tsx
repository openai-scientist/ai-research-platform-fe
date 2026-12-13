"use client";

import { useState } from "react";

import { Check, Database, Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { useSetupNotes } from "./workspace-adapter";
import { buildLineage, type LineageNode } from "./workspace-lineage";
import { formatCount, type WorkspaceSummary } from "./workspace-model";

function bytes(value: number | null) {
  if (value === null) return "—";
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 ** 2).toFixed(1)} MB`;
}

function VersionDialog({ node, onClose }: { node: LineageNode | null; onClose: () => void }) {
  return (
    <Dialog open={node !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {node && (
          <>
            <DialogHeader>
              <DialogTitle>{node.label}</DialogTitle>
              <DialogDescription>{node.detail}</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
              <dt className="text-muted-foreground">sha256</dt>
              <dd className="break-all font-mono text-xs">{node.sha ?? "Not available"}</dd>
              <dt className="text-muted-foreground">Size</dt>
              <dd>{bytes(node.sizeBytes)}</dd>
              <dt className="text-muted-foreground">Made by</dt>
              <dd>{node.madeBy}</dd>
              <dt className="text-muted-foreground">Change vs parent</dt>
              <dd>{node.change}</dd>
              <dt className="text-muted-foreground">Used by</dt>
              <dd>{node.usedBy.length ? node.usedBy.join(", ") : "No run yet"}</dd>
            </dl>
            <section aria-label="Schema" className="flex flex-col gap-2">
              <h3 className="font-medium text-sm">Schema · {node.columns.length} columns</h3>
              {node.columns.length ? (
                <ul className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                  {node.columns.map((column) => (
                    <li key={column}>
                      <Badge variant="secondary" className="font-mono">
                        {column}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground text-xs">The schema appears when the version is published.</p>
              )}
            </section>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function VersionsView({
  projectId,
  summary,
  dataset,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
}) {
  const [open, setOpen] = useState<LineageNode | null>(null);
  const note = useSetupNotes(projectId)[summary.home.id];
  const nodes = buildLineage(summary, dataset.versions, dataset.usage);
  const active = summary.runs.find((run) => run.state === "active" || run.state === "waiting");
  const rows = summary.rows;
  const fraction = note?.fraction ?? null;

  if (dataset.pending && nodes.length === 0) {
    return (
      <div role="status" className="flex items-center gap-2 text-muted-foreground text-sm">
        <Spinner /> Reading versions…
      </div>
    );
  }
  if (nodes.length === 0) {
    return (
      <Empty className="max-w-xl border">
        <EmptyHeader>
          <EmptyTitle>No versions yet</EmptyTitle>
          <EmptyDescription>Versions appear once the workspace is set up.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="grid max-w-5xl gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
      <section aria-label="Dataset lineage" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Dataset lineage</h2>
        <ol className="flex flex-col gap-2">
          {nodes.map((node) => (
            <li key={node.id} className="flex items-stretch gap-3">
              <span
                aria-hidden
                className="mt-3 grid size-6 shrink-0 place-items-center rounded-full border bg-card text-muted-foreground"
              >
                {node.kind === "published" ? <Check className="size-3.5" /> : <Database className="size-3.5" />}
              </span>
              <Button
                variant="outline"
                disabled={node.kind === "pending"}
                onClick={() => setOpen(node)}
                className="h-auto min-w-0 flex-1 flex-col items-start gap-0.5 whitespace-normal p-3 text-left"
              >
                <span className="flex w-full flex-wrap items-center gap-2">
                  <b className="font-medium">{node.label}</b>
                  {node.latest && <Badge variant="secondary">Latest</Badge>}
                  <span className="ml-auto font-normal text-muted-foreground text-xs">{node.madeBy}</span>
                </span>
                <span className="font-normal text-muted-foreground text-xs">{node.detail}</span>
                {node.kind === "pending" && active && (
                  <span className="mt-1">
                    <StatusPill status={active.state === "waiting" ? "waiting" : "running"} />
                  </span>
                )}
              </Button>
            </li>
          ))}
        </ol>
        <p className="text-muted-foreground text-xs">
          Versions are never overwritten. Open one to see its schema, checksum, the run that made it and who uses it.
        </p>
      </section>
      <aside className="flex flex-col gap-4">
        <section aria-label="Seal" className="flex gap-3 rounded-xl border bg-muted/40 p-4">
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="flex flex-col gap-1">
            <b className="font-medium">Holdout seal</b>
            <p className="text-muted-foreground text-xs">
              {summary.inheritedFrom
                ? `Inherited from ${summary.inheritedFrom}. `
                : fraction === null
                  ? ""
                  : `${note?.method === "random" ? "Random" : (note?.method ?? "Split")} ${Math.round(fraction * 100)}%${rows ? ` · ${formatCount(Math.round(rows * fraction))} of ${formatCount(rows)} rows` : ""}. `}
              Protected rows stay hidden from every run and cannot be opened.
            </p>
          </div>
        </section>
      </aside>
      <VersionDialog node={open} onClose={() => setOpen(null)} />
    </div>
  );
}
