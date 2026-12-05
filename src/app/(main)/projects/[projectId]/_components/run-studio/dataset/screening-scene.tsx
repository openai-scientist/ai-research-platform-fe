"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { AlertTriangle, Check, Info, Play, RotateCcw, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { type DatasetActivity, number, record, records, string, strings, words } from "@/lib/run-stream/dataset-model";

import { PendingLines } from "../scenes/scene-ui";
import { useSceneAutoPlay } from "../use-scene-auto-play";
import { Signal } from "./scene-ui";
import type { DatasetArtifacts } from "./use-artifacts";

type ScreeningOutcome = "found" | "none_found" | "not_applicable" | "not_assessed" | "unreported";
type CheckStripTone = "major" | "minor" | "clear" | "na";

interface ScreeningIssue {
  id: string;
  key: string;
  checkBase: string;
  label: string;
  columns: string[];
  severity?: string;
  isMajor: boolean;
  detail: string;
  metrics: string[];
}

interface ScreeningCheckItem {
  id: string;
  checkBase: string;
  label: string;
  columns: string[];
  outcome: ScreeningOutcome;
  tone: CheckStripTone;
  reason?: string;
}

const completedScreeningRuns = new Set<string>();
const formatNum = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

function parseOutcome(result: unknown): ScreeningOutcome {
  switch (typeof result === "string" ? result.trim().toLowerCase() : "") {
    case "found":
      return "found";
    case "none_found":
      return "none_found";
    case "not_applicable":
      return "not_applicable";
    case "not_assessed":
    case "unassessed":
      return "not_assessed";
    default:
      return "unreported";
  }
}

function checkLabel(value: unknown): string {
  const id = string(value);
  const kind = id?.split(/[:/]/, 1)[0];
  if (kind === "range") return "Range check";
  if (kind === "not_missing") return "Required values";
  if (kind === "kind_misfit") return "Unit or type mismatch";
  return id ? words(id.replaceAll(":", " ")) : "Screening check";
}

function severityRank(severity?: string): number {
  const value = severity?.trim().toLowerCase() ?? "";
  if (value.includes("block") || value.includes("crit") || value.includes("high")) return 0;
  if (value.includes("major") || value.includes("warn")) return 1;
  if (value.includes("minor") || value.includes("low")) return 2;
  return 3;
}

function cleanFindingText(raw: string): string {
  return raw
    .replace(/\s*Computed on the exploration rows of the split only\.?\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractMetrics(text: string): string[] {
  const metrics: string[] = [];
  const vifMatch = text.match(/variance inflation(?:\s+up to)?\s+([0-9]+(?:\.[0-9]+)?)/i);
  if (vifMatch) metrics.push(`VIF ${vifMatch[1]}`);
  const aucMatch = text.match(/\bAUC\s*([0-9]+(?:\.[0-9]+)?)/i);
  if (aucMatch) metrics.push(`AUC ${aucMatch[1]}`);
  const rowMatch = text.match(/\b(\d+)\s+of\s+(\d+)\s+rows\b/i);
  if (rowMatch) metrics.push(`${rowMatch[1]}/${rowMatch[2]} rows`);
  return metrics.slice(0, 2);
}

function stripBarColor(tone: CheckStripTone, active: boolean) {
  if (tone === "major") return active ? "bg-rose-500" : "bg-amber-500";
  if (tone === "minor") return "bg-sky-500/85";
  if (tone === "clear") return "bg-emerald-500/80";
  return "bg-muted-foreground/30";
}

function stripToneLabel(tone: CheckStripTone) {
  if (tone === "major") return "Major finding";
  if (tone === "minor") return "Minor note";
  if (tone === "clear") return "Passed";
  return "N/A";
}

export function ScreeningScene({
  artifacts,
  events,
  active,
  paused = false,
  reducedMotion,
  stageId,
  embedded = false,
  readyToRun = true,
  replayEpoch = 0,
  follow = true,
  onSelectColumn,
  onScreeningComplete,
}: {
  artifacts: DatasetArtifacts;
  events: DatasetActivity[];
  active: boolean;
  paused?: boolean;
  reducedMotion: boolean;
  stageId?: string;
  embedded?: boolean;
  readyToRun?: boolean;
  replayEpoch?: number;
  follow?: boolean;
  onSelectColumn?: (column: string) => void;
  onScreeningComplete?: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const summary = record(artifacts.snapshot.ida_summary);
  const rawSummaryChecks = records(summary.checks);
  const rawConfiguredChecks = rawSummaryChecks.length ? [] : records(artifacts.snapshot.data_checks);
  const latestScan = events
    .filter((event) => event.type === "dataset.scan" && event.source?.payload.task === "screening")
    .at(-1);
  const waitingForScan = latestScan?.source?.payload.state === "running";
  const basis = record(summary.profile_basis);
  const explorationRows =
    number(basis.n_rows) ??
    number(
      record(artifacts.snapshot.split).parts ? record(record(artifacts.snapshot.split).parts).exploration : undefined,
    ) ??
    number(record(artifacts.card.split).n_exploration) ??
    number(record(record(artifacts.snapshot.table_profile).rows).n);

  const { issues, checks } = useMemo(() => {
    const artifactFindings = records(artifacts.snapshot.findings);
    const parsedArtifactIssues: ScreeningIssue[] = artifactFindings.map((finding, index) => {
      const checkId = string(finding.check_id) ?? string(finding.category) ?? `finding-${index}`;
      const checkBase = checkId.split(/[:/]/, 1)[0].toLowerCase();
      const columns = strings(finding.columns);
      const label = checkLabel(checkId);
      const severity = string(finding.severity);
      const counts = record(finding.counts);
      const checked = number(counts.rows_checked);
      const failing = number(counts.failing);
      const rawText =
        string(finding.text) ?? string(finding.summary) ?? string(finding.reason) ?? string(finding.message) ?? "";
      let detail = cleanFindingText(rawText);
      if (!detail && checked !== undefined && failing !== undefined) {
        detail = `${formatNum.format(failing)} of ${formatNum.format(checked)} checked rows were outside expected limits.`;
      }
      if (!detail) detail = "Flagged during exploration screening for researcher awareness.";
      return {
        id: `screening-issue-${index}`,
        key: `${checkBase}|${columns
          .map((c) => c.toLowerCase())
          .sort()
          .join(",")}`,
        checkBase,
        label,
        columns,
        severity,
        isMajor: severityRank(severity) <= 1,
        detail,
        metrics: extractMetrics(detail),
      };
    });

    const scanEvent = events
      .filter((event) => event.type === "dataset.scan" && event.source)
      .map((event) => record(event.source?.payload))
      .filter((payload) => string(payload.task) === "screening" && string(payload.state) === "completed")
      .at(-1);

    const existingKeys = new Set(parsedArtifactIssues.map((item) => item.key));
    const parsedScanIssues: ScreeningIssue[] = records(scanEvent?.findings).flatMap((finding, index) => {
      const checkId = string(finding.check_id) ?? `scan-${index}`;
      const checkBase = checkId.split(/[:/]/, 1)[0].toLowerCase();
      const columns = strings(finding.columns);
      const key = `${checkBase}|${columns
        .map((c) => c.toLowerCase())
        .sort()
        .join(",")}`;
      if (existingKeys.has(key)) return [];
      return [
        {
          id: `screening-scan-${index}`,
          key,
          checkBase,
          label: checkLabel(checkId),
          columns,
          isMajor: false,
          detail: "Flagged during exploration screening for researcher awareness.",
          metrics: [],
        },
      ];
    });

    const allIssues = [...parsedArtifactIssues, ...parsedScanIssues].sort(
      (a, b) => Number(b.isMajor) - Number(a.isMajor) || a.label.localeCompare(b.label),
    );

    const majorBases = new Set(allIssues.filter((item) => item.isMajor).map((item) => item.checkBase));
    const majorLabels = new Set(allIssues.filter((item) => item.isMajor).map((item) => item.label.toLowerCase()));

    const rawChecks = rawSummaryChecks.length ? rawSummaryChecks : rawConfiguredChecks;
    const allChecks: ScreeningCheckItem[] = rawChecks.map((check, index) => {
      const run = record(check.run);
      const rawId = string(check.check_id) ?? string(check.id) ?? `check-${index + 1}`;
      const checkBase = rawId.split(/[:/]/, 1)[0].toLowerCase();
      const label = checkLabel(rawId);
      const result = check.result ?? run.result;
      const outcome =
        result === undefined && !rawSummaryChecks.length && (check.run === null || check.run === undefined)
          ? "not_assessed"
          : parseOutcome(result);

      let tone: CheckStripTone = "na";
      if (outcome === "found") {
        tone = majorBases.has(checkBase) || majorLabels.has(label.toLowerCase()) ? "major" : "minor";
      } else if (outcome === "none_found") {
        tone = "clear";
      }

      return {
        id: `${rawId}-${index}`,
        checkBase,
        label,
        columns: strings(check.columns),
        outcome,
        tone,
        reason: string(check.reason) ? cleanFindingText(string(check.reason) ?? "") : undefined,
      };
    });

    return { issues: allIssues, checks: allChecks };
  }, [artifacts.snapshot.findings, events, rawConfiguredChecks, rawSummaryChecks]);

  const majorIssues = useMemo(() => issues.filter((item) => item.isMajor), [issues]);
  const minorIssues = useMemo(() => issues.filter((item) => !item.isMajor), [issues]);
  const clearChecks = useMemo(() => checks.filter((c) => c.outcome === "none_found"), [checks]);
  const naChecks = useMemo(
    () =>
      checks.filter(
        (c) => c.outcome === "not_applicable" || c.outcome === "not_assessed" || c.outcome === "unreported",
      ),
    [checks],
  );

  const runKey = stageId ?? "screening";
  const hasData = checks.length > 0 || issues.length > 0;
  const autoPlay = useSceneAutoPlay(
    `dataset-screening:${runKey}`,
    active,
    hasData && readyToRun && !waitingForScan,
    reducedMotion,
    completedScreeningRuns.has(runKey),
  );
  const initialDone = !autoPlay || completedScreeningRuns.has(runKey);

  const [localReplayNonce, setLocalReplayNonce] = useState(0);
  const [animating, setAnimating] = useState(false);
  const [scanFinishedNonce, setScanFinishedNonce] = useState(-1);
  const [scannedCount, setScannedCount] = useState(initialDone ? checks.length : 0);
  const [activeCheckIdx, setActiveCheckIdx] = useState<number | null>(null);
  const [revealedMajorIds, setRevealedMajorIds] = useState<string[]>(() =>
    initialDone ? majorIssues.map((item) => item.id) : [],
  );
  const [justRevealedMajorId, setJustRevealedMajorId] = useState<string | null>(null);
  const [hoveredCheckIdx, setHoveredCheckIdx] = useState<number | null>(null);

  const checksRef = useRef(checks);
  checksRef.current = checks;
  const majorRef = useRef(majorIssues);
  majorRef.current = majorIssues;
  const followRef = useRef(follow);
  followRef.current = follow;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const onCompleteRef = useRef(onScreeningComplete);
  onCompleteRef.current = onScreeningComplete;

  const combinedReplay = localReplayNonce + replayEpoch;
  const shouldPlay =
    hasData &&
    readyToRun &&
    !waitingForScan &&
    ((combinedReplay > 0 && scanFinishedNonce !== combinedReplay) ||
      (autoPlay && !completedScreeningRuns.has(runKey))) &&
    !reducedMotion;

  // Auto-scroll smoothly so the Screening block moves into the upper half of the viewport (leaving room for Major cards!)
  useEffect(() => {
    if (!hasData || !readyToRun || reducedMotion) return;
    if (!shouldPlay) return;
    if (!followRef.current && combinedReplay === 0) return;
    const timer = window.setTimeout(() => {
      const el = rootRef.current;
      if (!el) return;
      const scroller = el.closest<HTMLElement>('[aria-label="Dataset scene"]');
      if (scroller) {
        const sRect = scroller.getBoundingClientRect();
        const eRect = el.getBoundingClientRect();
        const targetTop = scroller.scrollTop + (eRect.top - sRect.top) - 84;
        if (targetTop > scroller.scrollTop + 12) {
          scroller.scrollTo({ top: targetTop, behavior: "smooth" });
        }
      } else {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 100);
    return () => window.clearTimeout(timer);
  }, [combinedReplay, hasData, readyToRun, reducedMotion, shouldPlay]);

  useEffect(() => {
    void combinedReplay;
    const currentChecks = checksRef.current;
    const currentMajors = majorRef.current;
    if (!hasData || !readyToRun || waitingForScan) {
      setAnimating(false);
      if (!readyToRun && !completedScreeningRuns.has(runKey)) {
        setScannedCount(0);
        setActiveCheckIdx(null);
        setRevealedMajorIds([]);
      }
      return;
    }
    if (!shouldPlay) {
      if ((currentChecks.length > 0 || currentMajors.length > 0) && reducedMotion) {
        completedScreeningRuns.add(runKey);
      }
      setAnimating(false);
      setScannedCount(currentChecks.length);
      setActiveCheckIdx(null);
      setRevealedMajorIds(currentMajors.map((item) => item.id));
      setJustRevealedMajorId(null);
      onCompleteRef.current?.();
      return;
    }

    let cancelled = false;
    const timers: number[] = [];
    const rawWait = (ms: number) =>
      new Promise<void>((resolve) => {
        const id = window.setTimeout(resolve, ms);
        timers.push(id);
      });
    const wait = async (ms: number) => {
      await rawWait(ms);
      while (!cancelled && pausedRef.current && localReplayNonce === 0) {
        await rawWait(180);
      }
    };
    const keepVisibleInScroller = () => {
      if (!followRef.current && localReplayNonce === 0) return;
      const el = rootRef.current;
      const scroller = el?.closest<HTMLElement>('[aria-label="Dataset scene"]');
      if (!el || !scroller) return;
      const sRect = scroller.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      if (eRect.bottom > sRect.bottom - 56) {
        scroller.scrollBy({
          top: Math.min(eRect.bottom - (sRect.bottom - 56), 240),
          behavior: "smooth",
        });
      }
    };

    async function runTestStrip() {
      setAnimating(true);
      setScannedCount(0);
      setActiveCheckIdx(null);
      setRevealedMajorIds([]);
      setJustRevealedMajorId(null);
      await wait(280);

      const list = checksRef.current;
      const majors = majorRef.current;
      const revealed = new Set<string>();
      const perCheckMs = Math.min(115, Math.max(60, Math.round(1800 / Math.max(list.length, 1))));

      for (let i = 0; i < list.length; i++) {
        if (cancelled) return;
        const check = list[i];
        setActiveCheckIdx(i);
        setScannedCount(i + 1);

        if (check.tone === "major") {
          const matched = majors.filter(
            (m) => m.checkBase === check.checkBase || m.label.toLowerCase() === check.label.toLowerCase(),
          );
          let addedAny = false;
          for (const m of matched) {
            if (!revealed.has(m.id)) {
              revealed.add(m.id);
              addedAny = true;
              setRevealedMajorIds([...revealed]);
              setJustRevealedMajorId(m.id);
            }
          }
          if (addedAny) {
            window.setTimeout(keepVisibleInScroller, 75);
          }
          await wait(perCheckMs + 380);
          if (cancelled) return;
          setJustRevealedMajorId(null);
        } else {
          await wait(perCheckMs);
        }
      }

      for (const m of majors) {
        if (cancelled) return;
        if (!revealed.has(m.id)) {
          revealed.add(m.id);
          setRevealedMajorIds([...revealed]);
          setJustRevealedMajorId(m.id);
          window.setTimeout(keepVisibleInScroller, 75);
          await wait(320);
        }
      }

      setActiveCheckIdx(null);
      setJustRevealedMajorId(null);
      // Give the viewer a clear reading dwell on the revealed findings before advancing to Step 2
      await wait(localReplayNonce > 0 ? 400 : 2500);
      if (cancelled) return;
      completedScreeningRuns.add(runKey);
      setScanFinishedNonce(combinedReplay);
      setAnimating(false);
      onCompleteRef.current?.();
    }

    void runTestStrip();
    return () => {
      cancelled = true;
      for (const id of timers) window.clearTimeout(id);
    };
  }, [combinedReplay, hasData, localReplayNonce, readyToRun, reducedMotion, runKey, shouldPlay, waitingForScan]);

  useEffect(() => {
    if (animating || !readyToRun) return;
    setScannedCount(checks.length);
    setRevealedMajorIds(majorIssues.map((item) => item.id));
  }, [animating, checks.length, majorIssues, readyToRun]);

  const revealedMajorSet = useMemo(() => new Set(revealedMajorIds), [revealedMajorIds]);
  const visibleMajors = useMemo(
    () => majorIssues.filter((item) => revealedMajorSet.has(item.id)),
    [majorIssues, revealedMajorSet],
  );

  const activeCheck = activeCheckIdx !== null ? checks[activeCheckIdx] : undefined;
  const hoveredCheck = hoveredCheckIdx !== null ? checks[hoveredCheckIdx] : undefined;

  if (active && readyToRun && waitingForScan) {
    return (
      <div
        ref={rootRef}
        role="status"
        data-intake-pending="true"
        data-intake-animating="true"
        className={cn("flex min-w-0 flex-col gap-3 p-4", embedded && "border-t bg-card")}
      >
        <p className="text-muted-foreground text-sm">Code · Screening exploration rows…</p>
        <PendingLines lines={2} />
      </div>
    );
  }

  if (!hasData || !readyToRun) return null;

  const pendingRun = shouldPlay && scanFinishedNonce !== combinedReplay;

  return (
    <motion.div
      ref={rootRef}
      data-intake-animating={animating || pendingRun ? "true" : undefined}
      initial={reducedMotion || initialDone ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 300, damping: 28 }}
      className={cn(
        "flex min-w-0 flex-col",
        embedded
          ? "border-t bg-card"
          : "overflow-hidden rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10",
      )}
    >
      {/* Unified Screening Sub-toolbar + 24-Check Health Strip (matches CSV toolbar rhythm) */}
      <div className="space-y-2 border-b bg-muted/20 px-3.5 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ShieldCheck className="size-3.5 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden />
            <span className="font-semibold text-foreground">Exploration screening</span>
            {animating && activeCheck ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px]">
                <span
                  aria-hidden
                  className={cn(
                    "size-1.5 rounded-full motion-safe:animate-pulse",
                    activeCheck.tone === "major" ? "bg-amber-500" : "bg-teal-500",
                  )}
                />
                <span className={cn(activeCheck.tone === "major" && "font-medium text-amber-800 dark:text-amber-300")}>
                  {activeCheck.label}
                </span>
              </span>
            ) : hoveredCheck ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px]">
                <span aria-hidden className={cn("size-1.5 rounded-full", stripBarColor(hoveredCheck.tone, false))} />
                <span className="font-medium text-foreground">{hoveredCheck.label}</span>
                <span className="text-muted-foreground">· {stripToneLabel(hoveredCheck.tone)}</span>
              </span>
            ) : (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                {explorationRows !== undefined && <span>{explorationRows.toLocaleString("en-US")} rows</span>}
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                  <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
                  {clearChecks.length} passed
                </span>
                {majorIssues.length > 0 && (
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300">
                    <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                    {majorIssues.length} major
                  </span>
                )}
                {minorIssues.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-300">
                    <span className="size-1.5 rounded-full bg-sky-500" aria-hidden />
                    {minorIssues.length} minor
                  </span>
                )}
                {naChecks.length > 0 && <span>{naChecks.length} N/A</span>}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!animating && minorIssues.length > 0 && (
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="h-6 gap-1 px-2 text-sky-700 text-[11px] hover:bg-sky-500/10 dark:text-sky-300"
                  >
                    <Info className="size-3" aria-hidden />
                    Minor notes · {minorIssues.length}
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>Minor screening notes ({minorIssues.length})</DialogTitle>
                    <DialogDescription>
                      Informational findings computed on the exploration split
                      {explorationRows !== undefined ? ` (${explorationRows.toLocaleString("en-US")} rows)` : ""}.
                    </DialogDescription>
                  </DialogHeader>
                  <ul className="max-h-[60vh] divide-y divide-border/60 overflow-y-auto pr-1">
                    {minorIssues.map((issue) => (
                      <li key={issue.id} className="space-y-1 py-2.5 first:pt-0 last:pb-0 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold capitalize">{issue.label}</span>
                          {issue.columns.map((col) => (
                            <span key={col} className="rounded bg-muted px-1.5 py-px font-mono text-[10.5px]">
                              {col}
                            </span>
                          ))}
                        </div>
                        <p className="text-muted-foreground leading-relaxed">{issue.detail}</p>
                      </li>
                    ))}
                  </ul>
                </DialogContent>
              </Dialog>
            )}

            {!animating && checks.length > 0 && (
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="h-6 gap-1 px-2 text-muted-foreground text-[11px]"
                  >
                    <Check className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden />
                    All rules · {clearChecks.length}/{checks.length}
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>All screening rules ({checks.length})</DialogTitle>
                    <DialogDescription>
                      {clearChecks.length} passed · {majorIssues.length} major · {minorIssues.length} minor
                      {naChecks.length > 0 ? ` · ${naChecks.length} N/A` : ""}
                    </DialogDescription>
                  </DialogHeader>
                  <ul className="grid max-h-[60vh] gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                    {checks.map((check) => (
                      <li
                        key={check.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5 text-xs"
                      >
                        <span className="min-w-0 truncate capitalize">{check.label}</span>
                        <Signal
                          tone={
                            check.tone === "clear"
                              ? "good"
                              : check.tone === "major"
                                ? "warn"
                                : check.tone === "minor"
                                  ? "info"
                                  : "normal"
                          }
                        >
                          {stripToneLabel(check.tone)}
                        </Signal>
                      </li>
                    ))}
                  </ul>
                </DialogContent>
              </Dialog>
            )}

            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {scannedCount}/{checks.length}
            </span>
            {!reducedMotion && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6 gap-1 px-1.5 text-muted-foreground text-[11px]"
                disabled={animating}
                onClick={() => setLocalReplayNonce((n) => n + 1)}
              >
                {animating ? <RotateCcw className="size-3 animate-spin" /> : <Play className="size-3" />}
                {animating ? "Scanning…" : "Replay"}
              </Button>
            )}
          </div>
        </div>

        {/* Interactive 24-check horizontal barcode */}
        {checks.length > 0 && (
          <ol className="flex h-2.5 items-center gap-1" aria-label="Screening checks progress">
            {checks.map((check, idx) => {
              const checked = idx < scannedCount;
              const isCurrent = activeCheckIdx === idx;
              return (
                <li key={check.id} className="flex h-full min-w-1 flex-1">
                  <button
                    type="button"
                    title={`${check.label} · ${stripToneLabel(check.tone)}`}
                    aria-label={`${check.label}: ${stripToneLabel(check.tone)}`}
                    onMouseEnter={() => setHoveredCheckIdx(idx)}
                    onMouseLeave={() => setHoveredCheckIdx((cur) => (cur === idx ? null : cur))}
                    onFocus={() => setHoveredCheckIdx(idx)}
                    onBlur={() => setHoveredCheckIdx((cur) => (cur === idx ? null : cur))}
                    className={cn(
                      "h-full w-full rounded-[2px] outline-none transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring",
                      checked ? stripBarColor(check.tone, isCurrent) : "bg-muted",
                      isCurrent && "scale-y-125 ring-1 ring-foreground/30",
                      hoveredCheckIdx === idx && "scale-y-125 brightness-110",
                    )}
                  />
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {/* Primary Researcher Area: Major Findings */}
      <div className="space-y-2.5 px-3.5 py-3 sm:px-4">
        {visibleMajors.length > 0 ? (
          <div className="grid gap-2.5 lg:grid-cols-2">
            <AnimatePresence initial={false}>
              {visibleMajors.map((issue) => {
                const fresh = justRevealedMajorId === issue.id;
                return (
                  <motion.article
                    key={issue.id}
                    layout={!reducedMotion}
                    initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ type: "spring", stiffness: 360, damping: 26 }}
                    className={cn(
                      "rounded-lg border px-3.5 py-2.5 transition-colors duration-500",
                      fresh ? "border-amber-500/45 bg-amber-500/[0.07]" : "border-border/70 bg-muted/20",
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-[10px] text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="size-2.5" aria-hidden />
                        Major
                      </span>
                      <h4 className="font-semibold text-xs capitalize">{issue.label}</h4>
                      {issue.metrics.map((metric) => (
                        <span
                          key={metric}
                          className="rounded bg-rose-500/12 px-1.5 py-px font-mono font-semibold text-[10.5px] text-rose-700 tabular-nums dark:text-rose-300"
                        >
                          {metric}
                        </span>
                      ))}
                    </div>
                    <p className="mt-1.5 text-muted-foreground text-xs leading-relaxed">{issue.detail}</p>
                    {issue.columns.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        {issue.columns.map((col) =>
                          onSelectColumn ? (
                            <button
                              key={col}
                              type="button"
                              onClick={() => onSelectColumn(col)}
                              title={`Inspect ${col} in CSV table above`}
                              className={cn(
                                "rounded px-1.5 py-0.5 font-mono text-[10.5px] transition-colors hover:bg-teal-500/15 hover:text-teal-700 dark:hover:text-teal-300",
                                fresh
                                  ? "bg-amber-500/20 text-amber-900 dark:text-amber-200"
                                  : "bg-background text-foreground/90 ring-1 ring-border/60",
                              )}
                            >
                              {col}
                            </button>
                          ) : (
                            <span
                              key={col}
                              className="rounded bg-background px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/90 ring-1 ring-border/60"
                            >
                              {col}
                            </span>
                          ),
                        )}
                      </div>
                    )}
                  </motion.article>
                );
              })}
            </AnimatePresence>
          </div>
        ) : !animating ? (
          <div className="inline-flex items-center gap-2 text-emerald-700 text-xs dark:text-emerald-300">
            <Check className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
            <span>No major statistical risks detected on the exploration split.</span>
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">
            Scanning exploration rows… Major statistical risks will appear here as checks complete.
          </p>
        )}
      </div>
    </motion.div>
  );
}
