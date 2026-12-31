import { Ban, CalendarClock, Lock, ShieldCheck, Target, TriangleAlert, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { HandedConstraint } from "@/lib/api/services/dsw";

export interface StewardRuleSummary {
  /** Target column being predicted or explained. */
  target?: string | null;
  /** Positive class value when specified. */
  positiveClass?: string | null;
  /** Entity/group column kept together across splits. */
  groupBy?: string | null;
  /** Time ordering column. */
  timeOrder?: string | null;
  /** Whether chronological validation (no shuffle) is enforced. */
  chronological?: boolean;
  /** Columns excluded from predictors (e.g. post-outcome leakage). */
  excludedColumns?: readonly string[];
  /** Why they are excluded, as recorded; null when the reason is that they give the outcome away. */
  excludedWhy?: string | null;
  /** Any remaining binding rules that do not fit the structured slots above. */
  otherRules?: readonly string[];
}

export interface StewardContext {
  /** Dataset version the run reads, "name · vN". */
  version: string | null;
  sealed: boolean;
  /** The rows kept aside were already looked at. */
  keptWasRead?: boolean;
  /** Locked constraints the run cannot change (fallback when structured `rules` isn't provided). */
  locks: readonly string[];
  /** Human-readable study setup derived from binding constraints. */
  rules?: StewardRuleSummary;
  /** Decisions and approvals waiting for the person in this run. */
  pending: number;
}

/** The recorded reason a column is no predictor, as a sentence; empty when none was recorded. */
function excludedReason(value: unknown): string {
  const why = value && typeof value === "object" ? (value as { why?: unknown }).why : null;
  if (typeof why !== "string" || !why.trim()) return "";
  if (/names the case/i.test(why)) return "It only names the case a row belongs to, so it explains nothing.";
  return `${why
    .trim()
    .replace(/^[a-z]/, (c) => c.toUpperCase())
    .replace(/\.$/, "")}.`;
}

/** Group raw binding constraints into plain-English study setup fields for researchers. */
export function summarizeBindingConstraints(
  constraints: readonly HandedConstraint[],
  sealed: boolean,
): StewardRuleSummary {
  let target: string | null = null;
  let positiveClass: string | null = null;
  let groupBy: string | null = null;
  let timeOrder: string | null = null;
  let chronological = false;
  const excluded = new Set<string>();
  const reasons = new Set<string>();
  const other = new Set<string>();

  for (const c of constraints) {
    if (!c.binding) continue;
    const cols = c.columns.filter(Boolean);
    switch (c.kind) {
      case "outcome":
        if (cols.length > 0) target = cols.join(", ");
        break;
      case "positive_class":
        if (c.value !== null && c.value !== undefined && String(c.value).trim()) {
          positiveClass = String(c.value).trim();
        }
        break;
      case "split_by_group":
        if (cols.length > 0) groupBy = cols.join(", ");
        break;
      case "time_index":
        if (cols.length > 0) timeOrder = cols.join(", ");
        break;
      case "keep_row_order":
        chronological = true;
        if (!timeOrder && cols.length > 0) timeOrder = cols.join(", ");
        break;
      case "forbidden_column":
        for (const col of cols) excluded.add(col);
        reasons.add(excludedReason(c.value));
        if (cols.length === 0 && c.rule) other.add(c.rule);
        break;
      case "sealed_part":
        if (!sealed && c.rule) other.add(c.rule);
        break;
      default: {
        const label = cols.length > 0 ? `${cols.join(", ")} — ${c.rule}` : c.rule;
        if (label) other.add(label);
        break;
      }
    }
  }

  return {
    target,
    positiveClass,
    groupBy,
    timeOrder,
    chronological,
    excludedColumns: Array.from(excluded),
    excludedWhy: Array.from(reasons).filter(Boolean).join(" ") || null,
    otherRules: Array.from(other),
  };
}

function SetupRow({
  icon,
  label,
  value,
  note,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-3 py-2.5">
      <div className="flex min-w-0 items-start gap-2">
        <span aria-hidden className="mt-0.5 shrink-0 text-muted-foreground">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="font-medium text-foreground text-xs">{label}</p>
          {note && <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">{note}</p>}
        </div>
      </div>
      <Badge variant="secondary" className="shrink-0 font-mono text-[11px]">
        {value}
      </Badge>
    </div>
  );
}

/** Plain-English summary of what data, protection, and modeling rules govern this run. */
export function StewardContextTab({ context }: { context: StewardContext }) {
  const rules = context.rules;
  const hasStructuredSetup =
    rules !== undefined &&
    (Boolean(rules.target) || Boolean(rules.timeOrder) || Boolean(rules.chronological) || Boolean(rules.groupBy));
  const excludedColumns = rules?.excludedColumns ?? [];
  const remainingRules = rules ? (rules.otherRules ?? []) : context.locks;

  return (
    <div className="flex flex-col gap-3.5 p-3.5">
      {/* Dataset & data protection */}
      <div className="flex flex-col gap-2">
        <div>
          <p className="font-medium text-[11px] text-muted-foreground">Dataset</p>
          <p className="mt-0.5 break-words font-semibold text-foreground text-sm">
            {context.version ?? "Not chosen yet"}
          </p>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border/70 bg-muted/35 px-3 py-2">
          <div className="flex items-center gap-1.5 font-medium text-xs">
            {context.sealed && context.keptWasRead ? (
              <>
                <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="text-amber-800 dark:text-amber-300">Rows kept aside, already looked at</span>
              </>
            ) : context.sealed ? (
              <>
                <ShieldCheck aria-hidden className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-800 dark:text-emerald-300">Rows kept aside for the final test</span>
              </>
            ) : (
              <>
                <Lock aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="text-muted-foreground">No holdout seal yet</span>
              </>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground leading-snug">
            {context.sealed && context.keptWasRead
              ? "They can confirm nothing new. A test that confirms needs new rows."
              : context.sealed
                ? "Confirmation rows stay hidden during exploration and are read once for final checks."
                : "All rows are currently visible during exploration."}
          </p>
        </div>
      </div>

      {/* Structured study rules */}
      {hasStructuredSetup && rules && (
        <div className="flex flex-col gap-1.5">
          <p className="font-medium text-[11px] text-muted-foreground">How your data is modeled</p>
          <div className="divide-y divide-border/60 rounded-xl border border-border/70 bg-muted/25">
            {rules.target && (
              <SetupRow
                icon={<Target className="size-3.5" />}
                label="Target to predict"
                value={rules.target}
                note={rules.positiveClass ? `Positive class: ${rules.positiveClass}` : "The outcome column to explain"}
              />
            )}
            {(Boolean(rules.timeOrder) || Boolean(rules.chronological)) && (
              <SetupRow
                icon={<CalendarClock className="size-3.5" />}
                label="Time order"
                value={rules.timeOrder ?? "Row order"}
                note={
                  rules.chronological
                    ? "No shuffling — validate on newer rows only"
                    : "Rows are ordered chronologically"
                }
              />
            )}
            {rules.groupBy && (
              <SetupRow
                icon={<Users className="size-3.5" />}
                label="Keep groups together"
                value={rules.groupBy}
                note="A rule for every split: one entity, one side"
              />
            )}
          </div>
        </div>
      )}

      {/* Excluded leakage columns */}
      {excludedColumns.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 font-medium text-[11px] text-muted-foreground">
              <Ban aria-hidden className="size-3" />
              Excluded from predictors
            </p>
            <span className="font-mono text-[11px] text-muted-foreground">{excludedColumns.length}</span>
          </div>
          <div className="flex flex-col gap-1.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2.5 dark:border-amber-400/25 dark:bg-amber-400/[0.08]">
            <div className="flex flex-wrap gap-1.5">
              {excludedColumns.map((col) => (
                <Badge
                  key={col}
                  variant="outline"
                  className="border-amber-500/30 bg-background font-mono text-[11px] text-foreground dark:border-amber-400/30"
                >
                  {col}
                </Badge>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground leading-snug">
              {rules?.excludedWhy ?? "Known only after the outcome, so using it would give the answer away."}
            </p>
          </div>
        </div>
      )}

      {/* Remaining / fallback rules */}
      {remainingRules.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="font-medium text-[11px] text-muted-foreground">
            {hasStructuredSetup || excludedColumns.length > 0 ? "Additional rules" : "Locked rules"}
          </p>
          <ul className="flex flex-col gap-1.5 rounded-xl border border-border/70 bg-muted/25 px-3 py-2 text-xs leading-relaxed">
            {remainingRules.map((rule, index) => (
              <li key={`${index}-${rule}`} className="flex items-start gap-1.5">
                <span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/60" />
                <span className="min-w-0">{rule}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
