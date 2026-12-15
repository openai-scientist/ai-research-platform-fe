"use client";

import { useState } from "react";

import { cn } from "cn";
import { Check, Database, GitBranch, HardDrive, Hash, Layers, Lock } from "lucide-react";

import { EmptyState } from "@/components/affectui/empty-state-clean";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import { dswTone } from "./studio-tone";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { useSealCounts } from "./workspace-adapter";
import { buildLineage, type LineageNode } from "./workspace-lineage";
import { formatCount, type WorkspaceSummary } from "./workspace-model";

function bytes(value: number | null) {
  if (value === null) return "—";
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 ** 2).toFixed(1)} MB`;
}

function VersionInspector({ node }: { node: LineageNode | null }) {
  if (!node) {
    return (
      <section
        aria-label="Version details"
        className="flex flex-col items-center justify-center rounded-2xl bg-card p-6 text-center shadow-2xs ring-1 ring-border"
      >
        <p className="text-muted-foreground text-xs">
          Select a version on the left to inspect its metadata and schema.
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="Version details"
      className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border"
    >
      <div className="flex items-start justify-between gap-2 border-b bg-muted/25 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate font-semibold text-sm">{node.label}</h3>
            {node.latest && (
              <Badge variant="secondary" className={`h-5 px-1.5 text-[10.5px] ${dswTone.data}`}>
                Latest
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-muted-foreground text-xs">{node.detail}</p>
        </div>
      </div>

      <dl className="divide-y px-4 text-xs">
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
            <HardDrive className="size-3.5 shrink-0" aria-hidden />
            Size
          </dt>
          <dd className="font-mono font-medium tabular-nums">{bytes(node.sizeBytes)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-muted-foreground">Made by</dt>
          <dd className="truncate font-medium">{node.madeBy}</dd>
        </div>
        <div className="flex items-start justify-between gap-3 py-2.5">
          <dt className="shrink-0 text-muted-foreground">Change</dt>
          <dd className="text-right text-foreground/90">{node.change}</dd>
        </div>
        <div className="flex items-start justify-between gap-3 py-2.5">
          <dt className="shrink-0 text-muted-foreground">Used by</dt>
          <dd className="text-right font-mono text-foreground/90">
            {node.usedBy.length ? node.usedBy.join(", ") : "No run yet"}
          </dd>
        </div>
        <div className="flex items-start justify-between gap-3 py-2.5">
          <dt className="inline-flex shrink-0 items-center gap-1.5 text-muted-foreground">
            <Hash className="size-3.5 shrink-0" aria-hidden />
            SHA-256
          </dt>
          <dd className="truncate font-mono text-[11px] text-muted-foreground" title={node.sha ?? undefined}>
            {node.sha ? `${node.sha.slice(0, 14)}…` : "Not available"}
          </dd>
        </div>
      </dl>

      <div className="flex flex-col gap-2 border-t px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-xs">
            <Layers className={`size-3.5 ${dswTone.dataIcon}`} aria-hidden />
            Schema
          </span>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {node.columns.length} {node.columns.length === 1 ? "column" : "columns"}
          </span>
        </div>
        {node.columns.length > 0 ? (
          <ul className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto pr-1">
            {node.columns.map((column) => (
              <li key={column}>
                <Badge variant="secondary" className={`h-5 px-2 font-mono text-[11px] ${dswTone.data}`}>
                  {column}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-xs">Schema appears once this version is published.</p>
        )}
      </div>
    </section>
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
  const nodes = buildLineage(summary, dataset.versions, dataset.usage);
  const defaultSelected =
    nodes.find((node) => node.latest && node.kind !== "pending") ?? nodes.find((n) => n.kind !== "pending") ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(defaultSelected?.id ?? null);
  const selectedNode = nodes.find((node) => node.id === selectedId) ?? defaultSelected;

  const active = summary.runs.find((run) => run.state === "active" || run.state === "waiting");
  const counts = useSealCounts(projectId, summary.home.id, summary.sealed ? summary.versionId : null);

  if (dataset.pending && nodes.length === 0) {
    return (
      <div
        role="status"
        className="mx-auto flex w-full max-w-5xl items-center gap-2 py-8 text-muted-foreground text-sm"
      >
        <Spinner /> Reading versions…
      </div>
    );
  }
  if (nodes.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl rounded-2xl bg-card p-6 shadow-2xs ring-1 ring-border">
        <EmptyState
          icon={<GitBranch className={`size-5 ${dswTone.dataIcon}`} />}
          title="No versions yet"
          text="Immutable dataset versions appear here once workspace setup finishes."
        />
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      {/* Left: Dataset lineage timeline */}
      <section
        aria-label="Dataset lineage"
        className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border"
      >
        <div className="flex items-center justify-between gap-2 border-b px-5 py-3.5">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-semibold text-sm">Dataset lineage</h2>
            <p className="text-muted-foreground text-xs">
              Versions are immutable. Click any version to inspect its schema and usage.
            </p>
          </div>
          <Badge variant="outline" className="h-5 shrink-0 font-mono text-[10.5px] tabular-nums">
            {nodes.length} {nodes.length === 1 ? "version" : "versions"}
          </Badge>
        </div>

        <ol className="divide-y">
          {nodes.map((node, index) => {
            const isSelected = selectedNode?.id === node.id;
            const isPending = node.kind === "pending";
            return (
              <li key={node.id} className="relative">
                {index < nodes.length - 1 && (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute top-11 bottom-0 left-[29px] w-px bg-border"
                  />
                )}
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => setSelectedId(node.id)}
                  className={cn(
                    "flex w-full cursor-pointer items-start gap-3.5 px-5 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-75",
                    isSelected ? "bg-teal-500/[0.06]" : "hover:bg-muted/35",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "relative z-10 mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border",
                      node.kind === "published" ? dswTone.complete : dswTone.data,
                    )}
                  >
                    {node.kind === "published" ? <Check className="size-3.5" /> : <Database className="size-3.5" />}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm">{node.label}</span>
                      {node.latest && (
                        <Badge variant="secondary" className={`h-5 px-1.5 text-[10.5px] ${dswTone.data}`}>
                          Latest
                        </Badge>
                      )}
                      {node.kind === "published" && (
                        <Badge variant="secondary" className={`h-5 px-1.5 text-[10.5px] ${dswTone.complete}`}>
                          Published
                        </Badge>
                      )}
                      <span className="ml-auto text-muted-foreground text-xs">{node.madeBy}</span>
                    </span>
                    <span className="text-muted-foreground text-xs leading-relaxed">{node.detail}</span>
                    {isPending && active && (
                      <span className="mt-1">
                        <StatusPill status={active.state === "waiting" ? "waiting" : "running"} />
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Right: Inline version inspector + Holdout seal */}
      <aside className="flex flex-col gap-4">
        <VersionInspector node={selectedNode} />

        <section
          aria-label="Holdout seal"
          className="flex items-start gap-3 rounded-2xl bg-card p-4 shadow-2xs ring-1 ring-border"
        >
          <span
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-xl border",
              summary.sealed ? dswTone.complete : dswTone.attention,
            )}
          >
            <Lock aria-hidden className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="font-semibold text-sm">Holdout seal</h3>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {summary.inheritedFrom
                ? `Inherited from ${summary.inheritedFrom}. `
                : counts
                  ? formatCount(counts.confirmation) + " rows protected. "
                  : "Holdout count unavailable. "}
              Protected rows stay hidden from every run and cannot be opened.
            </p>
          </div>
        </section>
      </aside>
    </div>
  );
}
