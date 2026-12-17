"use client";

import { useState } from "react";

import { cn } from "cn";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FileText,
  Info,
  ShieldAlert,
  Sparkles,
  TriangleAlert,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { dswTone } from "../../studio-tone";
import { summarizeQuestionRefs } from "../../timeline-reducer";
import {
  type DistributionChangeSummary,
  type DistributionHighlight,
  findingRefKey,
  formatCheckLabel,
  formatEvidenceType,
  formatExecutionMode,
  formatFindingKindLabel,
  formatPercent,
  formatSignedDelta,
  formatStepTier,
  type ImpactEvidenceRef,
  type ImpactProvenance,
  summarizeDistributionChange,
  summarizeFindingChanges,
} from "./impact-view-helpers";
import {
  type ColumnSummary,
  type FindingRef,
  formatNumber,
  type ImpactSummary,
  impactIsEmpty,
  summarizeLocality,
  type Tone,
} from "./treat-model";

export interface ImpactViewProps {
  impact: ImpactSummary;
  beforeLabel?: string;
  afterLabel?: string;
  /** Row scope reported by the API preview (`exploration` or `all`). */
  part?: "exploration" | "all";
  /** Optional row-locality signal from `StepPreviewResult.locality`. */
  locality?: Record<string, unknown> | null;
  /** Optional evidence references supporting why this step is grounded (never fabricated). */
  evidence?: readonly ImpactEvidenceRef[];
  /** Optional cleaning governance & provenance metadata when provided by API. */
  provenance?: ImpactProvenance | null;
  /** Compact stacked layout suited for narrow side rails and docked decision trays. */
  compact?: boolean;
}

const VISIBLE_COLUMNS_DEFAULT = 6;
const VISIBLE_DISTRIBUTIONS_COMPACT = 3;

function highlightClass(tone: DistributionHighlight["tone"]): string {
  if (tone === "attention") return dswTone.attention;
  if (tone === "complete") return dswTone.complete;
  return "border-border bg-muted/60 text-muted-foreground";
}

function statToneClass(tone: "neutral" | "attention" | "complete"): string {
  if (tone === "attention") return "border-amber-500/35 bg-amber-500/[0.06]";
  if (tone === "complete") return "border-emerald-500/30 bg-emerald-500/[0.05]";
  return "bg-muted/20";
}

function findingCountClass(count: number, isGone: boolean): string {
  if (count === 0) return "text-muted-foreground";
  return isGone ? dswTone.complete : dswTone.attention;
}

function localityToneClass(tone: Tone): string {
  if (tone === "done") return dswTone.complete;
  if (tone === "needs_you") return dswTone.attention;
  if (tone === "error") return dswTone.rejected;
  return "border-border bg-muted/30 text-muted-foreground";
}

function Stat({
  label,
  value,
  hint,
  tone = "neutral",
  extra,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "neutral" | "attention" | "complete";
  extra?: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5 rounded-lg border px-2.5 py-2", statToneClass(tone))}>
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className="break-words font-mono font-semibold text-foreground text-sm tabular-nums">{value}</span>
      {hint && <span className="break-words text-[11px] text-muted-foreground leading-snug">{hint}</span>}
      {extra}
    </div>
  );
}

function SummaryCell({ summary }: { summary: ColumnSummary | null }) {
  if (!summary) return <span className="text-muted-foreground text-xs">—</span>;
  const missingPct = formatPercent(summary.missing, summary.n);
  return (
    <div className="flex min-w-0 flex-col gap-0.5 font-mono text-[11px] tabular-nums">
      <span className="break-words text-foreground">
        n {formatNumber(summary.n)} · missing {formatNumber(summary.missing)}
        {missingPct ? ` (${missingPct})` : ""}
      </span>
      {summary.mean !== null && (
        <span className="break-words text-muted-foreground">
          mean {formatNumber(summary.mean)} · sd {formatNumber(summary.sd)}
        </span>
      )}
      {summary.quantiles && (
        <span className="break-words text-muted-foreground">
          min/Q1/med/Q3/max {summary.quantiles.map((q) => formatNumber(q)).join(" / ")}
        </span>
      )}
      {summary.distinct !== null && (
        <span className="text-muted-foreground">{formatNumber(summary.distinct)} distinct</span>
      )}
      {summary.top.length > 0 && (
        <span className="break-words text-muted-foreground">
          {summary.top.map((t) => `${t.level} (${formatNumber(t.count)})`).join(" · ")}
        </span>
      )}
    </div>
  );
}

function DeltaBadges({ change }: { change: DistributionChangeSummary }) {
  if (change.highlights.length === 0) {
    return (
      <Badge variant="outline" className="font-normal text-[10.5px] text-muted-foreground">
        No measured shift
      </Badge>
    );
  }
  return (
    <div className="flex flex-wrap gap-1">
      {change.highlights.map((item) => (
        <Badge
          key={item.key}
          variant="outline"
          className={cn("font-mono text-[10.5px] tabular-nums", highlightClass(item.tone))}
        >
          {item.label}
        </Badge>
      ))}
    </div>
  );
}

function DistributionCard({
  column,
  before,
  after,
  change,
  beforeLabel,
  afterLabel,
}: {
  column: string;
  before: ColumnSummary | null;
  after: ColumnSummary | null;
  change: DistributionChangeSummary;
  beforeLabel: string;
  afterLabel: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card/60 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="min-w-0 break-all font-mono font-medium text-foreground text-xs">{column}</span>
        <DeltaBadges change={change} />
      </div>
      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-0.5 rounded-md bg-muted/30 px-2 py-1.5">
          <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">{beforeLabel}</span>
          <SummaryCell summary={before} />
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 rounded-md bg-muted/30 px-2 py-1.5">
          <span className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">{afterLabel}</span>
          <SummaryCell summary={after} />
        </div>
      </div>
    </div>
  );
}

function FindingList({
  title,
  items,
  tone,
  helperNote,
}: {
  title: string;
  items: readonly FindingRef[];
  tone: "gone" | "new";
  helperNote?: string;
}) {
  const isGone = tone === "gone";
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-lg border p-2.5",
        !isGone && items.length > 0 ? "border-amber-500/35 bg-amber-500/[0.05]" : "bg-muted/15",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground text-xs">
          {isGone ? (
            <CheckCircle2 className={cn("size-3.5 shrink-0", dswTone.completeIcon)} aria-hidden="true" />
          ) : (
            <Sparkles
              className={cn("size-3.5 shrink-0", items.length > 0 ? dswTone.attentionIcon : "text-muted-foreground")}
              aria-hidden="true"
            />
          )}
          <span className="truncate">{title}</span>
        </span>
        <Badge
          variant="outline"
          className={cn("font-mono text-[10.5px] tabular-nums", findingCountClass(items.length, isGone))}
        >
          {items.length}
        </Badge>
      </div>
      {items.length === 0 ? (
        <span className="text-muted-foreground text-xs">None</span>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map((f) => (
            <li key={findingRefKey(f)} className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
              <Badge
                variant="outline"
                className={cn("font-mono text-[10px]", isGone ? dswTone.complete : dswTone.attention)}
              >
                {formatFindingKindLabel(f.kind)}
              </Badge>
              <span className="min-w-0 break-all font-mono text-[11px] text-foreground">
                {f.columns.length > 0 ? f.columns.join(", ") : "table"}
              </span>
              <span className="text-[11px] text-muted-foreground">· {formatCheckLabel(f.check)}</span>
            </li>
          ))}
        </ul>
      )}
      {helperNote && items.length > 0 && <p className="text-[11px] text-muted-foreground leading-snug">{helperNote}</p>}
    </div>
  );
}

function LocalityNotice({ locality, stepClass }: { locality: Record<string, unknown>; stepClass?: string }) {
  const summary = summarizeLocality(locality, stepClass);
  return (
    <div
      className={cn(
        "flex min-w-0 items-start gap-2 rounded-lg border px-2.5 py-2 text-xs",
        localityToneClass(summary.tone),
      )}
    >
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium leading-snug">{summary.title}</span>
        {summary.detail && <span className="break-words text-[11px] opacity-90">{summary.detail}</span>}
      </div>
    </div>
  );
}

function EvidenceAndProvenanceBlock({
  evidence,
  provenance,
}: {
  evidence?: readonly ImpactEvidenceRef[];
  provenance?: ImpactProvenance | null;
}) {
  const hasEvidence = Boolean(evidence && evidence.length > 0);
  const hasProvenanceDetails =
    provenance &&
    [
      provenance.actor,
      provenance.beforeHash,
      provenance.afterHash,
      provenance.recipeVersion,
      provenance.limitation,
      provenance.assumptionBased,
    ].some(Boolean);
  if (!hasEvidence && !hasProvenanceDetails) return null;

  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border bg-muted/20 p-2.5">
      {hasEvidence && evidence && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground text-xs">
            <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            Evidence on record
          </span>
          <ul className="flex flex-col gap-1.5">
            {evidence.map((item) => {
              const typeLabel = formatEvidenceType(item.evidenceType);
              const sourceLabel = item.source ? (summarizeQuestionRefs([item.source])[0] ?? null) : null;
              return (
                <li
                  key={item.id ?? `${item.source ?? "ev"}:${item.label ?? ""}:${item.summary}`}
                  className="flex min-w-0 flex-col gap-0.5 rounded-md bg-background/80 px-2.5 py-1.5 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {typeLabel && (
                      <Badge variant="outline" className={cn("text-[10px]", dswTone.data)}>
                        {typeLabel}
                      </Badge>
                    )}
                    {sourceLabel && (
                      <span className="break-all font-mono text-[11px] text-muted-foreground">{sourceLabel}</span>
                    )}
                    {item.label && <span className="font-medium text-foreground">{item.label}</span>}
                  </div>
                  <p className="break-words text-foreground/90 leading-snug">{item.summary}</p>
                  {item.quote && (
                    <blockquote className="border-border border-l-2 pl-2 text-[11px] text-muted-foreground italic">
                      “{item.quote}”
                    </blockquote>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {hasEvidence && hasProvenanceDetails && <Separator />}

      {hasProvenanceDetails && provenance && (
        <div className="flex min-w-0 flex-col gap-1.5 text-[11px]">
          {provenance.assumptionBased && (
            <div className={cn("flex items-start gap-1.5 rounded-md border px-2 py-1.5", dswTone.attention)}>
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span className="leading-snug">
                Assumption-based change: carries an assumption limitation and should be checked for sensitivity.
              </span>
            </div>
          )}
          {provenance.limitation && (
            <p className="break-words text-muted-foreground leading-snug">
              <strong className="font-medium text-foreground">Limitation: </strong>
              {provenance.limitation}
            </p>
          )}
          {(Boolean(provenance.actor) || Boolean(provenance.recipeVersion)) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-muted-foreground">
              {provenance.actor && <span>actor: {provenance.actor}</span>}
              {provenance.recipeVersion && <span>recipe: {provenance.recipeVersion}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Counts and column-level summaries of what a change did: rows dropped or added, cells changed (and made
 * missing), columns added or removed, before/after summaries with explicit deltas, and predicted finding
 * consequences. Never renders raw source rows.
 */
export function ImpactView({
  impact,
  beforeLabel = "Before",
  afterLabel = "After",
  part,
  locality,
  evidence,
  provenance,
  compact = false,
}: ImpactViewProps) {
  const [showAllColumns, setShowAllColumns] = useState(false);
  const [showAllDistributions, setShowAllDistributions] = useState(false);

  const empty = impactIsEmpty(impact);
  const rowDelta = formatSignedDelta(impact.rowsBefore, impact.rowsAfter);
  const droppedPct = formatPercent(impact.rowsDropped, impact.rowsBefore);
  const rowsChangedPct = formatPercent(impact.rowsChanged, impact.rowsBefore);
  const missingSharePct = formatPercent(impact.cellsToMissing, impact.cellsChanged);
  const findingChanges = summarizeFindingChanges(impact.findingsGone, impact.findingsNew);

  const distributionChanges = impact.distributions.map((d) => ({
    dist: d,
    change: summarizeDistributionChange(d),
  }));

  const stepTierLabel = formatStepTier(provenance?.stepClass);
  const modeLabel = formatExecutionMode(provenance?.mode);
  const hasMetadataBadges = [
    part,
    stepTierLabel,
    modeLabel,
    provenance?.reversible != null,
    provenance?.assumptionBased,
  ].some(Boolean);

  const hasLocality = Boolean(locality && Object.keys(locality).length > 0);
  const maxCells = Math.max(...impact.cellsByColumn.map((entry) => entry.cells), 1);

  const headColumns = impact.cellsByColumn.slice(0, VISIBLE_COLUMNS_DEFAULT);
  const extraColumns = impact.cellsByColumn.slice(VISIBLE_COLUMNS_DEFAULT);

  const headDistributions = compact ? distributionChanges.slice(0, VISIBLE_DISTRIBUTIONS_COMPACT) : distributionChanges;
  const extraDistributions = compact ? distributionChanges.slice(VISIBLE_DISTRIBUTIONS_COMPACT) : [];

  const rowsValue =
    impact.rowsBefore !== null && impact.rowsAfter !== null
      ? `${formatNumber(impact.rowsBefore)} → ${formatNumber(impact.rowsAfter)}`
      : "—";
  const rowsHintParts = [
    rowDelta.direction !== "flat" && rowDelta.text
      ? `${rowDelta.text}${droppedPct && impact.rowsDropped > 0 ? ` (${droppedPct} dropped)` : ""}`
      : null,
    `${formatNumber(impact.rowsDropped)} dropped · ${formatNumber(impact.rowsAdded)} added`,
  ].filter(Boolean);

  const renderColumnCellRow = (entry: { column: string; cells: number }) => {
    const share = formatPercent(entry.cells, impact.cellsChanged);
    return (
      <li
        key={entry.column}
        className={cn(
          "flex min-w-0 flex-col gap-1 text-xs",
          !compact && "sm:grid sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] sm:items-center sm:gap-2",
        )}
      >
        <div className={cn("flex min-w-0 items-center justify-between gap-2", !compact && "sm:contents")}>
          <span className="min-w-0 truncate font-mono text-foreground">{entry.column}</span>
          <span
            className={cn(
              "shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums",
              !compact && "sm:order-3",
            )}
          >
            {formatNumber(entry.cells)}
            {share ? ` (${share})` : ""}
          </span>
        </div>
        <span
          className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", !compact && "sm:order-2")}
          aria-hidden="true"
        >
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${Math.max(4, (entry.cells / maxCells) * 100)}%` }}
          />
        </span>
      </li>
    );
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {hasMetadataBadges && (
        <div className="flex flex-wrap items-center gap-1.5">
          {part && (
            <Badge variant="outline" className="text-[10.5px]">
              {part === "exploration" ? "Exploration split" : "All rows"}
            </Badge>
          )}
          {stepTierLabel && (
            <Badge
              variant="outline"
              className={cn("text-[10.5px]", provenance?.stepClass === "rows" ? dswTone.attention : dswTone.analysis)}
            >
              Tier: {stepTierLabel}
            </Badge>
          )}
          {modeLabel && (
            <Badge variant="secondary" className="text-[10.5px]">
              Mode: {modeLabel}
            </Badge>
          )}
          {provenance?.reversible === true && (
            <Badge variant="outline" className={cn("text-[10.5px]", dswTone.complete)}>
              Reversible
            </Badge>
          )}
          {provenance?.reversible === false && (
            <Badge variant="outline" className={cn("text-[10.5px]", dswTone.attention)}>
              Irreversible
            </Badge>
          )}
          {provenance?.assumptionBased && (
            <Badge variant="outline" className={cn("text-[10.5px]", dswTone.attention)}>
              Assumption-based
            </Badge>
          )}
        </div>
      )}

      {impact.outcomeTouched && (
        <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle className="text-xs">Outcome column affected</AlertTitle>
          <AlertDescription className="text-amber-900/90 text-xs dark:text-amber-200/90">
            This change touches the outcome column. Approving it requires a reason on record.
          </AlertDescription>
        </Alert>
      )}

      {hasLocality && locality && <LocalityNotice locality={locality} stepClass={provenance?.stepClass} />}

      <div className={cn("grid grid-cols-1 gap-2 min-[360px]:grid-cols-2", !compact && "sm:grid-cols-4")}>
        <Stat
          label="Rows"
          value={rowsValue}
          hint={rowsHintParts.join(" · ")}
          tone={impact.rowsDropped > 0 ? "attention" : "neutral"}
        />
        <Stat
          label="Rows changed"
          value={formatNumber(impact.rowsChanged)}
          hint={rowsChangedPct ? `${rowsChangedPct} of ${beforeLabel.toLowerCase()} rows` : undefined}
        />
        <Stat
          label="Cells changed"
          value={formatNumber(impact.cellsChanged)}
          hint={`${formatNumber(impact.cellsToMissing)} became missing${missingSharePct && impact.cellsToMissing > 0 ? ` (${missingSharePct})` : ""}`}
          tone={impact.cellsToMissing > 0 ? "attention" : "neutral"}
        />
        <Stat
          label="Columns"
          value={`+${impact.columnsAdded.length} / −${impact.columnsRemoved.length}`}
          extra={
            impact.columnsAdded.length > 0 || impact.columnsRemoved.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {impact.columnsAdded.map((col) => (
                  <Badge
                    key={`add-${col}`}
                    variant="outline"
                    className={cn("max-w-full truncate font-mono text-[10px]", dswTone.complete)}
                  >
                    +{col}
                  </Badge>
                ))}
                {impact.columnsRemoved.map((col) => (
                  <Badge
                    key={`rm-${col}`}
                    variant="outline"
                    className={cn("max-w-full truncate font-mono text-[10px]", dswTone.rejected)}
                  >
                    −{col}
                  </Badge>
                ))}
              </div>
            ) : undefined
          }
        />
      </div>

      {empty && (
        <p className="text-muted-foreground text-xs">
          This change leaves every measured cell, row and column as it was.
        </p>
      )}

      <EvidenceAndProvenanceBlock evidence={evidence} provenance={provenance} />

      {impact.cellsByColumn.length > 0 && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground text-xs">Cells changed by column</span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {impact.cellsByColumn.length} {impact.cellsByColumn.length === 1 ? "column" : "columns"}
            </span>
          </div>
          <ul className="flex flex-col gap-1.5">{headColumns.map(renderColumnCellRow)}</ul>
          {extraColumns.length > 0 && (
            <Collapsible open={showAllColumns} onOpenChange={setShowAllColumns} className="flex flex-col gap-1.5">
              <CollapsibleContent>
                <ul className="flex flex-col gap-1.5">{extraColumns.map(renderColumnCellRow)}</ul>
              </CollapsibleContent>
              <CollapsibleTrigger asChild>
                <Button type="button" variant="ghost" size="xs" className="self-start text-muted-foreground">
                  <ChevronDown data-icon="inline-start" className={cn(showAllColumns && "rotate-180")} />
                  {showAllColumns
                    ? "Show fewer columns"
                    : `Show ${extraColumns.length} more ${extraColumns.length === 1 ? "column" : "columns"}`}
                </Button>
              </CollapsibleTrigger>
            </Collapsible>
          )}
        </div>
      )}

      {distributionChanges.length > 0 && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground text-xs">
              Column summaries ({beforeLabel} → {afterLabel})
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {distributionChanges.length} {distributionChanges.length === 1 ? "column" : "columns"}
            </span>
          </div>

          {!compact && (
            <div className="hidden overflow-x-auto rounded-lg border sm:block">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Column</TableHead>
                    <TableHead>{beforeLabel}</TableHead>
                    <TableHead className="w-6" aria-label="Direction" />
                    <TableHead>{afterLabel}</TableHead>
                    <TableHead>Change</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {distributionChanges.map(({ dist, change }) => (
                    <TableRow key={dist.column}>
                      <TableCell className="align-top font-mono font-medium">{dist.column}</TableCell>
                      <TableCell className="whitespace-normal align-top">
                        <SummaryCell summary={dist.before} />
                      </TableCell>
                      <TableCell className="align-top">
                        <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                      </TableCell>
                      <TableCell className="whitespace-normal align-top">
                        <SummaryCell summary={dist.after} />
                      </TableCell>
                      <TableCell className="whitespace-normal align-top">
                        <DeltaBadges change={change} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          <div className={cn("flex min-w-0 flex-col gap-2", !compact && "sm:hidden")}>
            {headDistributions.map(({ dist, change }) => (
              <DistributionCard
                key={dist.column}
                column={dist.column}
                before={dist.before}
                after={dist.after}
                change={change}
                beforeLabel={beforeLabel}
                afterLabel={afterLabel}
              />
            ))}
            {extraDistributions.length > 0 && (
              <Collapsible
                open={showAllDistributions}
                onOpenChange={setShowAllDistributions}
                className="flex flex-col gap-2"
              >
                <CollapsibleContent className="flex flex-col gap-2">
                  {extraDistributions.map(({ dist, change }) => (
                    <DistributionCard
                      key={dist.column}
                      column={dist.column}
                      before={dist.before}
                      after={dist.after}
                      change={change}
                      beforeLabel={beforeLabel}
                      afterLabel={afterLabel}
                    />
                  ))}
                </CollapsibleContent>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="ghost" size="xs" className="self-start text-muted-foreground">
                    <ChevronDown data-icon="inline-start" className={cn(showAllDistributions && "rotate-180")} />
                    {showAllDistributions
                      ? "Hide extra columns"
                      : `Show ${extraDistributions.length} more ${extraDistributions.length === 1 ? "column" : "columns"}`}
                  </Button>
                </CollapsibleTrigger>
              </Collapsible>
            )}
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-foreground text-xs">Predicted finding changes</span>
          {findingChanges.hasAny && (
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {findingChanges.resolvedCount} expected to resolve · {findingChanges.predictedNewCount} predicted new
            </span>
          )}
        </div>
        <div className={cn("grid grid-cols-1 gap-2", !compact && "sm:grid-cols-2")}>
          <FindingList title="Findings expected to resolve" items={findingChanges.gone} tone="gone" />
          <FindingList
            title="Predicted new findings"
            items={findingChanges.predictedNew}
            tone="new"
            helperNote="Recorded as accepted consequences of this step if approved; unpredicted findings remain open."
          />
        </div>
      </div>
    </div>
  );
}
