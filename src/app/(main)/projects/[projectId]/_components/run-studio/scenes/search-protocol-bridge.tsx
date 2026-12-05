"use client";

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { useQueries } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, BookOpen, Check, FileText, Lock, Maximize2, RotateCcw, SkipForward } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApiQuery } from "@/hooks/use-api";
import { fetchArtifacts, type RunArtifactItem } from "@/lib/api/services/fetch-artifacts";
import type { SearchContent } from "@/lib/run-stream/run-state";
import { ApiError } from "@/types/api";

import { AgentAvatar, AgentCursor, launchFlight } from "../run-bits";
import { AGENTS } from "../run-meta";
import { useSceneAutoPlay } from "../use-scene-auto-play";
import { WorkspaceContext } from "../workspace-context";
import { Bone } from "./scene-ui";

const ARTIFACT_SCHEMAS = {
  card: "dataset.data_card/v1",
  snapshot: "dataset.snapshot/v1",
  litBase: "hypothesis.literature_base/v1",
  hypotheses: "hypothesis.hypotheses/v2",
} as const;

const queryRetryOptions = {
  retry: (count: number, error: Error) =>
    count < 1 && (!(error instanceof ApiError) || error.code === "RATE_LIMITED" || error.status >= 500),
  retryDelay: (_attempt: number, error: Error) =>
    error instanceof ApiError && error.retryAfter !== null ? error.retryAfter * 1000 : 1000,
  refetchOnWindowFocus: false,
};

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : {};
}

function asRecords(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(asRecord).filter((item) => Object.keys(item).length > 0) : [];
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap((item) => asString(item) ?? []) : [];
}

function humanWords(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/\s/.test(trimmed)) {
    return trimmed.replace(/\b([a-z0-9]+_[a-z0-9_]+)\b/gi, (tok) => tok.replaceAll("_", " "));
  }
  return trimmed.replaceAll("_", " ").replace(/\.+$/, "");
}

function byLatestArtifact(a: RunArtifactItem, b: RunArtifactItem) {
  const versionDiff = (b.version ?? 0) - (a.version ?? 0);
  return versionDiff !== 0 ? versionDiff : Date.parse(b.created_at) - Date.parse(a.created_at);
}

function useBridgeArtifacts(projectId: string | undefined, runId: string | undefined) {
  const enabled = Boolean(projectId && runId);
  const list = useApiQuery(
    ["hypothesis-search-bridge-artifacts", projectId, runId],
    (signal) => fetchArtifacts.getList(projectId ?? "", runId ?? "", signal),
    { ...queryRetryOptions, enabled, staleTime: 25_000 },
  );

  const items = list.data?.data ?? [];
  const keys = Object.keys(ARTIFACT_SCHEMAS) as (keyof typeof ARTIFACT_SCHEMAS)[];
  const chosen = keys.map((key) => {
    const schema = ARTIFACT_SCHEMAS[key];
    return items
      .filter((entry) => entry.schema_id === schema)
      .sort((a, b) => Number(b.primary) - Number(a.primary) || byLatestArtifact(a, b))[0];
  });

  const detailQueries = useQueries({
    queries: chosen.map((artifact) => ({
      ...queryRetryOptions,
      queryKey: ["hypothesis-search-bridge-artifact", projectId, runId, artifact?.id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        artifact && projectId && runId
          ? fetchArtifacts.readJson(projectId, runId, artifact.id, signal)
          : Promise.resolve(null),
      enabled: Boolean(artifact && projectId && runId),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });

  return {
    card: asRecord(detailQueries[0]?.data),
    snapshot: asRecord(detailQueries[1]?.data),
    litBase: asRecord(detailQueries[2]?.data),
    hypotheses: asRecord(detailQueries[3]?.data),
    hasDataset: Boolean(chosen[0] ?? chosen[1]),
  };
}

type ProtocolConcept = {
  key: string;
  label: string;
  columns: string[];
  terms: string[];
};

type ParsedProtocol = {
  version: number;
  locked: boolean;
  question?: string;
  population?: string;
  stratum?: string;
  exposures: ProtocolConcept[];
  outcomes: ProtocolConcept[];
  inclusion: string[];
  exclusion: string[];
  queries: string[];
};

function parseProtocolFromData(
  litBase: JsonRecord,
  snapshot: JsonRecord,
  card: JsonRecord,
  data: SearchContent,
  criteriaRules: string[],
): ParsedProtocol {
  const versions = asRecords(litBase.protocol_versions);
  const latest = versions.at(-1);

  if (latest) {
    const peco = asRecord(latest.peco);
    const parseConcepts = (raw: unknown): ProtocolConcept[] =>
      asRecords(raw).map((entry, idx) => ({
        key: asString(entry.key) ?? `concept-${idx}`,
        label: asString(entry.label) ?? humanWords(asString(entry.key) ?? "Concept"),
        columns: asStrings(entry.columns),
        terms: asStrings(entry.terms),
      }));

    return {
      version: asNumber(latest.version) ?? 1,
      locked: latest.locked !== false,
      question: asString(latest.question),
      population: asString(peco.kind_of_person) ?? asString(peco.population),
      stratum: asString(peco.stratum),
      exposures: parseConcepts(latest.exposures),
      outcomes: parseConcepts(latest.outcomes),
      inclusion: asStrings(latest.inclusion),
      exclusion: asStrings(latest.exclusion),
      queries: asStrings(latest.search_strings).length
        ? asStrings(latest.search_strings)
        : data.queries.map((q) => q.text),
    };
  }

  // Live fallback while Hypothesis is running (before literature_base/v1 is saved at stage end):
  // Derive real inputs from Dataset snapshot/card + streamed SearchContent strategies & queries!
  const mapEntries = asRecords(snapshot.question_map);
  const qText =
    data.strategies.map((s) => s.why).find(Boolean) ?? mapEntries.map((m) => asString(m.question)).find(Boolean);

  const expRows = mapEntries.filter((m) => (asString(m.kind ?? m.role) ?? "").toLowerCase().includes("exposure"));
  const outRows = mapEntries.filter((m) => (asString(m.kind ?? m.role) ?? "").toLowerCase().includes("outcome"));

  const queryTexts = data.queries.map((q) => q.text);
  // Extract recurring short concept phrases from the streamed queries
  const sampleExpTerms = queryTexts
    .slice(0, 4)
    .map((q) => q.split(/\s+/).slice(0, 2).join(" "))
    .filter(Boolean);
  const sampleOutTerms = queryTexts
    .slice(0, 4)
    .map((q) => q.split(/\s+/).slice(2).join(" "))
    .filter(Boolean);

  const uniqueStrings = (arr: string[]) => [...new Set(arr.map((s) => s.trim()).filter(Boolean))];

  const strategyLead = data.strategies[0]?.title.replace(/^Round\s+\d+:\s*/i, "").trim();
  const expCols = expRows.flatMap((r) => (asString(r.column) ? [asString(r.column) ?? ""] : [])).filter(Boolean);
  const outCols = outRows.flatMap((r) => (asString(r.column) ? [asString(r.column) ?? ""] : [])).filter(Boolean);

  const expLabel =
    strategyLead ||
    expRows.map((r) => asString(r.requirement)).find(Boolean) ||
    (expCols[0] ? humanWords(expCols[0]) : "Exposure concept");
  const outLabel =
    outRows.map((r) => asString(r.requirement)).find(Boolean) ||
    (outCols[0] ? humanWords(outCols[0]) : "Outcome concept");

  const incRules = criteriaRules.filter((r) => !r.startsWith("Exclude:"));
  const excRules = criteriaRules.filter((r) => r.startsWith("Exclude:")).map((r) => r.replace(/^Exclude:\s*/i, ""));

  const protocolLocked =
    queryTexts.length > 0 ||
    data.activities.some((a) => /locked search protocol/i.test(a.title)) ||
    data.checks.some((c) => c.key === "protocol" && c.state === "green");

  return {
    version: 1,
    locked: protocolLocked,
    question: qText,
    population: asString(card.unit_of_observation)
      ? `Studies matching ${asString(card.unit_of_observation)}`
      : undefined,
    stratum: asString(asRecord(card.source).filename),
    exposures:
      expRows.length > 0 || queryTexts.length > 0
        ? [
            {
              key: "exposure",
              label: expLabel,
              columns: expCols,
              terms: uniqueStrings(sampleExpTerms).slice(0, 4),
            },
          ]
        : [],
    outcomes:
      outRows.length > 0 || queryTexts.length > 0
        ? [
            {
              key: "outcome",
              label: outLabel,
              columns: outCols,
              terms: uniqueStrings(sampleOutTerms).slice(0, 4),
            },
          ]
        : [],
    inclusion: incRules,
    exclusion: excRules,
    queries: queryTexts,
  };
}

function QueryWordDots({ count }: { count: number }) {
  const ok = count >= 3 && count <= 6;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5" title={`${count} words (target: 3–6 words)`}>
      <span className="flex gap-0.5">
        {Array.from({ length: 6 }, (_, i) => (
          <i
            key={i}
            className={cn(
              "size-1.5 rounded-full",
              i < count ? (ok ? "bg-emerald-500" : "bg-amber-500") : "bg-foreground/15",
            )}
          />
        ))}
      </span>
      <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">{count}w</span>
    </span>
  );
}

type BridgeItem = {
  id: "peco" | "exposure" | "outcome" | "queries";
  category: string;
  summary: string;
  detail?: string;
  slot: string;
  flightLabel: string;
  flightTone: string;
};

const playedSearchBridges = new Set<string>();
const numFmt = new Intl.NumberFormat("en-US");

export function DataCardToProtocolBridge({
  data,
  criteriaRules = [],
  live,
}: {
  data: SearchContent;
  criteriaRules?: string[];
  live: boolean;
}) {
  const workspace = useContext(WorkspaceContext);
  const session = workspace?.session;
  const reducedMotion = Boolean(useReducedMotion());
  const hostRef = useRef<HTMLDivElement>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [showAllQueries, setShowAllQueries] = useState(false);

  const { card, snapshot, litBase, hypotheses, hasDataset } = useBridgeArtifacts(session?.projectId, session?.runId);

  const protocol = useMemo(
    () => parseProtocolFromData(litBase, snapshot, card, data, criteriaRules),
    [card, criteriaRules, data, litBase, snapshot],
  );

  const sourceRec = asRecord(card.source);
  const cardTitle = asString(card.title) ?? asString(sourceRec.filename) ?? "Reviewed Data Card";
  const nRows = asNumber(card.n_rows);
  const nCols = asNumber(card.n_columns);
  const splitRec = { ...asRecord(card.split), ...asRecord(snapshot.split) };
  const expRowCount = asNumber(splitRec.n_exploration) ?? asNumber(asRecord(splitRec.parts).exploration);
  const mapEntries = asRecords(snapshot.question_map);
  const caveats = useMemo(
    () => [...new Set([...asStrings(card.caveats), ...asStrings(snapshot.table_limits)])],
    [card.caveats, snapshot.table_limits],
  );
  const scans = asRecords(hypotheses.exploration_scans);
  const scannedPairs = scans.reduce((sum, s) => sum + (asNumber(s.pairs_tested) ?? 0), 0);

  const expMapRows = mapEntries.filter((m) => (asString(m.kind ?? m.role) ?? "").toLowerCase().includes("exposure"));
  const outMapRows = mapEntries.filter((m) => (asString(m.kind ?? m.role) ?? "").toLowerCase().includes("outcome"));
  const covMapRows = mapEntries.filter((m) => {
    const k = (asString(m.kind ?? m.role) ?? "").toLowerCase();
    return !k.includes("exposure") && !k.includes("outcome");
  });

  const question =
    protocol.question ?? mapEntries.map((m) => asString(m.question)).find(Boolean) ?? workspace?.state.topic;

  const bridgeItems: BridgeItem[] = useMemo(() => {
    const items: BridgeItem[] = [];

    const unitText = asString(card.unit_of_observation);
    const scopeSummary =
      unitText ??
      (nRows !== undefined
        ? `${numFmt.format(nRows)} rows${expRowCount !== undefined ? ` (${numFmt.format(expRowCount)} exploration)` : ""}`
        : (question ?? "Study population & eligibility"));
    items.push({
      id: "peco",
      category: "Scope & unit",
      summary: scopeSummary,
      detail:
        scannedPairs > 0
          ? `Exploration scan checked ${scannedPairs} column pairs · table stratum kept separate`
          : caveats.length > 0
            ? `${caveats.length} Data Card ${caveats.length === 1 ? "caveat" : "caveats"} carried over`
            : "Defines PECO population & screening rules",
      slot: "proto-slot-peco",
      flightLabel: "PECO & rules",
      flightTone: "bg-cyan-600 text-white",
    });

    const expCols = expMapRows.flatMap((r) => (asString(r.column) ? [asString(r.column) ?? ""] : []));
    const expGap = expMapRows.some((r) => (asString(r.coverage) ?? "").toLowerCase() === "gap" || !asString(r.column));
    const expSummary =
      expCols.length > 0
        ? expCols.join(", ")
        : (expMapRows.map((r) => asString(r.requirement)).find(Boolean) ??
          protocol.exposures[0]?.label ??
          "Exposure role");
    items.push({
      id: "exposure",
      category: "Exposure role",
      summary: expSummary,
      detail: expGap
        ? "Procedural gap in table → translated to scholarly mechanism terms"
        : "Column name → translated to field synonyms",
      slot: "proto-slot-exposure",
      flightLabel: "Exposure terms",
      flightTone: expGap ? "bg-amber-600 text-white" : "bg-sky-600 text-white",
    });

    const outCols = outMapRows.flatMap((r) => (asString(r.column) ? [asString(r.column) ?? ""] : []));
    const outSummary =
      outCols.length > 0
        ? outCols.join(", ")
        : (outMapRows.map((r) => asString(r.requirement)).find(Boolean) ??
          protocol.outcomes[0]?.label ??
          "Outcome role");
    items.push({
      id: "outcome",
      category: "Outcome role",
      summary: outSummary,
      detail:
        covMapRows.length > 0
          ? `Target metric + ${covMapRows.length} covariates for confounding/mechanism search`
          : "Column name → translated to outcome synonyms",
      slot: "proto-slot-outcome",
      flightLabel: "Outcome terms",
      flightTone: "bg-violet-600 text-white",
    });

    items.push({
      id: "queries",
      category: "Query matrix",
      summary:
        protocol.queries.length > 0
          ? `${protocol.queries.length} composed queries (3–6 words)`
          : "Compose Exposure × Outcome search strings",
      detail:
        data.sources.length > 0
          ? `Locked for ${data.sources.map((s) => s.name).join(", ")}`
          : "Crosses English concept terms & locks protocol",
      slot: "proto-slot-queries",
      flightLabel: protocol.queries.length > 0 ? `${protocol.queries.length} locked queries` : "Compose queries",
      flightTone: "bg-emerald-600 text-white",
    });

    return items;
  }, [
    card.unit_of_observation,
    caveats.length,
    covMapRows.length,
    data.sources,
    expMapRows,
    expRowCount,
    nRows,
    outMapRows,
    protocol.exposures,
    protocol.outcomes,
    protocol.queries.length,
    question,
    scannedPairs,
  ]);

  const hasProtocolEvidence =
    protocol.queries.length > 0 || protocol.exposures.length > 0 || protocol.outcomes.length > 0;

  const cacheKey = session?.runId ?? "run";
  const autoPlay = useSceneAutoPlay(
    `search-protocol:${cacheKey}`,
    live,
    hasProtocolEvidence,
    reducedMotion,
    playedSearchBridges.has(cacheKey),
  );
  const shouldAutoPlay = autoPlay && !playedSearchBridges.has(cacheKey);

  const [stepIdx, setStepIdx] = useState<number>(() => (shouldAutoPlay ? 0 : bridgeItems.length));
  const [landedIds, setLandedIds] = useState<ReadonlySet<string>>(() =>
    shouldAutoPlay ? new Set() : new Set(bridgeItems.map((b) => b.id)),
  );
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [cursorTarget, setCursorTarget] = useState<string | null>(null);
  const [clickKey, setClickKey] = useState(0);
  const [replayCount, setReplayCount] = useState(0);

  useEffect(() => {
    if (!hasProtocolEvidence) return;
    if (reducedMotion || (!autoPlay && replayCount === 0)) {
      playedSearchBridges.add(cacheKey);
      setLandedIds(new Set(bridgeItems.map((b) => b.id)));
      setStepIdx(bridgeItems.length);
      return;
    }
    if (!playedSearchBridges.has(cacheKey) && stepIdx >= bridgeItems.length && replayCount === 0) {
      setLandedIds(new Set());
      setStepIdx(0);
    }
  }, [autoPlay, bridgeItems, cacheKey, hasProtocolEvidence, reducedMotion, replayCount, stepIdx]);

  const isSettled =
    !hasProtocolEvidence ||
    reducedMotion ||
    stepIdx >= bridgeItems.length ||
    (replayCount === 0 && (!autoPlay || playedSearchBridges.has(cacheKey)));
  const activeItem = !isSettled ? bridgeItems[stepIdx] : undefined;

  // Librarian cursor clicks each Data Card item -> flies chip across -> populates Search Protocol!
  useEffect(() => {
    if (isSettled || !activeItem) {
      if (hasProtocolEvidence) playedSearchBridges.add(cacheKey);
      setSendingId(null);
      setCursorTarget(null);
      return;
    }

    const timers: number[] = [];
    setCursorTarget(`dc-in-${activeItem.id}`);

    timers.push(
      window.setTimeout(() => {
        setClickKey((k) => k + 1);
        setSendingId(activeItem.id);
        const host = hostRef.current;
        const fromEl = host?.querySelector(`[data-bridge-from="${CSS.escape(activeItem.id)}"]`);
        const toEl = host?.querySelector(`[data-bridge-slot="${CSS.escape(activeItem.slot)}"]`);
        launchFlight(fromEl, toEl, activeItem.flightLabel, activeItem.flightTone);
      }, 260),
    );

    timers.push(
      window.setTimeout(() => {
        setSendingId(null);
        setLandedIds((prev) => {
          const next = new Set(prev);
          next.add(activeItem.id);
          return next;
        });
      }, 860),
    );

    timers.push(
      window.setTimeout(() => {
        setStepIdx((idx) => idx + 1);
      }, 1080),
    );

    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [activeItem, cacheKey, hasProtocolEvidence, isSettled]);

  const handleReplay = useCallback(() => {
    setSendingId(null);
    setLandedIds(new Set());
    setReplayCount((c) => c + 1);
    setStepIdx(0);
  }, []);

  const handleSkip = useCallback(() => {
    playedSearchBridges.add(cacheKey);
    setSendingId(null);
    setLandedIds(new Set(bridgeItems.map((b) => b.id)));
    setStepIdx(bridgeItems.length);
  }, [bridgeItems, cacheKey]);

  const visibleQueries = showAllQueries ? protocol.queries : protocol.queries.slice(0, 6);
  const translatedCount = isSettled ? bridgeItems.length : landedIds.size;
  const draftingLive = live && !hasProtocolEvidence;

  return (
    <div ref={hostRef} className="relative min-w-0">
      <AgentCursor
        agent={!reducedMotion && !isSettled ? "librarian" : draftingLive && !reducedMotion ? "librarian" : null}
        container={hostRef}
        target={!isSettled ? cursorTarget : draftingLive ? "dc-in-peco" : null}
        version={`${stepIdx}:${landedIds.size}:${protocol.queries.length}`}
        clickKey={clickKey}
      />

      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        {/* LEFT CARD: Stage 01 Reviewed Data Card Handoff */}
        <section className="min-w-0 overflow-hidden rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
          <header className="flex flex-wrap items-center justify-between gap-2 border-border/60 border-b px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="size-4 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate font-semibold text-sm">{cardTitle}</h3>
                  <span className="rounded-full bg-teal-500/12 px-2 py-0.5 font-medium text-[10.5px] text-teal-700 dark:text-teal-300">
                    From Stage 01
                  </span>
                </div>
                <p className="truncate text-muted-foreground text-xs">
                  {nRows !== undefined && nCols !== undefined
                    ? `${numFmt.format(nRows)} rows · ${nCols} columns · Librarian extracts search concepts`
                    : "Librarian reads roles, columns, and limits to plan the search"}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground">
              {translatedCount}/{bridgeItems.length} used
            </span>
          </header>

          {question && (
            <div className="border-border/60 border-b bg-muted/25 px-4 py-2.5">
              <span className="block font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">
                Research question
              </span>
              <p className="mt-0.5 line-clamp-2 font-medium text-foreground text-xs leading-relaxed">{question}</p>
            </div>
          )}

          <table className="w-full table-fixed border-collapse text-left text-xs">
            <colgroup>
              <col style={{ width: "28%" }} />
              <col style={{ width: "50%" }} />
              <col style={{ width: "22%" }} />
            </colgroup>
            <thead>
              <tr className="border-border/60 border-b bg-muted/40 text-[10.5px] text-muted-foreground uppercase tracking-wide">
                <th scope="col" className="px-3.5 py-2 font-medium">
                  Data Card field
                </th>
                <th scope="col" className="px-2.5 py-2 font-medium">
                  Recorded input
                </th>
                <th scope="col" className="px-3.5 py-2 text-right font-medium">
                  Protocol
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {bridgeItems.map((item) => {
                const used = isSettled || landedIds.has(item.id);
                const sending = sendingId === item.id;
                const activeTarget = !isSettled && activeItem?.id === item.id;
                return (
                  <tr
                    key={item.id}
                    data-cursor={`dc-in-${item.id}`}
                    className={cn(
                      "transition-colors duration-200",
                      (activeTarget || sending) && "bg-cyan-500/10 ring-1 ring-inset ring-cyan-500/35",
                    )}
                  >
                    <th scope="row" className="px-3.5 py-2.5 align-top font-medium text-foreground">
                      <span data-bridge-from={item.id} className="inline-block">
                        {item.category}
                      </span>
                    </th>
                    <td className="px-2.5 py-2.5 align-top">
                      <p className="line-clamp-2 break-words font-mono font-medium text-[11.5px] text-foreground/90 leading-snug">
                        {item.summary}
                      </p>
                      {item.detail && (
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">{item.detail}</p>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right align-top">
                      {sending ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 px-2 py-0.5 font-medium text-[10.5px] text-cyan-700 dark:text-cyan-300">
                          Mapping
                          <ArrowRight className="size-2.5" />
                        </span>
                      ) : used && hasProtocolEvidence ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-medium text-[10.5px] text-emerald-700 dark:text-emerald-300">
                          <Check className="size-2.5" strokeWidth={2.75} />
                          Mapped
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-muted px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                          {draftingLive ? "Reading…" : "Ready"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        {/* RIGHT CARD: Literature Search Protocol (PECO, Synonyms & Locked Queries) */}
        <section className="min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
          <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <BookOpen className="size-4 shrink-0 text-cyan-600 dark:text-cyan-400" aria-hidden />
              <h3 className="truncate font-semibold text-sm">Literature Search Protocol</h3>
              {protocol.locked && (isSettled || landedIds.has("queries")) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-medium text-[10.5px] text-emerald-700 dark:text-emerald-300">
                  <Lock className="size-2.5" />
                  Locked · v{protocol.version}
                </span>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5 text-xs">
              {!isSettled && hasProtocolEvidence ? (
                <Button type="button" variant="ghost" size="xs" onClick={handleSkip}>
                  <SkipForward className="size-3.5" aria-hidden />
                  Show result
                </Button>
              ) : (
                hasProtocolEvidence &&
                !reducedMotion && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={handleReplay}
                    aria-label="Replay Data Card to Search Protocol mapping"
                  >
                    <RotateCcw className="size-3" aria-hidden />
                    Replay
                  </Button>
                )
              )}
              {(protocol.inclusion.length > 0 || protocol.exclusion.length > 0 || protocol.queries.length > 6) && (
                <Button type="button" variant="outline" size="xs" onClick={() => setModalOpen(true)}>
                  <Maximize2 aria-hidden />
                  Full protocol
                </Button>
              )}
            </div>
          </header>

          {(!isSettled || draftingLive) && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/8 px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <AgentAvatar agent="librarian" size="sm" />
                <span className={cn("shrink-0 font-semibold", AGENTS.librarian.text)}>{AGENTS.librarian.name}</span>
                <span className="truncate text-foreground/90">
                  {draftingLive
                    ? "Analyzing Data Card roles & columns to draft PECO concepts and synonyms…"
                    : `Translating ${activeItem?.category.toLowerCase() ?? "Data Card"} into search protocol`}
                </span>
              </div>
              {!draftingLive && (
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  {stepIdx + 1}/{bridgeItems.length}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-col gap-3 rounded-lg bg-muted/25 p-3.5">
            {/* Slot 1: PECO & Eligibility */}
            <div data-bridge-slot="proto-slot-peco" className="border-border/60 border-b pb-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="font-semibold text-[10.5px] text-muted-foreground uppercase tracking-wide">
                  1 · Population & screening scope (PECO)
                </span>
                {(protocol.inclusion.length > 0 || protocol.exclusion.length > 0) &&
                  (isSettled || landedIds.has("peco")) && (
                    <span className="font-mono text-[10.5px] text-muted-foreground">
                      +{protocol.inclusion.length} include · −{protocol.exclusion.length} exclude
                    </span>
                  )}
              </div>

              {(isSettled || landedIds.has("peco")) && hasProtocolEvidence ? (
                <motion.div
                  initial={reducedMotion || isSettled ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="grid gap-2 text-xs sm:grid-cols-2"
                >
                  <div className="rounded-md border border-border/60 bg-background/75 px-2.5 py-2">
                    <span className="block text-[10.5px] text-muted-foreground">Field population (screens papers)</span>
                    <b className="mt-0.5 block font-medium text-foreground leading-snug">
                      {protocol.population ?? "Empirical studies matching the research domain"}
                    </b>
                  </div>
                  <div className="rounded-md border border-border/60 border-dashed bg-background/50 px-2.5 py-2">
                    <span className="block text-[10.5px] text-muted-foreground">
                      Dataset stratum (context only · never excludes)
                    </span>
                    <span className="mt-0.5 block truncate font-medium text-foreground/85 leading-snug">
                      {protocol.stratum ?? cardTitle}
                    </span>
                  </div>
                </motion.div>
              ) : (
                <Bone active={draftingLive} className="h-10 w-full" />
              )}
            </div>

            {/* Slot 2 & 3: Concept Translation (Columns -> Scholarly English Synonyms) */}
            <div className="grid gap-2.5 border-border/60 border-b pb-3 sm:grid-cols-2">
              <div
                data-bridge-slot="proto-slot-exposure"
                className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-background/75 p-2.5 text-xs"
              >
                <span className="font-semibold text-[10.5px] text-sky-700 uppercase tracking-wide dark:text-sky-300">
                  2 · Exposure synonyms
                </span>
                {(isSettled || landedIds.has("exposure")) && hasProtocolEvidence ? (
                  <motion.div
                    initial={reducedMotion || isSettled ? false : { opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="flex flex-col gap-1.5"
                  >
                    {(protocol.exposures.length > 0
                      ? protocol.exposures
                      : [{ key: "exp", label: "Exposure concept", columns: [], terms: [] }]
                    ).map((concept) => (
                      <div key={concept.key} className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <b className="font-medium text-foreground">{concept.label}</b>
                          {concept.columns.length > 0 ? (
                            <span className="font-mono text-[10px] text-muted-foreground">
                              ← {concept.columns.join(", ")}
                            </span>
                          ) : (
                            <span className="rounded bg-amber-500/15 px-1.5 py-px text-[10px] text-amber-800 dark:text-amber-300">
                              procedural
                            </span>
                          )}
                        </div>
                        {concept.terms.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {concept.terms.map((term) => (
                              <span
                                key={term}
                                className="rounded-md bg-sky-500/12 px-1.5 py-0.5 font-mono text-[10.5px] text-sky-800 dark:text-sky-200"
                              >
                                &ldquo;{term}&rdquo;
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </motion.div>
                ) : (
                  <Bone active={draftingLive} className="h-12 w-full" />
                )}
              </div>

              <div
                data-bridge-slot="proto-slot-outcome"
                className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-background/75 p-2.5 text-xs"
              >
                <span className="font-semibold text-[10.5px] text-violet-700 uppercase tracking-wide dark:text-violet-300">
                  3 · Outcome synonyms
                </span>
                {(isSettled || landedIds.has("outcome")) && hasProtocolEvidence ? (
                  <motion.div
                    initial={reducedMotion || isSettled ? false : { opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="flex flex-col gap-1.5"
                  >
                    {(protocol.outcomes.length > 0
                      ? protocol.outcomes
                      : [{ key: "out", label: "Outcome concept", columns: [], terms: [] }]
                    ).map((concept) => (
                      <div key={concept.key} className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <b className="font-medium text-foreground">{concept.label}</b>
                          {concept.columns.length > 0 && (
                            <span className="font-mono text-[10px] text-muted-foreground">
                              ← {concept.columns.join(", ")}
                            </span>
                          )}
                        </div>
                        {concept.terms.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {concept.terms.map((term) => (
                              <span
                                key={term}
                                className="rounded-md bg-violet-500/12 px-1.5 py-0.5 font-mono text-[10.5px] text-violet-800 dark:text-violet-200"
                              >
                                &ldquo;{term}&rdquo;
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </motion.div>
                ) : (
                  <Bone active={draftingLive} className="h-12 w-full" />
                )}
              </div>
            </div>

            {/* Slot 4: Composed Search Strings (Exposure terms x Outcome terms) */}
            <div data-bridge-slot="proto-slot-queries" className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[10.5px] text-muted-foreground uppercase tracking-wide">
                  4 · Composed search strings (Exposure × Outcome)
                </span>
                {protocol.queries.length > 0 && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {protocol.queries.length} {protocol.queries.length === 1 ? "query" : "queries"}
                  </span>
                )}
              </div>

              {(isSettled || landedIds.has("queries")) && protocol.queries.length > 0 ? (
                <motion.div
                  initial={reducedMotion || isSettled ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col gap-1.5"
                >
                  <ul className="grid gap-1.5 sm:grid-cols-2">
                    {visibleQueries.map((qText, idx) => (
                      <li
                        key={`${qText}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/80 px-2.5 py-1.5"
                      >
                        <span className="min-w-0 truncate font-mono text-xs" title={qText}>
                          {qText}
                        </span>
                        <QueryWordDots count={qText.trim().split(/\s+/).length} />
                      </li>
                    ))}
                  </ul>
                  {protocol.queries.length > 6 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="self-start"
                      onClick={() => setShowAllQueries((v) => !v)}
                    >
                      {showAllQueries ? "Show fewer queries" : `Show all ${protocol.queries.length} composed queries`}
                    </Button>
                  )}
                </motion.div>
              ) : (
                <Bone active={draftingLive} className="h-14 w-full" />
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Full Protocol Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="flex max-h-[86vh] w-[min(94vw,56rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle>Literature Search Protocol</DialogTitle>
              <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 font-medium text-emerald-700 text-xs dark:text-emerald-300">
                v{protocol.version} · {protocol.locked ? "Locked" : "Draft"}
              </span>
            </div>
            <DialogDescription className="text-xs">
              Academic concepts, synonyms, and eligibility criteria derived from the Reviewed Data Card.
            </DialogDescription>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 text-xs">
            {question && (
              <div>
                <h4 className="font-semibold text-muted-foreground uppercase tracking-wide">Question</h4>
                <p className="mt-1 font-medium text-foreground text-sm leading-relaxed">{question}</p>
              </div>
            )}

            {(protocol.inclusion.length > 0 || protocol.exclusion.length > 0) && (
              <div className="grid gap-4 border-t pt-3 sm:grid-cols-2">
                {protocol.inclusion.length > 0 && (
                  <div>
                    <h4 className="mb-1.5 font-semibold text-emerald-700 uppercase tracking-wide dark:text-emerald-300">
                      Inclusion criteria ({protocol.inclusion.length})
                    </h4>
                    <ul className="list-disc space-y-1 pl-4 leading-relaxed">
                      {protocol.inclusion.map((rule) => (
                        <li key={rule}>{rule}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {protocol.exclusion.length > 0 && (
                  <div>
                    <h4 className="mb-1.5 font-semibold text-rose-700 uppercase tracking-wide dark:text-rose-300">
                      Exclusion criteria ({protocol.exclusion.length})
                    </h4>
                    <ul className="list-disc space-y-1 pl-4 leading-relaxed">
                      {protocol.exclusion.map((rule) => (
                        <li key={rule}>{rule}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {protocol.queries.length > 0 && (
              <div className="border-t pt-3">
                <h4 className="mb-2 font-semibold text-muted-foreground uppercase tracking-wide">
                  All composed search strings ({protocol.queries.length})
                </h4>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {protocol.queries.map((qText, idx) => (
                    <li
                      key={`${qText}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded border px-2.5 py-1.5"
                    >
                      <span className="truncate font-mono">{qText}</span>
                      <QueryWordDots count={qText.trim().split(/\s+/).length} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 border-t bg-muted/40 px-5 py-3">
            <Button type="button" variant="outline" size="sm" onClick={() => setModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
