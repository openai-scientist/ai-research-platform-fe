"use client";

import { type ReactNode, useMemo, useState } from "react";

import { cn } from "cn";
import { AlertCircle, CheckCircle2, ChevronRight, Clock, Lock, ShieldCheck } from "lucide-react";

import { GLOSSARY, GlossaryTerm } from "@/components/glossary-term";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { HswStudioContext, HswStudioReview } from "@/lib/api/services/hsw";

import { plainDomain } from "../plain-copy";

const intFmt = new Intl.NumberFormat("en-US");

export function formatMaybeInt(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? intFmt.format(value) : "—";
}

export function formatDomainLabel(domain: string | null | undefined): string {
  return plainDomain(domain) ?? "Field of study not recorded";
}

export function formatClaimCeiling(ceiling: string | null | undefined, readiness?: string | null): string {
  const raw = (ceiling?.trim() ? ceiling : (readiness ?? "")).trim().toLowerCase();
  if (!raw) return "Scope pending";
  if (raw.includes("explor")) return "Exploration only";
  if (raw === "analysis") return "Ready for analysis";
  if (raw.includes("associat")) return "Shows links, not causes";
  if (raw.includes("descript")) return "Descriptive";
  if (raw.includes("predict")) return "Predictive";
  if (raw.includes("confirm")) return "Confirmatory";
  if (raw.includes("caus")) return "Causal";
  return raw.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** The same limit as a sentence, for a reader who does not know the name of the level. */
export function claimSentence(ceiling: string | null | undefined, readiness?: string | null): string {
  const label = formatClaimCeiling(ceiling, readiness);
  switch (label) {
    case "Scope pending":
      return "How strong a claim this data allows is not settled yet.";
    case "Exploration only":
      return "What is found on this data is a lead, not a result.";
    case "Analysis":
      return "A result on this data counts once the rows kept aside confirm it.";
    case "Confirmatory":
    case "Confirmation":
      return "A result can be confirmed on the rows kept aside.";
    case "Shows links, not causes":
      return "A result can show a link, not a cause.";
    default:
      return `Strongest claim this data allows: ${label.toLowerCase()}.`;
  }
}

export function humanizeHswKey(raw: string | null | undefined): string {
  if (!raw) return "Item";
  return raw
    .replaceAll("_", " ")
    .replace(/^\w/, (c) => c.toUpperCase())
    .trim();
}

export function capitalizeSentence(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return "";
  return trimmed.replace(/^[a-z]/, (c) => c.toUpperCase());
}

const VARIABLE_ROLE_LABELS: Record<string, string> = {
  y: "Outcome",
  outcome: "Outcome",
  target: "Outcome",
  x: "Predictor",
  predictors: "Predictors",
  predictor: "Predictor",
  exposure: "Exposure",
  adjustment: "Adjustments",
  adjustments: "Adjustments",
  controls: "Controls",
  control: "Controls",
  moderator: "Moderator",
  moderators: "Moderators",
  mediator: "Mediator",
  group: "Grouping",
  time: "Time index",
};

export function formatVariableRoleLabel(role: string): string {
  const lower = role.trim().toLowerCase();
  return VARIABLE_ROLE_LABELS[lower] ?? humanizeHswKey(role);
}

export function formatScreeningCriterion(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const exMatch = /^exclude[_-\s]?(\d+)$/i.exec(trimmed);
  if (exMatch) return `Exclusion rule ${exMatch[1]}`;
  const inMatch = /^include[_-\s]?(\d+)$/i.exec(trimmed);
  if (inMatch) return `Inclusion rule ${inMatch[1]}`;
  return humanizeHswKey(trimmed);
}

export function shortSourceCite(
  authors: readonly string[] | undefined,
  year: number | null | undefined,
  fallback: string,
): string {
  const cleanAuthors = (authors ?? []).filter(Boolean);
  const first = cleanAuthors[0];
  if (first) {
    const surname = first.includes(",") ? first.split(",")[0].trim() : (first.trim().split(/\s+/).at(-1) ?? first);
    const authorPart =
      cleanAuthors.length === 1
        ? surname
        : cleanAuthors.length === 2
          ? `${surname} & ${cleanAuthors[1].includes(",") ? cleanAuthors[1].split(",")[0].trim() : (cleanAuthors[1].trim().split(/\s+/).at(-1) ?? cleanAuthors[1])}`
          : `${surname} et al.`;
    return year ? `${authorPart} (${year})` : authorPart;
  }
  const trimmed = fallback.trim();
  if (trimmed.length <= 34) return year ? `${trimmed} (${year})` : trimmed;
  return `${trimmed.slice(0, 32).trimEnd()}…`;
}

export function extractRecordText(raw: unknown): string {
  if (typeof raw === "string") return raw.trim();
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>;
    const candidate =
      rec.text ?? rec.message ?? rec.reason ?? rec.summary ?? rec.why ?? rec.label ?? rec.note ?? rec.title;
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
    const rule = rec.rule;
    if (typeof rule === "string" && rule.trim()) return rule.trim();
  }
  return "";
}

/** Persistent slim context strip displayed across all 7 HSW V2 steps (honest holdout counts, never faking 80/20). */
export function HswHeaderStrip({
  context,
  onInspectDataCard,
  onPinDataCard,
  canPin = false,
}: {
  context: HswStudioContext | null | undefined;
  onInspectDataCard: () => void;
  onPinDataCard?: () => void;
  canPin?: boolean;
}) {
  const data = context?.data;
  const pinStatus = (data?.pin_status ?? "").toLowerCase();
  const isPinned = pinStatus === "pinned" || Boolean(data?.version);
  const ceilingText = formatClaimCeiling(context?.claim_ceiling, data?.readiness);

  const totalRows = typeof data?.rows === "number" && Number.isFinite(data.rows) ? data.rows : null;
  const sealedRows =
    typeof data?.holdout?.rows === "number" && Number.isFinite(data.holdout.rows) ? data.holdout.rows : null;
  const seenRows = totalRows !== null && sealedRows !== null && sealedRows <= totalRows ? totalRows - sealedRows : null;

  const rowSummary = [
    seenRows !== null
      ? `${formatMaybeInt(seenRows)} exploration rows`
      : totalRows !== null
        ? `${formatMaybeInt(totalRows)} rows`
        : null,
    sealedRows !== null && sealedRows > 0
      ? `${formatMaybeInt(sealedRows)} kept aside${data?.holdout?.opened ? ", already read by a test" : " for the final test"}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-border/70 border-b pb-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {isPinned ? (
          <button
            type="button"
            title={`${GLOSSARY.dataCard} Open it to read what this run uses.`}
            onClick={onInspectDataCard}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-teal-600/30 bg-teal-500/[0.08] px-2.5 py-1 font-medium text-[11px] text-teal-800 transition-colors hover:bg-teal-500/15 dark:border-teal-400/35 dark:text-teal-300"
          >
            <Lock className="size-3 shrink-0" aria-hidden />
            <span>Data fixed for this run</span>
            <ChevronRight className="size-3 shrink-0 opacity-75" aria-hidden />
          </button>
        ) : canPin && onPinDataCard ? (
          <button
            type="button"
            onClick={onPinDataCard}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 font-medium text-[11px] text-amber-800 transition-colors hover:bg-amber-500/15 dark:border-amber-400/35 dark:text-amber-300"
          >
            <Lock className="size-3 shrink-0" aria-hidden />
            <span>Pin Data Card</span>
            <ChevronRight className="size-3 shrink-0 opacity-75" aria-hidden />
          </button>
        ) : (
          <Badge variant="outline" className="h-6 px-2.5 text-[11px] text-muted-foreground">
            {pinStatus ? `Data: ${humanizeHswKey(pinStatus)}` : "No Data Card pinned"}
          </Badge>
        )}

        <Badge
          variant="outline"
          className="h-6 gap-1 border-sky-600/25 bg-sky-500/[0.07] px-2.5 text-[11px] text-sky-800 dark:border-sky-400/30 dark:text-sky-300"
        >
          <ShieldCheck className="size-3 shrink-0" aria-hidden />
          <GlossaryTerm term={ceilingText === "Exploration only" ? "explorationOnly" : "ceiling"}>
            {ceilingText}
          </GlossaryTerm>
        </Badge>
      </div>

      {rowSummary && <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{rowSummary}</span>}
    </div>
  );
}

/** Flat section card shell for HSW V2 scenes (no nested card-in-card clutter). */
export function HswSection({
  title,
  subtitle,
  action,
  footer,
  ariaLabel,
  className,
  bodyClassName,
  children,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  ariaLabel?: string;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={ariaLabel}
      className={cn("relative overflow-hidden rounded-xl border border-border/80 bg-card", className)}
    >
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3.5">
          <div className="min-w-48 flex-1">
            {title && <h3 className="font-heading font-semibold text-foreground text-sm leading-snug">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{subtitle}</p>}
          </div>
          {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={cn("px-4 pb-4", !title && !action && "pt-4", bodyClassName)}>{children}</div>
      {footer && <div className="border-border/70 border-t bg-muted/25 px-4 py-3">{footer}</div>}
    </section>
  );
}

/** Subtle amber warning notice for stale critiques, unverified scopes, or missing data links. */
export function HswNotice({
  children,
  action,
  className,
}: {
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/[0.07] px-3.5 py-2.5 text-amber-900 text-xs dark:border-amber-400/35 dark:text-amber-200",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <AlertCircle className="size-3.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
        <span className="min-w-0 leading-relaxed">{children}</span>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Crisp SVG radial progress ring banner used in Critique and Handoff. */
export function HswRingCard({
  passed,
  total,
  title,
  subtitle,
  action,
  className,
}: {
  passed: number;
  total: number;
  title: string;
  subtitle?: string | null;
  action?: ReactNode;
  className?: string;
}) {
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const ratio = total > 0 ? Math.min(1, passed / total) : 0;
  const dash = circumference * ratio;

  return (
    <div
      className={cn(
        "relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-xl border border-border/80 bg-card px-4 py-3.5",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3.5">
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
                className="stroke-teal-600 transition-[stroke-dasharray] duration-500 dark:stroke-teal-400"
              />
            )}
          </svg>
          <span className="absolute font-mono font-semibold text-foreground text-xs tabular-nums">
            {total > 0 ? `${passed}/${total}` : "—"}
          </span>
        </div>

        <div className="min-w-0">
          <h3 className="font-heading font-semibold text-foreground text-sm leading-snug">{title}</h3>
          {subtitle && <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{subtitle}</p>}
        </div>
      </div>

      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

/** Shared accessible Detail modal for HSW V2. */
export function HswDetailDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  maxWidth = "sm:max-w-2xl",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  maxWidth?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0", maxWidth)}>
        <DialogHeader className="shrink-0 gap-1 border-b px-5 py-4 pr-12">
          <DialogTitle className="font-heading text-base text-foreground leading-snug">{title}</DialogTitle>
          {description && <DialogDescription className="text-xs leading-relaxed">{description}</DialogDescription>}
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-muted/25 px-5 py-3">
            {footer}
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}

const DATA_CARD_CONSTRAINT_LABELS: Record<string, string> = {
  outcome: "Target outcome",
  forbidden_column: "Post-outcome leakage",
  forbidden_predictor: "Post-outcome leakage",
  split_by_group: "Split by group",
  group_unit: "Group split unit",
  keep_row_order: "Keep row order",
  time_order: "Chronological ordering",
  no_shuffle: "No row shuffling",
  sealed_part: "Confirmatory holdout seal",
  identifier: "Record identifier",
  exploratory_only: "Exploratory only",
  learn_in_fold: "Learn inside each fold",
  positive_class: "Positive class",
  time_index: "Time index",
};

type DataCardColRole = "predictor" | "id" | "time" | "target" | "blocked";

function dataCardColChipClass(role: DataCardColRole, active: boolean): string {
  const ring = active ? "ring-2 ring-foreground/40 ring-offset-1 ring-offset-background" : "";
  switch (role) {
    case "predictor":
      return cn(
        "border-teal-700/35 bg-teal-600/12 text-teal-950 hover:bg-teal-600/20 dark:border-teal-400/40 dark:bg-teal-400/15 dark:text-teal-200",
        ring,
      );
    case "id":
      return cn(
        "border-indigo-700/30 bg-indigo-500/10 text-indigo-950 hover:bg-indigo-500/18 dark:border-indigo-400/35 dark:bg-indigo-400/15 dark:text-indigo-200",
        ring,
      );
    case "time":
      return cn(
        "border-sky-600/40 bg-sky-500/12 text-sky-950 hover:bg-sky-500/20 dark:border-sky-400/40 dark:bg-sky-400/15 dark:text-sky-200",
        ring,
      );
    case "target":
      return cn("border-foreground bg-foreground text-background hover:opacity-90", ring);
    case "blocked":
      return cn(
        "ds-stripes-forbidden border-rose-700/45 bg-rose-500/12 text-rose-950 hover:bg-rose-500/20 dark:border-rose-400/50 dark:text-rose-200",
        ring,
      );
  }
}

/** Pinned Data Card inspector modal — aligned with DSW HandoffDetailDialog anatomy. */
export function HswDataCardDialog({
  open,
  onOpenChange,
  context,
  review,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: HswStudioContext | null | undefined;
  review: HswStudioReview | null | undefined;
}) {
  const [selectedColName, setSelectedColName] = useState<string | null>(null);
  const [showAllConstraints, setShowAllConstraints] = useState(false);

  const data = context?.data;
  const rolesEntries = useMemo(() => Object.entries(data?.roles ?? {}), [data?.roles]);
  const rawConstraints = useMemo(() => data?.constraints ?? [], [data?.constraints]);
  const ethicsItems = review?.ethics?.items ?? [];
  const ethicsReviewed = ethicsItems.filter((item) => item.answered || item.known).length;
  const ethicsWarnings = review?.ethics?.warnings ?? [];

  const totalRows = typeof data?.rows === "number" ? data.rows : null;
  const sealedRows = typeof data?.holdout?.rows === "number" ? data.holdout.rows : null;
  const explorationRows =
    totalRows !== null && sealedRows !== null && sealedRows <= totalRows
      ? totalRows - sealedRows
      : typeof data?.holdout?.rows_seen === "number"
        ? data.holdout.rows_seen
        : null;
  const explorePct =
    totalRows !== null && totalRows > 0 && explorationRows !== null
      ? Math.max(0, Math.min(100, Math.round((explorationRows / totalRows) * 100)))
      : null;

  const parsedConstraints = useMemo(() => {
    return rawConstraints.map((c) => {
      const rawKind = typeof c.kind === "string" ? c.kind.trim() : "constraint";
      const cols = Array.isArray(c.columns) ? c.columns.map(String).filter(Boolean) : [];
      const rule = extractRecordText(c) ?? "";
      const binding = typeof c.binding === "boolean" ? c.binding : rawKind !== "note";
      const isIdentifierExclusion =
        (rawKind === "forbidden_column" || rawKind === "forbidden_predictor") &&
        /identifier|names the case/i.test(rule);
      const label = isIdentifierExclusion
        ? "Identifier excluded"
        : (DATA_CARD_CONSTRAINT_LABELS[rawKind] ?? humanizeHswKey(rawKind));
      return { rawKind, label, cols, rule, binding };
    });
  }, [rawConstraints]);

  const outcomeName = useMemo(() => {
    const fromRoles = rolesEntries.find(([, role]) => String(role).toLowerCase() === "outcome")?.[0];
    if (fromRoles) return fromRoles;
    return parsedConstraints.find((c) => c.rawKind === "outcome")?.cols[0] ?? null;
  }, [parsedConstraints, rolesEntries]);

  const forbiddenColumns = useMemo(() => {
    const set = new Set<string>();
    for (const c of parsedConstraints) {
      if (c.rawKind === "forbidden_column" || c.rawKind === "forbidden_predictor") {
        for (const col of c.cols) set.add(col);
      }
    }
    return Array.from(set);
  }, [parsedConstraints]);

  const blueprintColumns = useMemo(() => {
    const forbiddenSet = new Set(forbiddenColumns);
    const idCols = new Set<string>();
    const timeCols = new Set<string>();
    const ruleByCol = new Map<string, string>();
    for (const c of parsedConstraints) {
      if (c.rawKind === "identifier" || c.rawKind === "group_unit" || c.rawKind === "split_by_group") {
        for (const col of c.cols) idCols.add(col);
      }
      if (
        c.rawKind === "time_order" ||
        c.rawKind === "no_shuffle" ||
        c.rawKind === "keep_row_order" ||
        c.rawKind === "time_index"
      ) {
        for (const col of c.cols) timeCols.add(col);
      }
      if (c.rule) {
        for (const col of c.cols) {
          if (!ruleByCol.has(col)) ruleByCol.set(col, c.rule);
        }
      }
    }

    const colNames = new Set<string>(rolesEntries.map(([name]) => name));
    for (const c of parsedConstraints) {
      for (const col of c.cols) colNames.add(col);
    }
    const roleMap = new Map(rolesEntries.map(([name, role]) => [name, String(role).toLowerCase()]));

    return Array.from(colNames).map((name) => {
      const rawRole = roleMap.get(name) ?? "";
      let role: DataCardColRole = "predictor";
      let roleLabel = "Predictor";
      if (name === outcomeName || rawRole === "outcome") {
        role = "target";
        roleLabel = "Outcome (Target)";
      } else if (forbiddenSet.has(name)) {
        role = "blocked";
        roleLabel = rawRole === "identifier" || rawRole === "unit" ? "Blocked (Identifier)" : "Blocked (Leakage)";
      } else if (rawRole === "identifier" || rawRole === "unit" || idCols.has(name)) {
        role = "id";
        roleLabel = "Identifier / Group";
      } else if (rawRole === "time" || timeCols.has(name)) {
        role = "time";
        roleLabel = "Time index";
      }
      const ruleNote = ruleByCol.get(name);
      const note = ruleNote
        ? ruleNote
        : role === "target"
          ? "The column to explain or predict"
          : role === "blocked"
            ? "Excluded from predictors by Data Card guardrail"
            : role === "id"
              ? "Row or group identifier used to keep units intact across splits"
              : role === "time"
                ? "Chronological ordering column"
                : "Eligible predictor feature";
      return { name, role, roleLabel, note };
    });
  }, [forbiddenColumns, outcomeName, parsedConstraints, rolesEntries]);

  const roleCounts = useMemo(() => {
    let predictors = 0;
    let ids = 0;
    let times = 0;
    let targets = 0;
    let blocked = 0;
    for (const col of blueprintColumns) {
      if (col.role === "predictor") predictors += 1;
      else if (col.role === "id") ids += 1;
      else if (col.role === "time") times += 1;
      else if (col.role === "target") targets += 1;
      else if (col.role === "blocked") blocked += 1;
    }
    const allowed = predictors + ids + times;
    return { predictors, ids, times, targets, blocked, allowed };
  }, [blueprintColumns]);

  const totalCols = Math.max(1, blueprintColumns.length);
  const activeBlueprintCol =
    blueprintColumns.find((c) => c.name === selectedColName) ??
    blueprintColumns.find((c) => c.role === "target") ??
    blueprintColumns[0] ??
    null;

  const pinLower = (data?.pin_status ?? "").toLowerCase();
  const isPinnedOk = pinLower === "pass" || pinLower === "pinned" || pinLower === "verified" || pinLower === "ok";
  const pinBadgeLabel = isPinnedOk ? "Pinned" : data?.pin_status ? humanizeHswKey(data.pin_status) : "Not pinned";
  const readinessLabel = formatClaimCeiling(context?.claim_ceiling, data?.readiness).toUpperCase();
  const domainLabel = plainDomain(context?.domain);

  const visibleConstraints = showAllConstraints ? parsedConstraints : parsedConstraints.slice(0, 6);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        {/* 1. Editorial Header (matches DSW HandoffDetailDialog) */}
        <DialogHeader className="shrink-0 border-b bg-muted/25 px-6 pt-5 pb-4 pr-12 text-left">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="font-(family-name:--font-lora) font-normal text-[19px] text-foreground leading-snug">
              {domainLabel ? `Data Card · ${domainLabel}` : "Pinned Data Card"}
            </DialogTitle>
            <Badge
              variant="outline"
              className={cn(
                "h-5 gap-1 px-1.5 font-medium text-[10.5px]",
                isPinnedOk
                  ? "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                  : "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
              )}
            >
              {isPinnedOk ? <CheckCircle2 className="size-3" aria-hidden /> : <Clock className="size-3" aria-hidden />}
              {pinBadgeLabel}
            </Badge>
          </div>
          <DialogDescription asChild>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary/75 px-1.5 py-0.5 font-semibold text-[10px] text-foreground/85 uppercase tracking-wide">
                <ShieldCheck className="size-3" aria-hidden />
                {readinessLabel}
              </span>
              {totalRows !== null && (
                <span>
                  {formatMaybeInt(totalRows)} × {formatMaybeInt(blueprintColumns.length || rolesEntries.length)}
                </span>
              )}
              {outcomeName && (
                <>
                  <span aria-hidden>·</span>
                  <span>
                    outcome <strong className="font-medium text-foreground">{outcomeName}</strong>
                  </span>
                </>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        {/* 2. Scrollable Datasheet Body (matches DSW HandoffDetailDialog) */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5 text-xs">
          {data?.pin_reason && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-amber-950 dark:border-amber-400/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
              <p className="leading-relaxed">{data.pin_reason}</p>
            </div>
          )}

          {/* Dataset Anatomy Card: Holdout Split + Leakage Guardrails + Interactive Column Blueprint */}
          <section
            aria-label="Dataset anatomy and blueprint"
            className="flex flex-col gap-3.5 rounded-xl border border-border/80 bg-card p-3.5"
          >
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {/* Holdout Split */}
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">Holdout split</span>
                  <span className="font-mono font-semibold text-[11px] text-foreground tabular-nums">
                    {explorePct !== null
                      ? `${explorePct}% / ${100 - explorePct}%`
                      : sealedRows && sealedRows > 0
                        ? "Sealed"
                        : "Unsealed"}
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary/80" aria-hidden>
                  {explorePct !== null ? (
                    <>
                      <div className="h-full bg-sky-600/80 dark:bg-sky-400/80" style={{ width: `${explorePct}%` }} />
                      <div
                        className="ds-stripes h-full bg-amber-500/75 dark:bg-amber-400/75"
                        style={{ width: `${100 - explorePct}%` }}
                      />
                    </>
                  ) : (
                    <div className="h-full w-full bg-sky-600/45" />
                  )}
                </div>
                <p className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  {explorationRows !== null && sealedRows !== null
                    ? `${formatMaybeInt(explorationRows)} exploration · ${formatMaybeInt(sealedRows)} kept aside${data?.holdout?.late_seal ? " · set aside late" : ""}${data?.holdout?.opened ? " · already read by a test" : ""}`
                    : sealedRows !== null && sealedRows > 0
                      ? `${formatMaybeInt(sealedRows)} rows kept aside`
                      : "Rows kept aside: not recorded"}
                </p>
              </div>

              {/* Leakage Guardrails */}
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">Leakage guardrails</span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {roleCounts.blocked > 0
                      ? `${roleCounts.blocked} blocked · ${roleCounts.allowed} allowed`
                      : `All ${roleCounts.allowed || totalCols} eligible`}
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary/80" aria-hidden>
                  {roleCounts.allowed > 0 && (
                    <div
                      className="h-full bg-teal-700/75 dark:bg-teal-400/75"
                      style={{ width: `${(roleCounts.allowed / totalCols) * 100}%` }}
                    />
                  )}
                  {roleCounts.targets > 0 && (
                    <div
                      className="h-full bg-foreground/85"
                      style={{ width: `${(roleCounts.targets / totalCols) * 100}%` }}
                    />
                  )}
                  {roleCounts.blocked > 0 && (
                    <div
                      className="ds-stripes-forbidden h-full bg-rose-600/75 dark:bg-rose-400/75"
                      style={{ width: `${(roleCounts.blocked / totalCols) * 100}%` }}
                    />
                  )}
                </div>
                <p className="text-[10.5px] text-muted-foreground">
                  {forbiddenColumns.length > 0
                    ? `Blocked: ${forbiddenColumns.join(", ")}`
                    : "No post-outcome leakage columns blocked."}
                </p>
              </div>
            </div>

            {/* Interactive Column Blueprint */}
            {blueprintColumns.length > 0 && (
              <div className="flex flex-col gap-2 border-border/60 border-t pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">{blueprintColumns.length}-Column blueprint</span>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-muted-foreground tabular-nums">
                    {roleCounts.predictors > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 rounded-[2px] bg-teal-600/80 dark:bg-teal-400" aria-hidden />
                        {roleCounts.predictors} predictors
                      </span>
                    )}
                    {roleCounts.ids > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 rounded-[2px] bg-indigo-600/80 dark:bg-indigo-400" aria-hidden />
                        {roleCounts.ids} IDs
                      </span>
                    )}
                    {roleCounts.times > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 rounded-[2px] bg-sky-600/80 dark:bg-sky-400" aria-hidden />
                        {roleCounts.times} time
                      </span>
                    )}
                    {roleCounts.targets > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 rounded-[2px] bg-foreground" aria-hidden />
                        {roleCounts.targets} target
                      </span>
                    )}
                    {roleCounts.blocked > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 rounded-[2px] bg-rose-600/80 dark:bg-rose-400" aria-hidden />
                        {roleCounts.blocked} blocked
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {blueprintColumns.map((col) => {
                    const active = activeBlueprintCol?.name === col.name;
                    return (
                      <button
                        key={col.name}
                        type="button"
                        onMouseEnter={() => setSelectedColName(col.name)}
                        onClick={() => setSelectedColName(col.name)}
                        className={cn(
                          "cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors",
                          dataCardColChipClass(col.role, active),
                        )}
                      >
                        {col.name}
                      </button>
                    );
                  })}
                </div>

                {activeBlueprintCol && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1.5 text-xs">
                    <code className="font-mono font-semibold text-foreground">{activeBlueprintCol.name}</code>
                    <Badge variant="secondary" className="h-4.5 px-1.5 text-[10px]">
                      {activeBlueprintCol.roleLabel}
                    </Badge>
                    <span className="text-muted-foreground">{activeBlueprintCol.note}</span>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Downstream Constraints / Guardrails */}
          {parsedConstraints.length > 0 && (
            <section
              aria-label="Downstream guardrails"
              className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground text-xs">
                  Downstream constraints ({parsedConstraints.length})
                </span>
                {parsedConstraints.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setShowAllConstraints((prev) => !prev)}
                    className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    {showAllConstraints ? "Show less" : `Show all ${parsedConstraints.length}`}
                  </button>
                )}
              </div>
              <ul className="divide-y divide-border/60 text-xs">
                {visibleConstraints.map((c, idx) => (
                  <li
                    key={`${c.rawKind}:${c.cols.join(",")}:${idx}`}
                    className="flex items-start justify-between gap-2 py-2 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Lock className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="font-medium text-foreground">{c.label}</span>
                        {c.cols.map((col) => (
                          <code
                            key={col}
                            className="rounded bg-muted px-1 py-0.5 font-mono text-[10.5px] text-foreground"
                          >
                            {col}
                          </code>
                        ))}
                      </div>
                      {c.rule && <p className="text-muted-foreground leading-snug">{c.rule}</p>}
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        "h-5 shrink-0 px-1.5 text-[10px]",
                        c.binding
                          ? "border-rose-600/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
                          : "border-border bg-secondary/75 text-muted-foreground",
                      )}
                    >
                      {c.binding ? "Binding" : "Note"}
                    </Badge>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Governance & Ethics (if present) */}
          {(ethicsItems.length > 0 || ethicsWarnings.length > 0) && (
            <section
              aria-label="Ethics"
              className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5"
            >
              <span className="font-semibold text-foreground text-xs">
                {ethicsReviewed} of {ethicsItems.length} ethics questions answered
              </span>
              {ethicsWarnings.length > 0 && (
                <ul className="divide-y divide-border/60 text-xs">
                  {ethicsWarnings.map((w, i) => (
                    <li key={i} className="flex items-start gap-2 py-1.5 first:pt-0 last:pb-0">
                      <span
                        className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400"
                        aria-hidden
                      />
                      <span className="text-muted-foreground leading-relaxed">{w}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>

        {/* 3. Sticky Footer (matches DSW HandoffDetailDialog) */}
        <footer className="flex shrink-0 items-center justify-end gap-2 border-t bg-muted/40 px-6 py-3.5">
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
