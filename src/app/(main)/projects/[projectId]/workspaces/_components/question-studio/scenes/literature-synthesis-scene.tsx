"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import {
  ArrowRight,
  BookOpen,
  BookOpenText,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Play,
  Search,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type {
  HswStudioEvidenceCard,
  HswStudioGap,
  HswStudioSource,
  HswStudioSummary,
  QuestionCanvasResponse,
} from "@/lib/api/services/hsw";

import type { LiveAgentChoreography } from "../../data-studio/sheet/live-agent-choreography";
import { StoryNarratorBar, StoryReplayButton, useGuidedStory } from "../../data-studio/sheet/result-story";
import { WorkspaceAskButton } from "../../workspace-ask";
import { type HswLiveFeedData, LiveResultTicker, LiveScanBeam } from "../hsw-live-effects";
import { countFilledCanvasPieces, HswResearchCanvasView } from "./hsw-research-canvas";
import {
  formatMaybeInt,
  formatScreeningCriterion,
  HswDetailDialog,
  HswNotice,
  HswSection,
  humanizeHswKey,
  shortSourceCite,
} from "./scene-shared";

type LitFilter = "all" | "included" | "screening" | "excluded" | "other";

function isExcludeOutcome(outcome: string | null | undefined): boolean {
  const o = (outcome ?? "").trim().toLowerCase();
  return o === "exclude" || o === "excluded" || o === "reject" || o === "rejected";
}

function isAdvanceOutcome(outcome: string | null | undefined): boolean {
  const o = (outcome ?? "").trim().toLowerCase();
  return (
    o === "pass" ||
    o === "passed" ||
    o === "advance" ||
    o === "include" ||
    o === "included" ||
    o === "eligible" ||
    o === "keep"
  );
}

function isFullTextPendingOutcome(outcome: string | null | undefined): boolean {
  const o = (outcome ?? "").trim().toLowerCase();
  return o === "uncertain" || o === "maybe" || o === "full_text" || o === "needs_full_text" || o === "check_full_text";
}

function normalizeSourceStatus(src: HswStudioSource): "included" | "excluded" | "screening" | "other" {
  const s = (src.status ?? "").toLowerCase();
  if (s === "included" || s === "kept" || s === "verified") return "included";
  if (s === "excluded" || s === "rejected") return "excluded";
  if (src.decision) {
    if (isExcludeOutcome(src.decision.outcome)) return "excluded";
    return "screening";
  }
  if (src.reason?.trim()) return "screening";
  return "other";
}

function sourceStatusBadge(src: HswStudioSource): { label: string; className: string } {
  const s = (src.status ?? "").toLowerCase();
  if (s === "included" || s === "kept" || s === "verified") {
    return {
      label: "Included",
      className: "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
    };
  }
  if (s === "excluded" || s === "rejected") {
    return {
      label: "Excluded",
      className: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
    };
  }
  if (src.decision) {
    const roundLabel = src.decision.round ? humanizeHswKey(src.decision.round).toLowerCase() : null;
    if (isExcludeOutcome(src.decision.outcome)) {
      return {
        label: roundLabel ? `Excluded · ${roundLabel}` : "Excluded",
        className: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
      };
    }
    if (isAdvanceOutcome(src.decision.outcome)) {
      return {
        label: roundLabel ? `Passed ${roundLabel}` : "Screened",
        className: "border-sky-600/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
      };
    }
    if (isFullTextPendingOutcome(src.decision.outcome)) {
      return {
        label: roundLabel ? `${humanizeHswKey(src.decision.round)} · full text` : "Needs full text",
        className: "border-sky-600/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
      };
    }
    const outcomeText = src.decision.outcome ? humanizeHswKey(src.decision.outcome) : "Screened";
    return {
      label: roundLabel ? `${humanizeHswKey(src.decision.round)} · ${outcomeText.toLowerCase()}` : outcomeText,
      className: "border-sky-600/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
    };
  }
  if ((s === "not_screened" || !s) && src.reason?.trim()) {
    return {
      label: "In screening",
      className: "border-sky-600/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
    };
  }
  return {
    label: humanizeHswKey(src.status),
    className: "border-border bg-muted/40 text-muted-foreground",
  };
}

function readStageCount(stages: Record<string, unknown> | undefined): number | null {
  if (!stages || typeof stages !== "object") return null;
  let best = 0;
  let found = false;
  for (const key of ["abstract", "title_abstract", "title", "screened"]) {
    const entry = stages[key];
    if (typeof entry === "number" && Number.isFinite(entry)) {
      found = true;
      if (entry > best) best = entry;
    } else if (entry && typeof entry === "object") {
      const rec = entry as Record<string, unknown>;
      for (const field of ["screened", "decided", "total", "count", "assessed"]) {
        const val = rec[field];
        if (typeof val === "number" && Number.isFinite(val)) {
          found = true;
          if (val > best) best = val;
        }
      }
    }
  }
  return found ? best : null;
}

function formatDoiHref(doi: string | null | undefined): string | null {
  const cleaned = doi?.trim();
  if (!cleaned) return null;
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  return `https://doi.org/${cleaned.replace(/^doi:\s*/i, "")}`;
}

/* ============================================================================
 * STEP 03 · LITERATURE V2 SCENE
 * ========================================================================== */
export function LiteratureScene({
  storyScope,
  summary,
  liveAgent,
  liveFeed = null,
  reducedMotion = false,
  running,
  onStart,
}: {
  storyScope?: string;
  summary: HswStudioSummary | null | undefined;
  liveAgent?: LiveAgentChoreography | null;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
  running: boolean;
  onStart?: () => void;
}) {
  const [filter, setFilter] = useState<LitFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedSource, setSelectedSource] = useState<HswStudioSource | null>(null);

  const evidence = summary?.evidence;
  const flow = evidence?.flow ?? {};
  const sources = evidence?.sources ?? [];
  const verifiedLit = evidence?.verified_literature ?? [];
  const dataEntries = evidence?.data_entries ?? [];
  const staleSet = useMemo(() => new Set(evidence?.stale_card_ids ?? []), [evidence?.stale_card_ids]);

  // Distinguish title/abstract screening from full-text assessment so early screening rounds are visible without overstating full-text reading.
  const identified =
    typeof flow.identified === "number" ? flow.identified : typeof flow.found === "number" ? flow.found : null;
  const fullTextAssessed =
    typeof flow.full_text === "number" ? flow.full_text : typeof flow.assessed === "number" ? flow.assessed : null;
  const flowScreened =
    typeof flow.screened === "number"
      ? flow.screened
      : typeof flow.title_abstract === "number"
        ? flow.title_abstract
        : typeof flow.abstract === "number"
          ? flow.abstract
          : typeof flow.title === "number"
            ? flow.title
            : readStageCount(evidence?.screening?.stages);
  const sourcesWithScreening = sources.filter(
    (s) => Boolean(s.decision) || normalizeSourceStatus(s) !== "other",
  ).length;
  const screened =
    flowScreened !== null && flowScreened > 0
      ? flowScreened
      : sourcesWithScreening > 0
        ? sourcesWithScreening
        : (fullTextAssessed ?? flowScreened);
  const isTitleAbstractOnly =
    screened !== null &&
    screened > 0 &&
    (fullTextAssessed === null || fullTextAssessed === 0) &&
    verifiedLit.length === 0;
  const includedCount =
    typeof flow.included === "number" ? flow.included : verifiedLit.length > 0 ? verifiedLit.length : null;
  const excludedCount = typeof flow.excluded === "number" ? flow.excluded : null;

  const filterCounts = useMemo(() => {
    let included = 0;
    let screening = 0;
    let excluded = 0;
    let other = 0;
    for (const s of sources) {
      const st = normalizeSourceStatus(s);
      if (st === "included") included += 1;
      else if (st === "excluded") excluded += 1;
      else if (st === "screening") screening += 1;
      else other += 1;
    }
    return { all: sources.length, included, screening, excluded, other };
  }, [sources]);

  const filteredSources = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sources.filter((s) => {
      const norm = normalizeSourceStatus(s);
      if (filter !== "all" && norm !== filter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        (s.authors ?? []).some((a) => a.toLowerCase().includes(q)) ||
        (s.reason ?? "").toLowerCase().includes(q) ||
        (s.doi ?? "").toLowerCase().includes(q)
      );
    });
  }, [sources, filter, search]);

  const hasBar = includedCount !== null && excludedCount !== null && includedCount + excludedCount > 0;
  const includedPct = hasBar ? Math.round((includedCount / (includedCount + excludedCount)) * 100) : 0;

  const guided = useGuidedStory({
    scopeKey: `${storyScope ?? "hsw"}:literature:${filter}:${search.trim()}`,
    total: filteredSources.length,
    beatsPerItem: 2,
    beatMs: 440,
    isLive: Boolean(liveAgent?.working) && filteredSources.length > 0,
    reducedMotion,
    signature: `lit:${filteredSources.map((s) => `${s.id ?? s.title.slice(0, 16)}:${s.status}`).join("|")}`,
    scrollBlock: "center",
  });
  const activePaper = guided.playing ? (filteredSources[guided.activeIndex] ?? null) : null;

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {liveAgent?.working && (
        <LiveResultTicker choreography={liveAgent} liveFeed={liveFeed} reducedMotion={reducedMotion} />
      )}

      {staleSet.size > 0 && (
        <HswNotice>
          {staleSet.size} outdated literature {staleSet.size === 1 ? "card is" : "cards are"} separated from current
          verified evidence.
        </HswNotice>
      )}

      {/* 1. PRISMA Screening Flow KPI Band */}
      <div className="grid grid-cols-2 gap-2.5 @2xl:grid-cols-4">
        {[
          { label: "Identified", value: identified, sub: null as string | null },
          {
            label: isTitleAbstractOnly ? "Screened (title/abstract)" : "Screened",
            value: screened,
            sub:
              fullTextAssessed !== null && screened !== null && fullTextAssessed !== screened
                ? `${formatMaybeInt(fullTextAssessed)} full-text assessed`
                : null,
          },
          { label: "Included & verified", value: verifiedLit.length || includedCount, sub: null },
          { label: "Excluded", value: excludedCount, sub: null },
        ].map((tile) => (
          <div
            key={tile.label}
            className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border/80 bg-muted/25 px-3.5 py-3"
          >
            {liveAgent?.working && tile.value === null ? (
              <Skeleton className="my-0.5 h-5 w-12 rounded" />
            ) : (
              <span className="truncate font-mono font-semibold text-foreground text-lg leading-tight tabular-nums">
                {formatMaybeInt(tile.value)}
              </span>
            )}
            <span className="truncate text-muted-foreground text-xs">{tile.label}</span>
            {tile.sub && <span className="truncate font-mono text-[10.5px] text-muted-foreground/80">{tile.sub}</span>}
          </div>
        ))}
      </div>

      {/* 2. Screening Proportion Bar & Strict Literature vs Data Evidence Separation */}
      <HswSection
        ariaLabel="Screening flow overview"
        className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
        title={
          screened !== null
            ? isTitleAbstractOnly
              ? `${formatMaybeInt(screened)} studies screened at title/abstract`
              : `${formatMaybeInt(screened)} studies screened`
            : "Literature screening"
        }
        subtitle={
          [
            isTitleAbstractOnly && fullTextAssessed !== null
              ? `${formatMaybeInt(fullTextAssessed)} full-text assessed`
              : null,
            includedCount !== null ? `${formatMaybeInt(includedCount)} included` : null,
            excludedCount !== null ? `${formatMaybeInt(excludedCount)} excluded` : null,
          ]
            .filter(Boolean)
            .join(" · ") || "Screening flow updates as literature searches complete."
        }
        action={
          onStart && !running ? (
            <Button type="button" size="xs" variant="outline" className="h-7 gap-1" onClick={onStart}>
              <Play data-icon="inline-start" className="size-3" />
              Run literature review
            </Button>
          ) : undefined
        }
      >
        {liveAgent?.working && <LiveScanBeam actor={liveAgent.actor} reducedMotion={reducedMotion} />}
        <div className="flex flex-col gap-2.5">
          {hasBar && (
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full bg-teal-600/80 dark:bg-teal-400/80" style={{ width: `${includedPct}%` }} />
              <div className="h-full bg-rose-500/65 dark:bg-rose-400/65" style={{ width: `${100 - includedPct}%` }} />
            </div>
          )}
          <p className="text-muted-foreground text-xs leading-relaxed">
            <strong className="font-medium text-foreground tabular-nums">
              {formatMaybeInt(verifiedLit.length)} verified literature {verifiedLit.length === 1 ? "card" : "cards"}
            </strong>{" "}
            and{" "}
            <strong className="font-medium text-foreground tabular-nums">
              {formatMaybeInt(dataEntries.length)} data {dataEntries.length === 1 ? "entry" : "entries"}
            </strong>{" "}
            are tracked separately in the evidence record.
          </p>
        </div>
      </HswSection>

      {/* 3. Screened Papers Table */}
      <HswSection
        ariaLabel="Screened papers"
        title="Screened papers"
        subtitle={
          sources.length > 0
            ? `${sources.length} recorded ${sources.length === 1 ? "source" : "sources"} in this run`
            : "No sources recorded yet."
        }
        bodyClassName="p-0"
        action={
          <>
            <StoryReplayButton story={guided} label="Replay screening" />
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "all" as const, label: "All", count: filterCounts.all },
                  ...(filterCounts.included > 0
                    ? [{ id: "included" as const, label: "Included", count: filterCounts.included }]
                    : []),
                  ...(filterCounts.screening > 0
                    ? [{ id: "screening" as const, label: "In screening", count: filterCounts.screening }]
                    : []),
                  ...(filterCounts.excluded > 0
                    ? [{ id: "excluded" as const, label: "Excluded", count: filterCounts.excluded }]
                    : []),
                  ...(filterCounts.other > 0
                    ? [{ id: "other" as const, label: "Unscreened", count: filterCounts.other }]
                    : []),
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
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
            {sources.length > 5 && (
              <div className="relative w-44 sm:w-52">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search papers…"
                  aria-label="Search screened papers"
                  className="h-7 bg-background pl-8 text-xs"
                />
              </div>
            )}
          </>
        }
      >
        <StoryNarratorBar story={guided}>
          {activePaper &&
            (guided.beat === 0 ? (
              <>
                Screening <strong>{activePaper.title}</strong>
                {activePaper.year ? ` (${activePaper.year})` : ""}…
              </>
            ) : (
              <>
                <strong>{activePaper.title}</strong> → {sourceStatusBadge(activePaper).label}
                {activePaper.card?.included && activePaper.card?.quote_checked ? " · quote verified" : ""}
              </>
            ))}
        </StoryNarratorBar>
        {filteredSources.length === 0 && !(liveAgent?.working && sources.length === 0) ? (
          <div className="px-4 py-8 text-center text-muted-foreground text-xs">
            {sources.length === 0 ? "No literature sources recorded yet." : "No papers match the current filter."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                  <TableHead className="h-9 w-16 pl-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Year
                  </TableHead>
                  <TableHead className="h-9 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Paper
                  </TableHead>
                  <TableHead className="h-9 w-28 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Decision
                  </TableHead>
                  <TableHead className="h-9 w-64 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Reason
                  </TableHead>
                  <TableHead className="h-9 w-24 pr-4 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Source
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredSources.map((src, idx) => {
                  const status = sourceStatusBadge(src);
                  const href = formatDoiHref(src.doi) ?? formatDoiHref(src.card?.doi);
                  const isVerifiedQuote = Boolean(src.card?.included && src.card?.quote_checked);
                  const isStale = Boolean(src.card?.id && staleSet.has(src.card.id));
                  const gState = guided.itemState(idx);
                  const isWaiting = guided.playing && gState === "waiting";
                  const isActive = guided.playing && gState === "active";
                  const showVerdict = !guided.playing || gState === "done" || (isActive && guided.beat >= 1);
                  return (
                    <TableRow
                      key={`${src.id ?? src.card?.id ?? "src"}-${idx}`}
                      ref={guided.bindItem(idx)}
                      onClick={() => setSelectedSource(src)}
                      className={cn(
                        "cursor-pointer border-border/60 transition-all duration-300 hover:bg-muted/25",
                        isWaiting && "opacity-35",
                        isActive && "bg-sky-500/[0.06] ring-1 ring-inset ring-sky-500/35",
                      )}
                    >
                      <TableCell className="py-3 pl-4 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {src.year ?? "—"}
                      </TableCell>
                      <TableCell className="whitespace-normal py-3">
                        <div className="font-medium text-foreground leading-snug">
                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(event) => event.stopPropagation()}
                              className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              {src.title}
                              <ExternalLink className="ml-1 inline size-3 text-muted-foreground" aria-hidden />
                              <span className="sr-only"> (opens in a new tab)</span>
                            </a>
                          ) : (
                            src.title
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          {src.authors.length > 0 && <span>{shortSourceCite(src.authors, null, src.title)}</span>}
                          {showVerdict && isVerifiedQuote && (
                            <span className="font-mono text-[10px] text-teal-700 dark:text-teal-300">
                              · quote verified
                            </span>
                          )}
                          {showVerdict && isStale && (
                            <span className="font-mono text-[10px] text-amber-700 dark:text-amber-300">· stale</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="py-3">
                        {showVerdict ? (
                          <Badge
                            variant="outline"
                            className={cn(
                              "h-5 px-2 text-[10.5px] transition-transform duration-200",
                              isActive && guided.beat === 1 && "scale-105",
                              status.className,
                            )}
                          >
                            {status.label}
                          </Badge>
                        ) : (
                          <span className="inline-flex h-5 items-center rounded-full border border-sky-500/35 bg-sky-500/10 px-2 font-mono text-[10px] text-sky-800 dark:text-sky-200">
                            {isActive ? "Screening…" : "Queued"}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="max-w-64 whitespace-normal py-3 text-muted-foreground">
                        <span
                          className={cn(
                            "line-clamp-2 leading-relaxed transition-opacity duration-300",
                            !showVerdict && "opacity-35",
                          )}
                        >
                          {src.reason ?? "—"}
                        </span>
                      </TableCell>
                      <TableCell className="py-3 pr-4 text-right">
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          className="h-7 gap-1 text-foreground"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSource(src);
                          }}
                        >
                          Detail
                          <ChevronRight data-icon="inline-end" className="size-3" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {liveAgent?.working && filter === "all" && !search.trim() && (
                  <TableRow
                    key={`ghost-lit-${sources.length}`}
                    className="border-sky-500/20 bg-sky-500/[0.03] hover:bg-sky-500/[0.03]"
                  >
                    <TableCell className="py-3 pl-4">
                      <Skeleton className="h-3.5 w-10 rounded" />
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-4/5 rounded" />
                        <Skeleton className="h-3 w-1/3 rounded opacity-70" />
                      </div>
                    </TableCell>
                    <TableCell className="py-3">
                      <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 font-medium text-[10.5px] text-sky-800 dark:text-sky-300">
                        <span
                          className={cn("size-1.5 rounded-full bg-sky-500", !reducedMotion && "animate-pulse")}
                          aria-hidden
                        />
                        Screening…
                      </span>
                    </TableCell>
                    <TableCell className="py-3">
                      <Skeleton className="h-3.5 w-11/12 rounded" />
                    </TableCell>
                    <TableCell className="py-3 pr-4 text-right">
                      <Skeleton className="ml-auto h-5 w-12 rounded" />
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </HswSection>

      {/* Source Detail Dialog */}
      {(() => {
        const doi = selectedSource?.doi ?? selectedSource?.card?.doi;
        const doiHref = formatDoiHref(doi);
        const normStatus = selectedSource ? normalizeSourceStatus(selectedSource) : "other";
        const statusInfo = selectedSource ? sourceStatusBadge(selectedSource) : null;
        const criterionLabel = formatScreeningCriterion(selectedSource?.decision?.criterion);
        const stageLabel = selectedSource?.decision?.round
          ? `${humanizeHswKey(selectedSource.decision.round)} screening`
          : "Screening decision";

        return (
          <HswDetailDialog
            open={selectedSource !== null}
            onOpenChange={(open) => {
              if (!open) setSelectedSource(null);
            }}
            title={selectedSource?.title ?? "Source detail"}
            description={
              selectedSource
                ? [
                    selectedSource.authors.length > 0 ? selectedSource.authors.join(", ") : null,
                    selectedSource.year ? String(selectedSource.year) : null,
                    selectedSource.card ? `Card v${selectedSource.card.version}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || undefined
                : undefined
            }
            footer={
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <div>
                  {doiHref && (
                    <Button type="button" size="sm" variant="outline" asChild>
                      <a href={doiHref} target="_blank" rel="noopener noreferrer">
                        Open DOI
                        <ExternalLink data-icon="inline-end" className="size-3.5" />
                      </a>
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {selectedSource && (
                    <WorkspaceAskButton
                      focus={{
                        kind: "source",
                        label: selectedSource.title,
                        detail: statusInfo?.label,
                      }}
                      onAsked={() => setSelectedSource(null)}
                    />
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={() => setSelectedSource(null)}>
                    Close
                  </Button>
                </div>
              </div>
            }
          >
            {selectedSource && (
              <div className="flex flex-col gap-3.5 text-xs">
                {/* Status & quality badges */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {statusInfo && (
                    <Badge variant="outline" className={cn("h-5 px-2 text-[10.5px]", statusInfo.className)}>
                      {statusInfo.label}
                    </Badge>
                  )}
                  {selectedSource.card?.evidence_depth && (
                    <Badge variant="outline" className="h-5 px-2 font-mono text-[10.5px] text-muted-foreground">
                      {humanizeHswKey(selectedSource.card.evidence_depth)}
                    </Badge>
                  )}
                  {selectedSource.card?.quote_checked && selectedSource.card.included && (
                    <Badge
                      variant="outline"
                      className="h-5 border-teal-600/30 bg-teal-500/10 px-2 text-[10.5px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                    >
                      Quote verified
                    </Badge>
                  )}
                </div>

                {/* Unified Screening Verdict + Reason */}
                {(Boolean(selectedSource.decision) || Boolean(selectedSource.reason)) && (
                  <div
                    className={cn(
                      "flex flex-col gap-2 rounded-r-lg border border-border/75 border-l-2 px-3.5 py-3",
                      normStatus === "excluded"
                        ? "border-l-amber-500/80 bg-amber-500/[0.04] dark:border-l-amber-400/80"
                        : normStatus === "included"
                          ? "border-l-teal-600/80 bg-teal-500/[0.04] dark:border-l-teal-400/80"
                          : "border-l-border bg-muted/20",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
                        {stageLabel}
                      </span>
                      {criterionLabel && (
                        <span className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground ring-1 ring-border/70">
                          {criterionLabel}
                        </span>
                      )}
                    </div>
                    {selectedSource.reason ? (
                      <p className="text-foreground/95 text-[13px] leading-relaxed">{selectedSource.reason}</p>
                    ) : (
                      <p className="text-muted-foreground">
                        Decision recorded as{" "}
                        <strong className="text-foreground capitalize">{selectedSource.decision?.outcome}</strong>.
                      </p>
                    )}
                  </div>
                )}

                {selectedSource.card?.included && selectedSource.card.quote_checked && selectedSource.card.quote && (
                  <blockquote className="rounded-r-lg border-teal-600/70 border-l-2 bg-muted/20 py-2.5 pr-3.5 pl-3.5 text-foreground/90 text-[13px] italic leading-relaxed dark:border-teal-400/70">
                    &ldquo;{selectedSource.card.quote}&rdquo;
                  </blockquote>
                )}
              </div>
            )}
          </HswDetailDialog>
        );
      })()}
    </div>
  );
}

/* ============================================================================
 * STEP 04 · SYNTHESIS V2 SCENE
 * ========================================================================== */
export function SynthesisScene({
  storyScope,
  summary,
  canvas,
  topic = "",
  runLabel = "",
  runDate,
  liveAgent,
  liveFeed = null,
  reducedMotion = false,
  onOpenHypotheses,
}: {
  storyScope?: string;
  summary: HswStudioSummary | null | undefined;
  canvas?: QuestionCanvasResponse | null;
  topic?: string;
  runLabel?: string;
  runDate?: string;
  liveAgent?: LiveAgentChoreography | null;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
  onOpenHypotheses: () => void;
}) {
  const [viewMode, setViewMode] = useState<"canvas" | "synthesis">("canvas");
  const [selectedCard, setSelectedCard] = useState<HswStudioEvidenceCard | null>(null);
  const [selectedGap, setSelectedGap] = useState<HswStudioGap | null>(null);
  const filledPieces = useMemo(() => countFilledCanvasPieces(canvas), [canvas]);

  const evidence = summary?.evidence;
  const hypotheses = summary?.hypotheses ?? [];
  const verifiedLit = evidence?.verified_literature ?? [];
  const sources = evidence?.sources ?? [];
  const links = evidence?.hypothesis_links ?? [];
  const gaps = evidence?.gaps ?? [];
  const dataEntries = evidence?.data_entries ?? [];
  const staleIds = evidence?.stale_card_ids ?? [];

  const cardById = useMemo(() => new Map(verifiedLit.map((c) => [c.id, c])), [verifiedLit]);
  const sourceByPaperId = useMemo(() => {
    const map = new Map<string, HswStudioSource>();
    for (const s of sources) {
      if (s.id) map.set(s.id, s);
      if (s.card?.id) map.set(s.card.id, s);
    }
    return map;
  }, [sources]);

  const cardDisplayLabel = (card: HswStudioEvidenceCard) => {
    const src = (card.paper_id ? sourceByPaperId.get(card.paper_id) : undefined) ?? sourceByPaperId.get(card.id);
    return shortSourceCite(src?.authors, src?.year, card.title);
  };

  const hypothesisById = useMemo(
    () => new Map(hypotheses.map((h, index) => [h.detail.id, { ...h, label: `H${index + 1}` }])),
    [hypotheses],
  );

  // Match real gaps to each hypothesis link ONLY when `gap.cards` shares a real verified source ID.
  const synthesisRows = useMemo(() => {
    return links.map((link) => {
      const linkedCards = link.verified_source_ids
        .map((cid) => cardById.get(cid))
        .filter((c): c is HswStudioEvidenceCard => Boolean(c));
      const cardIdSet = new Set(link.verified_source_ids);
      const matchedGaps = gaps.filter((g) => (g.cards ?? []).some((cid) => cardIdSet.has(cid)));
      const hyp = hypothesisById.get(link.hypothesis_id);
      return {
        link,
        hypothesis: hyp,
        linkedCards,
        matchedGaps,
      };
    });
  }, [links, cardById, gaps, hypothesisById]);

  const dataEntryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of dataEntries) {
      counts.set(entry.kind, (counts.get(entry.kind) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [dataEntries]);

  const guided = useGuidedStory({
    scopeKey: `${storyScope ?? "hsw"}:synthesis`,
    total: synthesisRows.length,
    beatsPerItem: 3,
    beatMs: 460,
    isLive: Boolean(liveAgent?.working) && synthesisRows.length > 0,
    reducedMotion,
    signature: `syn:${synthesisRows.map((r) => `${r.link.hypothesis_id}:${r.linkedCards.length}:${r.matchedGaps.length}`).join("|")}`,
    scrollBlock: "center",
  });
  const activeRow = guided.playing ? (synthesisRows[guided.activeIndex] ?? null) : null;
  const activeHypId = activeRow?.link.hypothesis_id ?? null;

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {liveAgent?.working && (
        <LiveResultTicker choreography={liveAgent} liveFeed={liveFeed} reducedMotion={reducedMotion} />
      )}

      {canvas && (
        <div
          role="tablist"
          aria-label="Synthesis views"
          className="inline-flex w-fit items-center gap-1 rounded-lg border border-border/80 bg-muted/35 p-1"
        >
          {(
            [
              { id: "canvas" as const, label: "Research canvas", badge: `${filledPieces}/9` },
              {
                id: "synthesis" as const,
                label: "Evidence synthesis",
                badge: synthesisRows.length > 0 ? String(synthesisRows.length) : null,
              },
            ] as const
          ).map((tab) => {
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setViewMode(tab.id)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 font-medium text-xs whitespace-nowrap transition-colors",
                  active ? "bg-background text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.id === "canvas" && <BookOpenText className="size-3.5 shrink-0" aria-hidden />}
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={cn(
                      "rounded px-1 py-px font-mono text-[10px] tabular-nums",
                      active ? "bg-teal-500/12 text-teal-800 dark:text-teal-300" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {viewMode === "canvas" && canvas ? (
        <HswResearchCanvasView
          canvas={canvas}
          topic={topic}
          runLabel={runLabel}
          date={runDate}
          live={Boolean(liveAgent?.working)}
        />
      ) : (
        <>
          {staleIds.length > 0 && (
            <HswNotice>
              {staleIds.length} stale literature {staleIds.length === 1 ? "card is" : "cards are"} excluded from active
              synthesis links.
            </HswNotice>
          )}

          {/* 1. Evidence Behind Each Hypothesis Table */}
          <HswSection
            ariaLabel="Evidence behind each hypothesis"
            title="Evidence behind each hypothesis"
            subtitle={`${verifiedLit.length} verified literature ${verifiedLit.length === 1 ? "source" : "sources"} · ${gaps.length} recorded ${gaps.length === 1 ? "gap" : "gaps"} · ${dataEntries.length} data ${dataEntries.length === 1 ? "entry" : "entries"}`}
            className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
            bodyClassName="p-0"
            action={
              <>
                <StoryReplayButton story={guided} label="Replay synthesis" />
                <Button type="button" size="xs" variant="outline" className="h-7 gap-1" onClick={onOpenHypotheses}>
                  View hypotheses
                  <ArrowRight data-icon="inline-end" className="size-3" />
                </Button>
              </>
            }
          >
            {liveAgent?.working && <LiveScanBeam actor={liveAgent.actor} reducedMotion={reducedMotion} />}
            <StoryNarratorBar story={guided}>
              {activeRow &&
                (guided.beat === 0 ? (
                  <>
                    Linking <strong>{activeRow.linkedCards.length}</strong> verified literature{" "}
                    {activeRow.linkedCards.length === 1 ? "source" : "sources"} for{" "}
                    <strong>{activeRow.hypothesis?.label ?? `Row ${guided.activeIndex + 1}`}</strong>…
                  </>
                ) : guided.beat === 1 ? (
                  <>
                    Mapping research gap ({activeRow.matchedGaps.length} linked) for{" "}
                    <strong>{activeRow.hypothesis?.label ?? `Row ${guided.activeIndex + 1}`}</strong>…
                  </>
                ) : (
                  <>
                    Anchored <strong>{activeRow.hypothesis?.label ?? `Row ${guided.activeIndex + 1}`}</strong> to
                    evidence chain
                  </>
                ))}
            </StoryNarratorBar>
            {synthesisRows.length === 0 && !liveAgent?.working ? (
              <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-muted-foreground text-xs">
                <p>
                  No hypothesis evidence links recorded yet. Hypotheses and their linked literature appear here once
                  drafted in Step 05.
                </p>
                {canvas && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-7 gap-1.5"
                    onClick={() => setViewMode("canvas")}
                  >
                    <BookOpenText className="size-3.5" aria-hidden />
                    Open Research canvas ({filledPieces}/9)
                  </Button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table className="table-fixed text-xs @max-2xl:block">
                  <TableHeader className="@max-2xl:sr-only">
                    <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                      <TableHead className="h-9 w-[26%] pl-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Linked sources
                      </TableHead>
                      <TableHead className="h-9 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Research gap
                      </TableHead>
                      <TableHead className="h-9 w-[45%] pr-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Hypothesis
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="@max-2xl:block">
                    {synthesisRows.map(({ link, hypothesis, linkedCards, matchedGaps }, idx) => {
                      const gState = guided.itemState(idx);
                      const isWaiting = guided.playing && gState === "waiting";
                      const isActive = guided.playing && gState === "active";
                      const showGap = !guided.playing || gState === "done" || (isActive && guided.beat >= 1);
                      const showHyp = !guided.playing || gState === "done" || (isActive && guided.beat >= 2);
                      return (
                        <TableRow
                          key={`${link.hypothesis_id}-v${link.version}`}
                          ref={guided.bindItem(idx)}
                          className={cn(
                            "border-border/60 transition-all duration-300 hover:bg-muted/20 @max-2xl:flex @max-2xl:flex-col @max-2xl:gap-2 @max-2xl:p-4",
                            isWaiting && "opacity-35",
                            isActive && "bg-sky-500/[0.06] ring-1 ring-inset ring-sky-500/35",
                          )}
                        >
                          <TableCell className="whitespace-normal py-3 pl-4 align-middle @max-2xl:p-0">
                            {linkedCards.length > 0 ? (
                              <div className="flex flex-col items-start gap-2">
                                {linkedCards.map((card) => (
                                  <button
                                    key={card.id}
                                    type="button"
                                    onClick={() => setSelectedCard(card)}
                                    title={card.title}
                                    className="group inline-flex max-w-full cursor-pointer items-center gap-2 rounded-md text-left font-medium focus-visible:outline-2 focus-visible:outline-ring"
                                  >
                                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-teal-500/10 text-teal-700 transition-colors group-hover:bg-teal-500/20 dark:text-teal-300">
                                      <BookOpen className="size-3.5" aria-hidden />
                                    </span>
                                    <span className="underline-offset-4 group-hover:underline [overflow-wrap:anywhere]">
                                      {cardDisplayLabel(card)}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">
                                {link.refs.length > 0
                                  ? `${link.refs.length} data / other refs`
                                  : "No verified literature linked"}
                              </span>
                            )}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "whitespace-normal py-3 align-middle text-muted-foreground leading-relaxed transition-opacity duration-300 @max-2xl:p-0",
                              !showGap && "opacity-30",
                            )}
                          >
                            {matchedGaps.length > 0 ? (
                              <div className="flex flex-col gap-1">
                                <span className="line-clamp-2 text-foreground/90">
                                  {matchedGaps[0].text || matchedGaps[0].justification?.open_problem || "Recorded gap"}
                                </span>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedGap(matchedGaps[0])}
                                    className="w-fit cursor-pointer font-medium text-[11px] text-teal-700 hover:underline dark:text-teal-300"
                                  >
                                    Detail
                                  </button>
                                  <WorkspaceAskButton
                                    focus={{
                                      kind: "evidence",
                                      label:
                                        matchedGaps[0].text ||
                                        matchedGaps[0].justification?.open_problem ||
                                        "Recorded research gap",
                                      detail: hypothesis ? `${hypothesis.label}: ${hypothesis.title}` : undefined,
                                    }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span>No directly linked gap recorded</span>
                            )}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "whitespace-normal py-3 pr-4 align-middle transition-opacity duration-300 @max-2xl:order-first @max-2xl:p-0",
                              !showHyp && "opacity-30",
                            )}
                          >
                            <button
                              type="button"
                              onClick={onOpenHypotheses}
                              className="flex w-full cursor-pointer items-center gap-2 text-left font-medium text-foreground transition-colors hover:text-teal-700 dark:hover:text-teal-300"
                            >
                              {hypothesis && (
                                <span
                                  className={cn(
                                    "shrink-0 rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background transition-transform duration-200",
                                    isActive && guided.beat === 2 && "scale-110",
                                  )}
                                >
                                  {hypothesis.label}
                                </span>
                              )}
                              <span className="line-clamp-3 min-w-0 flex-1 leading-relaxed [overflow-wrap:anywhere]">
                                {hypothesis?.claim || link.statement || hypothesis?.title}
                              </span>
                              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                            </button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {liveAgent?.working && (
                      <TableRow
                        key={`ghost-syn-${synthesisRows.length}`}
                        className="border-sky-500/20 bg-sky-500/[0.03] hover:bg-sky-500/[0.03]"
                      >
                        <TableCell className="py-3 pl-4">
                          <div className="flex items-center gap-2">
                            <Skeleton className="size-6 shrink-0 rounded-md" />
                            <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 font-medium text-[10.5px] text-sky-800 dark:text-sky-300">
                              <span
                                className={cn("size-1.5 rounded-full bg-sky-500", !reducedMotion && "animate-pulse")}
                                aria-hidden
                              />
                              Linking…
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="py-3">
                          <Skeleton className="h-3.5 w-11/12 rounded" />
                        </TableCell>
                        <TableCell className="py-3 pr-4">
                          <div className="flex flex-col gap-1.5">
                            <Skeleton className="h-3.5 w-5/6 rounded" />
                            <Skeleton className="h-3 w-1/2 rounded opacity-70" />
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            )}
          </HswSection>

          {/* 2. Source Coverage Matrix (explicitly uses "Linked", never claiming proof) */}
          {verifiedLit.length > 0 && synthesisRows.length > 0 && (
            <HswSection
              ariaLabel="Source coverage matrix"
              title="Source coverage"
              subtitle="Verified literature cards linked in this run. A link indicates referenced context, not proof."
              bodyClassName="p-0"
            >
              <div className="overflow-x-auto">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                      <TableHead className="h-9 min-w-32 pl-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider @lg:min-w-44">
                        Source
                      </TableHead>
                      {synthesisRows.map(({ link, hypothesis }) => (
                        <TableHead key={link.hypothesis_id} scope="col" className="h-10 px-1 text-center">
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                className="px-1"
                                aria-label={`View ${hypothesis?.label ?? "hypothesis"} statement`}
                              >
                                <span className="rounded-md bg-foreground px-1.5 py-0.5 font-mono text-[11px] font-semibold text-background">
                                  {hypothesis?.label ?? "Hypothesis"}
                                </span>
                                <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent
                              aria-label={hypothesis?.label ?? "Hypothesis"}
                              collisionPadding={12}
                              className="max-h-[60dvh] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto p-3 text-sm leading-relaxed [overflow-wrap:anywhere]"
                            >
                              {hypothesis?.claim || link.statement || hypothesis?.title}
                            </PopoverContent>
                          </Popover>
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {verifiedLit.map((card) => (
                      <TableRow key={card.id} className="border-border/60 hover:bg-muted/20">
                        <TableCell className="whitespace-normal py-2.5 pl-4 font-medium text-foreground">
                          <button
                            type="button"
                            onClick={() => setSelectedCard(card)}
                            className="cursor-pointer text-left hover:underline"
                          >
                            {cardDisplayLabel(card)}
                          </button>
                        </TableCell>
                        {synthesisRows.map(({ link }) => {
                          const isLinked = link.verified_source_ids.includes(card.id);
                          const colActive = activeHypId === link.hypothesis_id;
                          return (
                            <TableCell
                              key={link.hypothesis_id}
                              className={cn(
                                "px-1 py-2.5 text-center transition-colors",
                                colActive && "bg-sky-500/[0.06]",
                              )}
                            >
                              {isLinked ? (
                                <button
                                  type="button"
                                  onClick={() => setSelectedCard(card)}
                                  className={cn(
                                    "inline-flex cursor-pointer items-center gap-1 rounded-md border border-teal-600/25 bg-teal-500/10 px-2 py-0.5 font-medium text-[11px] text-teal-800 transition-transform hover:bg-teal-500/15 dark:border-teal-400/30 dark:text-teal-300",
                                    colActive && "ring-1 ring-teal-500/45",
                                  )}
                                >
                                  <Check className="size-3" aria-hidden />
                                  <span className="@max-lg:sr-only">Linked</span>
                                </button>
                              ) : (
                                <span className="text-muted-foreground/45">—</span>
                              )}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </HswSection>
          )}

          {/* 3. Recorded Research Gaps (unlinked or standalone) + Data Evidence Breakdown */}
          {(gaps.length > 0 || dataEntryCounts.length > 0) && (
            <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
              {gaps.length > 0 && (
                <HswSection ariaLabel="Research gaps" title={`Research gaps (${gaps.length})`} bodyClassName="p-0">
                  <ul className="divide-y divide-border/60 border-border/70 border-t">
                    {gaps.map((gap, idx) => (
                      <li key={gap.id ?? idx} className="flex items-start justify-between gap-3 px-4 py-3 text-xs">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground leading-snug">
                            {gap.text || gap.justification?.open_problem || "Research gap"}
                          </p>
                          {gap.kind && (
                            <span className="mt-0.5 block font-mono text-[10.5px] text-muted-foreground capitalize">
                              {humanizeHswKey(gap.kind)}
                            </span>
                          )}
                        </div>
                        <WorkspaceAskButton
                          focus={{
                            kind: "evidence",
                            label: gap.text || gap.justification?.open_problem || "Research gap",
                            prompt: `Explain this research gap "${gap.text || gap.justification?.open_problem || "Research gap"}": is it a real gap in the literature, and how should it shape my hypotheses?`,
                          }}
                        />
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          className="h-6 shrink-0 gap-1"
                          onClick={() => setSelectedGap(gap)}
                        >
                          Detail
                          <ChevronRight data-icon="inline-end" className="size-3" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </HswSection>
              )}

              {dataEntryCounts.length > 0 && (
                <HswSection
                  ariaLabel="Data evidence entries"
                  title={`Data evidence (${dataEntries.length})`}
                  subtitle="Exploration analyses, findings, and patterns tracked separately from literature."
                >
                  <div className="flex flex-wrap gap-2">
                    {dataEntryCounts.map(([kind, count]) => (
                      <div
                        key={kind}
                        className="flex items-center gap-2 rounded-lg border border-border/80 bg-muted/25 px-3 py-2 text-xs"
                      >
                        <span className="font-mono font-semibold text-foreground tabular-nums">{count}</span>
                        <span className="text-muted-foreground capitalize">{humanizeHswKey(kind)}</span>
                      </div>
                    ))}
                  </div>
                </HswSection>
              )}
            </div>
          )}

          {/* 4. Evidence Limit Note */}
          <div className="border-teal-600/70 border-l-2 py-1 pl-4 text-xs dark:border-teal-400/70">
            <div className="font-semibold text-foreground">Evidence limit</div>
            <p className="mt-0.5 text-muted-foreground leading-relaxed">
              Linked literature provides context and identifies open gaps. A link does not imply support or confirmation
              for any hypothesis on this dataset.
            </p>
          </div>

          {/* Verified Source Card Detail Dialog */}
          {(() => {
            const cardHref = formatDoiHref(selectedCard?.doi);
            return (
              <HswDetailDialog
                open={selectedCard !== null}
                onOpenChange={(open) => {
                  if (!open) setSelectedCard(null);
                }}
                title={selectedCard?.title ?? "Evidence card"}
                description={
                  selectedCard
                    ? [
                        cardDisplayLabel(selectedCard),
                        `Card v${selectedCard.version}`,
                        selectedCard.evidence_depth ? humanizeHswKey(selectedCard.evidence_depth) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : undefined
                }
                footer={
                  <div className="flex w-full flex-wrap items-center justify-between gap-2">
                    <div>
                      {cardHref && (
                        <Button type="button" size="sm" variant="outline" asChild>
                          <a href={cardHref} target="_blank" rel="noopener noreferrer">
                            Open DOI
                            <ExternalLink data-icon="inline-end" className="size-3.5" />
                          </a>
                        </Button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {selectedCard && (
                        <WorkspaceAskButton
                          focus={{
                            kind: "evidence",
                            label: selectedCard.title,
                            detail: cardDisplayLabel(selectedCard),
                          }}
                          onAsked={() => setSelectedCard(null)}
                        />
                      )}
                      <Button type="button" size="sm" variant="outline" onClick={() => setSelectedCard(null)}>
                        Close
                      </Button>
                    </div>
                  </div>
                }
              >
                {selectedCard && (
                  <div className="flex flex-col gap-3.5 text-xs">
                    {selectedCard.quote && selectedCard.quote_checked && selectedCard.included && (
                      <blockquote className="rounded-r-lg border-teal-600/70 border-l-2 bg-teal-500/[0.04] py-2.5 pr-3.5 pl-3.5 text-foreground/95 text-[13px] italic leading-relaxed dark:border-teal-400/70">
                        &ldquo;{selectedCard.quote}&rdquo;
                      </blockquote>
                    )}
                    {selectedCard.reason && (
                      <div className="rounded-lg border border-border/75 bg-muted/20 p-3">
                        <div className="font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
                          Rationale &amp; scope
                        </div>
                        <p className="mt-1 text-foreground/90 text-[13px] leading-relaxed">{selectedCard.reason}</p>
                      </div>
                    )}
                  </div>
                )}
              </HswDetailDialog>
            );
          })()}

          {/* Gap Detail Dialog */}
          <HswDetailDialog
            open={selectedGap !== null}
            onOpenChange={(open) => {
              if (!open) setSelectedGap(null);
            }}
            title={
              <span className="flex flex-wrap items-center gap-2">
                <span>Research gap</span>
                {selectedGap?.kind && (
                  <Badge variant="outline" className="h-5 px-2 text-[10.5px] text-muted-foreground">
                    {humanizeHswKey(selectedGap.kind)}
                  </Badge>
                )}
              </span>
            }
            footer={
              <Button type="button" size="sm" variant="outline" onClick={() => setSelectedGap(null)}>
                Close
              </Button>
            }
          >
            {selectedGap && (
              <div className="flex flex-col gap-3.5 text-xs">
                {selectedGap.text && (
                  <div className="rounded-r-lg border-amber-500/75 border-l-2 bg-amber-500/[0.05] px-3.5 py-2.5 dark:border-amber-400/75">
                    <p className="font-medium text-foreground text-[13px] leading-relaxed">{selectedGap.text}</p>
                    {selectedGap.scope && (
                      <p className="mt-1.5 text-muted-foreground leading-relaxed">
                        <strong className="font-medium text-foreground/85">Scope:</strong> {selectedGap.scope}
                      </p>
                    )}
                  </div>
                )}
                {selectedGap.justification && (
                  <dl className="divide-y divide-border/60 rounded-lg border border-border/75 bg-card">
                    {selectedGap.justification.known && (
                      <div className="px-3.5 py-2.5">
                        <dt className="font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
                          What is known
                        </dt>
                        <dd className="mt-1 text-foreground/90 leading-relaxed">{selectedGap.justification.known}</dd>
                      </div>
                    )}
                    {selectedGap.justification.open_problem && (
                      <div className="px-3.5 py-2.5">
                        <dt className="font-mono font-semibold text-[10px] text-amber-800 uppercase tracking-wider dark:text-amber-300">
                          Open problem
                        </dt>
                        <dd className="mt-1 text-foreground/90 leading-relaxed">
                          {selectedGap.justification.open_problem}
                        </dd>
                      </div>
                    )}
                    {selectedGap.justification.contribution && (
                      <div className="px-3.5 py-2.5">
                        <dt className="font-mono font-semibold text-[10px] text-teal-800 uppercase tracking-wider dark:text-teal-300">
                          Expected contribution
                        </dt>
                        <dd className="mt-1 text-foreground/90 leading-relaxed">
                          {selectedGap.justification.contribution}
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
              </div>
            )}
          </HswDetailDialog>
        </>
      )}
    </div>
  );
}
