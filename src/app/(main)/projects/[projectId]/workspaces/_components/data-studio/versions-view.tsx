"use client";

import { useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  FileSpreadsheet,
  Flag,
  GitBranch,
  GitCompareArrows,
  HardDrive,
  Hash,
  Layers,
  Lock,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/affectui/empty-state-clean";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import { StudioAside, useStudioPanel } from "../studio-layout";
import { workspacesUrl } from "../workspace-links";
import { deriveHoldoutSplit } from "./run-history-view";
import { dswTone } from "./studio-tone";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { useTreatVersionsQuery } from "./workflow/phase-5-treat/treat-queries";
import { ComparePanel } from "./workflow/phase-7-verify/compare-panel";
import { useSealCounts } from "./workspace-adapter";
import { buildLineage, type LineageKind, type LineageNode } from "./workspace-lineage";
import { formatCount, runUrl, type WorkspaceSummary } from "./workspace-model";

function bytes(value: number | null) {
  if (value === null) return "—";
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 ** 2).toFixed(1)} MB`;
}

function nodeStageMeta(kind: LineageKind) {
  switch (kind) {
    case "raw":
      return {
        label: "Original",
        badgeClass:
          "border-indigo-700/25 bg-indigo-500/10 text-indigo-800 dark:border-indigo-400/30 dark:text-indigo-300",
        iconClass:
          "border-indigo-700/30 bg-indigo-500/10 text-indigo-700 dark:border-indigo-400/35 dark:text-indigo-300",
        Icon: FileSpreadsheet,
      };
    case "intake":
      return {
        label: "Raw snapshot",
        badgeClass: "border-sky-700/25 bg-sky-500/10 text-sky-800 dark:border-sky-400/30 dark:text-sky-300",
        iconClass: "border-sky-700/30 bg-sky-500/10 text-sky-700 dark:border-sky-400/35 dark:text-sky-300",
        Icon: ShieldCheck,
      };
    case "published":
      return {
        label: "Published",
        badgeClass: "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
        iconClass: "border-teal-700/35 bg-teal-500/12 text-teal-700 dark:border-teal-400/40 dark:text-teal-300",
        Icon: Check,
      };
    default:
      return {
        label: "Working",
        badgeClass: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
        iconClass: "border-amber-600/35 bg-amber-500/10 text-amber-700 dark:border-amber-400/35 dark:text-amber-300",
        Icon: Clock,
      };
  }
}

type SchemaColRole = "target" | "blocked" | "group" | "time" | "predictor";

function resolveColumnRoles(summary: WorkspaceSummary): Map<string, SchemaColRole> {
  const map = new Map<string, SchemaColRole>();
  const constraints = summary.runs.find((r) => r.progress?.constraints?.length)?.progress?.constraints ?? [];
  for (const c of constraints) {
    for (const col of c.columns) {
      if (c.kind === "outcome") {
        map.set(col, "target");
      } else if (c.kind === "forbidden_column" || c.kind === "forbidden_predictor") {
        map.set(col, "blocked");
      } else if (c.kind === "split_by_group" || c.kind === "group_unit" || c.kind === "identifier") {
        if (!map.has(col)) map.set(col, "group");
      } else if (
        c.kind === "time_order" ||
        c.kind === "no_shuffle" ||
        c.kind === "keep_row_order" ||
        c.kind === "time_index"
      ) {
        if (!map.has(col)) map.set(col, "time");
      }
    }
  }
  return map;
}

function schemaColChipClass(role: SchemaColRole): string {
  switch (role) {
    case "target":
      return "border-foreground bg-foreground text-background";
    case "blocked":
      return "border-rose-700/30 bg-rose-500/10 text-rose-900 dark:border-rose-400/35 dark:text-rose-200";
    case "group":
      return "border-indigo-700/25 bg-indigo-500/10 text-indigo-900 dark:border-indigo-400/30 dark:text-indigo-200";
    case "time":
      return "border-sky-700/30 bg-sky-500/10 text-sky-900 dark:border-sky-400/35 dark:text-sky-200";
    default:
      return "border-teal-700/25 bg-teal-500/8 text-teal-900 dark:border-teal-400/30 dark:text-teal-200";
  }
}

export type VersionAsideTab = "inspect" | "compare";

/** Right Sidebar for the Versions tab: Inspector (Metadata, Schema & Holdout Seal) ↔ Compare (Auto-running Version Diff). */
export function VersionDetailAside({
  projectId,
  summary,
  dataset,
  selectedId,
  canWrite = false,
  asideTab = "inspect",
  onAsideTabChange,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  selectedId: string | null;
  canWrite?: boolean;
  asideTab?: VersionAsideTab;
  onAsideTabChange?: (tab: VersionAsideTab) => void;
}) {
  const [copiedSha, setCopiedSha] = useState(false);
  const nodes = buildLineage(summary, dataset.versions, dataset.usage);
  const defaultSelected =
    nodes.find((node) => node.latest && node.kind !== "pending") ?? nodes.find((n) => n.kind !== "pending") ?? null;
  const node: LineageNode | null = nodes.find((n) => n.id === selectedId) ?? defaultSelected;
  const roleMap = resolveColumnRoles(summary);

  const active = summary.runs.find((run) => run.state === "active" || run.state === "waiting");
  const compareWorkspaceId = active?.id ?? summary.home.id;
  const cleanVersionsQuery = useTreatVersionsQuery(projectId, compareWorkspaceId, Boolean(summary.versionId));
  const cleanVersions = cleanVersionsQuery.data ?? [];
  const canCompare = cleanVersions.length >= 2;
  const effectiveTab: VersionAsideTab = asideTab === "compare" && canCompare ? "compare" : "inspect";

  const counts = useSealCounts(projectId, summary.home.id, summary.sealed ? summary.versionId : null);
  const split = deriveHoldoutSplit(summary.rows, counts, summary.runs);
  const holdoutPct = split ? 100 - split.explorePct : null;
  const meta = node ? nodeStageMeta(node.kind) : null;

  const copySha = async (sha: string) => {
    try {
      await navigator.clipboard.writeText(sha);
      setCopiedSha(true);
      toast.success("SHA-256 hash copied.");
      window.setTimeout(() => setCopiedSha(false), 1800);
    } catch {
      toast.error("Could not copy hash.");
    }
  };

  return (
    <StudioAside>
      <div
        className={cn(
          "flex min-h-0 w-full flex-1 flex-col overflow-y-auto bg-sidebar transition-[width] duration-200",
          effectiveTab === "compare" ? "xl:w-[32rem] 2xl:w-[36rem]" : "xl:w-[22rem]",
        )}
      >
        {/* Top Inspector | Compare Mode Switch */}
        {canCompare && onAsideTabChange && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 px-4 py-2.5">
            <div
              role="tablist"
              aria-label="Version panel mode"
              className="grid w-full grid-cols-2 rounded-lg border border-border/80 bg-muted/40 p-0.5 text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === "inspect"}
                onClick={() => onAsideTabChange("inspect")}
                className={cn(
                  "flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md font-medium transition-colors",
                  effectiveTab === "inspect"
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Layers className="size-3.5" aria-hidden />
                Inspector
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === "compare"}
                onClick={() => onAsideTabChange("compare")}
                className={cn(
                  "flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md font-medium transition-colors",
                  effectiveTab === "compare"
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <GitCompareArrows className="size-3.5" aria-hidden />
                Compare
                <span className="rounded bg-secondary px-1 py-px font-mono text-[10px] text-muted-foreground tabular-nums">
                  {cleanVersions.length}
                </span>
              </button>
            </div>
          </div>
        )}

        {effectiveTab === "compare" ? (
          <div className="flex flex-col gap-3 p-4">
            <div className="flex flex-col gap-0.5">
              <h3 className="font-semibold text-foreground text-sm">Compare clean versions</h3>
              <p className="text-muted-foreground text-xs leading-relaxed">
                Automatically diffs cleaning steps, changed exploration cells, rationales, and approvals.
              </p>
            </div>
            <ComparePanel
              embedded
              projectId={projectId}
              workspaceId={compareWorkspaceId}
              datasetId={dataset.info?.datasetId}
              versions={cleanVersions}
              canWrite={canWrite}
            />
          </div>
        ) : (
          <>
            {/* 1. Selected Version Header & Metadata */}
            {node && meta ? (
              <>
                <div className="flex flex-col gap-2.5 border-b border-border/70 px-4 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
                      Version inspector
                    </span>
                    <Badge variant="outline" className={cn("h-5 px-1.5 font-medium text-[10.5px]", meta.badgeClass)}>
                      {meta.label}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg border", meta.iconClass)}>
                      <meta.Icon aria-hidden className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate font-semibold text-sm text-foreground">{node.label}</h3>
                        {node.latest && (
                          <span className="rounded bg-secondary px-1.5 py-px font-mono text-[10px] text-muted-foreground">
                            latest
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[11.5px] text-muted-foreground">{node.detail}</p>
                    </div>
                  </div>
                  {canCompare && node.kind === "published" && onAsideTabChange && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => onAsideTabChange("compare")}
                      className="mt-0.5 w-full justify-between bg-background text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <GitCompareArrows className="size-3.5" aria-hidden />
                        Compare with earlier version
                      </span>
                      <ArrowRight className="size-3 text-muted-foreground" aria-hidden />
                    </Button>
                  )}
                </div>

                <dl className="divide-y divide-border/50 border-b border-border/70 px-4 text-xs">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <HardDrive className="size-3.5 shrink-0" aria-hidden />
                      Size
                    </dt>
                    <dd className="font-mono font-medium tabular-nums">{bytes(node.sizeBytes)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-muted-foreground">Shape</dt>
                    <dd className="font-mono font-medium tabular-nums">
                      {node.rows !== null ? formatCount(node.rows) : "—"} × {node.columns.length}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-muted-foreground">Source</dt>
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
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="inline-flex shrink-0 items-center gap-1.5 text-muted-foreground">
                      <Hash className="size-3.5 shrink-0" aria-hidden />
                      SHA-256
                    </dt>
                    <dd className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] text-muted-foreground" title={node.sha ?? undefined}>
                        {node.sha ? `${node.sha.slice(0, 12)}…` : "Not available"}
                      </span>
                      {node.sha && (
                        <button
                          type="button"
                          onClick={() => void copySha(node.sha as string)}
                          aria-label="Copy SHA-256 hash"
                          className="cursor-pointer rounded p-0.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                          {copiedSha ? (
                            <Check className="size-3 text-teal-700 dark:text-teal-400" />
                          ) : (
                            <Copy className="size-3" />
                          )}
                        </button>
                      )}
                    </dd>
                  </div>
                </dl>

                {/* 2. Role-colored Schema Columns */}
                <div className="flex flex-col gap-2.5 border-b border-border/70 px-4 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
                      <Layers className="size-3.5" aria-hidden />
                      Schema
                    </span>
                    <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                      {node.columns.length} {node.columns.length === 1 ? "col" : "cols"}
                    </span>
                  </div>
                  {node.columns.length > 0 ? (
                    <ul className="flex flex-wrap gap-1.5">
                      {node.columns.map((column) => {
                        const role = roleMap.get(column) ?? "predictor";
                        return (
                          <li key={column}>
                            <code
                              className={cn(
                                "inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10.5px]",
                                schemaColChipClass(role),
                              )}
                            >
                              {column}
                            </code>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground text-xs">Schema appears once this version is published.</p>
                  )}
                </div>
              </>
            ) : (
              <div className="border-b border-border/70 px-4 py-6 text-center text-muted-foreground text-xs">
                Select a version on the left to inspect its metadata and schema.
              </div>
            )}

            {/* 3. Live Holdout Seal */}
            <div className="flex flex-col gap-2.5 px-4 py-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Holdout seal{split?.method ? ` · ${split.method}` : ""}
                </span>
                <span className="font-mono font-semibold text-xs text-foreground tabular-nums">
                  {split && holdoutPct !== null
                    ? `${split.explorePct}% / ${holdoutPct}%`
                    : summary.sealed
                      ? "Sealed"
                      : "Unsealed"}
                </span>
              </div>

              {split && holdoutPct !== null ? (
                <>
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary/80" aria-hidden>
                    <div
                      className="h-full bg-sky-600/80 dark:bg-sky-400/80"
                      style={{ width: `${split.explorePct}%` }}
                    />
                    <div
                      className="ds-stripes h-full bg-amber-500/75 dark:bg-amber-400/75"
                      style={{ width: `${holdoutPct}%` }}
                    />
                  </div>
                  <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    <strong className="font-medium text-foreground">{formatCount(split.confirmation)} rows</strong>{" "}
                    sealed confirmatory ·{" "}
                    <strong className="font-medium text-foreground">{formatCount(split.exploration)}</strong>{" "}
                    exploration
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Protected rows stay hidden from every run and are opened once for confirmation.
                  </p>
                </>
              ) : (
                <p className="flex items-start gap-1.5 text-muted-foreground text-xs leading-relaxed">
                  <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span>
                    {summary.inheritedFrom
                      ? `Seal inherited from ${summary.inheritedFrom}. `
                      : summary.sealed
                        ? "Protected rows are sealed by the platform and stay hidden from every run."
                        : "Holdout split has not been sealed yet."}
                  </span>
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </StudioAside>
  );
}

export function VersionsView({
  projectId,
  summary,
  dataset,
  selectedId,
  onSelect,
  asideTab = "inspect",
  onAsideTabChange,
  onNewRun,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  asideTab?: VersionAsideTab;
  onAsideTabChange?: (tab: VersionAsideTab) => void;
  onNewRun?: () => void;
}) {
  const base = workspacesUrl(projectId);
  const panel = useStudioPanel();
  const nodes = buildLineage(summary, dataset.versions, dataset.usage);
  const defaultSelected =
    nodes.find((node) => node.latest && node.kind !== "pending") ?? nodes.find((n) => n.kind !== "pending") ?? null;
  const selectedNode = nodes.find((node) => node.id === selectedId) ?? defaultSelected;
  const active = summary.runs.find((run) => run.state === "active" || run.state === "waiting");
  const datasetName = dataset.info?.datasetName ?? null;
  const compareWorkspaceId = active?.id ?? summary.home.id;
  const cleanVersionsQuery = useTreatVersionsQuery(projectId, compareWorkspaceId, Boolean(summary.versionId));
  const cleanVersions = cleanVersionsQuery.data ?? [];

  const handleToggleCompare = () => {
    const next: VersionAsideTab = asideTab === "compare" ? "inspect" : "compare";
    onAsideTabChange?.(next);
    if (panel && !panel.open) panel.setOpen(true);
  };

  const handleSelectNode = (id: string) => {
    onSelect(id);
    onAsideTabChange?.("inspect");
    if (panel && !panel.open) panel.setOpen(true);
  };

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
      <div className="mx-auto w-full max-w-3xl rounded-xl border bg-card p-6">
        <EmptyState
          icon={<GitBranch className={`size-5 ${dswTone.dataIcon}`} />}
          title="No versions yet"
          text="Immutable dataset versions appear here once workspace setup finishes."
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      {/* Editorial header (matching Run history) */}
      <section aria-label="Versions overview" className="flex flex-col gap-2 border-b border-border/70 pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
              <span className="font-sans font-medium uppercase tracking-wider">Dataset story</span>
              {datasetName && (
                <>
                  <span aria-hidden>·</span>
                  <span className="text-foreground/80">{datasetName}</span>
                </>
              )}
              <Badge
                variant="outline"
                className="ml-0.5 h-4.5 border-border bg-secondary/75 px-1.5 font-mono font-normal text-[10px] tabular-nums"
              >
                {nodes.length} {nodes.length === 1 ? "stage" : "stages"}
              </Badge>
            </div>
            <h2 className="font-heading font-semibold text-2xl text-foreground tracking-tight">Dataset versions</h2>
            <p className="text-muted-foreground text-[13px] leading-relaxed">
              Follow how your dataset moves from the original uploaded file to the sealed snapshot and each cleaned
              revision. Click any version to inspect its details and schema on the right.
            </p>
          </div>

          {(cleanVersions.length >= 2 || onNewRun) && (
            <div className="flex shrink-0 flex-wrap items-center gap-2 pt-1">
              {cleanVersions.length >= 2 && (
                <Button
                  type="button"
                  size="sm"
                  variant={asideTab === "compare" ? "secondary" : "outline"}
                  aria-pressed={asideTab === "compare"}
                  onClick={handleToggleCompare}
                >
                  <GitCompareArrows data-icon="inline-start" />
                  Compare versions
                </Button>
              )}
              {onNewRun && (
                <Button type="button" size="sm" onClick={onNewRun}>
                  <Plus data-icon="inline-start" />
                  New run
                </Button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Idea A: Research Story Timeline (chronological 1 -> 2 -> 3 in plain scientific language) */}
      <ResearchStoryTimeline
        nodes={nodes}
        selectedNode={selectedNode}
        onSelect={handleSelectNode}
        summary={summary}
        projectId={projectId}
        active={active}
        base={base}
      />
    </div>
  );
}

function storyStepTone(kind: LineageKind) {
  switch (kind) {
    case "raw":
      return {
        dot: "border-indigo-700/30 bg-indigo-500/12 text-indigo-800 dark:border-indigo-400/35 dark:text-indigo-200",
        line: "border-border",
      };
    case "intake":
      return {
        dot: "border-sky-700/30 bg-sky-500/12 text-sky-800 dark:border-sky-400/35 dark:text-sky-200",
        line: "border-border",
      };
    case "published":
      return {
        dot: "border-teal-700/35 bg-teal-500/12 text-teal-800 dark:border-teal-400/35 dark:text-teal-200",
        line: "border-teal-700/35 dark:border-teal-400/35",
      };
    default:
      return {
        dot: "border-amber-600/35 bg-amber-500/12 text-amber-800 dark:border-amber-400/35 dark:text-amber-200",
        line: "border-dashed border-amber-600/50 dark:border-amber-400/50",
      };
  }
}

function ResearchStoryTimeline({
  nodes,
  selectedNode,
  onSelect,
  summary,
  projectId,
  active,
  base,
}: {
  nodes: readonly LineageNode[];
  selectedNode: LineageNode | null;
  onSelect: (id: string) => void;
  summary: WorkspaceSummary;
  projectId: string;
  active: WorkspaceSummary["runs"][number] | undefined;
  base: string;
}) {
  const counts = useSealCounts(projectId, summary.home.id, summary.sealed ? summary.versionId : null);
  const split = deriveHoldoutSplit(summary.rows, counts, summary.runs);
  const doneSteps = active ? active.states.filter((s) => s.status === "done").length : 0;
  const totalSteps = active ? active.states.length || 9 : 9;
  const activeStepLabel = active?.phase?.title ?? null;
  const publishedCount = nodes.filter((n) => n.kind === "published").length;

  return (
    <section aria-label="Dataset version timeline" className="py-1">
      <ol className="flex flex-col">
        {nodes.map((node, index) => {
          const isLast = index === nodes.length - 1;
          const nextIsPending = !isLast && nodes[index + 1]?.kind === "pending";
          const isSelected = selectedNode?.id === node.id;
          const isPending = node.kind === "pending";
          const meta = nodeStageMeta(node.kind);
          const tone = storyStepTone(node.kind);

          const activeHref =
            isPending && active
              ? runUrl(base, active, summary.home.id) +
                (active.state === "waiting" ? (active.legacy ? "&" : "?") + "decision=1" : "")
              : null;

          const waitingLine = isPending && active?.state === "waiting" ? (active.open[0] ?? null) : null;

          const headline =
            node.kind === "raw"
              ? "Original file uploaded"
              : node.kind === "intake"
                ? summary.sealed
                  ? "Prepared snapshot & holdout sealed"
                  : "Prepared snapshot"
                : node.kind === "published"
                  ? "Cleaned version published"
                  : active
                    ? `Run ${active.tag} · ${active.title}`
                    : node.label;

          const subline =
            node.kind === "raw"
              ? [
                  node.detail.replace(/\s*·\s*uploaded$/i, ""),
                  node.columns.length > 0 ? `${node.columns.length} columns` : null,
                  node.sizeBytes !== null ? bytes(node.sizeBytes) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : node.kind === "intake"
                ? split
                  ? `Column types read · ${formatCount(split.exploration)} rows for exploration · ${formatCount(split.confirmation)} rows protected for confirmation`
                  : summary.sealed
                    ? "Column types read · Holdout split sealed and protected from every run"
                    : node.detail
                : node.kind === "published"
                  ? `${node.detail} · ${node.change}`
                  : `Will publish Cleaned v${publishedCount + 1} once verification and handoff finish`;

          return (
            <li key={node.id} className="grid grid-cols-[28px_minmax(0,1fr)] gap-3.5">
              {/* Left chronological step rail (1 -> 2 -> 3) */}
              <div className="relative flex flex-col items-center" aria-hidden>
                <span
                  className={cn(
                    "relative z-10 mt-3 grid size-6 shrink-0 place-items-center rounded-full border font-mono font-semibold text-[11px] tabular-nums",
                    tone.dot,
                  )}
                >
                  {node.kind === "published" ? <Check className="size-3" strokeWidth={2.5} /> : index + 1}
                </span>
                {!isLast && (
                  <span
                    className={cn(
                      "absolute top-9 bottom-[-12px] left-1/2 -translate-x-1/2 border-l-2",
                      nextIsPending ? "border-dashed border-amber-600/50 dark:border-amber-400/50" : tone.line,
                    )}
                  />
                )}
              </div>

              {/* Right story card */}
              <div className={cn(!isLast && "pb-3.5")}>
                {isPending && activeHref ? (
                  <Link
                    href={activeHref}
                    className="group flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-500/35 bg-amber-500/[0.03] px-4 py-3.5 text-left transition-colors hover:border-amber-600/55 hover:bg-amber-500/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-amber-400/35"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-foreground">{headline}</span>
                        <Badge
                          variant="outline"
                          className={cn("h-5 px-1.5 font-medium text-[10.5px]", meta.badgeClass)}
                        >
                          {active?.state === "waiting" && activeStepLabel
                            ? `Waiting in ${activeStepLabel}`
                            : active?.state === "waiting"
                              ? "Waiting for you"
                              : "In progress"}
                        </Badge>
                      </div>
                      {waitingLine ? (
                        <p className="flex items-center gap-1.5 text-[12px] text-amber-800 dark:text-amber-300">
                          <Flag className="size-3 shrink-0" aria-hidden />
                          <span className="truncate">
                            Waiting for you: {waitingLine} · Will publish Cleaned v{publishedCount + 1}
                          </span>
                        </p>
                      ) : (
                        <p className="text-muted-foreground text-xs leading-relaxed">{subline}</p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-3.5">
                      {active && active.states.length > 0 && (
                        <div className="hidden w-32 flex-col gap-1 sm:flex">
                          <div className="flex items-center justify-between text-[10.5px] text-muted-foreground tabular-nums">
                            <span className="truncate">{activeStepLabel ?? "Progress"}</span>
                            <span className="font-mono">
                              {doneSteps}/{totalSteps}
                            </span>
                          </div>
                          <div
                            role="img"
                            aria-label={`${doneSteps} of ${totalSteps} steps done`}
                            className="flex gap-0.5"
                          >
                            {active.states.map((step) => (
                              <span
                                key={step.key}
                                className={cn(
                                  "h-1.5 flex-1 rounded-full",
                                  step.status === "done"
                                    ? "bg-teal-600/80 dark:bg-teal-400/80"
                                    : step.needsYou
                                      ? "bg-amber-500"
                                      : step.status === "in_progress"
                                        ? "bg-sky-500"
                                        : "bg-muted",
                                )}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-md border border-amber-600/35 bg-amber-500/12 px-2.5 py-1 font-medium text-amber-900 text-xs transition-colors group-hover:bg-amber-500/20 dark:border-amber-400/35 dark:text-amber-200">
                        {active?.state === "waiting" ? "Review" : "Open"}
                        <ArrowRight aria-hidden className="size-3 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => onSelect(node.id)}
                    aria-pressed={isSelected}
                    className={cn(
                      "flex w-full cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-75",
                      isSelected
                        ? "border-teal-700/45 bg-teal-500/[0.05] shadow-2xs dark:border-teal-400/45"
                        : "border-border bg-background hover:border-foreground/25 hover:bg-muted/25",
                    )}
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-foreground">{headline}</span>
                        <Badge
                          variant="outline"
                          className={cn("h-5 px-1.5 font-mono font-medium text-[10.5px]", meta.badgeClass)}
                        >
                          {node.label}
                        </Badge>
                        {node.kind === "raw" && (
                          <span className="rounded border border-border bg-secondary/75 px-1.5 py-px text-[10.5px] text-muted-foreground">
                            Unchanged
                          </span>
                        )}
                        {node.kind === "intake" && summary.sealed && (
                          <span className="rounded border border-teal-700/25 bg-teal-500/8 px-1.5 py-px font-mono text-[10.5px] text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
                            {split ? `${split.explorePct}% explore · ${100 - split.explorePct}% sealed` : "Sealed"}
                          </span>
                        )}
                        {node.latest && (
                          <Badge variant="secondary" className="h-5 px-1.5 text-[10.5px]">
                            Latest
                          </Badge>
                        )}
                      </div>
                      <p className="text-muted-foreground text-xs leading-relaxed">{subline}</p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {isSelected ? (
                        <span className="rounded border border-teal-700/30 bg-teal-500/10 px-2 py-0.5 font-medium text-[11px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300">
                          Inspecting
                        </span>
                      ) : node.kind === "intake" ? (
                        <span className="font-mono text-[11px] text-muted-foreground">Base for runs</span>
                      ) : (
                        <span className="font-mono text-[11px] text-muted-foreground">{node.madeBy}</span>
                      )}
                    </div>
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
