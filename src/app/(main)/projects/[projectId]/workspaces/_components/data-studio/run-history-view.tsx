"use client";

import { useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, Check, Database, Flag, Lock, LockOpen, Play, Plus, ShieldAlert, ShieldCheck } from "lucide-react";

import { EmptyState } from "@/components/affectui/empty-state-clean";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type HandedConstraint, outcomeOf } from "@/lib/api/services/dsw";
import { projectRefOf } from "@/lib/projects/project-ref";
import { workspacesUrl } from "@/lib/projects/project-url";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import { StudioAside, useStudioPanel } from "../studio-layout";
import type { RunItem } from "./dossier-model";
import { deriveReadinessView } from "./readiness-model";
import { startedAt } from "./run-adapter";
import { dswTone } from "./studio-tone";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { useSealCounts, useSetupNotes } from "./workspace-adapter";
import { displayOf, formatCount, runLine, runUrl, type WorkspaceSummary } from "./workspace-model";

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

interface GuardrailGroup {
  key: string;
  title: string;
  columns: string[];
  note: string | null;
  tone: "teal" | "rose" | "amber" | "indigo" | "sky" | "slate";
}

function guardrailChipClass(tone: GuardrailGroup["tone"]): string {
  switch (tone) {
    case "teal":
      return "border-teal-700/30 bg-teal-500/10 text-teal-900 dark:border-teal-400/35 dark:text-teal-200";
    case "rose":
      return "border-rose-700/30 bg-rose-500/10 text-rose-900 dark:border-rose-400/35 dark:text-rose-200";
    case "amber":
      return "border-amber-600/30 bg-amber-500/10 text-amber-900 dark:border-amber-400/35 dark:text-amber-200";
    case "indigo":
      return "border-indigo-700/25 bg-indigo-500/10 text-indigo-900 dark:border-indigo-400/30 dark:text-indigo-200";
    case "sky":
      return "border-sky-700/30 bg-sky-500/10 text-sky-900 dark:border-sky-400/35 dark:text-sky-200";
    default:
      return "border-border bg-secondary/75 text-foreground/85";
  }
}

function guardrailDotClass(tone: GuardrailGroup["tone"]): string {
  switch (tone) {
    case "teal":
      return "bg-teal-700 dark:bg-teal-400";
    case "rose":
      return "bg-rose-700 dark:bg-rose-400";
    case "amber":
      return "bg-amber-600 dark:bg-amber-400";
    case "indigo":
      return "bg-indigo-700 dark:bg-indigo-400";
    case "sky":
      return "bg-sky-700 dark:bg-sky-400";
    default:
      return "bg-slate-500 dark:bg-slate-400";
  }
}

/** Deduplicate & group structured backend constraints into clean vertical dossier entries. */
function buildGuardrailGroups(
  constraints: readonly HandedConstraint[] | undefined,
  fallbackLocks: readonly string[],
): GuardrailGroup[] {
  const binding = (constraints ?? []).filter((c) => c.binding);
  if (binding.length === 0) {
    return Array.from(new Set(fallbackLocks.map((s) => s.trim()).filter(Boolean))).map((rule, idx) => ({
      key: `fallback:${idx}:${rule}`,
      title: "Locked rule",
      columns: [],
      note: rule,
      tone: "amber",
    }));
  }

  const byKind = new Map<string, { cols: string[]; rules: string[] }>();
  for (const c of binding) {
    const bucket =
      c.kind === "forbidden_column" || c.kind === "forbidden_predictor"
        ? "forbidden"
        : c.kind === "split_by_group" || c.kind === "group_unit" || c.kind === "identifier"
          ? "group"
          : c.kind === "time_order" || c.kind === "no_shuffle" || c.kind === "keep_row_order" || c.kind === "time_index"
            ? "time"
            : c.kind;
    const entry = byKind.get(bucket) ?? { cols: [], rules: [] };
    for (const col of c.columns) {
      if (!entry.cols.includes(col)) entry.cols.push(col);
    }
    if (c.rule && !entry.rules.includes(c.rule)) entry.rules.push(c.rule);
    byKind.set(bucket, entry);
  }

  const groups: GuardrailGroup[] = [];
  const outcome = byKind.get("outcome");
  if (outcome) {
    groups.push({
      key: "outcome",
      title: "Target outcome",
      columns: outcome.cols,
      note: outcome.cols.length === 0 ? (outcome.rules[0] ?? "Declared target column") : null,
      tone: "teal",
    });
  }

  const forbidden = byKind.get("forbidden");
  if (forbidden) {
    groups.push({
      key: "forbidden",
      title: forbidden.cols.length > 0 ? `Not used to predict (${forbidden.cols.length})` : "Not used to predict",
      columns: forbidden.cols,
      note: forbidden.rules.some((rule) => !/names the case/i.test(rule))
        ? "Known only after the outcome"
        : "Only names the case a row belongs to",
      tone: "rose",
    });
  }

  const group = byKind.get("group");
  if (group) {
    groups.push({
      key: "group",
      title: "Split by group",
      columns: group.cols,
      note: "Keep each group on one side of every split",
      tone: "indigo",
    });
  }

  const time = byKind.get("time");
  if (time) {
    groups.push({
      key: "time",
      title: "Chronological order",
      columns: time.cols,
      note: "No shuffling · validate on later rows",
      tone: "sky",
    });
  }

  const sealed = byKind.get("sealed_part");
  if (sealed) {
    groups.push({
      key: "sealed_part",
      title: "Confirmatory holdout",
      columns: [],
      note: "Rows kept aside are read once for confirmation",
      tone: "amber",
    });
  }

  for (const [kind, entry] of byKind.entries()) {
    if (["outcome", "forbidden", "group", "time", "sealed_part"].includes(kind)) continue;
    const cleaned = kind.replaceAll("_", " ");
    groups.push({
      key: `other:${kind}`,
      title: cleaned.charAt(0).toUpperCase() + cleaned.slice(1),
      columns: entry.cols,
      note: entry.rules[0] ?? null,
      tone: "slate",
    });
  }

  return groups;
}

/** Fallback split count parser from confirmatory_seal condition `why` ("seal by_group, 305 rows kept (confirmatory)"). */
export function deriveHoldoutSplit(
  totalRows: number | null,
  sealCounts: { exploration: number; confirmation: number } | null,
  runs: readonly RunItem[],
): { exploration: number; confirmation: number; explorePct: number; method: string | null } | null {
  if (sealCounts && sealCounts.exploration + sealCounts.confirmation > 0) {
    const sum = sealCounts.exploration + sealCounts.confirmation;
    return {
      exploration: sealCounts.exploration,
      confirmation: sealCounts.confirmation,
      explorePct: Math.round((sealCounts.exploration / sum) * 100),
      method: null,
    };
  }
  if (!totalRows || totalRows <= 0) return null;
  for (const run of runs) {
    const readinessView = deriveReadinessView(run.progress?.readiness);
    const sealCond = readinessView.conditions.find((c) => c.name === "confirmatory_seal");
    const sealConstraint = (run.progress?.constraints ?? []).find((c) => c.kind === "sealed_part");
    const text = [sealCond?.why, sealConstraint?.rule].filter(Boolean).join(" ");
    const rowsMatch = text.match(/(\d[\d,]*)\s+rows?\s+(?:kept|held|sealed|confirmatory)/i);
    if (!rowsMatch) continue;
    const confirmation = Number.parseInt(rowsMatch[1].replaceAll(",", ""), 10);
    if (!Number.isFinite(confirmation) || confirmation <= 0 || confirmation >= totalRows) continue;
    const methodMatch = text.match(/seal\s+([a-z0-9_]+)/i);
    const exploration = totalRows - confirmation;
    return {
      exploration,
      confirmation,
      explorePct: Math.round((exploration / totalRows) * 100),
      method: methodMatch?.[1]?.replaceAll("_", " ") ?? null,
    };
  }
  return null;
}

/** Persistent Right Sidebar for workspace overview pages (Run history, Handoffs, Settings): immutable Dataset Contract & Guardrails. */
export function WorkspaceContractAside({
  projectId,
  summary,
  dataset,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
}) {
  const inStudio = Boolean(useStudioPanel());
  const note = useSetupNotes(projectId)[summary.home.id];
  const latestWithProgress = summary.runs.find(
    (r) => r.progress?.constraints?.length || r.progress?.readiness || outcomeOf(r.progress),
  );
  const rows = summary.rows;
  const counts = useSealCounts(projectId, summary.home.id, summary.sealed ? summary.versionId : null);
  const split = deriveHoldoutSplit(rows, counts, summary.runs);
  const holdoutPct = split ? 100 - split.explorePct : null;
  const guardrails = buildGuardrailGroups(latestWithProgress?.progress?.constraints, note?.locks ?? []);
  const targetOutcome = note?.outcome ?? outcomeOf(latestWithProgress?.progress);
  const readinessView = deriveReadinessView(latestWithProgress?.progress?.readiness);
  const readinessTotal = readinessView.conditions.length;

  return (
    <StudioAside>
      <div
        className={cn(
          "flex min-h-0 w-full flex-1 flex-col overflow-y-auto",
          inStudio ? "bg-sidebar xl:w-[21rem]" : "bg-card",
        )}
      >
        {/* 1. Dataset Contract Header */}
        <div className="flex flex-col gap-3 border-b border-border/70 px-4 py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
              Dataset contract
            </span>
            <Badge
              variant="outline"
              className={cn(
                "h-5 gap-1 px-1.5 font-medium text-[10.5px]",
                summary.sealed
                  ? "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                  : "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
              )}
            >
              {summary.sealed ? (
                <ShieldCheck className="size-3" aria-hidden />
              ) : (
                <LockOpen className="size-3" aria-hidden />
              )}
              {summary.sealed ? "Sealed" : "Unsealed"}
            </Badge>
          </div>

          <div className="flex items-center gap-2.5">
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg border", dswTone.data)}>
              <Database aria-hidden className="size-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold text-sm text-foreground">
                {dataset.info?.datasetName ?? "Dataset"}
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                <span>{formatCount(rows)} rows</span>
                <span aria-hidden>·</span>
                <span>{summary.columns === null ? "—" : `${summary.columns} cols`}</span>
                {summary.versionChip && (
                  <>
                    <span aria-hidden>·</span>
                    <span>{summary.versionChip}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {targetOutcome && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-teal-700/20 bg-teal-500/[0.06] px-2.5 py-1.5 text-xs dark:border-teal-400/25">
              <span className="text-muted-foreground">Target column</span>
              <code className="font-mono font-semibold text-teal-900 dark:text-teal-200">{targetOutcome}</code>
            </div>
          )}
        </div>

        {/* 2. Holdout Split */}
        <div className="flex flex-col gap-2.5 border-b border-border/70 px-4 py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
              Holdout split{split?.method ? ` · ${split.method}` : ""}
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
                <div className="h-full bg-sky-600/80 dark:bg-sky-400/80" style={{ width: `${split.explorePct}%` }} />
                <div
                  className="ds-stripes h-full bg-amber-500/75 dark:bg-amber-400/75"
                  style={{ width: `${holdoutPct}%` }}
                />
              </div>
              <div className="flex flex-col gap-1 font-mono text-[11px] tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <span className="size-2 rounded-full bg-sky-600/80 dark:bg-sky-400/80" aria-hidden />
                    Exploration
                  </span>
                  <span className="font-medium text-foreground">
                    {formatCount(split.exploration)}{" "}
                    <span className="text-muted-foreground">({split.explorePct}%)</span>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <span className="size-2 rounded-full bg-amber-500/80 dark:bg-amber-400/80" aria-hidden />
                    Sealed confirmatory
                  </span>
                  <span className="font-medium text-foreground">
                    {formatCount(split.confirmation)} <span className="text-muted-foreground">({holdoutPct}%)</span>
                  </span>
                </div>
              </div>
            </>
          ) : (
            <p className="flex items-start gap-1.5 text-muted-foreground text-xs leading-relaxed">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                {summary.sealed
                  ? "Holdout rows are sealed by the platform; per-row mask stays hidden."
                  : "Split counts appear once the holdout split is sealed."}
              </span>
            </p>
          )}
        </div>

        {/* 3. Readiness Ladder */}
        {readinessTotal > 0 && (
          <div className="flex flex-col gap-2.5 border-b border-border/70 px-4 py-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
                Readiness
              </span>
              <span className="font-mono text-[11px] text-foreground tabular-nums">
                {readinessView.metCount}/{readinessTotal} passed
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {readinessView.levels.map((lvl) => (
                <div
                  key={lvl.level}
                  className={cn(
                    "flex items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-medium",
                    lvl.reached
                      ? "border-teal-700/25 bg-teal-500/8 text-teal-800 dark:border-teal-400/30 dark:text-teal-300"
                      : "border-border bg-secondary/50 text-muted-foreground",
                  )}
                >
                  {lvl.reached && <Check className="size-3 shrink-0" strokeWidth={2.5} aria-hidden />}
                  <span className="truncate">{lvl.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. Active Guardrails (Stacked vertically for effortless reading) */}
        <div className="flex flex-col gap-3 px-4 py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
              Active guardrails
            </span>
            <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
              {guardrails.length} {guardrails.length === 1 ? "rule" : "rules"}
            </span>
          </div>

          {guardrails.length === 0 ? (
            <p className="text-muted-foreground text-xs leading-relaxed">
              Column roles, leakage blocks, and split rules recorded during intake appear here automatically.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border/50" aria-label="Active guardrails">
              {guardrails.map((g) => (
                <li key={g.key} className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-2">
                    <span className={cn("size-2 shrink-0 rounded-full", guardrailDotClass(g.tone))} aria-hidden />
                    <span className="font-medium text-foreground text-xs">{g.title}</span>
                  </div>
                  {g.columns.length > 0 && (
                    <div className="flex flex-wrap gap-1 pl-4">
                      {g.columns.map((col) => (
                        <code
                          key={col}
                          className={cn(
                            "rounded border px-1.5 py-px font-mono text-[10.5px]",
                            guardrailChipClass(g.tone),
                          )}
                        >
                          {col}
                        </code>
                      ))}
                    </div>
                  )}
                  {g.note && <p className="pl-4 text-[11px] text-muted-foreground leading-snug">{g.note}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </StudioAside>
  );
}

/** Focused middle column header for Run history (details live cleanly in WorkspaceContractAside). */
export function IdentityCard({
  projectId,
  summary,
  dataset,
  onNewRun,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  onNewRun?: () => void;
}) {
  const note = useSetupNotes(projectId)[summary.home.id];
  const [expanded, setExpanded] = useState(false);
  const purpose = note?.purpose?.trim() ?? "";
  const isLongPurpose = purpose.length > 180;
  const datasetName = dataset.info?.datasetName ?? null;

  return (
    <section aria-label="Workspace overview" className="flex flex-col gap-3.5 border-b border-border/70 pb-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
            <span className="font-sans font-medium uppercase tracking-wider">Data preparation</span>
            {datasetName && (
              <>
                <span aria-hidden>·</span>
                <span className="text-foreground/80">{datasetName}</span>
              </>
            )}
            {summary.versionChip && (
              <Badge
                variant="outline"
                className="ml-0.5 h-4.5 border-border bg-secondary/75 px-1.5 font-mono font-normal text-[10px]"
              >
                {summary.versionChip}
              </Badge>
            )}
          </div>
          <h2 className="font-heading font-semibold text-2xl text-foreground tracking-tight">{summary.name}</h2>
        </div>

        {onNewRun && (
          <Button type="button" size="sm" className="shrink-0" onClick={onNewRun}>
            <Plus data-icon="inline-start" />
            New run
          </Button>
        )}
      </div>

      {purpose && (
        <div className="flex flex-col gap-1.5 rounded-r-lg border-l-2 border-teal-700/45 bg-muted/30 px-3.5 py-2.5 dark:border-teal-400/45">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wider">
              Research objective
            </span>
            {isLongPurpose && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="cursor-pointer font-medium text-[11px] text-teal-800 transition-colors hover:text-teal-950 dark:text-teal-300 dark:hover:text-teal-100"
              >
                {expanded ? "Show less" : "Read full objective"}
              </button>
            )}
          </div>
          <p
            className={cn(
              "text-[13px] text-foreground/85 leading-relaxed",
              !expanded && isLongPurpose && "line-clamp-2",
            )}
          >
            {purpose}
          </p>
        </div>
      )}
    </section>
  );
}

function RunStepBars({ states }: { states: RunItem["states"] }) {
  const list = states.length > 0 ? states : [];
  return (
    <div role="img" className="flex items-center gap-1" aria-label={`Progress across ${list.length || 9} steps`}>
      {list.map((step) => (
        <span
          key={step.key}
          title={`${step.title}: ${step.status}`}
          className={cn(
            "h-1.5 flex-1 rounded-full transition-colors",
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
  const base = workspacesUrl(projectRefOf(projectId));
  if (summary.runs.length === 0) {
    return (
      <div className="rounded-xl border bg-card p-6">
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
  const waitingCount = summary.runs.filter((r) => r.state === "waiting").length;

  return (
    <section aria-label="Run history" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold text-sm text-foreground">Preparation runs</h3>
          <span className="rounded border border-border bg-secondary/75 px-1.5 py-px font-mono text-[10.5px] text-muted-foreground tabular-nums">
            {summary.runs.length}
          </span>
          {waitingCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-600/30 bg-amber-500/10 px-2 py-0.5 font-medium text-[11px] text-amber-800 dark:border-amber-400/30 dark:text-amber-300">
              <ShieldAlert className="size-3" aria-hidden />
              {waitingCount} waiting
            </span>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="divide-y">
          {summary.runs.map((run) => {
            const href = runUrl(base, run, summary.home.id);
            const isWaiting = run.state === "waiting";
            const targetHref = isWaiting ? `${href}${run.legacy ? "&" : "?"}decision=1` : href;
            const output = outputOf(summary, run.run.id);
            const doneSteps = run.states.filter((s) => s.status === "done").length;
            const totalSteps = run.states.length || 9;
            const currentLabel = run.phase?.title ?? (doneSteps === totalSteps ? "Completed" : "In progress");
            const waitingNote = isWaiting ? runLine(run) : null;
            const started = ago(startedAt(run.run));
            return (
              <Link
                key={run.run.id}
                href={targetHref}
                className="group flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5 px-5 py-3.5 text-sm transition-colors hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">Run {run.tag}</span>
                    <span className="truncate font-semibold text-foreground">{run.title}</span>
                    {started !== "—" && (
                      <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">· {started}</span>
                    )}
                  </div>
                  {waitingNote && (
                    <p className="mt-0.5 flex items-center gap-1 truncate text-[11.5px] text-amber-700 dark:text-amber-400">
                      <Flag className="size-3 shrink-0" aria-hidden />
                      <span className="truncate">{waitingNote}</span>
                    </p>
                  )}
                </div>

                <div className="flex w-36 flex-col gap-1">
                  <div className="flex items-center justify-between text-[10.5px] text-muted-foreground tabular-nums">
                    <span className="truncate">{currentLabel}</span>
                    <span className="font-mono">
                      {doneSteps}/{totalSteps}
                    </span>
                  </div>
                  <RunStepBars states={run.states} />
                </div>

                <div className="flex items-center gap-3">
                  <span className="rounded bg-muted/60 px-1.5 py-px font-mono text-[11px] text-foreground/80 ring-1 ring-border">
                    {output ? `${input(run.versionId)} → ${output}` : input(run.versionId)}
                  </span>
                  {run.loading ? "…" : <StatusPill status={displayOf(run)} />}
                  <span className="inline-flex items-center gap-1 font-medium text-xs text-foreground group-hover:text-primary">
                    {isWaiting ? "Review" : "Open"}
                    <ArrowRight aria-hidden className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function RunHistoryView(props: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  onNewRun?: () => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <IdentityCard {...props} />
      <RunsTable {...props} />
    </div>
  );
}
