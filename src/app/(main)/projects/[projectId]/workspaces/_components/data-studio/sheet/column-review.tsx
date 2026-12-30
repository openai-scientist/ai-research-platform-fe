"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { AlertTriangle, Ban, BookOpen, Check, CheckCircle2, ChevronRight, Search, Target, Wand2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ColumnRole } from "@/lib/api/services/dsw";

import { plainDomain } from "../../question-studio/plain-copy";
import { WorkspaceAskButton } from "../../workspace-ask";
import { AgentSpotlightBadge, type LiveAgentChoreography, useChangedKeys } from "./live-agent-choreography";
import { type GuidedStoryController, StoryNarratorBar, StoryReplayButton, useGuidedStory } from "./result-story";
import { formatMaybeInt, SceneDetailDialog, SceneKpiBand, SceneNotice } from "./scenes/scene-shared";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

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
    samples.push(text.length > 20 ? `${text.slice(0, 19)}…` : text);
    if (samples.length >= 3) break;
  }
  return samples;
}

function roleDisplayLabel(role: string, isOutcome: boolean): string {
  if (isOutcome) return "Target";
  if (role === "unit") return "Unit / ID";
  if (role === "measure") return "Measure";
  if (role === "time") return "Time";
  if (role === "identifier") return "Identifier";
  if (role === "unassigned") return "Unassigned";
  return role.replace(/^\w/, (c) => c.toUpperCase());
}

function rolePillClass(role: string, isOutcome: boolean, isForbidden: boolean): string {
  if (isOutcome) {
    return "border-teal-600/35 bg-teal-500/12 text-teal-800 dark:border-teal-400/40 dark:text-teal-300";
  }
  if (isForbidden) {
    return "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300";
  }
  if (role === "unassigned") {
    return "border-dashed border-border bg-transparent text-muted-foreground";
  }
  return "border-border/80 bg-muted/45 text-foreground/85";
}

interface DictionaryRowModel {
  name: string;
  entry: NonNullable<DataSheetWorkspaceController["dictionary"]>["columns"][number] | undefined;
  fullMeaning: string | null;
  shortMeaning: string | null;
  isExcerpt: boolean;
  unit: string | null;
  isOutcome: boolean;
  isForbidden: boolean;
  effectiveRole: string;
  confirmed: boolean;
  hasMeaning: boolean;
  samples: string[];
  type: string;
  conflict: boolean;
}

export function ColumnReview({
  controller,
  scanAnchor,
  liveAgent,
}: {
  controller: DataSheetWorkspaceController;
  scanAnchor?: string | null;
  liveAgent?: LiveAgentChoreography;
}) {
  const [search, setSearch] = useState("");
  const [onlyUnconfirmed, setOnlyUnconfirmed] = useState(false);
  const [briefDialogOpen, setBriefDialogOpen] = useState(false);
  const [expandedMeanings, setExpandedMeanings] = useState<Set<string>>(() => new Set());

  const {
    dictionary,
    dictionaryLoading,
    dictionaryError,
    retryDictionary,
    columns,
    schema,
    previewRows,
    declaredOutcome,
    handleHeaderClick,
    handleConfirmRole,
    understandBusy,
    focusedColumn,
    canWrite,
    context,
    forbiddenColumns,
    sortedSteps,
    studioSummary,
    totalRows,
  } = controller;

  const summaryDictMap = useMemo(
    () => new Map((studioSummary?.dictionary.columns ?? []).map((entry) => [entry.column, entry])),
    [studioSummary?.dictionary.columns],
  );
  const entries = useMemo(() => new Map(dictionary?.columns.map((entry) => [entry.column, entry])), [dictionary]);
  const schemaTypes = useMemo(() => new Map((schema?.columns ?? []).map((c) => [c.name, c.type])), [schema]);
  const forbiddenSet = useMemo(() => new Set(forbiddenColumns), [forbiddenColumns]);

  const names = useMemo(
    () =>
      columns.length ? columns : entries.size > 0 ? Array.from(entries.keys()) : Array.from(summaryDictMap.keys()),
    [columns, entries, summaryDictMap],
  );

  const rows = useMemo<DictionaryRowModel[]>(() => {
    return names.map((name, index) => {
      const entry = entries.get(name);
      const summaryEntry = summaryDictMap.get(name);
      const isOutcome = name === declaredOutcome;
      const isForbidden = forbiddenSet.has(name);
      const effectiveRole = isOutcome ? "outcome" : (summaryEntry?.role ?? entry?.role ?? "unassigned");
      const confirmed = Boolean(summaryEntry?.confirmed_by ?? entry?.confirmed_by);
      const fullMeaning = summaryEntry?.meaning ?? entry?.meaning ?? null;
      const shortMeaning = summaryEntry?.display?.meaning ?? fullMeaning;
      const isExcerpt = Boolean(summaryEntry?.display?.meaning_excerpt && fullMeaning && fullMeaning !== shortMeaning);
      const hasMeaning = Boolean(fullMeaning?.trim());
      const unit = summaryEntry?.unit ?? entry?.unit ?? null;
      const samples = extractSamples(previewRows, columns.indexOf(name) >= 0 ? columns.indexOf(name) : index);
      const type = schemaTypes.get(name) ?? "text";
      const conflict =
        isOutcome && (ID_LIKE_PATTERN.test(name) || Boolean(fullMeaning && /conflict|identifier/i.test(fullMeaning)));
      return {
        name,
        entry,
        fullMeaning,
        shortMeaning,
        isExcerpt,
        unit,
        isOutcome,
        isForbidden,
        effectiveRole,
        confirmed,
        hasMeaning,
        samples,
        type,
        conflict,
      };
    });
  }, [names, entries, summaryDictMap, declaredOutcome, forbiddenSet, previewRows, columns, schemaTypes]);

  const rowChangeEntries = useMemo(
    () =>
      rows.map((r) => ({
        key: r.name,
        sig: `${r.effectiveRole}:${r.confirmed ? "1" : "0"}:${r.fullMeaning ?? ""}:${r.unit ?? ""}`,
      })),
    [rows],
  );
  const justUpdatedCols = useChangedKeys(rowChangeEntries, 1800);

  const counts = useMemo(() => {
    let confirmed = 0;
    let described = 0;
    for (const r of rows) {
      if (r.confirmed) confirmed += 1;
      if (r.hasMeaning) described += 1;
    }
    return {
      all: rows.length,
      confirmed,
      described,
      unconfirmed: rows.length - confirmed,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (onlyUnconfirmed && r.confirmed) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.fullMeaning ?? "").toLowerCase().includes(q) ||
        (r.unit ?? "").toLowerCase().includes(q) ||
        r.effectiveRole.toLowerCase().includes(q) ||
        r.samples.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [rows, onlyUnconfirmed, search]);

  const groups = useMemo(() => {
    const targetRows: DictionaryRowModel[] = [];
    const predictorRows: DictionaryRowModel[] = [];
    const excludedRows: DictionaryRowModel[] = [];

    for (const row of filteredRows) {
      if (row.isOutcome) targetRows.push(row);
      else if (row.isForbidden) excludedRows.push(row);
      else predictorRows.push(row);
    }

    return [
      ...(targetRows.length > 0 ? [{ key: "target", label: "Target outcome", rows: targetRows }] : []),
      ...(predictorRows.length > 0 ? [{ key: "predictors", label: "Predictors & context", rows: predictorRows }] : []),
      ...(excludedRows.length > 0 ? [{ key: "excluded", label: "Not used to predict", rows: excludedRows }] : []),
    ];
  }, [filteredRows]);

  const orderedVisibleRows = useMemo(() => {
    const flat = groups.flatMap((group) => group.rows);
    if (!scanAnchor) return flat;
    return [...flat].sort((a, b) => Number(b.name === scanAnchor) - Number(a.name === scanAnchor));
  }, [groups, scanAnchor]);

  const rowOrderIndex = useMemo(
    () => new Map(orderedVisibleRows.map((row, idx) => [row.name, idx])),
    [orderedVisibleRows],
  );

  const describedCount = useMemo(() => orderedVisibleRows.filter((row) => row.hasMeaning).length, [orderedVisibleRows]);
  const guided = useGuidedStory({
    scopeKey: `${controller.activeRunId ?? "run"}:dictionary`,
    total: orderedVisibleRows.length,
    beatsPerItem: 3,
    beatMs: 320,
    isLive: Boolean(controller.story.live || liveAgent?.working) && describedCount > 0,
    reducedMotion: controller.reducedMotion,
    signature: `desc:${describedCount}:${declaredOutcome ?? ""}`,
  });

  const activeGuidedRow = guided.playing ? (orderedVisibleRows[guided.activeIndex] ?? null) : null;

  if (dictionaryError) {
    return (
      <div className="py-2">
        <Button variant="outline" size="sm" onClick={() => void retryDictionary()}>
          Retry loading dictionary
        </Button>
      </div>
    );
  }
  if (dictionaryLoading) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  const needsDefinitions = rows.some((r) => !r.hasMeaning);
  const conflictRow = rows.find((r) => r.conflict);
  const approvedSteps = sortedSteps.filter((s) => s.state === "approved").length;

  const brief = studioSummary?.brief ?? null;
  const briefDomain = plainDomain(brief?.domain ?? context?.domain);
  const briefCertainty = brief?.certainty ?? context?.certainty ?? null;
  const briefDatasheet = (brief?.datasheet ?? context?.datasheet) as
    | {
        collection?: string;
        sampling?: string;
        purpose?: string;
        time_and_place?: string;
        unit_of_observation?: string;
        intended_uses?: string;
      }
    | undefined;
  const sourceDocsCount = studioSummary?.dictionary.document_count ?? dictionary?.documents.length ?? 0;
  const hasDocumentedEvidence = sourceDocsCount > 0 || (context?.evidence.length ?? 0) > 0;
  const dataGenText = [briefDatasheet?.collection, briefDatasheet?.sampling]
    .filter((v) => v && v !== "unknown")
    .join(" · ");
  const envText = [briefDatasheet?.purpose, briefDatasheet?.time_and_place]
    .filter((v) => v && v !== "unknown")
    .join(" · ");
  const unitText =
    briefDatasheet?.unit_of_observation && briefDatasheet.unit_of_observation !== "unknown"
      ? briefDatasheet.unit_of_observation
      : null;
  const intendedText =
    briefDatasheet?.intended_uses && briefDatasheet.intended_uses !== "unknown" ? briefDatasheet.intended_uses : null;
  const openUnknownsText =
    brief?.reason?.trim() || context?.reason?.trim() || context?.alternatives.map((a) => a.reading).join("; ") || null;

  const kpiRows = studioSummary?.survey?.rows ?? (totalRows > 0 ? totalRows : null);
  const kpiCols = studioSummary?.survey?.columns ?? (counts.all > 0 ? counts.all : (schema?.columns?.length ?? null));
  const kpiFindings = studioSummary?.diagnose?.total ?? studioSummary?.survey?.findings ?? null;

  const isDocsStage = Boolean(liveAgent?.working && liveAgent.activeStageId === "docs");
  const isOutcomeStage = Boolean(liveAgent?.working && liveAgent.activeStageId === "outcome");
  const isTableStage = Boolean(
    liveAgent?.working && (liveAgent.activeStageId === "schema" || liveAgent.activeStageId === "roles"),
  );
  const activeStageRing =
    liveAgent?.actor === "critic"
      ? "border-violet-500/40 ring-1 ring-violet-500/20"
      : "border-sky-500/40 ring-1 ring-sky-500/20";

  const briefFields = [
    { label: "Domain", value: briefDomain, empty: "Awaiting domain context" },
    { label: "One row represents", value: unitText, empty: "Awaiting observation unit" },
    { label: "Source & generation", value: dataGenText || envText || null, empty: "No provenance recorded yet" },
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
    <section aria-label="Column dictionary" className="@container flex min-h-0 min-w-0 flex-1 flex-col gap-3.5">
      {/* 1. Single 4-tile KPI strip */}
      <SceneKpiBand
        items={[
          { label: "Rows", value: formatMaybeInt(kpiRows) },
          { label: "Columns", value: formatMaybeInt(kpiCols) },
          {
            label: counts.confirmed > 0 ? `Described · ${counts.confirmed} confirmed` : "Columns described",
            value: `${counts.described}/${counts.all}`,
          },
          { label: "Quality findings", value: formatMaybeInt(kpiFindings) },
        ]}
      />

      {/* 2. Slim 1-line Dataset Brief strip (full details open in dialog) */}
      <div
        data-dsw-reveal="brief"
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-4 py-2.5 text-xs transition-all",
          isDocsStage && activeStageRing,
        )}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-foreground">
            <BookOpen className="size-3.5 text-muted-foreground" aria-hidden />
            Brief
          </span>
          <span className="min-w-0 truncate text-foreground/90" title={briefDomain ?? undefined}>
            {briefDomain ?? "Awaiting domain context"}
          </span>
          {unitText && (
            <span className="hidden truncate text-muted-foreground @xl:inline" title={unitText}>
              · Unit: {unitText}
            </span>
          )}
          {forbiddenColumns.length > 0 && (
            <span className="shrink-0 font-mono text-[11px] text-rose-700 dark:text-rose-300">
              · {forbiddenColumns.length} excluded
            </span>
          )}
          {briefCertainty === "uncertain" && (
            <span className="shrink-0 font-mono text-[11px] text-amber-700 dark:text-amber-300">
              · the agent is not sure of this
            </span>
          )}
          {isDocsStage && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
        </div>

        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-7 shrink-0 gap-1 text-muted-foreground hover:text-foreground"
          onClick={() => setBriefDialogOpen(true)}
        >
          Brief details
          <ChevronRight data-icon="inline-end" className="size-3" />
        </Button>
      </div>

      {/* Role conflict callout */}
      {conflictRow && (
        <SceneNotice
          action={
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 bg-background"
              onClick={() => handleHeaderClick(conflictRow.name)}
            >
              Review {conflictRow.name}
            </Button>
          }
        >
          <strong className="font-mono text-foreground">{conflictRow.name}</strong> is set as Target, but looks like an
          identifier.
        </SceneNotice>
      )}

      {/* 3. Grouped Minimalist Column Dictionary */}
      <div
        data-dsw-reveal={counts.all ? "dictionary" : undefined}
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/80 bg-card transition-all",
          isTableStage && activeStageRing,
        )}
      >
        {/* Single clean toolbar row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-border/70 border-b px-4 py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h3 className="font-heading font-semibold text-foreground text-sm">Column dictionary</h3>
            {declaredOutcome && (
              <button
                type="button"
                onClick={() => handleHeaderClick(declaredOutcome)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-md border border-teal-600/30 bg-teal-500/8 px-2 py-0.5 font-mono text-[11px] text-teal-800 transition-colors hover:bg-teal-500/15 dark:border-teal-400/35 dark:text-teal-300",
                  isOutcomeStage && "ring-2 ring-teal-500/35",
                )}
              >
                <Target className="size-3 shrink-0" aria-hidden />
                <span>{declaredOutcome}</span>
              </button>
            )}
            {isTableStage && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StoryReplayButton story={guided} label="Replay" />
            {counts.unconfirmed > 0 && counts.confirmed > 0 && (
              <Button
                type="button"
                size="xs"
                variant={onlyUnconfirmed ? "secondary" : "ghost"}
                onClick={() => setOnlyUnconfirmed((v) => !v)}
                className="h-7 text-xs"
              >
                Described by the agent only ({counts.unconfirmed})
              </Button>
            )}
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
                <Wand2 className="size-3 text-sky-600 dark:text-sky-400" aria-hidden />
                <span>{liveAgent?.working ? "Drafting…" : "Propose meanings"}</span>
              </Button>
            )}
            <div className="relative w-44 sm:w-52">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${counts.all} columns…`}
                aria-label="Filter columns"
                className="h-7 bg-background pl-8 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Guided Row Spotlight Narrator */}
        <StoryNarratorBar story={guided}>
          {activeGuidedRow &&
            (guided.beat === 0 ? (
              <>
                Reading <strong className="font-mono text-foreground">{activeGuidedRow.name}</strong> samples
                {activeGuidedRow.samples.length > 0 && (
                  <span className="ml-1 font-mono text-muted-foreground">
                    ({activeGuidedRow.samples.slice(0, 2).join(" · ")})
                  </span>
                )}
              </>
            ) : guided.beat === 1 ? (
              <>
                Inferring meaning for <strong className="font-mono text-foreground">{activeGuidedRow.name}</strong>
                {activeGuidedRow.shortMeaning && (
                  <span className="ml-1 text-muted-foreground">→ {activeGuidedRow.shortMeaning}</span>
                )}
              </>
            ) : (
              <>
                Assigned <strong className="font-mono text-foreground">{activeGuidedRow.name}</strong> →{" "}
                <strong>
                  {activeGuidedRow.isForbidden
                    ? "Not used to predict"
                    : roleDisplayLabel(activeGuidedRow.effectiveRole, activeGuidedRow.isOutcome)}
                </strong>
              </>
            ))}
        </StoryNarratorBar>

        {/* Grouped Table */}
        <div className="overflow-x-auto">
          {filteredRows.length === 0 ? (
            <p className="px-4 py-10 text-center text-muted-foreground text-xs">
              {names.length === 0 ? "No column metadata available." : "No columns match the current filter."}
            </p>
          ) : (
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                  <TableHead className="h-9 w-[24%] pl-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Column
                  </TableHead>
                  <TableHead className="h-9 w-[24%] font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Samples
                  </TableHead>
                  <TableHead className="h-9 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Meaning
                  </TableHead>
                  <TableHead className="h-9 w-40 pr-4 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Role
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map((group) => (
                  <GroupRows
                    key={group.key}
                    label={group.label}
                    count={group.rows.length}
                    rows={group.rows}
                    guided={guided}
                    rowOrderIndex={rowOrderIndex}
                    focusedColumn={focusedColumn}
                    liveAgent={liveAgent}
                    isOutcomeStage={isOutcomeStage}
                    justUpdatedCols={justUpdatedCols}
                    expandedMeanings={expandedMeanings}
                    setExpandedMeanings={setExpandedMeanings}
                    canWrite={canWrite}
                    understandBusy={understandBusy}
                    handleHeaderClick={handleHeaderClick}
                    handleConfirmRole={handleConfirmRole}
                  />
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </div>

      {/* Full Dataset Brief Modal */}
      <SceneDetailDialog
        open={briefDialogOpen}
        onOpenChange={setBriefDialogOpen}
        title="Dataset brief"
        description={
          briefCertainty
            ? `${briefCertainty === "settled" ? "Settled" : "Uncertain"} · ${hasDocumentedEvidence ? "Documented" : "Inferred"}`
            : hasDocumentedEvidence
              ? "Documented"
              : "Inferred"
        }
      >
        <div className="flex flex-col gap-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {briefFields.map((field) => (
              <div key={field.label} className="rounded-lg border border-border/75 bg-muted/20 p-3">
                <div className="font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  {field.label}
                </div>
                <p className="mt-1 text-foreground leading-relaxed">{field.value || field.empty}</p>
              </div>
            ))}
          </div>

          {intendedText && (
            <div>
              <div className="font-medium text-foreground">Intended uses &amp; caveats</div>
              <p className="mt-1 text-muted-foreground leading-relaxed">{intendedText}</p>
            </div>
          )}

          {forbiddenColumns.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 font-medium text-rose-800 dark:text-rose-300">
                <Ban className="size-3.5" aria-hidden />
                Columns not used to predict
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {forbiddenColumns.map((col) => (
                  <Badge key={col} variant="outline" className="h-5 px-2 font-mono text-[11px]">
                    {col}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {briefCertainty === "uncertain" && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-3 text-amber-900 dark:text-amber-200">
              <div className="font-medium">Open unknowns</div>
              <p className="mt-1 leading-relaxed">
                {openUnknownsText ?? "Some domain assumptions could not be confirmed from source documents."}
              </p>
            </div>
          )}
        </div>
      </SceneDetailDialog>
    </section>
  );
}

function GroupRows({
  guided,
  rowOrderIndex,
  label,
  count,
  rows,
  focusedColumn,
  liveAgent,
  isOutcomeStage,
  justUpdatedCols,
  expandedMeanings,
  setExpandedMeanings,
  canWrite,
  understandBusy,
  handleHeaderClick,
  handleConfirmRole,
}: {
  label: string;
  count: number;
  guided: GuidedStoryController;
  rowOrderIndex: ReadonlyMap<string, number>;
  rows: DictionaryRowModel[];
  focusedColumn: string | null;
  liveAgent?: LiveAgentChoreography;
  isOutcomeStage: boolean;
  justUpdatedCols: ReadonlySet<string>;
  expandedMeanings: ReadonlySet<string>;
  setExpandedMeanings: React.Dispatch<React.SetStateAction<Set<string>>>;
  canWrite: boolean;
  understandBusy: boolean;
  handleHeaderClick: (column: string) => void;
  handleConfirmRole: (column: string, role: ColumnRole) => Promise<void>;
}) {
  return (
    <>
      <TableRow className="border-border/70 bg-muted/35 hover:bg-muted/35">
        <TableCell
          colSpan={4}
          className="py-1.5 pl-4 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider"
        >
          {label} <span className="opacity-70">({count})</span>
        </TableCell>
      </TableRow>
      {rows.map((row) => {
        const selected = focusedColumn === row.name;
        const idx = rowOrderIndex.get(row.name) ?? 0;
        const gState = guided.itemState(idx);
        const isGuidedActive = gState === "active";
        const isGuidedWaiting = gState === "waiting";
        const showMeaning = !guided.playing || gState === "done" || (isGuidedActive && guided.beat >= 1);
        const showRole = !guided.playing || gState === "done" || (isGuidedActive && guided.beat >= 2);
        const samplesLit = isGuidedActive && guided.beat === 0;

        const isSpotlit =
          Boolean(liveAgent?.working && liveAgent.focusedColumns.includes(row.name)) ||
          (row.isOutcome && isOutcomeStage);
        const isJustUpdated = justUpdatedCols.has(row.name);
        const sampleLine = row.samples.map((s) => (s === "[REDACTED]" ? "Redacted" : s)).join(" · ");

        return (
          <TableRow
            key={row.name}
            ref={guided.bindItem(idx)}
            onClick={() => handleHeaderClick(row.name)}
            className={cn(
              "group cursor-pointer border-border/60 transition-all duration-300 hover:bg-muted/25",
              isGuidedWaiting && "opacity-35",
              isGuidedActive && "bg-sky-500/[0.06] shadow-[inset_3px_0_0_var(--color-sky-500)]",
              !isGuidedActive &&
                isSpotlit &&
                (liveAgent?.actor === "critic"
                  ? "bg-violet-500/[0.06] ring-1 ring-inset ring-violet-500/25"
                  : "bg-sky-500/[0.06] ring-1 ring-inset ring-sky-500/25"),
              !isGuidedActive && isJustUpdated && !isSpotlit && "bg-emerald-500/[0.06]",
              !isGuidedActive && selected && !isSpotlit && !isJustUpdated && "bg-muted/40",
            )}
          >
            {/* Column name + subtle muted type/unit subline */}
            <TableCell className="py-2.5 pl-4 align-middle">
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-mono font-semibold text-foreground">{row.name}</span>
                  {row.conflict && (
                    <AlertTriangle
                      className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                      aria-label="Role conflict"
                    />
                  )}
                  {isSpotlit && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
                  <WorkspaceAskButton
                    className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                    focus={{
                      kind: "column",
                      label: row.name,
                      detail: `${row.type} · ${roleDisplayLabel(row.effectiveRole, row.isOutcome)}`,
                    }}
                  />
                </div>
                <span className="truncate font-mono text-[11px] text-muted-foreground">
                  {row.type}
                  {row.unit ? ` · ${row.unit}` : ""}
                </span>
              </div>
            </TableCell>

            {/* Clean inline sample values — lights up on Beat 0 */}
            <TableCell className="max-w-52 py-2.5 align-middle">
              {sampleLine ? (
                <span
                  className={cn(
                    "block truncate font-mono text-[11px] transition-colors duration-200",
                    samplesLit ? "font-semibold text-sky-700 dark:text-sky-300" : "text-muted-foreground",
                  )}
                  title={row.samples.join(", ")}
                >
                  {sampleLine}
                </span>
              ) : (
                <span className="text-muted-foreground/50">—</span>
              )}
            </TableCell>

            {/* Meaning prose — reveals on Beat 1 */}
            <TableCell className="whitespace-normal py-2.5 align-middle">
              {!showMeaning ? (
                <span className="text-muted-foreground/60 italic">
                  {isGuidedActive ? "Reading values…" : "Pending…"}
                </span>
              ) : row.hasMeaning ? (
                <div className="flex flex-col gap-0.5">
                  <p
                    title={row.fullMeaning ?? undefined}
                    className={cn(
                      "text-foreground/90 leading-relaxed transition-opacity duration-300",
                      !expandedMeanings.has(row.name) && "line-clamp-2",
                    )}
                  >
                    {expandedMeanings.has(row.name) ? row.fullMeaning : row.shortMeaning}
                  </p>
                  {row.isExcerpt && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedMeanings((prev) => {
                          const next = new Set(prev);
                          if (next.has(row.name)) next.delete(row.name);
                          else next.add(row.name);
                          return next;
                        });
                      }}
                      className="w-fit cursor-pointer font-medium text-[11px] text-teal-700 hover:underline dark:text-teal-300"
                    >
                      {expandedMeanings.has(row.name) ? "Show less" : "Read full"}
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-muted-foreground/60">Click to describe</span>
              )}
            </TableCell>

            {/* Role pill — stamps in on Beat 2 */}
            <TableCell className="py-2.5 pr-4 text-right align-middle">
              <div className="flex items-center justify-end gap-1.5">
                {showRole ? (
                  <Badge
                    variant="outline"
                    className={cn(
                      "h-5 px-2 font-medium text-[10.5px] transition-transform duration-200",
                      isGuidedActive && guided.beat === 2 && "scale-105",
                      rolePillClass(row.effectiveRole, row.isOutcome, row.isForbidden),
                    )}
                  >
                    {row.isForbidden ? "Excluded" : roleDisplayLabel(row.effectiveRole, row.isOutcome)}
                  </Badge>
                ) : (
                  <span className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                    …
                  </span>
                )}

                {row.confirmed ? (
                  <CheckCircle2 className="size-3.5 shrink-0 text-teal-600 dark:text-teal-400" aria-label="Confirmed" />
                ) : canWrite && row.entry?.role && row.entry.role !== "unassigned" ? (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={understandBusy}
                    aria-label={`Confirm ${row.name} as ${row.entry.role}`}
                    title={`Confirm ${row.name} as ${row.entry.role}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (row.entry?.role) {
                        void handleConfirmRole(row.name, row.entry.role as ColumnRole);
                      }
                    }}
                    className="size-6 rounded-full text-muted-foreground opacity-60 transition-opacity hover:bg-teal-500/10 hover:text-teal-700 group-hover:opacity-100 dark:hover:text-teal-300"
                  >
                    <Check className="size-3" />
                  </Button>
                ) : null}

                <ChevronRight
                  className="size-3.5 shrink-0 text-muted-foreground/35 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground/70"
                  aria-hidden
                />
              </div>
            </TableCell>
          </TableRow>
        );
      })}
    </>
  );
}
