"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, ChevronDown, ChevronRight, Copy, Download, FileArchive, FileCode2, Lock, Rocket } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useApiQuery } from "@/hooks/use-api";
import { dswRootKey, invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { dswHandoff } from "@/lib/api/services/dsw";

import { versionLabel } from "../workflow/phase-5-treat/treat-model";
import { formatConstraintValue, partitionConstraints } from "../workflow/phase-8-handoff/handoff-helpers";
import { HandoffSchemaAndQuestions } from "../workflow/phase-8-handoff/handoff-schema-card";
import { PurposeViewsCard } from "../workflow/phase-8-handoff/purpose-views-card";
import { useSealCounts } from "../workspace-adapter";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

const numFmt = new Intl.NumberFormat("en-US");

const SILENT_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
  "FORBIDDEN",
  "WORKSPACE_NOT_OPENED",
] as const;

const READINESS_TIERS = [
  { key: "exploration", label: "Exploratory" },
  { key: "analysis", label: "Analysis" },
  { key: "confirmation", label: "Confirmation" },
] as const;

export function DataCardDocument({ controller }: { controller: DataSheetWorkspaceController }) {
  const {
    projectId,
    workspaceId,
    datasetInfo,
    canWrite,
    checked,
    progress,
    handoff,
    handoffLoading,
    schema,
    forbiddenColumns,
    declaredOutcome,
    onSelectPhase,
  } = controller;

  const queryClient = useQueryClient();

  const [copiedHash, setCopiedHash] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [publishFormOpen, setPublishFormOpen] = useState(false);
  const [restatement, setRestatement] = useState("");
  const [publishing, setPublishing] = useState(false);

  const published = progress.phases?.find((p) => p.key === "handoff")?.published === true;

  const lineageQuery = useApiQuery(
    [...dswRootKey(projectId, workspaceId), "lineage", datasetInfo?.datasetId ?? "", datasetInfo?.versionId ?? ""],
    async (signal) =>
      (
        await dswHandoff.getDatasetVersionLineage(
          projectId,
          datasetInfo?.datasetId ?? "",
          datasetInfo?.versionId ?? "",
          signal,
        )
      ).data,
    {
      enabled: Boolean(checked && projectId && datasetInfo?.datasetId && datasetInfo?.versionId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const revisionNumber = useMemo(() => {
    const match = (lineageQuery.data?.workspaces ?? []).find((w) => w.workspace_id === workspaceId);
    return match?.revision ?? null;
  }, [lineageQuery.data?.workspaces, workspaceId]);

  const previewQuery = useApiQuery(
    [...dswRootKey(projectId, workspaceId), "publish-preview", revisionNumber ?? 0],
    async (signal) => (await dswHandoff.getPublishPreview(projectId, workspaceId, revisionNumber ?? 1, signal)).data,
    {
      enabled: Boolean(checked && revisionNumber !== null),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const readiness = handoff?.readiness ?? progress.readiness;
  const verification = handoff?.verification ?? progress.verification;
  const constraints = handoff?.constraints ?? progress.constraints;
  const { binding, informational } = useMemo(() => partitionConstraints(constraints), [constraints]);

  const rawLevel = (readiness?.level ?? "exploration").toLowerCase();
  const normalizedLevel = rawLevel === "exploratory" ? "exploration" : rawLevel;
  const levelIdx = Math.max(
    0,
    READINESS_TIERS.findIndex((r) => r.key === normalizedLevel),
  );
  const currentTierLabel = READINESS_TIERS[levelIdx]?.label ?? "Exploratory";

  const allConditions = useMemo(() => {
    if (!readiness?.levels) return [];
    return readiness.levels.flatMap((lvl) =>
      lvl.conditions.map((cond) => ({
        tier: lvl.level,
        name: cond.name,
        why: cond.why,
        holds: cond.holds,
      })),
    );
  }, [readiness?.levels]);

  const metConditions = allConditions.filter((c) => c.holds).length;

  const totalCols = schema?.columns.length || controller.sheetData.headers.length || 1;
  const forbiddenCount = forbiddenColumns.length;
  const outcomeCount = declaredOutcome ? 1 : 0;
  const allowedCount = Math.max(0, totalCols - forbiddenCount - outcomeCount);

  const totalRows = controller.totalRows;
  const counts = useSealCounts(projectId, workspaceId, controller.sealed ? datasetInfo?.versionId : null);
  const sealedRows = counts ? counts.exploration + counts.confirmation : 0;
  const explorePct = counts && sealedRows ? Math.round((counts.exploration / sealedRows) * 100) : null;

  const handoffLimitations = verification?.limitations ?? [];
  const viewsCount = handoff?.views?.length ?? 0;
  const questionsCount = handoff?.candidate_questions?.length ?? 0;
  const integrityErrors = previewQuery.data?.integrity_errors ?? [];

  const publishBlocked = publishing || integrityErrors.length > 0 || !previewQuery.data || previewQuery.isError;
  const cleanVersionText = handoff?.clean_version
    ? `Clean v${handoff.clean_version.number}`
    : controller.headVersion
      ? `Clean ${versionLabel(controller.headVersion)}`
      : "Working copy";

  const recipeHash = handoff?.clean_version?.recipe_sha256 ?? null;

  const handleCopyHash = () => {
    if (!recipeHash || typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(recipeHash).then(() => {
      setCopiedHash(true);
      toast.success("Recipe hash copied to clipboard.");
      window.setTimeout(() => setCopiedHash(false), 1600);
    });
  };

  const handlePublish = async () => {
    if (!canWrite || revisionNumber === null || publishBlocked) return;
    setPublishing(true);
    try {
      const res = await dswHandoff.publishRevision(projectId, workspaceId, revisionNumber, {
        restatement: restatement.trim() || null,
      });
      toast.success(`Published dataset version v${res.data.version_number}`, {
        description: `Frozen from working revision #${revisionNumber}.`,
      });
      setRestatement("");
      setPublishFormOpen(false);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      const message =
        err instanceof Error && err.message ? err.message : "Could not publish dataset version. Please try again.";
      toast.error(message);
    } finally {
      setPublishing(false);
    }
  };

  return (
    <article className="flex w-full flex-col gap-6 px-5 py-5 sm:px-6">
      {/* 1. Single compact provenance & action strip (no duplicate giant title) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
          <span className="font-medium text-foreground">{cleanVersionText}</span>
          <span aria-hidden>·</span>
          <span className={published ? "text-teal-800 dark:text-teal-300" : "text-muted-foreground"}>
            {published ? "Published" : "Draft"}
          </span>
          <span aria-hidden>·</span>
          <span>
            {numFmt.format(totalRows)} × {numFmt.format(totalCols)}
          </span>
          {declaredOutcome && (
            <>
              <span aria-hidden>·</span>
              <span>
                outcome <strong className="font-medium text-foreground">{declaredOutcome}</strong>
              </span>
            </>
          )}
          {recipeHash && (
            <>
              <span aria-hidden>·</span>
              <button
                type="button"
                onClick={handleCopyHash}
                title={`Copy full recipe SHA-256: ${recipeHash}`}
                className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
              >
                <span>{recipeHash.slice(0, 8)}</span>
                {copiedHash ? (
                  <Check className="size-3 text-teal-700 dark:text-teal-400" aria-hidden />
                ) : (
                  <Copy className="size-3" aria-hidden />
                )}
              </button>
            </>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {revisionNumber !== null ? (
            <>
              <Button asChild size="xs" variant="outline" className="h-7 whitespace-nowrap">
                <a href={dswHandoff.notebookDownloadUrl(projectId, workspaceId, revisionNumber)} download>
                  <FileCode2 data-icon="inline-start" />
                  Notebook
                  <Download data-icon="inline-end" />
                </a>
              </Button>
              <Button asChild size="xs" variant="outline" className="h-7 whitespace-nowrap">
                <a href={dswHandoff.reviewPackDownloadUrl(projectId, workspaceId, revisionNumber)} download>
                  <FileArchive data-icon="inline-start" />
                  Review pack
                  <Download data-icon="inline-end" />
                </a>
              </Button>
              {canWrite && (
                <Button
                  type="button"
                  size="xs"
                  className="h-7 whitespace-nowrap"
                  disabled={publishBlocked}
                  onClick={() => setPublishFormOpen((prev) => !prev)}
                >
                  <Rocket data-icon="inline-start" />
                  {published ? "Publish new version" : "Publish version"}
                </Button>
              )}
            </>
          ) : (
            checked &&
            !lineageQuery.isPending && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-7 whitespace-nowrap"
                onClick={() => onSelectPhase("treat")}
              >
                {lineageQuery.isFetching ? "Checking revisions…" : "Review cleaning steps"}
              </Button>
            )
          )}
        </div>
      </div>

      {canWrite && checked && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-xs">
          <span className="text-muted-foreground">
            {revisionNumber === null
              ? lineageQuery.isPending
                ? "Checking dataset revisions…"
                : "Publishing requires a clean revision."
              : previewQuery.isPending
                ? "Checking publication requirements…"
                : previewQuery.isError || !previewQuery.data
                  ? "Publication checks unavailable"
                  : integrityErrors.length
                    ? integrityErrors.length + " publication checks need review"
                    : "Publication checks passed for revision " + revisionNumber}
          </span>
          {integrityErrors.length > 0 ? (
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                for (const issue of integrityErrors)
                  toast.error(issue.message || "Review the publication requirements.");
              }}
            >
              Review checks
            </Button>
          ) : revisionNumber !== null && previewQuery.isError ? (
            <Button variant="outline" size="xs" onClick={() => void previewQuery.refetch()}>
              Retry checks
            </Button>
          ) : null}
        </div>
      )}

      {/* Optional inline publish form */}
      {publishFormOpen && revisionNumber !== null && canWrite && (
        <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">
              Freeze working revision #{revisionNumber} as a published dataset version
            </span>
            {previewQuery.data && (
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {numFmt.format(previewQuery.data.looks)} looks · ceiling: {previewQuery.data.claim_level}
              </span>
            )}
          </div>
          <Textarea
            rows={2}
            disabled={publishing}
            value={restatement}
            onChange={(e) => setRestatement(e.target.value)}
            placeholder="Brief summary of cleaning decisions and remaining limitations (optional in standard mode)…"
            className="bg-background text-xs"
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={publishing}
              onClick={() => setPublishFormOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" size="xs" disabled={publishBlocked} onClick={() => void handlePublish()}>
              {publishing ? <Spinner data-icon="inline-start" /> : <Rocket data-icon="inline-start" />}
              {publishing ? "Publishing…" : `Confirm & publish revision #${revisionNumber}`}
            </Button>
          </div>
        </div>
      )}

      {/* 2. Calm 3-column summary band (Readiness | Holdout split | Leakage guardrails) */}
      <section className="grid grid-cols-1 gap-6 border-b pb-5 md:grid-cols-3">
        {/* Readiness */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Readiness</span>
            <div role="img" className="flex items-center gap-1" aria-label={`${currentTierLabel} readiness`}>
              {READINESS_TIERS.map((tier, idx) => (
                <span
                  key={tier.key}
                  title={tier.label}
                  className={cn(
                    "h-1.5 w-4 rounded-full",
                    idx <= levelIdx ? "bg-slate-800 dark:bg-slate-200" : "bg-muted",
                  )}
                />
              ))}
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-serif font-medium text-lg text-foreground">{currentTierLabel}</span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {verification?.clean ? "· Clean" : verification ? "· Review" : ""}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setChecksOpen((prev) => !prev)}
            disabled={handoffLoading && allConditions.length === 0}
            className="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            {checksOpen ? (
              <ChevronDown className="size-3.5" aria-hidden />
            ) : (
              <ChevronRight className="size-3.5" aria-hidden />
            )}
            <span className="font-mono tabular-nums">
              {metConditions}/{allConditions.length}
            </span>
            <span>checks passed</span>
          </button>
        </div>

        {/* Holdout split */}
        <div className="flex flex-col gap-1.5 md:border-l md:pl-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Holdout split
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {controller.sealed ? "Sealed" : "Unsealed"}
            </span>
          </div>
          <div className="font-serif font-medium text-lg text-foreground tabular-nums">
            {explorePct === null ? "—" : explorePct + "% / " + (100 - explorePct) + "%"}
          </div>
          {explorePct !== null && (
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full bg-primary" style={{ width: explorePct + "%" }} />
            </div>
          )}
          <span className="text-muted-foreground text-xs tabular-nums">
            {counts
              ? numFmt.format(counts.exploration) + " explore · " + numFmt.format(counts.confirmation) + " holdout"
              : controller.exploratoryOnly
                ? "Exploration only"
                : "Split counts unavailable"}
          </span>
        </div>

        {/* Leakage guardrails */}
        <div className="flex flex-col gap-1.5 md:border-l md:pl-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Leakage guardrails
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{allowedCount} allowed</span>
          </div>
          <div className="font-serif font-medium text-lg text-foreground tabular-nums">
            {forbiddenCount === 0
              ? "No blocked columns"
              : `${forbiddenCount} ${forbiddenCount === 1 ? "column" : "columns"} blocked`}
          </div>
          <p className="truncate font-mono text-[11px] text-muted-foreground" title={forbiddenColumns.join(", ")}>
            {forbiddenColumns.length > 0 ? forbiddenColumns.join(", ") : `All ${allowedCount} predictors eligible`}
          </p>
        </div>
      </section>

      {/* Expandable verification checklist (hidden by default) */}
      {checksOpen && allConditions.length > 0 && (
        <section className="overflow-x-auto border-b pb-5">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                <th className="py-2 pr-4 font-medium">Tier</th>
                <th className="py-2 pr-4 font-medium">Condition</th>
                <th className="py-2 pr-4 font-medium">Evidence</th>
                <th className="py-2 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {allConditions.map((c) => (
                <tr key={`${c.tier}:${c.name}`}>
                  <td className="py-2 pr-4 font-mono text-[11px] text-muted-foreground capitalize">{c.tier}</td>
                  <td className="py-2 pr-4 font-mono text-[11px] text-foreground">{c.name}</td>
                  <td className="py-2 pr-4 text-muted-foreground">{c.why}</td>
                  <td className="py-2 text-right font-mono text-[11px] whitespace-nowrap">
                    {c.holds ? (
                      <span className="text-teal-800 dark:text-teal-300">✓ Met</span>
                    ) : (
                      <span className="text-muted-foreground">○ Open</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* 3. Main full-width table: Constraints & Limitations */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-serif font-medium text-base text-foreground">Downstream constraints</h3>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {binding.length} binding · {informational.length} informational
          </span>
        </div>

        {/* Quiet inline limitations note if present */}
        {handoffLimitations.length > 0 && (
          <div className="flex flex-col gap-1 border-l-2 border-border pl-3 text-xs text-muted-foreground">
            {handoffLimitations.slice(0, 4).map((rawLim, i) => {
              const rec = rawLim as Record<string, unknown>;
              const limText = String(
                rec.text ?? rec.statement ?? rec.reason ?? rec.detail ?? rec.summary ?? rec.message ?? "",
              ).trim();
              const limKind = String(rec.kind ?? rec.code ?? "").replace(/_/g, " ");
              return (
                <div key={String(rec.id ?? i)} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium text-foreground">Limitation:</span>
                  <span>{limText || limKind || "Recorded limitation"}</span>
                </div>
              );
            })}
          </div>
        )}

        {constraints.length === 0 ? (
          <div className="flex items-center gap-2 border-y py-3 text-xs text-muted-foreground">
            <Lock className="size-3.5 shrink-0" aria-hidden />
            <span>
              No downstream constraints recorded yet. Outcome, holdout seal, and column role confirmations appear here
              automatically.
            </span>
          </div>
        ) : (
          <div className="overflow-x-auto border-y">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                  <th className="py-2.5 pr-4 font-medium">Constraint</th>
                  <th className="py-2.5 pr-4 font-medium">Columns</th>
                  <th className="py-2.5 pr-4 font-medium">Rule</th>
                  <th className="py-2.5 text-right font-medium">Level</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {[...binding, ...informational].map((c, idx) => {
                  const val = formatConstraintValue(c.value);
                  return (
                    <tr key={`${c.kind}:${c.columns.join(",")}:${idx}`}>
                      <td className="py-2.5 pr-4 align-top font-mono text-[11px] text-foreground whitespace-nowrap">
                        {c.kind}
                      </td>
                      <td className="py-2.5 pr-4 align-top font-mono text-[11px] text-muted-foreground">
                        {c.columns.length > 0 ? c.columns.join(", ") : "—"}
                      </td>
                      <td className="py-2.5 pr-4 align-top text-foreground/90 leading-relaxed">
                        <div>{c.rule}</div>
                        {val && <div className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">{val}</div>}
                      </td>
                      <td className="py-2.5 align-top text-right font-mono text-[11px] whitespace-nowrap">
                        {c.binding ? (
                          <span className="font-medium text-rose-800 dark:text-rose-300">Binding</span>
                        ) : (
                          <span className="text-muted-foreground">Info</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4. Optional Purpose Views & Answered Questions (only when populated) */}
      {(viewsCount > 0 || questionsCount > 0) && (
        <section className="flex flex-col gap-6 border-t pt-5">
          {viewsCount > 0 && (
            <PurposeViewsCard
              projectId={projectId}
              workspaceId={workspaceId}
              datasetId={datasetInfo?.datasetId}
              canWrite={canWrite}
              checked={checked}
              handoff={handoff}
              schemaColumns={[...(schema?.columns ?? [])]}
              forbiddenColumns={[...forbiddenColumns]}
            />
          )}
          {questionsCount > 0 && (
            <HandoffSchemaAndQuestions
              projectId={projectId}
              workspaceId={workspaceId}
              datasetId={datasetInfo?.datasetId}
              checked={checked}
              handoff={handoff}
            />
          )}
        </section>
      )}
    </article>
  );
}
