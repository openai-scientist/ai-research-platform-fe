"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  Lock,
  Rocket,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useApiQuery } from "@/hooks/use-api";
import { dswRootKey, invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { dswHandoff } from "@/lib/api/services/dsw";

import { currentHandoffForVersion, deriveReadinessView } from "../readiness-model";
import { versionLabel } from "../workflow/phase-5-treat/treat-model";
import { viewLimitations } from "../workflow/phase-7-verify/verify-model";
import { formatConstraintValue, partitionConstraints } from "../workflow/phase-8-handoff/handoff-helpers";
import { HandoffSchemaAndQuestions } from "../workflow/phase-8-handoff/handoff-schema-card";
import { PurposeViewsCard } from "../workflow/phase-8-handoff/purpose-views-card";
import { useSealCounts } from "../workspace-adapter";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

const numFmt = new Intl.NumberFormat("en-US");

const SILENT_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
  "FORBIDDEN",
  "WORKSPACE_NOT_OPENED",
] as const;

const READINESS_CONDITION_LABELS: Record<string, string> = {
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

const CONSTRAINT_KIND_LABELS: Record<string, string> = {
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

type LimitationSource = "Unfixed error" | "Limitation" | "Coverage" | "Critique" | "Scoped" | "Publish";

function limitationTone(source: LimitationSource) {
  if (source === "Unfixed error") {
    return {
      rowClass: "bg-rose-500/[0.03] hover:bg-rose-500/[0.06] dark:bg-rose-400/[0.04] dark:hover:bg-rose-400/[0.08]",
      dotClass: "bg-rose-700 dark:bg-rose-400",
      countClass: "border-rose-700/25 bg-rose-500/10 text-rose-800 dark:border-rose-400/30 dark:text-rose-300",
      barClass: "bg-rose-700/80 dark:bg-rose-400/80",
      chipClass:
        "border-rose-700/25 bg-rose-500/8 text-rose-900 hover:border-rose-700/45 hover:bg-rose-500/15 dark:border-rose-400/30 dark:text-rose-200",
      badgeClass: "border-rose-700/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300",
    };
  }
  if (source === "Coverage") {
    return {
      rowClass: "bg-sky-500/[0.025] hover:bg-sky-500/[0.05] dark:bg-sky-400/[0.035] dark:hover:bg-sky-400/[0.07]",
      dotClass: "bg-sky-700 dark:bg-sky-400",
      countClass: "border-sky-700/25 bg-sky-500/10 text-sky-800 dark:border-sky-400/30 dark:text-sky-300",
      barClass: "bg-sky-700/75 dark:bg-sky-400/75",
      chipClass:
        "border-sky-700/25 bg-sky-500/8 text-sky-900 hover:border-sky-700/45 hover:bg-sky-500/15 dark:border-sky-400/30 dark:text-sky-200",
      badgeClass: "border-sky-700/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
    };
  }
  if (source === "Scoped" || source === "Critique" || source === "Publish") {
    return {
      rowClass: "bg-amber-500/[0.03] hover:bg-amber-500/[0.06] dark:bg-amber-400/[0.04] dark:hover:bg-amber-400/[0.08]",
      dotClass: "bg-amber-600 dark:bg-amber-400",
      countClass: "border-amber-600/25 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:text-amber-300",
      barClass: "bg-amber-600/80 dark:bg-amber-400/80",
      chipClass:
        "border-amber-600/25 bg-amber-500/8 text-amber-900 hover:border-amber-600/45 hover:bg-amber-500/15 dark:border-amber-400/30 dark:text-amber-200",
      badgeClass: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
    };
  }
  return {
    rowClass: "hover:bg-indigo-500/[0.03] dark:hover:bg-indigo-400/[0.05]",
    dotClass: "bg-indigo-700/70 dark:bg-indigo-400/80",
    countClass: "border-indigo-700/20 bg-indigo-500/8 text-indigo-900 dark:border-indigo-400/25 dark:text-indigo-200",
    barClass: "bg-indigo-700/65 dark:bg-indigo-400/70",
    chipClass:
      "border-indigo-700/20 bg-indigo-500/[0.06] text-foreground/90 hover:border-indigo-700/40 hover:bg-indigo-500/12 dark:border-indigo-400/25 dark:bg-indigo-400/10",
    badgeClass: "border-indigo-700/25 bg-indigo-500/8 text-indigo-800 dark:border-indigo-400/30 dark:text-indigo-300",
  };
}

function constraintTone(kind: string) {
  switch (kind) {
    case "outcome":
      return {
        rowClass: "bg-teal-500/[0.025] hover:bg-teal-500/[0.05] dark:bg-teal-400/[0.035] dark:hover:bg-teal-400/[0.07]",
        dotClass: "bg-teal-700 dark:bg-teal-400",
        labelClass: "text-teal-950 dark:text-teal-200",
        chipClass:
          "border-teal-700/30 bg-teal-500/10 text-teal-900 hover:border-teal-700/50 hover:bg-teal-500/18 dark:border-teal-400/35 dark:text-teal-200",
        badgeClass: "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
      };
    case "forbidden_column":
    case "forbidden_predictor":
      return {
        rowClass: "bg-rose-500/[0.03] hover:bg-rose-500/[0.06] dark:bg-rose-400/[0.04] dark:hover:bg-rose-400/[0.08]",
        dotClass: "bg-rose-700 dark:bg-rose-400",
        labelClass: "text-rose-950 dark:text-rose-200",
        chipClass:
          "border-rose-700/30 bg-rose-500/10 text-rose-900 hover:border-rose-700/50 hover:bg-rose-500/18 dark:border-rose-400/35 dark:text-rose-200",
        badgeClass: "border-rose-700/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300",
      };
    case "sealed_part":
      return {
        rowClass:
          "bg-amber-500/[0.03] hover:bg-amber-500/[0.06] dark:bg-amber-400/[0.04] dark:hover:bg-amber-400/[0.08]",
        dotClass: "bg-amber-600 dark:bg-amber-400",
        labelClass: "text-amber-950 dark:text-amber-200",
        chipClass:
          "border-amber-600/30 bg-amber-500/10 text-amber-900 hover:border-amber-600/50 dark:border-amber-400/35 dark:text-amber-200",
        badgeClass: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
      };
    case "split_by_group":
    case "group_unit":
    case "identifier":
      return {
        rowClass:
          "bg-indigo-500/[0.025] hover:bg-indigo-500/[0.05] dark:bg-indigo-400/[0.035] dark:hover:bg-indigo-400/[0.07]",
        dotClass: "bg-indigo-700 dark:bg-indigo-400",
        labelClass: "text-indigo-950 dark:text-indigo-200",
        chipClass:
          "border-indigo-700/25 bg-indigo-500/10 text-indigo-900 hover:border-indigo-700/45 hover:bg-indigo-500/18 dark:border-indigo-400/30 dark:text-indigo-200",
        badgeClass:
          "border-indigo-700/30 bg-indigo-500/10 text-indigo-800 dark:border-indigo-400/35 dark:text-indigo-300",
      };
    case "time_order":
    case "no_shuffle":
      return {
        rowClass: "bg-sky-500/[0.025] hover:bg-sky-500/[0.05] dark:bg-sky-400/[0.035] dark:hover:bg-sky-400/[0.07]",
        dotClass: "bg-sky-700 dark:bg-sky-400",
        labelClass: "text-sky-950 dark:text-sky-200",
        chipClass:
          "border-sky-700/30 bg-sky-500/10 text-sky-900 hover:border-sky-700/50 hover:bg-sky-500/18 dark:border-sky-400/35 dark:text-sky-200",
        badgeClass: "border-sky-700/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
      };
    default:
      return {
        rowClass: "hover:bg-secondary/25",
        dotClass: "bg-slate-500 dark:bg-slate-400",
        labelClass: "text-foreground",
        chipClass: "border-border bg-secondary/75 text-foreground/85 hover:border-foreground/30 hover:bg-secondary",
        badgeClass: "border-border bg-secondary/75 text-foreground/80",
      };
  }
}

function humanizeCondition(name: string): string {
  const mapped = READINESS_CONDITION_LABELS[name];
  if (mapped) return mapped;
  const cleaned = name.replaceAll("_", " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : name;
}

function humanizeConstraintKind(kind: string): string {
  const mapped = CONSTRAINT_KIND_LABELS[kind];
  if (mapped) return mapped;
  const cleaned = kind.replaceAll("_", " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : kind;
}

function verificationStatusText(clean: boolean | undefined): string {
  if (clean === true) return "Verified clean";
  if (clean === false) return "Needs attention";
  return "Not verified";
}

type ColumnRoleKind = "predictor" | "id" | "time" | "target" | "blocked";

interface BlueprintColumn {
  name: string;
  roleKind: ColumnRoleKind;
  roleLabel: string;
  note: string;
}

function blueprintBlockClass(role: ColumnRoleKind): string {
  switch (role) {
    case "predictor":
      return "border-teal-700/35 bg-teal-600/12 text-teal-950 hover:border-teal-700/60 hover:bg-teal-600/22 dark:border-teal-400/40 dark:bg-teal-400/15 dark:text-teal-200";
    case "id":
      return "border-indigo-700/30 bg-indigo-500/10 text-indigo-950 hover:border-indigo-700/55 hover:bg-indigo-500/18 dark:border-indigo-400/35 dark:bg-indigo-400/15 dark:text-indigo-200";
    case "time":
      return "border-sky-600/40 bg-sky-500/12 text-sky-950 hover:border-sky-600/65 hover:bg-sky-500/22 dark:border-sky-400/40 dark:bg-sky-400/15 dark:text-sky-200";
    case "target":
      return "border-foreground bg-foreground text-background hover:opacity-90";
    case "blocked":
      return "ds-stripes-forbidden border-rose-700/45 bg-rose-500/12 text-rose-950 hover:border-rose-700/70 hover:bg-rose-500/20 dark:border-rose-400/50 dark:text-rose-200";
  }
}

function roleBadgeClass(role: ColumnRoleKind): string {
  switch (role) {
    case "predictor":
      return "border-teal-700/25 bg-teal-500/8 text-teal-800 dark:border-teal-400/30 dark:text-teal-300";
    case "id":
      return "border-indigo-700/25 bg-indigo-500/8 text-indigo-800 dark:border-indigo-400/30 dark:text-indigo-300";
    case "time":
      return "border-sky-600/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/30 dark:text-sky-300";
    case "target":
      return "border-foreground/30 bg-foreground text-background";
    case "blocked":
      return "border-rose-700/25 bg-rose-500/8 text-rose-800 dark:border-rose-400/30 dark:text-rose-300";
  }
}

export function DataCardDocument({
  controller,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  onInspectColumnInTable?: (column: string) => void;
}) {
  const {
    projectId,
    workspaceId,
    datasetInfo,
    canWrite,
    checked,
    progress,
    handoff: snapshot,
    handoffLoading,
    schema,
    dictionary,
    forbiddenColumns,
    declaredOutcome,
    activeDatasetName,
    evaluatedFindings,
    onSelectPhase,
  } = controller;

  const queryClient = useQueryClient();

  const [copiedHash, setCopiedHash] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [publishFormOpen, setPublishFormOpen] = useState(false);
  const [restatement, setRestatement] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [selectedColName, setSelectedColName] = useState<string | null>(null);

  const published = progress.phases?.find((p) => p.key === "handoff")?.published === true;

  const lineageQuery = useApiQuery(
    [...dswRootKey(projectId, workspaceId), "lineage", datasetInfo?.datasetId ?? "", datasetInfo?.versionId ?? ""],
    async (signal) =>
      (
        await dswHandoff.getDatasetVersionLineage(
          projectId,
          datasetInfo?.datasetId ?? "",
          datasetInfo?.versionId ?? "",
          signal,
        )
      ).data,
    {
      enabled: Boolean(checked && projectId && datasetInfo?.datasetId && datasetInfo?.versionId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const revisionNumber = useMemo(() => {
    const match = (lineageQuery.data?.workspaces ?? []).find((w) => w.workspace_id === workspaceId);
    return match?.revision ?? null;
  }, [lineageQuery.data?.workspaces, workspaceId]);

  const previewQuery = useApiQuery(
    [...dswRootKey(projectId, workspaceId), "publish-preview", revisionNumber ?? 0],
    async (signal) => (await dswHandoff.getPublishPreview(projectId, workspaceId, revisionNumber ?? 1, signal)).data,
    {
      enabled: Boolean(checked && revisionNumber !== null),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const handoff = currentHandoffForVersion(snapshot, progress.clean_version);
  const readiness = progress.readiness ?? handoff?.readiness;
  const verification = progress.verification ?? handoff?.verification;
  const constraints = progress.constraints ?? handoff?.constraints;
  const { binding, informational } = useMemo(() => partitionConstraints(constraints), [constraints]);

  const readinessView = useMemo(() => deriveReadinessView(readiness), [readiness]);
  const allConditions = readinessView.conditions;
  const metConditions = readinessView.metCount;

  const totalRows = controller.totalRows;
  const sealCountsFromApi = useSealCounts(projectId, workspaceId, controller.sealed ? datasetInfo?.versionId : null);

  // Fallback: derive exact holdout split counts from confirmatory_seal condition if API seal counts are unavailable
  const holdoutSplit = useMemo(() => {
    if (sealCountsFromApi && sealCountsFromApi.exploration + sealCountsFromApi.confirmation > 0) {
      const sum = sealCountsFromApi.exploration + sealCountsFromApi.confirmation;
      const explorePct = Math.round((sealCountsFromApi.exploration / sum) * 100);
      return {
        exploration: sealCountsFromApi.exploration,
        confirmation: sealCountsFromApi.confirmation,
        explorePct,
        method: null as string | null,
      };
    }
    if (controller.sealed && !controller.exploratoryOnly && totalRows > 0) {
      const sealCond = allConditions.find((c) => c.name === "confirmatory_seal");
      const sealConstraint = (constraints ?? []).find((c) => c.kind === "sealed_part");
      const text = [sealCond?.why, sealConstraint?.rule].filter(Boolean).join(" ");
      const rowsMatch = text.match(/(\d[\d,]*)\s+rows?\s+(?:kept|held|sealed|confirmatory)/i);
      const methodMatch = text.match(/seal\s+([a-z0-9_]+)/i);
      if (rowsMatch) {
        const confRows = Number(rowsMatch[1].replaceAll(",", ""));
        if (Number.isFinite(confRows) && confRows > 0 && confRows < totalRows) {
          const expRows = totalRows - confRows;
          return {
            exploration: expRows,
            confirmation: confRows,
            explorePct: Math.round((expRows / totalRows) * 100),
            method: methodMatch?.[1] ?? null,
          };
        }
      }
    }
    return null;
  }, [sealCountsFromApi, controller.sealed, controller.exploratoryOnly, totalRows, allConditions, constraints]);

  // Build interactive Column Blueprint from real schema/headers, dictionary, and constraints
  const blueprintColumns = useMemo<BlueprintColumn[]>(() => {
    const names =
      schema && schema.columns.length > 0
        ? schema.columns.map((c) => c.name)
        : controller.sheetData.headers.map((h) => h.name);
    const forbiddenSet = new Set(forbiddenColumns);
    const meaningMap = new Map((dictionary?.columns ?? []).map((m) => [m.column, m]));
    const ruleByCol = new Map<string, string>();
    const groupCols = new Set<string>();
    const timeCols = new Set<string>();

    for (const c of constraints ?? []) {
      for (const col of c.columns) {
        if (!ruleByCol.has(col) && c.rule) ruleByCol.set(col, c.rule);
        if (c.kind === "group_unit") groupCols.add(col);
        if (c.kind === "time_order" || c.kind === "no_shuffle") timeCols.add(col);
      }
    }

    return names.map((name) => {
      const meaning = meaningMap.get(name);
      const colRule = ruleByCol.get(name);
      if (forbiddenSet.has(name)) {
        return {
          name,
          roleKind: "blocked",
          roleLabel: "Blocked · Leakage",
          note: colRule ?? meaning?.meaning ?? "Excluded from predictors: known only after the outcome.",
        };
      }
      if (declaredOutcome && name === declaredOutcome) {
        return {
          name,
          roleKind: "target",
          roleLabel: "Outcome (Target)",
          note: colRule ?? meaning?.meaning ?? "Declared target column to explain or predict.",
        };
      }
      if (timeCols.has(name) || meaning?.role === "time") {
        return {
          name,
          roleKind: "time",
          roleLabel: "Time index",
          note: colRule ?? meaning?.meaning ?? "Chronological time ordering column.",
        };
      }
      if (groupCols.has(name) || meaning?.role === "identifier" || meaning?.role === "unit") {
        return {
          name,
          roleKind: "id",
          roleLabel: groupCols.has(name) ? "Group ID" : "Identifier",
          note: colRule ?? meaning?.meaning ?? "Record or group identifier column.",
        };
      }
      return {
        name,
        roleKind: "predictor",
        roleLabel: "Predictor",
        note: meaning?.meaning ?? colRule ?? "Allowed predictor column for downstream modeling.",
      };
    });
  }, [schema, controller.sheetData.headers, forbiddenColumns, dictionary?.columns, constraints, declaredOutcome]);

  const roleCounts = useMemo(() => {
    let predictors = 0;
    let ids = 0;
    let times = 0;
    let targets = 0;
    let blocked = 0;
    for (const c of blueprintColumns) {
      if (c.roleKind === "predictor") predictors += 1;
      else if (c.roleKind === "id") ids += 1;
      else if (c.roleKind === "time") times += 1;
      else if (c.roleKind === "target") targets += 1;
      else if (c.roleKind === "blocked") blocked += 1;
    }
    return { predictors, ids, times, targets, blocked, allowed: predictors + ids + times };
  }, [blueprintColumns]);

  const activeBlueprintCol = useMemo(() => {
    if (selectedColName) {
      const hit = blueprintColumns.find((c) => c.name === selectedColName);
      if (hit) return hit;
    }
    return (
      blueprintColumns.find((c) => c.roleKind === "blocked") ??
      blueprintColumns.find((c) => c.roleKind === "target") ??
      blueprintColumns[0] ??
      null
    );
  }, [selectedColName, blueprintColumns]);

  const totalCols = Math.max(1, blueprintColumns.length);

  // Parse & group Verification limitations properly (fixes "Verification (finding): finding" x25 bug!)
  const groupedLimitations = useMemo(() => {
    const unfixedFindings = evaluatedFindings.filter((f) => f.disposition.kind === "error_unfixed");
    const unfixedIds = new Set(unfixedFindings.map((f) => f.finding.id));
    const unfixedKinds = new Set(
      unfixedFindings.flatMap((f) => [f.kindLabel.toLowerCase(), f.finding.kind.replaceAll("_", " ").toLowerCase()]),
    );
    const parsed = viewLimitations(verification?.limitations ?? []);
    const map = new Map<
      string,
      {
        key: string;
        title: string;
        count: number;
        columns: string[];
        source: LimitationSource;
      }
    >();

    for (const item of parsed) {
      const rawTitle = (item.title || "Limitation")
        .replace(/\s+left unresolved$/i, "")
        .replaceAll("_", " ")
        .trim();
      const title = rawTitle ? rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1) : "Limitation";
      const detail = item.detail ?? "";
      const colMatch = detail.match(/columns?\s+(.+?)(?:\s*·|$)/i);
      const cols = colMatch
        ? colMatch[1]
            .split(",")
            .map((c) => c.trim())
            .filter(Boolean)
        : [];
      const isCoverage = item.kind === "coverage";
      const isUnfixed = !isCoverage && (unfixedIds.has(item.key) || unfixedKinds.has(title.toLowerCase()));
      const source: "Unfixed error" | "Limitation" | "Coverage" = isCoverage
        ? "Coverage"
        : isUnfixed
          ? "Unfixed error"
          : "Limitation";
      const key = `${source}:${title}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        for (const c of cols) {
          if (!existing.columns.includes(c)) existing.columns.push(c);
        }
      } else {
        map.set(key, { key, title, count: 1, columns: cols, source });
      }
    }

    for (const item of readinessView.scoped) {
      const title = `${item.limitation.replaceAll("_", " ")} (held at ${item.level})`;
      map.set(`scoped:${title}`, {
        key: `scoped:${title}`,
        title: title.charAt(0).toUpperCase() + title.slice(1),
        count: 1,
        columns: [...item.columns],
        source: "Scoped",
      });
    }

    for (const text of (progress.critique_limitations ?? []).map((t) => t.trim()).filter(Boolean)) {
      map.set(`critique:${text}`, {
        key: `critique:${text}`,
        title: text,
        count: 1,
        columns: [],
        source: "Critique",
      });
    }

    for (const lim of previewQuery.data?.limitations ?? []) {
      map.set(`publish:${lim.code}:${lim.text}`, {
        key: `publish:${lim.code}:${lim.text}`,
        title: lim.text || lim.code,
        count: 1,
        columns: [],
        source: "Publish",
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      const pA = a.source === "Unfixed error" ? 0 : 1;
      const pB = b.source === "Unfixed error" ? 0 : 1;
      return pA - pB || b.count - a.count || a.title.localeCompare(b.title);
    });
  }, [
    verification?.limitations,
    evaluatedFindings,
    readinessView.scoped,
    progress.critique_limitations,
    previewQuery.data?.limitations,
  ]);

  const totalLimitationsCount = useMemo(
    () => groupedLimitations.reduce((sum, g) => sum + g.count, 0),
    [groupedLimitations],
  );
  const unfixedLimitationsCount = useMemo(
    () => groupedLimitations.filter((g) => g.source === "Unfixed error").reduce((sum, g) => sum + g.count, 0),
    [groupedLimitations],
  );
  const coverageLimitationsCount = useMemo(
    () => groupedLimitations.filter((g) => g.source === "Coverage").reduce((sum, g) => sum + g.count, 0),
    [groupedLimitations],
  );
  const maxLimCount = useMemo(() => Math.max(1, ...groupedLimitations.map((g) => g.count)), [groupedLimitations]);

  // Deduplicate/group downstream constraints with identical kind + rule + binding
  const groupedConstraints = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        kind: string;
        label: string;
        columns: string[];
        rule: string;
        val: string | null;
        binding: boolean;
      }
    >();
    for (const c of [...binding, ...informational]) {
      const val = formatConstraintValue(c.value);
      const key = `${c.kind}::${c.binding ? "1" : "0"}::${c.rule}::${val ?? ""}`;
      const existing = map.get(key);
      if (existing) {
        for (const col of c.columns) {
          if (!existing.columns.includes(col)) existing.columns.push(col);
        }
      } else {
        map.set(key, {
          key,
          kind: c.kind,
          label: humanizeConstraintKind(c.kind),
          columns: [...c.columns],
          rule: c.rule,
          val: val ?? null,
          binding: Boolean(c.binding),
        });
      }
    }
    return Array.from(map.values());
  }, [binding, informational]);

  const verificationStatusLabel = verificationStatusText(verification?.clean);
  const verificationDetail =
    verification?.label.trim() ||
    progress.label?.trim() ||
    "Verification has not been run on the current clean revision yet.";
  const viewsCount = handoff?.views?.length ?? 0;
  const questionsCount = handoff?.candidate_questions?.length ?? 0;
  const integrityErrors = previewQuery.data?.integrity_errors ?? [];

  const publishBlocked = publishing || integrityErrors.length > 0 || !previewQuery.data || previewQuery.isError;
  const cleanVersionText = handoff?.clean_version
    ? `Clean v${handoff.clean_version.number}`
    : controller.headVersion
      ? `Clean ${versionLabel(controller.headVersion)}`
      : "Working copy";

  const recipeHash = handoff?.clean_version?.recipe_sha256 ?? null;

  const handleCopyHash = () => {
    if (!recipeHash || typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(recipeHash).then(() => {
      setCopiedHash(true);
      toast.success("Recipe hash copied to clipboard.");
      window.setTimeout(() => setCopiedHash(false), 1600);
    });
  };

  const handlePublish = async () => {
    if (!canWrite || revisionNumber === null || publishBlocked) return;
    setPublishing(true);
    try {
      const res = await dswHandoff.publishRevision(projectId, workspaceId, revisionNumber, {
        restatement: restatement.trim() || null,
      });
      toast.success(`Published dataset version v${res.data.version_number}`, {
        description: `Frozen from working revision #${revisionNumber}.`,
      });
      setRestatement("");
      setPublishFormOpen(false);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      const message =
        err instanceof Error && err.message ? err.message : "Could not publish dataset version. Please try again.";
      toast.error(message);
    } finally {
      setPublishing(false);
    }
  };

  const isReadyConfirmation = readinessView.status === "confirmation";

  return (
    <article className="flex w-full flex-col gap-5">
      {/* 1. Publication Passport Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-t-[3px] border-t-foreground/85 border-b border-b-border/80 py-3.5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-serif font-semibold text-base text-foreground">
              {activeDatasetName} · {cleanVersionText}
            </h3>
            <Badge
              variant="outline"
              className={cn(
                "h-5 px-2 text-[10.5px]",
                published
                  ? "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:text-teal-300"
                  : "border-border bg-secondary/75 text-foreground/80",
              )}
            >
              {published ? "Published" : "Draft"}
            </Badge>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-wide",
                isReadyConfirmation
                  ? "border-teal-700/45 bg-teal-500/8 text-teal-800 dark:border-teal-400/45 dark:text-teal-300"
                  : "border-border bg-secondary/75 text-foreground/85",
              )}
            >
              <ShieldCheck className="size-3" aria-hidden />
              {readinessView.label}
              {allConditions.length > 0 && ` · ${metConditions}/${allConditions.length}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-muted-foreground tabular-nums">
            <span>
              {numFmt.format(totalRows)} × {numFmt.format(totalCols)}
            </span>
            {declaredOutcome && (
              <>
                <span aria-hidden>·</span>
                <span>
                  outcome <strong className="font-medium text-foreground">{declaredOutcome}</strong>
                </span>
              </>
            )}
            <span aria-hidden>·</span>
            <span>{verificationStatusLabel}</span>
            {recipeHash && (
              <>
                <span aria-hidden>·</span>
                <button
                  type="button"
                  onClick={handleCopyHash}
                  title={`Copy full recipe SHA-256: ${recipeHash}`}
                  className="inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-foreground"
                >
                  <span>sha256:{recipeHash.slice(0, 8)}</span>
                  {copiedHash ? (
                    <Check className="size-3 text-teal-700 dark:text-teal-400" aria-hidden />
                  ) : (
                    <Copy className="size-3" aria-hidden />
                  )}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {revisionNumber !== null ? (
            <>
              <Button asChild size="xs" variant="outline" className="h-7 whitespace-nowrap">
                <a href={dswHandoff.notebookDownloadUrl(projectId, workspaceId, revisionNumber)} download>
                  <FileCode2 data-icon="inline-start" />
                  Notebook
                  <Download data-icon="inline-end" />
                </a>
              </Button>
              <Button asChild size="xs" variant="outline" className="h-7 whitespace-nowrap">
                <a href={dswHandoff.reviewPackDownloadUrl(projectId, workspaceId, revisionNumber)} download>
                  <FileArchive data-icon="inline-start" />
                  Review pack
                  <Download data-icon="inline-end" />
                </a>
              </Button>
              {canWrite && (
                <Button
                  type="button"
                  size="xs"
                  className="h-7 whitespace-nowrap"
                  disabled={publishBlocked}
                  onClick={() => setPublishFormOpen((prev) => !prev)}
                >
                  <Rocket data-icon="inline-start" />
                  {published ? "Publish new version" : "Publish version"}
                </Button>
              )}
            </>
          ) : (
            checked &&
            !lineageQuery.isPending && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-7 whitespace-nowrap"
                onClick={() => onSelectPhase("treat")}
              >
                {lineageQuery.isFetching ? "Checking revisions…" : "Review cleaning steps"}
                <ArrowRight data-icon="inline-end" />
              </Button>
            )
          )}
        </div>
      </header>

      {/* Verification & Publication Status Bar + Readiness Drawer Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-secondary/35 px-3.5 py-2 text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={cn(
              "font-medium",
              verification?.clean === true
                ? "text-teal-800 dark:text-teal-300"
                : verification?.clean === false
                  ? "text-rose-800 dark:text-rose-300"
                  : "text-foreground",
            )}
          >
            {verificationStatusLabel}
          </span>
          <span className="text-muted-foreground">{verificationDetail}</span>
          {canWrite && checked && revisionNumber === null && !lineageQuery.isPending && (
            <span className="rounded border border-border bg-card px-1.5 py-0.5 text-[10.5px] text-muted-foreground">
              Publishing requires a clean revision
            </span>
          )}
          {canWrite && revisionNumber !== null && integrityErrors.length > 0 && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                for (const issue of integrityErrors) {
                  toast.error(issue.message || "Review the publication requirements.");
                }
              }}
            >
              Review {integrityErrors.length} publish checks
            </Button>
          )}
          {canWrite && revisionNumber !== null && previewQuery.isError && (
            <Button variant="outline" size="xs" onClick={() => void previewQuery.refetch()}>
              Retry publish checks
            </Button>
          )}
        </div>

        {allConditions.length > 0 && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-expanded={checksOpen}
            onClick={() => setChecksOpen((prev) => !prev)}
            className="h-6 shrink-0 text-xs text-muted-foreground hover:text-foreground"
          >
            {checksOpen ? (
              <ChevronDown data-icon="inline-start" className="size-3.5" />
            ) : (
              <ChevronRight data-icon="inline-start" className="size-3.5" />
            )}
            {metConditions}/{allConditions.length} readiness criteria
          </Button>
        )}
      </div>

      {/* Expandable Humanized Readiness Criteria by Tier */}
      {checksOpen && allConditions.length > 0 && (
        <section aria-label="Readiness criteria breakdown" className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {readinessView.levels.map((lvl) => (
            <div
              key={lvl.level}
              className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">{lvl.label}</span>
                <Badge
                  variant="outline"
                  className={cn(
                    "h-4.5 px-1.5 font-mono text-[10px]",
                    lvl.reached
                      ? "border-teal-700/25 bg-teal-500/8 text-teal-800 dark:border-teal-400/30 dark:text-teal-300"
                      : "border-border bg-secondary/75 text-muted-foreground",
                  )}
                >
                  {lvl.conditions.filter((c) => c.holds).length}/{lvl.conditions.length}
                </Badge>
              </div>
              <ul className="flex flex-col gap-1.5">
                {lvl.conditions.map((cond) => (
                  <li key={cond.name} className="flex items-start gap-1.5">
                    <span
                      className={cn(
                        "mt-0.5 shrink-0 font-mono text-[11px]",
                        cond.holds ? "text-teal-700 dark:text-teal-400" : "text-amber-600 dark:text-amber-400",
                      )}
                      aria-hidden
                    >
                      {cond.holds ? "✓" : "○"}
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium text-foreground">{humanizeCondition(cond.name)}</div>
                      {cond.why && <div className="text-[11px] text-muted-foreground leading-snug">{cond.why}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {/* Optional Inline Publish Form */}
      {publishFormOpen && revisionNumber !== null && canWrite && (
        <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-secondary/25 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">
              Freeze working revision #{revisionNumber} as a published dataset version
            </span>
            {previewQuery.data && (
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {numFmt.format(previewQuery.data.looks)} looks · ceiling: {previewQuery.data.claim_level}
              </span>
            )}
          </div>
          <Textarea
            rows={2}
            disabled={publishing}
            value={restatement}
            onChange={(e) => setRestatement(e.target.value)}
            placeholder="Brief summary of cleaning decisions and remaining limitations (optional in standard mode)…"
            className="bg-background text-xs"
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={publishing}
              onClick={() => setPublishFormOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" size="xs" disabled={publishBlocked} onClick={() => void handlePublish()}>
              {publishing ? <Spinner data-icon="inline-start" /> : <Rocket data-icon="inline-start" />}
              {publishing ? "Publishing…" : `Confirm & publish revision #${revisionNumber}`}
            </Button>
          </div>
        </div>
      )}

      {/* 2. Dataset Anatomy Visual Band (Holdout Split + Leakage Guardrails + Interactive Column Blueprint) */}
      <section
        aria-label="Dataset anatomy and column guardrails"
        className="flex flex-col gap-4 rounded-xl border border-border/80 bg-card p-4"
      >
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Holdout Row Split Visual */}
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">
                Holdout split
                {holdoutSplit?.method && (
                  <span className="ml-1.5 font-mono text-[10.5px] font-normal text-muted-foreground">
                    ({holdoutSplit.method})
                  </span>
                )}
              </span>
              <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums">
                {holdoutSplit
                  ? `${holdoutSplit.explorePct}% / ${100 - holdoutSplit.explorePct}%`
                  : controller.exploratoryOnly
                    ? "100% explore"
                    : controller.sealed
                      ? "Sealed"
                      : "Unsealed"}
              </span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-secondary/80" aria-hidden>
              {holdoutSplit ? (
                <>
                  <div
                    className="h-full bg-sky-600/80 dark:bg-sky-400/80"
                    style={{ width: `${holdoutSplit.explorePct}%` }}
                  />
                  <div
                    className="ds-stripes h-full bg-amber-500/75 dark:bg-amber-400/75"
                    style={{ width: `${100 - holdoutSplit.explorePct}%` }}
                  />
                </>
              ) : (
                <div className="h-full w-full bg-sky-600/45" />
              )}
            </div>
            <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {holdoutSplit
                ? `${numFmt.format(holdoutSplit.exploration)} exploration rows · ${numFmt.format(holdoutSplit.confirmation)} sealed confirmatory rows`
                : controller.exploratoryOnly
                  ? `All ${numFmt.format(totalRows)} rows available for exploration (no holdout)`
                  : controller.sealed
                    ? "Holdout rows sealed by the platform"
                    : "Holdout not sealed yet"}
            </p>
          </div>

          {/* Column Guardrails Visual */}
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">Leakage guardrails</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {roleCounts.blocked > 0
                  ? `${roleCounts.blocked} blocked · ${roleCounts.allowed} allowed`
                  : `All ${roleCounts.allowed} eligible`}
              </span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-secondary/80" aria-hidden>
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
            {forbiddenColumns.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                {forbiddenColumns.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setSelectedColName(col)}
                    className="cursor-pointer rounded border border-rose-700/30 bg-rose-500/8 px-1.5 py-0.5 font-mono text-[10.5px] text-rose-800 transition-colors hover:bg-rose-500/15 dark:border-rose-400/35 dark:text-rose-300"
                  >
                    {col}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">No post-outcome leakage columns blocked.</p>
            )}
          </div>
        </div>

        {/* Interactive Column Blueprint Strip */}
        {blueprintColumns.length > 0 && (
          <div className="flex flex-col gap-2.5 border-t border-border/60 pt-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">
                {blueprintColumns.length}-Column blueprint
                <span className="ml-1.5 font-normal text-[11px] text-muted-foreground">
                  {onInspectColumnInTable
                    ? "(hover to inspect · click to open in table)"
                    : "(hover any column to inspect role & guardrail)"}
                </span>
              </span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
                {roleCounts.predictors > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px] bg-teal-600/75 dark:bg-teal-400/80" aria-hidden />
                    {roleCounts.predictors} predictors
                  </span>
                )}
                {roleCounts.ids > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px] bg-indigo-600/75 dark:bg-indigo-400/80" aria-hidden />
                    {roleCounts.ids} IDs
                  </span>
                )}
                {roleCounts.times > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px] bg-sky-600/75 dark:bg-sky-400/80" aria-hidden />
                    {roleCounts.times} time
                  </span>
                )}
                {roleCounts.blocked > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px] bg-rose-700/80 dark:bg-rose-400/85" aria-hidden />
                    {roleCounts.blocked} blocked
                  </span>
                )}
                {roleCounts.targets > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px] bg-foreground" aria-hidden />
                    {roleCounts.targets} target
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {blueprintColumns.map((col) => {
                const isSel = activeBlueprintCol?.name === col.name;
                return (
                  <button
                    key={col.name}
                    type="button"
                    aria-pressed={isSel}
                    aria-label={`${col.name} (${col.roleLabel})`}
                    onMouseEnter={() => setSelectedColName(col.name)}
                    onFocus={() => setSelectedColName(col.name)}
                    onClick={() => {
                      if (isSel && onInspectColumnInTable) {
                        onInspectColumnInTable(col.name);
                      } else {
                        setSelectedColName(col.name);
                      }
                    }}
                    className={cn(
                      "inline-flex cursor-pointer items-center rounded-[5px] border px-2 py-1 font-mono text-[11px] leading-none transition-all",
                      blueprintBlockClass(col.roleKind),
                      isSel && "ring-2 ring-foreground/85 ring-offset-1 ring-offset-card",
                    )}
                  >
                    {col.name}
                  </button>
                );
              })}
            </div>

            {activeBlueprintCol && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-secondary/25 px-3 py-2 text-xs">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-foreground">{activeBlueprintCol.name}</span>
                  <Badge
                    variant="outline"
                    className={cn("h-4.5 px-1.5 font-medium text-[10px]", roleBadgeClass(activeBlueprintCol.roleKind))}
                  >
                    {activeBlueprintCol.roleLabel}
                  </Badge>
                  <span className="text-muted-foreground">{activeBlueprintCol.note}</span>
                </div>
                {onInspectColumnInTable && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => onInspectColumnInTable(activeBlueprintCol.name)}
                    className="h-6 shrink-0 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    View in Data table
                    <ArrowRight data-icon="inline-end" className="size-3" />
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. Recorded Limitations (Properly Parsed & Grouped — zero duplicate "finding: finding" lines) */}
      {groupedLimitations.length > 0 && (
        <section className="flex flex-col gap-3 border-t border-border/70 pt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="font-semibold text-sm text-foreground">Recorded limitations</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Grouped across {groupedLimitations.length} {groupedLimitations.length === 1 ? "area" : "areas"} and
                carried forward into downstream research.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
              {unfixedLimitationsCount > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded border border-rose-700/25 bg-rose-500/10 px-2 py-0.5 text-rose-800 dark:border-rose-400/30 dark:text-rose-300">
                  <span className="size-1.5 rounded-full bg-rose-700 dark:bg-rose-400" aria-hidden />
                  {unfixedLimitationsCount} unfixed
                </span>
              )}
              {coverageLimitationsCount > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded border border-sky-700/25 bg-sky-500/10 px-2 py-0.5 text-sky-800 dark:border-sky-400/30 dark:text-sky-300">
                  <span className="size-1.5 rounded-full bg-sky-700 dark:bg-sky-400" aria-hidden />
                  {coverageLimitationsCount} coverage
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 rounded border border-indigo-700/20 bg-indigo-500/8 px-2 py-0.5 text-indigo-800 dark:border-indigo-400/25 dark:text-indigo-200">
                {totalLimitationsCount} {totalLimitationsCount === 1 ? "note" : "notes"} total
              </span>
            </div>
          </div>

          <div className="overflow-x-auto border-y border-border/80">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border/70 font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  <th className="py-2 pr-4 font-medium">Limitation area</th>
                  <th className="hidden py-2 pr-4 font-medium sm:table-cell">Volume</th>
                  <th className="py-2 pr-4 font-medium">Affected columns</th>
                  <th className="py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {groupedLimitations.map((lim) => {
                  const pct = Math.max(12, Math.round((lim.count / maxLimCount) * 100));
                  const tone = limitationTone(lim.source);
                  const visibleCols = lim.columns.slice(0, 4);
                  const moreCols = lim.columns.length - visibleCols.length;
                  return (
                    <tr key={lim.key} className={cn("transition-colors", tone.rowClass)}>
                      <td className="py-2.5 pr-4 align-middle">
                        <div className="flex items-center gap-2">
                          <span className={cn("size-2 shrink-0 rounded-full", tone.dotClass)} aria-hidden />
                          <span className="font-medium text-foreground">{lim.title}</span>
                          <span
                            className={cn(
                              "inline-flex items-center rounded border px-1.5 py-px font-mono text-[10px] tabular-nums",
                              tone.countClass,
                            )}
                          >
                            ×{lim.count}
                          </span>
                        </div>
                      </td>
                      <td className="hidden w-28 py-2.5 pr-4 align-middle sm:table-cell">
                        <span className="block h-2 w-24 overflow-hidden rounded-[3px] bg-secondary/80">
                          <span
                            className={cn("block h-full rounded-[3px]", tone.barClass)}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 align-middle">
                        {lim.columns.length === 0 ? (
                          <span
                            className={cn(
                              "inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10.5px]",
                              tone.chipClass,
                            )}
                          >
                            Dataset-level
                          </span>
                        ) : lim.columns.length >= Math.max(8, totalCols - 1) ? (
                          <span
                            className={cn(
                              "inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10.5px]",
                              tone.chipClass,
                            )}
                          >
                            Table-wide ({lim.columns.length} cols)
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1">
                            {visibleCols.map((col) =>
                              onInspectColumnInTable ? (
                                <button
                                  key={col}
                                  type="button"
                                  onClick={() => onInspectColumnInTable(col)}
                                  className={cn(
                                    "cursor-pointer rounded border px-1.5 py-0.5 font-mono text-[10.5px] transition-colors",
                                    tone.chipClass,
                                  )}
                                >
                                  {col}
                                </button>
                              ) : (
                                <code
                                  key={col}
                                  className={cn("rounded border px-1.5 py-0.5 font-mono text-[10.5px]", tone.chipClass)}
                                >
                                  {col}
                                </code>
                              ),
                            )}
                            {moreCols > 0 && (
                              <span className="font-mono text-[10.5px] text-muted-foreground">+{moreCols}</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2.5 text-right align-middle">
                        <Badge variant="outline" className={cn("h-5 px-2 font-medium text-[10.5px]", tone.badgeClass)}>
                          {lim.source}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 4. Downstream Constraints for HSW (Humanized & Deduplicated) */}
      <section className="flex flex-col gap-3 border-t border-border/70 pt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="font-semibold text-sm text-foreground">Downstream constraints</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Enforced automatically when handing off to Hypothesis &amp; Experiment Design.
            </p>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
            <span className="inline-flex items-center gap-1.5 rounded border border-teal-700/25 bg-teal-500/8 px-2 py-0.5 text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
              {binding.length} binding
            </span>
            {informational.length > 0 && (
              <span className="rounded border border-border bg-secondary/75 px-2 py-0.5 text-muted-foreground">
                {informational.length} informational
              </span>
            )}
          </div>
        </div>

        {groupedConstraints.length === 0 ? (
          <div className="flex items-center gap-2 border-y py-3 text-xs text-muted-foreground">
            <Lock className="size-3.5 shrink-0" aria-hidden />
            <span>
              {handoffLoading
                ? "Loading downstream constraints…"
                : "No downstream constraints recorded yet. Outcome, holdout seal, and column role confirmations appear here automatically."}
            </span>
          </div>
        ) : (
          <div className="overflow-x-auto border-y border-border/80">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border/70 font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  <th className="py-2 pr-4 font-medium">Guardrail</th>
                  <th className="py-2 pr-4 font-medium">Columns</th>
                  <th className="py-2 pr-4 font-medium">Enforced rule</th>
                  <th className="py-2 text-right font-medium">Level</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {groupedConstraints.map((c) => {
                  const tone = constraintTone(c.kind);
                  return (
                    <tr key={c.key} className={cn("transition-colors", tone.rowClass)}>
                      <td className="whitespace-nowrap py-2.5 pr-4 align-top">
                        <div className="flex items-center gap-2">
                          <span className={cn("size-2 shrink-0 rounded-full", tone.dotClass)} aria-hidden />
                          <span className={cn("font-medium", tone.labelClass)}>{c.label}</span>
                        </div>
                        <div className="mt-0.5 pl-4 font-mono text-[10px] text-muted-foreground">{c.kind}</div>
                      </td>
                      <td className="py-2.5 pr-4 align-top">
                        {c.columns.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {c.columns.map((col) =>
                              onInspectColumnInTable ? (
                                <button
                                  key={col}
                                  type="button"
                                  onClick={() => onInspectColumnInTable(col)}
                                  className={cn(
                                    "cursor-pointer rounded border px-1.5 py-0.5 font-mono text-[10.5px] transition-colors",
                                    tone.chipClass,
                                  )}
                                >
                                  {col}
                                </button>
                              ) : (
                                <code
                                  key={col}
                                  className={cn("rounded border px-1.5 py-0.5 font-mono text-[10.5px]", tone.chipClass)}
                                >
                                  {col}
                                </code>
                              ),
                            )}
                          </div>
                        ) : (
                          <span
                            className={cn(
                              "inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10.5px]",
                              tone.chipClass,
                            )}
                          >
                            Table-wide
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 align-top text-foreground/90 leading-relaxed">
                        <div>{c.rule}</div>
                        {c.val && <div className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">{c.val}</div>}
                      </td>
                      <td className="whitespace-nowrap py-2.5 text-right align-top">
                        <Badge
                          variant="outline"
                          className={cn(
                            "h-5 px-2 font-medium text-[10.5px]",
                            c.binding ? tone.badgeClass : "border-border bg-secondary/75 text-muted-foreground",
                          )}
                        >
                          {c.binding ? "Binding" : "Info"}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 5. Optional Purpose Views & Answered Questions (only when populated) */}
      {(viewsCount > 0 || questionsCount > 0) && (
        <section className="flex flex-col gap-6 border-t border-border/70 pt-5">
          {viewsCount > 0 && (
            <PurposeViewsCard
              projectId={projectId}
              workspaceId={workspaceId}
              datasetId={datasetInfo?.datasetId}
              canWrite={canWrite}
              checked={checked}
              handoff={handoff}
              schemaColumns={[...(schema?.columns ?? [])]}
              forbiddenColumns={[...forbiddenColumns]}
            />
          )}
          {questionsCount > 0 && (
            <HandoffSchemaAndQuestions
              projectId={projectId}
              workspaceId={workspaceId}
              datasetId={datasetInfo?.datasetId}
              checked={checked}
              handoff={handoff}
            />
          )}
        </section>
      )}
    </article>
  );
}
