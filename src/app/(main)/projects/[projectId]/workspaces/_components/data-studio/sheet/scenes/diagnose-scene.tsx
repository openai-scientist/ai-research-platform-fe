"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { ArrowRight, ExternalLink, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DIAGNOSE_GROUP_KEYS,
  DIAGNOSE_GROUP_LABELS,
  type DiagnoseGroupKey,
  isActionableDiagnoseFinding,
  type StudioSummaryDiagnoseFinding,
} from "@/lib/api/services/dsw";

import { WorkspaceAskButton } from "../../../workspace-ask";
import { stepKindLabel } from "../../workflow/phase-5-treat/treat-model";
import { DswLiveActionStrip, DswLiveScanBeam } from "../dsw-live-blueprints";
import { countFacts, findingName, isTableWide, plainReason } from "../finding-summary";
import type { LiveAgentChoreography } from "../live-agent-choreography";
import { StoryNarratorBar, StoryReplayButton, useGuidedStory } from "../result-story";
import type { DataSheetWorkspaceController } from "../use-data-sheet-workspace";
import { SceneDetailDialog, SceneNotice, SceneSectionBox } from "./scene-shared";

type BoardFilter = "all" | "treated" | "limitation" | "signal" | "open";
type CellCategory = "treated" | "limitation" | "signal" | "open";

function classifyFindingCategory(item: StudioSummaryDiagnoseFinding): CellCategory {
  if ((item.treatments?.length ?? 0) > 0) return "treated";
  if (item.status === "signal") return "signal";
  if (item.status === "error") return "limitation";
  return "open";
}

function categoryMeta(cat: CellCategory, done: boolean): { label: string; cellClass: string; badgeClass: string } {
  switch (cat) {
    case "treated":
      return {
        label: "Cleaned",
        cellClass:
          "bg-teal-500/12 text-teal-800 hover:bg-teal-500/20 dark:bg-teal-400/15 dark:text-teal-200 dark:hover:bg-teal-400/25",
        badgeClass: "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
      };
    case "limitation":
      return {
        label: "Error left in",
        cellClass:
          "bg-amber-500/12 text-amber-900 hover:bg-amber-500/20 dark:bg-amber-400/15 dark:text-amber-200 dark:hover:bg-amber-400/25",
        badgeClass: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
      };
    case "signal":
      return {
        label: "Not an error",
        cellClass:
          "bg-sky-500/12 text-sky-800 hover:bg-sky-500/20 dark:bg-sky-400/15 dark:text-sky-200 dark:hover:bg-sky-400/25",
        badgeClass: "border-sky-600/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
      };
    case "open":
      return {
        label: done ? "Left open" : "To decide",
        cellClass:
          "border border-amber-500/40 bg-amber-500/[0.07] text-amber-900 hover:bg-amber-500/15 dark:border-amber-400/35 dark:text-amber-200",
        badgeClass:
          "border-amber-500/40 bg-amber-500/[0.07] text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
      };
  }
}

const WHOLE_TABLE = "Whole table";
const CATEGORIES: readonly CellCategory[] = ["open", "limitation", "treated", "signal"];

/** What a label on the board means for the data. */
function categoryMeaning(cat: CellCategory, done: boolean): string {
  switch (cat) {
    case "treated":
      return "A cleaning step fixed it.";
    case "limitation":
      return "A real error that was left as it is. Take it into account.";
    case "signal":
      return "Looked into and judged real, so the values stay.";
    case "open":
      return done ? "The record could not settle it. Keep it in mind when you read a result." : "Waits for a decision.";
  }
}

const PRIORITY: Record<CellCategory, number> = {
  open: 4,
  limitation: 3,
  treated: 2,
  signal: 1,
};

function groupFallback(finding: { check?: string | null; kind?: string | null }): DiagnoseGroupKey {
  const text = `${finding.check ?? ""} ${finding.kind ?? ""}`.toLowerCase();
  if (/missing|null|sentinel|end_code|suspect_code/.test(text)) return "missing";
  if (/duplicate/.test(text)) return "duplicates";
  if (/label|sparse_categor|sparse_level/.test(text)) return "labels";
  if (/shift|drift|change_point/.test(text)) return "pattern shifts";
  if (/association|correlation|relationship|collinear|linear_combination/.test(text)) return "relationships";
  if (/outlier|unusual|anomal|range|extreme/.test(text)) return "unusual values";
  return "other";
}

/** What a result that needs no decision is. */
function resultLabel(kind: string | null | undefined, source: string | null | undefined): string {
  if (source === "rejected") return "Rejected";
  if (kind === "skipped") return "Skipped";
  if (kind === "clear" || !kind) return "Clear";
  return "About the outcome";
}

const PART_LABELS: Record<string, string> = { all: "All rows", exploration: "Exploration rows" };
const SOURCE_LABELS: Record<string, string> = { library: "Automatic check", agent: "Data agent" };

/** Recorded numbers that read as one value; nested tables of numbers are left to the export. */
function scalarEntries(record: Record<string, unknown> | null | undefined): [string, string][] {
  return Object.entries(record ?? {}).flatMap(([key, value]): [string, string][] =>
    typeof value === "number"
      ? [[key.replaceAll("_", " "), value.toLocaleString("en-US", { maximumSignificantDigits: 6 })]]
      : typeof value === "string" || typeof value === "boolean"
        ? [[key.replaceAll("_", " "), String(value)]]
        : [],
  );
}

export function DiagnoseScene({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable: (column: string) => void;
}) {
  const [filter, setFilter] = useState<BoardFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(null);
  const [selectedFindingIdx, setSelectedFindingIdx] = useState(0);
  const [expandedReason, setExpandedReason] = useState(false);
  const [otherResultsOpen, setOtherResultsOpen] = useState(false);
  const [evidenceDialogOpen, setEvidenceDialogOpen] = useState(false);

  const { studioSummary, diagnoseDone, columns, allFindings, sortedSteps, onSelectPhase, setSelectedStepId } =
    controller;

  const fullFindingById = useMemo(() => new Map(allFindings.map((f) => [f.id, f])), [allFindings]);
  const stepById = useMemo(() => new Map(sortedSteps.map((s) => [s.id, s])), [sortedSteps]);

  // Build normalized group buckets from studioSummary.diagnose (or fallback to allFindings + sortedSteps).
  const normalized = useMemo(() => {
    const summaryDiag = studioSummary?.diagnose;
    const rawGroups: Record<DiagnoseGroupKey, StudioSummaryDiagnoseFinding[]> = {
      missing: [],
      duplicates: [],
      "unusual values": [],
      labels: [],
      "pattern shifts": [],
      relationships: [],
      other: [],
    };
    const otherResults: StudioSummaryDiagnoseFinding[] = [];

    if (summaryDiag) {
      for (const key of DIAGNOSE_GROUP_KEYS) {
        for (const item of summaryDiag.groups[key] ?? []) {
          if (isActionableDiagnoseFinding(item)) {
            rawGroups[key].push(item);
          } else {
            otherResults.push(item);
          }
        }
      }
      return {
        groups: rawGroups,
        otherResults,
        total: summaryDiag.total,
        classified: summaryDiag.classified,
        open: summaryDiag.open,
        treated: summaryDiag.treated,
        signals: summaryDiag.signals,
        otherResultsCount: summaryDiag.other_results,
      };
    }

    const approvedByFinding = new Map<string, string[]>();
    for (const s of sortedSteps) {
      if (s.state !== "approved") continue;
      for (const fid of s.findings ?? []) {
        const list = approvedByFinding.get(fid) ?? [];
        list.push(s.id);
        approvedByFinding.set(fid, list);
      }
    }

    let total = 0;
    let classified = 0;
    let treated = 0;
    let signals = 0;
    for (const f of allFindings) {
      const item: StudioSummaryDiagnoseFinding = {
        id: f.id,
        check: f.check,
        kind: f.kind,
        columns: f.columns,
        status: f.status,
        reason: f.reason,
        source: f.source,
        part: f.part,
        stale: f.stale,
        treatments: approvedByFinding.get(f.id) ?? [],
        display: { reason: f.reason ?? null, reason_excerpt: false },
      };
      if (isActionableDiagnoseFinding(item)) {
        rawGroups[groupFallback(f)].push(item);
        total += 1;
        if (f.status === "error" || f.status === "signal") classified += 1;
        if (f.status === "signal") signals += 1;
        if ((item.treatments?.length ?? 0) > 0) treated += 1;
      } else {
        otherResults.push(item);
      }
    }

    return {
      groups: rawGroups,
      otherResults,
      total,
      classified,
      open: total - classified,
      treated,
      signals,
      otherResultsCount: otherResults.length,
    };
  }, [studioSummary?.diagnose, allFindings, sortedSteps]);

  const staleCount = useMemo(() => {
    let count = 0;
    const seen = new Set<string>();
    for (const key of DIAGNOSE_GROUP_KEYS) {
      for (const item of normalized.groups[key]) {
        const id = item.id ?? `${key}:${item.check}:${(item.columns ?? []).join(",")}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const full = item.id ? fullFindingById.get(item.id) : undefined;
        if (item.stale || full?.stale) count += 1;
      }
    }
    return count;
  }, [normalized.groups, fullFindingById]);

  const limitationCount = useMemo(() => {
    let count = 0;
    const seen = new Set<string>();
    for (const key of DIAGNOSE_GROUP_KEYS) {
      for (const item of normalized.groups[key]) {
        const id = item.id ?? `${key}:${item.check}:${(item.columns ?? []).join(",")}`;
        if (seen.has(id)) continue;
        seen.add(id);
        if (classifyFindingCategory(item) === "limitation") count += 1;
      }
    }
    return count;
  }, [normalized.groups]);

  // Build visible check columns (hide empty groups; keep "other" only if non-empty) and row scopes.
  const matrix = useMemo(() => {
    const activeGroups: DiagnoseGroupKey[] = [];
    const cellMap = new Map<string, StudioSummaryDiagnoseFinding[]>();
    const scopes = new Set<string>();
    // columns with something unsettled come first
    const needsReading = new Set<string>();

    for (const group of DIAGNOSE_GROUP_KEYS) {
      const items = normalized.groups[group].filter((item) => {
        if (filter === "all") return true;
        return classifyFindingCategory(item) === filter;
      });
      if (items.length === 0) continue;
      activeGroups.push(group);
      for (const item of items) {
        const cols = isTableWide(item, columns.length) ? [WHOLE_TABLE] : (item.columns ?? []);
        for (const col of cols) {
          scopes.add(col);
          if (["open", "limitation"].includes(classifyFindingCategory(item))) needsReading.add(col);
          const cellKey = `${col}::${group}`;
          const list = cellMap.get(cellKey) ?? [];
          list.push(item);
          cellMap.set(cellKey, list);
        }
      }
    }

    const q = search.trim().toLowerCase();
    const sortedScopes = Array.from(scopes)
      .filter((scope) => !q || scope.toLowerCase().includes(q))
      .sort((a, b) => {
        if (a === WHOLE_TABLE) return -1;
        if (b === WHOLE_TABLE) return 1;
        return Number(needsReading.has(b)) - Number(needsReading.has(a)) || a.localeCompare(b);
      });

    return { activeGroups, scopes: sortedScopes, cellMap };
  }, [normalized.groups, filter, search, columns.length]);

  // Ordered list of populated classified cells for guided cell-by-cell triage walkthrough.
  const triageCells = useMemo(() => {
    const out: Array<{
      cellKey: string;
      scope: string;
      group: DiagnoseGroupKey;
      topCat: CellCategory;
      items: StudioSummaryDiagnoseFinding[];
    }> = [];
    for (const scope of matrix.scopes) {
      for (const group of matrix.activeGroups) {
        const cellKey = `${scope}::${group}`;
        const items = matrix.cellMap.get(cellKey);
        if (!items || items.length === 0) continue;
        const topCat = items.reduce<CellCategory>((best, item) => {
          const cat = classifyFindingCategory(item);
          return PRIORITY[cat] > PRIORITY[best] ? cat : best;
        }, classifyFindingCategory(items[0]));
        if (topCat !== "open") {
          out.push({ cellKey, scope, group, topCat, items });
        }
      }
    }
    return out;
  }, [matrix]);

  const triageIndexByCell = useMemo(
    () => new Map(triageCells.map((entry, idx) => [entry.cellKey, idx])),
    [triageCells],
  );

  const triageSignatures = useMemo(
    () => triageCells.map((entry) => `${entry.cellKey}:${entry.topCat}:${entry.items.length}`),
    [triageCells],
  );

  const guided = useGuidedStory({
    scopeKey: `${controller.activeRunId ?? "run"}:diagnose`,
    total: triageCells.length,
    beatsPerItem: 2,
    beatMs: 520,
    isLive: Boolean(controller.story.live || liveAgent?.working) && triageCells.length > 0,
    reducedMotion: controller.reducedMotion,
    itemSignatures: triageSignatures,
  });

  const activeTriageCell = guided.playing ? (triageCells[guided.activeIndex] ?? null) : null;

  // Auto-follow the cell being triaged during guided playback; otherwise keep user's selection.
  const effectiveCellKey = useMemo(() => {
    if (activeTriageCell) return activeTriageCell.cellKey;
    if (selectedCellKey && matrix.cellMap.has(selectedCellKey)) {
      const [scope] = selectedCellKey.split("::");
      if (scope && matrix.scopes.includes(scope)) return selectedCellKey;
    }
    for (const scope of matrix.scopes) {
      for (const group of matrix.activeGroups) {
        const key = `${scope}::${group}`;
        if (matrix.cellMap.has(key)) return key;
      }
    }
    return null;
  }, [activeTriageCell, selectedCellKey, matrix]);

  const activeCellItems = effectiveCellKey ? (matrix.cellMap.get(effectiveCellKey) ?? []) : [];
  const activeScope = effectiveCellKey ? effectiveCellKey.split("::")[0] : null;
  const activeGroupKey = effectiveCellKey ? (effectiveCellKey.split("::")[1] as DiagnoseGroupKey) : null;
  const safeFindingIdx = Math.min(selectedFindingIdx, Math.max(0, activeCellItems.length - 1));
  const activeFinding = activeCellItems[safeFindingIdx] ?? null;
  const fullActiveFinding = activeFinding?.id ? fullFindingById.get(activeFinding.id) : undefined;
  const activeCategory = activeFinding ? classifyFindingCategory(activeFinding) : null;

  const shownReason = activeFinding?.display?.reason ?? activeFinding?.reason ?? fullActiveFinding?.reason;
  const displayReason = shownReason ? plainReason(shownReason) : null;
  const wholeReason = activeFinding?.reason ?? fullActiveFinding?.reason;
  const fullReason = wholeReason ? plainReason(wholeReason) : displayReason;
  const hasExcerpt = Boolean(activeFinding?.display?.reason_excerpt && fullReason && fullReason !== displayReason);

  const filterTabs: Array<{ id: BoardFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: normalized.total },
    ...(normalized.treated > 0 ? [{ id: "treated" as const, label: "Cleaned", count: normalized.treated }] : []),
    ...(limitationCount > 0 ? [{ id: "limitation" as const, label: "Errors left in", count: limitationCount }] : []),
    ...(normalized.signals > 0 ? [{ id: "signal" as const, label: "Not an error", count: normalized.signals }] : []),
    ...(normalized.open > 0
      ? [{ id: "open" as const, label: diagnoseDone ? "Left open" : "To decide", count: normalized.open }]
      : []),
  ];

  const shownCategories = new Set([...matrix.cellMap.values()].flat().map(classifyFindingCategory));

  const handleSelectCell = (cellKey: string) => {
    if (guided.playing) guided.skip();
    setSelectedCellKey(cellKey);
    setSelectedFindingIdx(0);
    setExpandedReason(false);
  };

  const showDiagnoseBlueprint = Boolean(liveAgent?.working && normalized.total === 0);

  return (
    <div data-dsw-waiting={showDiagnoseBlueprint} className="@container relative flex min-w-0 flex-col gap-4">
      {liveAgent?.working && <DswLiveActionStrip choreography={liveAgent} reducedMotion={controller.reducedMotion} />}

      {staleCount > 0 && (
        <SceneNotice>
          {staleCount} {staleCount === 1 ? "finding" : "findings"} may be outdated after cleaning. The board shows the
          recorded decisions.
        </SceneNotice>
      )}

      {/* Filter pills + backend-authoritative classification summary */}
      <div data-dsw-reveal="filters" className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterTabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  setSelectedFindingIdx(0);
                  setExpandedReason(false);
                }}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  active
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-card text-foreground/85 hover:bg-muted/60",
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn("font-mono text-[11px] tabular-nums", active ? "opacity-80" : "text-muted-foreground")}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="font-mono text-[11px] tabular-nums">
            {normalized.classified} settled · {normalized.open} {diagnoseDone ? "left open" : "to decide"}
          </span>
          {normalized.otherResultsCount > 0 && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-6 px-2 text-[11px] text-muted-foreground"
              onClick={() => setOtherResultsOpen(true)}
            >
              {normalized.otherResultsCount} other results
            </Button>
          )}
        </div>
      </div>

      {/* Diagnosis Board Matrix */}
      <SceneSectionBox
        ariaLabel="Diagnosis board"
        title="What was found, and what was decided"
        subtitle={
          matrix.activeGroups.length > 0
            ? "What the checks found, by column. Select a cell to read why."
            : "No finding matches this filter."
        }
        className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
        action={
          <>
            <StoryReplayButton story={guided} label="Replay triage" />
            {matrix.scopes.length > 10 && (
              <div className="relative w-44">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter columns…"
                  aria-label="Filter columns in diagnosis board"
                  className="h-7 pl-8 text-xs"
                />
              </div>
            )}
          </>
        }
        bodyClassName="p-0"
        footer={
          activeFinding && activeCategory && activeScope && activeGroupKey ? (
            <div className="flex flex-col gap-3">
              {/* Multi-finding selector when a single matrix cell contains > 1 finding */}
              {activeCellItems.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    {activeCellItems.length} findings here:
                  </span>
                  {activeCellItems.map((item, idx) => (
                    <button
                      key={item.id ?? `${item.check}-${idx}`}
                      type="button"
                      onClick={() => {
                        setSelectedFindingIdx(idx);
                        setExpandedReason(false);
                      }}
                      className={cn(
                        "cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors",
                        idx === safeFindingIdx
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-background text-foreground/80 hover:bg-muted",
                      )}
                    >
                      {findingName(item)}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground text-xs">{findingName(activeFinding)}</span>
                    <span className="rounded border border-border bg-background px-1.5 py-px font-mono text-[11px] text-foreground">
                      {activeScope}
                    </span>
                    <Badge
                      variant="outline"
                      className={cn("h-5 px-1.5 text-[10.5px]", categoryMeta(activeCategory, diagnoseDone).badgeClass)}
                    >
                      {categoryMeta(activeCategory, diagnoseDone).label}
                    </Badge>
                    {(activeFinding.stale || fullActiveFinding?.stale) && (
                      <Badge
                        variant="outline"
                        className="h-5 border-amber-500/35 bg-amber-500/10 px-1.5 text-[10px] text-amber-800 dark:text-amber-300"
                      >
                        Stale
                      </Badge>
                    )}
                    <WorkspaceAskButton
                      focus={{
                        kind: "finding",
                        label: findingName(activeFinding),
                        detail: `${activeScope} · ${categoryMeta(activeCategory, diagnoseDone).label}`,
                      }}
                    />
                  </div>

                  {displayReason ? (
                    <div className="text-muted-foreground text-xs leading-relaxed">
                      <p>{expandedReason ? fullReason : displayReason}</p>
                      {hasExcerpt && (
                        <button
                          type="button"
                          onClick={() => setExpandedReason((v) => !v)}
                          className="mt-1 cursor-pointer font-medium text-[11px] text-teal-700 hover:underline dark:text-teal-300"
                        >
                          {expandedReason ? "Show excerpt" : "Read full rationale"}
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-xs">No classification rationale recorded yet.</p>
                  )}

                  {countFacts(activeFinding.counts).length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                      {countFacts(activeFinding.counts).map(({ label, value }) => (
                        <span
                          key={label}
                          className="rounded border border-border/70 bg-background px-1.5 py-0.5 tabular-nums"
                        >
                          {label}: <strong className="text-foreground">{value}</strong>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Actions: Inspect linked treatment, open full inspector to classify, or inspect column */}
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {activeFinding.treatments && activeFinding.treatments.length > 0 && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-7 gap-1 bg-background whitespace-nowrap"
                      onClick={() => {
                        const firstStepId = activeFinding.treatments?.[0];
                        if (firstStepId && stepById.has(firstStepId)) {
                          setSelectedStepId(firstStepId);
                        }
                        onSelectPhase("treat");
                      }}
                    >
                      {(() => {
                        const step = activeFinding.treatments?.[0]
                          ? stepById.get(activeFinding.treatments[0])
                          : undefined;
                        return step ? `Step · ${stepKindLabel(step.kind)}` : "Inspect cleaning";
                      })()}
                      <ArrowRight data-icon="inline-end" className="size-3" />
                    </Button>
                  )}
                  {fullActiveFinding && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-7 gap-1 bg-background whitespace-nowrap"
                      onClick={() => setEvidenceDialogOpen(true)}
                    >
                      Evidence &amp; details
                    </Button>
                  )}
                  {activeScope !== WHOLE_TABLE && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="h-7 gap-1 text-muted-foreground"
                      onClick={() => onInspectColumnInTable(activeScope)}
                    >
                      Table
                      <ExternalLink data-icon="inline-end" className="size-3" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ) : undefined
        }
      >
        {liveAgent?.working && <DswLiveScanBeam actor={liveAgent.actor} reducedMotion={controller.reducedMotion} />}
        <StoryNarratorBar story={guided}>
          {activeTriageCell &&
            (guided.beat === 0 ? (
              <>
                Inspecting <strong className="font-mono text-foreground">{activeTriageCell.scope}</strong> ·{" "}
                <span>{DIAGNOSE_GROUP_LABELS[activeTriageCell.group]}</span> — checking evidence below…
              </>
            ) : (
              <>
                Classified <strong className="font-mono text-foreground">{activeTriageCell.scope}</strong> ·{" "}
                <span>{DIAGNOSE_GROUP_LABELS[activeTriageCell.group]}</span> →{" "}
                <strong>{categoryMeta(activeTriageCell.topCat, diagnoseDone).label}</strong>
              </>
            ))}
        </StoryNarratorBar>
        {matrix.scopes.length === 0 || matrix.activeGroups.length === 0 ? (
          showDiagnoseBlueprint ? (
            <div className="overflow-x-auto px-4 pt-3 pb-4">
              <div className="flex min-w-[32rem] flex-col gap-2">
                {["dg-sk-1", "dg-sk-2", "dg-sk-3", "dg-sk-4"].map((rowKey, rIdx) => (
                  <div key={rowKey} className="grid grid-cols-[10rem_repeat(4,minmax(0,1fr))] items-center gap-2">
                    <Skeleton className="h-3.5 w-28 rounded" />
                    {["c1", "c2", "c3", "c4"].map((colKey, cIdx) => (
                      <Skeleton
                        key={`${rowKey}-${colKey}`}
                        className={cn("h-7 w-full rounded-md", (rIdx + cIdx) % 2 === 0 ? "opacity-80" : "opacity-35")}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="px-4 py-8 text-center text-muted-foreground text-xs">
              {normalized.total === 0
                ? "No quality findings recorded for this run yet."
                : "No findings match the current filter."}
            </div>
          )
        ) : (
          <div className="overflow-x-auto px-4 pt-3 pb-4">
            <table className="w-full min-w-[36rem] border-separate border-spacing-1 text-xs">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 w-44 bg-card px-2 py-1.5 text-left font-medium text-[11px] text-muted-foreground">
                    Column
                  </th>
                  {matrix.activeGroups.map((group) => (
                    <th
                      key={group}
                      className={cn(
                        "px-1.5 py-1.5 text-center font-medium text-[11px] text-muted-foreground transition-colors",
                        activeTriageCell?.group === group && "rounded-md bg-sky-500/10 text-sky-800 dark:text-sky-300",
                      )}
                    >
                      {DIAGNOSE_GROUP_LABELS[group]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.scopes.map((scope) => (
                  <tr key={scope}>
                    <th
                      className={cn(
                        "sticky left-0 z-10 bg-card px-2 py-1 text-left font-mono font-medium text-[11.5px] text-foreground transition-colors",
                        activeTriageCell?.scope === scope && "text-sky-700 dark:text-sky-300",
                      )}
                    >
                      <span className="block max-w-40 truncate" title={scope}>
                        {scope}
                      </span>
                    </th>
                    {matrix.activeGroups.map((group) => {
                      const cellKey = `${scope}::${group}`;
                      const cellItems = matrix.cellMap.get(cellKey);
                      if (!cellItems || cellItems.length === 0) {
                        return (
                          <td key={group} className="rounded-md bg-muted/35 p-0 text-center">
                            <span className="block py-1.5 text-[10px] text-muted-foreground/35">·</span>
                          </td>
                        );
                      }
                      const topCat = cellItems.reduce<CellCategory>((best, item) => {
                        const cat = classifyFindingCategory(item);
                        return PRIORITY[cat] > PRIORITY[best] ? cat : best;
                      }, classifyFindingCategory(cellItems[0]));
                      const meta = categoryMeta(topCat, diagnoseDone);
                      const isPicked = effectiveCellKey === cellKey;
                      const mixed = cellItems.some((item) => classifyFindingCategory(item) !== topCat);

                      const triageIdx = triageIndexByCell.get(cellKey);
                      const gState = triageIdx !== undefined ? guided.itemState(triageIdx) : "done";
                      const isWaitingTriage = guided.playing && gState === "waiting";
                      const isReviewingNow = guided.playing && gState === "active" && guided.beat === 0;
                      const isJustSettled = guided.playing && gState === "active" && guided.beat === 1;

                      const buttonLabel = isReviewingNow
                        ? "Reviewing…"
                        : isWaitingTriage
                          ? cellItems.length === 1
                            ? "Found"
                            : `${cellItems.length} · Found`
                          : mixed
                            ? `${cellItems.length} findings`
                            : cellItems.length === 1
                              ? meta.label
                              : `${cellItems.length} · ${meta.label}`;

                      const buttonTone = isReviewingNow
                        ? "border border-sky-500 bg-sky-500/12 text-sky-800 ring-2 ring-sky-500/25 scale-[1.03] dark:text-sky-200"
                        : isWaitingTriage
                          ? "border border-border/80 bg-muted/65 text-muted-foreground hover:bg-muted"
                          : meta.cellClass;

                      return (
                        <td key={group} className="p-0">
                          <button
                            ref={triageIdx !== undefined ? guided.bindItem(triageIdx) : undefined}
                            type="button"
                            onClick={() => handleSelectCell(cellKey)}
                            className={cn(
                              "w-full cursor-pointer whitespace-nowrap rounded-md px-2 py-1.5 text-center font-medium text-[11px] transition-all duration-300",
                              buttonTone,
                              isJustSettled && "scale-[1.03] ring-2 ring-teal-500/35",
                              isPicked && !isReviewingNow && "ring-1.5 ring-foreground ring-offset-1 ring-offset-card",
                            )}
                          >
                            {buttonLabel}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="mt-3 flex flex-col gap-1.5 text-[11.5px] leading-relaxed">
              {CATEGORIES.filter((cat) => shownCategories.has(cat)).map((cat) => (
                <div key={cat} className="flex items-baseline gap-2.5">
                  <dt className="w-24 shrink-0">
                    <span
                      className={cn(
                        "inline-flex rounded border px-1.5 py-px font-medium text-[11px]",
                        categoryMeta(cat, diagnoseDone).badgeClass,
                      )}
                    >
                      {categoryMeta(cat, diagnoseDone).label}
                    </span>
                  </dt>
                  <dd className="text-muted-foreground">{categoryMeaning(cat, diagnoseDone)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </SceneSectionBox>

      {/* Full Finding Evidence Dialog */}
      <SceneDetailDialog
        open={evidenceDialogOpen && Boolean(activeFinding)}
        onOpenChange={setEvidenceDialogOpen}
        title={activeFinding ? findingName(activeFinding) : "Finding evidence"}
        description={
          activeScope && activeGroupKey ? `${activeScope} · ${DIAGNOSE_GROUP_LABELS[activeGroupKey]}` : undefined
        }
      >
        {activeFinding && (
          <div className="flex flex-col gap-3.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {activeCategory && (
                <Badge
                  variant="outline"
                  className={cn("h-5 px-2 text-[10.5px]", categoryMeta(activeCategory, diagnoseDone).badgeClass)}
                >
                  {categoryMeta(activeCategory, diagnoseDone).label}
                </Badge>
              )}
              {activeFinding.part && (
                <Badge variant="outline" className="h-5 px-2 font-mono text-[10.5px]">
                  {PART_LABELS[activeFinding.part] ?? activeFinding.part}
                </Badge>
              )}
              {activeFinding.source && (
                <Badge variant="outline" className="h-5 px-2 font-mono text-[10.5px]">
                  {SOURCE_LABELS[activeFinding.source] ?? activeFinding.source}
                </Badge>
              )}
            </div>

            <div>
              <div className="font-medium text-foreground">Full rationale</div>
              <p className="mt-1 text-muted-foreground leading-relaxed">
                {fullReason ?? "No rationale recorded for this finding."}
              </p>
            </div>

            {countFacts(activeFinding.counts).length > 0 && (
              <div>
                <div className="font-medium text-foreground">Counts</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[11px]">
                  {countFacts(activeFinding.counts).map(({ label, value }) => (
                    <span key={label} className="rounded border bg-muted/40 px-2 py-0.5 tabular-nums">
                      {label}: <strong className="text-foreground">{value}</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {scalarEntries(activeFinding.statistics).length > 0 && (
              <div>
                <div className="font-medium text-foreground">Statistics</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[11px]">
                  {scalarEntries(activeFinding.statistics).map(([k, v]) => (
                    <span key={k} className="rounded border bg-muted/40 px-2 py-0.5 tabular-nums">
                      {k}: <strong className="text-foreground">{v}</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </SceneDetailDialog>

      {/* Clear / Skipped / Rejected results modal */}
      <SceneDetailDialog
        open={otherResultsOpen}
        onOpenChange={setOtherResultsOpen}
        title="Results that need nothing from you"
        description={`${normalized.otherResultsCount} results: checks that came back clear or were skipped, and what was measured about the outcome.`}
      >
        {normalized.otherResults.length === 0 ? (
          <p className="text-muted-foreground text-xs">No additional records available.</p>
        ) : (
          <ul className="divide-y rounded-lg border text-xs">
            {normalized.otherResults.map((item, idx) => (
              <li key={item.id ?? `${item.check}-${idx}`} className="flex flex-col gap-0.5 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{findingName(item)}</span>
                  <Badge variant="outline" className="h-4.5 px-1.5 text-[10px]">
                    {resultLabel(item.kind, item.source)}
                  </Badge>
                </div>
                {item.columns && item.columns.length > 0 && (
                  <span className="font-mono text-[10.5px] text-muted-foreground">{item.columns.join(", ")}</span>
                )}
                {item.reason && <p className="text-muted-foreground">{plainReason(item.reason)}</p>}
              </li>
            ))}
          </ul>
        )}
      </SceneDetailDialog>
    </div>
  );
}
