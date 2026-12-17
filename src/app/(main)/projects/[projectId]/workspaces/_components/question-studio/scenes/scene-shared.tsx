"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { AlertCircle, ChevronRight, Lock, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { HswStudioContext, HswStudioReview } from "@/lib/api/services/hsw";

const intFmt = new Intl.NumberFormat("en-US");

export function formatMaybeInt(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? intFmt.format(value) : "—";
}

export function formatDomainLabel(domain: string | null | undefined): string {
  const cleaned = domain?.trim();
  return cleaned ? cleaned : "Domain unknown";
}

export function formatClaimCeiling(ceiling: string | null | undefined, readiness?: string | null): string {
  const raw = (ceiling?.trim() ? ceiling : (readiness ?? "")).trim().toLowerCase();
  if (!raw) return "Scope pending";
  if (raw.includes("explor")) return "Exploration only";
  if (raw.includes("associat")) return "Associational";
  if (raw.includes("descript")) return "Descriptive";
  if (raw.includes("predict")) return "Predictive";
  if (raw.includes("confirm")) return "Confirmatory";
  if (raw.includes("caus")) return "Causal";
  return raw.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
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
    sealedRows !== null && sealedRows > 0 ? `${formatMaybeInt(sealedRows)} sealed` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-border/70 border-b pb-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {isPinned ? (
          <button
            type="button"
            onClick={onInspectDataCard}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-teal-600/30 bg-teal-500/[0.08] px-2.5 py-1 font-medium text-[11px] text-teal-800 transition-colors hover:bg-teal-500/15 dark:border-teal-400/35 dark:text-teal-300"
          >
            <Lock className="size-3 shrink-0" aria-hidden />
            <span>Data Card pinned</span>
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
          {ceilingText}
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
          <div className="min-w-0 flex-1">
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

/** Pinned Data Card inspector modal (shows real pinned version, roles, holdout, constraints, governance). */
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
  const data = context?.data;
  const rolesEntries = Object.entries(data?.roles ?? {});
  const constraints = data?.constraints ?? [];
  const ethicsItems = review?.ethics?.items ?? [];
  const ethicsReviewed = ethicsItems.filter((item) => item.answered || item.known).length;
  const ethicsWarnings = review?.ethics?.warnings ?? [];

  const totalRows = typeof data?.rows === "number" ? data.rows : null;
  const sealedRows = typeof data?.holdout?.rows === "number" ? data.holdout.rows : null;
  const seenRows = totalRows !== null && sealedRows !== null && sealedRows <= totalRows ? totalRows - sealedRows : null;

  return (
    <HswDetailDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Pinned Data Card"
      description={`${formatDomainLabel(context?.domain)} · ${formatClaimCeiling(context?.claim_ceiling, data?.readiness)}`}
      footer={
        <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
          Close
        </Button>
      }
    >
      <div className="flex flex-col gap-4 text-xs">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="rounded-lg border border-border/75 bg-muted/20 p-3">
            <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
              Dataset &amp; pin
            </div>
            <div className="mt-1 font-semibold text-foreground">
              {data?.pin_status ? humanizeHswKey(data.pin_status) : "Not pinned"}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
              {totalRows !== null ? `${formatMaybeInt(totalRows)} rows` : "Row count unavailable"}
              {rolesEntries.length > 0 ? ` · ${rolesEntries.length} columns` : ""}
            </div>
            {data?.pin_reason && <p className="mt-1 text-muted-foreground leading-relaxed">{data.pin_reason}</p>}
          </div>

          <div className="rounded-lg border border-border/75 bg-muted/20 p-3">
            <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
              Holdout protection
            </div>
            <div className="mt-1 font-semibold text-foreground tabular-nums">
              {sealedRows !== null && sealedRows > 0
                ? `${formatMaybeInt(sealedRows)} sealed rows`
                : data?.readiness?.toLowerCase().includes("explor")
                  ? "Exploration only"
                  : "No holdout count recorded"}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
              {seenRows !== null
                ? `${formatMaybeInt(seenRows)} rows available for exploration`
                : "Scope from pinned card"}
              {data?.holdout?.late_seal ? " · late seal" : ""}
            </div>
          </div>
        </div>

        {rolesEntries.length > 0 && (
          <div>
            <div className="font-medium text-foreground">Column roles ({rolesEntries.length})</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {rolesEntries.map(([col, role]) => {
                const roleStr = typeof role === "string" ? role : JSON.stringify(role);
                const isOutcome = roleStr.toLowerCase() === "outcome";
                return (
                  <span
                    key={col}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]",
                      isOutcome
                        ? "border-teal-600/35 bg-teal-500/10 text-teal-800 dark:text-teal-300"
                        : "border-border/75 bg-muted/35 text-foreground/85",
                    )}
                  >
                    <span>{col}</span>
                    <span className="text-[10px] opacity-70">· {roleStr}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {constraints.length > 0 && (
          <div>
            <div className="font-medium text-foreground">Inherited constraints ({constraints.length})</div>
            <ul className="mt-1.5 divide-y rounded-lg border">
              {constraints.map((c, idx) => {
                const kind = typeof c.kind === "string" ? humanizeHswKey(c.kind) : "Constraint";
                const rule = extractRecordText(c);
                const cols = Array.isArray(c.columns) ? c.columns.map(String) : [];
                return (
                  <li key={`${kind}-${idx}`} className="flex flex-col gap-0.5 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{kind}</span>
                      {cols.length > 0 && (
                        <span className="font-mono text-[10.5px] text-muted-foreground">{cols.join(", ")}</span>
                      )}
                    </div>
                    {rule && <p className="text-muted-foreground">{rule}</p>}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {(ethicsItems.length > 0 || ethicsWarnings.length > 0) && (
          <div className="rounded-lg border border-border/75 bg-muted/20 p-3">
            <div className="font-medium text-foreground">
              Governance · {ethicsReviewed}/{ethicsItems.length} ethics checks reviewed
            </div>
            {ethicsWarnings.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-muted-foreground">
                {ethicsWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </HswDetailDialog>
  );
}
