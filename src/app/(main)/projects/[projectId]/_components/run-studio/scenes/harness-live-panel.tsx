"use client";

import { useRef } from "react";

import { cn } from "cn";
import { Check, CircleCheck, CircleDashed, MinusCircle, RotateCcw, Sparkles } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import type { HarnessActivity, HarnessCheckItem, LiveProposal } from "@/lib/run-stream/contract";

import { AgentAvatar, PulseDot } from "../run-bits";
import { AGENTS } from "../run-meta";
import { useReveal } from "../workspace-context";
import { Pane } from "./scene-ui";
import { RunningBar } from "./stage-live-ui";

const SOURCE_NAMES: Record<string, string> = {
  arxiv: "arXiv",
  crossref: "Crossref",
  openalex: "OpenAlex",
  semantic_scholar: "Semantic Scholar",
  s2: "Semantic Scholar",
  pubmed: "PubMed",
  europe_pmc: "Europe PMC",
};

export function sourceDisplayName(id: string) {
  if (SOURCE_NAMES[id]) return SOURCE_NAMES[id];
  const cleaned = id.trim().replaceAll("_", " ");
  return cleaned ? `${cleaned[0].toUpperCase()}${cleaned.slice(1)}` : id;
}

function formatDuration(ms?: number) {
  if (ms === undefined || !Number.isFinite(ms)) return null;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function ProgressBarRow({
  label,
  done,
  total,
  detail,
  active,
  tone = "bg-sky-500",
}: {
  label: string;
  done: number;
  total: number;
  detail?: string;
  active: boolean;
  tone?: string;
}) {
  const still = useReducedMotion();
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const complete = total > 0 && done >= total;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          {complete ? (
            <CircleCheck className="size-3.5 shrink-0 text-emerald-600" />
          ) : active ? (
            <PulseDot className="bg-sky-500" />
          ) : (
            <CircleDashed className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          {label}
        </span>
        <span className="font-mono text-muted-foreground tabular-nums">
          {done} / {total}
          {total > 0 ? ` (${pct}%)` : ""}
        </span>
      </div>
      <div className="relative h-2 overflow-hidden rounded-full bg-muted">
        <motion.div
          className={cn("h-full rounded-full", complete ? "bg-emerald-500" : tone)}
          initial={false}
          animate={{ width: `${Math.max(active && pct === 0 ? 6 : pct, 0)}%` }}
          transition={still ? { duration: 0 } : { duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        />
        {active && !complete && !still && (
          <motion.span
            aria-hidden
            className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent"
            animate={{ x: ["-100%", "350%"] }}
            transition={{ duration: 1.5, repeat: Number.POSITIVE_INFINITY, ease: "linear" }}
          />
        )}
      </div>
      {detail && <p className="text-[11.5px] text-muted-foreground">{detail}</p>}
    </div>
  );
}

export interface ParsedCheckReason {
  summary: string;
  metrics: string[];
}

export function parseHarnessCheckReason(key: string, reason?: string): ParsedCheckReason {
  if (!reason) return { summary: "", metrics: [] };
  const metrics: string[] = [];
  const searches = reason.match(/(\d+)\s+searches?\b/i);
  if (searches) metrics.push(`${searches[1]} searches`);
  const cards = reason.match(/(\d+)\s+cards?\b/i);
  if (cards) metrics.push(`${cards[1]} cards`);
  const pairs = reason.match(/tested\s+(\d+)\s+pairs?\s+and\s+(\d+)\s+cleared/i);
  if (pairs) metrics.push(`${pairs[2]} / ${pairs[1]} pairs cleared`);
  const indirect = reason.match(/(\d+)\s+indirect\s+stud(?:y|ies)/i);
  if (indirect) metrics.push(`${indirect[1]} indirect studies`);
  const cells = reason.match(/(\d+)\s+cells?\s+with\s+a\s+study/i);
  if (cells) metrics.push(`${cells[1]} study ${cells[1] === "1" ? "cell" : "cells"}`);

  const lower = reason.toLowerCase();
  if (lower.includes("write_rivals") || lower.includes("rivals missing")) {
    const hypMatch = reason.match(/\b(H\d+)\b/);
    return {
      summary: hypMatch
        ? `Adding rival explanations for ${hypMatch[1]} to strengthen testability.`
        : "Adding rival explanations for the drafted hypotheses.",
      metrics,
    };
  }
  if (lower.includes("select_set") || lower.includes("no set of hypotheses is selected")) {
    return {
      summary: "Waiting to finalize and rank the candidate hypothesis set.",
      metrics,
    };
  }
  if (key === "literature_hypotheses" || lower.includes("no literature-origin hypothesis")) {
    return {
      summary: "Synthesizing literature cards into a literature-grounded hypothesis candidate.",
      metrics,
    };
  }
  if (key.includes("data") || lower.includes("no data-origin hypothesis")) {
    return {
      summary: "Evaluating significant dataset pairs to formulate a data-driven hypothesis.",
      metrics,
    };
  }
  const cleaned = reason
    .replace(/^advice,\s*not\s+a\s+block:\s*/i, "")
    .replace(/;\s*call\s+[a-z0-9_]+\b/gi, "")
    .replace(/\bcall\s+[a-z0-9_]+\b/gi, "")
    .replaceAll("_", " ")
    .replace(/\s+/g, " ")
    .trim();
  return { summary: cleaned, metrics };
}

export function HarnessCheckStrip({ checks, live }: { checks: HarnessCheckItem[]; live: boolean }) {
  if (!checks.length) return null;
  const met = checks.filter((item) => item.state === "green").length;
  const applicable = checks.filter((item) => item.state !== "not_applicable").length;
  return (
    <Pane title="Hypothesis readiness" aside={`${met} of ${applicable} met`}>
      <ul className="grid gap-2.5 sm:grid-cols-2">
        {checks.map((item) => {
          const ok = item.state === "green";
          const na = item.state === "not_applicable";
          const parsed = parseHarnessCheckReason(item.key, item.reason);
          const running = live && !ok && !na;
          return (
            <li
              key={item.key}
              className={cn(
                "flex min-w-0 flex-col gap-2 rounded-lg px-3 py-2.5 text-xs transition-colors",
                ok
                  ? "bg-emerald-500/8 ring-1 ring-emerald-500/25"
                  : na
                    ? "bg-muted/25 text-muted-foreground"
                    : running
                      ? "bg-sky-500/[0.06] ring-1 ring-sky-500/25"
                      : "bg-muted/35",
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                {ok ? (
                  <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : na ? (
                  <MinusCircle className="size-3.5 shrink-0 text-muted-foreground" />
                ) : live ? (
                  <PulseDot className="bg-sky-500" />
                ) : (
                  <CircleDashed className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <b className="truncate font-medium text-foreground">{item.label}</b>
                <span
                  className={cn(
                    "ml-auto shrink-0 font-medium text-[10.5px]",
                    ok
                      ? "text-emerald-700 dark:text-emerald-300"
                      : running
                        ? "text-sky-700 dark:text-sky-300"
                        : "text-muted-foreground",
                  )}
                >
                  {ok ? "Met" : na ? "Not needed" : live ? "In progress" : "Open"}
                </span>
              </div>
              {parsed.summary && (
                <p className="text-[11.5px] leading-relaxed text-muted-foreground">{parsed.summary}</p>
              )}
              {parsed.metrics.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {parsed.metrics.map((metric) => (
                    <span
                      key={metric}
                      className="rounded-md bg-background/80 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85 ring-1 ring-foreground/10"
                    >
                      {metric}
                    </span>
                  ))}
                </div>
              )}
              {running && <RunningBar active accent="sky" className="mt-0.5" />}
            </li>
          );
        })}
      </ul>
    </Pane>
  );
}

const ROUTINE_ACTIVITY_TITLES = new Set([
  "Inspected stage records",
  "Checked stage readiness",
  "Reviewed project records",
]);

interface GroupedActivity extends HarnessActivity {
  count: number;
  turnRange?: string;
  milestone: boolean;
}

function groupActivities(activities: HarnessActivity[]): GroupedActivity[] {
  const newestFirst = [...activities].reverse();
  const grouped: GroupedActivity[] = [];
  for (const item of newestFirst) {
    const routine = ROUTINE_ACTIVITY_TITLES.has(item.title) && item.status !== "refused";
    const prev = grouped[grouped.length - 1];
    if (routine && prev && prev.title === item.title && prev.actor === item.actor && prev.status === item.status) {
      prev.count += 1;
      if (item.turn !== undefined && prev.turn !== undefined) {
        const minTurn = Math.min(item.turn, prev.turn);
        const maxTurn = Math.max(item.turn, prev.turn);
        prev.turnRange = minTurn === maxTurn ? `Turn ${maxTurn}` : `Turns ${minTurn}–${maxTurn}`;
      }
      if (item.detail && prev.detail && !prev.detail.includes(item.detail) && prev.detail.length < 110) {
        prev.detail = `${prev.detail} · ${item.detail.replace(/^Read\s+/i, "")}`;
      }
      continue;
    }
    grouped.push({
      ...item,
      count: 1,
      turnRange: item.turn !== undefined ? `Turn ${item.turn}` : undefined,
      milestone: !routine,
    });
  }
  return grouped;
}

export function HarnessActivityFeed({
  activities,
  live,
  title = "Agent work",
}: {
  activities: HarnessActivity[];
  live: boolean;
  title?: string;
}) {
  const topRef = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();
  useReveal(topRef, activities.length, live);
  if (!activities.length) return null;
  const grouped = groupActivities(activities);
  const shown = grouped.slice(0, 12);
  return (
    <Pane
      title={title}
      aside={
        activities.length > shown.length
          ? `latest ${shown.length} groups · ${activities.length} actions · newest first`
          : `${activities.length} ${activities.length === 1 ? "action" : "actions"} · newest first`
      }
    >
      <div ref={topRef} />
      <ol className="-mx-2.5 flex flex-col divide-y">
        <AnimatePresence initial={false}>
          {shown.map((item, index) => {
            const duration = formatDuration(item.durationMs);
            const refused = item.status === "refused";
            const isLatest = index === 0;
            const isCodeActor = item.actor === "code";
            const agent = AGENTS[item.actor];
            const softBg = isCodeActor ? "bg-muted/50" : agent.soft.split(" ")[0];
            return (
              <motion.li
                key={item.id}
                layout={still ? false : "position"}
                initial={live && !still ? { opacity: 0, y: -8, scale: 0.98 } : false}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={still ? { opacity: 0 } : { opacity: 0, y: 4 }}
                transition={
                  still ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 30, opacity: { duration: 0.2 } }
                }
                className={cn(isLatest && live && "border-b-0")}
              >
                <div
                  className={cn(
                    "flex min-w-0 gap-2.5 px-2.5 py-2.5 text-xs transition-colors",
                    item.detail ? "items-start" : "items-center",
                    isLatest && live && cn("rounded-lg", index < shown.length - 1 && "mb-1", softBg),
                    isLatest && !live && "pt-0",
                    index === shown.length - 1 && !(isLatest && live) && "pb-0",
                    !item.milestone && !isLatest && "opacity-75",
                  )}
                >
                  {!isCodeActor && (
                    <span className={cn("relative shrink-0", item.detail && "mt-0.5")}>
                      <AgentAvatar agent={item.actor} size="sm" />
                      {isLatest && live && !still && (
                        <span
                          aria-hidden
                          className={cn(
                            "pointer-events-none absolute -inset-[2px] animate-ping rounded-full opacity-40 ring-[1.5px] ring-current",
                            agent.text,
                          )}
                        />
                      )}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <b className={cn("font-medium", item.milestone ? "text-foreground" : "text-foreground/80")}>
                        {item.title}
                      </b>
                      {item.count > 1 && (
                        <span className="rounded-md bg-muted px-1.5 py-px font-mono text-[10px] text-muted-foreground">
                          ×{item.count}
                        </span>
                      )}
                      {item.milestone && !refused && !isCodeActor && (
                        <span className="rounded-full bg-indigo-500/12 px-1.5 py-px font-medium text-[10px] text-indigo-700 dark:text-indigo-300">
                          Milestone
                        </span>
                      )}
                      {isCodeActor ? (
                        <span className="rounded-md bg-muted px-1.5 py-px font-mono text-[10.5px] text-muted-foreground">
                          Code
                        </span>
                      ) : (
                        <motion.span
                          initial={isLatest && live && !still ? { width: 0, opacity: 0 } : false}
                          animate={{ width: "auto", opacity: 1 }}
                          transition={still ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 32 }}
                          className={cn(
                            "inline-block overflow-hidden whitespace-nowrap font-medium text-[11px]",
                            agent.text,
                          )}
                        >
                          {agent.name}
                        </motion.span>
                      )}
                      {item.turnRange && (
                        <span className="font-mono text-[10.5px] text-muted-foreground">{item.turnRange}</span>
                      )}
                      <span className="ml-auto flex items-center gap-1.5">
                        {duration && item.count === 1 && (
                          <span className="font-mono text-[10.5px] text-muted-foreground">{duration}</span>
                        )}
                        {refused ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 font-medium text-[10.5px] text-amber-800 dark:text-amber-300">
                            <RotateCcw className="size-2.5" />
                            Revising
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-medium text-[10.5px] text-emerald-700 dark:text-emerald-300">
                            <Check className="size-2.5" />
                            Done
                          </span>
                        )}
                      </span>
                    </div>
                    {item.detail && (
                      <p className="mt-0.5 line-clamp-2 leading-relaxed text-muted-foreground">{item.detail}</p>
                    )}
                  </div>
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ol>
    </Pane>
  );
}

export function LiveProposalsPane({ proposals, live }: { proposals: LiveProposal[]; live: boolean }) {
  const endRef = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();
  useReveal(endRef, proposals.length, live);
  if (!proposals.length) return null;
  const accepted = proposals.filter((proposal) => proposal.status === "accepted").length;
  return (
    <Pane
      title="Drafted hypotheses"
      aside={`${accepted} accepted${proposals.length > accepted ? ` · ${proposals.length - accepted} revised` : ""}`}
    >
      <ol className="flex flex-col gap-2.5">
        {proposals.map((proposal, index) => {
          const ok = proposal.status === "accepted";
          return (
            <motion.li
              key={proposal.id}
              initial={live && !still ? { opacity: 0, y: 8 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              className={cn(
                "flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 text-sm",
                ok ? "border-emerald-500/30 bg-emerald-500/5" : "border-amber-500/30 bg-amber-500/5",
              )}
            >
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <Sparkles className="size-3.5 text-violet-600" />
                  Draft {index + 1}
                  {proposal.turn !== undefined ? ` · Turn ${proposal.turn}` : ""}
                </span>
                {proposal.exposure && proposal.outcome && (
                  <span className="truncate rounded-md bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                    {proposal.exposure} → {proposal.outcome}
                  </span>
                )}
                <span
                  className={cn(
                    "ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[11px]",
                    ok
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
                  )}
                >
                  {ok ? <Check className="size-3" /> : <RotateCcw className="size-3" />}
                  {ok ? "Accepted" : "Refused · revising"}
                </span>
              </div>
              <p className={cn("leading-relaxed", !ok && "text-muted-foreground")}>{proposal.statement}</p>
              {proposal.detail && <p className="text-xs text-muted-foreground">{proposal.detail}</p>}
            </motion.li>
          );
        })}
      </ol>
      <div ref={endRef} />
    </Pane>
  );
}
