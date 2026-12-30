"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { ArrowRight, ChevronRight, ExternalLink, Layers, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isActionableDiagnoseFinding } from "@/lib/api/services/dsw";
import { NON_PROBLEM_KINDS } from "@/lib/api/services/dsw/studio-summary";

import { WorkspaceAskButton } from "../../../workspace-ask";
import { CoveragePanel } from "../../workflow/phase-4-diagnose/coverage-panel";
import { plainCheckName } from "../check-names";
import { computeStackFileComparison } from "../collection-provenance";
import { DswLiveActionStrip, DswLiveScanBeam } from "../dsw-live-blueprints";
import {
  computeCategoricalStats,
  computeDateStats,
  computeNumericStats,
  inferColumnKind,
  isEmptyCell,
  TypeCompositionBar,
} from "../eda-visuals";
import { findingName, isTableWide, problemSummary } from "../finding-summary";
import type { LiveAgentChoreography } from "../live-agent-choreography";
import { StoryNarratorBar, StoryReplayButton, useGuidedStory } from "../result-story";
import type { DataSheetWorkspaceController } from "../use-data-sheet-workspace";
import { formatMaybeInt, SceneBarRow, SceneDetailDialog, SceneKpiBand, SceneSectionBox } from "./scene-shared";

type ProfileFilter = "all" | "numeric" | "categorical" | "gaps";

function formatCompactNum(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1000) return Math.round(n).toLocaleString("en-US");
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1);
}

function MiniDistribution({
  numeric,
  categorical,
  date,
}: {
  numeric: ReturnType<typeof computeNumericStats>;
  categorical: ReturnType<typeof computeCategoricalStats>;
  date: ReturnType<typeof computeDateStats>;
}) {
  if (numeric && numeric.bins.length > 0) {
    const peak = Math.max(1, ...numeric.bins);
    return (
      <div
        role="img"
        className="flex h-6 w-28 items-end gap-[2px] border-border/70 border-b pb-[2px]"
        aria-label={`Numeric distribution from ${formatCompactNum(numeric.min)} to ${formatCompactNum(numeric.max)}`}
      >
        {numeric.bins.map((count, i) => {
          const pct = count === 0 ? 0 : Math.max(12, Math.round((count / peak) * 100));
          return (
            <span
              key={i}
              className={cn(
                "flex-1 rounded-t-[2px]",
                count === 0 ? "h-[2px] bg-muted/60" : "bg-teal-600/75 dark:bg-teal-400/75",
              )}
              style={count === 0 ? undefined : { height: `${pct}%` }}
            />
          );
        })}
      </div>
    );
  }

  if (categorical && categorical.top.length > 0) {
    const fills = [
      "bg-teal-600/80 dark:bg-teal-400/80",
      "bg-sky-500/75 dark:bg-sky-400/75",
      "bg-indigo-400/70 dark:bg-indigo-400/65",
      "bg-muted-foreground/35",
    ];
    const topSum = categorical.top.reduce((acc, item) => acc + item.share, 0);
    const otherShare = Math.max(0, 1 - topSum);
    return (
      <div className="flex w-28 flex-col gap-1">
        <div
          role="img"
          className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
          aria-label={`${categorical.unique} distinct categories`}
        >
          {categorical.top.slice(0, 3).map((item, idx) => (
            <span
              key={item.label}
              title={`${item.label}: ${Math.round(item.share * 100)}%`}
              className={cn("h-full", fills[idx] ?? fills[3])}
              style={{ width: `${Math.max(4, item.share * 100)}%` }}
            />
          ))}
          {otherShare > 0.01 && (
            <span className="h-full bg-muted-foreground/25" style={{ width: `${otherShare * 100}%` }} />
          )}
        </div>
        {categorical.unique === 1 && (
          <span className="font-mono text-[10px] text-amber-700 dark:text-amber-300">constant in preview</span>
        )}
      </div>
    );
  }

  if (date) {
    return (
      <div
        role="img"
        className="flex w-28 items-center gap-1"
        aria-label={`Date span ${date.minLabel} to ${date.maxLabel}`}
      >
        <span className="size-1.5 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" />
        <span className="h-[2px] flex-1 rounded-full bg-teal-600/45 dark:bg-teal-400/45" />
        <span className="size-1.5 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" />
      </div>
    );
  }

  return <span className="font-mono text-[11px] text-muted-foreground/50">—</span>;
}

export function SurveyScene({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable: (column: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [profileFilter, setProfileFilter] = useState<ProfileFilter>("all");
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [selectedCol, setSelectedCol] = useState<string | null>(null);

  const {
    columns,
    previewRows,
    schema,
    dictionary,
    allFindings,
    evaluatedFindings,
    declaredOutcome,
    forbiddenColumns,
    coverage,
    totalRows,
    onSelectPhase,
    studioSummary,
    previewMaskingApplied,
    collectionProvenance,
  } = controller;

  const stackComparison = useMemo(
    () => computeStackFileComparison(collectionProvenance, columns, previewRows),
    [collectionProvenance, columns, previewRows],
  );
  const stackComparisonHasUnseenFiles = stackComparison.some((item) => item.previewRowCount === 0);

  const survey = studioSummary?.survey ?? null;
  const summaryDictMap = useMemo(
    () => new Map((studioSummary?.dictionary.columns ?? []).map((c) => [c.column, c])),
    [studioSummary?.dictionary.columns],
  );
  const dictMap = useMemo(() => new Map((dictionary?.columns ?? []).map((c) => [c.column, c])), [dictionary]);
  const schemaMap = useMemo(() => new Map((schema?.columns ?? []).map((c) => [c.name, c])), [schema]);
  const forbiddenSet = useMemo(() => new Set(forbiddenColumns), [forbiddenColumns]);

  const colProfiles = useMemo(() => {
    return columns.map((name, idx) => {
      const schemaCol = schemaMap.get(name);
      const summaryEntry = summaryDictMap.get(name);
      const dictEntry = dictMap.get(name);
      const values = previewRows.map((row) => row[idx]);
      const kind = inferColumnKind(name, schemaCol?.type, previewRows, idx);
      const isMasked = (value: unknown) => ["[REDACTED]", "...", "\u2026"].includes(String(value).trim());
      const maskedCount = values.filter(isMasked).length;
      const missingCount = values.filter((value) => !isMasked(value) && isEmptyCell(value)).length;
      const numeric = kind === "numeric" ? computeNumericStats(previewRows, idx) : null;
      const categorical =
        kind === "categorical" || kind === "boolean" ? computeCategoricalStats(previewRows, idx) : null;
      const date = kind === "date" ? computeDateStats(previewRows, idx) : null;

      const samples: string[] = [];
      const seen = new Set<string>();
      for (const raw of values) {
        if (isMasked(raw) || isEmptyCell(raw)) continue;
        const text = String(raw).trim();
        if (!text || text === "…" || seen.has(text)) continue;
        seen.add(text);
        samples.push(text.length > 22 ? `${text.slice(0, 21)}…` : text);
        if (samples.length >= 3) break;
      }

      const role =
        name === declaredOutcome
          ? "Target"
          : forbiddenSet.has(name)
            ? "Excluded"
            : summaryEntry?.role || dictEntry?.role || "Predictor";

      const colFindings = evaluatedFindings.filter(
        (ef) => ef.finding.columns.includes(name) && !isTableWide(ef.finding, columns.length),
      );
      return {
        name,
        type: schemaCol?.type ?? kind,
        kind,
        role,
        meaningShort: summaryEntry?.display?.meaning ?? summaryEntry?.meaning ?? dictEntry?.meaning ?? null,
        meaningFull: summaryEntry?.meaning ?? dictEntry?.meaning ?? null,
        unit: summaryEntry?.unit ?? dictEntry?.unit ?? null,
        missingCount,
        maskedCount,
        numeric,
        categorical,
        date,
        samples,
        findings: colFindings,
      };
    });
  }, [columns, schemaMap, summaryDictMap, dictMap, previewRows, declaredOutcome, forbiddenSet, evaluatedFindings]);

  const typedColumnSpecs = useMemo(
    () => columns.map((name) => ({ name, type: schemaMap.get(name)?.type ?? null })),
    [columns, schemaMap],
  );

  const columnsWithGaps = useMemo(() => colProfiles.filter((c) => c.missingCount > 0).length, [colProfiles]);

  // The survey's own counts mix in what the checks only recorded about the outcome.
  const problems = useMemo(
    () => (studioSummary ? problemSummary(studioSummary.diagnose, columns.length) : null),
    [studioSummary, columns.length],
  );

  const checkBars = useMemo(() => {
    if (problems) {
      return problems.byCheck.slice(0, 6).map(({ name, count }) => ({ key: name, label: name, count }));
    }
    const countsByCheck = new Map<string, Set<string>>();
    for (const f of allFindings) {
      if (NON_PROBLEM_KINDS.has(f.kind) || f.source === "rejected") continue;
      const checkName = f.check || f.kind || "other";
      const set = countsByCheck.get(checkName) ?? new Set<string>();
      for (const col of f.columns) set.add(col);
      if (f.columns.length === 0) set.add("__table__");
      countsByCheck.set(checkName, set);
    }
    return Array.from(countsByCheck.entries())
      .map(([key, set]) => ({ key, label: plainCheckName(key), count: set.size }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [problems, allFindings]);

  const fallbackHealth = useMemo(() => {
    const total = evaluatedFindings.length;
    const treated = evaluatedFindings.filter((ef) => ef.disposition.kind === "treated_by").length;
    const signals = evaluatedFindings.filter((ef) => ef.disposition.kind === "signal").length;
    const open = evaluatedFindings.filter((ef) => ef.disposition.needsReview).length;
    const classified = total - open;
    return {
      headline: total === 0 ? "No active quality issues recorded" : `${classified} of ${total} findings settled`,
      subline:
        total === 0
          ? "Review column profiles below or move to Diagnose to inspect checks."
          : `${treated} cleaned · ${signals} not an error · ${open} waiting for a decision.`,
    };
  }, [evaluatedFindings]);

  const diagnoseSummary = studioSummary?.diagnose;
  const actionableFindingsCount =
    diagnoseSummary?.total ??
    (typeof survey?.findings === "number"
      ? survey.findings
      : allFindings.filter((f) => isActionableDiagnoseFinding(f)).length);

  const rowCount = survey?.rows ?? (totalRows > 0 ? totalRows : null);
  const colCount = survey?.columns ?? (columns.length > 0 ? columns.length : (schema?.columns?.length ?? null));
  const affectedColumnsCount =
    survey && problems
      ? problems.columns
      : colProfiles.filter((c) => c.findings.length > 0).length > 0
        ? colProfiles.filter((c) => c.findings.length > 0).length
        : null;

  const checksRanLabel = useMemo(() => {
    if (coverage && Array.isArray(coverage.entries) && coverage.entries.length > 0) {
      const checkedCount = coverage.entries.filter((e) => e.state === "checked").length;
      return `${checkedCount} of ${coverage.entries.length} checks ran`;
    }
    if (typeof survey?.clear === "number" && typeof survey?.skipped === "number") {
      const ran = (survey.findings ?? 0) + survey.clear;
      return `${ran} checks ran · ${survey.skipped} skipped`;
    }
    return "Check coverage";
  }, [coverage, survey]);

  const profileCounts = useMemo(() => {
    let numeric = 0;
    let categorical = 0;
    let gaps = 0;
    for (const c of colProfiles) {
      if (c.kind === "numeric") numeric += 1;
      else if (c.kind === "categorical" || c.kind === "boolean") categorical += 1;
      if (c.missingCount > 0) gaps += 1;
    }
    return { all: colProfiles.length, numeric, categorical, gaps };
  }, [colProfiles]);

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return colProfiles.filter((c) => {
      if (profileFilter === "numeric" && c.kind !== "numeric") return false;
      if (profileFilter === "categorical" && c.kind !== "categorical" && c.kind !== "boolean") return false;
      if (profileFilter === "gaps" && c.missingCount === 0) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.type.toLowerCase().includes(q) ||
        (c.meaningFull ?? "").toLowerCase().includes(q)
      );
    });
  }, [colProfiles, profileFilter, search]);

  const activeColProfile = selectedCol ? (colProfiles.find((c) => c.name === selectedCol) ?? null) : null;
  const maxBar = Math.max(1, colCount ?? 1, ...checkBars.map((b) => b.count));
  const showSurveyBlueprint = Boolean(liveAgent?.working && !survey && allFindings.length === 0 && !coverage);

  const guided = useGuidedStory({
    scopeKey: `${controller.activeRunId ?? "run"}:survey`,
    total: filteredProfiles.length,
    beatsPerItem: 3,
    beatMs: 300,
    isLive: Boolean(controller.story.live || liveAgent?.working) && !showSurveyBlueprint && previewRows.length > 0,
    reducedMotion: controller.reducedMotion,
    signature: `profiles:${colProfiles.length}:findings:${actionableFindingsCount}`,
  });
  const activeGuidedCol = guided.playing ? (filteredProfiles[guided.activeIndex] ?? null) : null;

  return (
    <div data-dsw-waiting={showSurveyBlueprint} className="@container relative flex min-w-0 flex-col gap-4">
      {liveAgent?.working && <DswLiveActionStrip choreography={liveAgent} reducedMotion={controller.reducedMotion} />}

      {/* 1. 4-tile KPI Band (real numbers only, never fabricating 0 when survey is null) */}
      <SceneKpiBand
        items={[
          { label: "Rows", value: formatMaybeInt(rowCount) },
          { label: "Columns", value: formatMaybeInt(colCount) },
          {
            label: affectedColumnsCount !== null ? "Columns with findings" : "Columns with gaps (preview)",
            value:
              affectedColumnsCount !== null
                ? formatMaybeInt(affectedColumnsCount)
                : previewRows.length > 0
                  ? formatMaybeInt(columnsWithGaps)
                  : "—",
          },
          {
            label: "Quality findings",
            value: survey || allFindings.length > 0 ? formatMaybeInt(actionableFindingsCount) : "—",
          },
        ]}
      />

      {/* 2. Data Health Overview (2 balanced columns) */}
      <SceneSectionBox
        ariaLabel="Data health overview"
        title="Data health"
        className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
        action={
          <Button type="button" size="xs" variant="outline" className="h-7 gap-1" onClick={() => setCoverageOpen(true)}>
            <span>{checksRanLabel}</span>
            <ChevronRight data-icon="inline-end" className="size-3.5" />
          </Button>
        }
      >
        {liveAgent?.working && <DswLiveScanBeam actor={liveAgent.actor} reducedMotion={controller.reducedMotion} />}
        <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2">
          {/* Left: Data types + Verdict */}
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-2">
              <h4 className="font-medium text-foreground text-xs">Data types</h4>
              <TypeCompositionBar columns={typedColumnSpecs} rows={previewRows} />
            </div>

            <div className="border-l-2 border-l-teal-600/70 pl-3 dark:border-l-teal-400/70">
              <p className="font-semibold text-foreground text-xs leading-snug">
                {survey === null && allFindings.length === 0
                  ? "Baseline checks have not finished yet"
                  : diagnoseSummary
                    ? `${diagnoseSummary.classified} of ${diagnoseSummary.total} findings settled`
                    : fallbackHealth.headline}
              </p>
              <p className="mt-1 text-muted-foreground text-xs leading-relaxed">
                {survey === null && allFindings.length === 0
                  ? "Column profiles below come from the current schema and masked preview."
                  : diagnoseSummary
                    ? `${diagnoseSummary.treated} cleaned · ${diagnoseSummary.signals} not an error · ${diagnoseSummary.open} ${controller.diagnoseDone ? "left open" : "waiting for a decision"}.`
                    : fallbackHealth.subline}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-7 gap-1.5"
                onClick={() => onSelectPhase("diagnose")}
              >
                See each finding
                <ArrowRight data-icon="inline-end" className="size-3" />
              </Button>
              <WorkspaceAskButton
                label="Ask about the survey"
                focus={{
                  kind: "phase",
                  label: "Survey",
                  detail: diagnoseSummary
                    ? `${diagnoseSummary.classified} of ${diagnoseSummary.total} findings settled`
                    : fallbackHealth.headline,
                }}
              />
            </div>
          </div>

          {/* Right: Affected columns / findings by check */}
          <div className="flex min-w-0 flex-col gap-2.5">
            <h4 className="font-medium text-foreground text-xs">
              {problems ? "Findings by check" : "Columns affected by each check"}
            </h4>
            {checkBars.length > 0 || liveAgent?.working ? (
              <div className="flex flex-col gap-2">
                {checkBars.map((bar) => (
                  <SceneBarRow key={bar.key} label={bar.label} value={bar.count} max={maxBar} tone="teal" />
                ))}
                {liveAgent?.working && (
                  <div
                    key={`ghost-check-${checkBars.length}`}
                    className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-2.5 rounded-md bg-sky-500/[0.04] px-1.5 py-1"
                  >
                    <Skeleton className="h-3 w-24 rounded" />
                    <Skeleton className="h-2 w-3/5 rounded-full" />
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-sky-700 dark:text-sky-300">
                      <span
                        className={cn("size-1.5 rounded-full bg-sky-500", !controller.reducedMotion && "animate-pulse")}
                        aria-hidden
                      />
                      Checking…
                    </span>
                  </div>
                )}
                {checkBars.length > 0 && (
                  <p className="pt-1 text-[11px] text-muted-foreground">A column can appear in more than one check.</p>
                )}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 px-3 py-4 text-muted-foreground text-xs">
                {survey === null
                  ? "Check breakdown will appear once quality checks finish."
                  : "The checks found no problem in this data."}
              </p>
            )}
            {(diagnoseSummary?.other_results ?? 0) > 0 && (
              <p className="text-[11px] text-muted-foreground">
                {diagnoseSummary?.other_results} more results need nothing from you: checks that came back clear or were
                skipped, and what was measured about the outcome.
              </p>
            )}
          </div>
        </div>
      </SceneSectionBox>

      {/* 2b. Per-file comparison for stacked collections (hidden when there is no stack part) */}
      {stackComparison.length > 0 && (
        <SceneSectionBox
          ariaLabel="Stacked files comparison"
          title="Stacked files comparison"
          subtitle="Compare total rows and preview missingness across files stacked into this table"
          bodyClassName="p-0"
        >
          <div className="overflow-x-auto">
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                  <TableHead className="h-9 pl-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Source file
                  </TableHead>
                  <TableHead className="h-9 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Total rows
                  </TableHead>
                  <TableHead className="h-9 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    In preview
                  </TableHead>
                  <TableHead className="h-9 pr-4 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Missing share (preview)
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stackComparison.map((item) => (
                  <TableRow
                    key={item.resourceName}
                    className={cn(
                      "border-border/60",
                      item.standsOut && "bg-amber-500/[0.06] hover:bg-amber-500/[0.09]",
                    )}
                  >
                    <TableCell className="py-2.5 pl-4 align-middle">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Layers
                          className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                          aria-hidden="true"
                        />
                        <span className="font-mono font-medium text-foreground">{item.label}</span>
                        <Badge variant="outline" className="h-4.5 px-1.5 font-normal text-[10px] whitespace-nowrap">
                          {item.isMain ? "Main table" : "More rows"}
                        </Badge>
                        {item.standsOut && (
                          <Badge
                            variant="outline"
                            className="h-4.5 border-amber-500/45 bg-amber-500/15 px-1.5 font-normal text-[10px] text-amber-900 whitespace-nowrap dark:text-amber-200"
                          >
                            Higher missingness
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="py-2.5 text-right align-middle font-mono tabular-nums">
                      {formatMaybeInt(item.totalRows)}
                    </TableCell>
                    <TableCell className="py-2.5 text-right align-middle font-mono text-muted-foreground tabular-nums">
                      {item.previewRowCount > 0 ? formatMaybeInt(item.previewRowCount) : "0"}
                    </TableCell>
                    <TableCell className="py-2.5 pr-4 text-right align-middle font-mono tabular-nums">
                      {item.missingSharePct !== null ? (
                        <span
                          className={cn(
                            item.standsOut
                              ? "font-semibold text-amber-800 dark:text-amber-300"
                              : item.missingSharePct > 0
                                ? "text-foreground"
                                : "text-muted-foreground/70",
                          )}
                        >
                          {item.missingSharePct.toFixed(1)}%
                          {item.columnsWithMissing > 0 && (
                            <span className="ml-1 font-sans text-[10.5px] font-normal text-muted-foreground">
                              ({item.columnsWithMissing} {item.columnsWithMissing === 1 ? "col" : "cols"})
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="font-sans text-muted-foreground">Not in preview</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {stackComparisonHasUnseenFiles && (
            <p className="border-t px-4 py-2 text-[11px] text-muted-foreground">
              Preview missingness is computed from the first {previewRows.length} rows of the combined table; open Parts
              to inspect files that start further down.
            </p>
          )}
        </SceneSectionBox>
      )}

      {/* 3. Visual Column Profile Table */}
      <SceneSectionBox
        ariaLabel="Column profiles"
        title="Column profiles"
        subtitle={`${previewMaskingApplied ? "Masked preview" : "Preview"} · ${previewRows.length}${
          rowCount !== null ? ` of ${formatMaybeInt(rowCount)}` : ""
        } rows`}
        bodyClassName="p-0"
        action={
          <>
            <StoryReplayButton story={guided} label="Replay" />
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "all" as const, label: "All", count: profileCounts.all },
                  ...(profileCounts.numeric > 0
                    ? [{ id: "numeric" as const, label: "Numeric", count: profileCounts.numeric }]
                    : []),
                  ...(profileCounts.categorical > 0
                    ? [{ id: "categorical" as const, label: "Categorical", count: profileCounts.categorical }]
                    : []),
                  ...(profileCounts.gaps > 0
                    ? [{ id: "gaps" as const, label: "Gaps", count: profileCounts.gaps }]
                    : []),
                ] as const
              ).map((tab) => {
                const active = profileFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setProfileFilter(tab.id)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                      active
                        ? "border-foreground bg-foreground text-background"
                        : "border-border/80 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    <span>{tab.label}</span>
                    <span className={cn("font-mono text-[10px] tabular-nums", active ? "opacity-80" : "opacity-65")}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="relative w-44 sm:w-48">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${colProfiles.length} columns…`}
                aria-label="Search column profiles"
                className="h-7 bg-background pl-8 text-xs"
              />
            </div>
          </>
        }
      >
        {filteredProfiles.length === 0 ? (
          <div className="px-4 py-8 text-center text-muted-foreground text-xs">No matching columns.</div>
        ) : (
          <>
            <StoryNarratorBar story={guided}>
              {activeGuidedCol &&
                (guided.beat === 0 ? (
                  <>
                    Scanning <strong className="font-mono text-foreground">{activeGuidedCol.name}</strong> (
                    {activeGuidedCol.type}) values…
                  </>
                ) : guided.beat === 1 ? (
                  <>
                    Computing distribution for{" "}
                    <strong className="font-mono text-foreground">{activeGuidedCol.name}</strong>
                    {activeGuidedCol.numeric
                      ? ` (${formatCompactNum(activeGuidedCol.numeric.min)} – ${formatCompactNum(activeGuidedCol.numeric.max)})`
                      : activeGuidedCol.categorical
                        ? ` (${activeGuidedCol.categorical.unique} distinct)`
                        : ""}
                  </>
                ) : (
                  <>
                    Profiled <strong className="font-mono text-foreground">{activeGuidedCol.name}</strong> ·{" "}
                    {activeGuidedCol.findings.length > 0
                      ? `${activeGuidedCol.findings.length} ${activeGuidedCol.findings.length === 1 ? "finding" : "findings"} flagged`
                      : "Clean"}
                  </>
                ))}
            </StoryNarratorBar>
            <div className="overflow-x-auto">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                    <TableHead className="h-9 w-[24%] pl-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                      Column
                    </TableHead>
                    <TableHead className="h-9 w-[20%] font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                      Distribution
                    </TableHead>
                    <TableHead className="h-9 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                      Range / Top values
                    </TableHead>
                    <TableHead className="h-9 w-24 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                      Missing
                    </TableHead>
                    <TableHead className="h-9 w-28 pr-4 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                      Findings
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredProfiles.map((col, idx) => {
                    const missingPct =
                      previewRows.length > 0 ? Math.round((col.missingCount / previewRows.length) * 100) : 0;
                    const gState = guided.itemState(idx);
                    const isGuidedActive = gState === "active";
                    const isGuidedWaiting = gState === "waiting";
                    const showDist = !guided.playing || gState === "done" || (isGuidedActive && guided.beat >= 1);
                    const showVerdict = !guided.playing || gState === "done" || (isGuidedActive && guided.beat >= 2);
                    return (
                      <TableRow
                        key={col.name}
                        ref={guided.bindItem(idx)}
                        onClick={() => setSelectedCol(col.name)}
                        className={cn(
                          "group cursor-pointer border-border/60 transition-all duration-300 hover:bg-muted/25",
                          isGuidedWaiting && "opacity-35",
                          isGuidedActive && "bg-sky-500/[0.06] shadow-[inset_3px_0_0_var(--color-sky-500)]",
                        )}
                      >
                        {/* Column name + subtle type/role */}
                        <TableCell className="py-2.5 pl-4 align-middle">
                          <div className="flex flex-col gap-0.5">
                            <span className="truncate font-mono font-semibold text-foreground">{col.name}</span>
                            <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                              <span>{col.type}</span>
                              {col.role === "Target" && (
                                <span className="text-teal-700 dark:text-teal-300">· target</span>
                              )}
                              {col.role === "Excluded" && (
                                <span className="text-rose-700 dark:text-rose-300">· excluded</span>
                              )}
                            </div>
                          </div>
                        </TableCell>

                        {/* Mini distribution graphic — grows cleanly on Beat 1 */}
                        <TableCell className="py-2.5 align-middle">
                          <div
                            className={cn(
                              "origin-bottom transition-all duration-300",
                              showDist ? "scale-y-100 opacity-100" : "scale-y-20 opacity-25",
                            )}
                          >
                            <MiniDistribution numeric={col.numeric} categorical={col.categorical} date={col.date} />
                          </div>
                        </TableCell>

                        {/* Concise quantitative summary */}
                        <TableCell className="py-2.5 align-middle font-mono text-[11.5px] tabular-nums">
                          {!showDist ? (
                            <span className="font-sans text-muted-foreground/60 italic">
                              {isGuidedActive ? "Measuring…" : "—"}
                            </span>
                          ) : col.numeric ? (
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <span className="text-foreground/90">
                                {formatCompactNum(col.numeric.min)} – {formatCompactNum(col.numeric.max)}
                              </span>
                              <span className="text-[11px] text-muted-foreground">
                                med {formatCompactNum(col.numeric.median)}
                              </span>
                              {col.numeric.outliers.length > 0 && (
                                <span className="text-[10.5px] text-amber-700 dark:text-amber-300">
                                  · {col.numeric.outliers.length} outlier{col.numeric.outliers.length === 1 ? "" : "s"}
                                </span>
                              )}
                            </div>
                          ) : col.date ? (
                            <span className="text-foreground/90">
                              {col.date.minLabel} → {col.date.maxLabel}
                            </span>
                          ) : col.categorical && col.categorical.top.length > 0 ? (
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <span className="text-foreground/90">{col.categorical.unique} distinct</span>
                              <span className="max-w-44 truncate text-[11px] text-muted-foreground">
                                top &ldquo;{col.categorical.top[0]?.label}&rdquo; (
                                {Math.round((col.categorical.top[0]?.share ?? 0) * 100)}%)
                              </span>
                            </div>
                          ) : (
                            <span className="text-muted-foreground/50">—</span>
                          )}
                        </TableCell>

                        {/* Preview missingness */}
                        <TableCell className="py-2.5 text-right align-middle font-mono text-[11.5px] tabular-nums">
                          {!showVerdict ? (
                            <span className="text-muted-foreground/45">…</span>
                          ) : previewRows.length === 0 ? (
                            "No preview"
                          ) : col.maskedCount > 0 ? (
                            <span className="text-muted-foreground">
                              {col.missingCount > 0 && `${col.missingCount} missing / `}
                              {col.maskedCount} masked
                            </span>
                          ) : col.missingCount > 0 ? (
                            <span className="text-amber-700 dark:text-amber-300">
                              {missingPct}% <span className="text-[10.5px] opacity-75">({col.missingCount})</span>
                            </span>
                          ) : (
                            <span className="text-muted-foreground/60">0%</span>
                          )}
                        </TableCell>

                        {/* Findings count + chevron */}
                        <TableCell className="py-2.5 pr-4 text-right align-middle">
                          <div className="flex items-center justify-end gap-1.5">
                            {!showVerdict ? (
                              <span className="font-mono text-[11px] text-muted-foreground/45">…</span>
                            ) : col.findings.length > 0 ? (
                              <Badge
                                variant="outline"
                                className={cn(
                                  "h-5 border-amber-500/35 bg-amber-500/10 px-1.5 font-mono text-[10.5px] text-amber-800 transition-transform duration-200 dark:text-amber-300",
                                  isGuidedActive && guided.beat === 2 && "scale-105",
                                )}
                              >
                                {col.findings.length}
                              </Badge>
                            ) : (
                              <span className="font-mono text-[11px] text-muted-foreground/50">—</span>
                            )}
                            <ChevronRight
                              className="size-3.5 shrink-0 text-muted-foreground/35 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground/70"
                              aria-hidden
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </SceneSectionBox>

      {/* Check Coverage Dialog */}
      <SceneDetailDialog
        open={coverageOpen}
        onOpenChange={setCoverageOpen}
        title="Check coverage"
        description={[checksRanLabel, coverage?.suite_version ? `Suite v${coverage.suite_version}` : null]
          .filter(Boolean)
          .join(" · ")}
        maxWidth="sm:max-w-4xl"
        footer={
          <Button type="button" size="sm" variant="outline" onClick={() => setCoverageOpen(false)}>
            Close
          </Button>
        }
      >
        <CoveragePanel
          coverage={coverage}
          isLoading={false}
          isError={false}
          error={null}
          projectId={controller.projectId}
          datasetId={controller.datasetInfo?.datasetId}
          embedded
        />
      </SceneDetailDialog>

      {/* Column Profile Detail Dialog */}
      <SceneDetailDialog
        open={activeColProfile !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedCol(null);
        }}
        title={activeColProfile ? <span className="font-mono">{activeColProfile.name}</span> : "Column details"}
        description={activeColProfile ? `${activeColProfile.type} · ${activeColProfile.role}` : undefined}
        footer={
          activeColProfile && (
            <>
              <WorkspaceAskButton
                className="mr-auto"
                focus={{
                  kind: "column",
                  label: activeColProfile.name,
                  detail: `${activeColProfile.type} · ${activeColProfile.role}`,
                }}
                onAsked={() => setSelectedCol(null)}
              />
              <Button type="button" size="sm" variant="outline" onClick={() => setSelectedCol(null)}>
                Close
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const colName = activeColProfile.name;
                  setSelectedCol(null);
                  onInspectColumnInTable(colName);
                }}
              >
                Inspect in Data table
                <ExternalLink data-icon="inline-end" className="size-3.5" />
              </Button>
            </>
          )
        }
      >
        {activeColProfile && (
          <div className="flex flex-col gap-3.5 text-xs">
            {activeColProfile.numeric && (
              <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/20 p-3 font-mono text-[11px] tabular-nums sm:grid-cols-6">
                {[
                  { k: "Min", v: formatCompactNum(activeColProfile.numeric.min) },
                  { k: "Q1", v: formatCompactNum(activeColProfile.numeric.q1) },
                  { k: "Median", v: formatCompactNum(activeColProfile.numeric.median) },
                  { k: "Mean", v: formatCompactNum(activeColProfile.numeric.mean) },
                  { k: "Q3", v: formatCompactNum(activeColProfile.numeric.q3) },
                  { k: "Max", v: formatCompactNum(activeColProfile.numeric.max) },
                ].map((stat) => (
                  <div key={stat.k} className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-muted-foreground uppercase">{stat.k}</span>
                    <span className="font-semibold text-foreground">{stat.v}</span>
                  </div>
                ))}
              </div>
            )}
            {activeColProfile.categorical && activeColProfile.categorical.top.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="font-medium text-foreground">
                  Top categories ({activeColProfile.categorical.unique} distinct in preview)
                </div>
                <div className="flex flex-col gap-1.5">
                  {activeColProfile.categorical.top.map((item) => (
                    <SceneBarRow
                      key={item.label}
                      label={item.label}
                      value={Math.round(item.share * 100)}
                      max={100}
                      formattedValue={`${Math.round(item.share * 100)}%`}
                    />
                  ))}
                </div>
              </div>
            )}
            <div>
              <div className="font-medium text-foreground">Meaning</div>
              <p className="mt-1 text-muted-foreground leading-relaxed">
                {activeColProfile.meaningFull || "No description recorded yet."}
              </p>
            </div>
            {activeColProfile.unit && (
              <div>
                <div className="font-medium text-foreground">Unit</div>
                <p className="mt-0.5 font-mono text-muted-foreground">{activeColProfile.unit}</p>
              </div>
            )}
            {activeColProfile.samples.length > 0 && (
              <div>
                <div className="font-medium text-foreground">Sample values (preview)</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {activeColProfile.samples.map((s) => (
                    <span key={s} className="rounded border bg-muted/40 px-2 py-0.5 font-mono text-[11px]">
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {activeColProfile.findings.length > 0 && (
              <div>
                <div className="font-medium text-foreground">Related findings ({activeColProfile.findings.length})</div>
                <ul className="mt-1.5 divide-y rounded-lg border">
                  {activeColProfile.findings.map((ef) => (
                    <li key={ef.finding.id} className="flex flex-col gap-0.5 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground">{findingName(ef.finding)}</span>
                        <span className="flex items-center gap-1">
                          <Badge variant="outline" className="h-4.5 px-1.5 text-[10px]">
                            {ef.disposition.label}
                          </Badge>
                          <WorkspaceAskButton
                            focus={{
                              kind: "finding",
                              label: findingName(ef.finding),
                              detail: `${activeColProfile.name} · ${ef.disposition.label}`,
                            }}
                            onAsked={() => setSelectedCol(null)}
                          />
                        </span>
                      </div>
                      {ef.finding.reason && <p className="text-muted-foreground">{ef.finding.reason}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </SceneDetailDialog>
    </div>
  );
}
