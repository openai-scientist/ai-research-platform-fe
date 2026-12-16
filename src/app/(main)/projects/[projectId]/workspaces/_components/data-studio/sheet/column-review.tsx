"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import {
  AlertTriangle,
  Ban,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Hash,
  HelpCircle,
  Search,
  Target,
  Type,
  Wand2,
} from "lucide-react";
import { motion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ColumnRole } from "@/lib/api/services/dsw";

import { AnimatedNumber } from "../../../../_components/run-studio/animated-number";
import { columnRoleTone, dswTone } from "../studio-tone";
import { AgentSpotlightBadge, type LiveAgentChoreography, useChangedKeys } from "./live-agent-choreography";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

const MotionRow = motion.create(TableRow);

type RoleFilter = "all" | "needs_meaning" | "unconfirmed" | "outcome" | "measure" | "unit" | "time" | "unassigned";

const ID_LIKE_PATTERN = /(^id$|_id$|^uuid$|_uuid$|^guid$|_key$)/i;

function extractSamples(previewRows: readonly (readonly unknown[])[], colIndex: number): string[] {
  if (colIndex < 0 || previewRows.length === 0) return [];
  const seen = new Set<string>();
  const samples: string[] = [];
  for (const row of previewRows) {
    const raw = row[colIndex];
    if (raw === null || raw === undefined) continue;
    const text = String(raw).trim();
    if (!text || text === "…" || text === "...") continue;
    if (seen.has(text)) continue;
    seen.add(text);
    samples.push(text.length > 22 ? `${text.slice(0, 21)}…` : text);
    if (samples.length >= 3) break;
  }
  return samples;
}

function typeVisual(type: string | null): { icon: typeof Hash; tone: string; label: string } {
  const lower = (type ?? "").toLowerCase();
  if (lower.includes("int") || lower.includes("num") || lower.includes("float") || lower.includes("dec")) {
    return {
      icon: Hash,
      tone: "border-sky-500/20 bg-sky-500/8 text-sky-700 dark:text-sky-300",
      label: type ?? "number",
    };
  }
  if (lower.includes("date") || lower.includes("time")) {
    return {
      icon: Calendar,
      tone: "border-teal-500/20 bg-teal-500/8 text-teal-700 dark:text-teal-300",
      label: type ?? "datetime",
    };
  }
  if (lower.includes("bool")) {
    return {
      icon: Check,
      tone: "border-emerald-500/20 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300",
      label: type ?? "boolean",
    };
  }
  return {
    icon: Type,
    tone: "border-violet-500/20 bg-violet-500/8 text-violet-700 dark:text-violet-300",
    label: type ?? "text",
  };
}

function roleLabel(role: string, isOutcome: boolean): string {
  if (isOutcome) return "Outcome";
  if (role === "unit") return "Unit / ID";
  if (role === "measure") return "Measure";
  if (role === "time") return "Time";
  if (role === "unassigned") return "Unassigned";
  return role;
}

export function ColumnReview({
  controller,
  liveAgent,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
}) {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [search, setSearch] = useState("");
  const [understandingOpen, setUnderstandingOpen] = useState(true);
  const {
    dictionary,
    dictionaryLoading,
    dictionaryError,
    retryDictionary,
    columns,
    schema,
    previewRows,
    allFindings,
    declaredOutcome,
    handleHeaderClick,
    handleConfirmRole,
    understandBusy,
    focusedColumn,
    reducedMotion,
    canWrite,
    context,
    forbiddenColumns,
    sortedSteps,
  } = controller;

  const entries = useMemo(() => new Map(dictionary?.columns.map((entry) => [entry.column, entry])), [dictionary]);
  const schemaTypes = useMemo(() => new Map((schema?.columns ?? []).map((c) => [c.name, c.type])), [schema]);
  const forbiddenSet = useMemo(() => new Set(forbiddenColumns), [forbiddenColumns]);
  const findingCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of allFindings) {
      for (const col of f.columns) {
        counts.set(col, (counts.get(col) ?? 0) + 1);
      }
    }
    return counts;
  }, [allFindings]);

  const names = useMemo(() => (columns.length ? columns : Array.from(entries.keys())), [columns, entries]);

  const rows = useMemo(() => {
    return names.map((name, index) => {
      const entry = entries.get(name);
      const isOutcome = name === declaredOutcome;
      const isForbidden = forbiddenSet.has(name);
      const effectiveRole = isOutcome ? "outcome" : (entry?.role ?? "unassigned");
      const confirmed = Boolean(entry?.confirmed_by);
      const hasMeaning = Boolean(entry?.meaning?.trim());
      const samples = extractSamples(previewRows, columns.indexOf(name) >= 0 ? columns.indexOf(name) : index);
      const type = schemaTypes.get(name) ?? null;
      const findings = findingCounts.get(name) ?? 0;
      const conflict =
        isOutcome &&
        (ID_LIKE_PATTERN.test(name) || Boolean(entry?.meaning && /conflict|identifier/i.test(entry.meaning)));
      return {
        name,
        entry,
        isOutcome,
        isForbidden,
        effectiveRole,
        confirmed,
        hasMeaning,
        samples,
        type,
        findings,
        conflict,
      };
    });
  }, [names, entries, declaredOutcome, forbiddenSet, previewRows, columns, schemaTypes, findingCounts]);

  const rowChangeEntries = useMemo(
    () =>
      rows.map((r) => ({
        key: r.name,
        sig: `${r.effectiveRole}:${r.confirmed ? "1" : "0"}:${r.entry?.meaning ?? ""}:${r.entry?.unit ?? ""}`,
      })),
    [rows],
  );
  const justUpdatedCols = useChangedKeys(rowChangeEntries, 1800);

  const counts = useMemo(() => {
    let confirmed = 0;
    let described = 0;
    let outcome = 0;
    let measure = 0;
    let unit = 0;
    let time = 0;
    let unassigned = 0;
    for (const r of rows) {
      if (r.confirmed) confirmed += 1;
      if (r.hasMeaning) described += 1;
      if (r.effectiveRole === "outcome") outcome += 1;
      else if (r.effectiveRole === "measure") measure += 1;
      else if (r.effectiveRole === "unit") unit += 1;
      else if (r.effectiveRole === "time") time += 1;
      else unassigned += 1;
    }
    return {
      all: rows.length,
      confirmed,
      described,
      needsMeaning: rows.length - described,
      unconfirmed: rows.length - confirmed,
      outcome,
      measure,
      unit,
      time,
      unassigned,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (roleFilter === "needs_meaning" && r.hasMeaning) return false;
      if (roleFilter === "unconfirmed" && r.confirmed) return false;
      if (
        roleFilter !== "all" &&
        roleFilter !== "unconfirmed" &&
        roleFilter !== "needs_meaning" &&
        r.effectiveRole !== roleFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.entry?.meaning ?? "").toLowerCase().includes(q) ||
        (r.entry?.unit ?? "").toLowerCase().includes(q) ||
        r.samples.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [rows, roleFilter, search]);

  if (dictionaryError) {
    return (
      <div className="p-5">
        <Button variant="outline" size="sm" onClick={() => void retryDictionary()}>
          Retry loading dictionary
        </Button>
      </div>
    );
  }
  if (dictionaryLoading) {
    return (
      <div className="flex flex-col gap-3 p-5 sm:px-8">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  const needsDefinitions = names.some((name) => !entries.has(name) || !entries.get(name)?.meaning?.trim());
  const conflictRow = rows.find((r) => r.conflict);
  const confirmedPct = counts.all > 0 ? Math.round((counts.confirmed / counts.all) * 100) : 0;
  const proposedOnlyPct =
    counts.all > 0 ? Math.max(0, Math.round(((counts.described - counts.confirmed) / counts.all) * 100)) : 0;
  const approvedSteps = sortedSteps.filter((s) => s.state === "approved").length;
  const sourceDocsCount = dictionary?.documents.length ?? 0;
  const hasDocumentedEvidence = sourceDocsCount > 0 || (context?.evidence.length ?? 0) > 0;
  const ds = context?.datasheet;
  const dataGenText = [ds?.collection, ds?.sampling].filter((v) => v && v !== "unknown").join(" · ");
  const envText = [ds?.purpose, ds?.time_and_place].filter((v) => v && v !== "unknown").join(" · ");
  const unitText = ds?.unit_of_observation && ds.unit_of_observation !== "unknown" ? ds.unit_of_observation : null;
  const intendedText = ds?.intended_uses && ds.intended_uses !== "unknown" ? ds.intended_uses : null;

  const hasContext = Boolean(context?.domain);
  const hasUnit = Boolean(unitText);
  const allDescribed = counts.all > 0 && counts.described === counts.all;

  const isDocsStage = Boolean(liveAgent?.working && liveAgent.activeStageId === "docs");
  const isOutcomeStage = Boolean(liveAgent?.working && liveAgent.activeStageId === "outcome");
  const isTableStage = Boolean(
    liveAgent?.working && (liveAgent.activeStageId === "schema" || liveAgent.activeStageId === "roles"),
  );
  const activeStageRing =
    liveAgent?.actor === "critic"
      ? "border-violet-500/40 ring-1 ring-violet-500/20"
      : "border-sky-500/40 ring-1 ring-sky-500/20";

  const filterChips: { value: RoleFilter; label: string; count: number; dot?: string }[] = [
    { value: "all", label: "All", count: counts.all },
    ...(counts.needsMeaning > 0
      ? [{ value: "needs_meaning" as const, label: "Needs meaning", count: counts.needsMeaning, dot: "bg-amber-500" }]
      : []),
    ...(counts.unconfirmed > 0 && counts.unconfirmed !== counts.needsMeaning
      ? [{ value: "unconfirmed" as const, label: "Unconfirmed", count: counts.unconfirmed, dot: "bg-sky-500" }]
      : []),
    ...(counts.outcome > 0
      ? [{ value: "outcome" as const, label: "Outcome", count: counts.outcome, dot: "bg-sky-500" }]
      : []),
    ...(counts.measure > 0
      ? [{ value: "measure" as const, label: "Measure", count: counts.measure, dot: "bg-teal-500" }]
      : []),
    ...(counts.unit > 0
      ? [{ value: "unit" as const, label: "Unit / ID", count: counts.unit, dot: "bg-indigo-500" }]
      : []),
    ...(counts.time > 0 ? [{ value: "time" as const, label: "Time", count: counts.time, dot: "bg-cyan-500" }] : []),
    ...(counts.unassigned > 0
      ? [{ value: "unassigned" as const, label: "Unassigned", count: counts.unassigned, dot: "bg-muted-foreground/50" }]
      : []),
  ];

  const briefFields = [
    {
      label: "Domain",
      value: context?.domain || null,
      empty: "Awaiting domain context",
    },
    {
      label: "One row represents",
      value: unitText,
      empty: "Awaiting observation unit",
    },
    {
      label: "Source & generation",
      value: dataGenText || envText || null,
      empty: "No provenance recorded yet",
    },
    {
      label: "Lineage",
      value:
        approvedSteps > 0
          ? `Cleaned (${approvedSteps} ${approvedSteps === 1 ? "step" : "steps"} applied)`
          : "Original intake intact",
      empty: "",
    },
  ];

  return (
    <section aria-label="Column dictionary" className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-4 sm:px-8">
      {/* Unified Dataset Brief Card with live readiness pills */}
      <Collapsible
        open={understandingOpen}
        onOpenChange={setUnderstandingOpen}
        className={cn(
          "overflow-hidden rounded-xl border border-border/80 bg-card transition-all",
          isDocsStage && activeStageRing,
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/25 px-4 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <BookOpen className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <h3 className="font-semibold text-foreground text-xs">Dataset brief</h3>
            {context?.certainty ? (
              <Badge
                variant="secondary"
                className={cn(
                  "h-5 px-2 text-[10.5px] capitalize",
                  context.certainty === "settled" ? dswTone.complete : dswTone.attention,
                )}
              >
                {context.certainty}
              </Badge>
            ) : (
              <Badge variant="outline" className="h-5 border-dashed px-2 text-[10.5px] text-muted-foreground">
                Pending context
              </Badge>
            )}
            {context && (
              <Badge variant="outline" className="h-5 gap-1 bg-background px-2 text-[10.5px] text-muted-foreground">
                <FileText className="size-3" aria-hidden />
                {hasDocumentedEvidence ? "Documented" : "Inferred"}
              </Badge>
            )}
            {isDocsStage && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Step 3 exit checklist summary */}
            <ul className="hidden items-center gap-1.5 sm:flex" aria-label="Understand readiness">
              <li
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
                  hasContext
                    ? "border-emerald-500/25 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300"
                    : "border-border/70 bg-background text-muted-foreground",
                )}
              >
                {hasContext ? (
                  <Check className="size-2.5" aria-hidden />
                ) : (
                  <span className="size-1.5 rounded-full bg-amber-500/70" />
                )}
                Context
              </li>
              <li
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
                  hasUnit
                    ? "border-emerald-500/25 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300"
                    : "border-border/70 bg-background text-muted-foreground",
                )}
              >
                {hasUnit ? (
                  <Check className="size-2.5" aria-hidden />
                ) : (
                  <span className="size-1.5 rounded-full bg-amber-500/70" />
                )}
                Row unit
              </li>
              <li
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums",
                  allDescribed
                    ? "border-emerald-500/25 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300"
                    : "border-border/70 bg-background text-muted-foreground",
                )}
              >
                {allDescribed ? (
                  <Check className="size-2.5" aria-hidden />
                ) : (
                  <span className="size-1.5 rounded-full bg-amber-500/70" />
                )}
                {counts.described}/{counts.all} defined
              </li>
            </ul>

            <CollapsibleTrigger asChild>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6 gap-1 px-1.5 text-muted-foreground text-xs"
              >
                <span>{understandingOpen ? "Hide" : "Show"}</span>
                <ChevronDown
                  className={cn("size-3.5 transition-transform", understandingOpen && "rotate-180")}
                  aria-hidden
                />
              </Button>
            </CollapsibleTrigger>
          </div>
        </div>

        <CollapsibleContent>
          <div className="grid grid-cols-1 divide-y divide-border/60 border-t border-border/60 text-xs sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            {briefFields.map((field) => (
              <div key={field.label} className="flex flex-col gap-1 px-4 py-3">
                <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">
                  {field.label}
                </span>
                {field.value ? (
                  <span className="line-clamp-2 font-medium text-foreground leading-snug" title={field.value}>
                    {field.value}
                  </span>
                ) : (
                  <span className="text-muted-foreground/75 text-[11.5px] leading-snug">{field.empty}</span>
                )}
              </div>
            ))}
          </div>

          {(intendedText || forbiddenColumns.length > 0 || context?.certainty === "uncertain") && (
            <div className="flex flex-wrap items-start gap-2.5 border-t border-border/60 bg-muted/15 px-4 py-2.5 text-xs">
              {intendedText && (
                <div className="flex min-w-52 flex-1 flex-col gap-0.5">
                  <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">
                    Intended uses &amp; caveats
                  </span>
                  <span className="text-foreground/90 leading-snug">{intendedText}</span>
                </div>
              )}

              {forbiddenColumns.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/[0.06] px-2.5 py-1.5 dark:border-rose-400/25 dark:bg-rose-400/[0.08]">
                  <span className="flex items-center gap-1 font-medium text-[11px] text-rose-800 dark:text-rose-200">
                    <Ban className="size-3" aria-hidden />
                    Excluded (leakage)
                  </span>
                  {forbiddenColumns.map((col) => (
                    <Badge key={col} variant="outline" className="h-5 bg-background font-mono text-[10.5px]">
                      {col}
                    </Badge>
                  ))}
                </div>
              )}

              {context?.certainty === "uncertain" && (
                <div className="flex min-w-52 flex-1 items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-2.5 py-1.5 text-amber-950 dark:border-amber-400/25 dark:text-amber-200">
                  <HelpCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span className="leading-snug">
                    <strong className="font-medium">Open unknowns: </strong>
                    {context.reason ||
                      context.alternatives.map((a) => a.reading).join("; ") ||
                      "Some domain assumptions could not be confirmed from source documents."}
                  </span>
                </div>
              )}
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>

      {/* Role conflict callout */}
      {conflictRow && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs">
          <span className="flex min-w-0 items-center gap-2 text-amber-950 dark:text-amber-200">
            <AlertTriangle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
            <span>
              <strong className="font-mono text-foreground">{conflictRow.name}</strong> is set as Outcome, but looks
              like an identifier.
            </span>
          </span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => handleHeaderClick(conflictRow.name)}
            className="h-6 px-2 text-amber-900 text-xs hover:bg-amber-500/15 dark:text-amber-200"
          >
            Review {conflictRow.name}
          </Button>
        </div>
      )}

      {/* Structured Column Dictionary Card */}
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/80 bg-card transition-all",
          isTableStage && activeStageRing,
        )}
      >
        {/* Toolbar header */}
        <div className="flex flex-col gap-2.5 border-b border-border/70 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              {declaredOutcome ? (
                <button
                  type="button"
                  onClick={() => handleHeaderClick(declaredOutcome)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11.5px] font-medium transition-all hover:opacity-90",
                    conflictRow ? dswTone.attention : dswTone.analysis,
                    isOutcomeStage && "ring-2 ring-sky-500/35",
                  )}
                >
                  {conflictRow ? (
                    <AlertTriangle className="size-3 shrink-0" aria-hidden />
                  ) : (
                    <Target className="size-3 shrink-0" aria-hidden />
                  )}
                  <span>Target: {declaredOutcome}</span>
                </button>
              ) : (
                <Badge variant="secondary" className={dswTone.attention}>
                  No target column
                </Badge>
              )}

              {/* Segmented completion progress bar */}
              <div className="flex items-center gap-2 text-xs">
                <div className="flex h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
                  {confirmedPct > 0 && (
                    <div
                      className="h-full bg-emerald-500 transition-[width] duration-300"
                      style={{ width: `${confirmedPct}%` }}
                    />
                  )}
                  {proposedOnlyPct > 0 && (
                    <div
                      className="h-full bg-sky-500/75 transition-[width] duration-300"
                      style={{ width: `${proposedOnlyPct}%` }}
                    />
                  )}
                </div>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  <AnimatedNumber value={counts.described} duration={450} />/{counts.all} described
                  {counts.confirmed > 0 ? ` · ${counts.confirmed} confirmed` : ""}
                </span>
              </div>

              {isTableStage && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {needsDefinitions && canWrite && (
                <Button
                  size="xs"
                  variant={controller.onRequestDefinitions ? "outline" : "ghost"}
                  disabled={!controller.onRequestDefinitions}
                  onClick={controller.onRequestDefinitions}
                  title={
                    controller.onRequestDefinitions
                      ? "Ask the Data agent to propose missing column meanings, units, and roles"
                      : "Wait for the current turn or open question to finish first"
                  }
                  className="h-7 gap-1.5 text-xs"
                >
                  <Wand2 className="size-3.5 text-sky-600 dark:text-sky-400" aria-hidden />
                  <span>{liveAgent?.working ? "Drafting meanings…" : "Propose meanings"}</span>
                </Button>
              )}
              <div className="relative w-44 sm:w-52">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Search ${counts.all} columns…`}
                  aria-label="Filter columns"
                  className="h-7 bg-background pl-8 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Filter pills */}
          <fieldset className="flex flex-wrap items-center gap-1.5" aria-label="Filter by column role">
            {filterChips.map((chip) => {
              const active = roleFilter === chip.value;
              return (
                <button
                  key={chip.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRoleFilter(chip.value)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                    active
                      ? "border-foreground/30 bg-foreground text-background"
                      : "border-border/75 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  {chip.dot && (
                    <span className={cn("size-1.5 rounded-full", active ? "bg-background/80" : chip.dot)} aria-hidden />
                  )}
                  <span>{chip.label}</span>
                  <span className={cn("font-mono text-[10px] tabular-nums", active ? "opacity-80" : "opacity-65")}>
                    {chip.count}
                  </span>
                </button>
              );
            })}
          </fieldset>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          {filteredRows.length === 0 ? (
            <p className="px-4 py-10 text-center text-muted-foreground text-xs">
              {names.length === 0 ? "No column metadata available." : "No columns match the current filter."}
            </p>
          ) : (
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="bg-muted/30 hover:bg-muted/30">
                  <TableHead className="sticky top-0 z-10 w-[26%] bg-muted/95 pl-4 text-[11px] font-medium backdrop-blur">
                    Column
                  </TableHead>
                  <TableHead className="sticky top-0 z-10 w-[26%] bg-muted/95 text-[11px] font-medium backdrop-blur">
                    Sample values
                  </TableHead>
                  <TableHead className="sticky top-0 z-10 bg-muted/95 text-[11px] font-medium backdrop-blur">
                    Meaning &amp; unit
                  </TableHead>
                  <TableHead className="sticky top-0 z-10 w-44 bg-muted/95 pr-4 text-right text-[11px] font-medium backdrop-blur">
                    Role
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRows.map(
                  (
                    {
                      name,
                      entry,
                      isOutcome,
                      isForbidden,
                      effectiveRole,
                      confirmed,
                      hasMeaning,
                      samples,
                      type,
                      findings,
                      conflict,
                    },
                    idx,
                  ) => {
                    const selected = focusedColumn === name;
                    const isSpotlit =
                      Boolean(liveAgent?.working && liveAgent.focusedColumns.includes(name)) ||
                      (isOutcome && isOutcomeStage);
                    const isJustUpdated = justUpdatedCols.has(name);
                    const tv = typeVisual(type);
                    const TypeIcon = tv.icon;
                    return (
                      <MotionRow
                        key={name}
                        initial={reducedMotion ? false : { opacity: 0, y: 3 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { duration: 0.18, delay: Math.min(idx, 10) * 0.014, ease: [0.16, 1, 0.3, 1] }
                        }
                        onClick={() => handleHeaderClick(name)}
                        className={cn(
                          "group cursor-pointer transition-colors hover:bg-muted/30",
                          isSpotlit &&
                            (liveAgent?.actor === "critic"
                              ? "bg-violet-500/[0.08] ring-1 ring-inset ring-violet-500/30"
                              : "bg-sky-500/[0.08] ring-1 ring-inset ring-sky-500/30"),
                          isJustUpdated && !isSpotlit && "bg-emerald-500/[0.08]",
                          selected && !isSpotlit && !isJustUpdated && "bg-sky-500/[0.06]",
                          conflict && !selected && !isSpotlit && "bg-amber-500/[0.05]",
                        )}
                      >
                        {/* Column + Color-coded Type + Findings */}
                        <TableCell className="py-2.5 pl-4 align-middle">
                          <div className="flex flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="break-all font-mono font-semibold text-foreground">{name}</span>
                              {isSpotlit && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
                              {isJustUpdated && !isSpotlit && (
                                <Badge variant="outline" className={cn("h-4 px-1.5 text-[9.5px]", dswTone.complete)}>
                                  Updated
                                </Badge>
                              )}
                              {conflict && (
                                <AlertTriangle
                                  className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                                  aria-label="Role conflict"
                                />
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded border px-1.5 py-px font-mono text-[10px]",
                                  tv.tone,
                                )}
                              >
                                <TypeIcon className="size-2.5 shrink-0" aria-hidden />
                                {tv.label}
                              </span>
                              {findings > 0 && (
                                <span className="inline-flex items-center rounded border border-amber-500/20 bg-amber-500/8 px-1.5 py-px font-mono text-[10px] text-amber-800 dark:text-amber-300">
                                  {findings} {findings === 1 ? "finding" : "findings"}
                                </span>
                              )}
                            </div>
                          </div>
                        </TableCell>

                        {/* Real Sample Values */}
                        <TableCell className="py-2.5 align-middle">
                          {samples.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {samples.map((val) => {
                                const isMasked = val === "[REDACTED]";
                                return (
                                  <span
                                    key={val}
                                    className={cn(
                                      "max-w-36 truncate rounded-md border px-1.5 py-0.5 font-mono text-[10.5px]",
                                      isMasked
                                        ? "border-dashed border-border bg-muted/60 text-muted-foreground"
                                        : "border-border/70 bg-muted/35 text-foreground/85",
                                    )}
                                    title={val}
                                  >
                                    {val}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-muted-foreground/60">—</span>
                          )}
                        </TableCell>

                        {/* Meaning & Unit */}
                        <TableCell className="py-2.5 align-middle whitespace-normal">
                          {hasMeaning ? (
                            <div className="flex flex-col gap-1">
                              <p
                                title={entry?.meaning ?? undefined}
                                className="line-clamp-2 text-foreground/90 leading-relaxed"
                              >
                                {entry?.meaning}
                              </p>
                              {entry?.unit && (
                                <span className="w-fit rounded border border-border/70 bg-muted/50 px-1.5 py-px font-mono text-[10px] text-muted-foreground">
                                  unit: {entry.unit}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 text-muted-foreground/65">
                              <span>—</span>
                              <span className="text-[11px] opacity-0 transition-opacity group-hover:opacity-100">
                                Click to describe
                              </span>
                            </div>
                          )}
                        </TableCell>

                        {/* Role + 1-click Confirm */}
                        <TableCell className="py-2.5 pr-4 align-middle text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isForbidden ? (
                              <Badge
                                variant="secondary"
                                className={cn("h-5 gap-1 px-2 text-[10.5px]", dswTone.rejected)}
                              >
                                <Ban className="size-2.5" aria-hidden />
                                Excluded
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className={cn("h-5 px-2 text-[10.5px] font-medium", columnRoleTone(effectiveRole))}
                              >
                                {roleLabel(effectiveRole, isOutcome)}
                              </Badge>
                            )}

                            {confirmed ? (
                              <span
                                className="inline-flex size-6 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                                title="Role confirmed"
                              >
                                <CheckCircle2 className="size-3.5" aria-label="Confirmed" />
                              </span>
                            ) : canWrite && entry && entry.role && entry.role !== "unassigned" ? (
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="outline"
                                disabled={understandBusy}
                                aria-label={`Confirm ${name} as ${entry.role}`}
                                title={`Confirm ${name} as ${entry.role}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleConfirmRole(name, entry.role as ColumnRole);
                                }}
                                className="size-6 rounded-full hover:border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-700 dark:hover:text-emerald-300"
                              >
                                <Check className="size-3" />
                              </Button>
                            ) : null}

                            <ChevronRight
                              className="size-3.5 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground/70"
                              aria-hidden
                            />
                          </div>
                        </TableCell>
                      </MotionRow>
                    );
                  },
                )}
              </TableBody>
            </Table>
          )}
        </div>
      </div>
    </section>
  );
}
