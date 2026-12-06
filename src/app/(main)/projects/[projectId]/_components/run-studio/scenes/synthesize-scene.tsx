"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowDown, ArrowLeftRight, ArrowRight, Check, CircleCheck, Lightbulb, Target } from "lucide-react";
import { LayoutGroup, motion } from "motion/react";

import type { KnowledgeCard, Tension } from "@/lib/run-stream/contract";
import type { SynthesizeContent } from "@/lib/run-stream/run-state";

import { AgentAvatar, AgentCursor } from "../run-bits";
import { AGENTS, shortCite } from "../run-meta";
import { useReveal, useWorkspace } from "../workspace-context";
import { useLogosHypothesisArtifacts } from "./logos-hypothesis-artifacts";
import { Bone, BoneRows, Bones, FrameSlot, Pane, TypeText } from "./scene-ui";
import { fmt, plural, StepSummary, type SummaryTile, scrollTo, useStep } from "./step-summary";

const CERTAINTY_META: Record<string, { label: string; className: string }> = {
  very_low: { label: "Very low certainty", className: "bg-amber-500/12 text-amber-800 dark:text-amber-300" },
  low: { label: "Low certainty", className: "bg-amber-500/12 text-amber-800 dark:text-amber-300" },
  moderate: { label: "Moderate certainty", className: "bg-sky-500/12 text-sky-700 dark:text-sky-300" },
  high: { label: "High certainty", className: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" },
};

function parseClusterClaim(raw: string): { summary: string; certainty?: { label: string; className: string } } {
  const match = /\(certainty:\s*([a-z_]+)\)/i.exec(raw);
  if (!match) return { summary: raw.replaceAll("_", " ") };
  const key = match[1].toLowerCase();
  const certainty = CERTAINTY_META[key] ?? {
    label: `${key.replaceAll("_", " ")} certainty`,
    className: "bg-muted text-muted-foreground",
  };
  const cleaned = raw
    .replace(match[0], "")
    .replace(/\s+\./g, ".")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { summary: cleaned, certainty };
}

function cleanOverviewText(raw: string) {
  return raw.replace(
    /\(certainty:\s*([a-z_]+)\)/gi,
    (_, level: string) => `(certainty: ${level.replaceAll("_", " ")})`,
  );
}

function normalizeForCompare(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** True when the overview simply concatenates the cluster titles & claims already shown above it. */
function overviewRepeatsClusters(overview: string, clusters: SynthesizeContent["clusters"]) {
  if (!clusters.length) return false;
  const normOverview = normalizeForCompare(overview);
  return clusters.every((cluster) => {
    const normTitle = normalizeForCompare(cluster.title);
    return normTitle.length > 0 && normOverview.includes(normTitle);
  });
}

/** Why a gap stays open, in the researcher's words: the four reasons of Robinson, Saldanha and McKoy (2011), and the
    older one-word statuses. */
const GAP_REASONS: Record<string, string> = {
  insufficient: "Too little evidence",
  biased: "Risk of bias",
  inconsistent: "Results disagree",
  "not right": "Not this population",
  unsupported: "Unsupported",
  mixed: "Mixed evidence",
  conflicting: "Conflicting evidence",
  "no direct evidence": "No direct evidence",
};

/** A gap's text and its reasons, from `exposure → outcome: reason, reason`. */
function splitGapStatus(raw: string): { text: string; badge?: string } {
  const at = raw.lastIndexOf(":");
  if (at < 0) return { text: raw };
  const reasons = raw
    .slice(at + 1)
    .split(",")
    .map((r) => r.trim().toLowerCase().replaceAll("_", " "));
  if (!reasons.length || !reasons.every((r) => r in GAP_REASONS)) return { text: raw };
  return { text: raw.slice(0, at).trim(), badge: reasons.map((r) => GAP_REASONS[r]).join(" · ") };
}

function splitRelationPair(raw: string): { exposure: string; outcome: string } | null {
  const parts = raw.split(/\s*(?:→|->)\s*/);
  if (parts.length !== 2) return null;
  const [exposure, outcome] = parts.map((p) => p.trim());
  if (!exposure || !outcome) return null;
  return { exposure, outcome };
}

function readBriefText(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const rec = value as Record<string, unknown>;
    for (const key of ["summary", "overview", "text", "body", "synthesis", "narrative"]) {
      const candidate = rec[key];
      if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
    }
  }
  return "";
}

/** Extracts selected gap IDs and the Theorist's rationale from `record_gap_choice` activity records. */
function parseGapSelections(activities: SynthesizeContent["activities"]): {
  selectedIds: Set<string>;
  rationaleById: Map<string, string>;
  generalRationale?: string;
} {
  const selectedIds = new Set<string>();
  const rationaleById = new Map<string, string>();
  let generalRationale: string | undefined;
  for (const item of activities) {
    if (item.title !== "Selected literature gaps" || item.status === "refused" || !item.detail) continue;
    const sep = item.detail.indexOf("—");
    const head = sep >= 0 ? item.detail.slice(0, sep).trim() : item.detail;
    const reason = sep >= 0 ? item.detail.slice(sep + 1).trim() : "";
    const ids = [...head.matchAll(/\bG\d+\b/g)].map((m) => m[0]);
    for (const id of ids) {
      selectedIds.add(id);
      if (reason) rationaleById.set(id, reason);
    }
    if (reason) generalRationale = reason;
  }
  return { selectedIds, rationaleById, generalRationale };
}

const TONES = [
  { badge: "bg-blue-500/12 text-blue-700 dark:text-blue-300", chip: "bg-blue-500/10 ring-blue-500/25" },
  { badge: "bg-violet-500/12 text-violet-700 dark:text-violet-300", chip: "bg-violet-500/10 ring-violet-500/25" },
  { badge: "bg-orange-500/12 text-orange-700 dark:text-orange-300", chip: "bg-orange-500/10 ring-orange-500/25" },
  { badge: "bg-teal-500/12 text-teal-700 dark:text-teal-300", chip: "bg-teal-500/10 ring-teal-500/25" },
];

function Chip({
  id,
  label,
  tone,
  lit,
  shared = true,
}: {
  id: string;
  label: string;
  tone?: string;
  lit: boolean;
  /** The chip is the card itself, which moves from the pool to its cluster; a citation of it elsewhere does not. */
  shared?: boolean;
}) {
  return (
    <motion.span
      layoutId={shared ? `syn-${id}` : undefined}
      title={id}
      transition={{ layout: { type: "spring", stiffness: 220, damping: 28 } }}
      className={cn(
        "inline-flex h-6 items-center whitespace-nowrap rounded-md px-2 text-[11.5px] ring-1 transition-[background-color,box-shadow] duration-300",
        tone ?? "bg-muted ring-foreground/10",
        lit && "bg-amber-500/25 ring-2 ring-amber-500",
      )}
    >
      {label}
    </motion.span>
  );
}

/** The clusters a tension lies between; older runs may send them as one string. */
function betweenOf(tension: Tension): string[] {
  if (Array.isArray(tension.between)) return tension.between;
  const text = tension.between as unknown;
  return typeof text === "string" ? (text.match(/C\d+/g) ?? ["C1", "C2"]) : ["C1", "C2"];
}

type Tone = (typeof TONES)[number];

/**
 * One tension: the two clusters pulling apart, what is in dispute, and each side's finding with the cards behind it.
 * Runs from before sides were recorded show the two clusters' claims instead, labelled as such.
 */
function TensionView({
  tension,
  cursor,
  live,
  clusters,
  toneOf,
  label,
  lit,
}: {
  tension: Tension;
  cursor: boolean;
  live: boolean;
  clusters: SynthesizeContent["clusters"];
  toneOf(clusterId: string): Tone;
  label(cardId: string): string;
  lit: Set<string>;
}) {
  const between = betweenOf(tension);
  const [left, right] = [between[0] ?? "C1", between[1] ?? "C2"];
  const line = (direction: 1 | -1) => (
    <svg viewBox="0 0 120 12" className="h-3 flex-1" aria-hidden="true">
      <motion.line
        x1={4}
        x2={116}
        y1={6}
        y2={6}
        className="stroke-orange-500"
        strokeWidth={2}
        strokeDasharray="5 4"
        initial={{ strokeDashoffset: 0 }}
        animate={{ strokeDashoffset: [0, -18 * direction] }}
        transition={{ duration: 0.9, repeat: Number.POSITIVE_INFINITY, ease: "linear" }}
      />
    </svg>
  );
  return (
    <motion.div
      data-cursor={cursor ? "tension" : undefined}
      initial={live ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className="flex flex-col gap-3"
    >
      <div className="flex items-center gap-2">
        {tension.id && (
          <b className="inline-flex h-6 items-center rounded-md bg-orange-500/12 px-2 font-mono font-semibold text-orange-700 text-xs dark:text-orange-300">
            {tension.id}
          </b>
        )}
        <b
          className={cn(
            "inline-flex h-6 items-center rounded-md px-2 font-mono font-semibold text-xs",
            toneOf(left).badge,
          )}
        >
          {left}
        </b>
        {line(1)}
        <ArrowLeftRight className="size-3.5 text-orange-700" />
        {line(-1)}
        <b
          className={cn(
            "inline-flex h-6 items-center rounded-md px-2 font-mono font-semibold text-xs",
            toneOf(right).badge,
          )}
        >
          {right}
        </b>
      </div>
      <p className="text-sm leading-relaxed">{tension.text}</p>
      <div className="grid grid-cols-2 gap-2 text-xs">
        {tension.sides
          ? tension.sides.map((side, i) => (
              <motion.span
                key={side.claim}
                initial={live ? { opacity: 0, x: i ? 8 : -8 } : false}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: live ? 0.2 : 0, duration: 0.35 }}
                className="flex flex-col gap-1.5 rounded-lg bg-muted/60 px-2.5 py-2"
              >
                <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">
                  Side {i + 1}
                </span>
                <span className="leading-snug">{side.claim}</span>
                <span className="mt-auto flex flex-wrap gap-1">
                  {side.card_ids.map((id) => (
                    <Chip
                      key={id}
                      id={id}
                      label={label(id)}
                      tone={toneOf(between[i] ?? left).chip}
                      lit={lit.has(id)}
                      shared={false}
                    />
                  ))}
                </span>
              </motion.span>
            ))
          : [left, right].map((id) => {
              const cluster = clusters.find((c) => c.id === id);
              return (
                <span key={id} className="rounded-lg bg-muted/60 px-2.5 py-2">
                  <b className="block font-medium">{cluster?.title}</b>
                  <span className="text-muted-foreground">{cluster?.claim}</span>
                </span>
              );
            })}
      </div>
    </motion.div>
  );
}

/** The exposure and outcome keys of an evidence map cell (`exposure x outcome`). */
function cellOf(cell?: string): { exposure: string; outcome: string } | null {
  const [exposure, outcome] = cell?.split(" x ") ?? [];
  return exposure && outcome ? { exposure, outcome } : null;
}

/** A downgrade reason as its domain and what was found, from `domain: detail`. */
function splitReason(reason: string): { domain: string; detail: string } {
  const at = reason.indexOf(":");
  return at > 0
    ? { domain: reason.slice(0, at).trim(), detail: reason.slice(at + 1).trim() }
    : { domain: reason, detail: "" };
}

function SynthesisSummary({ data, cards, live }: { data: SynthesizeContent; cards: KnowledgeCard[]; live: boolean }) {
  const step = useStep();
  const hypotheses = step.content("hypothesize");
  const asking = step.gate?.check?.check === "certainty";
  const pairs = data.clusters.length;
  // a run from before the reasons were sent says nothing about them, which is not the same as none
  const told = data.clusters.some((c) => c.certainty_reasons !== undefined);
  const reasons = data.clusters.reduce((n, c) => n + (c.certainty_reasons?.length ?? 0), 0);
  const lifted = data.clusters.reduce((n, c) => n + (c.lifted?.length ?? 0), 0);
  const gaps = data.gaps.length;
  const ranked = data.ranking.length > 0;
  const drafted = hypotheses ? hypotheses.order.filter((id) => !hypotheses.dropped.includes(id)).length : 0;
  const mapping = live && pairs > 0 && !gaps && !asking;
  const noGaps = pairs ? "None chosen yet" : "Not started";
  const tiles: SummaryTile[] = [
    {
      key: "from",
      name: "Reading",
      link: "from",
      state: cards.length ? "ok" : "wait",
      label: cards.length ? `${plural(cards.length, "card", "cards")} read` : "Still reading",
      onClick: step.open("read"),
    },
    {
      key: "map",
      name: "Evidence map",
      state: mapping ? "now" : pairs ? "ok" : "wait",
      label: pairs ? `${plural(pairs, "pair", "pairs")} with studies` : "Not started",
      onClick: scrollTo("[data-synth-clusters]"),
    },
    {
      key: "you",
      name: "Your check",
      asks: asking,
      state: asking ? "warn" : pairs && told ? "ok" : "wait",
      label: asking
        ? "Waiting for you"
        : lifted
          ? `${plural(lifted, "reason", "reasons")} lifted by you`
          : !pairs
            ? "After the map is built"
            : !told
              ? "Not asked in this run"
              : reasons
                ? `${plural(reasons, "downgrade", "downgrades")} stand`
                : "No downgrades to check",
      onClick: scrollTo("[data-synth-clusters]"),
    },
    {
      key: "gaps",
      name: "Gaps",
      state: live && gaps > 0 && !ranked ? "now" : gaps ? "ok" : "wait",
      label: gaps ? `${plural(gaps, "gap", "gaps")}${ranked ? ", ranked" : ""}` : noGaps,
      onClick: scrollTo("[data-synth-gaps]"),
    },
    {
      key: "to",
      name: "Hypotheses",
      link: "to",
      state: drafted ? "ok" : "wait",
      label: drafted
        ? `${plural(drafted, "hypothesis", "hypotheses")} drafted`
        : `${plural(gaps, "gap", "gaps")} to test`,
      onClick: step.open("hypothesize"),
    },
  ];
  const title = asking
    ? "Check why the certainty of each pair was lowered"
    : pairs
      ? `${plural(pairs, "pair", "pairs")} with studies${gaps ? `, ${plural(gaps, "gap", "gaps")} to fill` : ""}`
      : "Placing the read papers on the evidence map";
  const line = asking
    ? "Mark a reason that is not serious for that pair and say why in the note. Only the marked reasons are lifted."
    : mapping
      ? "Grouping the papers by what they expose and what they measure."
      : ranked
        ? "A gap is a pair with too few studies to say much; the first one is pursued first."
        : pairs
          ? "Each pair shows how sure the field is and what lowered it."
          : "The papers are grouped by exposure and outcome once they are read.";
  return (
    <StepSummary
      label="Synthesis in numbers"
      title={title}
      line={line}
      counts={[
        { label: "Pairs", value: pairs },
        ...(told ? [{ label: "Downgrades", value: reasons, tone: "text-amber-700 dark:text-amber-300" }] : []),
        { label: "Gaps", value: gaps },
      ]}
      tiles={tiles}
    />
  );
}

/** The read cards that sit in no pair of the map, open: each with its finding, a card the person set aside saying so,
 * and a limit every card shares said once. */
function OtherCards({ cards, label }: { cards: KnowledgeCard[]; label: (id: string) => string }) {
  const limits = new Set(cards.map((c) => c.limitations.trim()));
  const shared = limits.size === 1 ? [...limits][0] : "";
  return (
    <Pane
      title={`${plural(cards.length, "more card", "more cards")} read`}
      aside={shared ? `In no pair above · all: ${shared}` : "In no pair above"}
    >
      <ul className="grid gap-2 md:grid-cols-2">
        {cards.map((c) => {
          const aside = c.check === "set_aside";
          const findings = [...new Set(c.findings.split("; ").filter(Boolean))].join("; ");
          return (
            <li key={c.id} className="flex min-w-0 flex-col gap-1 rounded-lg bg-muted/40 p-2.5 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <b className="shrink-0 font-medium">{label(c.id)}</b>
                {aside ? (
                  <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 font-medium text-[11px] text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                    Set aside by you
                  </span>
                ) : (
                  c.method && <span className="truncate text-[11px] text-muted-foreground">{c.method}</span>
                )}
              </div>
              {aside && c.check_note && (
                <p className="line-clamp-2 text-muted-foreground leading-snug">{c.check_note}</p>
              )}
              {!aside && (
                <p
                  className={cn("line-clamp-2 leading-snug", findings ? "text-foreground/85" : "text-muted-foreground")}
                >
                  {findings || c.problem || "No finding on the pairs of your question"}
                </p>
              )}
              {!shared && c.limitations && (
                <p className="line-clamp-1 text-[11px] text-amber-800 dark:text-amber-300">Limit: {c.limitations}</p>
              )}
            </li>
          );
        })}
      </ul>
    </Pane>
  );
}

/** Why the certainty of a pair is what it is: each reason that lowered it, and each the person lifted with a note. */
function CertaintyReasons({ cluster }: { cluster: SynthesizeContent["clusters"][number] }) {
  const reasons = cluster.certainty_reasons ?? [];
  const lifted = cluster.lifted ?? [];
  if (!reasons.length && !lifted.length) return null;
  return (
    <ul className="flex flex-col gap-1 border-t pt-2 text-[13px] leading-snug">
      {reasons.map((reason) => {
        const { domain, detail } = splitReason(reason);
        return (
          <li key={reason} className="grid grid-cols-[auto_minmax(0,1fr)] gap-1.5">
            <ArrowDown className="mt-0.5 size-3.5 text-amber-700 dark:text-amber-400" aria-label="Lowered by" />
            <span>
              <span className="inline-block font-medium first-letter:uppercase">{domain}</span>
              {detail && <span className="text-muted-foreground"> — {detail}</span>}
            </span>
          </li>
        );
      })}
      {lifted.map((item) => (
        <li key={item.reason} className="grid grid-cols-[auto_minmax(0,1fr)] gap-1.5">
          <Check className="mt-0.5 size-3.5 text-emerald-700 dark:text-emerald-400" aria-label="Lifted" />
          <span>
            <span className="inline-block font-medium first-letter:uppercase">{splitReason(item.reason).domain}</span>
            <span className="text-muted-foreground"> not serious here, you said: {item.note}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function SynthesizeScene({
  data,
  cards,
  live,
}: {
  data: SynthesizeContent;
  cards: KnowledgeCard[];
  live: boolean;
}) {
  const scene = useRef<HTMLDivElement>(null);
  const gapsRef = useRef<HTMLDivElement>(null);
  useReveal(gapsRef, data.gaps.length + data.tensions.length + data.ranking.length, live);
  const [hoverGap, setHoverGap] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const { session, state } = useWorkspace();
  const step = useStep();
  const hypotheses = step.content("hypothesize");
  const openHypotheses = step.open("hypothesize");
  const currentWorkflow = session.pipeline && !state.plan.some((stage) => stage.stage === "map");
  const hypothesisStatus = session.pipelineStages?.hypothesis;
  const artifactsReady = currentWorkflow && ["COMPLETED", "ACCEPTED"].includes(hypothesisStatus ?? "");
  const artifacts = useLogosHypothesisArtifacts(session.projectId, session.runId, artifactsReady);

  // A new gap lights up the cards whose limitations point to it.
  const lastGap = data.gaps[data.gaps.length - 1]?.id ?? null;
  const seenGap = useRef(lastGap);
  useEffect(() => {
    if (lastGap === seenGap.current) return;
    seenGap.current = lastGap;
    if (!live || !lastGap) return;
    setFlash(lastGap);
    const timer = window.setTimeout(() => setFlash(null), 1800);
    return () => window.clearTimeout(timer);
  }, [lastGap, live]);

  const litGap = data.gaps.find((g) => g.id === (hoverGap ?? flash));
  const lit = new Set(litGap?.from ?? []);
  const placed = new Set([...data.clusters, ...data.setAside].flatMap((c) => c.card_ids));
  const pool = cards.filter((c) => !placed.has(c.id));
  const asideCount = data.setAside.reduce((n, a) => n + a.card_ids.length, 0);
  const tension = data.tensions[0];
  const betweenList = data.tensions.flatMap(betweenOf);
  const cite = new Map((cards ?? []).map((c) => [c.id, shortCite(c.citation)]));
  const label = (id: string) => cite.get(id) ?? id;
  const toneOf = (clusterId: string) =>
    TONES[
      Math.max(
        0,
        data.clusters.findIndex((c) => c.id === clusterId),
      ) % 4
    ];

  const rankOf = new Map((data.ranking ?? []).map((r) => [r.gap_id, r]));
  const ranked = data.ranking.length > 0;
  const gaps = ranked
    ? [...data.gaps].sort((a, b) => (rankOf.get(a.id)?.priority ?? 99) - (rankOf.get(b.id)?.priority ?? 99))
    : data.gaps;
  const gapSelection = parseGapSelections(data.activities);

  // Build an Exposure × Outcome Evidence Map matrix when clusters and gaps follow the `Exposure → Outcome` cell shape.
  const clusterPairs = data.clusters
    .map((cluster) => ({ cluster, pair: splitRelationPair(cluster.title) }))
    .filter(
      (
        entry,
      ): entry is { cluster: SynthesizeContent["clusters"][number]; pair: { exposure: string; outcome: string } } =>
        Boolean(entry.pair),
    );
  const gapPairs = gaps
    .map((gap) => {
      const parsed = splitGapStatus(gap.text);
      return { gap, parsed, pair: splitRelationPair(parsed.text) };
    })
    .filter(
      (
        entry,
      ): entry is {
        gap: SynthesizeContent["gaps"][number];
        parsed: { text: string; badge?: string };
        pair: { exposure: string; outcome: string };
      } => Boolean(entry.pair),
    );
  const matrixExposures = [
    ...new Set([...clusterPairs.map((c) => c.pair.exposure), ...gapPairs.map((g) => g.pair.exposure)]),
  ];
  const matrixOutcomes = [
    ...new Set([...clusterPairs.map((c) => c.pair.outcome), ...gapPairs.map((g) => g.pair.outcome)]),
  ];
  const showEvidenceMatrix =
    clusterPairs.length > 0 && gapPairs.length > 0 && matrixExposures.length >= 1 && matrixOutcomes.length >= 2;

  const artifactBrief =
    readBriefText(artifacts.artifacts.evidence?.brief) ||
    readBriefText(artifacts.artifacts.evidence?.summary) ||
    readBriefText(artifacts.artifacts.story?.brief) ||
    readBriefText(artifacts.artifacts.story?.summary);
  const activityBrief = data.activities.findLast(
    (item) => item.title === "Wrote evidence brief" && item.status !== "refused" && item.detail,
  )?.detail;
  const resolvedBrief = artifactBrief || activityBrief || "";
  const showOverview = Boolean(data.overview && !overviewRepeatsClusters(data.overview, data.clusters));
  const showBrief = Boolean(!showOverview && resolvedBrief && !overviewRepeatsClusters(resolvedBrief, data.clusters));

  // the gaps are found once the cards are grouped and the field is summed up
  const gapsNow = !step.gate && data.clusters.length > 0 && (Boolean(data.overview) || resolvedBrief !== "");

  let target: string | null = data.clusters.length ? `cluster:${data.clusters[data.clusters.length - 1].id}` : null;
  if (showOverview) target = "overview";
  if (tension) target = "tension";
  if (data.gaps.length) target = `gap:${data.gaps[data.gaps.length - 1].id}`;
  if (ranked) target = `gap:${data.ranking[0].gap_id}`;

  return (
    <div ref={scene} className="relative flex flex-col gap-4">
      <SynthesisSummary data={data} cards={cards} live={live} />
      <LayoutGroup id="synthesis">
        {live && pool.length > 0 ? (
          <Pane title="Knowledge cards to sort" aside={`${pool.length} of ${cards.length} left`}>
            <div className="flex min-h-7 flex-wrap gap-1.5">
              {pool.map((c) => (
                <Chip key={c.id} id={c.id} label={label(c.id)} lit={lit.has(c.id)} />
              ))}
            </div>
          </Pane>
        ) : !pool.length && cards.length > 0 ? (
          <motion.p
            initial={live ? { opacity: 0 } : false}
            animate={{ opacity: 1 }}
            className="flex items-center gap-1.5 text-emerald-700 text-xs dark:text-emerald-300"
          >
            <CircleCheck className="size-3.5" />
            {asideCount
              ? `All ${cards.length} cards accounted for: ${cards.length - asideCount} in ${data.clusters.length} schools of thought, ${asideCount} set aside with a reason.`
              : `All ${cards.length} cards sorted into ${data.clusters.length} schools of thought. Grouped by approach, not listed paper by paper.`}
          </motion.p>
        ) : null}
        {live && !data.clusters.length && (
          <FrameSlot
            title="Schools of thought"
            purpose="The cards grouped by what they claim and how they show it, each group with how sure the field is."
            now={!step.gate}
          >
            <div className="grid gap-3 md:grid-cols-2">
              {[0, 1].map((i) => (
                <div key={i} className="flex flex-col gap-2.5 rounded-lg bg-muted/30 p-3 ring-1 ring-foreground/5">
                  <Bone active={!step.gate} delay={i * 0.2} className="h-3 w-1/2" />
                  <Bones n={2} active={!step.gate} last="w-3/4" />
                  <span className="flex gap-1.5">
                    {["w-16", "w-20", "w-14"].map((w, k) => (
                      <Bone key={w} active={!step.gate} delay={k * 0.1} className={cn("h-5", w)} />
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </FrameSlot>
        )}
        {data.clusters.length > 0 && (
          <div
            data-synth-clusters=""
            className={cn("grid scroll-mt-4 gap-3", data.clusters.length > 1 && "md:grid-cols-2")}
          >
            {data.clusters.map((cluster) => {
              const tone = toneOf(cluster.id);
              const pulled = Boolean(betweenList.includes(cluster.id));
              const parsedClaim = parseClusterClaim(cluster.claim);
              const certainty = cluster.certainty
                ? (CERTAINTY_META[cluster.certainty] ?? parsedClaim.certainty)
                : parsedClaim.certainty;
              return (
                <motion.section
                  key={cluster.id}
                  data-cursor={`cluster:${cluster.id}`}
                  initial={live ? { opacity: 0, y: 10 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                  className={cn(
                    "flex min-w-0 flex-col gap-2.5 rounded-xl bg-card p-3.5 ring-1 ring-foreground/10 transition-shadow duration-500",
                    pulled && "ring-2 ring-orange-500/40",
                  )}
                >
                  <header className="flex items-start gap-2 text-sm">
                    <b
                      className={cn(
                        "mt-0.5 inline-flex h-5 shrink-0 items-center rounded-md px-1.5 font-mono font-semibold text-[11px]",
                        tone.badge,
                      )}
                    >
                      {cluster.id}
                    </b>
                    <b className="min-w-0 flex-1 font-semibold leading-snug">{cluster.title}</b>
                    <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                      {(cluster.card_ids ?? []).length} paper{cluster.card_ids.length === 1 ? "" : "s"}
                    </span>
                  </header>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {parsedClaim.summary && <p className="text-muted-foreground leading-snug">{parsedClaim.summary}</p>}
                    {certainty && (
                      <span
                        className={cn(
                          "inline-flex h-5 items-center rounded-full px-2 font-medium text-[11px]",
                          certainty.className,
                        )}
                      >
                        {certainty.label}
                      </span>
                    )}
                  </div>
                  <CertaintyReasons cluster={cluster} />
                  <div className="mt-auto flex flex-wrap gap-1.5">
                    {(cluster.card_ids ?? []).map((id) => (
                      <Chip key={id} id={id} label={label(id)} tone={tone.chip} lit={lit.has(id)} />
                    ))}
                  </div>
                </motion.section>
              );
            })}
          </div>
        )}
        {!live && pool.length > 0 && <OtherCards cards={pool} label={label} />}
        {data.setAside.length > 0 && (
          <Pane title="Set aside" aside={`${asideCount} card${asideCount === 1 ? "" : "s"} in no school of thought`}>
            <ul className="flex flex-col gap-2">
              {data.setAside.map((aside) => (
                <motion.li
                  key={aside.id}
                  initial={live ? { opacity: 0, y: 6 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col gap-1.5"
                >
                  <div className="flex flex-wrap gap-1.5">
                    {aside.card_ids.map((id) => (
                      <Chip key={id} id={id} label={label(id)} lit={lit.has(id)} />
                    ))}
                  </div>
                  <p className="text-muted-foreground text-xs leading-snug">{aside.reason}</p>
                </motion.li>
              ))}
            </ul>
          </Pane>
        )}
      </LayoutGroup>

      {showOverview && data.overview ? (
        <Pane title="The field at a glance" aside="written from all the cards">
          <p data-cursor="overview" className="font-(family-name:--font-lora) max-w-[90ch] text-[15px] leading-relaxed">
            <TypeText text={cleanOverviewText(data.overview)} live={live} speed={160} />
          </p>
        </Pane>
      ) : showBrief ? (
        <Pane title="Evidence brief" aside="synthesized from the evidence map and read cards">
          <p data-cursor="overview" className="max-w-[90ch] whitespace-pre-line text-sm leading-relaxed">
            {cleanOverviewText(resolvedBrief)}
          </p>
        </Pane>
      ) : (
        !data.overview &&
        live && (
          <FrameSlot
            title="The field at a glance"
            purpose="One paragraph on what the cards agree on, written once they are grouped."
            now={!step.gate && data.clusters.length > 0}
            wait="After the grouping"
          >
            <Bones n={4} active={!step.gate && data.clusters.length > 0} last="w-1/2" />
          </FrameSlot>
        )
      )}

      <div
        ref={gapsRef}
        data-synth-gaps=""
        className={cn("grid gap-4", Boolean(tension) && "xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]")}
      >
        {tension && (
          <Pane
            title="Where they pull apart"
            aside={
              data.tensions.length > 1 ? `${data.tensions.length} tensions · the gaps hide here` : "the gaps hide here"
            }
          >
            <div className="flex flex-col gap-4">
              {data.tensions.map((t, i) => (
                <TensionView
                  key={t.id ?? t.text}
                  tension={t}
                  cursor={i === data.tensions.length - 1}
                  live={live}
                  clusters={data.clusters}
                  toneOf={toneOf}
                  label={label}
                  lit={lit}
                />
              ))}
            </div>
          </Pane>
        )}
        {data.gaps.length ? (
          <Pane
            title={ranked ? "Research gaps" : "Gaps"}
            aside={
              !tension && data.clusters.length > 0
                ? "No conflicts between clusters · ranked by priority"
                : ranked
                  ? "most useful for your sub-questions first"
                  : "each traced to the limitations behind it"
            }
          >
            <div className="flex flex-col gap-4">
              {showEvidenceMatrix && (
                <div className="hidden overflow-x-auto rounded-lg border bg-muted/20 sm:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b bg-muted/40">
                        <th className="w-[30%] px-3 py-2 font-medium text-[11px] text-muted-foreground">
                          Exposure \ Outcome
                        </th>
                        {matrixOutcomes.map((outcome) => (
                          <th key={outcome} className="px-3 py-2 font-medium text-[11px] text-foreground">
                            {outcome}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {matrixExposures.map((exposure) => (
                        <tr key={exposure}>
                          <th scope="row" className="px-3 py-2.5 align-top font-medium text-foreground">
                            {exposure}
                          </th>
                          {matrixOutcomes.map((outcome) => {
                            const clusterHit = clusterPairs.find(
                              (c) => c.pair.exposure === exposure && c.pair.outcome === outcome,
                            );
                            const gapHit = gapPairs.find(
                              (g) => g.pair.exposure === exposure && g.pair.outcome === outcome,
                            );
                            if (clusterHit) {
                              const tone = toneOf(clusterHit.cluster.id);
                              const claim = parseClusterClaim(clusterHit.cluster.claim);
                              return (
                                <td key={outcome} className="px-3 py-2.5 align-top">
                                  <div className="flex flex-col gap-1 rounded-lg bg-card p-2.5 ring-1 ring-foreground/10">
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className={cn(
                                          "inline-flex h-4.5 items-center rounded px-1.5 font-mono font-semibold text-[10px]",
                                          tone.badge,
                                        )}
                                      >
                                        {clusterHit.cluster.id}
                                      </span>
                                      <span className="font-medium text-foreground">
                                        {clusterHit.cluster.card_ids.length}{" "}
                                        {clusterHit.cluster.card_ids.length === 1 ? "study" : "studies"}
                                      </span>
                                      {claim.certainty && (
                                        <span className="ml-auto text-[10.5px] text-muted-foreground">
                                          {claim.certainty.label}
                                        </span>
                                      )}
                                    </div>
                                    {claim.summary && (
                                      <span className="text-[11px] text-muted-foreground">{claim.summary}</span>
                                    )}
                                  </div>
                                </td>
                              );
                            }
                            if (gapHit) {
                              const opp = rankOf.get(gapHit.gap.id);
                              const isSelected = gapSelection.selectedIds.has(gapHit.gap.id);
                              return (
                                <td key={outcome} className="px-3 py-2.5 align-top">
                                  <button
                                    type="button"
                                    onMouseEnter={() => setHoverGap(gapHit.gap.id)}
                                    onMouseLeave={() => setHoverGap(null)}
                                    onFocus={() => setHoverGap(gapHit.gap.id)}
                                    onBlur={() => setHoverGap(null)}
                                    className="flex w-full flex-col gap-1 rounded-lg border border-amber-500/50 border-dashed bg-amber-500/[0.06] p-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="inline-flex h-4.5 items-center gap-1 rounded bg-amber-500/20 px-1.5 font-mono font-semibold text-[10px] text-amber-800 dark:text-amber-300">
                                        <Lightbulb className="size-2.5" />
                                        {gapHit.gap.id}
                                      </span>
                                      <span className="font-semibold text-amber-900 dark:text-amber-200">
                                        {gapHit.parsed.badge ?? "Research gap"}
                                      </span>
                                      {opp && (
                                        <span className="ml-auto rounded-full bg-foreground px-1.5 py-px font-medium text-[10px] text-background">
                                          P{opp.priority}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] text-muted-foreground">
                                      {isSelected
                                        ? "Selected gap · no direct study bridges this pair yet."
                                        : "No direct study bridges this pair yet."}
                                    </span>
                                  </button>
                                </td>
                              );
                            }
                            return (
                              <td key={outcome} className="px-3 py-2.5 align-top text-[11px] text-muted-foreground">
                                Not mapped
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <ul className="flex flex-col gap-3">
                {gaps.map((gap) => {
                  const opportunity = rankOf.get(gap.id);
                  const parsedGap = splitGapStatus(gap.text);
                  const pair = splitRelationPair(parsedGap.text);
                  const isSelected = gapSelection.selectedIds.has(gap.id);
                  const rationale =
                    gapSelection.rationaleById.get(gap.id) ??
                    (gaps.length === 1 ? gapSelection.generalRationale : undefined);
                  const showOpportunity = Boolean(
                    opportunity?.text && normalizeForCompare(opportunity.text) !== normalizeForCompare(gap.text),
                  );
                  const gapCell = cellOf(gap.cell);
                  const adjacent = gapCell
                    ? data.clusters.flatMap((cluster) => {
                        const cell = cellOf(cluster.cell);
                        const shown = splitRelationPair(cluster.title);
                        if (!cell || !shown) return [];
                        const sameExposure = cell.exposure === gapCell.exposure;
                        return sameExposure !== (cell.outcome === gapCell.outcome)
                          ? [{ cluster, pair: shown, sameExposure }]
                          : [];
                      })
                    : pair
                      ? clusterPairs
                          .filter((c) => (c.pair.exposure === pair.exposure) !== (c.pair.outcome === pair.outcome))
                          .map((c) => ({ ...c, sameExposure: c.pair.exposure === pair.exposure }))
                      : [];
                  const testedBy = hypotheses
                    ? hypotheses.order.filter((id) => {
                        const h = hypotheses.drafts[id]?.hypothesis;
                        return (
                          h &&
                          !hypotheses.dropped.includes(id) &&
                          (gap.cell ? h.cell === gap.cell : h.gap.startsWith(gap.id))
                        );
                      })
                    : [];

                  return (
                    <motion.li
                      key={gap.id}
                      layout
                      data-cursor={`gap:${gap.id}`}
                      initial={live ? { opacity: 0, y: 8 } : false}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        delay: live && !ranked ? 0.5 : 0,
                        layout: { type: "spring", stiffness: 260, damping: 28 },
                      }}
                      onMouseEnter={() => setHoverGap(gap.id)}
                      onMouseLeave={() => setHoverGap(null)}
                      className={cn(
                        "flex flex-col gap-3 rounded-xl border bg-card p-3.5 transition-colors",
                        litGap?.id === gap.id
                          ? "border-amber-500/60 bg-amber-500/[0.04]"
                          : "hover:border-foreground/20",
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-6 items-center gap-1 rounded-md bg-amber-500/15 px-2 font-mono font-semibold text-amber-800 text-xs dark:text-amber-300">
                          <Lightbulb className="size-3" />
                          {gap.id}
                        </span>
                        {parsedGap.badge && (
                          <span className="inline-flex h-5 items-center rounded-full bg-amber-500/12 px-2 font-medium text-[11px] text-amber-800 dark:text-amber-300">
                            {parsedGap.badge}
                          </span>
                        )}
                        {isSelected && (
                          <span className="inline-flex h-5 items-center gap-1 rounded-full bg-emerald-500/12 px-2 font-medium text-[11px] text-emerald-700 dark:text-emerald-300">
                            <Check className="size-3" />
                            Selected for hypotheses
                          </span>
                        )}
                        {opportunity && (
                          <motion.span
                            initial={live ? { opacity: 0, scale: 0.6 } : false}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ delay: live ? 0.5 : 0, type: "spring", stiffness: 500, damping: 20 }}
                            className={cn(
                              "ml-auto inline-flex h-6 items-center rounded-full px-2.5 font-medium text-xs",
                              opportunity.priority === 1
                                ? "bg-foreground text-background"
                                : "bg-muted text-muted-foreground",
                            )}
                          >
                            Priority {opportunity.priority}
                          </motion.span>
                        )}
                      </div>

                      {pair ? (
                        <div className="grid gap-2 rounded-lg bg-muted/40 p-2.5 text-xs sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
                          <div className="min-w-0">
                            <span className="block text-[10.5px] text-muted-foreground">Exposure</span>
                            <b className="font-semibold text-foreground text-sm leading-snug">{pair.exposure}</b>
                          </div>
                          <ArrowRight className="hidden size-4 shrink-0 text-amber-700 sm:block" />
                          <div className="min-w-0">
                            <span className="block text-[10.5px] text-muted-foreground">Outcome</span>
                            <b className="font-semibold text-foreground text-sm leading-snug">{pair.outcome}</b>
                          </div>
                        </div>
                      ) : (
                        <p className="font-medium text-sm leading-snug">{parsedGap.text}</p>
                      )}

                      {rationale && (
                        <div className="flex items-start gap-2 rounded-lg bg-muted/35 px-3 py-2 text-xs">
                          <AgentAvatar agent="theorist" size="sm" className="mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <span className={cn("font-semibold", AGENTS.theorist.text)}>Why this gap was selected</span>
                            <p className="mt-0.5 text-foreground/90 leading-relaxed">{rationale}</p>
                          </div>
                        </div>
                      )}

                      {adjacent.length > 0 && (
                        <div className="flex flex-col gap-1.5 border-t pt-2.5 text-xs">
                          <span className="font-medium text-[11px] text-muted-foreground">
                            Adjacent evidence in the map
                          </span>
                          <ul className="grid gap-1.5 sm:grid-cols-2">
                            {adjacent.map(({ cluster, pair: adjPair, sameExposure }) => {
                              const tone = toneOf(cluster.id);
                              return (
                                <li
                                  key={cluster.id}
                                  className="flex items-start gap-2 rounded-lg bg-muted/35 px-2.5 py-1.5"
                                >
                                  <span
                                    className={cn(
                                      "mt-0.5 inline-flex h-4.5 shrink-0 items-center rounded px-1.5 font-mono font-semibold text-[10px]",
                                      tone.badge,
                                    )}
                                  >
                                    {cluster.id}
                                  </span>
                                  <span className="min-w-0 flex-1 leading-snug">
                                    <span className="font-medium text-foreground">
                                      {sameExposure ? "Same exposure" : "Same outcome"}
                                    </span>
                                    <span className="text-muted-foreground">
                                      {" · "}
                                      {sameExposure ? adjPair.outcome : adjPair.exposure} ({cluster.card_ids.length}{" "}
                                      {cluster.card_ids.length === 1 ? "paper" : "papers"})
                                    </span>
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}

                      {gap.from && gap.from.length > 0 && (
                        <span className="flex flex-wrap items-center gap-1 text-muted-foreground text-xs">
                          from the limits of
                          {(gap.from ?? []).map((id) => (
                            <span
                              key={id}
                              className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 text-[11px]"
                            >
                              {label(id)}
                            </span>
                          ))}
                        </span>
                      )}

                      {testedBy.length > 0 && (
                        <span className="flex flex-wrap items-center gap-1 text-muted-foreground text-xs">
                          tested by
                          {testedBy.map((id) => (
                            <button
                              key={id}
                              type="button"
                              onClick={openHypotheses}
                              disabled={!openHypotheses}
                              className="inline-flex h-5 items-center rounded-md bg-emerald-500/12 px-1.5 font-mono font-semibold text-[11px] text-emerald-700 outline-none hover:bg-emerald-500/20 focus-visible:ring-2 focus-visible:ring-ring dark:text-emerald-300"
                            >
                              {id}
                            </button>
                          ))}
                        </span>
                      )}

                      {showOpportunity && opportunity && (
                        <motion.span
                          initial={live ? { opacity: 0, height: 0 } : false}
                          animate={{ opacity: 1, height: "auto" }}
                          transition={{ delay: live ? 0.7 : 0, duration: 0.35 }}
                          className="overflow-hidden"
                        >
                          <span className="flex items-start gap-1.5 rounded-md bg-emerald-500/8 px-2.5 py-2 text-xs">
                            <Target className="mt-px size-3.5 shrink-0 text-emerald-700" />
                            <span>
                              <b className="font-semibold text-emerald-800 dark:text-emerald-300">Opportunity: </b>
                              {opportunity.text}
                            </span>
                          </span>
                        </motion.span>
                      )}
                    </motion.li>
                  );
                })}
              </ul>
            </div>
            {!cards.length && !data.clusters.length && (
              <p className="mt-3 border-t pt-3 text-xs leading-relaxed text-muted-foreground">
                No knowledge cards or clusters were available to compare. Treat this ranked gap as a lead for review,
                not a literature-backed finding.
              </p>
            )}
          </Pane>
        ) : live ? (
          <FrameSlot
            title="Research gaps"
            purpose="What the cards leave open, each traced to the limitations behind it and ranked for your question."
            now={gapsNow}
            wait="After the overview"
          >
            <BoneRows rows={3} columns={2} active={gapsNow} />
          </FrameSlot>
        ) : null}
      </div>
      <AgentCursor
        agent={live ? "theorist" : null}
        container={scene}
        target={target}
        version={`${data.clusters.length}-${data.overview ? 1 : 0}-${data.gaps.length}-${data.ranking.length}`}
      />
    </div>
  );
}
