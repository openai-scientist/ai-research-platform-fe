"use client";

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileArchive,
  FileCode2,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useApiQuery } from "@/hooks/use-api";
import { isDataRunMismatch, useDataRunScope } from "@/hooks/use-data-run-scope";
import { useWorkspaceSchemaQuery } from "@/hooks/use-data-studio";
import {
  dswRootKey,
  invalidateDswWorkspace,
  useDswDictionaryQuery,
  useDswHandoffQuery,
  useDswParamsQuery,
  useDswWorkingRevisionQuery,
} from "@/hooks/use-dsw-workflow";
import { useWorkspaceConfigQuery } from "@/hooks/use-workspace-configuration";
import { dswHandoff, dswStepsParamsVersions, type ParamsIntegrityBound } from "@/lib/api/services/dsw";
import { ApiError } from "@/types/api";

import { SettingsGroup, SettingsHeading, SettingsRow, useUnsavedWarning } from "../../../_components/settings-panel";
import { StudioAside, useStudioPanel } from "../studio-layout";
import { WorkspaceConfigSettings } from "../workspace-config-settings";
import { workspacesUrl } from "../workspace-links";
import { currentHandoffForVersion, deriveReadinessView } from "./readiness-model";
import { setupFor } from "./run-adapter";
import { deriveHoldoutSplit, outputOf, WorkspaceContractAside } from "./run-history-view";
import { dswTone } from "./studio-tone";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { partitionConstraints } from "./workflow/phase-8-handoff/handoff-helpers";
import {
  decideHandoff,
  resetHandoffDecision,
  useHandoffApprovals,
  useSealCounts,
  useSetupNotes,
} from "./workspace-adapter";
import { formatCount, runUrl, type WorkspaceSummary } from "./workspace-model";

const HANDOFF_SILENT_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
  "FORBIDDEN",
  "WORKSPACE_NOT_OPENED",
] as const;

export function HandoffsView({
  projectId,
  summary,
  dataset,
  canWrite,
  approveId,
  selectedId,
  onSelect,
  onNewRun,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset?: ReturnType<typeof useWorkspaceDataset>;
  canWrite: boolean;
  approveId: string | null;
  selectedId: string | null;
  onSelect: (runId: string) => void;
  onNewRun?: () => void;
}) {
  const base = workspacesUrl(projectId);
  const panel = useStudioPanel();
  const approvals = useHandoffApprovals(projectId);
  const handed = summary.runs.filter((run) => run.handedOff);
  const selectAndInspect = (runId: string) => {
    onSelect(runId);
    if (panel && !panel.open) panel.setOpen(true);
  };
  const pendingCount = handed.filter((run) => (approvals[run.run.id]?.state ?? "pending") === "pending").length;
  const activeRun = summary.runs.find((run) => run.state === "waiting" || run.state === "active");
  const datasetName = dataset?.info?.datasetName ?? null;

  useEffect(() => {
    if (approveId && handed.some((r) => r.run.id === approveId)) {
      onSelect(approveId);
    }
  }, [approveId, handed, onSelect]);

  const activeSelectedId =
    selectedId && handed.some((run) => run.run.id === selectedId) ? selectedId : (handed[0]?.run.id ?? null);

  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      {/* Editorial header (consistent with Run history & Versions) */}
      <section aria-label="Handoffs overview" className="flex flex-col gap-1.5 border-b border-border/70 pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
              <span className="font-sans font-medium uppercase tracking-wider">Research transfer</span>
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
                {handed.length} published
              </Badge>
              {pendingCount > 0 && (
                <Badge
                  variant="outline"
                  className="h-4.5 border-amber-600/30 bg-amber-500/10 px-1.5 font-medium text-[10px] text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
                >
                  {pendingCount} waiting for approval
                </Badge>
              )}
            </div>
            <h2 className="font-heading font-semibold text-2xl text-foreground tracking-tight">Handoffs</h2>
            <p className="text-muted-foreground text-[13px] leading-relaxed">
              Approve or reject published dataset packages directly below. Click any package to inspect its datasheet,
              column blueprint, guardrails, and limitations on the right.
            </p>
          </div>
          {onNewRun && (
            <Button type="button" size="sm" className="mt-1 shrink-0" onClick={onNewRun}>
              <Plus data-icon="inline-start" />
              New run
            </Button>
          )}
        </div>
      </section>

      {handed.length === 0 ? (
        <section
          aria-label="No handoffs yet"
          className="flex flex-col items-center gap-3.5 rounded-xl border border-dashed border-border bg-muted/20 px-6 py-10 text-center"
        >
          <span className={cn("grid size-10 place-items-center rounded-xl border bg-background", dswTone.data)}>
            <Send aria-hidden className="size-4.5" />
          </span>
          <div className="flex max-w-md flex-col gap-1">
            <h3 className="font-semibold text-foreground text-sm">No handoffs published yet</h3>
            <p className="text-muted-foreground text-xs leading-relaxed">
              When a preparation run finishes Step 9 (Handoff), its verified clean package appears here for review and
              downstream transfer.
            </p>
          </div>
          {activeRun && (
            <Button
              asChild
              size="sm"
              variant="outline"
              className={cn(
                "mt-1 h-8 gap-1.5 text-xs",
                activeRun.state === "waiting" &&
                  "border-amber-600/35 bg-amber-500/10 text-amber-900 hover:bg-amber-500/18 dark:border-amber-400/35 dark:text-amber-200",
              )}
            >
              <Link
                href={
                  runUrl(base, activeRun, summary.home.id) +
                  (activeRun.state === "waiting" ? (activeRun.legacy ? "&" : "?") + "decision=1" : "")
                }
              >
                {activeRun.state === "waiting"
                  ? `Continue Run ${activeRun.tag}${activeRun.phase ? ` (${activeRun.phase.title})` : ""}`
                  : `Open Run ${activeRun.tag}`}
                <ArrowRight data-icon="inline-end" className="size-3.5" />
              </Link>
            </Button>
          )}
        </section>
      ) : (
        <section aria-label="Published handoffs" className="overflow-hidden rounded-xl border bg-card">
          <ul className="divide-y">
            {handed.map((run) => {
              const state = approvals[run.run.id]?.state ?? "pending";
              const isSelected = activeSelectedId === run.run.id;
              const StateIcon = state === "approved" ? CheckCircle2 : state === "rejected" ? XCircle : Clock;
              const badgeClass =
                state === "approved"
                  ? "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                  : state === "rejected"
                    ? "border-rose-700/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
                    : "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300";
              const iconClass =
                state === "approved"
                  ? "border-teal-700/25 bg-teal-500/10 text-teal-700 dark:border-teal-400/30 dark:text-teal-300"
                  : state === "rejected"
                    ? "border-rose-700/25 bg-rose-500/10 text-rose-700 dark:border-rose-400/30 dark:text-rose-300"
                    : "border-amber-600/25 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:text-amber-300";
              const pubLabel = outputOf(summary, run.run.id) ?? "Published version";
              return (
                <li
                  key={run.run.id}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition-colors",
                    isSelected ? "bg-muted/45 ring-1 ring-inset ring-foreground/15" : "hover:bg-muted/25",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => selectAndInspect(run.run.id)}
                    aria-pressed={isSelected}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 text-left focus-visible:outline-none"
                  >
                    <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg border", iconClass)}>
                      <Send aria-hidden className="size-4" />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-sm text-foreground">
                        <span className="font-mono">{pubLabel}</span>
                        <ArrowRight aria-hidden className="size-3.5 text-muted-foreground" />
                        <span>Hypothesis &amp; Design</span>
                      </div>
                      <span className="truncate text-muted-foreground text-xs">
                        Run {run.tag} · {run.title}
                        {summary.rows !== null && summary.columns !== null
                          ? ` · ${formatCount(summary.rows)} × ${summary.columns}`
                          : ""}
                      </span>
                    </div>
                  </button>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Badge variant="outline" className={cn("h-6 gap-1.5 px-2 font-medium text-[11px]", badgeClass)}>
                      <StateIcon className="size-3" aria-hidden />
                      {state === "pending" ? "Waiting for approval" : state === "approved" ? "Approved" : "Rejected"}
                    </Badge>
                    {canWrite && state === "pending" && (
                      <>
                        <Button
                          type="button"
                          size="xs"
                          className="h-7 gap-1"
                          onClick={() => {
                            decideHandoff(projectId, run.run.id, "approved");
                            selectAndInspect(run.run.id);
                            toast.success("Handoff approved", {
                              description: `${pubLabel} is cleared for Hypothesis & Design.`,
                            });
                          }}
                        >
                          <CheckCircle2 data-icon="inline-start" className="size-3" />
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="h-7 gap-1 border-rose-500/35 text-rose-700 hover:bg-rose-500/10 hover:text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
                          onClick={() => {
                            decideHandoff(projectId, run.run.id, "rejected");
                            selectAndInspect(run.run.id);
                            toast.success("Handoff rejected", {
                              description: `${pubLabel} stays in this workspace. You can restore it anytime.`,
                            });
                          }}
                        >
                          <XCircle data-icon="inline-start" className="size-3" />
                          Reject
                        </Button>
                      </>
                    )}
                    {canWrite && state === "rejected" && (
                      <>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="h-7 gap-1"
                          onClick={() => {
                            resetHandoffDecision(projectId, run.run.id);
                            selectAndInspect(run.run.id);
                            toast.success("Handoff restored to pending review", {
                              description: `${pubLabel} is ready for approval again.`,
                            });
                          }}
                        >
                          <RotateCcw data-icon="inline-start" className="size-3" />
                          Restore
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          className="h-7 gap-1"
                          onClick={() => {
                            decideHandoff(projectId, run.run.id, "approved");
                            selectAndInspect(run.run.id);
                            toast.success("Handoff approved", {
                              description: `${pubLabel} is cleared for Hypothesis & Design.`,
                            });
                          }}
                        >
                          <CheckCircle2 data-icon="inline-start" className="size-3" />
                          Approve
                        </Button>
                      </>
                    )}
                    {canWrite && state === "approved" && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="h-7 gap-1 text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          resetHandoffDecision(projectId, run.run.id);
                          selectAndInspect(run.run.id);
                          toast.success("Handoff re-opened for review", {
                            description: `${pubLabel} is back to waiting for approval.`,
                          });
                        }}
                      >
                        <RotateCcw data-icon="inline-start" className="size-3" />
                        Restore
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

const HANDOFF_CONDITION_LABELS: Record<string, string> = {
  data_version: "Raw version verified",
  outcome_named: "Outcome column declared",
  verified_clean: "Clean check summary recorded",
  outcome_checked: "Outcome checked after seal",
  outcome_declared_first: "Outcome declared before code",
  leakage_checked: "Leakage check completed",
  phase_exits_met: "Phase exit gates satisfied",
  timing_answered: "Timing rules resolved",
  confirmatory_seal: "Confirmatory holdout sealed",
  seal_before_looks: "Sealed before any looks",
  unit_known: "Observation unit settled",
  seal_fits_time_order: "Time-ordered split respected",
  units_kept_together: "Groups kept intact across split",
};

const HANDOFF_CONSTRAINT_LABELS: Record<string, string> = {
  outcome: "Target outcome",
  forbidden_column: "Post-outcome leakage",
  forbidden_predictor: "Post-outcome leakage",
  split_by_group: "Split by group",
  group_unit: "Group split unit",
  time_order: "Chronological ordering",
  no_shuffle: "No row shuffling",
  sealed_part: "Confirmatory holdout seal",
  identifier: "Record identifier",
};

type HandoffColumnRole = "predictor" | "id" | "time" | "target" | "blocked";

function humanizeHandoffKey(key: string, labels: Record<string, string>): string {
  const hit = labels[key];
  if (hit) return hit;
  const cleaned = key.replaceAll("_", " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : key;
}

function handoffColumnChipClass(role: HandoffColumnRole, active: boolean): string {
  const ring = active ? "ring-2 ring-foreground/40 ring-offset-1 ring-offset-background" : "";
  switch (role) {
    case "predictor":
      return cn(
        "border-teal-700/35 bg-teal-600/12 text-teal-950 hover:bg-teal-600/20 dark:border-teal-400/40 dark:bg-teal-400/15 dark:text-teal-200",
        ring,
      );
    case "id":
      return cn(
        "border-indigo-700/30 bg-indigo-500/10 text-indigo-950 hover:bg-indigo-500/18 dark:border-indigo-400/35 dark:bg-indigo-400/15 dark:text-indigo-200",
        ring,
      );
    case "time":
      return cn(
        "border-sky-600/40 bg-sky-500/12 text-sky-950 hover:bg-sky-500/20 dark:border-sky-400/40 dark:bg-sky-400/15 dark:text-sky-200",
        ring,
      );
    case "target":
      return cn("border-foreground bg-foreground text-background hover:opacity-90", ring);
    case "blocked":
      return cn(
        "ds-stripes-forbidden border-rose-700/45 bg-rose-500/12 text-rose-950 hover:bg-rose-500/20 dark:border-rose-400/50 dark:text-rose-200",
        ring,
      );
  }
}

/** Wide right sidebar for Handoffs: compact Step 9 Datasheet view (Passport, Readiness, Holdout, Column Blueprint, Limitations, Guardrails & Exports). */
export function HandoffDetailAside({
  projectId,
  summary,
  dataset,
  selectedId,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  selectedId: string | null;
}) {
  const inStudio = Boolean(useStudioPanel());
  const base = workspacesUrl(projectId);
  const handed = summary.runs.filter((run) => run.handedOff);
  const selectedRun = handed.find((r) => r.run.id === selectedId) ?? handed[0] ?? null;

  const [checksOpen, setChecksOpen] = useState(false);
  const [selectedColName, setSelectedColName] = useState<string | null>(null);
  const [showAllLimitations, setShowAllLimitations] = useState(false);

  const runWorkspaceId = selectedRun?.run.id ?? summary.home.id;
  const handoffQuery = useDswHandoffQuery(projectId, runWorkspaceId, Boolean(selectedRun));
  const dictionaryQuery = useDswDictionaryQuery(projectId, runWorkspaceId, Boolean(selectedRun));
  const schemaQuery = useWorkspaceSchemaQuery(
    projectId,
    runWorkspaceId,
    dataset.info?.versionId ?? null,
    Boolean(selectedRun && dataset.info?.versionId),
  );
  const workingRevision = useDswWorkingRevisionQuery({
    projectId,
    workspaceId: runWorkspaceId,
    datasetId: dataset.info?.datasetId,
    versionId: dataset.info?.versionId,
    enabled: Boolean(selectedRun),
  });
  const revisionNumber = workingRevision.revisionNumber;
  const activeRunId = workingRevision.runId;

  const previewQuery = useApiQuery(
    [...dswRootKey(projectId, runWorkspaceId), "publish-preview", activeRunId ?? "default", revisionNumber ?? 0],
    async (signal) =>
      (await dswHandoff.getPublishPreview(projectId, runWorkspaceId, revisionNumber ?? 1, signal, activeRunId)).data,
    {
      enabled: Boolean(selectedRun && revisionNumber !== null),
      silentErrorCodes: HANDOFF_SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const counts = useSealCounts(projectId, summary.home.id, summary.sealed ? summary.versionId : null);
  const split = deriveHoldoutSplit(summary.rows, counts, summary.runs);

  const handoffDoc = currentHandoffForVersion(handoffQuery.data, selectedRun?.progress?.clean_version);
  const readiness = selectedRun?.progress?.readiness ?? handoffDoc?.readiness;
  const readinessView = useMemo(() => deriveReadinessView(readiness), [readiness]);
  const allConditions = useMemo(() => readinessView.levels.flatMap((lvl) => lvl.conditions), [readinessView.levels]);
  const metConditions = allConditions.filter((c) => c.holds).length;

  const constraints = selectedRun?.progress?.constraints ?? handoffDoc?.constraints ?? [];
  const { binding, informational } = useMemo(() => partitionConstraints(constraints), [constraints]);
  const outcomeName = handoffDoc?.outcome ?? constraints.find((c) => c.kind === "outcome")?.columns[0] ?? null;

  const forbiddenColumns = useMemo(() => {
    const set = new Set<string>();
    for (const c of constraints) {
      if (c.kind === "forbidden_column" || c.kind === "forbidden_predictor") {
        for (const col of c.columns) set.add(col);
      }
    }
    return Array.from(set);
  }, [constraints]);

  const blueprintColumns = useMemo(() => {
    const schemaCols = (schemaQuery.data?.columns ?? []).map((c) => c.name);
    const dictCols = dictionaryQuery.data?.columns ?? [];
    const dictMap = new Map(dictCols.map((c) => [c.column, c]));
    const names = schemaCols.length > 0 ? schemaCols : dictCols.map((c) => c.column);
    const forbiddenSet = new Set(forbiddenColumns);
    const idCols = new Set<string>();
    const timeCols = new Set<string>();
    for (const c of constraints) {
      if (c.kind === "identifier" || c.kind === "group_unit" || c.kind === "split_by_group") {
        for (const col of c.columns) idCols.add(col);
      }
      if (c.kind === "time_order" || c.kind === "no_shuffle") {
        for (const col of c.columns) timeCols.add(col);
      }
    }
    return names.map((name) => {
      const meaning = dictMap.get(name);
      let role: HandoffColumnRole = "predictor";
      let roleLabel = "Predictor";
      if (name === outcomeName) {
        role = "target";
        roleLabel = "Outcome (Target)";
      } else if (forbiddenSet.has(name)) {
        role = "blocked";
        roleLabel = "Blocked (Leakage)";
      } else if (meaning?.role === "identifier" || meaning?.role === "unit" || idCols.has(name)) {
        role = "id";
        roleLabel = "Identifier / Group";
      } else if (meaning?.role === "time" || timeCols.has(name)) {
        role = "time";
        roleLabel = "Time index";
      }
      const note =
        meaning?.meaning ||
        (role === "target"
          ? "The column to explain or predict"
          : role === "blocked"
            ? "Excluded from predictors to prevent post-outcome leakage"
            : role === "id"
              ? "Row or group identifier used to keep units intact across splits"
              : role === "time"
                ? "Chronological ordering column"
                : "Eligible predictor feature");
      return { name, role, roleLabel, note };
    });
  }, [constraints, dictionaryQuery.data?.columns, forbiddenColumns, outcomeName, schemaQuery.data?.columns]);

  const roleCounts = useMemo(() => {
    let predictors = 0;
    let ids = 0;
    let times = 0;
    let targets = 0;
    let blocked = 0;
    for (const col of blueprintColumns) {
      if (col.role === "predictor") predictors += 1;
      else if (col.role === "id") ids += 1;
      else if (col.role === "time") times += 1;
      else if (col.role === "target") targets += 1;
      else if (col.role === "blocked") blocked += 1;
    }
    return { predictors, ids, times, targets, blocked, allowed: predictors + ids + times };
  }, [blueprintColumns]);

  const combinedLimitations = useMemo(() => {
    const out: { key: string; title: string; tag: string }[] = [];
    const seen = new Set<string>();
    for (const lim of previewQuery.data?.limitations ?? []) {
      const text = (lim.text || lim.code).trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push({ key: `pub:${lim.code}:${text}`, title: text, tag: "Publish" });
    }
    for (const lim of handoffDoc?.verification?.limitations ?? []) {
      const text = (lim.text || lim.kind).trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push({ key: `ver:${lim.kind}:${text}`, title: text, tag: "Limitation" });
    }
    return out;
  }, [handoffDoc?.verification?.limitations, previewQuery.data?.limitations]);

  if (!selectedRun) {
    return <WorkspaceContractAside projectId={projectId} summary={summary} dataset={dataset} />;
  }

  const pubLabel = outputOf(summary, selectedRun.run.id) ?? "Published version";
  const packageHref = `${runUrl(base, selectedRun, summary.home.id)}${selectedRun.legacy ? "&" : "?"}phase=handoff`;
  const datasetName = dataset.info?.filename ?? dataset.info?.datasetName ?? summary.name;
  const cleanNum = handoffDoc?.clean_version?.number ?? null;
  const verification = selectedRun.progress?.verification ?? handoffDoc?.verification;
  const verificationDetail =
    verification?.label?.trim() || selectedRun.progress?.label?.trim() || "Verified clean dataset revision.";
  const totalRows = handoffDoc?.clean_version?.rows ?? summary.rows ?? 0;
  const totalCols = Math.max(1, blueprintColumns.length || handoffDoc?.clean_version?.columns || summary.columns || 1);
  const activeBlueprintCol =
    blueprintColumns.find((c) => c.name === selectedColName) ??
    blueprintColumns.find((c) => c.role === "target") ??
    blueprintColumns[0] ??
    null;
  const visibleLimitations = showAllLimitations ? combinedLimitations : combinedLimitations.slice(0, 4);
  const candidateQuestions = handoffDoc?.candidate_questions ?? [];

  return (
    <StudioAside>
      <div
        className={cn(
          "flex min-h-0 w-full min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4",
          inStudio ? "bg-sidebar xl:w-[34rem] 2xl:w-[38rem]" : "bg-card",
        )}
      >
        {/* 1. Compact Passport Header (mirrors Step 9) */}
        <header className="flex flex-col gap-2.5 border-t-[3px] border-t-foreground/85 border-b border-b-border/80 py-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="font-serif font-semibold text-sm text-foreground">
                  {datasetName}
                  {cleanNum !== null ? ` · Clean v${cleanNum}` : ""}
                </h3>
                <Badge
                  variant="outline"
                  className="h-5 border-teal-700/30 bg-teal-500/10 px-1.5 text-[10.5px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                >
                  {pubLabel}
                </Badge>
                <span className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-foreground/85">
                  <ShieldCheck className="size-3" aria-hidden />
                  {readinessView.label}
                  {allConditions.length > 0 && ` · ${metConditions}/${allConditions.length}`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                <span>
                  {formatCount(totalRows)} × {formatCount(blueprintColumns.length || summary.columns)}
                </span>
                {outcomeName && (
                  <>
                    <span aria-hidden>·</span>
                    <span>
                      outcome <strong className="font-medium text-foreground">{outcomeName}</strong>
                    </span>
                  </>
                )}
              </div>
            </div>

            {revisionNumber !== null && (
              <div className="flex shrink-0 items-center gap-1.5">
                <Button asChild size="xs" variant="outline" className="h-7 bg-background whitespace-nowrap">
                  <a
                    href={dswHandoff.notebookDownloadUrl(projectId, runWorkspaceId, revisionNumber, activeRunId)}
                    download
                  >
                    <FileCode2 data-icon="inline-start" />
                    Notebook
                    <Download data-icon="inline-end" />
                  </a>
                </Button>
                <Button asChild size="xs" variant="outline" className="h-7 bg-background whitespace-nowrap">
                  <a
                    href={dswHandoff.reviewPackDownloadUrl(projectId, runWorkspaceId, revisionNumber, activeRunId)}
                    download
                  >
                    <FileArchive data-icon="inline-start" />
                    Review pack
                    <Download data-icon="inline-end" />
                  </a>
                </Button>
              </div>
            )}
          </div>
        </header>

        {/* 2. Verified Clean Strip + Expandable Readiness Criteria */}
        <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-background/80 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="font-medium text-teal-800 dark:text-teal-300">
                {verification?.clean === false ? "Needs attention" : "Verified clean"}
              </span>
              <span className="truncate text-muted-foreground">{verificationDetail}</span>
            </div>
            {allConditions.length > 0 && (
              <button
                type="button"
                onClick={() => setChecksOpen((prev) => !prev)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-muted-foreground text-[11px] hover:text-foreground"
              >
                {checksOpen ? (
                  <ChevronDown className="size-3.5" aria-hidden />
                ) : (
                  <ChevronRight className="size-3.5" aria-hidden />
                )}
                {metConditions}/{allConditions.length} readiness criteria
              </button>
            )}
          </div>

          {checksOpen && allConditions.length > 0 && (
            <div className="grid grid-cols-1 gap-2 border-border/60 border-t pt-2.5 sm:grid-cols-3">
              {readinessView.levels.map((lvl) => (
                <div key={lvl.level} className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-card p-2.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-[11.5px] text-foreground">{lvl.label}</span>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {lvl.conditions.filter((c) => c.holds).length}/{lvl.conditions.length}
                    </span>
                  </div>
                  <ul className="flex flex-col gap-1">
                    {lvl.conditions.map((cond) => (
                      <li key={cond.name} className="flex items-start gap-1 text-[11px] leading-snug">
                        <span
                          className={
                            cond.holds ? "text-teal-700 dark:text-teal-400" : "text-amber-600 dark:text-amber-400"
                          }
                          aria-hidden
                        >
                          {cond.holds ? "✓" : "○"}
                        </span>
                        <span className={cond.holds ? "text-foreground/90" : "text-muted-foreground"}>
                          {humanizeHandoffKey(cond.name, HANDOFF_CONDITION_LABELS)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 3. Dataset Anatomy Card (Holdout Split + Leakage Guardrails + Column Blueprint) */}
        <section
          aria-label="Dataset anatomy and blueprint"
          className="flex flex-col gap-3.5 rounded-xl border border-border/80 bg-card p-3.5"
        >
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {/* Holdout Split */}
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">Holdout split</span>
                <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums">
                  {split ? `${split.explorePct}% / ${100 - split.explorePct}%` : summary.sealed ? "Sealed" : "Unsealed"}
                </span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary/80" aria-hidden>
                {split ? (
                  <>
                    <div
                      className="h-full bg-sky-600/80 dark:bg-sky-400/80"
                      style={{ width: `${split.explorePct}%` }}
                    />
                    <div
                      className="ds-stripes h-full bg-amber-500/75 dark:bg-amber-400/75"
                      style={{ width: `${100 - split.explorePct}%` }}
                    />
                  </>
                ) : (
                  <div className="h-full w-full bg-sky-600/45" />
                )}
              </div>
              <p className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                {split
                  ? `${formatCount(split.exploration)} exploration · ${formatCount(split.confirmation)} sealed`
                  : "Platform holdout split"}
              </p>
            </div>

            {/* Leakage Guardrails */}
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">Leakage guardrails</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {roleCounts.blocked > 0
                    ? `${roleCounts.blocked} blocked · ${roleCounts.allowed} allowed`
                    : `All ${roleCounts.allowed || totalCols} eligible`}
                </span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary/80" aria-hidden>
                {roleCounts.allowed > 0 && (
                  <div
                    className="h-full bg-teal-700/75 dark:bg-teal-400/75"
                    style={{ width: `${(roleCounts.allowed / totalCols) * 100}%` }}
                  />
                )}
                {roleCounts.targets > 0 && (
                  <div
                    className="h-full bg-foreground/85"
                    style={{ width: `${(roleCounts.targets / totalCols) * 100}%` }}
                  />
                )}
                {roleCounts.blocked > 0 && (
                  <div
                    className="ds-stripes-forbidden h-full bg-rose-600/75 dark:bg-rose-400/75"
                    style={{ width: `${(roleCounts.blocked / totalCols) * 100}%` }}
                  />
                )}
              </div>
              <p className="text-[10.5px] text-muted-foreground">
                {forbiddenColumns.length > 0
                  ? `Blocked: ${forbiddenColumns.join(", ")}`
                  : "No post-outcome leakage columns blocked."}
              </p>
            </div>
          </div>

          {/* Interactive Column Blueprint */}
          {blueprintColumns.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">{blueprintColumns.length}-Column blueprint</span>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-muted-foreground tabular-nums">
                  {roleCounts.predictors > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <span className="size-1.5 rounded-[2px] bg-teal-600/80 dark:bg-teal-400" aria-hidden />
                      {roleCounts.predictors} predictors
                    </span>
                  )}
                  {roleCounts.ids > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <span className="size-1.5 rounded-[2px] bg-indigo-600/80 dark:bg-indigo-400" aria-hidden />
                      {roleCounts.ids} IDs
                    </span>
                  )}
                  {roleCounts.times > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <span className="size-1.5 rounded-[2px] bg-sky-600/80 dark:bg-sky-400" aria-hidden />
                      {roleCounts.times} time
                    </span>
                  )}
                  {roleCounts.targets > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <span className="size-1.5 rounded-[2px] bg-foreground" aria-hidden />
                      {roleCounts.targets} target
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {blueprintColumns.map((col) => {
                  const active = activeBlueprintCol?.name === col.name;
                  return (
                    <button
                      key={col.name}
                      type="button"
                      onMouseEnter={() => setSelectedColName(col.name)}
                      onClick={() => setSelectedColName(col.name)}
                      className={cn(
                        "cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors",
                        handoffColumnChipClass(col.role, active),
                      )}
                    >
                      {col.name}
                    </button>
                  );
                })}
              </div>

              {activeBlueprintCol && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1.5 text-xs">
                  <code className="font-mono font-semibold text-foreground">{activeBlueprintCol.name}</code>
                  <Badge variant="secondary" className="h-4.5 px-1.5 text-[10px]">
                    {activeBlueprintCol.roleLabel}
                  </Badge>
                  <span className="text-muted-foreground">{activeBlueprintCol.note}</span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 4. Recorded Limitations (mirrors Step 9) */}
        {combinedLimitations.length > 0 && (
          <section
            aria-label="Recorded limitations"
            className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground text-xs">
                Recorded limitations ({combinedLimitations.length})
              </span>
              {combinedLimitations.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllLimitations((v) => !v)}
                  className="cursor-pointer text-muted-foreground text-[11px] hover:text-foreground"
                >
                  {showAllLimitations ? "Show less" : `Show all ${combinedLimitations.length}`}
                </button>
              )}
            </div>
            <ul className="divide-y divide-border/60 text-xs">
              {visibleLimitations.map((lim) => (
                <li key={lim.key} className="flex items-start justify-between gap-2.5 py-2 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 items-start gap-2">
                    <span
                      className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400"
                      aria-hidden
                    />
                    <span className="min-w-0 text-foreground/90 leading-relaxed">{lim.title}</span>
                  </div>
                  <Badge
                    variant="outline"
                    className="h-5 shrink-0 border-amber-600/30 bg-amber-500/8 px-1.5 text-[10px] text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
                  >
                    {lim.tag}
                  </Badge>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 5. Downstream Constraints / Guardrails */}
        {[...binding, ...informational].length > 0 && (
          <section
            aria-label="Downstream guardrails"
            className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5"
          >
            <span className="font-semibold text-foreground text-xs">
              Downstream constraints ({binding.length + informational.length})
            </span>
            <ul className="divide-y divide-border/60 text-xs">
              {[...binding, ...informational].slice(0, 6).map((c) => (
                <li
                  key={`${c.kind}:${c.columns.join(",")}:${c.rule}`}
                  className="flex items-start justify-between gap-2 py-2 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Lock className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="font-medium text-foreground">
                        {humanizeHandoffKey(c.kind, HANDOFF_CONSTRAINT_LABELS)}
                      </span>
                      {c.columns.map((col) => (
                        <code
                          key={col}
                          className="rounded bg-muted px-1 py-0.5 font-mono text-[10.5px] text-foreground"
                        >
                          {col}
                        </code>
                      ))}
                    </div>
                    <p className="text-muted-foreground leading-snug">{c.rule}</p>
                  </div>
                  <Badge
                    variant="outline"
                    className={cn(
                      "h-5 shrink-0 px-1.5 text-[10px]",
                      c.binding
                        ? "border-rose-600/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
                        : "border-border bg-secondary/75 text-muted-foreground",
                    )}
                  >
                    {c.binding ? "Binding" : "Note"}
                  </Badge>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 6. Candidate Research Questions (if present) */}
        {candidateQuestions.length > 0 && (
          <section
            aria-label="Candidate research questions"
            className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5"
          >
            <span className="font-semibold text-foreground text-xs">
              Candidate questions ({candidateQuestions.length})
            </span>
            <ul className="flex flex-col gap-1.5 text-xs">
              {candidateQuestions.slice(0, 4).map((q, idx) => (
                <li key={`${q.question}:${idx}`} className="rounded-lg bg-muted/35 px-2.5 py-2 text-foreground/90">
                  {q.question}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 7. Secondary Step 9 Datasheet Link */}
        <div className="mt-auto pt-1">
          <Button asChild size="xs" variant="ghost" className="w-full justify-between text-muted-foreground">
            <Link href={packageHref}>
              <span>Open full Step 9 datasheet</span>
              <ExternalLink data-icon="inline-end" className="size-3" />
            </Link>
          </Button>
        </div>
      </div>
    </StudioAside>
  );
}

function humanizeParamKey(key: string): string {
  const cleaned = key.replaceAll("_", " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : key;
}

function formatParamValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number" || typeof value === "string") return String(value);
  return JSON.stringify(value);
}

function formatBoundPill(bound: ParamsIntegrityBound | undefined): { label: string; title: string } | null {
  if (!bound) return null;
  return bound.side === "min"
    ? { label: `≥ ${bound.limit}`, title: `Minimum allowed: ${bound.limit}` }
    : { label: `≤ ${bound.limit}`, title: `Maximum allowed: ${bound.limit}` };
}

type ParamCategory = "missing" | "sparse" | "zeros" | "text" | "outliers" | "models" | "temporal" | "statistical";
type ThresholdViewKey = ParamCategory | "bounded" | "all";

function categorizeParam(key: string): ParamCategory {
  const low = key.toLowerCase();
  if (/missing|null|empty|na_|nan/.test(low)) return "missing";
  if (/sparse|rare|imbal|minor/.test(low)) return "sparse";
  if (/zero|nonzero|constant|longstring|dup|unique|cardinal/.test(low)) return "zeros";
  if (/text|intake|categor|label|string|format|whitespace/.test(low)) return "text";
  if (/outlier|iqr|zscore|mad|skew|kurt|scale|digit|round|spread|tail|extreme|multivar|quant|bin/.test(low)) {
    return "outliers";
  }
  if (/corr|collin|vif|linear|model|auc|predict|leak|target|outcome|shift|drift|psi|ks|assoc|r2|mutual/.test(low)) {
    return "models";
  }
  if (/date|time|id_|identifier|key|index|order|period|freq|lag|gap|calendar/.test(low)) {
    return "temporal";
  }
  return "statistical";
}

const PARAM_CATEGORIES: readonly { key: ParamCategory; label: string; description: string }[] = [
  {
    key: "missing",
    label: "Missingness",
    description: "Missing shares, co-missing patterns, and MAR/MNAR model bars.",
  },
  {
    key: "sparse",
    label: "Sparse & Rare",
    description: "Thin categorical levels, rare events, and minority class floors.",
  },
  {
    key: "zeros",
    label: "Zeros & Constants",
    description: "Zero inflation, near-constant units, duplicates, and longstrings.",
  },
  {
    key: "text",
    label: "Text & Intake",
    description: "Free-text detection, categorical intake caps, and label checks.",
  },
  {
    key: "outliers",
    label: "Outliers & Scale",
    description: "Tail thresholds, robust spread multipliers, and distribution checks.",
  },
  {
    key: "models",
    label: "Signals & Drift",
    description: "Correlation, collinearity, leakage screens, and distribution shift tests.",
  },
  {
    key: "temporal",
    label: "Time & Identifiers",
    description: "Date continuity, time ordering, and ID uniqueness checks.",
  },
  {
    key: "statistical",
    label: "Holdout & Stats",
    description: "Statistical significance bars, sample floors, and holdout guards.",
  },
];

interface KeyRuleDef {
  field: string;
  label: string;
  unit: string;
  /** Multiply raw backend value for user-friendly display (e.g. 100 converts 0.5 -> 50%). */
  scale?: number;
  describe: (displayValue: string) => { before: string; highlight: string; after: string };
}

const KEY_RULE_DEFS: readonly KeyRuleDef[] = [
  {
    field: "missing_share_max",
    label: "High missingness cutoff",
    unit: "%",
    scale: 100,
    describe: (v) => ({
      before: "Flag a column as severely incomplete when more than ",
      highlight: `${v}%`,
      after: " of its rows are empty.",
    }),
  },
  {
    field: "sparse_level_rows",
    label: "Minimum rows per category",
    unit: "rows",
    describe: (v) => ({
      before: "Warn that a category is too thin to generalize when it appears in fewer than ",
      highlight: `${v} rows`,
      after: ".",
    }),
  },
  {
    field: "rare_event_share",
    label: "Rare class imbalance floor",
    unit: "%",
    scale: 100,
    describe: (v) => ({
      before: "Flag severe class imbalance when a minority outcome makes up less than ",
      highlight: `${v}%`,
      after: " of rows.",
    }),
  },
  {
    field: "missing_shift",
    label: "Distribution shift alert",
    unit: "%",
    scale: 100,
    describe: (v) => ({
      before: "Warn when missingness shifts by more than ",
      highlight: `${v}%`,
      after: " across groups or dataset splits.",
    }),
  },
  {
    field: "missing_model_alpha",
    label: "Systematic missingness significance",
    unit: "α",
    describe: (v) => ({
      before: "Maximum p-value (",
      highlight: `α = ${v}`,
      after: ") when testing whether missing values depend on other columns.",
    }),
  },
  {
    field: "intake_categorical_max_levels",
    label: "Free-text vs. category cutoff",
    unit: "levels",
    describe: (v) => ({
      before: "Treat text columns with more than ",
      highlight: `${v} unique values`,
      after: " as free text instead of categories.",
    }),
  },
];

const KEY_RULE_FIELDS = new Set(KEY_RULE_DEFS.map((r) => r.field));

interface QualityPreset {
  id: "exploratory" | "standard" | "strict";
  name: string;
  badge: string;
  description: string;
  summary: readonly string[];
  reason: string;
  values: Record<string, number>;
}

const QUALITY_PRESETS: readonly QualityPreset[] = [
  {
    id: "exploratory",
    name: "Exploratory",
    badge: "Relaxed",
    description: "For small or early pilot datasets where fewer warnings help you iterate faster.",
    summary: ["Missing > 60%", "Category < 5 rows", "Rare class < 2%"],
    reason: "Apply Exploratory (Relaxed) quality rules preset.",
    values: {
      missing_share_max: 0.6,
      sparse_level_rows: 5,
      rare_event_share: 0.02,
      missing_shift: 0.1,
    },
  },
  {
    id: "standard",
    name: "Standard",
    badge: "Recommended",
    description: "Balanced scientific defaults calibrated for most tabular research studies.",
    summary: ["Missing > 50%", "Category < 10 rows", "Rare class < 5%"],
    reason: "Restore Standard (Recommended) quality rules preset.",
    values: {
      missing_share_max: 0.5,
      sparse_level_rows: 10,
      rare_event_share: 0.05,
      missing_shift: 0.05,
    },
  },
  {
    id: "strict",
    name: "Strict",
    badge: "Publication",
    description: "Tighter sensitivity for clinical, financial, or confirmatory studies.",
    summary: ["Missing > 25%", "Category < 30 rows", "Rare class < 10%"],
    reason: "Apply Strict (Publication) quality rules preset.",
    values: {
      missing_share_max: 0.25,
      sparse_level_rows: 30,
      rare_event_share: 0.1,
      missing_shift: 0.02,
    },
  },
];

const PRESET_REASONS = new Set(QUALITY_PRESETS.map((p) => p.reason));

function formatScaledValue(raw: string, scale = 1): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (scale === 1) return trimmed;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return trimmed;
  return String(Number((n * scale).toPrecision(12)));
}

function ScaledRuleInput({
  id,
  rawValue,
  scale = 1,
  disabled,
  modified,
  onChangeRaw,
}: {
  id: string;
  rawValue: string;
  scale?: number;
  disabled: boolean;
  modified: boolean;
  onChangeRaw: (nextRaw: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const display = editing ?? formatScaledValue(rawValue, scale);

  return (
    <Input
      id={id}
      type="number"
      step="any"
      value={display}
      disabled={disabled}
      onFocus={() => setEditing(formatScaledValue(rawValue, scale))}
      onBlur={() => setEditing(null)}
      onChange={(e) => {
        const text = e.target.value;
        setEditing(text);
        const trimmed = text.trim();
        if (!trimmed) {
          onChangeRaw("");
          return;
        }
        const n = Number(trimmed);
        if (Number.isFinite(n)) {
          onChangeRaw(scale === 1 ? trimmed : String(Number((n / scale).toPrecision(12))));
        }
      }}
      className={cn(
        "h-8 w-20 text-right font-mono text-xs tabular-nums",
        modified && "border-amber-500/60 focus-visible:border-amber-500",
      )}
    />
  );
}

type SettingsTab = "general" | "thresholds" | "agent" | "danger";

/** Workspace Settings matching Project Settings with 1-screen sub-tabs (General | Quality rules | Agent & reviewer | Danger zone). */
export function SettingsView({
  projectId,
  summary,
  dataset,
  canWrite = false,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  canWrite?: boolean;
}) {
  const getDataRunId = useDataRunScope();
  const queryClient = useQueryClient();
  const note = useSetupNotes(projectId)[summary.home.id];
  const setup = setupFor(summary.runs);
  const counts = useSealCounts(projectId, summary.home.id, summary.sealed ? summary.versionId : null);
  const split = deriveHoldoutSplit(summary.rows, counts, summary.runs);
  const targetOutcome = note?.outcome ?? summary.runs.find((r) => r.progress?.outcome)?.progress?.outcome ?? null;
  const datasetName = dataset.info?.datasetName ?? null;
  const paramsWorkspaceId = summary.runs[0]?.run.id ?? summary.home.id;

  const paramsQuery = useDswParamsQuery(projectId, paramsWorkspaceId, summary.checked);
  const configQuery = useWorkspaceConfigQuery(projectId, summary.home.id, true);
  const agentOverrides = (configQuery.data?.settings ?? []).filter(
    (s) => s.set_here && (s.key.startsWith("agent.") || s.key.startsWith("critic.")),
  ).length;
  const serverParams = paramsQuery.data?.params ?? {};
  const paramEntries = Object.entries(serverParams);
  const integrity = paramsQuery.data?.integrity ?? {};
  const changes = paramsQuery.data?.changes ?? [];

  const [tab, setTab] = useState<SettingsTab>("general");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<ThresholdViewKey>("missing");
  const [filter, setFilter] = useState("");
  const [purposeExpanded, setPurposeExpanded] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string | boolean>>({});
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const isFieldModified = (field: string, original: unknown): boolean => {
    if (!(field in drafts)) return false;
    const next = drafts[field];
    if (typeof original === "boolean") return next !== original;
    if (typeof original === "number") {
      const parsed = Number(String(next).trim());
      if (Number.isFinite(parsed)) return Math.abs(parsed - original) > 1e-12;
    }
    return String(next).trim() !== formatParamValue(original);
  };

  const dirtyFields = paramEntries.filter(([field, original]) => isFieldModified(field, original));
  const isDirty = dirtyFields.length > 0;
  const advancedDirtyCount = dirtyFields.filter(([field]) => !KEY_RULE_FIELDS.has(field)).length;
  useUnsavedWarning(isDirty);

  const activeKeyRules = KEY_RULE_DEFS.filter((rule) => rule.field in serverParams);

  const effectiveNumericValue = (field: string): number | null => {
    if (!(field in serverParams)) return null;
    const raw = field in drafts ? drafts[field] : serverParams[field];
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };

  const activePresetId =
    QUALITY_PRESETS.find((preset) => {
      const matchingKeys = Object.entries(preset.values).filter(([k]) => k in serverParams);
      if (matchingKeys.length === 0) return false;
      return matchingKeys.every(([k, expected]) => {
        const cur = effectiveNumericValue(k);
        return cur !== null && Math.abs(cur - expected) < 1e-9;
      });
    })?.id ?? null;

  const applyPreset = (preset: QualityPreset) => {
    if (!canWrite || saving) return;
    setDrafts((current) => {
      const next = { ...current };
      for (const [field, targetVal] of Object.entries(preset.values)) {
        if (!(field in serverParams)) continue;
        const bound = integrity[field];
        let clamped = targetVal;
        if (bound?.side === "min" && clamped < bound.limit) clamped = bound.limit;
        if (bound?.side === "max" && clamped > bound.limit) clamped = bound.limit;
        const orig = serverParams[field];
        if (typeof orig === "number" && Math.abs(clamped - orig) < 1e-12) {
          delete next[field];
        } else {
          next[field] = String(clamped);
        }
      }
      return next;
    });
    if (!reason.trim() || PRESET_REASONS.has(reason.trim())) {
      setReason(preset.reason);
    }
  };

  const groupedParams = new Map<ParamCategory, [string, unknown][]>();
  for (const cat of PARAM_CATEGORIES) groupedParams.set(cat.key, []);
  for (const entry of paramEntries) {
    groupedParams.get(categorizeParam(entry[0]))?.push(entry);
  }
  const boundedEntries = paramEntries.filter(([field]) => Boolean(integrity[field]));
  const nonEmptyCategories = PARAM_CATEGORIES.filter((cat) => (groupedParams.get(cat.key)?.length ?? 0) > 0);
  const effectiveCategory: ThresholdViewKey =
    selectedCategory === "all" || selectedCategory === "bounded"
      ? selectedCategory
      : (groupedParams.get(selectedCategory)?.length ?? 0) > 0
        ? selectedCategory
        : (nonEmptyCategories[0]?.key ?? "all");

  const needle = filter.trim().toLowerCase();
  const visibleEntries = needle
    ? paramEntries.filter(
        ([field]) => field.toLowerCase().includes(needle) || humanizeParamKey(field).toLowerCase().includes(needle),
      )
    : effectiveCategory === "all"
      ? paramEntries
      : effectiveCategory === "bounded"
        ? boundedEntries
        : (groupedParams.get(effectiveCategory) ?? []);

  const activeCategoryMeta = PARAM_CATEGORIES.find((cat) => cat.key === effectiveCategory);
  const paneTitle = needle
    ? "Search results"
    : effectiveCategory === "all"
      ? "All parameters"
      : effectiveCategory === "bounded"
        ? "Bounded parameters"
        : (activeCategoryMeta?.label ?? "Check thresholds");
  const paneDescription = needle
    ? `Matching “${filter.trim()}” across all ${paramEntries.length} thresholds.`
    : effectiveCategory === "all"
      ? "Every check-suite parameter active for this workspace."
      : effectiveCategory === "bounded"
        ? "Parameters with enforced statistical integrity limits."
        : (activeCategoryMeta?.description ?? "");

  const categoryHasDirty = (key: ThresholdViewKey): boolean => {
    const list = key === "all" ? paramEntries : key === "bounded" ? boundedEntries : (groupedParams.get(key) ?? []);
    return list.some(([field, original]) => isFieldModified(field, original));
  };

  const purposeText = (note?.purpose || setup.purpose || "").trim();
  const isLongPurpose = purposeText.length > 180;

  const setDraft = (field: string, value: string | boolean) => {
    setDrafts((current) => ({ ...current, [field]: value }));
  };

  const handleDiscard = () => {
    setDrafts({});
    setReason("");
  };

  const handleSaveAll = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isDirty || saving) return;
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      toast.error("Enter a brief reason before saving threshold changes.");
      return;
    }

    const updates: { field: string; value: unknown }[] = [];
    for (const [field, original] of dirtyFields) {
      const next = drafts[field];
      if (typeof original === "boolean") {
        updates.push({ field, value: Boolean(next) });
        continue;
      }
      const rawVal = String(next ?? "").trim();
      if (!rawVal) {
        toast.error(`${humanizeParamKey(field)} cannot be empty.`);
        return;
      }
      if (typeof original === "number") {
        const n = Number(rawVal);
        if (!Number.isFinite(n)) {
          toast.error(`${humanizeParamKey(field)} must be a valid number.`);
          return;
        }
        const bound = integrity[field];
        if (bound?.side === "min" && n < bound.limit) {
          toast.error(`${humanizeParamKey(field)} must be at least ${bound.limit}.`);
          return;
        }
        if (bound?.side === "max" && n > bound.limit) {
          toast.error(`${humanizeParamKey(field)} must be at most ${bound.limit}.`);
          return;
        }
        updates.push({ field, value: n });
      } else {
        updates.push({ field, value: rawVal });
      }
    }

    setSaving(true);
    let totalStale = 0;
    try {
      for (const item of updates) {
        const res = await dswStepsParamsVersions.changeParam(
          projectId,
          paramsWorkspaceId,
          {
            field: item.field,
            value: item.value,
            reason: trimmedReason,
          },
          getDataRunId(projectId, paramsWorkspaceId),
        );
        totalStale += res.data.stale;
      }
      toast.success("Settings saved", {
        description:
          totalStale > 0
            ? `${updates.length} ${updates.length === 1 ? "threshold" : "thresholds"} updated · ${totalStale} computed objects marked stale.`
            : `${updates.length} ${updates.length === 1 ? "threshold" : "thresholds"} updated.`,
      });
      setDrafts({});
      setReason("");
      await invalidateDswWorkspace(queryClient, projectId, paramsWorkspaceId);
    } catch (error) {
      if (isDataRunMismatch(error)) return;
      toast.error(error instanceof ApiError && error.message ? error.message : "Could not save threshold settings.");
    } finally {
      setSaving(false);
    }
  };

  const navItems: readonly {
    id: SettingsTab;
    label: string;
    group: "workspace" | "danger";
    count?: number;
    dirty?: boolean;
  }[] = [
    { id: "general", label: "General", group: "workspace" },
    {
      id: "thresholds",
      label: "Quality rules",
      group: "workspace",
      count: changes.length > 0 ? changes.length : undefined,
      dirty: isDirty,
    },
    {
      id: "agent",
      label: "Agent & reviewer",
      group: "workspace",
      count: agentOverrides > 0 ? agentOverrides : undefined,
    },
    { id: "danger", label: "Danger zone", group: "danger" },
  ];

  const activeTitle = navItems.find((item) => item.id === tab)?.label ?? "Settings";
  const readOnlyBadge = !canWrite ? (
    <Badge variant="outline" className="gap-1 text-muted-foreground text-xs">
      <Lock className="size-3" aria-hidden />
      Read-only
    </Badge>
  ) : undefined;

  const renderNavItem = (item: (typeof navItems)[number]) => {
    const active = tab === item.id;
    const danger = item.group === "danger";
    return (
      <button
        key={item.id}
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={() => setTab(item.id)}
        className={cn(
          "flex h-8 w-full shrink-0 cursor-pointer items-center justify-between gap-2 whitespace-nowrap rounded-md px-2.5 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          active && "bg-sidebar-accent font-medium",
          !active && "hover:bg-sidebar-accent/60",
          danger && "text-destructive",
          !danger && active && "text-sidebar-accent-foreground",
          !danger && !active && "text-muted-foreground hover:text-foreground",
        )}
      >
        <span className="truncate">{item.label}</span>
        {(item.count !== undefined || item.dirty) && (
          <span className="flex shrink-0 items-center gap-1.5">
            {item.count !== undefined && (
              <span className="rounded bg-secondary px-1.5 py-px font-mono text-[10px] text-muted-foreground tabular-nums">
                {item.count}
              </span>
            )}
            {item.dirty && (
              <>
                <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                <span className="sr-only">Unsaved changes</span>
              </>
            )}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="grid w-full gap-6 pb-8 lg:grid-cols-[12.5rem_minmax(0,1fr)] lg:gap-10">
      <nav aria-label="Workspace settings" className="min-w-0">
        <ul className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:hidden">
          {navItems.map((item) => (
            <li key={item.id} className="shrink-0">
              {renderNavItem(item)}
            </li>
          ))}
        </ul>

        <div className="sticky top-6 hidden flex-col gap-5 lg:flex">
          <div className="flex flex-col gap-0.5">
            <p className="px-2.5 pb-1 font-semibold text-foreground text-xs uppercase tracking-wide">Workspace</p>
            <ul className="flex flex-col gap-0.5">
              {navItems
                .filter((item) => item.group === "workspace")
                .map((item) => (
                  <li key={item.id}>{renderNavItem(item)}</li>
                ))}
            </ul>
          </div>

          <div className="flex flex-col gap-0.5 border-t pt-5">
            <ul className="flex flex-col gap-0.5">
              {navItems
                .filter((item) => item.group === "danger")
                .map((item) => (
                  <li key={item.id}>{renderNavItem(item)}</li>
                ))}
            </ul>
          </div>
        </div>
      </nav>

      <div
        key={tab}
        className="@container/settings fade-in-0 flex min-w-0 animate-in flex-col gap-5 duration-200 motion-reduce:animate-none"
      >
        <SettingsHeading title={activeTitle} action={readOnlyBadge} />

        {/* TAB 1: General (1-screen, zero scroll) */}
        {tab === "general" && (
          <SettingsGroup>
            <SettingsRow label="Workspace" hint="Display name for this workspace.">
              <div className="flex flex-wrap items-center gap-2 sm:pt-0.5">
                <span className="font-medium text-sm">{summary.name}</span>
              </div>
            </SettingsRow>
            <SettingsRow label="Dataset" hint="Source table locked for every run in this workspace.">
              <div className="flex flex-wrap items-center gap-2 sm:pt-1">
                <span className="font-medium text-sm">{datasetName ?? "—"}</span>
                {summary.versionChip && (
                  <Badge variant="secondary" className="h-5 font-mono text-[11px]">
                    {summary.versionChip}
                  </Badge>
                )}
                {summary.rows !== null && summary.columns !== null && (
                  <span className="font-mono text-muted-foreground text-xs tabular-nums">
                    {formatCount(summary.rows)} × {summary.columns}
                  </span>
                )}
              </div>
            </SettingsRow>
            <SettingsRow label="Research objective" hint="Guides automated checks and cleaning proposals.">
              <div className="flex flex-col items-start gap-1 sm:pt-1">
                <p
                  className={cn(
                    "text-muted-foreground text-sm leading-relaxed",
                    !purposeExpanded && isLongPurpose && "line-clamp-2",
                  )}
                >
                  {purposeText || "Not recorded"}
                </p>
                {isLongPurpose && (
                  <button
                    type="button"
                    onClick={() => setPurposeExpanded((v) => !v)}
                    className="cursor-pointer font-medium text-teal-800 text-xs hover:underline dark:text-teal-300"
                  >
                    {purposeExpanded ? "Show less" : "Read full objective"}
                  </button>
                )}
              </div>
            </SettingsRow>
            <SettingsRow label="Outcome & seal" hint="Declared target and protected confirmation split.">
              <div className="flex flex-wrap items-center gap-2 sm:pt-1">
                {targetOutcome && (
                  <Badge
                    variant="outline"
                    className="border-teal-700/30 bg-teal-500/10 font-mono text-teal-800 text-xs dark:border-teal-400/35 dark:text-teal-300"
                  >
                    target: {targetOutcome}
                  </Badge>
                )}
                <Badge
                  variant="outline"
                  className={cn(
                    "gap-1 text-xs",
                    summary.sealed
                      ? "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                      : "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
                  )}
                >
                  <Lock className="size-3" aria-hidden />
                  {summary.inheritedFrom
                    ? `Inherited from ${summary.inheritedFrom}`
                    : summary.sealed
                      ? split?.method
                        ? `Sealed (${split.method})`
                        : (note?.method ?? "Sealed")
                      : "Not sealed"}
                </Badge>
                {split && (
                  <span className="font-mono text-muted-foreground text-xs tabular-nums">
                    {formatCount(split.confirmation)} rows protected ({100 - split.explorePct}%)
                  </span>
                )}
              </div>
            </SettingsRow>
          </SettingsGroup>
        )}

        {/* TAB 2: Quality rules (Presets + Plain-English Key Rules + Collapsible Advanced Master-Detail) */}
        {tab === "thresholds" && (
          <form id="dsw-params-form" onSubmit={(e) => void handleSaveAll(e)} noValidate className="flex flex-col gap-5">
            <fieldset disabled={!canWrite || saving} className="flex min-w-0 flex-col gap-5">
              {paramsQuery.isPending ? (
                <div className="flex flex-col gap-4">
                  <div className="grid gap-3 md:grid-cols-3">
                    <Skeleton className="h-28 w-full rounded-xl" />
                    <Skeleton className="h-28 w-full rounded-xl" />
                    <Skeleton className="h-28 w-full rounded-xl" />
                  </div>
                  <Skeleton className="h-64 w-full rounded-xl" />
                </div>
              ) : paramEntries.length === 0 ? (
                <div className="rounded-xl border border-dashed bg-muted/20 px-5 py-8 text-center text-muted-foreground text-sm">
                  Quality rules appear once initial checks have run on this dataset.
                </div>
              ) : (
                <>
                  {/* Tier 1: Strictness Presets */}
                  <section aria-label="Check sensitivity profile" className="flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-foreground text-sm">Check sensitivity</h3>
                        <p className="text-muted-foreground text-xs">
                          Choose how strictly automated checks flag issues during Survey &amp; Diagnose. Most studies
                          keep Standard.
                        </p>
                      </div>
                      {activePresetId === null && (
                        <Badge
                          variant="outline"
                          className="border-amber-600/30 bg-amber-500/10 font-medium text-[11px] text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
                        >
                          Custom rules
                        </Badge>
                      )}
                    </div>

                    <div className="grid gap-2.5 md:grid-cols-3">
                      {QUALITY_PRESETS.map((preset) => {
                        const selected = activePresetId === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            aria-pressed={selected}
                            disabled={!canWrite || saving}
                            onClick={() => applyPreset(preset)}
                            className={cn(
                              "flex cursor-pointer flex-col gap-2 rounded-xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-70",
                              selected
                                ? "border-teal-700/50 bg-teal-500/[0.06] ring-1 ring-teal-700/20 dark:border-teal-400/50 dark:bg-teal-400/[0.08]"
                                : "border-border bg-card hover:border-foreground/25 hover:bg-muted/20",
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-foreground text-sm">{preset.name}</span>
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 font-medium text-[10.5px]",
                                  selected
                                    ? "bg-teal-700/15 text-teal-800 dark:bg-teal-400/20 dark:text-teal-200"
                                    : "bg-secondary text-muted-foreground",
                                )}
                              >
                                {selected ? "Active" : preset.badge}
                              </span>
                            </div>
                            <p className="text-muted-foreground text-xs leading-relaxed">{preset.description}</p>
                            <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1 border-t border-dashed border-border/70 pt-2 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                              {preset.summary.map((line) => (
                                <span key={line}>{line}</span>
                              ))}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* Tier 2: Plain-English Key Rules */}
                  {activeKeyRules.length > 0 && (
                    <section aria-label="Core quality rules" className="flex flex-col gap-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-semibold text-foreground text-sm">Core rules</h3>
                        <span className="text-muted-foreground text-xs">
                          Fine-tune individual cutoffs · Changes require a brief audit reason.
                        </span>
                      </div>
                      <div className="divide-y overflow-hidden rounded-xl border bg-card">
                        {activeKeyRules.map((rule) => {
                          const original = serverParams[rule.field];
                          const rawValue =
                            rule.field in drafts ? String(drafts[rule.field]) : formatParamValue(original);
                          const displayVal = formatScaledValue(rawValue, rule.scale) || "—";
                          const copy = rule.describe(displayVal);
                          const bound = formatBoundPill(integrity[rule.field]);
                          const modified = isFieldModified(rule.field, original);
                          const inputId = `dsw-key-${rule.field}`;

                          return (
                            <div
                              key={rule.field}
                              className={cn(
                                "flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 transition-colors sm:flex-nowrap",
                                modified && "bg-amber-500/[0.05]",
                              )}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <label htmlFor={inputId} className="font-medium text-foreground text-[13px]">
                                    {rule.label}
                                  </label>
                                  {bound && (
                                    <span
                                      title={bound.title}
                                      className="inline-flex items-center gap-1 rounded border border-indigo-700/25 bg-indigo-500/10 px-1.5 py-px font-mono text-[10.5px] text-indigo-800 tabular-nums dark:border-indigo-400/30 dark:text-indigo-300"
                                    >
                                      <Lock className="size-2.5" aria-hidden />
                                      {bound.label}
                                    </span>
                                  )}
                                  {modified && (
                                    <span className="inline-flex items-center gap-1 font-medium text-[10.5px] text-amber-700 dark:text-amber-300">
                                      <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                                      Edited
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">
                                  {copy.before}
                                  <span className="font-medium text-foreground">{copy.highlight}</span>
                                  {copy.after}
                                </p>
                              </div>

                              <div className="flex shrink-0 items-center gap-2">
                                <ScaledRuleInput
                                  id={inputId}
                                  rawValue={rawValue}
                                  scale={rule.scale}
                                  disabled={!canWrite || saving}
                                  modified={modified}
                                  onChangeRaw={(nextRaw) => setDraft(rule.field, nextRaw)}
                                />
                                <span className="w-10 font-mono text-muted-foreground text-xs">{rule.unit}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* Tier 3: Collapsible Advanced Engine Parameters (151) */}
                  <section
                    aria-label="Advanced engine parameters"
                    className="overflow-hidden rounded-xl border bg-card"
                  >
                    <button
                      type="button"
                      aria-expanded={advancedOpen}
                      onClick={() => setAdvancedOpen((v) => !v)}
                      className="flex w-full cursor-pointer items-center justify-between gap-4 bg-muted/20 px-4 py-3 text-left transition-colors hover:bg-muted/35"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground text-sm">
                            Advanced engine parameters ({paramEntries.length})
                          </span>
                          {boundedEntries.length > 0 && (
                            <span className="rounded bg-indigo-500/10 px-1.5 py-px font-mono text-[10.5px] text-indigo-800 dark:text-indigo-300">
                              {boundedEntries.length} locked
                            </span>
                          )}
                          {advancedDirtyCount > 0 && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-px font-medium text-[10.5px] text-amber-800 dark:text-amber-300">
                              {advancedDirtyCount} edited
                            </span>
                          )}
                        </div>
                        <p className="text-muted-foreground text-xs">
                          Internal statistical thresholds for methodologists &amp; audit reproduction.
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md border bg-background px-2.5 py-1 font-medium text-foreground text-xs">
                        {advancedOpen ? "Hide" : "Customize"}
                        <ChevronDown
                          className={cn("size-3.5 transition-transform", advancedOpen && "rotate-180")}
                          aria-hidden
                        />
                      </span>
                    </button>

                    {advancedOpen && (
                      <div className="flex flex-col border-t">
                        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b bg-muted/10 px-4 py-2.5">
                          <div className="relative min-w-52 flex-1 sm:max-w-sm">
                            <Search
                              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                              aria-hidden
                            />
                            <Input
                              type="search"
                              value={filter}
                              onChange={(e) => setFilter(e.target.value)}
                              placeholder={`Search all ${paramEntries.length} parameters…`}
                              aria-label="Search advanced engine parameters"
                              className="h-8 bg-background pl-8 text-xs"
                            />
                          </div>
                          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                            {boundedEntries.length} integrity-bounded · {paramEntries.length} total
                          </span>
                        </div>

                        <div className="grid md:grid-cols-[13.5rem_minmax(0,1fr)]">
                          {/* Left category rail (horizontal strip on small screens, vertical rail on md+) */}
                          <nav
                            aria-label="Threshold categories"
                            className="flex flex-row gap-1 overflow-x-auto border-b bg-muted/25 p-2 md:flex-col md:overflow-x-visible md:border-r md:border-b-0"
                          >
                            {nonEmptyCategories.map((cat) => {
                              const count = groupedParams.get(cat.key)?.length ?? 0;
                              const active = !needle && effectiveCategory === cat.key;
                              const dirty = categoryHasDirty(cat.key);
                              return (
                                <button
                                  key={cat.key}
                                  type="button"
                                  aria-current={active ? "true" : undefined}
                                  onClick={() => {
                                    setSelectedCategory(cat.key);
                                    if (filter) setFilter("");
                                  }}
                                  className={cn(
                                    "flex shrink-0 cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors",
                                    active
                                      ? "border-border/80 bg-background font-medium text-foreground shadow-2xs"
                                      : "border-transparent text-muted-foreground hover:bg-background/60 hover:text-foreground",
                                  )}
                                >
                                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                                    <span>{cat.label}</span>
                                    {dirty && <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />}
                                  </span>
                                  <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                    {count}
                                  </span>
                                </button>
                              );
                            })}

                            <div className="hidden border-t border-border/70 md:my-1.5 md:block" aria-hidden />

                            {boundedEntries.length > 0 && (
                              <button
                                type="button"
                                aria-current={!needle && effectiveCategory === "bounded" ? "true" : undefined}
                                onClick={() => {
                                  setSelectedCategory("bounded");
                                  if (filter) setFilter("");
                                }}
                                className={cn(
                                  "flex shrink-0 cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors",
                                  !needle && effectiveCategory === "bounded"
                                    ? "border-border/80 bg-background font-medium text-foreground shadow-2xs"
                                    : "border-transparent text-muted-foreground hover:bg-background/60 hover:text-foreground",
                                )}
                              >
                                <span className="flex items-center gap-1.5 whitespace-nowrap">
                                  <span>Bounded only</span>
                                  {categoryHasDirty("bounded") && (
                                    <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                                  )}
                                </span>
                                <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                  {boundedEntries.length}
                                </span>
                              </button>
                            )}

                            <button
                              type="button"
                              aria-current={!needle && effectiveCategory === "all" ? "true" : undefined}
                              onClick={() => {
                                setSelectedCategory("all");
                                if (filter) setFilter("");
                              }}
                              className={cn(
                                "flex shrink-0 cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors",
                                !needle && effectiveCategory === "all"
                                  ? "border-border/80 bg-background font-medium text-foreground shadow-2xs"
                                  : "border-transparent text-muted-foreground hover:bg-background/60 hover:text-foreground",
                              )}
                            >
                              <span className="flex items-center gap-1.5 whitespace-nowrap">
                                <span>All parameters</span>
                                {isDirty && <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />}
                              </span>
                              <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                {paramEntries.length}
                              </span>
                            </button>
                          </nav>

                          {/* Right detail pane with flat hairline table */}
                          <div className="flex min-w-0 flex-col">
                            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b bg-muted/10 px-4 py-3">
                              <div className="min-w-0">
                                <h4 className="font-semibold text-foreground text-sm">{paneTitle}</h4>
                                {paneDescription && <p className="text-muted-foreground text-xs">{paneDescription}</p>}
                              </div>
                              <div className="flex items-center gap-2">
                                {needle && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    className="h-6 px-2 text-xs"
                                    onClick={() => setFilter("")}
                                  >
                                    Clear
                                  </Button>
                                )}
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {visibleEntries.length} {visibleEntries.length === 1 ? "threshold" : "thresholds"}
                                </span>
                              </div>
                            </div>

                            {visibleEntries.length === 0 ? (
                              <div className="px-5 py-10 text-center text-muted-foreground text-xs">
                                No thresholds match “{filter}”.
                              </div>
                            ) : (
                              <div className="max-h-[30rem] overflow-auto">
                                <table className="w-full border-collapse text-left">
                                  <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur-xs">
                                    <tr className="border-b font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
                                      <th scope="col" className="px-4 py-2 font-medium">
                                        Threshold
                                      </th>
                                      <th scope="col" className="w-24 whitespace-nowrap px-3 py-2 font-medium">
                                        Bound
                                      </th>
                                      <th
                                        scope="col"
                                        className="w-28 whitespace-nowrap px-4 py-2 text-right font-medium"
                                      >
                                        Value
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border/70">
                                    {visibleEntries.map(([field, original]) => {
                                      const bound = formatBoundPill(integrity[field]);
                                      const inputId = `dsw-param-${field}`;
                                      const modified = isFieldModified(field, original);

                                      return (
                                        <tr
                                          key={field}
                                          className={cn(
                                            "transition-colors hover:bg-muted/25",
                                            modified && "bg-amber-500/[0.06] hover:bg-amber-500/[0.08]",
                                          )}
                                        >
                                          <td className="px-4 py-2.5 align-middle">
                                            <label
                                              htmlFor={inputId}
                                              className="flex items-center gap-1.5 font-medium text-foreground text-[13px] leading-snug"
                                            >
                                              <span className="truncate">{humanizeParamKey(field)}</span>
                                              {modified && (
                                                <>
                                                  <span
                                                    className="size-1.5 shrink-0 rounded-full bg-amber-500"
                                                    aria-hidden
                                                  />
                                                  <span className="sr-only">Modified</span>
                                                </>
                                              )}
                                            </label>
                                            <span className="block truncate font-mono text-[11px] text-muted-foreground">
                                              {field}
                                            </span>
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-2.5 align-middle">
                                            {bound ? (
                                              <span
                                                title={bound.title}
                                                className="inline-flex items-center rounded border border-indigo-700/25 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[11px] text-indigo-800 tabular-nums dark:border-indigo-400/30 dark:text-indigo-300"
                                              >
                                                {bound.label}
                                              </span>
                                            ) : (
                                              <span className="font-mono text-muted-foreground/50 text-xs">—</span>
                                            )}
                                          </td>
                                          <td className="whitespace-nowrap px-4 py-2.5 text-right align-middle">
                                            {typeof original === "boolean" ? (
                                              <div className="inline-flex items-center justify-end">
                                                <Switch
                                                  id={inputId}
                                                  checked={field in drafts ? Boolean(drafts[field]) : original}
                                                  disabled={!canWrite || saving}
                                                  onCheckedChange={(v) => setDraft(field, v)}
                                                />
                                              </div>
                                            ) : (
                                              <Input
                                                id={inputId}
                                                type={typeof original === "number" ? "number" : "text"}
                                                step={typeof original === "number" ? "any" : undefined}
                                                value={
                                                  field in drafts ? String(drafts[field]) : formatParamValue(original)
                                                }
                                                disabled={!canWrite || saving}
                                                onChange={(e) => setDraft(field, e.target.value)}
                                                className={cn(
                                                  "ml-auto h-7 w-24 text-right font-mono text-xs tabular-nums",
                                                  modified && "border-amber-500/60 focus-visible:border-amber-500",
                                                )}
                                              />
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </section>
                </>
              )}
            </fieldset>

            {changes.length > 0 && (
              <SettingsGroup title={`Change history (${changes.length})`}>
                {changes.map((item) => (
                  <SettingsRow
                    key={item.id}
                    label={`#${item.number} · ${humanizeParamKey(item.field)}`}
                    hint={`By ${item.by}`}
                  >
                    <div className="flex flex-col gap-1 sm:pt-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
                        <span className="rounded bg-secondary px-1.5 py-px text-muted-foreground line-through">
                          {formatParamValue(item.old)}
                        </span>
                        <span className="text-muted-foreground">→</span>
                        <span className="rounded border border-teal-700/25 bg-teal-500/10 px-1.5 py-px text-teal-800 dark:text-teal-300">
                          {formatParamValue(item.new)}
                        </span>
                      </div>
                      <p className="text-muted-foreground text-xs">“{item.reason}”</p>
                    </div>
                  </SettingsRow>
                ))}
              </SettingsGroup>
            )}

            {/* Sticky bottom SaveBar */}
            {isDirty && (
              <div className="fade-in-0 slide-in-from-bottom-2 sticky bottom-4 z-10 flex animate-in flex-wrap items-center gap-3 rounded-xl border bg-popover p-2.5 shadow-lg duration-200 motion-reduce:animate-none sm:pl-4">
                <p className="shrink-0 font-medium text-sm">
                  {dirtyFields.length} unsaved {dirtyFields.length === 1 ? "change" : "changes"}
                </p>
                <Input
                  aria-label="Reason for threshold change"
                  value={reason}
                  disabled={saving}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Reason for change (required)…"
                  className="h-8 min-w-48 flex-1 bg-background text-xs"
                />
                <div className="ml-auto flex items-center gap-1.5">
                  <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={handleDiscard}>
                    Discard
                  </Button>
                  <Button type="submit" size="sm" disabled={saving || !reason.trim()}>
                    {saving ? "Saving…" : "Save changes"}
                  </Button>
                </div>
              </div>
            )}
          </form>
        )}

        {/* TAB 3: Agent & reviewer */}
        {tab === "agent" && (
          <WorkspaceConfigSettings
            projectId={projectId}
            workspaceId={summary.home.id}
            section="agent"
            canWrite={canWrite}
          />
        )}

        {/* TAB 4: Danger zone */}
        {tab === "danger" && (
          <SettingsGroup className="border-destructive/30">
            <SettingsRow
              inline
              label="Archive workspace"
              hint="Runs and dataset versions stay readable, while no new runs can start. Archiving is not available yet."
            >
              <Button type="button" variant="outline" size="sm" disabled>
                Archive
              </Button>
            </SettingsRow>
          </SettingsGroup>
        )}
      </div>
    </div>
  );
}
