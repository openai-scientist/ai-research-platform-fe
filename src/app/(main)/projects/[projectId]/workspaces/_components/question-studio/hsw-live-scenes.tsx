"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  Check,
  Database,
  FileSearch,
  FileText,
  FolderLock,
  GitFork,
  Lightbulb,
  Search,
  ShieldCheck,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import type { LiveAgentChoreography } from "../data-studio/sheet/live-agent-choreography";
import type { BlueprintSlot, HswLiveFeedData } from "./hsw-live-effects";

export type VisualSceneKind =
  | "auto"
  | "page_scan"
  | "decision_fork"
  | "ethics_shield"
  | "question_forge"
  | "literature_scanner"
  | "synthesis_matrix"
  | "hypothesis_anatomy"
  | "critic_lens"
  | "handoff_dossier";

interface ParsedPageMeta {
  badge: string;
  docTitle: string;
  subtitle: string;
  isDataCard: boolean;
}

function parseDocumentMeta(action: string, detail?: string | null): ParsedPageMeta {
  const combined = `${action} ${detail ?? ""}`.trim();
  const pageMatch = combined.match(/page\s*(\d+)/i);
  const recMatch = combined.match(/record[:#\s]*(\d+)/i);

  if (pageMatch) {
    return {
      badge: `PAGE ${pageMatch[1]}`,
      docTitle: recMatch ? `Record #${recMatch[1]}` : `Context Page ${pageMatch[1]}`,
      subtitle: "Inspecting study record & metadata",
      isDataCard: false,
    };
  }
  if (/data\s*card|read_input|pinned/i.test(combined)) {
    return {
      badge: "DATA CARD",
      docTitle: "Pinned Dataset Handoff",
      subtitle: "Inspecting schema roles, split & readiness",
      isDataCard: true,
    };
  }
  if (/domain\s*guide|skill|guide/i.test(combined)) {
    return {
      badge: "GUIDE",
      docTitle: detail?.trim() || "Domain Method Guide",
      subtitle: "Applying methodological standards",
      isDataCard: false,
    };
  }
  if (/context\s*index|index/i.test(combined)) {
    return {
      badge: "INDEX",
      docTitle: "Workspace Context Index",
      subtitle: "Locating study documents & links",
      isDataCard: false,
    };
  }
  return {
    badge: "DOCUMENT",
    docTitle: action || "Study Document",
    subtitle: detail?.trim() || "Extracting key evidence",
    isDataCard: false,
  };
}

function resolveVisualScene(
  hint: VisualSceneKind,
  choreography: LiveAgentChoreography,
): Exclude<VisualSceneKind, "auto"> {
  const combined = `${choreography.action} ${choreography.detail ?? ""}`;

  if (
    /read(?:ing)?\s+(?:page|record|object|the\s+context|pinned|data\s*card)|loaded\s+\d+\s+domain\s+guide/i.test(
      combined,
    )
  ) {
    return "page_scan";
  }

  if (choreography.actor === "critic" && /check|conclude|critique|audit|objection|verify/i.test(combined)) {
    return "critic_lens";
  }

  if (hint !== "auto") return hint;
  return "page_scan";
}

/**
 * GPU-composited vertical scanner sweep (`transform: translateY` only, zero layout reflow).
 * Centered symmetric glow around the 1px hairline so both downward and upward passes glide cleanly.
 */
function SmoothVerticalScan({ duration = 3.2 }: { duration?: number }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <motion.div
        className="absolute inset-0 flex items-center will-change-transform"
        initial={{ y: "-38%" }}
        animate={{ y: ["-38%", "38%", "-38%"] }}
        transition={{ duration, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
      >
        <div className="relative flex w-full items-center">
          <div className="h-7 w-full bg-gradient-to-b from-transparent via-foreground/[0.07] to-transparent" />
          <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-foreground/55" />
        </div>
      </motion.div>
    </div>
  );
}

/**
 * GPU-composited horizontal scanner sweep (`transform: translateX` only).
 */
function SmoothHorizontalScan({ duration = 3.2 }: { duration?: number }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <motion.div
        className="absolute inset-0 flex justify-center will-change-transform"
        initial={{ x: "-38%" }}
        animate={{ x: ["-38%", "38%", "-38%"] }}
        transition={{ duration, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
      >
        <div className="relative flex h-full justify-center">
          <div className="h-full w-7 bg-gradient-to-r from-transparent via-foreground/[0.07] to-transparent" />
          <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-foreground/55" />
        </div>
      </motion.div>
    </div>
  );
}

/**
 * Scene A: Archival A4 Document Sheet with a restrained hairline scanner sweep + extracted findings.
 * Palette: crisp monochrome paper & ink, hairline rules, restrained teal check on recorded facts.
 */
function A4PageScanVisual({
  choreography,
  slots,
  liveFeed,
  reducedMotion,
}: {
  choreography: LiveAgentChoreography;
  slots: readonly BlueprintSlot[];
  liveFeed?: HswLiveFeedData | null;
  reducedMotion: boolean;
}) {
  const isCritic = choreography.actor === "critic";
  const meta = parseDocumentMeta(choreography.action, choreography.detail);
  const extracted = slots.filter((s) => Boolean(s.value?.trim()));
  const recentConfirmed = (liveFeed?.confirmedFacts ?? []).slice(-2);

  return (
    <div className="grid items-start gap-5 @md:grid-cols-[9.5rem_minmax(0,1fr)]">
      {/* Archival A4 Portrait Sheet */}
      <div className="relative mx-auto w-[9.5rem] shrink-0 select-none @md:mx-0">
        <div
          aria-hidden
          className="absolute inset-0 translate-x-1 translate-y-1 rounded-lg border border-border/50 bg-muted/45"
        />
        <div className="relative aspect-[210/265] w-full overflow-hidden rounded-lg border border-border bg-background p-3 shadow-2xs">
          {/* Clean SVG folded corner */}
          <svg aria-hidden viewBox="0 0 18 18" className="pointer-events-none absolute top-0 right-0 size-4.5">
            <polygon points="0,0 18,0 18,18" className="fill-card" />
            <polygon points="0,0 18,18 0,18" className="fill-muted/85" />
            <polyline points="0,0 0,18 18,18" fill="none" className="stroke-border" strokeWidth="1.2" />
          </svg>

          {/* Monochrome Document Header */}
          <div className="flex items-center gap-1.5 pr-4">
            {meta.isDataCard ? (
              <Database className="size-3 shrink-0 text-muted-foreground" aria-hidden />
            ) : (
              <FileText className="size-3 shrink-0 text-muted-foreground" aria-hidden />
            )}
            <span className="truncate rounded-xs border border-border/80 bg-muted/70 px-1.5 py-px font-mono text-[8px] font-medium text-foreground/80 uppercase tracking-widest">
              {meta.badge}
            </span>
          </div>

          <p className="mt-1.5 truncate font-mono text-[9.5px] font-medium text-foreground">{meta.docTitle}</p>
          <div className="mt-1.5 h-px w-full bg-border" />

          {/* Editorial monochrome ink lines + figure table box */}
          <div className="mt-2.5 flex flex-col gap-2" aria-hidden>
            <div className="flex flex-col gap-1">
              <div className="h-[5px] w-11/12 rounded-xs bg-foreground/20" />
              <div className="h-[5px] w-4/5 rounded-xs bg-foreground/12" />
              <div className="h-[5px] w-9/12 rounded-xs bg-foreground/10" />
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-xs border border-border/70 bg-muted/35 p-1.5">
              <div className="h-1.5 rounded-xs bg-foreground/22" />
              <div className="h-1.5 rounded-xs bg-foreground/10" />
              <div className="h-1.5 rounded-xs bg-foreground/12" />
              <div className="h-1.5 rounded-xs bg-foreground/15" />
            </div>

            <div className="flex flex-col gap-1">
              <div className="h-[5px] w-full rounded-xs bg-foreground/12" />
              <div className="h-[5px] w-10/12 rounded-xs bg-foreground/18" />
              <div className="h-[5px] w-3/5 rounded-xs bg-foreground/10" />
            </div>
          </div>

          {!reducedMotion && <SmoothVerticalScan duration={3.2} />}
        </div>
      </div>

      {/* Right: Structured Extraction Notes */}
      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex flex-col gap-0.5">
          <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-widest">
            {isCritic ? "Independent review · Reading source" : "Reading source document"}
          </span>
          <p className="font-heading text-sm font-semibold text-foreground tracking-tight">{choreography.action}</p>
          <p className="text-xs text-muted-foreground">{meta.subtitle}</p>
        </div>

        <div className="grid gap-2 @lg:grid-cols-2">
          {(extracted.length > 0 ? extracted : slots.slice(0, 4)).map((slot) => {
            const hasVal = Boolean(slot.value?.trim());
            return (
              <div
                key={slot.id}
                className={cn(
                  "flex min-w-0 items-start gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                  hasVal ? "border-border bg-card" : "border-dashed border-border/75 bg-muted/20",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full border",
                    hasVal
                      ? "border-teal-700/40 bg-teal-600/10 text-teal-800 dark:border-teal-400/40 dark:text-teal-300"
                      : "border-border bg-background",
                  )}
                >
                  {hasVal && <Check className="size-2.5 stroke-[2.5]" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[9.5px] font-medium text-muted-foreground uppercase tracking-wider">
                    {slot.label}
                  </div>
                  <p
                    className={cn(
                      "truncate text-[11.5px]",
                      hasVal ? "font-medium text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {hasVal ? slot.value : slot.hint}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {recentConfirmed.length > 0 && extracted.length === 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-mono text-[9.5px] text-muted-foreground uppercase tracking-wider">Grounded in:</span>
            {recentConfirmed.map((fact) => (
              <span
                key={fact.id}
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/80 bg-muted/40 px-2 py-0.5 text-foreground/85"
              >
                <Check className="size-2.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
                <span className="truncate">{fact.answer}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Scene B: Editorial Branching Decision Fork Blueprint (monochrome ink + hairline dashed flow).
 */
function DecisionForkBlueprintVisual({
  choreography,
  slots,
  reducedMotion,
}: {
  choreography: LiveAgentChoreography;
  slots: readonly BlueprintSlot[];
  reducedMotion: boolean;
}) {
  const useSlot = slots.find((s) => s.id === "use") ?? slots[0];
  const aSlot = slots.find((s) => s.id === "if_a") ?? slots[1];
  const bSlot = slots.find((s) => s.id === "if_b") ?? slots[2];

  return (
    <div className="grid items-center gap-3 @xl:grid-cols-[minmax(0,1fr)_3.25rem_minmax(0,1.25fr)]">
      <div
        className={cn(
          "flex flex-col gap-1.5 rounded-lg border p-3.5 text-xs",
          useSlot?.value ? "border-border bg-background" : "border-dashed border-border bg-muted/20",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
            <GitFork className="size-3 text-foreground/70" aria-hidden />
            Decision informed
          </span>
          {!useSlot?.value && <span className="font-mono text-[10px] text-muted-foreground">Drafting…</span>}
        </div>
        <p className={cn("leading-relaxed", useSlot?.value ? "font-medium text-foreground" : "text-muted-foreground")}>
          {useSlot?.value ?? choreography.action}
        </p>
      </div>

      <svg aria-hidden viewBox="0 0 52 116" className="hidden h-28 w-full overflow-visible @xl:block" fill="none">
        <path d="M 0 58 C 24 58, 24 24, 48 24" className="stroke-foreground/55" strokeWidth="1.5" strokeDasharray="4 4">
          {!reducedMotion && (
            <animate attributeName="stroke-dashoffset" from="0" to="-16" dur="1.6s" repeatCount="indefinite" />
          )}
        </path>
        <path d="M 0 58 C 24 58, 24 92, 48 92" className="stroke-foreground/35" strokeWidth="1.5" strokeDasharray="4 4">
          {!reducedMotion && (
            <animate attributeName="stroke-dashoffset" from="0" to="-16" dur="1.6s" repeatCount="indefinite" />
          )}
        </path>
        <circle cx="48" cy="24" r="3" className="fill-foreground/70" />
        <circle cx="48" cy="92" r="3" className="fill-foreground/45" />
      </svg>

      <div className="flex flex-col gap-2">
        <div
          className={cn(
            "rounded-lg border p-3 text-xs",
            aSlot?.value ? "border-border bg-background" : "border-dashed border-border/80 bg-muted/20",
          )}
        >
          <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-medium text-foreground/80 uppercase tracking-wider">
            <span>If supported → Action A</span>
            {aSlot?.value && <Check className="size-3 text-teal-700 dark:text-teal-400" aria-hidden />}
          </div>
          <p className="mt-1 text-[11.5px] text-muted-foreground">
            {aSlot?.value ?? "Concrete action if evidence supports the hypothesis…"}
          </p>
        </div>

        <div
          className={cn(
            "rounded-lg border p-3 text-xs",
            bSlot?.value ? "border-border bg-background" : "border-dashed border-border/80 bg-muted/20",
          )}
        >
          <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-medium text-foreground/80 uppercase tracking-wider">
            <span>If refuted → Action B</span>
            {bSlot?.value && <Check className="size-3 text-teal-700 dark:text-teal-400" aria-hidden />}
          </div>
          <p className="mt-1 text-[11.5px] text-muted-foreground">
            {bSlot?.value ?? "Fallback action if evidence refutes it…"}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Scene C: Monochrome Compliance Shield Blueprint scanning Ethics & Privacy guardrails.
 */
function EthicsShieldVisual({
  choreography,
  slots,
  reducedMotion,
}: {
  choreography: LiveAgentChoreography;
  slots: readonly BlueprintSlot[];
  reducedMotion: boolean;
}) {
  return (
    <div className="grid items-center gap-4 @md:grid-cols-[8rem_minmax(0,1fr)]">
      <div className="relative mx-auto flex size-28 flex-col items-center justify-center overflow-hidden rounded-xl border border-border bg-background shadow-2xs">
        <ShieldCheck className="size-9 text-foreground/70" strokeWidth={1.4} aria-hidden />
        <span className="mt-1.5 font-mono text-[9px] font-medium text-muted-foreground uppercase tracking-widest">
          Ethics Audit
        </span>
        {!reducedMotion && <SmoothVerticalScan duration={2.8} />}
      </div>

      <div className="flex flex-col gap-2">
        <p className="font-medium text-xs text-foreground">{choreography.action}</p>
        <div className="grid gap-1.5 @lg:grid-cols-2">
          {slots.map((slot) => {
            const done = Boolean(slot.value?.trim());
            return (
              <div
                key={slot.id}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs",
                  done ? "border-border bg-background" : "border-dashed border-border/80 bg-muted/20",
                )}
              >
                <span
                  className={cn(
                    "grid size-3.5 shrink-0 place-items-center rounded-full border",
                    done
                      ? "border-teal-700/40 bg-teal-600/10 text-teal-800 dark:border-teal-400/40 dark:text-teal-300"
                      : "border-border bg-background",
                  )}
                >
                  {done && <Check className="size-2.5 stroke-[2.5]" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-[11.5px] text-foreground">{slot.label}</div>
                  <div className="truncate text-[10.5px] text-muted-foreground">{slot.value ?? slot.hint}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Scene D: Question Forge Blueprint (Data signals flowing into a structured Question card).
 */
function QuestionForgeVisual({
  choreography,
  slots,
  reducedMotion,
}: {
  choreography: LiveAgentChoreography;
  slots: readonly BlueprintSlot[];
  reducedMotion: boolean;
}) {
  const signalSlot = slots[0];
  const cols = choreography.focusedColumns.length > 0 ? choreography.focusedColumns : ["outcome", "predictors", "unit"];

  return (
    <div className="grid items-center gap-3 @lg:grid-cols-[10rem_2.5rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-background p-3">
        <span className="font-mono text-[9.5px] font-medium text-muted-foreground uppercase tracking-widest">
          Data signals
        </span>
        {cols.map((c) => (
          <span
            key={c}
            className="truncate rounded border border-border/80 bg-muted/40 px-2 py-0.5 font-mono text-[10.5px] text-foreground/85"
          >
            {c}
          </span>
        ))}
        {signalSlot?.value && (
          <span className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">{signalSlot.value}</span>
        )}
      </div>

      <svg aria-hidden viewBox="0 0 40 60" className="hidden h-14 w-full overflow-visible @lg:block" fill="none">
        <path d="M 0 30 L 34 30" className="stroke-foreground/50" strokeWidth="1.5" strokeDasharray="4 4">
          {!reducedMotion && (
            <animate attributeName="stroke-dashoffset" from="0" to="-16" dur="1.3s" repeatCount="indefinite" />
          )}
        </path>
        <path d="M 30 26 L 37 30 L 30 34 Z" className="fill-foreground/60" />
      </svg>

      <div className="rounded-lg border border-dashed border-border bg-background p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[9.5px] font-medium text-muted-foreground uppercase tracking-widest">
            Drafting candidate questions
          </span>
          <Lightbulb className="size-3.5 text-muted-foreground" aria-hidden />
        </div>
        <p className="mt-1.5 font-medium text-xs text-foreground">{choreography.action}</p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {slots.slice(1).map((s) => (
            <span
              key={s.id}
              className="rounded-md border border-border/80 bg-muted/35 px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
            >
              {s.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Scene E: Literature Search & Screening Blueprint
 * (Academic Indexes -> Stacked A4 Paper under GPU hairline scan -> Search & Screening pipeline).
 */
function LiteratureScannerVisual({
  choreography,
  slots,
  reducedMotion,
}: {
  choreography: LiveAgentChoreography;
  slots: readonly BlueprintSlot[];
  reducedMotion: boolean;
}) {
  const isSearching = choreography.activeStageId === "search" || /search|query|literature/i.test(choreography.action);
  const badgeLabel = isSearching ? "SEARCHING" : "SCREENING";

  return (
    <div className="grid items-start gap-4 @lg:grid-cols-[minmax(0,0.9fr)_8.5rem_minmax(0,1.25fr)]">
      {/* Left: Academic Indexes & Active Query */}
      <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-background p-3">
        <div className="flex items-center justify-between gap-2 font-mono text-[9.5px] font-medium text-muted-foreground uppercase tracking-widest">
          <span className="inline-flex items-center gap-1.5">
            <Search className="size-3 text-muted-foreground" aria-hidden />
            Academic indexes
          </span>
          <span className="text-[9px] text-foreground/70">Live</span>
        </div>

        <div className="flex flex-col gap-1.5">
          {[
            { name: "OpenAlex", scope: "Works & citations" },
            { name: "Semantic Scholar", scope: "Abstracts & TLDR" },
            { name: "arXiv / PubMed", scope: "Preprints & trials" },
          ].map((db, idx) => (
            <div
              key={db.name}
              className="flex items-center justify-between gap-2 rounded-md border border-border/75 bg-muted/25 px-2.5 py-1.5 text-[11px]"
            >
              <div className="min-w-0">
                <div className="truncate font-medium text-foreground/90">{db.name}</div>
                <div className="truncate font-mono text-[9.5px] text-muted-foreground">{db.scope}</div>
              </div>
              {reducedMotion ? (
                <span className="size-1.5 shrink-0 rounded-full bg-foreground/50" aria-hidden />
              ) : (
                <motion.span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400"
                  animate={{ opacity: [0.25, 1, 0.25] }}
                  transition={{
                    duration: 1.8,
                    delay: idx * 0.4,
                    repeat: Number.POSITIVE_INFINITY,
                    ease: "easeInOut",
                  }}
                />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Center: Stacked A4 Manuscript Blueprint under GPU hairline scan */}
      <div className="relative mx-auto w-[8.5rem] shrink-0 select-none">
        <div
          aria-hidden
          className="absolute inset-0 translate-x-1.5 translate-y-1.5 rounded-lg border border-border/45 bg-muted/35"
        />
        <div
          aria-hidden
          className="absolute inset-0 translate-x-0.75 translate-y-0.75 rounded-lg border border-border/65 bg-muted/55"
        />
        <div className="relative aspect-[210/265] w-full overflow-hidden rounded-lg border border-border bg-background p-2.5 shadow-2xs">
          <svg aria-hidden viewBox="0 0 16 16" className="pointer-events-none absolute top-0 right-0 size-4">
            <polygon points="0,0 16,0 16,16" className="fill-card" />
            <polygon points="0,0 16,16 0,16" className="fill-muted/85" />
            <polyline points="0,0 0,16 16,16" fill="none" className="stroke-border" strokeWidth="1.2" />
          </svg>

          <span className="inline-block rounded-xs border border-border/80 bg-muted/70 px-1.5 py-px font-mono text-[7.5px] font-medium text-foreground/80 uppercase tracking-widest">
            {badgeLabel}
          </span>

          {/* Manuscript title + abstract + citation schematic */}
          <div className="mt-2 flex flex-col gap-2" aria-hidden>
            <div className="flex flex-col gap-1">
              <div className="h-[5px] w-11/12 rounded-xs bg-foreground/25" />
              <div className="h-[5px] w-2/3 rounded-xs bg-foreground/15" />
            </div>
            <div className="h-px w-full bg-border/80" />
            <div className="flex flex-col gap-1">
              <div className="h-[4px] w-full rounded-xs bg-foreground/12" />
              <div className="h-[4px] w-11/12 rounded-xs bg-foreground/12" />
              <div className="h-[4px] w-4/5 rounded-xs bg-foreground/10" />
              <div className="h-[4px] w-10/12 rounded-xs bg-foreground/12" />
            </div>
            <div className="flex items-center gap-1 rounded-xs border border-border/70 bg-muted/35 px-1.5 py-1">
              <div className="h-1.5 w-6 rounded-xs bg-foreground/20" />
              <div className="h-1.5 flex-1 rounded-xs bg-foreground/10" />
            </div>
          </div>

          {!reducedMotion && <SmoothVerticalScan duration={2.8} />}
        </div>
      </div>

      {/* Right: Current Search Goal + Screening Pipeline Progress */}
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="font-mono text-[9.5px] font-medium text-muted-foreground uppercase tracking-widest">
            {isSearching ? "Retrieving prior studies" : "Screening retrieved corpus"}
          </span>
          <p className="font-heading text-sm font-semibold text-foreground tracking-tight">{choreography.action}</p>
          {choreography.detail && (
            <p className="line-clamp-2 text-xs text-muted-foreground leading-relaxed">{choreography.detail}</p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          {slots.slice(0, 4).map((slot) => {
            const hasVal = Boolean(slot.value?.trim());
            const isActiveSlot =
              !hasVal && Boolean(choreography.activeStageId && slot.stages?.includes(choreography.activeStageId));
            return (
              <div
                key={slot.id}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors",
                  hasVal
                    ? "border-border bg-background"
                    : isActiveSlot
                      ? "border-foreground/30 bg-muted/35"
                      : "border-dashed border-border/75 bg-muted/15",
                )}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={cn(
                      "grid size-3.5 shrink-0 place-items-center rounded-full border",
                      hasVal
                        ? "border-teal-700/40 bg-teal-600/10 text-teal-800 dark:border-teal-400/40 dark:text-teal-300"
                        : isActiveSlot
                          ? "border-foreground/45 bg-background"
                          : "border-border bg-background",
                    )}
                  >
                    {hasVal ? (
                      <Check className="size-2.5 stroke-[2.5]" aria-hidden />
                    ) : isActiveSlot ? (
                      <span className="size-1.5 rounded-full bg-foreground/75" aria-hidden />
                    ) : null}
                  </span>
                  <span className="truncate font-medium text-foreground">{slot.label}</span>
                </div>
                <span className="max-w-[55%] truncate font-mono text-[10px] text-muted-foreground">
                  {slot.value ?? (isActiveSlot ? "Querying…" : "Pending")}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Scene F: Evidence Synthesis Matrix Blueprint (monochrome grid + amber Gap column).
 */
function SynthesisMatrixVisual({
  choreography,
  reducedMotion,
}: {
  choreography: LiveAgentChoreography;
  reducedMotion: boolean;
}) {
  const cols = ["Method", "Data", "Holdout", "GAP"];
  return (
    <div className="grid items-center gap-4 @md:grid-cols-[12.5rem_minmax(0,1fr)]">
      <div className="relative overflow-hidden rounded-lg border border-border bg-background p-3">
        <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-[9px] text-muted-foreground">
          {cols.map((c, idx) => (
            <span key={c} className={cn(idx === 3 && "font-semibold text-foreground")}>
              {c}
            </span>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-4 gap-1.5" aria-hidden>
          {[0, 1, 2].map((row) =>
            [0, 1, 2, 3].map((col) => {
              const isGap = col === 3;
              return (
                <div
                  key={`${row}-${col}`}
                  className={cn(
                    "grid h-5 place-items-center rounded-xs border text-[9px] font-medium",
                    isGap
                      ? "border-dashed border-amber-600/50 bg-amber-500/[0.06] text-amber-800 dark:text-amber-300"
                      : (row + col) % 2 === 0
                        ? "border-border bg-muted/60 text-foreground"
                        : "border-border/60 bg-background text-muted-foreground",
                  )}
                >
                  {isGap ? "?" : (row + col) % 2 === 0 ? "✓" : "◐"}
                </div>
              );
            }),
          )}
        </div>
        {!reducedMotion && <SmoothHorizontalScan duration={3.2} />}
      </div>

      <div className="flex flex-col gap-1">
        <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-widest">
          Cross-comparing evidence matrix
        </span>
        <p className="font-heading text-sm font-semibold text-foreground">{choreography.action}</p>
        <p className="text-xs text-muted-foreground">
          Mapping verified papers &amp; data findings across dimensions to expose the exact research gap.
        </p>
      </div>
    </div>
  );
}

/**
 * Scene G: Formal Hypothesis Anatomy Blueprint
 * (Scientific Predictor->Outcome circuit + SESOI Falsification Caliper schematic + 4-clause drafting checklist).
 */
function HypothesisBlueprintVisual({
  choreography,
  slots,
  reducedMotion,
}: {
  choreography: LiveAgentChoreography;
  slots: readonly BlueprintSlot[];
  reducedMotion: boolean;
}) {
  const isPilotCode = /code|exploration|pilot|check|comput/i.test(
    `${choreography.action} ${choreography.detail ?? ""}`,
  );
  const badgeText = isPilotCode ? "PILOT CHECK" : "H1 · H2 SPEC";
  const specBlocks = [
    { num: "01", fallback: "Claim & mechanism", slot: slots[0] },
    { num: "02", fallback: "Column bindings", slot: slots[1] },
    { num: "03", fallback: "Falsification bar (SESOI)", slot: slots[2] },
    { num: "04", fallback: "Rival explanations", slot: slots[3] },
  ];

  return (
    <div className="grid items-start gap-5 @md:grid-cols-[13.5rem_minmax(0,1fr)]">
      {/* Left: Scientific Model & Falsification Threshold Schematic */}
      <div className="relative mx-auto w-full max-w-[15rem] overflow-hidden rounded-lg border border-border bg-background p-3 shadow-2xs @md:mx-0">
        <div className="flex items-center justify-between gap-2">
          <span className="rounded-xs border border-border/80 bg-muted/70 px-1.5 py-px font-mono text-[8px] font-medium text-foreground/80 uppercase tracking-widest">
            {badgeText}
          </span>
          <span className="font-mono text-[9px] text-muted-foreground">X → Y | θ₀</span>
        </div>

        {/* SVG Schematic: Predictor->Target DAG + SESOI Confidence Interval Caliper */}
        <svg aria-hidden viewBox="0 0 200 124" className="mt-2.5 h-auto w-full overflow-visible" fill="none">
          {/* Upper half: Predictors (X1..X3) -> Target (Y) */}
          <rect x="4" y="6" width="38" height="14" rx="3" className="fill-muted/70 stroke-border" strokeWidth="1" />
          <text x="23" y="16" textAnchor="middle" className="fill-foreground/75 font-mono text-[8px]">
            X₁
          </text>
          <rect x="4" y="25" width="38" height="14" rx="3" className="fill-muted/70 stroke-border" strokeWidth="1" />
          <text x="23" y="35" textAnchor="middle" className="fill-foreground/75 font-mono text-[8px]">
            X₂
          </text>
          <rect x="4" y="44" width="38" height="14" rx="3" className="fill-muted/70 stroke-border" strokeWidth="1" />
          <text x="23" y="54" textAnchor="middle" className="fill-foreground/75 font-mono text-[8px]">
            X₃
          </text>

          {/* Animated dashed causal/predictive connectors */}
          {[13, 32, 51].map((yStart, idx) => (
            <path
              key={yStart}
              d={`M 42 ${yStart} C 82 ${yStart}, 102 32, 138 32`}
              className="stroke-foreground/45"
              strokeWidth="1.2"
              strokeDasharray="3.5 3.5"
            >
              {!reducedMotion && (
                <animate
                  attributeName="stroke-dashoffset"
                  from="14"
                  to="0"
                  dur={`${1.6 + idx * 0.25}s`}
                  repeatCount="indefinite"
                />
              )}
            </path>
          ))}

          {/* Target Outcome Node (Y) */}
          <rect x="140" y="19" width="56" height="26" rx="4" className="fill-foreground" />
          <text x="168" y="31" textAnchor="middle" className="fill-background font-mono text-[8px] font-semibold">
            OUTCOME
          </text>
          <text x="168" y="40" textAnchor="middle" className="fill-background/75 font-mono text-[7px]">
            Y (target)
          </text>

          {/* Subtle horizontal divider */}
          <line x1="4" y1="71" x2="196" y2="71" className="stroke-border" strokeWidth="0.8" />

          {/* Lower half: Falsification Rule & SESOI Caliper Plot */}
          <text x="4" y="83" className="fill-rose-700/80 font-mono text-[7px] uppercase dark:fill-rose-300/80">
            Refuted
          </text>
          <text
            x="196"
            y="83"
            textAnchor="end"
            className="fill-teal-700/80 font-mono text-[7px] uppercase dark:fill-teal-300/80"
          >
            Supported
          </text>

          {/* Axis line */}
          <line x1="8" y1="101" x2="192" y2="101" className="stroke-border" strokeWidth="1.2" />

          {/* SESOI vertical threshold bar */}
          <line
            x1="100"
            y1="85"
            x2="100"
            y2="114"
            className="stroke-foreground/60"
            strokeWidth="1.2"
            strokeDasharray="2.5 2.5"
          />
          <text x="100" y="122" textAnchor="middle" className="fill-muted-foreground font-mono text-[7.5px]">
            SESOI (θ₀)
          </text>

          {/* GPU-animated effect estimate + confidence interval caliper */}
          <motion.g
            className="will-change-transform"
            initial={{ x: -16 }}
            animate={reducedMotion ? { x: 18 } : { x: [-16, 26, -16] }}
            transition={{ duration: 3.4, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
          >
            <line x1="78" y1="101" x2="132" y2="101" className="stroke-teal-700 dark:stroke-teal-400" strokeWidth="2" />
            <line x1="78" y1="96" x2="78" y2="106" className="stroke-teal-700 dark:stroke-teal-400" strokeWidth="1.5" />
            <line
              x1="132"
              y1="96"
              x2="132"
              y2="106"
              className="stroke-teal-700 dark:stroke-teal-400"
              strokeWidth="1.5"
            />
            <circle cx="105" cy="101" r="3.5" className="fill-teal-700 dark:fill-teal-400" />
          </motion.g>
        </svg>

        {!reducedMotion && <SmoothHorizontalScan duration={3.6} />}
      </div>

      {/* Right: Current Action + 4 Formal Specification Clauses */}
      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-foreground px-1.5 py-0.5 font-mono text-[10px] font-semibold text-background">
              H1
            </span>
            <span className="rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              + Rival
            </span>
            <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
              {isPilotCode ? "Calibrating on exploration split" : "Drafting falsifiable clauses"}
            </span>
          </div>
          <p className="font-heading text-sm font-semibold text-foreground tracking-tight">{choreography.action}</p>
          {choreography.detail && (
            <p className="line-clamp-2 text-xs text-muted-foreground leading-relaxed">{choreography.detail}</p>
          )}
        </div>

        <div className="grid gap-2 @lg:grid-cols-2">
          {specBlocks.map(({ num, fallback, slot }) => {
            const hasVal = Boolean(slot?.value?.trim());
            const isActive =
              !hasVal && Boolean(choreography.activeStageId && slot?.stages?.includes(choreography.activeStageId));
            return (
              <div
                key={num}
                className={cn(
                  "flex min-w-0 items-start gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                  hasVal
                    ? "border-border bg-background"
                    : isActive
                      ? "border-foreground/35 bg-muted/35"
                      : "border-dashed border-border/75 bg-muted/15",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border font-mono text-[9px] font-semibold",
                    hasVal
                      ? "border-teal-700/40 bg-teal-600/10 text-teal-800 dark:border-teal-400/40 dark:text-teal-300"
                      : isActive
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-background text-muted-foreground",
                  )}
                >
                  {hasVal ? <Check className="size-2.5 stroke-[2.5]" aria-hidden /> : num}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[9.5px] font-medium text-muted-foreground uppercase tracking-wider">
                    {slot?.label ?? fallback}
                  </div>
                  <p
                    className={cn(
                      "truncate text-[11.5px]",
                      hasVal ? "font-medium text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {slot?.value ?? slot?.hint ?? "Drafting specification…"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Scene H: Critic Audit Lens scanning an archival A4 Manuscript with quiet margin marks.
 */
function CriticLensVisual({
  choreography,
  slots,
  reducedMotion,
}: {
  choreography: LiveAgentChoreography;
  slots: readonly BlueprintSlot[];
  reducedMotion: boolean;
}) {
  return (
    <div className="grid items-center gap-5 @md:grid-cols-[10rem_minmax(0,1fr)]">
      <div className="relative mx-auto aspect-[210/265] w-38 overflow-hidden rounded-md border border-border bg-background p-3 shadow-2xs">
        <div className="flex items-center justify-between gap-1">
          <span className="rounded-xs border border-border/80 bg-muted/70 px-1.5 py-px font-mono text-[8px] font-medium text-foreground/80 uppercase tracking-widest">
            PEER AUDIT
          </span>
          <FileSearch className="size-3.5 text-muted-foreground" aria-hidden />
        </div>

        <div className="mt-2.5 flex flex-col gap-2" aria-hidden>
          {[
            { ok: true, id: "r1" },
            { ok: true, id: "r2" },
            { ok: false, id: "r3" },
            { ok: true, id: "r4" },
          ].map((row) => (
            <div key={row.id} className="flex items-center gap-1.5">
              <div className={cn("h-[5px] flex-1 rounded-xs", row.ok ? "bg-foreground/15" : "bg-amber-600/35")} />
              <span
                className={cn(
                  "grid size-3.5 shrink-0 place-items-center rounded-full border text-[8px] font-semibold",
                  row.ok
                    ? "border-border bg-muted/60 text-teal-800 dark:text-teal-300"
                    : "border-amber-600/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
                )}
              >
                {row.ok ? "✓" : "!"}
              </span>
            </div>
          ))}
        </div>

        {!reducedMotion && <SmoothVerticalScan duration={3.0} />}
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-widest">
            Independent scientific review
          </span>
          <p className="font-heading text-sm font-semibold text-foreground">{choreography.action}</p>
        </div>
        <div className="grid gap-1.5 @lg:grid-cols-2">
          {slots.slice(0, 4).map((slot) => (
            <div
              key={slot.id}
              className="flex items-start gap-2 rounded-lg border border-border/80 bg-background px-2.5 py-2 text-xs"
            >
              {slot.value ? (
                <Check className="mt-0.5 size-3.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
              ) : (
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-[11.5px] text-foreground">{slot.label}</div>
                <div className="truncate text-[10.5px] text-muted-foreground">{slot.value ?? slot.hint}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Scene I: Sealed Experiment Design Dossier Assembly (Step 7 Handoff).
 */
function HandoffDossierVisual({ choreography }: { choreography: LiveAgentChoreography }) {
  return (
    <div className="flex items-center gap-4">
      <div className="grid size-14 shrink-0 place-items-center rounded-xl border border-border bg-background">
        <FolderLock className="size-7 text-foreground/75" strokeWidth={1.5} aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-widest">
          Assembling Experiment Design package
        </span>
        <p className="font-heading text-sm font-semibold text-foreground">{choreography.action}</p>
      </div>
    </div>
  );
}

export function HswVisualBlueprintStage({
  scene = "auto",
  choreography,
  slots = [],
  liveFeed,
  reducedMotion = false,
}: {
  scene?: VisualSceneKind;
  choreography: LiveAgentChoreography;
  slots?: readonly BlueprintSlot[];
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
}) {
  const activeScene = resolveVisualScene(scene, choreography);

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={activeScene}
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={reducedMotion ? undefined : { opacity: 0 }}
        transition={{ duration: reducedMotion ? 0 : 0.14 }}
      >
        {activeScene === "page_scan" && (
          <A4PageScanVisual
            choreography={choreography}
            slots={slots}
            liveFeed={liveFeed}
            reducedMotion={reducedMotion}
          />
        )}
        {activeScene === "decision_fork" && (
          <DecisionForkBlueprintVisual choreography={choreography} slots={slots} reducedMotion={reducedMotion} />
        )}
        {activeScene === "ethics_shield" && (
          <EthicsShieldVisual choreography={choreography} slots={slots} reducedMotion={reducedMotion} />
        )}
        {activeScene === "question_forge" && (
          <QuestionForgeVisual choreography={choreography} slots={slots} reducedMotion={reducedMotion} />
        )}
        {activeScene === "literature_scanner" && (
          <LiteratureScannerVisual choreography={choreography} slots={slots} reducedMotion={reducedMotion} />
        )}
        {activeScene === "synthesis_matrix" && (
          <SynthesisMatrixVisual choreography={choreography} reducedMotion={reducedMotion} />
        )}
        {activeScene === "hypothesis_anatomy" && (
          <HypothesisBlueprintVisual choreography={choreography} slots={slots} reducedMotion={reducedMotion} />
        )}
        {activeScene === "critic_lens" && (
          <CriticLensVisual choreography={choreography} slots={slots} reducedMotion={reducedMotion} />
        )}
        {activeScene === "handoff_dossier" && <HandoffDossierVisual choreography={choreography} />}
      </motion.div>
    </AnimatePresence>
  );
}
