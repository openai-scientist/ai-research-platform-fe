"use client";

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { useQuery, useQueryClient } from "@tanstack/react-query";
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

import { GlossaryTerm } from "@/components/glossary-term";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApiQuery } from "@/hooks/use-api";
import { isDataRunMismatch, useDataRunScope } from "@/hooks/use-data-run-scope";
import { useWorkspaceSchemaQuery } from "@/hooks/use-data-studio";
import {
  dswRootKey,
  invalidateDswWorkspace,
  useDswDictionaryQuery,
  useDswHandoffQuery,
  useDswParamsQuery,
  useDswProgressQuery,
  useDswWorkingRevisionQuery,
} from "@/hooks/use-dsw-workflow";
import { useWorkspaceConfigQuery } from "@/hooks/use-workspace-configuration";
import { dswHandoff, dswStepsParamsVersions, type ParamsIntegrityBound } from "@/lib/api/services/dsw";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { workspacesUrl, workspaceUrl } from "@/lib/projects/project-url";
import { ApiError } from "@/types/api";

import { SettingsGroup, SettingsHeading, SettingsRow, useUnsavedWarning } from "../../../_components/settings-panel";
import { DecisionSummary } from "../decision-summary";
import { WorkspaceConfigSettings } from "../workspace-config-settings";
import { publishedDatasetOf, publishedSplitOf, publishedVersionOf } from "./card-schema";
import { dataBrief } from "./handoff-brief";
import { focusTargetId, HANDOFF_STATE, HANDOFF_TONE_CLASS, handoffLabel, linkForTarget, runLink } from "./handoff-link";
import { handoffVerb } from "./handoff-next";
import { HandoffActionBar, HandoffPanel } from "./handoff-panel";
import { LoadingHandoffDialog } from "./loading-handoff-dialog";
import { currentHandoffForVersion, deriveReadinessView } from "./readiness-model";
import { setupFor } from "./run-adapter";
import { deriveHoldoutSplit, outputOf } from "./run-history-view";
import { readinessGap } from "./sheet/readiness-names";
import { SplitBasis } from "./split-basis";
import { dswTone } from "./studio-tone";
import { useHandoffTargets, useHandoffViewer, useProjectLinks } from "./use-handoffs";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { viewLimitations } from "./workflow/phase-7-verify/verify-model";
import { partitionConstraints } from "./workflow/phase-8-handoff/handoff-helpers";
import { useSealCounts, useSetupNotes } from "./workspace-adapter";
import { formatCount, runUrl, type WorkspaceSummary } from "./workspace-model";

const HANDOFF_SILENT_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
  "FORBIDDEN",
  "WORKSPACE_NOT_OPENED",
  "RUN_ID_REQUIRED",
  "RUN_MISMATCH",
] as const;

interface DswHandoffEntry {
  id: string;
  workspaceId: string;
  runId: string | null;
  tag: string;
  title: string;
  pubLabel: string;
  datasetName: string | null;
  datasetId: string | null;
  versionId: string | null;
  /** The version the run published, whose columns the review lists. */
  publishedVersionId: string | null;
  rows: number | null;
  columns: number | null;
  readinessLabel: string;
  packageHref: string;
  legacyRun: WorkspaceSummary["runs"][number] | null;
}

function hasDataHandoffProduct(run: StageRun): boolean {
  const products = (run.outputs as { products?: unknown } | null | undefined)?.products;
  if (!Array.isArray(products)) return false;
  return products.some((item) => {
    if (!item || typeof item !== "object") return false;
    const kind = String((item as Record<string, unknown>).kind ?? "").toLowerCase();
    return kind.includes("handoff") || kind.includes("dataset");
  });
}

const tagOf = (number: number) => `#${String(number).padStart(3, "0")}`;
const sentenceStart = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The readiness as a sentence: "Ready for exploration" rather than "READY — EXPLORATION". */
function readinessSentence(status: string, label: string): string {
  if (status === "exploration" || status === "analysis" || status === "confirmation") return `Ready for ${status}`;
  return label;
}

/** The verification line in plain words: "Not clean v2: not met rerun (why); changed: …" reads
 * "Not met yet: why". */
export function plainVerification(text: string): string {
  const body = text
    .replace(/^(?:not clean|checks still open on) v\d+:\s*/i, "")
    .split(/;\s*changed:/i)[0]
    .trim();
  const unmet = body.match(/^not met [\w-]+ \((.+)\)$/i);
  if (unmet) return `Not met yet: ${unmet[1].charAt(0).toUpperCase()}${unmet[1].slice(1)}.`;
  return body.charAt(0).toUpperCase() + body.slice(1);
}

function buildDswHandoffEntries(
  projectId: string,
  summary: WorkspaceSummary,
  stageRunsList?: readonly StageRun[],
): DswHandoffEntry[] {
  const base = workspacesUrl(projectRefOf(projectId));
  const out: DswHandoffEntry[] = [];
  const seen = new Set<string>();
  // The stage's run and the workspace summary's run are the same run under two ids: one row per
  // run number.
  const seenTags = new Set<string>();

  for (const run of stageRunsList ?? []) {
    if (run.status !== "completed" && !hasDataHandoffProduct(run)) continue;
    if (seen.has(run.id)) continue;
    seen.add(run.id);
    seenTags.add(tagOf(run.number));
    const primary = (run.datasets ?? []).find((d) => d.role === "primary") ?? run.datasets?.[0] ?? null;
    const datasetName = primary?.dataset_name ?? null;
    const pubLabel = datasetName
      ? `${datasetName}${primary?.number != null ? ` v${primary.number}` : ""}`
      : run.title || `Published #${String(run.number).padStart(3, "0")}`;
    out.push({
      id: run.id,
      workspaceId: run.workspace_id,
      runId: run.id,
      tag: tagOf(run.number),
      title: run.title || `Run #${String(run.number).padStart(3, "0")}`,
      pubLabel,
      datasetName,
      datasetId: primary?.dataset_id ?? null,
      versionId: primary?.version_id ?? null,
      publishedVersionId: publishedVersionOf(run),
      // what is handed on is the version the run published, not the one it opened
      rows: publishedDatasetOf(run)?.rows ?? primary?.rows ?? null,
      columns: null,
      readinessLabel: "Published",
      packageHref: `${workspaceUrl(projectRefOf(projectId), run.workspace_id)}?runId=${encodeURIComponent(run.id)}&phase=handoff`,
      legacyRun: null,
    });
  }

  for (const run of summary.runs) {
    if (!run.handedOff || seen.has(run.run.id) || seenTags.has(run.tag)) continue;
    seen.add(run.run.id);
    const pubLabel = outputOf(summary, run.run.id) ?? "Published version";
    out.push({
      id: run.run.id,
      workspaceId: run.run.id,
      runId: null,
      tag: run.tag,
      title: run.title,
      pubLabel,
      datasetName: null,
      datasetId: null,
      versionId: summary.versionId,
      publishedVersionId: null,
      rows: summary.rows,
      columns: summary.columns,
      readinessLabel: run.progress?.readiness ? deriveReadinessView(run.progress.readiness).label : "Published",
      packageHref: `${runUrl(base, run, summary.home.id)}${run.legacy ? "&" : "?"}phase=handoff`,
      legacyRun: run,
    });
  }

  return out;
}

export function HandoffsView({
  projectId,
  summary,
  dataset,
  stageRunsList,
  canWrite,
  approveId,
  selectedId,
  onSelect,
  onNewRun,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset?: ReturnType<typeof useWorkspaceDataset>;
  stageRunsList?: readonly StageRun[];
  canWrite: boolean;
  approveId: string | null;
  selectedId: string | null;
  onSelect: (runId: string) => void;
  onNewRun?: () => void;
}) {
  const base = workspacesUrl(projectRefOf(projectId));
  const links = useProjectLinks(projectId);
  const { targets } = useHandoffTargets(projectId, "data");
  const person = useHandoffViewer(projectId);
  const verbOf = (id: string) => {
    const all = links.data?.data ?? [];
    const target = focusTargetId(
      all,
      id,
      targets.map((item) => item.id),
    );
    return handoffVerb(linkForTarget(all, id, target), { ...person, canWrite: person.canWrite && canWrite });
  };
  const linkOf = (id: string) =>
    runLink(
      links.data?.data ?? [],
      id,
      targets.map((target) => target.id),
    );
  const handoffState = (id: string) => linkOf(id)?.status ?? "none";
  const entries = useMemo(
    () => buildDswHandoffEntries(projectId, summary, stageRunsList),
    [projectId, summary, stageRunsList],
  );
  const pendingCount = entries.filter((entry) => handoffState(entry.id) === "submitted").length;
  const activeRun = summary.runs.find((run) => run.state === "waiting" || run.state === "active");
  const datasetName = dataset?.info?.datasetName ?? null;

  useEffect(() => {
    if (approveId && entries.some((entry) => entry.id === approveId)) {
      onSelect(approveId);
    }
  }, [approveId, entries, onSelect]);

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
                {entries.length} published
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
              Click any published dataset package to inspect its datasheet, column blueprint, guardrails, and
              limitations, then hand it on to the next stage.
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

      {entries.length === 0 ? (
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
        <section aria-label="Published handoffs" className="overflow-hidden rounded-xl border border-border/80 bg-card">
          <Table>
            <TableHeader>
              <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                <TableHead className="h-9 px-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Package
                </TableHead>
                <TableHead className="h-9 px-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Destination
                </TableHead>
                <TableHead className="h-9 px-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Readiness
                </TableHead>
                <TableHead className="h-9 px-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Status
                </TableHead>
                <TableHead className="h-9 px-4 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Action
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => {
                const state = handoffState(entry.id);
                const isSelected = selectedId === entry.id;
                const status = HANDOFF_STATE[state];
                const isPending = status.tone === "waiting";
                const verb = verbOf(entry.id);
                return (
                  <TableRow
                    key={entry.id}
                    className={cn("border-border/70 hover:bg-muted/25", isSelected && "bg-muted/40")}
                  >
                    <TableCell
                      className={cn(
                        "max-w-[26rem] whitespace-normal px-4 py-3",
                        isPending && "border-l-2 border-l-amber-500/80 pl-[14px]",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{entry.tag}</span>
                        <button
                          type="button"
                          onClick={() => onSelect(entry.id)}
                          className="min-w-0 cursor-pointer truncate text-left font-semibold text-foreground text-[13px] leading-snug hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          title={`${entry.pubLabel} · ${entry.title}`}
                        >
                          {entry.pubLabel}
                        </button>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="truncate">{entry.title}</span>
                        {entry.rows !== null && (
                          <>
                            <span aria-hidden>·</span>
                            <span className="shrink-0 font-mono text-[10.5px] tabular-nums">
                              {entry.columns !== null
                                ? `${formatCount(entry.rows)} × ${entry.columns}`
                                : `from ${formatCount(entry.rows)} rows`}
                            </span>
                          </>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="px-4 py-3 text-xs text-foreground">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Send className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                        Hypothesis &amp; Design
                      </span>
                    </TableCell>

                    <TableCell className="px-4 py-3 font-mono text-[11px] text-foreground/90">
                      <span className="inline-flex items-center gap-1.5">
                        <ShieldCheck className="size-3 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
                        {entry.readinessLabel}
                      </span>
                    </TableCell>

                    <TableCell className="px-4 py-3">
                      <Badge
                        variant="outline"
                        className={cn("h-5 shrink-0 px-1.5 text-[10px]", HANDOFF_TONE_CLASS[status.tone])}
                      >
                        {handoffLabel(state, linkOf(entry.id), person)}
                      </Badge>
                    </TableCell>

                    <TableCell className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        size="xs"
                        variant={verb.acts ? "default" : "outline"}
                        className="h-7 gap-1 whitespace-nowrap"
                        onClick={() => onSelect(entry.id)}
                      >
                        {verb.label}
                        <ArrowRight data-icon="inline-end" className="size-3" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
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

/** Review dialog for DSW Handoffs: Step 9 Datasheet view with approval actions in the footer. */
export function HandoffDetailDialog({
  open,
  onOpenChange,
  projectId,
  summary,
  dataset,
  stageRunsList,
  selectedId,
  linkId,
  canWrite,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  stageRunsList?: readonly StageRun[];
  selectedId: string | null;
  /** The request opened from Needs you; without it the dialog shows where the run stands now. */
  linkId?: string;
  canWrite: boolean;
}) {
  const links = useProjectLinks(projectId);
  const { targets } = useHandoffTargets(projectId, "data");
  const person = useHandoffViewer(projectId);
  const entries = useMemo(
    () => buildDswHandoffEntries(projectId, summary, stageRunsList),
    [projectId, summary, stageRunsList],
  );
  const selectedEntry = selectedId ? (entries.find((entry) => entry.id === selectedId) ?? null) : null;
  const active = open && Boolean(selectedEntry);

  const [checksOpen, setChecksOpen] = useState(false);
  const [selectedColName, setSelectedColName] = useState<string | null>(null);
  const [showAllLimitations, setShowAllLimitations] = useState(false);

  const runWorkspaceId = selectedEntry?.workspaceId ?? summary.home.id;
  const explicitRunId = selectedEntry?.runId ?? null;
  const targetVersionId = selectedEntry?.versionId ?? dataset.info?.versionId ?? null;
  const targetDatasetId = selectedEntry?.datasetId ?? dataset.info?.datasetId ?? null;

  const progressQuery = useDswProgressQuery(projectId, runWorkspaceId, active, explicitRunId);
  const handoffQuery = useDswHandoffQuery(projectId, runWorkspaceId, active, explicitRunId);
  const dictionaryQuery = useDswDictionaryQuery(projectId, runWorkspaceId, active, explicitRunId);
  const schemaVersionId = selectedEntry?.publishedVersionId ?? targetVersionId;
  const schemaQuery = useWorkspaceSchemaQuery(
    projectId,
    runWorkspaceId,
    schemaVersionId,
    Boolean(active && schemaVersionId),
  );
  const workingRevision = useDswWorkingRevisionQuery({
    projectId,
    workspaceId: runWorkspaceId,
    datasetId: targetDatasetId,
    versionId: targetVersionId,
    enabled: active,
    explicitRunId,
  });
  const revisionNumber = workingRevision.revisionNumber;
  const activeRunId = workingRevision.runId ?? explicitRunId;

  const previewQuery = useApiQuery(
    [...dswRootKey(projectId, runWorkspaceId), "publish-preview", activeRunId ?? "default", revisionNumber ?? 0],
    async (signal) =>
      (await dswHandoff.getPublishPreview(projectId, runWorkspaceId, revisionNumber ?? 1, signal, activeRunId)).data,
    {
      enabled: Boolean(active && revisionNumber !== null),
      silentErrorCodes: HANDOFF_SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const counts = useSealCounts(projectId, runWorkspaceId, targetVersionId);
  // the split was drawn on the rows as they came in, not on the cleaned ones
  // the run's own input is what the split was drawn on; the summary may already count the cleaned rows
  const publishedSplit = publishedSplitOf(schemaQuery.data);
  const split = publishedSplit ?? deriveHoldoutSplit(selectedEntry?.rows ?? summary.rows ?? null, counts, summary.runs);

  const liveProgress = progressQuery.data ?? selectedEntry?.legacyRun?.progress;
  const handoffDoc = currentHandoffForVersion(handoffQuery.data, liveProgress?.clean_version);
  const readiness = liveProgress?.readiness ?? handoffDoc?.readiness;
  const readinessView = useMemo(() => deriveReadinessView(readiness), [readiness]);
  const allConditions = useMemo(() => readinessView.levels.flatMap((lvl) => lvl.conditions), [readinessView.levels]);
  const metConditions = allConditions.filter((c) => c.holds).length;

  const constraints = liveProgress?.constraints ?? handoffDoc?.constraints ?? [];
  const { binding, informational } = useMemo(() => partitionConstraints(constraints), [constraints]);
  // The researcher settled that no rows are kept aside: "sealed" would promise a check nobody can make.
  const noHoldout = constraints.some((c) => c.kind === "exploratory_only");
  let holdoutLabel = summary.sealed ? "Sealed" : "Unsealed";
  if (noHoldout) holdoutLabel = "None";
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
      // a published run replaced the data it read itself, so this says nothing about the package
      if (lim.code === "parent_superseded" && selectedEntry?.publishedVersionId) continue;
      const text = (lim.text || lim.code).trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push({ key: `pub:${lim.code}:${text}`, title: sentenceStart(text), tag: "Publish" });
    }
    for (const lim of viewLimitations((handoffDoc?.verification?.limitations ?? []) as Record<string, unknown>[])) {
      // a recorded limit is told in its own words; a finding or a check not made by what it is about
      const where = lim.kind === "finding" ? /columns (.+?)(?: ·|$)/.exec(lim.detail ?? "")?.[1] : null;
      const text = (
        (lim.kind === "limitation" ? lim.detail : null) ??
        `${lim.title.replaceAll("_", " ")}${where ? ` in ${where}` : ""}`
      ).trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push({ key: `ver:${lim.key}`, title: sentenceStart(text), tag: "Limitation" });
    }
    return out;
  }, [handoffDoc?.verification?.limitations, previewQuery.data?.limitations, selectedEntry?.publishedVersionId]);

  if (!selectedEntry) {
    return null;
  }
  if (open && [progressQuery, handoffQuery, dictionaryQuery, schemaQuery, links].some((query) => query.isLoading)) {
    return (
      <LoadingHandoffDialog title={selectedEntry.datasetName ?? summary.name} onClose={() => onOpenChange(false)} />
    );
  }

  const shown = runLink(
    links.data?.data ?? [],
    selectedEntry.id,
    targets.map((target) => target.id),
    linkId,
  );
  const status = HANDOFF_STATE[shown?.status ?? "none"];
  const StateIcon = status.tone === "done" ? CheckCircle2 : status.tone === "stopped" ? XCircle : Clock;
  const pubLabel = selectedEntry.pubLabel;
  const packageHref = selectedEntry.packageHref;
  const datasetName = selectedEntry.datasetName ?? dataset.info?.filename ?? dataset.info?.datasetName ?? summary.name;
  const cleanNum = handoffDoc?.clean_version?.number ?? null;
  const verification = liveProgress?.verification ?? handoffDoc?.verification;
  const verificationDetail =
    verification?.label?.trim() || liveProgress?.label?.trim() || "Verified clean dataset revision.";
  const totalRows = handoffDoc?.clean_version?.rows ?? selectedEntry.rows ?? summary.rows ?? 0;
  const totalCols = Math.max(
    1,
    blueprintColumns.length || handoffDoc?.clean_version?.columns || selectedEntry.columns || summary.columns || 1,
  );
  const activeBlueprintCol =
    blueprintColumns.find((c) => c.name === selectedColName) ??
    blueprintColumns.find((c) => c.role === "target") ??
    blueprintColumns[0] ??
    null;
  const brief = dataBrief({
    name: `${datasetName}${cleanNum !== null ? `, clean version ${cleanNum}` : ""}`,
    rows: totalRows,
    rowsBefore: selectedEntry.runId ? selectedEntry.rows : null,
    columns: totalCols,
    outcome: outcomeName,
    noFinalCheck: noHoldout || !summary.sealed,
    keptAside: split && !noHoldout ? split.confirmation : null,
    keptIsClean: publishedSplit !== null,
    keptWasRead: publishedSplit?.opened,
    missing: (schemaQuery.data?.columns ?? []).flatMap((c) => (c.missing ? [{ name: c.name, cells: c.missing }] : [])),
    blocked: forbiddenColumns,
    gaps: allConditions.filter((c) => !c.holds).map((c) => readinessGap(c.name)),
    limitations: combinedLimitations.map((lim) => lim.title),
  });
  const visibleLimitations = showAllLimitations ? combinedLimitations : combinedLimitations.slice(0, 4);
  const candidateQuestions = handoffDoc?.candidate_questions ?? [];
  const datasheetLink = (
    <Button asChild size="sm" variant="ghost" className="-ml-2.5 gap-1.5 text-muted-foreground hover:text-foreground">
      <Link href={packageHref} onClick={() => onOpenChange(false)}>
        <span>Open full Step 9 datasheet</span>
        <ExternalLink data-icon="inline-end" className="size-3.5" />
      </Link>
    </Button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        {/* 1. Fixed Passport Header */}
        <DialogHeader className="shrink-0 gap-2 border-b px-6 py-4 pr-12">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <DialogTitle className="font-(family-name:--font-lora) font-normal text-[19px] text-foreground leading-snug">
                  {datasetName}
                  {cleanNum !== null ? ` · Clean v${cleanNum}` : ""}
                </DialogTitle>
                <Badge
                  variant="outline"
                  className="h-5 border-teal-700/30 bg-teal-500/10 px-1.5 text-[10.5px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                >
                  {pubLabel}
                </Badge>
                <Badge
                  variant="outline"
                  className={cn("h-5 gap-1 px-1.5 font-medium text-[10.5px]", HANDOFF_TONE_CLASS[status.tone])}
                >
                  <StateIcon className="size-3" aria-hidden />
                  {handoffLabel(shown?.status ?? "none", shown, person)}
                </Badge>
              </div>
              <DialogDescription asChild>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                  <span className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary/75 px-1.5 py-0.5 font-sans font-medium text-[11px] text-foreground/85">
                    <ShieldCheck className="size-3" aria-hidden />
                    <GlossaryTerm term="readiness">
                      {/* rows a test already read confirm nothing new, whatever the version reached when it was published */}
                      {readinessSentence(
                        publishedSplit?.opened ? "exploration" : readinessView.status,
                        readinessView.label,
                      )}
                    </GlossaryTerm>
                    {allConditions.length > 0 && ` · ${metConditions} of ${allConditions.length} checks met`}
                  </span>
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
              </DialogDescription>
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
        </DialogHeader>

        {/* 2. Scrollable Datasheet Body */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
          <DecisionSummary brief={brief} decided={status.tone === "done"} />

          {/* 2. Verified Clean Strip + Expandable Readiness Criteria */}
          <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-background/80 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span
                  className={
                    verification?.clean === false
                      ? "font-medium text-amber-800 dark:text-amber-300"
                      : "font-medium text-teal-800 dark:text-teal-300"
                  }
                >
                  {verification?.clean === false ? "Usable, with checks still open" : "Checked and clean"}
                </span>
                <span className="min-w-0 text-muted-foreground">
                  {verification?.clean === false
                    ? plainVerification(verificationDetail)
                    : "The cleaned data passed every check."}
                </span>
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
                  <div
                    key={lvl.level}
                    className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-card p-2.5"
                  >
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
                  <span className="font-medium text-foreground">
                    <GlossaryTerm term="holdout">Holdout split</GlossaryTerm>
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums">
                    {split && !noHoldout ? `${split.explorePct}% / ${100 - split.explorePct}%` : holdoutLabel}
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary/80" aria-hidden>
                  {split && !noHoldout ? (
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
                  {noHoldout ? (
                    "All rows are for exploration; no rows are kept aside"
                  ) : split ? (
                    <>
                      {formatCount(split.exploration)} <GlossaryTerm term="exploration">exploration</GlossaryTerm> ·{" "}
                      {formatCount(split.confirmation)} <GlossaryTerm term="sealed">sealed</GlossaryTerm>
                      <SplitBasis split={split} rows={totalRows} />
                    </>
                  ) : (
                    "Platform holdout split"
                  )}
                </p>
              </div>

              {/* Leakage Guardrails */}
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">
                    <GlossaryTerm term="leakage">Leakage guardrails</GlossaryTerm>
                  </span>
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
                {candidateQuestions.slice(0, 4).map((q, idx) => {
                  const raw = q as unknown as { question?: string; text?: string; claim?: string; label?: string };
                  const text = raw.text?.trim() || raw.question?.trim() || raw.claim?.trim() || raw.label?.trim();
                  if (!text) return null;
                  return (
                    <li
                      key={`${text.slice(0, 32)}:${idx}`}
                      className="rounded-lg bg-muted/35 px-2.5 py-2 text-foreground/90 leading-relaxed"
                    >
                      {text}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        {/* 3. Sticky Footer with Step 9 link & Approval Actions */}
        <footer className="flex shrink-0 flex-col gap-3 border-t bg-muted/40 px-6 py-3.5">
          {selectedEntry.runId ? (
            <HandoffPanel
              key={`${selectedEntry.id}:${linkId ?? ""}`}
              projectId={projectId}
              sourceWorkspaceId={selectedEntry.workspaceId}
              sourceKind="data"
              runId={selectedEntry.runId}
              runCompleted={Boolean(
                stageRunsList?.some((run) => run.id === selectedEntry.runId && run.status === "completed"),
              )}
              label={pubLabel}
              canWrite={canWrite}
              linkId={linkId}
              start={datasheetLink}
              onClose={() => onOpenChange(false)}
            />
          ) : (
            <HandoffActionBar start={datasheetLink} onClose={() => onOpenChange(false)} />
          )}
        </footer>
      </DialogContent>
    </Dialog>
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
  stageRunsList,
  canWrite = false,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  stageRunsList?: readonly StageRun[];
  canWrite?: boolean;
}) {
  const getDataRunId = useDataRunScope();
  const queryClient = useQueryClient();
  const note = useSetupNotes(projectId)[summary.home.id];
  const counts = useSealCounts(projectId, summary.home.id, summary.sealed ? summary.versionId : null);
  const split = deriveHoldoutSplit(summary.rows, counts, summary.runs);
  const targetOutcome = note?.outcome ?? summary.runs.find((r) => r.progress?.outcome)?.progress?.outcome ?? null;
  const datasetName = dataset.info?.datasetName ?? null;
  const paramsWorkspaceId = summary.home.id;
  const scopedRunId = getDataRunId(projectId, paramsWorkspaceId);

  const paramsQuery = useDswParamsQuery(
    projectId,
    paramsWorkspaceId,
    summary.checked && Boolean(scopedRunId),
    scopedRunId,
  );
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

  const latestRunPurpose =
    stageRunsList?.find((r) => r.workspace_id === summary.home.id && r.purpose?.trim())?.purpose?.trim() ?? "";
  const purposeText = (note?.purpose?.trim() || latestRunPurpose || "").trim();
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
            <SettingsRow label="Dataset" hint="Most recent run input. Each run can select its own dataset version.">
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
                  {purposeText || "Configured per run"}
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
