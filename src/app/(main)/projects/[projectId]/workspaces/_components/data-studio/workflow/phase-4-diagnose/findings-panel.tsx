"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, ChevronDown, ChevronRight, History, RotateCcw, Search, Tag } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import {
  type CardsResponse,
  dswFindingsCoverageCardsCritique,
  type FindingItem,
  type FindingStatus,
} from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import {
  buildDiagnoseEntries,
  type DiagnoseFindingEntry,
  describeDiagnoseError,
  type FindingSeverity,
  groupFindingsByCheck,
  groupFindingsByStatus,
  isProblemFinding,
} from "./diagnose-model";

type SourceTab = "active" | "library" | "agent" | "rejected";
type GroupMode = "status" | "check";

const STATUS_BADGE: Record<FindingStatus, { label: string; className: string }> = {
  error: {
    label: "Error",
    className: "border-destructive/40 bg-destructive/10 text-destructive",
  },
  signal: {
    label: "Signal",
    className: "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
  },
  unknown: {
    label: "Unknown",
    className: "border-amber-600/35 bg-amber-500/15 text-amber-900 dark:text-amber-200",
  },
};

const SEVERITY_BADGE: Record<FindingSeverity, { label: string; className: string }> = {
  high: {
    label: "High severity",
    className: "border-destructive/40 bg-destructive/10 text-destructive",
  },
  medium: {
    label: "Medium",
    className: "border-amber-600/35 bg-amber-500/15 text-amber-900 dark:text-amber-200",
  },
  low: {
    label: "Low / Info",
    className: "text-muted-foreground",
  },
};

const CLASSIFICATION_OPTIONS: { value: FindingStatus; label: string; hint: string }[] = [
  { value: "error", label: "Error", hint: "Data defect — requires cleaning or exclusion in Phase 5." },
  { value: "signal", label: "Signal", hint: "Real domain property — keep intact and document." },
  { value: "unknown", label: "Unknown", hint: "Cannot confirm yet — carries forward as an explicit limitation." },
];

function FindingItemCard({
  entry,
  projectId,
  workspaceId,
  datasetId,
  canWrite,
  onErrorAction,
}: {
  entry: DiagnoseFindingEntry;
  projectId: string;
  workspaceId: string;
  datasetId?: string | null;
  canWrite: boolean;
  onErrorAction: (action: { kind: string }) => void;
}) {
  const queryClient = useQueryClient();
  const { finding, card, severity, kindLabel, countChips, evidenceText } = entry;
  const isRejected = finding.source === "rejected";

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [actionOpen, setActionOpen] = useState(false);
  const [nextStatus, setNextStatus] = useState<FindingStatus>(finding.status);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState<StudioInlineError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const statusTone = STATUS_BADGE[finding.status];
  const severityTone = SEVERITY_BADGE[severity];
  const readings =
    card?.readings ?? (Array.isArray(finding.statistics.readings) ? (finding.statistics.readings as string[]) : null);

  const handleClassify = async () => {
    if (!canWrite || submitting || !reason.trim()) return;
    setSubmitting(true);
    setInlineError(null);
    setNotice(null);
    try {
      const res = await dswFindingsCoverageCardsCritique.classifyFinding(projectId, workspaceId, finding.id, {
        status: nextStatus,
        reason: reason.trim(),
      });
      setNotice(`Classified as "${res.data.status}" (v${res.data.version}).`);
      setReason("");
      setActionOpen(false);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (error) {
      setInlineError(describeDiagnoseError(error, { area: "classify", projectId, datasetId }));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestore = async () => {
    if (!canWrite || submitting) return;
    setSubmitting(true);
    setInlineError(null);
    setNotice(null);
    try {
      const res = await dswFindingsCoverageCardsCritique.restoreFinding(projectId, workspaceId, finding.id, {
        reason: reason.trim(),
      });
      setNotice(`Restored finding to "${res.data.status}" (v${res.data.version}); rejection kept in history.`);
      setReason("");
      setActionOpen(false);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (error) {
      setInlineError(describeDiagnoseError(error, { area: "restore", projectId, datasetId }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border bg-card p-3.5 text-xs">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-foreground text-sm">{kindLabel}</span>
            <Badge variant="secondary" className="font-mono text-[10px]">
              {finding.check}
            </Badge>
            {isRejected ? (
              <Badge variant="outline" className="text-[10px] text-muted-foreground">
                Dismissed / Rejected
              </Badge>
            ) : (
              <Badge variant="outline" className={`text-[10px] ${statusTone.className}`}>
                {statusTone.label}
              </Badge>
            )}
            <Badge variant="outline" className={`text-[10px] ${severityTone.className}`}>
              {severityTone.label}
            </Badge>
            <Badge variant="outline" className="text-[10px] capitalize text-muted-foreground">
              {finding.source}
            </Badge>
            {finding.part === "exploration" && (
              <Badge variant="outline" className="text-[10px] text-muted-foreground">
                Exploration rows
              </Badge>
            )}
            {finding.reads_outcome && (
              <Badge
                variant="outline"
                className="border-sky-600/30 bg-sky-500/10 text-[10px] text-sky-800 dark:text-sky-300"
              >
                Reads outcome
              </Badge>
            )}
            {finding.version > 1 && (
              <span className="font-mono text-[10px] text-muted-foreground">v{finding.version}</span>
            )}
          </div>

          {/* Affected columns & counts */}
          <div className="flex flex-wrap items-center gap-1.5">
            {finding.columns.length > 0 ? (
              finding.columns.map((col) => (
                <code key={col} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                  {col}
                </code>
              ))
            ) : (
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                table-level
              </code>
            )}
            {countChips.map((chip) => (
              <span
                key={chip}
                className="rounded border bg-muted/35 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
              >
                {chip}
              </span>
            ))}
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {canWrite && !isRejected && (
            <Button
              type="button"
              size="xs"
              variant={finding.status === "unknown" ? "default" : "outline"}
              onClick={() => {
                setNextStatus(finding.status === "unknown" ? "error" : finding.status);
                setInlineError(null);
                setActionOpen((prev) => !prev);
              }}
            >
              <Tag data-icon="inline-start" />
              {actionOpen ? "Cancel" : finding.status === "unknown" ? "Classify" : "Reclassify"}
            </Button>
          )}

          {canWrite && isRejected && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                setInlineError(null);
                setActionOpen((prev) => !prev);
              }}
            >
              <RotateCcw data-icon="inline-start" />
              {actionOpen ? "Cancel" : "Restore"}
            </Button>
          )}
        </div>
      </div>

      {/* Evidence text */}
      <p className="text-foreground/90 leading-relaxed">{evidenceText}</p>

      {/* Classification or rejection basis */}
      {finding.reason && (
        <div className="rounded-md border bg-muted/25 px-2.5 py-1.5 text-[11px]">
          <span className="font-medium text-muted-foreground">
            {isRejected ? "Dismissal reason: " : "Recorded basis: "}
          </span>
          <span className="text-foreground">{finding.reason}</span>
        </div>
      )}

      {/* Documented codebook extract explaining this finding */}
      {finding.documented && finding.documented.length > 0 && (
        <div className="flex flex-col gap-1 rounded-md border border-emerald-600/25 bg-emerald-500/8 px-2.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1 font-medium text-emerald-800 dark:text-emerald-300">
            <BookOpen className="size-3" aria-hidden="true" />
            Explained by attached source document
          </span>
          {finding.documented.map((doc) => (
            <p key={doc.id} className="text-foreground/90">
              {doc.content} — <span className="italic text-muted-foreground">“{doc.quote}”</span>
            </p>
          ))}
        </div>
      )}

      {notice && (
        <p role="status" className="inline-flex items-center gap-1 text-emerald-700 text-xs dark:text-emerald-300">
          <Check className="size-3.5" aria-hidden="true" />
          {notice}
        </p>
      )}

      {inlineError && <StudioErrorAlert error={inlineError} onAction={onErrorAction} />}

      {/* Inline Classify / Restore Form (Writers only) */}
      {actionOpen && canWrite && !isRejected && (
        <div className="flex flex-col gap-3 rounded-lg border bg-muted/25 p-3">
          <div className="flex flex-col gap-1.5">
            <span className="font-medium text-foreground text-xs">Classification</span>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={nextStatus}
              onValueChange={(val) => {
                if (val === "error" || val === "signal" || val === "unknown") setNextStatus(val);
              }}
              aria-label={`Classification for ${finding.id}`}
              className="w-fit"
            >
              {CLASSIFICATION_OPTIONS.map((opt) => (
                <ToggleGroupItem key={opt.value} value={opt.value} className="text-xs">
                  {opt.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <span className="text-[11px] text-muted-foreground">
              {CLASSIFICATION_OPTIONS.find((o) => o.value === nextStatus)?.hint}
            </span>
          </div>

          {readings && readings.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-muted-foreground">Quick reading notes (click to fill reason):</span>
              <div className="flex flex-wrap gap-1.5">
                {readings.map((reading) => (
                  <button
                    key={reading}
                    type="button"
                    onClick={() => setReason(reading)}
                    className="rounded-md border bg-background px-2 py-1 text-left text-[11px] text-foreground/85 transition-colors hover:bg-muted"
                  >
                    {reading}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Field>
            <FieldLabel htmlFor={`classify-reason-${finding.id}`}>Reason (required)</FieldLabel>
            <Textarea
              id={`classify-reason-${finding.id}`}
              rows={2}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Explain why this finding is an error, a real signal, or still unknown."
              disabled={submitting}
            />
          </Field>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="xs"
              disabled={submitting || !reason.trim()}
              onClick={() => void handleClassify()}
            >
              {submitting && <Spinner data-icon="inline-start" />}
              Save classification
            </Button>
            <Button type="button" size="xs" variant="ghost" disabled={submitting} onClick={() => setActionOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {actionOpen && canWrite && isRejected && (
        <div className="flex flex-col gap-3 rounded-lg border bg-muted/25 p-3">
          <p className="text-muted-foreground text-xs">
            Restoring this finding returns it to active diagnosis while preserving both the dismissal and restoration in
            its version history.
          </p>
          <Field>
            <FieldLabel htmlFor={`restore-reason-${finding.id}`}>Reason for restoring (optional)</FieldLabel>
            <Textarea
              id={`restore-reason-${finding.id}`}
              rows={2}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. Verified against source codebook; still needs cleaning."
              disabled={submitting}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="xs" disabled={submitting} onClick={() => void handleRestore()}>
              {submitting ? <Spinner data-icon="inline-start" /> : <RotateCcw data-icon="inline-start" />}
              Restore finding
            </Button>
            <Button type="button" size="xs" variant="ghost" disabled={submitting} onClick={() => setActionOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {/* Expandable 3-level explanation, readings, attempts, and history */}
      <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
          >
            {detailsOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            <span>{detailsOpen ? "Hide evidence & history" : "Show explanation, technical evidence & history"}</span>
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent className="mt-2 flex flex-col gap-2.5 border-t pt-2.5 text-xs">
          {card?.explanation.paragraph && (
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-[11px] text-muted-foreground">Why it matters</span>
              <p className="text-foreground/90 leading-relaxed">{card.explanation.paragraph}</p>
            </div>
          )}

          {card?.explanation.technical.text && (
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-[11px] text-muted-foreground">Technical computation</span>
              <p className="font-mono text-[11px] text-muted-foreground leading-relaxed">
                {card.explanation.technical.text}
              </p>
            </div>
          )}

          {readings && readings.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-[11px] text-muted-foreground">Open interpretations</span>
              <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
                {readings.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          {Object.keys(finding.attempts ?? {}).length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              <span className="font-medium">Recorded denominator:</span>
              {Object.entries(finding.attempts).map(([k, v]) => (
                <code key={k} className="rounded bg-muted px-1.5 py-0.5 font-mono">
                  {k}: {v}
                </code>
              ))}
            </div>
          )}

          {finding.history && finding.history.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-md border bg-muted/20 p-2.5">
              <span className="inline-flex items-center gap-1 font-medium text-[11px] text-foreground">
                <History className="size-3.5 text-muted-foreground" aria-hidden="true" />
                Version history ({finding.history.length})
              </span>
              <ol className="flex flex-col gap-1 text-[11px]">
                {finding.history.map((rev) => (
                  <li
                    key={`${rev.id}:${rev.version}`}
                    className="flex flex-wrap items-baseline gap-1.5 text-muted-foreground"
                  >
                    <span className="font-mono text-foreground">v{rev.version}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {rev.source === "rejected" ? "rejected" : rev.status}
                    </Badge>
                    {rev.reason && <span>— {rev.reason}</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-foreground">
            <span>ID: {finding.id}</span>
            <span>Check v{finding.check_version}</span>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

export function FindingsPanel({
  findings,
  cards,
  isLoading,
  isError,
  error,
  projectId,
  workspaceId,
  datasetId,
  canWrite,
  onErrorAction,
}: {
  findings: FindingItem[];
  cards: CardsResponse | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  projectId: string;
  workspaceId: string;
  datasetId?: string | null;
  canWrite: boolean;
  onErrorAction: (action: { kind: string }) => void;
}) {
  const [sourceTab, setSourceTab] = useState<SourceTab>("active");
  const [groupMode, setGroupMode] = useState<GroupMode>("status");
  const [search, setSearch] = useState("");
  const [includeNonProblem, setIncludeNonProblem] = useState(false);

  const problemFindings = useMemo(() => findings.filter(isProblemFinding), [findings]);
  const nonProblemCount = findings.length - problemFindings.length;

  const sourceCounts = useMemo(() => {
    const base = includeNonProblem ? findings : problemFindings;
    return {
      active: base.filter((f) => f.source !== "rejected").length,
      library: base.filter((f) => f.source === "library").length,
      agent: base.filter((f) => f.source === "agent").length,
      rejected: base.filter((f) => f.source === "rejected").length,
    };
  }, [findings, includeNonProblem, problemFindings]);

  const entries = useMemo(() => {
    const base = includeNonProblem ? findings : problemFindings;
    const bySource = base.filter((f) => {
      if (sourceTab === "active") return f.source !== "rejected";
      return f.source === sourceTab;
    });
    const built = buildDiagnoseEntries(bySource, cards);
    const q = search.trim().toLowerCase();
    if (!q) return built;
    return built.filter((entry) => {
      const hay =
        `${entry.kindLabel} ${entry.finding.check} ${entry.finding.columns.join(" ")} ${entry.evidenceText} ${entry.finding.reason ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [cards, findings, includeNonProblem, problemFindings, search, sourceTab]);

  const groups = useMemo(() => {
    if (sourceTab === "rejected") {
      return entries.length > 0
        ? [
            {
              key: "rejected",
              label: "Dismissed / Rejected findings",
              entries,
              unclassifiedCount: 0,
            },
          ]
        : [];
    }
    return groupMode === "status" ? groupFindingsByStatus(entries) : groupFindingsByCheck(entries);
  }, [entries, groupMode, sourceTab]);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="text-sm">Check suite findings & classification</CardTitle>
          <CardDescription>
            Review every finding from the deterministic suite and data agent. Classify each problem as{" "}
            <strong className="font-medium text-foreground">Error</strong>,{" "}
            <strong className="font-medium text-foreground">Signal</strong>, or{" "}
            <strong className="font-medium text-foreground">Unknown</strong> with a recorded reason.
          </CardDescription>
        </div>

        {!canWrite && (
          <Badge variant="outline" className="text-[11px] text-muted-foreground">
            Read-only view
          </Badge>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {/* Controls bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            value={sourceTab}
            onValueChange={(value) => {
              if (value === "active" || value === "library" || value === "agent" || value === "rejected") {
                setSourceTab(value);
              }
            }}
            aria-label="Filter findings by source"
          >
            <ToggleGroupItem value="active" className="text-xs">
              Active ({sourceCounts.active})
            </ToggleGroupItem>
            <ToggleGroupItem value="library" className="text-xs">
              Library ({sourceCounts.library})
            </ToggleGroupItem>
            <ToggleGroupItem value="agent" className="text-xs">
              Agent ({sourceCounts.agent})
            </ToggleGroupItem>
            <ToggleGroupItem value="rejected" className="text-xs">
              Dismissed ({sourceCounts.rejected})
            </ToggleGroupItem>
          </ToggleGroup>

          <div className="flex flex-wrap items-center gap-2">
            {sourceTab !== "rejected" && (
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                spacing={0}
                value={groupMode}
                onValueChange={(val) => {
                  if (val === "status" || val === "check") setGroupMode(val);
                }}
                aria-label="Group findings by"
              >
                <ToggleGroupItem value="status" className="text-xs">
                  By class
                </ToggleGroupItem>
                <ToggleGroupItem value="check" className="text-xs">
                  By check
                </ToggleGroupItem>
              </ToggleGroup>
            )}

            {nonProblemCount > 0 && (
              <Button
                type="button"
                variant={includeNonProblem ? "secondary" : "outline"}
                size="xs"
                onClick={() => setIncludeNonProblem((prev) => !prev)}
              >
                {includeNonProblem ? "Hide clear / info" : `Show clear / info (+${nonProblemCount})`}
              </Button>
            )}
          </div>
        </div>

        <div className="relative max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filter by column, check, kind, or evidence…"
            aria-label="Search findings"
            className="pl-8 text-xs"
          />
        </div>

        {isLoading && (
          <div className="flex flex-col gap-2.5" role="status" aria-label="Loading findings">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}

        {!isLoading && isError && (
          <StudioErrorAlert
            error={describeDiagnoseError(error, { area: "findings", projectId, datasetId })}
            onAction={onErrorAction}
          />
        )}

        {!isLoading && !isError && groups.length === 0 && (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>
                {search.trim()
                  ? "No findings match your search"
                  : sourceTab === "rejected"
                    ? "No dismissed findings"
                    : sourceTab === "agent"
                      ? "No agent-added findings yet"
                      : "No problem findings in this view"}
              </EmptyTitle>
              <EmptyDescription>
                {search.trim()
                  ? "Try clearing the search query or switching source tabs."
                  : sourceTab === "rejected"
                    ? "Findings dismissed by the data agent with code evidence appear here so you can review or restore them."
                    : "The check suite reported no active problem findings for this filter."}
              </EmptyDescription>
            </EmptyHeader>
            {search.trim() && (
              <Button type="button" size="xs" variant="outline" onClick={() => setSearch("")}>
                Clear search
              </Button>
            )}
          </Empty>
        )}

        {!isLoading && !isError && groups.length > 0 && (
          <div className="flex flex-col gap-5">
            {groups.map((group) => (
              <section key={group.key} className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-1.5">
                  <div className="flex items-center gap-2">
                    <h3 className={groupMode === "check" ? "font-mono font-semibold text-xs" : "font-semibold text-xs"}>
                      {group.label}
                    </h3>
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      {group.entries.length}
                    </Badge>
                    {group.unclassifiedCount > 0 && groupMode === "check" && (
                      <Badge
                        variant="outline"
                        className="border-amber-600/35 bg-amber-500/15 text-[10px] text-amber-900 dark:text-amber-200"
                      >
                        {group.unclassifiedCount} unclassified
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-2.5">
                  {group.entries.map((entry) => (
                    <FindingItemCard
                      key={entry.finding.id}
                      entry={entry}
                      projectId={projectId}
                      workspaceId={workspaceId}
                      datasetId={datasetId}
                      canWrite={canWrite}
                      onErrorAction={onErrorAction}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
