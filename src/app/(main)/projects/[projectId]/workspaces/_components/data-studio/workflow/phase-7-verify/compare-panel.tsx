"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowLeftRight, CheckCircle2, ChevronDown, GitCompareArrows, RefreshCw, UserCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useDswJob } from "@/hooks/use-dsw-job";
import { type CleanVersionItem, type CompareVersionsResult, dswVerifyCompare } from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import { describeTreatError } from "../phase-5-treat/treat-errors";
import { versionLabel } from "../phase-5-treat/treat-model";
import { type CompareView, viewCompare } from "./verify-model";

const numFmt = new Intl.NumberFormat("en-US");

interface UnifiedDiffStep {
  key: string;
  side: "a" | "b";
  stepLabel: string;
  rawStep: string;
  reason: string | null;
  findings: { check: string; kind: string; columns: string[] }[];
  proposedBy: string | null;
  reviewer: string | null;
  reviewReason: string | null;
}

function humanizeStepLabel(raw: string): string {
  const match = /^([a-z0-9_]+)\((.+)\)$/i.exec(raw.trim());
  if (match) {
    const kind = match[1].replaceAll("_", " ");
    const prettyKind = kind.charAt(0).toUpperCase() + kind.slice(1);
    return `${prettyKind} · ${match[2]}`;
  }
  const cleaned = raw.replaceAll("_", " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : raw;
}

function humanizeActor(actor: string | null): string | null {
  if (!actor) return null;
  const trimmed = actor.trim();
  if (!trimmed) return null;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(trimmed)) return "Researcher";
  if (trimmed === "agent" || trimmed === "assistant") return "Data agent";
  if (trimmed === "steward") return "Steward";
  return trimmed;
}

function mergeDiffSteps(view: CompareView): UnifiedDiffStep[] {
  const map = new Map<string, UnifiedDiffStep>();

  const ensure = (side: "a" | "b", rawStep: string): UnifiedDiffStep => {
    const key = `${side}:${rawStep}`;
    const existing = map.get(key);
    if (existing) return existing;
    const created: UnifiedDiffStep = {
      key,
      side,
      stepLabel: humanizeStepLabel(rawStep),
      rawStep,
      reason: null,
      findings: [],
      proposedBy: null,
      reviewer: null,
      reviewReason: null,
    };
    map.set(key, created);
    return created;
  };

  for (const s of view.onlyInB) ensure("b", s);
  for (const s of view.onlyInA) ensure("a", s);

  // Attach `why` and `who` entries (matching by exact step or positional fallback when backend returns UUIDs in why/who vs kind(col) in steps)
  const attachEntry = (
    sideRaw: string,
    stepKey: string,
    indexInSide: number,
    updater: (target: UnifiedDiffStep) => void,
  ) => {
    const side: "a" | "b" = sideRaw === "a" ? "a" : "b";
    const exact = map.get(`${side}:${stepKey}`);
    if (exact) {
      updater(exact);
      return;
    }
    const sideSteps = Array.from(map.values()).filter((item) => item.side === side);
    const positional = sideSteps[indexInSide];
    if (positional) {
      updater(positional);
      return;
    }
    updater(ensure(side, stepKey));
  };

  const whySideCounts = { a: 0, b: 0 };
  for (const entry of view.why) {
    const side: "a" | "b" = entry.side === "a" ? "a" : "b";
    const idx = whySideCounts[side];
    whySideCounts[side] += 1;
    attachEntry(side, entry.step, idx, (target) => {
      if (entry.reason) target.reason = entry.reason;
      if (entry.findings.length > 0) target.findings = entry.findings;
    });
  }

  const whoSideCounts = { a: 0, b: 0 };
  for (const entry of view.who) {
    const side: "a" | "b" = entry.side === "a" ? "a" : "b";
    const idx = whoSideCounts[side];
    whoSideCounts[side] += 1;
    attachEntry(side, entry.step, idx, (target) => {
      target.proposedBy = entry.proposedBy;
      target.reviewer = entry.reviewer;
      target.reviewReason = entry.reviewReason;
    });
  }

  // Show additions in B first, then removals/only-in-A
  return Array.from(map.values()).sort((x, y) => (x.side === y.side ? 0 : x.side === "b" ? -1 : 1));
}

function CompareResult({ view, aName, bName }: { view: CompareView; aName: string; bName: string }) {
  const diffSteps = useMemo(() => mergeDiffSteps(view), [view]);
  const impact = view.impact;
  const rowsDelta =
    impact.rowsBefore !== null && impact.rowsAfter !== null ? impact.rowsAfter - impact.rowsBefore : null;
  const columnsAdded = impact.columnsAdded;
  const columnsRemoved = impact.columnsRemoved;
  const colsChanged = columnsAdded.length + columnsRemoved.length;

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      {/* 1. Impact KPI Strip */}
      <div className="grid grid-cols-3 gap-2">
        <div className="flex flex-col gap-0.5 rounded-xl border border-border/80 bg-card px-3 py-2.5">
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Cells changed</span>
          <span
            className={cn(
              "font-mono font-semibold text-base tabular-nums",
              impact.cellsChanged > 0 ? "text-teal-700 dark:text-teal-300" : "text-foreground",
            )}
          >
            {numFmt.format(impact.cellsChanged)}
          </span>
          <span className="text-[10.5px] text-muted-foreground">exploration split</span>
        </div>

        <div className="flex flex-col gap-0.5 rounded-xl border border-border/80 bg-card px-3 py-2.5">
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Rows</span>
          <span className="font-mono font-semibold text-base text-foreground tabular-nums">
            {rowsDelta === null
              ? "—"
              : rowsDelta === 0
                ? "Unchanged"
                : `${rowsDelta > 0 ? "+" : ""}${numFmt.format(rowsDelta)}`}
          </span>
          <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
            {impact.rowsBefore !== null && impact.rowsAfter !== null
              ? `${numFmt.format(impact.rowsBefore)} → ${numFmt.format(impact.rowsAfter)}`
              : "no row change"}
          </span>
        </div>

        <div className="flex flex-col gap-0.5 rounded-xl border border-border/80 bg-card px-3 py-2.5">
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Columns</span>
          <span className="font-mono font-semibold text-base text-foreground tabular-nums">
            {colsChanged === 0 ? "Unchanged" : `${colsChanged} changed`}
          </span>
          <span className="text-[10.5px] text-muted-foreground">
            {colsChanged === 0
              ? "same schema"
              : [
                  columnsAdded.length > 0 ? `+${columnsAdded.length} added` : null,
                  columnsRemoved.length > 0 ? `-${columnsRemoved.length} dropped` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </span>
        </div>
      </div>

      {(columnsAdded.length > 0 || columnsRemoved.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {columnsAdded.map((col) => (
            <Badge
              key={`add:${col}`}
              variant="outline"
              className="border-emerald-600/30 bg-emerald-500/10 font-mono text-[10.5px] text-emerald-800 dark:border-emerald-400/35 dark:text-emerald-300"
            >
              + {col}
            </Badge>
          ))}
          {columnsRemoved.map((col) => (
            <Badge
              key={`drop:${col}`}
              variant="outline"
              className="border-rose-600/30 bg-rose-500/10 font-mono text-[10.5px] text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
            >
              − {col}
            </Badge>
          ))}
        </div>
      )}

      {/* 2. Unified Step Changes (merges What differs + Why + Who approved) */}
      <section aria-label="Step differences" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
            Recipe changes ({diffSteps.length})
          </span>
          <span className="font-mono text-[10.5px] text-muted-foreground">
            {aName} → {bName}
          </span>
        </div>

        {diffSteps.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/80 bg-muted/20 px-3.5 py-3 text-muted-foreground text-xs">
            No recipe step differences recorded between {aName} and {bName}.
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {diffSteps.map((step) => {
              const isAddedInB = step.side === "b";
              const proposer = humanizeActor(step.proposedBy);
              const reviewer = humanizeActor(step.reviewer);
              return (
                <li
                  key={step.key}
                  className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{step.stepLabel}</span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "h-5 px-1.5 font-mono text-[10px]",
                        isAddedInB
                          ? "border-teal-700/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                          : "border-amber-600/30 bg-amber-500/10 text-amber-900 dark:border-amber-400/35 dark:text-amber-200",
                      )}
                    >
                      {isAddedInB ? `Added in ${bName}` : `Only in ${aName}`}
                    </Badge>
                  </div>

                  {step.reason && <p className="text-foreground/90 leading-relaxed">{step.reason}</p>}

                  {step.findings.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground">Addresses:</span>
                      {step.findings.map((f, idx) => (
                        <Badge
                          key={`${f.check}:${f.kind}:${idx}`}
                          variant="secondary"
                          className="h-5 px-1.5 font-mono text-[10px]"
                        >
                          {f.kind.replaceAll("_", " ")}
                          {f.columns.length > 0 ? ` · ${f.columns.join(", ")}` : ""}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {(proposer ?? reviewer) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-border/60 border-t pt-2 text-[11px] text-muted-foreground">
                      {proposer && (
                        <span className="inline-flex items-center gap-1">
                          <UserCheck className="size-3 shrink-0" aria-hidden />
                          Proposed by <strong className="font-medium text-foreground">{proposer}</strong>
                        </span>
                      )}
                      {reviewer && (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="size-3 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
                          Approved by <strong className="font-medium text-foreground">{reviewer}</strong>
                        </span>
                      )}
                      {step.reviewReason && <span className="italic">“{step.reviewReason}”</span>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <p className="text-[11px] text-muted-foreground leading-relaxed">
        Measured on exploration rows only. Sealed confirmation rows and outcome relations are never compared here.
      </p>

      {view.text.length > 0 && (
        <Collapsible className="rounded-lg border border-border/70 bg-background/60 px-3 py-1.5 text-xs">
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="group h-7 w-full justify-between px-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
            >
              <span>Technical diff summary</span>
              <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="border-border/60 border-t pt-2 pb-1">
            <ul className="flex flex-col gap-1 font-mono text-[11px] text-muted-foreground">
              {view.text.map((t) => (
                <li key={t} className="break-words">
                  {t}
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

export function ComparePanel({
  projectId,
  workspaceId,
  datasetId,
  versions,
  canWrite,
  embedded = false,
}: {
  projectId: string;
  workspaceId: string;
  datasetId?: string | null;
  versions: CleanVersionItem[];
  canWrite: boolean;
  /** When true (e.g. inside right sidebar or Dialog), omits the outer card chrome & duplicate header. */
  embedded?: boolean;
}) {
  const {
    start: startJob,
    cancel: cancelJob,
    isRunning,
  } = useDswJob<CompareVersionsResult>(projectId, workspaceId, { label: "Compare" });
  const [a, setA] = useState<string>("");
  const [b, setB] = useState<string>("");
  const [view, setView] = useState<{ view: CompareView; aName: string; bName: string } | null>(null);
  const [error, setError] = useState<StudioInlineError | null>(null);
  const cacheRef = useRef<Map<string, { view: CompareView; aName: string; bName: string }>>(new Map());
  const inFlightKeyRef = useRef<string | null>(null);

  const sorted = useMemo(() => [...versions].sort((x, y) => x.number - y.number), [versions]);
  const sortedRef = useRef(sorted);
  sortedRef.current = sorted;
  const selectedA = a || (sorted.length >= 2 ? (sorted[0]?.id ?? "") : "");
  const selectedB = b || (sorted.length >= 2 ? (sorted[sorted.length - 1]?.id ?? "") : "");

  const labelOf = useCallback((id: string) => {
    const found = sortedRef.current.find((v) => v.id === id);
    return found ? versionLabel(found) : id;
  }, []);

  const runCompare = useCallback(
    async (verA: string, verB: string, force = false) => {
      if (!canWrite || !verA || !verB || verA === verB) return;
      const pairKey = `${verA}::${verB}`;
      if (!force) {
        const cached = cacheRef.current.get(pairKey);
        if (cached) {
          setView(cached);
          setError(null);
          return;
        }
        if (inFlightKeyRef.current === pairKey) return;
      }
      inFlightKeyRef.current = pairKey;
      setError(null);
      try {
        const result = await startJob(() =>
          dswVerifyCompare.compareVersions(projectId, workspaceId, { a: verA, b: verB }),
        );
        const computed = { view: viewCompare(result), aName: labelOf(verA), bName: labelOf(verB) };
        cacheRef.current.set(pairKey, computed);
        if (inFlightKeyRef.current === pairKey) {
          setView(computed);
        }
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setError(describeTreatError(e, { area: "compare", projectId, datasetId }));
      } finally {
        if (inFlightKeyRef.current === pairKey) {
          inFlightKeyRef.current = null;
        }
      }
    },
    [canWrite, datasetId, labelOf, projectId, startJob, workspaceId],
  );

  // Auto-run comparison immediately when opened or when the chosen version pair changes
  useEffect(() => {
    if (!canWrite || !selectedA || !selectedB || selectedA === selectedB) return;
    void runCompare(selectedA, selectedB, false);
    return () => {
      inFlightKeyRef.current = null;
      cancelJob();
    };
  }, [canWrite, cancelJob, runCompare, selectedA, selectedB]);

  const handleSwap = () => {
    if (!selectedA || !selectedB || isRunning) return;
    setA(selectedB);
    setB(selectedA);
  };

  const picker = (value: string, onChange: (v: string) => void, label: string, other: string) => (
    <Select value={value} onValueChange={onChange} disabled={isRunning}>
      <SelectTrigger size="sm" aria-label={label} className="h-8 min-w-0 flex-1 bg-background text-xs">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {sorted.map((v) => (
            <SelectItem key={v.id} value={v.id} disabled={v.id === other} className="text-xs">
              {versionLabel(v)} · {v.rows.toLocaleString("en-US")} rows
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );

  const body =
    versions.length < 2 ? (
      <p className="rounded-xl border border-dashed border-border/80 bg-muted/20 px-3.5 py-3 text-muted-foreground text-xs leading-relaxed">
        Only {versions.length === 1 ? versionLabel(sorted[0]) : "0 versions"} recorded so far — approve a cleaning step
        in Treat to create a second version and compare before vs. after.
      </p>
    ) : (
      <>
        <div className="flex items-center gap-1.5 rounded-xl border border-border/80 bg-background/80 p-2">
          {picker(selectedA, setA, "Baseline version", selectedB)}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={isRunning}
            onClick={handleSwap}
            aria-label="Swap compared versions"
            title="Swap versions"
            className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeftRight className="size-3.5" aria-hidden="true" />
          </Button>
          {picker(selectedB, setB, "Compared version", selectedA)}
          {canWrite && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={isRunning || !selectedA || !selectedB || selectedA === selectedB}
              onClick={() => void runCompare(selectedA, selectedB, true)}
              aria-label="Re-run comparison"
              title="Re-run comparison"
              className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
            >
              {isRunning ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" aria-hidden="true" />}
            </Button>
          )}
        </div>
        {!canWrite && (
          <p className="text-muted-foreground text-xs">Only a project contributor can run a version comparison.</p>
        )}
        {error && <StudioErrorAlert error={error} />}
        {isRunning && !view && (
          <div className="flex flex-col gap-2.5" role="status" aria-label="Comparing versions">
            <div className="grid grid-cols-3 gap-2">
              <Skeleton className="h-18 rounded-xl" />
              <Skeleton className="h-18 rounded-xl" />
              <Skeleton className="h-18 rounded-xl" />
            </div>
            <Skeleton className="h-28 w-full rounded-xl" />
          </div>
        )}
        {view && <CompareResult {...view} />}
      </>
    );

  if (embedded) {
    return <div className="flex min-w-0 flex-col gap-3.5">{body}</div>;
  }

  return (
    <section
      aria-label="Version comparison"
      className="flex min-w-0 flex-col gap-3.5 rounded-xl border border-border/80 bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <GitCompareArrows className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <h3 className="font-semibold text-foreground text-xs">Compare clean versions</h3>
            <Badge variant="outline" className="h-5 font-mono text-[10px]">
              {sorted.length} {sorted.length === 1 ? "version" : "versions"}
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Diff cleaning steps, changed exploration cells, rationales, and approvals between any two versions.
          </p>
        </div>
      </div>

      {body}
    </section>
  );
}

/**
 * Compact inline collapsible version comparison hosted directly inside the Step 8 Verify decision gate,
 * avoiding a nested modal dialog on top of the gate.
 */
export function VerifyGateCompareCard({
  projectId,
  workspaceId,
  datasetId,
  versions,
  canWrite,
}: {
  projectId: string;
  workspaceId: string;
  datasetId?: string | null;
  versions: CleanVersionItem[];
  canWrite: boolean;
}) {
  const [open, setOpen] = useState(false);
  const sorted = useMemo(() => [...versions].sort((x, y) => x.number - y.number), [versions]);
  if (sorted.length < 2) return null;

  const first = sorted[0];
  const latest = sorted[sorted.length - 1];
  const label = `Compare ${versionLabel(first)} vs ${versionLabel(latest)}`;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="overflow-hidden rounded-xl border border-border/80 bg-card"
    >
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex min-w-0 items-start gap-2.5">
            <GitCompareArrows className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-1.5 font-medium text-foreground text-xs">
                <span>{label}</span>
                <Badge variant="outline" className="h-4.5 px-1.5 font-normal text-[10px] text-muted-foreground">
                  Optional
                </Badge>
              </span>
              <span className="text-[11px] text-muted-foreground leading-snug">
                Diff cleaning steps, changed exploration cells, and approvals right here
              </span>
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-[11px] text-muted-foreground">
            <span>{open ? "Hide" : "Inspect"}</span>
            <ChevronDown
              className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")}
              aria-hidden="true"
            />
          </span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="border-border/70 border-t bg-muted/15 p-3">
        {open && (
          <ComparePanel
            projectId={projectId}
            workspaceId={workspaceId}
            datasetId={datasetId}
            versions={versions}
            canWrite={canWrite}
            embedded
          />
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
