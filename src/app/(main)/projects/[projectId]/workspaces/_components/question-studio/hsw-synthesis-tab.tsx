"use client";

import { useState } from "react";

import { cn } from "cn";
import { ArrowRight, BookOpen, Check, CheckCircle2, ChevronRight, Database } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type {
  HypothesisItem,
  QuestionEvidenceResponse,
  QuestionHandoffResponse,
  QuestionLiteratureResponse,
  QuestionProgressResponse,
} from "@/lib/api/services/hsw";

import { cleanExtractedQuote, formatEvidenceSource } from "./hsw-literature-tab";

type CoverageState = "yes" | "part" | "miss" | "baseline" | "tests";

interface CoverageDimension {
  key: string;
  label: string;
  isGap: boolean;
  patterns: RegExp[];
}

interface CoverageRow {
  id: string;
  citation: string;
  subtitle: string;
  tag: string;
  kind: "literature" | "data" | "target";
  cells: CoverageState[];
  summary: string;
  method?: string | null;
  limitation?: string | null;
  meta?: string | null;
  subItems?: Array<{ title: string; body: string }>;
}

interface SupportingSourceChip {
  id: string;
  label: string;
  kind: "literature" | "data";
}

type LiteratureReport = NonNullable<QuestionLiteratureResponse["reports"]>[number];
type EvidenceEntry = NonNullable<QuestionEvidenceResponse["entries"]>[number];

const DOMAIN_DIMENSIONS: Array<{ key: string; label: string; patterns: RegExp[] }> = [
  {
    key: "predictors",
    label: "Core predictors",
    patterns: [/credit[_\s-]?score/i, /delinquen/i, /prior[_\s-]?default/i, /bureau/i, /predictor/i, /auc|gini/i],
  },
  {
    key: "interactions",
    label: "Nonlinear / DTI",
    patterns: [/debt/i, /income/i, /affordab/i, /nonlinear/i, /interaction/i, /loan[_\s-]?amount/i, /dti/i],
  },
  {
    key: "leakage",
    label: "Leakage control",
    patterns: [
      /leakage/i,
      /post-decision/i,
      /post-origination/i,
      /application-time/i,
      /pre-decision/i,
      /reject inference/i,
    ],
  },
  {
    key: "temporal",
    label: "Temporal order",
    patterns: [/temporal/i, /chronolog/i, /drift/i, /time[_\s-]?order/i, /application[_\s-]?date/i, /over time/i],
  },
  {
    key: "grouping",
    label: "Customer grouping",
    patterns: [/repeat[_\s-]?customer/i, /customer[_\s-]?group/i, /customer[_\s-]?id/i, /grouped/i, /cluster/i],
  },
];

const STOPWORDS = new Set([
  "with",
  "that",
  "this",
  "from",
  "into",
  "over",
  "than",
  "have",
  "will",
  "does",
  "their",
  "when",
  "they",
  "them",
  "were",
  "been",
  "only",
  "more",
  "less",
  "both",
  "each",
  "after",
  "before",
  "under",
  "without",
  "across",
  "between",
  "using",
  "study",
  "studies",
  "model",
  "models",
  "data",
  "loan",
  "loans",
  "retail",
  "credit",
  "approval",
]);

function classifyEvidenceKind(entry: EvidenceEntry): "literature" | "data" {
  const typeStr = (entry.type ?? "").toLowerCase();
  const srcKind =
    entry.source && typeof entry.source === "object" && typeof entry.source.kind === "string"
      ? entry.source.kind.toLowerCase()
      : "";
  if (
    typeStr.includes("lit") ||
    typeStr.includes("paper") ||
    typeStr.includes("study") ||
    srcKind.includes("study") ||
    srcKind.includes("paper") ||
    srcKind.includes("lit")
  ) {
    return "literature";
  }
  return "data";
}

function surnameOf(author: string): string {
  const parts = author.trim().split(/\s+/);
  return parts[parts.length - 1] ?? author.trim();
}

function capitalizeFirst(text: string): string {
  const s = text.trim();
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatStudyCitation(
  report: LiteratureReport | undefined,
  fullTitle: string,
  fallbackIndex: number,
): { citation: string; subtitle: string } {
  const authors = report?.authors?.filter((a) => a.trim().length > 0) ?? [];
  const year = report?.year ?? null;
  if (authors.length > 0) {
    const lead =
      authors.length === 1
        ? surnameOf(authors[0] ?? "")
        : authors.length === 2
          ? `${surnameOf(authors[0] ?? "")} & ${surnameOf(authors[1] ?? "")}`
          : `${surnameOf(authors[0] ?? "")} et al.`;
    const citation = year ? `${lead} (${year})` : lead;
    return { citation, subtitle: fullTitle };
  }
  const clean = fullTitle.trim();
  return {
    citation: clean || `Study #${fallbackIndex + 1}`,
    subtitle: year ? `Published ${year}` : "Verified study",
  };
}

function matchesAny(text: string, patterns: RegExp[]): number {
  let hits = 0;
  for (const p of patterns) {
    if (p.test(text)) hits += 1;
  }
  return hits;
}

function tokenizeKeywords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  const out = new Set<string>();
  for (const w of words) {
    out.add(w);
    if (w.includes("_")) {
      for (const part of w.split("_")) {
        if (part.length >= 4 && !STOPWORDS.has(part)) out.add(part);
      }
    }
  }
  return out;
}

function buildReportIndex(reports: LiteratureReport[]) {
  const byDoi = new Map<string, LiteratureReport>();
  const byTitle = new Map<string, LiteratureReport>();
  for (const r of reports) {
    if (r.doi?.trim()) byDoi.set(r.doi.trim().toLowerCase(), r);
    if (r.title?.trim()) byTitle.set(r.title.trim().toLowerCase(), r);
  }
  return (entry: EvidenceEntry): LiteratureReport | undefined => {
    if (entry.source && typeof entry.source === "object") {
      if (typeof entry.source.doi === "string" && entry.source.doi.trim()) {
        const hit = byDoi.get(entry.source.doi.trim().toLowerCase());
        if (hit) return hit;
      }
      if (typeof entry.source.title === "string" && entry.source.title.trim()) {
        const hit = byTitle.get(entry.source.title.trim().toLowerCase());
        if (hit) return hit;
      }
    }
    if (entry.title?.trim()) {
      return byTitle.get(entry.title.trim().toLowerCase());
    }
    return undefined;
  };
}

function matchSupportingSources(
  hypothesis: HypothesisItem,
  litEntries: EvidenceEntry[],
  dataEntries: EvidenceEntry[],
  findReport: (entry: EvidenceEntry) => LiteratureReport | undefined,
): SupportingSourceChip[] {
  const cols = Object.values(hypothesis.columns ?? {}).flat();
  const hypText = [
    hypothesis.statement,
    ...(hypothesis.reasoning ?? []),
    ...(hypothesis.grounds ?? []),
    hypothesis.refuted_if ?? "",
    hypothesis.test?.quantity ?? "",
    ...cols,
  ].join(" ");
  const hypTokens = tokenizeKeywords(hypText);

  const scoredLit = litEntries
    .map((entry, idx) => {
      const src = formatEvidenceSource(entry.source);
      const rep = findReport(entry);
      const fullTitle = rep?.title || entry.title || src.title || `Study #${idx + 1}`;
      const { citation } = formatStudyCitation(rep, fullTitle, idx);
      const entryText = `${citation} ${fullTitle} ${entry.text ?? ""} ${entry.claim ?? ""} ${entry.method ?? ""}`;
      const entryTokens = tokenizeKeywords(entryText);

      let score = 0;
      // Direct surname or year mention inside reasoning/grounds gets highest weight
      const surname = citation.split(/[\s(]/)[0]?.toLowerCase();
      if (surname && surname.length >= 3 && hypText.toLowerCase().includes(surname)) {
        score += 10;
      }
      for (const t of hypTokens) {
        if (entryTokens.has(t)) score += 1;
      }
      return { id: entry.id ?? `lit-${idx}`, label: citation, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  const chips: SupportingSourceChip[] = [];
  const topScore = scoredLit[0]?.score ?? 0;
  for (const item of scoredLit.slice(0, 2)) {
    if (item.score >= Math.max(1, Math.ceil(topScore * 0.45))) {
      chips.push({ id: item.id, label: item.label, kind: "literature" });
    }
  }

  if (dataEntries.length > 0 && cols.length > 0) {
    chips.push({
      id: "__data__",
      label: `Explore data (${dataEntries.length})`,
      kind: "data",
    });
  } else if (chips.length === 0 && litEntries.length > 0) {
    const first = litEntries[0];
    if (first) {
      const src = formatEvidenceSource(first.source);
      const rep = findReport(first);
      const fullTitle = rep?.title || first.title || src.title || "Verified study";
      chips.push({
        id: first.id ?? "lit-0",
        label: formatStudyCitation(rep, fullTitle, 0).citation,
        kind: "literature",
      });
    }
  }

  return chips;
}

function buildCoverageMatrix(
  entries: EvidenceEntry[],
  gaps: NonNullable<NonNullable<QuestionHandoffResponse["evidence"]>["gaps"]>,
  comparisons: NonNullable<NonNullable<NonNullable<QuestionHandoffResponse["evidence"]>["matrix"]>["comparisons"]>,
  reports: LiteratureReport[],
): { dimensions: CoverageDimension[]; rows: CoverageRow[] } {
  const findReport = buildReportIndex(reports);
  const litEntries = entries.filter((e) => classifyEvidenceKind(e) === "literature");
  const dataEntries = entries.filter((e) => classifyEvidenceKind(e) === "data");
  const primaryGap = gaps[0];
  const primaryCmp = comparisons[0];

  const allCorpusText = [
    ...entries.map((e) => `${e.title ?? ""} ${e.text ?? ""} ${e.claim ?? ""} ${e.method ?? ""} ${e.limitation ?? ""}`),
    ...gaps.map(
      (g) =>
        `${g.text ?? ""} ${g.scope ?? ""} ${g.justification?.known ?? ""} ${g.justification?.open_problem ?? ""} ${g.justification?.contribution ?? ""}`,
    ),
    ...comparisons.map((c) => `${c.focus ?? ""} ${c.differences ?? ""} ${c.limits ?? ""} ${c.next_step ?? ""}`),
  ].join(" ");

  const gapPressureText = [
    ...gaps.map((g) => `${g.text ?? ""} ${g.justification?.open_problem ?? ""} ${g.justification?.contribution ?? ""}`),
    ...comparisons.map((c) => `${c.limits ?? ""} ${c.next_step ?? ""}`),
  ].join(" ");

  const matchedDomain = DOMAIN_DIMENSIONS.filter((d) => matchesAny(allCorpusText, d.patterns) > 0);

  if (matchedDomain.length >= 3) {
    const dims: CoverageDimension[] = matchedDomain.slice(0, 5).map((d) => {
      const litHitCount = litEntries.filter((e) => {
        const txt = `${e.title ?? ""} ${e.text ?? ""} ${e.claim ?? ""} ${e.method ?? ""}`;
        return matchesAny(txt, d.patterns) > 0;
      }).length;
      const mentionedAsGap = matchesAny(gapPressureText, d.patterns) > 0;
      const isGap = mentionedAsGap && litEntries.length > 0 && litHitCount <= Math.floor(litEntries.length / 2);
      return { ...d, isGap };
    });

    if (primaryGap && !dims.some((d) => d.isGap) && dims.length > 0) {
      const last = dims[dims.length - 1];
      if (last) last.isGap = true;
    }

    const rows: CoverageRow[] = [];

    litEntries.forEach((e, idx) => {
      const src = formatEvidenceSource(e.source);
      const report = findReport(e);
      const fullTitle = report?.title || e.title || src.title || `Literature #${idx + 1}`;
      const { citation, subtitle } = formatStudyCitation(report, fullTitle, idx);
      const rawBody = e.text || e.claim || "";
      const cleanBody = rawBody ? cleanExtractedQuote(rawBody, fullTitle) : "";
      const txt = `${fullTitle} ${cleanBody} ${e.method ?? ""}`;
      const isVerified = e.verification === "verified" && !e.stale;

      const cells: CoverageState[] = dims.map((d) => {
        const hits = matchesAny(txt, d.patterns);
        if (d.isGap) {
          return hits >= 1 ? "part" : "miss";
        }
        if (hits >= 2) return "yes";
        if (hits === 1) return "part";
        return "miss";
      });

      rows.push({
        id: e.id ?? `lit-${idx}`,
        citation,
        subtitle,
        tag: isVerified ? "Verified study" : "Literature",
        kind: "literature",
        cells,
        summary: cleanBody || fullTitle,
        method: e.method,
        limitation: e.limitation,
        meta: src.meta,
      });
    });

    if (dataEntries.length > 0) {
      const dataText = dataEntries
        .map((e) => `${e.title ?? ""} ${e.text ?? ""} ${e.claim ?? ""} ${e.method ?? ""}`)
        .join(" ");
      const cells: CoverageState[] = dims.map((d) => {
        const hits = matchesAny(dataText, d.patterns);
        if (d.isGap) return hits > 0 ? "part" : "miss";
        if (hits >= 2) return "yes";
        return "part";
      });
      rows.push({
        id: "__data_explore__",
        citation: `Explore Data (${dataEntries.length})`,
        subtitle: "Unsealed exploration split",
        tag: "Data findings",
        kind: "data",
        cells,
        summary: "Exploratory patterns observed on the unsealed split prior to confirmatory testing.",
        subItems: dataEntries.map((e, i) => {
          const src = formatEvidenceSource(e.source);
          const heading = e.title || src.title || `Data finding #${i + 1}`;
          const rawBody = e.text || e.claim || "";
          return { title: heading, body: rawBody ? cleanExtractedQuote(rawBody, heading) : heading };
        }),
      });
    }

    if (primaryGap) {
      rows.push({
        id: "__target_study__",
        citation: "This Study",
        subtitle: `${capitalizeFirst(primaryGap.kind ?? "Context")} gap · Target contribution`,
        tag: "Closes gap",
        kind: "target",
        cells: dims.map((d) => (d.isGap ? "tests" : "baseline")),
        summary:
          primaryGap.justification?.contribution ??
          primaryGap.text ??
          "Tests the open gap under this workspace's validation constraints.",
        method: primaryCmp?.next_step ?? primaryGap.justification?.open_problem ?? null,
        limitation: primaryCmp?.limits ?? null,
      });
    }

    return { dimensions: dims, rows };
  }

  // Universal fallback for any non-credit research domain
  const fallbackDims: CoverageDimension[] = [
    { key: "verified", label: "Verified source", isGap: false, patterns: [] },
    { key: "claim", label: "Empirical claim", isGap: false, patterns: [] },
    { key: "method", label: "Method noted", isGap: false, patterns: [] },
    { key: "limits", label: "Limits noted", isGap: false, patterns: [] },
    {
      key: "gap",
      label: primaryGap?.kind ? `${primaryGap.kind} gap` : "Open gap",
      isGap: true,
      patterns: [],
    },
  ];

  const rows: CoverageRow[] = [];
  litEntries.forEach((e, idx) => {
    const src = formatEvidenceSource(e.source);
    const report = findReport(e);
    const fullTitle = report?.title || e.title || src.title || `Study #${idx + 1}`;
    const { citation, subtitle } = formatStudyCitation(report, fullTitle, idx);
    const rawBody = e.text || e.claim || "";
    const cleanBody = rawBody ? cleanExtractedQuote(rawBody, fullTitle) : "";
    const isVerified = e.verification === "verified" && !e.stale;
    rows.push({
      id: e.id ?? `lit-${idx}`,
      citation,
      subtitle,
      tag: isVerified ? "Verified study" : "Literature",
      kind: "literature",
      cells: [
        isVerified ? "yes" : "part",
        cleanBody ? "yes" : "miss",
        e.method ? "yes" : "part",
        e.limitation ? "yes" : "miss",
        "miss",
      ],
      summary: cleanBody || fullTitle,
      method: e.method,
      limitation: e.limitation,
      meta: src.meta,
    });
  });

  if (dataEntries.length > 0) {
    rows.push({
      id: "__data_explore__",
      citation: `Explore Data (${dataEntries.length})`,
      subtitle: "Unsealed exploration split",
      tag: "Data findings",
      kind: "data",
      cells: ["part", "yes", dataEntries.some((e) => e.method) ? "yes" : "part", "part", "part"],
      summary: "Exploratory patterns observed on the unsealed exploration split.",
      subItems: dataEntries.map((e, i) => {
        const src = formatEvidenceSource(e.source);
        const heading = e.title || src.title || `Data finding #${i + 1}`;
        const rawBody = e.text || e.claim || "";
        return { title: heading, body: rawBody ? cleanExtractedQuote(rawBody, heading) : heading };
      }),
    });
  }

  if (primaryGap) {
    rows.push({
      id: "__target_study__",
      citation: "This Study",
      subtitle: `${capitalizeFirst(primaryGap.kind ?? "Research")} gap · Target contribution`,
      tag: "Closes gap",
      kind: "target",
      cells: fallbackDims.map((d) => (d.isGap ? "tests" : "baseline")),
      summary: primaryGap.justification?.contribution ?? primaryGap.text ?? "Addresses the identified research gap.",
      method: primaryCmp?.next_step ?? primaryGap.justification?.open_problem ?? null,
      limitation: primaryCmp?.limits ?? null,
    });
  }

  return { dimensions: fallbackDims, rows };
}

function CoverageGlyph({ state, dimLabel }: { state: CoverageState; dimLabel: string }) {
  const labels: Record<CoverageState, string> = {
    yes: `Covered · ${dimLabel}`,
    part: `Partially addressed · ${dimLabel}`,
    miss: `Missing in prior work · ${dimLabel}`,
    baseline: `Retained baseline · ${dimLabel}`,
    tests: `Directly tested to close gap · ${dimLabel}`,
  };

  let visual: React.ReactNode;
  if (state === "yes") {
    visual = (
      <span className="inline-flex size-5 items-center justify-center rounded-full bg-teal-600 text-white shadow-2xs dark:bg-teal-500">
        <Check className="size-3 stroke-[2.75]" aria-hidden />
      </span>
    );
  } else if (state === "part") {
    visual = (
      <svg viewBox="0 0 20 20" className="size-5 text-teal-600/80 dark:text-teal-400/80" aria-hidden>
        <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M 10 2 A 8 8 0 0 0 10 18 Z" fill="currentColor" />
      </svg>
    );
  } else if (state === "miss") {
    visual = (
      <span className="inline-flex size-5 items-center justify-center rounded-full border-[1.5px] border-dashed border-amber-500/80 bg-amber-500/[0.06] dark:border-amber-400/75" />
    );
  } else if (state === "baseline") {
    visual = (
      <span className="inline-flex size-5 items-center justify-center rounded-full bg-foreground/10 text-foreground/80">
        <Check className="size-3 stroke-[2.5]" aria-hidden />
      </span>
    );
  } else {
    visual = (
      <span className="inline-flex items-center rounded-full bg-teal-600 px-2.5 py-0.5 font-mono text-[11px] font-medium text-white shadow-2xs whitespace-nowrap dark:bg-teal-500">
        Tests
      </span>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex items-center justify-center">
          {visual}
          <span className="sr-only">{labels[state]}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{labels[state]}</TooltipContent>
    </Tooltip>
  );
}

export function HswSynthesis({
  evidence,
  handoff,
  literature,
  progress,
  onOpenHypotheses,
}: {
  evidence: QuestionEvidenceResponse | undefined;
  handoff?: QuestionHandoffResponse | undefined;
  literature?: QuestionLiteratureResponse | undefined;
  progress?: QuestionProgressResponse | undefined;
  onOpenHypotheses?: () => void;
}) {
  const entries = evidence?.entries ?? [];
  const gaps = handoff?.evidence?.gaps ?? [];
  const comparisons = handoff?.evidence?.matrix?.comparisons ?? [];
  const reports = literature?.reports ?? [];
  const hypotheses: HypothesisItem[] = progress?.hypotheses ?? handoff?.hypotheses ?? [];

  const { dimensions, rows } = buildCoverageMatrix(entries, gaps, comparisons, reports);
  const defaultRowId = rows[0]?.id ?? null;
  const [selectedRowId, setSelectedRowId] = useState<string | null>(defaultRowId);

  if (!entries.length && !gaps.length) {
    return (
      <Empty>
        <EmptyTitle>No evidence to synthesize yet</EmptyTitle>
        <EmptyDescription>Start a review in Literature to extract sources and identify gaps.</EmptyDescription>
      </Empty>
    );
  }

  const findReport = buildReportIndex(reports);
  const litEntries = entries.filter((e) => classifyEvidenceKind(e) === "literature");
  const dataEntries = entries.filter((e) => classifyEvidenceKind(e) === "data");
  const primaryGap = gaps[0];
  const primaryCmp = comparisons[0];
  const relLabel = primaryCmp?.relationship ? primaryCmp.relationship.replaceAll("_", " ") : null;
  const gapKindLabel = primaryGap?.kind ? `${primaryGap.kind} gap` : "Research gap";
  const selectedRow = rows.find((r) => r.id === selectedRowId) ?? rows[0] ?? null;

  // Map each source row id to the hypothesis tags (H1, H2, ...) it grounds
  const supportedHypTagsByRow = new Map<string, string[]>();
  hypotheses.forEach((h, idx) => {
    const tag = `H${idx + 1}`;
    const chips = matchSupportingSources(h, litEntries, dataEntries, findReport);
    for (const chip of chips) {
      const targetRowId = chip.kind === "data" ? "__data_explore__" : chip.id;
      const list = supportedHypTagsByRow.get(targetRowId) ?? [];
      if (!list.includes(tag)) list.push(tag);
      supportedHypTagsByRow.set(targetRowId, list);
    }
  });
  if (hypotheses.length > 0) {
    supportedHypTagsByRow.set(
      "__target_study__",
      hypotheses.map((_, idx) => `H${idx + 1}`),
    );
  }
  const selectedSupportedHyps = selectedRow ? (supportedHypTagsByRow.get(selectedRow.id) ?? []) : [];

  return (
    <TooltipProvider delayDuration={180}>
      <article className="@container flex w-full min-w-0 flex-col gap-7">
        {/* ================================================================
            SECTION 1 · EXECUTIVE VERDICT ("Why prior work isn't enough")
           ================================================================ */}
        {(primaryGap || primaryCmp) && (
          <section
            aria-label="Synthesis verdict"
            className="flex flex-col gap-5 rounded-2xl border border-border/80 bg-card p-6 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/12 px-2.5 py-0.5 font-mono text-xs font-semibold text-amber-800 capitalize dark:text-amber-300">
                  <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                  {gapKindLabel}
                </span>
                {relLabel && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/12 px-2.5 py-0.5 font-mono text-xs font-medium text-teal-800 capitalize dark:text-teal-300">
                    <CheckCircle2 className="size-3.5" aria-hidden />
                    Sources in {relLabel}
                  </span>
                )}
              </div>
              {primaryGap?.scope && <span className="font-mono text-xs text-muted-foreground">{primaryGap.scope}</span>}
            </div>

            <div className="flex flex-col gap-2">
              <h2 className="font-heading text-lg font-semibold text-foreground leading-snug tracking-tight">
                {primaryGap?.text ?? primaryCmp?.focus ?? "Synthesized evidence gap"}
              </h2>
              {primaryCmp?.differences && (
                <p className="text-sm text-muted-foreground leading-relaxed">{primaryCmp.differences}</p>
              )}
            </div>

            {/* 3 crisp decision columns: Known | Why we must test | What this study proves */}
            {primaryGap?.justification && (
              <div className="grid grid-cols-1 gap-3 border-t border-border/70 pt-4 @2xl:grid-cols-3">
                {primaryGap.justification.known && (
                  <div className="flex flex-col gap-1.5 rounded-xl bg-muted/35 p-4">
                    <span className="flex items-center gap-2 font-mono text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                      <span className="size-1.5 rounded-full bg-muted-foreground/60" aria-hidden />
                      What prior work proved
                    </span>
                    <p className="text-sm text-foreground/90 leading-relaxed">{primaryGap.justification.known}</p>
                  </div>
                )}
                {primaryGap.justification.open_problem && (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-amber-600/20 bg-amber-500/[0.045] p-4 dark:border-amber-400/20">
                    <span className="flex items-center gap-2 font-mono text-[11px] font-semibold text-amber-800 uppercase tracking-wider dark:text-amber-300">
                      <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                      Why it can&apos;t be reused as-is
                    </span>
                    <p className="text-sm text-foreground leading-relaxed">{primaryGap.justification.open_problem}</p>
                  </div>
                )}
                {primaryGap.justification.contribution && (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-teal-600/20 bg-teal-500/[0.045] p-4 dark:border-teal-400/20">
                    <span className="flex items-center gap-2 font-mono text-[11px] font-semibold text-teal-800 uppercase tracking-wider dark:text-teal-300">
                      <span className="size-1.5 rounded-full bg-teal-600 dark:bg-teal-400" aria-hidden />
                      What this study will prove
                    </span>
                    <p className="text-sm text-foreground/90 leading-relaxed">
                      {primaryGap.justification.contribution}
                    </p>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* ================================================================
            SECTION 2 · SYNTHESIS → HYPOTHESES TRACEABILITY (Actionable Value)
           ================================================================ */}
        <section aria-label="How synthesis shaped the hypotheses" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-heading text-base font-semibold text-foreground tracking-tight">
                How this synthesis shaped your hypotheses
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Every testable claim in Step 5 traces directly back to the studies, data signals, and gaps verified
                here.
              </p>
            </div>
            {onOpenHypotheses && hypotheses.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenHypotheses}
                className="whitespace-nowrap"
              >
                Inspect all in Step 5
                <ArrowRight className="size-3.5" aria-hidden />
              </Button>
            )}
          </div>

          {hypotheses.length > 0 ? (
            <div className="flex flex-col gap-3">
              {hypotheses.map((h, idx) => {
                const sources = matchSupportingSources(h, litEntries, dataEntries, findReport);
                const featureCols = Array.from(new Set(Object.values(h.columns ?? {}).flat())).slice(0, 5);
                const rationale = h.reasoning?.[0] ?? h.grounds?.[0] ?? null;

                return (
                  <div
                    key={h.id}
                    className="grid grid-cols-1 items-center gap-3 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs @2xl:grid-cols-[minmax(0,0.92fr)_1.5rem_minmax(0,1.25fr)] @2xl:gap-4 @2xl:p-5"
                  >
                    {/* Left: Grounding Evidence & Signals */}
                    <div className="flex flex-col gap-2.5">
                      <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                        Grounded in
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {sources.map((src) => (
                          <span
                            key={src.id}
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap",
                              src.kind === "literature"
                                ? "bg-teal-500/12 text-teal-800 dark:text-teal-300"
                                : "bg-sky-500/12 text-sky-800 dark:text-sky-300",
                            )}
                          >
                            {src.kind === "literature" ? (
                              <BookOpen className="size-3" aria-hidden />
                            ) : (
                              <Database className="size-3" aria-hidden />
                            )}
                            {src.label}
                          </span>
                        ))}
                      </div>

                      {rationale && <p className="text-[13.5px] text-muted-foreground leading-relaxed">{rationale}</p>}

                      {featureCols.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {featureCols.map((col) => (
                            <code
                              key={col}
                              className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/80"
                            >
                              {col}
                            </code>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Arrow Bridge */}
                    <div aria-hidden className="hidden items-center justify-center text-muted-foreground/60 @2xl:flex">
                      <ArrowRight className="size-4" />
                    </div>

                    {/* Right: Resulting Hypothesis */}
                    <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/25 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-foreground px-2 py-0.5 font-mono text-xs font-semibold text-background">
                            H{idx + 1}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground capitalize">
                            {h.rival ? "Rival check" : `${h.form} claim`}
                          </span>
                        </div>
                        {h.sesoi && typeof h.sesoi.value === "number" && (
                          <span className="rounded-full bg-background px-2 py-0.5 font-mono text-[11px] text-foreground ring-1 ring-border/80 tabular-nums whitespace-nowrap">
                            Bar: {h.sesoi.value} {h.sesoi.metric ?? ""}
                          </span>
                        )}
                      </div>

                      <p className="font-heading text-[15px] font-semibold text-foreground leading-snug">
                        {h.statement}
                      </p>

                      {h.refuted_if && (
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          <span className="font-medium text-rose-700 dark:text-rose-300">Falsified if:</span>{" "}
                          {h.refuted_if}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-border bg-muted/20 px-5 py-4">
              <div className="min-w-0 flex-1">
                <div className="font-medium text-sm text-foreground">Ready to turn this gap into testable claims</div>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {primaryCmp?.next_step ??
                    "Move to Step 5 to formalize falsifiable hypotheses grounded in these verified sources."}
                </p>
              </div>
              {onOpenHypotheses && (
                <Button type="button" size="sm" onClick={onOpenHypotheses} className="whitespace-nowrap">
                  Form hypotheses
                  <ArrowRight className="size-3.5" aria-hidden />
                </Button>
              )}
            </div>
          )}
        </section>

        {/* ================================================================
            SECTION 3 · EVIDENCE COVERAGE MATRIX (Source Audit Table)
           ================================================================ */}
        {rows.length > 0 && (
          <section aria-label="Evidence coverage matrix" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-heading text-base font-semibold text-foreground tracking-tight">
                  Source coverage audit
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Compare what each verified study established against the open constraints — click any row for quotes
                  &amp; limits.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex size-3.5 items-center justify-center rounded-full bg-teal-600 text-white dark:bg-teal-500">
                    <Check className="size-2.5 stroke-[3]" aria-hidden />
                  </span>
                  Covered
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <svg viewBox="0 0 16 16" className="size-3.5 text-teal-600/80 dark:text-teal-400/80" aria-hidden>
                    <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <path d="M 8 1.5 A 6.5 6.5 0 0 0 8 14.5 Z" fill="currentColor" />
                  </svg>
                  Partial
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block size-3.5 rounded-full border-[1.5px] border-dashed border-amber-500/80 bg-amber-500/[0.08]" />
                  Missing
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="rounded-full bg-teal-600 px-1.5 py-px font-mono text-[9.5px] font-medium text-white dark:bg-teal-500">
                    Tests
                  </span>
                  Closes gap
                </span>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card shadow-2xs">
              <div className="min-w-[640px]">
                {/* Header */}
                <div
                  className="grid items-end border-b border-border/80 bg-muted/30"
                  style={{
                    gridTemplateColumns: `minmax(14.5rem, 1.55fr) repeat(${dimensions.length}, minmax(6.5rem, 1fr))`,
                  }}
                >
                  <div className="px-5 py-3 font-mono text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                    Source
                  </div>
                  {dimensions.map((d) => (
                    <div
                      key={d.key}
                      className={cn(
                        "flex flex-col items-center justify-end gap-1 px-2.5 py-3 text-center",
                        d.isGap && "bg-amber-500/[0.045]",
                      )}
                    >
                      {d.isGap && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-px font-mono text-[9.5px] font-semibold text-amber-800 uppercase tracking-wider dark:text-amber-300">
                          Gap
                        </span>
                      )}
                      <span
                        className={cn(
                          "font-mono text-[11px] font-medium leading-tight",
                          d.isGap ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {d.label}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Rows */}
                <div className="divide-y divide-border/60">
                  {rows.map((row) => {
                    const selected = selectedRow?.id === row.id;
                    const isTarget = row.kind === "target";
                    return (
                      <button
                        key={row.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedRowId(row.id)}
                        style={{
                          gridTemplateColumns: `minmax(14.5rem, 1.55fr) repeat(${dimensions.length}, minmax(6.5rem, 1fr))`,
                        }}
                        className={cn(
                          "grid w-full cursor-pointer items-center text-left transition-colors",
                          isTarget
                            ? "border-t border-border bg-muted/30 hover:bg-muted/50"
                            : selected
                              ? "bg-muted/45"
                              : "bg-card hover:bg-muted/25",
                          selected && isTarget && "bg-muted/55",
                        )}
                      >
                        <div
                          className={cn(
                            "flex min-w-0 items-center justify-between gap-2 py-3.5 pr-3 pl-5",
                            selected
                              ? isTarget
                                ? "border-l-2 border-l-teal-600 pl-[18px] dark:border-l-teal-400"
                                : "border-l-2 border-l-foreground pl-[18px]"
                              : isTarget
                                ? "border-l-2 border-l-teal-600/45 pl-[18px] dark:border-l-teal-400/45"
                                : "",
                          )}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-heading text-sm font-semibold text-foreground">
                              {row.citation}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">{row.subtitle}</p>
                          </div>
                          <ChevronRight
                            aria-hidden
                            className={cn(
                              "size-3.5 shrink-0 transition-all",
                              selected ? "translate-x-0 text-foreground opacity-100" : "-translate-x-1 opacity-0",
                            )}
                          />
                        </div>

                        {row.cells.map((state, cIdx) => {
                          const dim = dimensions[cIdx];
                          return (
                            <div
                              key={dim?.key ?? cIdx}
                              className={cn(
                                "flex h-full items-center justify-center px-2 py-3.5",
                                dim?.isGap && "bg-amber-500/[0.035]",
                              )}
                            >
                              <CoverageGlyph state={state} dimLabel={dim?.label ?? "Dimension"} />
                            </div>
                          );
                        })}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Integrated Footer Inspector */}
              {selectedRow && (
                <div className="border-t border-border/80 bg-muted/20 px-5 py-4">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={selectedRow.id}
                      initial={{ opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.14 }}
                      className="flex flex-col gap-2.5"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-heading text-[15px] font-semibold text-foreground">
                            {selectedRow.citation}
                            {selectedRow.kind === "literature" && (
                              <span className="ml-2 font-sans text-xs font-normal text-muted-foreground">
                                {selectedRow.subtitle}
                              </span>
                            )}
                          </h3>
                          {selectedRow.meta && (
                            <div className="mt-0.5 font-mono text-xs text-muted-foreground">{selectedRow.meta}</div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {selectedSupportedHyps.length > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/12 px-2.5 py-0.5 font-mono text-[11px] font-medium text-teal-800 whitespace-nowrap dark:text-teal-300">
                              Supports {selectedSupportedHyps.join(", ")}
                            </span>
                          )}
                          <span className="rounded-full bg-background px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground ring-1 ring-border/80 whitespace-nowrap">
                            {selectedRow.tag}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm text-foreground/90 leading-relaxed">{selectedRow.summary}</p>

                      {selectedRow.subItems && selectedRow.subItems.length > 0 && (
                        <ul className="mt-1 grid gap-2 @xl:grid-cols-2">
                          {selectedRow.subItems.map((sub, i) => (
                            <li
                              key={`${sub.title}-${i}`}
                              className="rounded-lg border border-border/70 bg-card px-3.5 py-2.5 text-sm"
                            >
                              <div className="font-medium text-foreground">{sub.title}</div>
                              {sub.body !== sub.title && (
                                <p className="mt-0.5 text-[13px] text-muted-foreground leading-relaxed">{sub.body}</p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}

                      {(selectedRow.method || selectedRow.limitation) && (
                        <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5 text-[13.5px] text-muted-foreground leading-relaxed">
                          {selectedRow.method && (
                            <p>
                              <span className="font-medium text-foreground/85">
                                {selectedRow.kind === "target" ? "Next step:" : "Method:"}
                              </span>{" "}
                              {selectedRow.method}
                            </p>
                          )}
                          {selectedRow.limitation && (
                            <p>
                              <span className="font-medium text-foreground/85">
                                {selectedRow.kind === "target" ? "Scope limits:" : "Limitation:"}
                              </span>{" "}
                              {selectedRow.limitation}
                            </p>
                          )}
                        </div>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
              )}
            </div>
          </section>
        )}
      </article>
    </TooltipProvider>
  );
}
