"use client";

import { type ReactNode, useMemo, useState } from "react";

import { cn } from "cn";
import { AlertCircle, Check, ChevronRight, LockKeyhole, Play, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { useApiQuery } from "@/hooks/use-api";
import { dswCritiqueKey } from "@/hooks/use-dsw-workflow";
import {
  dswFindingsCoverageCardsCritique,
  formatReadinessLevelLabel,
  type StudioCheckStatus,
  type StudioLimitationItem,
  type StudioReadinessCheckItem,
  type StudioReadinessTier,
  type StudioReviewSummary,
} from "@/lib/api/services/dsw";

import { WorkspaceAskButton } from "../../../workspace-ask";
import { stripInternalIdsFromCopy } from "../../timeline-reducer";
import { CritiquePanel } from "../../workflow/phase-4-diagnose/critique-panel";
import { stepKindLabel } from "../../workflow/phase-5-treat/treat-model";
import { splitLabel, viewLimitations } from "../../workflow/phase-7-verify/verify-model";
import { plainCheckName } from "../check-names";
import { DswLiveActionStrip, DswLiveScanBeam } from "../dsw-live-blueprints";
import type { LiveAgentChoreography } from "../live-agent-choreography";
import { readinessCheckName as humanizeCheck, readinessGap } from "../readiness-names";
import { type GuidedStoryController, StoryNarratorBar, StoryReplayButton, useGuidedStory } from "../result-story";
import type { DataSheetWorkspaceController } from "../use-data-sheet-workspace";
import { SceneDetailDialog, SceneNotice, SceneSectionBox } from "./scene-shared";

function cleaningFacts(controller: DataSheetWorkspaceController) {
  const facts = controller.verifyConditions.find((condition) => condition.name === "steps")?.facts;
  if (facts?.length) return facts;

  // Saved runs may expose the change counts only in the recorded verification label.
  const blocker = controller.studioSummary?.review.blockers.readiness.find((check) => check.name === "verified_clean");
  const changed = splitLabel(controller.verifyEarlier?.label ?? "").changed ?? splitLabel(blocker?.why ?? "").changed;
  const match =
    changed &&
    /([\d,]+) rows? dropped, ([\d,]+) cells? changed, ([\d,]+) columns? dropped by ([\d,]+) steps?/.exec(changed);
  if (!match) return [];
  return ["Rows dropped", "Cells changed", "Columns dropped", "Steps in recipe"].map((label, index) => ({
    label,
    value: match[index + 1],
  }));
}

function tierLabel(level: string): string {
  const lower = level.toLowerCase();
  if (lower.startsWith("explor")) return "Exploration";
  if (lower.startsWith("analy")) return "Analysis";
  if (lower.startsWith("confirm")) return "Confirmation";
  return level.replace(/^\w/, (c) => c.toUpperCase());
}

interface GroupedLimitation {
  key: string;
  title: string;
  sourceLabel: string;
  count: number;
  methods: string[];
  columns: string[];
  notRechecked: boolean;
}

function sourceDisplayLabel(source: string): string {
  if (source === "verification") return "Verification";
  if (source === "critique") return "Critique";
  return source.replace(/^\w/, (c) => c.toUpperCase());
}

function groupLimitations(items: StudioLimitationItem[]): GroupedLimitation[] {
  const map = new Map<string, GroupedLimitation>();

  for (const item of items) {
    const source = item.source || "verification";
    const sourceLabel = sourceDisplayLabel(source);
    const detail = item.detail;

    let title = "Recorded limitation";
    let method: string | null = null;
    let columns: string[] = [];
    let notRechecked = false;

    if (typeof detail === "string" && detail.trim()) {
      title = detail.trim();
    } else if (detail && typeof detail === "object" && !Array.isArray(detail)) {
      const rec = detail as Record<string, unknown>;
      columns = Array.isArray(rec.columns) ? rec.columns.map((c) => String(c)).filter(Boolean) : [];
      const rawCheck = typeof rec.check === "string" ? rec.check : null;
      notRechecked = Boolean(rec.note);

      if (rec.kind === "finding" || rec.kind === "coverage" || rec.kind === "limitation") {
        const parsed = viewLimitations([rec])[0];
        if (parsed) {
          title = (rec.kind === "finding" && rawCheck ? plainCheckName(rawCheck) : parsed.title)
            .replace(/\s+left unresolved$/i, "")
            .replaceAll("_", " ")
            .trim()
            .replace(/^\w/, (c) => c.toUpperCase());
          const checkText = rawCheck ? plainCheckName(rawCheck) : null;
          if (checkText && checkText.toLowerCase() !== title.toLowerCase()) {
            method = checkText;
          }
        }
      } else {
        const candidate = rec.text ?? rec.message ?? rec.reason ?? rec.summary ?? rec.label;
        if (typeof candidate === "string" && candidate.trim()) {
          title = candidate.trim();
        }
      }
    }

    const groupKey = `${source}::${title.toLowerCase()}`;
    const existing = map.get(groupKey);
    if (existing) {
      existing.count += 1;
      if (method && !existing.methods.includes(method)) existing.methods.push(method);
      for (const col of columns) {
        if (!existing.columns.includes(col)) existing.columns.push(col);
      }
      if (notRechecked) existing.notRechecked = true;
    } else {
      map.set(groupKey, {
        key: groupKey,
        title,
        sourceLabel,
        count: 1,
        methods: method ? [method] : [],
        columns: [...columns],
        notRechecked,
      });
    }
  }

  return Array.from(map.values());
}

function CheckResult({ status }: { status: StudioCheckStatus }) {
  return (
    <span
      className={cn(
        "inline-flex min-w-20 items-center justify-center gap-1 rounded-md px-2 py-1 font-medium text-xs",
        status === "passed"
          ? "bg-teal-500/10 text-teal-800 dark:text-teal-300"
          : status === "blocked"
            ? "bg-rose-500/10 text-rose-800 dark:text-rose-300"
            : "bg-muted text-muted-foreground",
      )}
    >
      {status === "passed" && <Check className="size-3" aria-hidden />}
      {status === "blocked" && <AlertCircle className="size-3" aria-hidden />}
      {status === "passed" ? "Passed" : status === "blocked" ? "Not passed" : "Not checked"}
    </span>
  );
}

function CheckList({ checks }: { checks: StudioReviewSummary["verification"]["checks"] }) {
  return (
    <ul className="divide-y divide-border/60">
      {checks.map((item) => (
        <li key={item.name} className="flex items-start justify-between gap-3 py-2 text-sm">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            {humanizeCheck(item.name)}
            {/* A passed check says it all in its name; the reason matters where one did not pass. */}
            {item.why && item.status !== "passed" && (
              <p className="text-muted-foreground text-xs leading-relaxed">{stripInternalIdsFromCopy(item.why)}</p>
            )}
          </div>
          <CheckResult status={item.status} />
        </li>
      ))}
    </ul>
  );
}

function formatBlockedCheckCopy(item: StudioReadinessCheckItem, repeatedFailed: boolean): string {
  if (item.name === "verified_clean" && repeatedFailed) {
    return "Repeat check failed after cleaning";
  }
  if (item.name === "timing_answered") {
    const count = item.why?.match(/^(\d+) timing questions? open/i)?.[1];
    return count
      ? `${count} prediction timing ${count === "1" ? "question" : "questions"} open`
      : "Confirm which inputs are available at prediction time";
  }
  return readinessGap(item.name);
}

/** Checks that stay open in a level the data reached: they go along as a limitation and stop nothing. */
function openPoints(readiness: StudioReviewSummary["readiness"] | null): StudioReadinessCheckItem[] {
  if (!readiness?.assessed) return [];
  return readiness.tiers
    .filter((tier) => tier.reached === true)
    .flatMap((tier) => tier.checks.filter((item) => item.status === "blocked"));
}

interface TierScorecardItem {
  tier: StudioReadinessTier;
  index: number;
  purpose: string;
  waiting: boolean;
  ready: boolean;
  /** Not met, and it keeps the data from this level. */
  blocked: number;
  /** Not met, but the level is reached all the same. */
  open: number;
  passed: number;
  available: number;
  unavailable: number;
  showCleaning: boolean;
  waitingLabel: string | null;
}

function tierBadgeClass(blocked: number, waiting: boolean, ready: boolean): string {
  if (blocked > 0) {
    return "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300";
  }
  if (waiting) {
    return "border-border bg-muted/70 text-muted-foreground";
  }
  if (ready) {
    return "border-teal-600/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300";
  }
  return "border-border bg-muted/60 text-muted-foreground";
}

function checkSegmentClass(status: StudioCheckStatus, waiting: boolean, open: boolean): string {
  if (status === "blocked" && open) return "bg-amber-500/85 dark:bg-amber-400/85";
  if (status === "blocked") return "bg-rose-500/85 dark:bg-rose-400/85";
  if (status === "passed") {
    return waiting ? "bg-teal-500/35 dark:bg-teal-400/35" : "bg-teal-600/80 dark:bg-teal-400/80";
  }
  return "bg-muted-foreground/25";
}

function tierVerdictCopy(
  entry: TierScorecardItem,
  hasNextTier: boolean,
  finished: boolean,
  keptWasRead: boolean,
): string {
  if (entry.ready && keptWasRead && entry.tier.level.toLowerCase().startsWith("confirm")) {
    return "Met when it was checked. A test has read the kept rows since, so a new test needs new rows";
  }
  if (entry.ready && entry.open > 0) {
    return `Reached · ${entry.open} open ${entry.open === 1 ? "point goes" : "points go"} along as a limitation`;
  }
  if (entry.ready) {
    return entry.index === 0 ? "Cleared for exploratory work" : "All requirements met";
  }
  // Nothing can be fixed in a run that is over: say how far it got.
  if (finished) return "Not reached in this run";
  if (entry.blocked > 0) {
    const unit = entry.blocked === 1 ? "item" : "items";
    return hasNextTier
      ? `Blocked · fix ${entry.blocked} ${unit} to unlock next gate`
      : `Blocked · ${entry.blocked} ${unit} need review`;
  }
  return entry.waitingLabel ?? "Pending verification";
}

function tierVerdictTone(blocked: number, ready: boolean): string {
  if (blocked > 0) return "text-amber-800 dark:text-amber-300";
  if (ready) return "text-teal-800 dark:text-teal-300";
  return "text-muted-foreground";
}

function ReadinessRingBanner({
  passed,
  total,
  blocked,
  open,
  assessed,
  levelLabel,
  summaryParts,
  hasStaleStep,
  working,
  actor,
  reducedMotion,
  action,
}: {
  passed: number;
  total: number;
  /** Checks not met that keep the data from a level. */
  blocked: number;
  /** Checks not met that stop nothing. */
  open: StudioReadinessCheckItem[];
  assessed: boolean;
  levelLabel: string | null;
  summaryParts: string[];
  hasStaleStep: boolean;
  working: boolean;
  actor: "agent" | "critic";
  reducedMotion: boolean;
  action?: ReactNode;
}) {
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const ratio = total > 0 ? Math.min(1, passed / total) : 0;
  const dash = circumference * ratio;
  const isCleared = assessed && blocked === 0 && total > 0;

  const title = !assessed
    ? "Readiness checks not yet evaluated"
    : blocked > 0
      ? `${blocked} readiness ${blocked === 1 ? "check" : "checks"} did not pass`
      : open.length > 0
        ? `Ready to use, with ${open.length === 1 ? "one open point" : `${open.length} open points`}`
        : "All readiness checks passed";

  return (
    <section
      aria-label="Dataset audit summary"
      className={cn(
        "relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-xl border border-border/80 bg-card px-4 py-3.5",
        working && "border-sky-500/40 ring-1 ring-sky-500/15",
      )}
    >
      {working && (
        <div className="pointer-events-none absolute inset-x-0 top-0">
          <DswLiveScanBeam actor={actor} reducedMotion={reducedMotion} />
        </div>
      )}

      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        <div className="relative grid size-14 shrink-0 place-items-center">
          <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
            <circle cx="28" cy="28" r={radius} fill="none" strokeWidth="5" className="stroke-muted" />
            {total > 0 && (
              <circle
                cx="28"
                cy="28"
                r={radius}
                fill="none"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={`${dash} ${circumference}`}
                transform="rotate(-90 28 28)"
                className={cn(
                  "transition-[stroke-dasharray] duration-500",
                  isCleared ? "stroke-teal-600 dark:stroke-teal-400" : "stroke-amber-500 dark:stroke-amber-400",
                )}
              />
            )}
          </svg>
          <span className="absolute font-mono font-semibold text-foreground text-xs tabular-nums">
            {total > 0 ? `${passed}/${total}` : "—"}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-heading font-semibold text-foreground text-sm leading-snug">{title}</h3>
            {assessed && levelLabel && (
              <span
                className={cn(
                  "inline-flex items-center rounded-full border px-2 py-0.5 font-medium text-[11px]",
                  isCleared
                    ? "border-teal-600/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
                )}
              >
                {levelLabel}
              </span>
            )}
            {hasStaleStep && (
              <Badge variant="outline" className="text-[10px]">
                Recipe out of date
              </Badge>
            )}
          </div>
          {assessed && blocked === 0 && open.length > 0 && (
            <p className="mt-0.5 max-w-3xl text-foreground/90 text-xs leading-relaxed">
              {open.map((item) => `${readinessGap(item.name)}.`).join(" ")}{" "}
              {open.length === 1 ? "This does" : "These do"} not stop you: {open.length === 1 ? "it goes" : "they go"}{" "}
              along to the next stage as a limitation.
            </p>
          )}
          {summaryParts.length > 0 && (
            <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{summaryParts.join(" · ")}</p>
          )}
        </div>
      </div>

      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </section>
  );
}

function AuditGatesStack({
  review,
  finished,
  keptWasRead,
  guided,
  onInspectTier,
}: {
  review: StudioReviewSummary;
  finished: boolean;
  keptWasRead: boolean;
  guided: GuidedStoryController;
  onInspectTier: (tier: StudioReadinessTier, showCleaning: boolean) => void;
}) {
  const { tiers, level, assessed } = review.readiness;
  const { verification } = review;
  const current = tiers.findIndex((tier) => tierLabel(tier.level) === tierLabel(level ?? ""));
  const cleaning = verification.available ? verification.checks : [];
  const cleaningTier =
    tiers.find((tier) => tier.checks.some((item) => item.name === "verified_clean")) ??
    tiers.find((tier) => tierLabel(tier.level) === "Analysis");
  const repeatedFailed = cleaning.some((item) => item.name === "rerun" && item.status === "blocked");

  if (tiers.length === 0 && cleaning.length === 0) {
    return (
      <div className="border-t px-4 py-6 text-muted-foreground text-xs">
        Readiness checks will appear here once verification runs.
      </div>
    );
  }

  const items: TierScorecardItem[] = tiers.map((tier, index) => {
    const purpose = tierLabel(tier.level);
    const { passed, available, unavailable } = tier.counts;
    const open = assessed && tier.reached === true ? tier.counts.blocked : 0;
    const blocked = tier.counts.blocked - open;
    const waiting = assessed && current >= 0 && index > current + 1;
    const ready = assessed && index <= current && tier.reached !== false && !blocked && available > 0;
    const showCleaning = tier === cleaningTier && cleaning.length > 0;
    const nextBlockerTier = current >= 0 && tiers[current + 1] ? tierLabel(tiers[current + 1].level) : null;
    return {
      tier,
      index,
      purpose,
      waiting,
      ready,
      blocked,
      open,
      passed,
      available,
      unavailable,
      showCleaning,
      waitingLabel: waiting && nextBlockerTier ? `Waiting for ${nextBlockerTier.toLowerCase()}` : null,
    };
  });

  return (
    <div className="border-t">
      {items.length > 0 && (
        <div className="divide-y divide-border/70">
          {items.map((entry) => {
            const {
              tier,
              index,
              purpose,
              waiting,
              ready,
              blocked,
              open,
              passed,
              available,
              unavailable,
              showCleaning,
            } = entry;
            const blockedChecks = tier.checks.filter((item) => item.status === "blocked");
            const passedChecks = tier.checks.filter((item) => item.status === "passed");
            const unavailableChecks = tier.checks.filter((item) => item.status === "unavailable");

            const visibleBlocked = blockedChecks.slice(0, 3);
            const hiddenBlockedCount = Math.max(0, blockedChecks.length - visibleBlocked.length);
            const visiblePassed = blockedChecks.length === 0 ? passedChecks.slice(0, 2) : [];
            const remainingPassedCount =
              blockedChecks.length === 0
                ? Math.max(0, passedChecks.length - visiblePassed.length)
                : passedChecks.length;

            const hasNextTier = index < items.length - 1;
            const footerVerdict = tierVerdictCopy(entry, hasNextTier, finished, keptWasRead);
            const totalChecksCount = tier.checks.length + (showCleaning ? cleaning.length : 0);
            const gState = guided.itemState(index);
            const isGateWaiting = guided.playing && gState === "waiting";
            const isGateChecking = guided.playing && gState === "active" && guided.beat === 0;
            const showGateResult = !guided.playing || gState === "done" || (gState === "active" && guided.beat >= 1);

            return (
              <div
                key={tier.level}
                ref={guided.bindItem(index)}
                data-dsw-part=""
                className={cn(
                  "flex min-w-0 flex-col gap-2.5 px-4 py-3.5 transition-all duration-300",
                  isGateWaiting && "opacity-35",
                  isGateChecking && "bg-sky-500/[0.05] ring-1 ring-inset ring-sky-500/35",
                  !isGateChecking && showGateResult && blocked > 0 && "bg-amber-500/[0.035] dark:bg-amber-500/[0.05]",
                )}
              >
                {/* Gate Header */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="font-mono text-muted-foreground text-xs tabular-nums">{index + 1}.</span>
                      <h4 className="truncate font-semibold text-foreground text-xs">{purpose}</h4>
                    </div>
                    {showGateResult ? (
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono font-semibold text-[11px] tabular-nums transition-transform duration-200",
                          guided.playing && gState === "active" && guided.beat === 1 && "scale-105",
                          tierBadgeClass(blocked, waiting, ready),
                        )}
                      >
                        {waiting && <LockKeyhole className="size-3" aria-hidden />}
                        {!waiting && ready && <Check className="size-3" aria-hidden />}
                        {available > 0 ? `${passed}/${available}` : "—"}
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-muted/60 px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                        {isGateChecking ? "Checking…" : "Pending"}
                      </span>
                    )}
                  </div>

                  {/* Segmented check bar */}
                  {tier.checks.length > 0 && (
                    <div className="flex gap-1" aria-hidden="true">
                      {tier.checks.map((chk) => (
                        <span
                          key={chk.name}
                          data-dsw-bar="left"
                          data-dsw-change={`${tier.level}/${chk.name}`}
                          data-dsw-value={chk.status}
                          className={cn(
                            "h-1.5 flex-1 rounded-full transition-colors duration-300",
                            showGateResult
                              ? checkSegmentClass(chk.status, waiting, open > 0)
                              : isGateChecking
                                ? "animate-pulse bg-sky-500/45"
                                : "bg-muted",
                          )}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Scannable inline checklist */}
                {!showGateResult ? (
                  <p className="py-1 text-muted-foreground text-xs italic">
                    {isGateChecking
                      ? `Evaluating ${tier.checks.length} ${tier.checks.length === 1 ? "requirement" : "requirements"}…`
                      : "Waiting for previous gate…"}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-1.5 text-xs leading-snug">
                    {visibleBlocked.map((item) => {
                      const checkCopy = formatBlockedCheckCopy(item, repeatedFailed);
                      return (
                        <li
                          key={item.name}
                          className={cn(
                            "flex flex-wrap items-start gap-x-2 gap-y-1",
                            open > 0 ? "text-amber-800 dark:text-amber-300" : "text-rose-800 dark:text-rose-300",
                          )}
                        >
                          {open > 0 ? (
                            <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                          ) : (
                            <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                          )}
                          <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{checkCopy}</span>
                          <WorkspaceAskButton
                            focus={{
                              kind: "check",
                              label: humanizeCheck(item.name),
                              detail: checkCopy,
                            }}
                          />
                        </li>
                      );
                    })}
                    {hiddenBlockedCount > 0 && (
                      <li className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                        <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                        <span>
                          {hiddenBlockedCount} more {hiddenBlockedCount === 1 ? "check" : "checks"} did not pass
                        </span>
                      </li>
                    )}

                    {visiblePassed.map((item) => (
                      <li key={item.name} className="flex items-start gap-2 text-foreground/90">
                        <Check
                          className={cn(
                            "mt-0.5 size-3.5 shrink-0",
                            waiting ? "text-teal-600/60 dark:text-teal-400/60" : "text-teal-700 dark:text-teal-400",
                          )}
                          aria-hidden
                        />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{humanizeCheck(item.name)}</span>
                      </li>
                    ))}

                    {remainingPassedCount > 0 && (
                      <li className="flex items-start gap-2 text-muted-foreground">
                        <Check
                          className="mt-0.5 size-3.5 shrink-0 text-teal-600/70 dark:text-teal-400/70"
                          aria-hidden
                        />
                        <span>
                          {blockedChecks.length > 0
                            ? `${remainingPassedCount} other ${remainingPassedCount === 1 ? "check" : "checks"} passed`
                            : `+${remainingPassedCount} more ${remainingPassedCount === 1 ? "rule" : "rules"} passed`}
                        </span>
                      </li>
                    )}

                    {unavailable > 0 && (
                      <li className="flex items-start gap-2 text-muted-foreground">
                        <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                        <span>
                          {unavailableChecks.length === 1
                            ? `${humanizeCheck(unavailableChecks[0].name)} (not checked)`
                            : `${unavailable} checks were not run`}
                        </span>
                      </li>
                    )}

                    {tier.checks.length === 0 && (
                      <li className="text-muted-foreground">No checks recorded for this tier.</li>
                    )}
                  </ul>
                )}

                {/* Gate Footer */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className={cn("min-w-0 font-medium text-[11px] leading-snug", tierVerdictTone(blocked, ready))}>
                    {footerVerdict}
                  </span>
                  {totalChecksCount > 0 && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="h-6 shrink-0 whitespace-nowrap px-1.5 text-muted-foreground text-xs hover:text-foreground"
                      onClick={() => onInspectTier(tier, showCleaning)}
                    >
                      All checks
                      <ChevronRight data-icon="inline-end" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!cleaningTier && cleaning.length > 0 && (
        <div className="border-t px-4 py-3">
          <h4 className="mb-1 font-semibold text-sm">Cleaning verification</h4>
          <CheckList checks={cleaning} />
        </div>
      )}
    </div>
  );
}

export function VerifyScene({
  controller,
  liveAgent,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
}) {
  const { projectId, workspaceId, datasetInfo, activeRunId, canWrite, studioSummary, verifyRunning, handleRunVerify } =
    controller;
  const [inspected, setInspected] = useState<{ tier: StudioReadinessTier; showCleaning: boolean } | null>(null);

  const critiqueQuery = useApiQuery(
    [...dswCritiqueKey(projectId, workspaceId), activeRunId ?? "default"],
    async (signal) =>
      (await dswFindingsCoverageCardsCritique.getCritique(projectId, workspaceId, signal, activeRunId)).data,
    {
      enabled: Boolean(projectId && workspaceId),
      refetchInterval: ({ state }) => (!state.error && state.data?.state === "running" ? 2000 : false),
      silentErrorCodes: ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "PARENT_UNREADABLE", "NOT_FOUND"],
      refetchOnWindowFocus: false,
    },
  );

  const review = studioSummary?.review ?? null;
  const readiness = review?.readiness ?? null;
  const blockers = review?.blockers ?? null;
  const limitations = review?.limitations ?? null;
  const critique = review?.critique ?? null;

  const groupedLimitations = useMemo(() => groupLimitations(limitations?.items ?? []), [limitations?.items]);

  const readinessCounts = readiness?.counts ?? null;
  const open = useMemo(() => openPoints(readiness), [readiness]);
  // rows a test already read confirm nothing new, whatever level the checks reached
  const keptWasRead = Boolean(controller.publishedSplit?.opened);
  const levelLabel = readiness?.assessed ? formatReadinessLevelLabel(readiness.level, true, keptWasRead) : null;

  const approved = studioSummary?.treat.steps.filter((step) => step.state === "approved") ?? [];
  const hasStaleStep = approved.some((step) => step.stale);
  const facts = cleaningFacts(controller);
  const diffFacts = facts.filter((fact) => fact.label !== "Steps in recipe" && fact.value !== "0");
  const summaryParts = [
    facts.length > 0 && diffFacts.length === 0 && approved.length === 0 ? "Nothing had to be cleaned" : null,
    ...diffFacts.map((fact) => `${fact.value} ${fact.label.toLowerCase()}`),
    approved.length > 0
      ? `${approved.length} ${approved.length === 1 ? "step" : "steps"} (${approved.map((step) => stepKindLabel(step.kind ?? "transform")).join(", ")})`
      : null,
    limitations
      ? limitations.total === 0
        ? "No limitation to keep in mind"
        : `${limitations.total} ${limitations.total === 1 ? "limitation" : "limitations"} to keep in mind`
      : null,
  ].filter((part): part is string => Boolean(part));

  const phaseBlockers = blockers?.phases ?? [];
  const critiqueStale = Boolean(critique?.state?.toLowerCase().includes("stale"));
  const cleaningChecks = review?.verification.available ? review.verification.checks : [];
  const showVerifyBlueprint = (Boolean(liveAgent?.working) || verifyRunning) && !readiness?.assessed;
  const tiersList = readiness?.tiers ?? [];
  const guided = useGuidedStory({
    scopeKey: `${activeRunId ?? "run"}:verify`,
    total: tiersList.length,
    beatsPerItem: 2,
    beatMs: 650,
    isLive:
      Boolean(controller.story.live || liveAgent?.working) && Boolean(readiness?.assessed) && tiersList.length > 0,
    reducedMotion: controller.reducedMotion,
    signature: `verify:${readiness?.level ?? ""}:${readinessCounts?.passed ?? 0}/${readinessCounts?.available ?? 0}`,
    scrollBlock: "nearest",
  });
  const activeGate = guided.playing ? (tiersList[guided.activeIndex] ?? null) : null;

  return (
    <div
      data-dsw-waiting={showVerifyBlueprint}
      className="@container relative flex min-w-0 flex-col gap-4 text-foreground"
    >
      {liveAgent?.working && <DswLiveActionStrip choreography={liveAgent} reducedMotion={controller.reducedMotion} />}

      {/* 1. Top Readiness Ring Summary (matching HSW Step 06) */}
      <ReadinessRingBanner
        passed={readinessCounts?.passed ?? 0}
        total={readinessCounts?.available ?? 0}
        blocked={(readinessCounts?.blocked ?? 0) - open.length}
        open={open}
        assessed={Boolean(readiness?.assessed)}
        levelLabel={levelLabel}
        summaryParts={summaryParts}
        hasStaleStep={hasStaleStep}
        working={Boolean(liveAgent?.working) || verifyRunning}
        actor={liveAgent?.actor ?? "agent"}
        reducedMotion={controller.reducedMotion}
        action={
          canWrite ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 gap-1 whitespace-nowrap"
              disabled={verifyRunning}
              onClick={() => void handleRunVerify()}
            >
              {verifyRunning ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Play data-icon="inline-start" className="size-3" />
              )}
              {verifyRunning ? "Verifying…" : "Run verification"}
            </Button>
          ) : undefined
        }
      />

      {/* 2. Notices & phase blockers */}
      {phaseBlockers.map((blocker, index) => (
        <SceneNotice key={`${blocker.phase}-${blocker.name}-${index}`}>
          {humanizeCheck(blocker.phase)} ·{" "}
          {stripInternalIdsFromCopy(blocker.why ?? "").replace(
            /^1 patterns still pending in the candidate registry$/i,
            "1 pattern needs review.",
          ) || humanizeCheck(blocker.name)}
        </SceneNotice>
      ))}
      {critiqueStale && <SceneNotice>The independent review predates the current revision.</SceneNotice>}
      {controller.dismissedReviewGate && controller.reviewAction && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-3">
          <p className="text-sm">{controller.reviewAction}</p>
          <Button size="sm" onClick={controller.reopenReviewGate}>
            Choose next action
          </Button>
        </div>
      )}

      {/* 3. Two-column Agent Debate (left) + Sticky Readiness Gates & Limitations (right) */}
      <div className="grid grid-cols-1 items-start gap-4 @3xl:grid-cols-[minmax(0,1.75fr)_minmax(16.5rem,0.9fr)]">
        {/* Left: Flat Agent Debate Card */}
        <CritiquePanel
          variant="card"
          onDebateBusyChange={controller.onDebateBusyChange}
          critique={critiqueQuery.data}
          repairFindings={controller.progress.open_blockers}
          isLoading={critiqueQuery.isPending}
          isError={critiqueQuery.isError}
          error={critiqueQuery.error}
          projectId={projectId}
          workspaceId={workspaceId}
          datasetId={datasetInfo?.datasetId}
          canWrite={canWrite}
          agentWorking={Boolean(liveAgent?.working)}
          onErrorAction={() => void critiqueQuery.refetch()}
        />

        {/* Right: Sticky Readiness Gates + Recorded Limitations */}
        <div className="flex min-w-0 flex-col gap-4 @3xl:sticky @3xl:top-4">
          <SceneSectionBox
            ariaLabel="Readiness gates"
            title="Readiness gates"
            subtitle={
              readinessCounts && readinessCounts.available > 0
                ? `${readinessCounts.passed}/${readinessCounts.available} checks passed`
                : "Automated readiness audit"
            }
            bodyClassName="p-0"
            action={<StoryReplayButton story={guided} label="Replay" />}
          >
            <StoryNarratorBar story={guided}>
              {activeGate &&
                (guided.beat === 0 ? (
                  <>
                    Auditing{" "}
                    <strong>
                      Gate {guided.activeIndex + 1} · {tierLabel(activeGate.level)}
                    </strong>{" "}
                    ({activeGate.checks.length} {activeGate.checks.length === 1 ? "check" : "checks"})…
                  </>
                ) : (
                  <>
                    <strong>{tierLabel(activeGate.level)}</strong>: {activeGate.counts.passed}/
                    {activeGate.counts.available} passed
                    {activeGate.counts.blocked === 0
                      ? " · Cleared"
                      : ` · ${activeGate.counts.blocked} ${activeGate.reached === true ? "left open" : "not passed"}`}
                  </>
                ))}
            </StoryNarratorBar>

            {review && (
              <AuditGatesStack
                key={activeRunId}
                review={review}
                finished={review.publication.published}
                keptWasRead={keptWasRead}
                guided={guided}
                onInspectTier={(tier, showCleaning) => setInspected({ tier, showCleaning })}
              />
            )}
          </SceneSectionBox>

          <Collapsible defaultOpen className="overflow-hidden rounded-xl border border-border/80 bg-card">
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="h-11 w-full justify-between rounded-none px-4 hover:bg-muted/40 [&[aria-expanded=true]>svg]:rotate-90"
              >
                <span className="flex items-center gap-2 font-heading font-semibold text-foreground text-sm">
                  <span>Recorded limitations</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 font-mono font-medium text-[11px] text-muted-foreground tabular-nums">
                    {limitations?.total ?? 0}
                  </span>
                </span>
                <ChevronRight data-icon="inline-end" className="text-muted-foreground transition-transform" />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="border-t">
              {groupedLimitations.length > 0 ? (
                <ul className="divide-y divide-border/60">
                  {groupedLimitations.map((entry) => {
                    const visibleCols = entry.columns.slice(0, 2);
                    const extraCols = entry.columns.slice(2);
                    const subtitleParts = [
                      ...entry.methods,
                      entry.notRechecked ? "Not checked again after cleaning" : null,
                    ].filter(Boolean);
                    return (
                      <li key={entry.key} className="flex flex-col gap-1.5 px-4 py-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span className="font-medium text-foreground text-xs">{entry.title}</span>
                            {entry.count > 1 && (
                              <span className="rounded bg-muted px-1.5 py-px font-mono font-medium text-[10.5px] text-muted-foreground tabular-nums">
                                ×{entry.count}
                              </span>
                            )}
                            <WorkspaceAskButton
                              focus={{
                                kind: "limitation",
                                label: entry.title,
                                detail: entry.columns.length > 0 ? entry.columns.join(", ") : entry.sourceLabel,
                              }}
                            />
                          </div>
                          <span className="shrink-0 text-[10.5px] text-muted-foreground">{entry.sourceLabel}</span>
                        </div>

                        {subtitleParts.length > 0 && (
                          <p className="text-[11px] text-muted-foreground leading-snug">{subtitleParts.join(" · ")}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-1">
                          {visibleCols.length > 0 ? (
                            <>
                              {visibleCols.map((col) => (
                                <code
                                  key={col}
                                  className="rounded border border-border/70 bg-muted/45 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/90"
                                >
                                  {col}
                                </code>
                              ))}
                              {extraCols.length > 0 && (
                                <span
                                  className="rounded border border-border/70 bg-muted/30 px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground"
                                  title={entry.columns.join(", ")}
                                >
                                  +{extraCols.length}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">About the whole table</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-4 py-3 text-muted-foreground text-xs">No limitations recorded.</p>
              )}

              {readiness && readiness.scoped.length > 0 && (
                <div className="border-t bg-muted/20 px-4 py-2.5 text-xs">
                  <div className="mb-1 font-medium text-muted-foreground">
                    Scoped readiness notes ({readiness.scoped.length})
                  </div>
                  <ul className="space-y-1 text-foreground/85">
                    {readiness.scoped.map((sc) => {
                      const text = stripInternalIdsFromCopy(
                        String(sc.why ?? sc.reason ?? sc.text ?? sc.name ?? "Recorded note"),
                      );
                      return (
                        <li key={text} className="leading-relaxed">
                          • {text}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>
        </div>
      </div>

      <SceneDetailDialog
        open={Boolean(inspected)}
        onOpenChange={(open) => {
          if (!open) setInspected(null);
        }}
        title={
          inspected
            ? `${tierLabel(inspected.tier.level)} checks (${inspected.tier.counts.passed}/${inspected.tier.counts.available})`
            : "Checks"
        }
        description={
          inspected && inspected.tier.counts.blocked > 0
            ? `${inspected.tier.counts.blocked} ${inspected.tier.counts.blocked === 1 ? "check" : "checks"} ${inspected.tier.reached === true ? "stayed open. The data may still be used this way" : "did not pass"}.`
            : "What was checked before the data could be used this way."
        }
      >
        {inspected && (
          <div className="flex flex-col gap-4">
            <CheckList checks={inspected.tier.checks} />
            {inspected.showCleaning && cleaningChecks.length > 0 && (
              <div className="flex flex-col gap-1.5 border-t pt-3">
                <h4 className="font-semibold text-foreground text-sm">Cleaning verification</h4>
                <CheckList checks={cleaningChecks} />
              </div>
            )}
          </div>
        )}
      </SceneDetailDialog>
    </div>
  );
}
