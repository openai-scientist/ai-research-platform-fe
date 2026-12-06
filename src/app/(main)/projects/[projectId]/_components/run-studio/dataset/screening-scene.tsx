"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { AlertTriangle, Check, Play, RotateCcw, ShieldCheck, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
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

/** The number a researcher reads first for a finding: its leading share, else what the text measures. */
function keyNumber(issue: ScreeningIssue) {
  return issue.detail.match(/^(\d+(?:\.\d+)?%)/)?.[1] ?? issue.metrics[0];
}

/** The part of a finding's sentence after its last colon: what it means, without the column's numbers. */
function tail(text: string) {
  const at = text.lastIndexOf(": ");
  const rest = at >= 0 ? text.slice(at + 2) : text;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** The findings of one check together: one row per check and level, in the order they came. */
/** The checks whose findings the table marks cell by cell (live-data-table.tsx recordedIssues); the others concern a
 * whole column. */
const MARKS_CELLS = new Set(["suspect_code", "code", "zero_inflation", "floor_ceiling", "rare_event", "cross"]);

function groupIssues(issues: ScreeningIssue[]) {
  const groups = new Map<string, { key: string; label: string; isMajor: boolean; items: ScreeningIssue[] }>();
  for (const issue of issues) {
    const key = `${issue.isMajor ? "major" : "minor"}:${issue.checkBase}`;
    const group = groups.get(key) ?? { key, label: issue.label, isMajor: issue.isMajor, items: [] };
    group.items.push(issue);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => {
    const tails = new Set(group.items.map((item) => tail(item.detail)));
    const meaning =
      group.items.length === 1 ? group.items[0].detail : tails.size === 1 ? [...tails][0] : tail(group.items[0].detail);
    return { ...group, meaning, marked: MARKS_CELLS.has(group.items[0].checkBase) };
  });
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
  // a rule between two columns: its kind is the second part, the columns are the third
  if (kind === "cross") return `${words(id?.split(":")[1] ?? "rule")} (cross-column)`;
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

function stripToneLabel(tone: CheckStripTone) {
  if (tone === "major") return "Major finding";
  if (tone === "minor") return "Minor note";
  if (tone === "clear") return "Passed";
  return "N/A";
}

export type ScreeningProgress = {
  checked: number;
  total: number;
  major: number;
  minor: number;
  running: boolean;
  current: string | null;
};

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
  onProgress,
  onClose,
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
  /** Where the replay of the screening checks is, for the intake summary. */
  onProgress?: (progress: ScreeningProgress) => void;
  /** Closes the drawer the list sits in. */
  onClose?: () => void;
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
    const ids = majorIssues.map((item) => item.id);
    // the issues come back as a new array on each refresh: set the ids only when they change, or this loops
    setRevealedMajorIds((current) =>
      current.length === ids.length && current.every((id, i) => id === ids[i]) ? current : ids,
    );
  }, [animating, checks.length, majorIssues, readyToRun]);

  const revealedMajorSet = useMemo(() => new Set(revealedMajorIds), [revealedMajorIds]);
  const visibleMajors = useMemo(
    () => majorIssues.filter((item) => revealedMajorSet.has(item.id)),
    [majorIssues, revealedMajorSet],
  );

  const activeCheck = activeCheckIdx !== null ? checks[activeCheckIdx] : undefined;
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;
  const activeLabel = animating ? activeCheck?.label : undefined;
  useEffect(() => {
    progressRef.current?.({
      checked: scannedCount,
      total: checks.length,
      major: majorIssues.length,
      minor: minorIssues.length,
      running: animating,
      current: activeLabel ?? null,
    });
  }, [scannedCount, checks.length, majorIssues.length, minorIssues.length, animating, activeLabel]);

  if (active && readyToRun && waitingForScan) {
    return (
      <div
        ref={rootRef}
        role="status"
        data-intake-pending="true"
        data-intake-animating="true"
        className={cn("flex min-w-0 flex-col gap-3 p-4", embedded && "border-t bg-card")}
      >
        <p className="text-muted-foreground text-sm">Screening the exploration rows…</p>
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
      {/* The screening's header: what it is for, then where it is */}
      <div className="space-y-1 border-b bg-muted/20 px-3.5 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ShieldCheck className="size-3.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
            <span className="font-semibold text-foreground">Statistical risks in the table</span>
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
            ) : (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-muted-foreground tabular-nums">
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
            {!animating && checks.length > 0 && (
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="h-6 gap-1 px-2 text-muted-foreground text-[11px]"
                  >
                    <Check className="size-3 text-emerald-700 dark:text-emerald-400" aria-hidden />
                    All rules · {clearChecks.length}/{checks.length}
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-2xl">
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
            {onClose && (
              <Button type="button" size="icon-xs" variant="ghost" aria-label="Close the risks" onClick={onClose}>
                <X />
              </Button>
            )}
          </div>
        </div>
        <p className="text-pretty text-muted-foreground text-xs">
          The platform runs {checks.length} statistical checks. The first pass, before the question names an outcome,
          reads every row; each later pass reads only the
          {explorationRows !== undefined ? ` ${explorationRows.toLocaleString("en-US")}` : ""} exploration rows, so the
          confirmation rows shape none of its findings. The agents settle the open checks in Debate &amp; roles, the
          next step.
        </p>
      </div>

      {/* The findings, one row per check: the columns it touches as chips (click one to see it in the table) */}
      {visibleMajors.length > 0 || (!animating && minorIssues.length > 0) ? (
        <ItemGroup className="gap-0 divide-y">
          <AnimatePresence initial={false}>
            {groupIssues([...visibleMajors, ...(animating ? [] : minorIssues)]).map((group) => (
              <motion.div
                key={group.key}
                role="listitem"
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: "easeOut" }}
              >
                <Item
                  size="sm"
                  className={cn(
                    "rounded-none",
                    group.items.some((item) => item.id === justRevealedMajorId) && "bg-amber-500/[0.06]",
                  )}
                >
                  <ItemContent className="min-w-0 basis-full gap-1.5">
                    <ItemTitle className="w-full">
                      <Badge
                        variant={group.isMajor ? "outline" : "secondary"}
                        className={cn(
                          group.isMajor && "border-transparent bg-amber-500/15 text-amber-800 dark:text-amber-300",
                        )}
                      >
                        {group.isMajor && <AlertTriangle aria-hidden />}
                        {group.isMajor ? "Major" : "Minor"}
                      </Badge>
                      <span className="capitalize">{group.label}</span>
                      <span className="ml-auto font-normal text-muted-foreground text-xs">
                        {group.marked ? "Cells marked" : "Whole column"}
                      </span>
                    </ItemTitle>
                    <ItemDescription className="line-clamp-3 text-xs" title={group.meaning}>
                      {group.meaning}
                    </ItemDescription>
                    <span className="flex flex-wrap gap-1.5">
                      {group.items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          title={item.detail}
                          onClick={() => item.columns[0] && onSelectColumn?.(item.columns[0])}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-left text-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="truncate">{item.columns.join(" + ") || "Whole table"}</span>
                          {keyNumber(item) && (
                            <span className="shrink-0 font-medium text-muted-foreground tabular-nums">
                              {keyNumber(item)}
                            </span>
                          )}
                        </button>
                      ))}
                    </span>
                  </ItemContent>
                </Item>
              </motion.div>
            ))}
          </AnimatePresence>
        </ItemGroup>
      ) : !animating ? (
        <div className="inline-flex items-center gap-2 px-4 py-3 text-emerald-700 text-xs dark:text-emerald-300">
          <Check className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
          <span>No statistical risks found.</span>
        </div>
      ) : (
        <p className="px-4 py-3 text-muted-foreground text-xs">Each check adds its row here when it finishes.</p>
      )}
    </motion.div>
  );
}
