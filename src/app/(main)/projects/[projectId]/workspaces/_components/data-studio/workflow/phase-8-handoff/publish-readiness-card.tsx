"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  Lock,
  Rocket,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useApiQuery } from "@/hooks/use-api";
import { dswRootKey, invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import {
  type DataHandoffDocument,
  type DataProgressResponse,
  dswHandoff,
  type HandedConstraint,
} from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import {
  currentHandoffForVersion,
  deriveReadinessView,
  formatLimitationRecord,
  type ReadinessStatus,
} from "../../readiness-model";
import { StudioErrorAlert } from "../../studio-error-alert";
import type { WorkflowPhaseKey } from "../types";
import { describeHandoffError, formatConstraintValue, partitionConstraints } from "./handoff-helpers";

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

function readinessTone(status: ReadinessStatus): string {
  switch (status) {
    case "confirmation":
      return "border-emerald-600/30 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300";
    case "analysis":
      return "border-sky-600/30 bg-sky-500/15 text-sky-800 dark:text-sky-300";
    case "exploration":
    case "preparing":
      return "border-amber-600/35 bg-amber-500/15 text-amber-900 dark:text-amber-200";
    case "not_assessed":
      return "text-muted-foreground";
  }
}

function verificationStatusText(clean: boolean | undefined): string {
  if (clean === true) return "Verified clean";
  if (clean === false) return "Not clean";
  return "Not verified";
}

function tierStatusText(reached: boolean, assessed: boolean): string {
  if (reached) return "Reached";
  return assessed ? "Not reached" : "Not assessed";
}

function verificationTone(clean: boolean | null): string {
  if (clean === true) return "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300";
  if (clean === false) return "border-amber-600/35 bg-amber-500/15 text-amber-900 dark:text-amber-200";
  return "text-muted-foreground";
}

function ConstraintItemRow({ constraint }: { constraint: HandedConstraint }) {
  const formattedVal = formatConstraintValue(constraint.value);
  return (
    <li className="flex flex-col gap-1 rounded-lg border bg-muted/15 p-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="font-mono text-[10px]">
            {constraint.kind}
          </Badge>
          {constraint.columns.map((col) => (
            <code key={col} className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground">
              {col}
            </code>
          ))}
        </div>
        <Badge
          variant="outline"
          className={
            constraint.binding
              ? "border-destructive/35 bg-destructive/10 text-[10px] text-destructive"
              : "border-sky-600/30 bg-sky-500/12 text-[10px] text-sky-800 dark:text-sky-300"
          }
        >
          {constraint.binding ? "Binding" : "Informational"}
        </Badge>
      </div>
      <p className="text-foreground/90 leading-relaxed">{constraint.rule}</p>
      {formattedVal && <p className="font-mono text-[11px] text-muted-foreground">{formattedVal}</p>}
    </li>
  );
}

export function PublishReadinessCard({
  projectId,
  workspaceId,
  datasetId,
  versionId,
  canWrite,
  checked,
  published,
  progress,
  handoff: snapshot,
  handoffLoading,
  onSelectPhase,
}: {
  projectId: string;
  workspaceId: string;
  datasetId: string | null | undefined;
  versionId: string | null | undefined;
  canWrite: boolean;
  checked: boolean;
  published: boolean;
  progress: DataProgressResponse;
  handoff: DataHandoffDocument | undefined;
  handoffLoading: boolean;
  onSelectPhase: (phase: WorkflowPhaseKey) => void;
}) {
  const queryClient = useQueryClient();

  const [copiedHash, setCopiedHash] = useState(false);
  const [restatement, setRestatement] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<StudioInlineError | null>(null);
  const [publishNotice, setPublishNotice] = useState<string | null>(null);

  // Discover latest Working Revision number for this workspace from dataset version lineage (if opened via /data/open)
  const lineageQuery = useApiQuery(
    [...dswRootKey(projectId, workspaceId), "lineage", datasetId ?? "", versionId ?? ""],
    async (signal) =>
      (await dswHandoff.getDatasetVersionLineage(projectId, datasetId ?? "", versionId ?? "", signal)).data,
    {
      enabled: Boolean(checked && projectId && datasetId && versionId),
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

  const handoff = currentHandoffForVersion(snapshot, progress.clean_version);
  const readiness = progress.readiness ?? handoff?.readiness;
  const verification = progress.verification ?? handoff?.verification;
  const constraints = progress.constraints ?? handoff?.constraints;
  const { binding, informational } = useMemo(() => partitionConstraints(constraints), [constraints]);
  const readinessView = useMemo(() => deriveReadinessView(readiness), [readiness]);
  const verificationLimitations = useMemo(
    () =>
      (verification?.limitations ?? [])
        .map((lim) => formatLimitationRecord(lim))
        .filter((item): item is NonNullable<typeof item> => item !== null),
    [verification?.limitations],
  );
  const critiqueLimitations = useMemo(
    () => (progress.critique_limitations ?? []).map((item) => item.trim()).filter(Boolean),
    [progress.critique_limitations],
  );
  const readinessLimitationCount = readinessView.scoped.length + critiqueLimitations.length;
  const verificationStatusLabel = verificationStatusText(verification?.clean);

  const handleCopyRecipeHash = (hash: string) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(hash).then(() => {
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1500);
    });
  };

  const handlePublish = async () => {
    if (!canWrite || revisionNumber === null || publishing) return;
    setPublishing(true);
    setPublishError(null);
    setPublishNotice(null);
    try {
      const res = await dswHandoff.publishRevision(projectId, workspaceId, revisionNumber, {
        restatement: restatement.trim() || null,
      });
      setPublishNotice(`Published dataset version v${res.data.version_number} from revision ${revisionNumber}.`);
      setRestatement("");
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      setPublishError(describeHandoffError(err, { area: "publish", projectId, datasetId }));
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="@container flex flex-col gap-4">
      {/* Row 1: Research Readiness & Verification (separate cards) + Publish / Export State */}
      <div className="grid min-w-0 items-start gap-4 @2xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* Research readiness card */}
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 flex-col gap-1">
                <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
                  <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span>Research readiness</span>
                  <Badge variant="outline" className={readinessTone(readinessView.status)}>
                    {readinessView.label}
                  </Badge>
                  {readinessView.status !== "not_assessed" && (
                    <Badge variant="secondary" className="font-mono text-[11px]">
                      {readinessLimitationCount} {readinessLimitationCount === 1 ? "limitation" : "limitations"}
                    </Badge>
                  )}
                </CardTitle>
                <CardDescription>
                  Code-checked readiness ladder (Preparing → Exploration → Analysis → Confirmation). The highest tier
                  where all evidenced conditions hold determines what downstream claims are supported.
                </CardDescription>
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              {handoffLoading && readinessView.status === "not_assessed" && (
                <div className="flex flex-col gap-2" role="status" aria-label="Loading readiness">
                  <Skeleton className="h-24 w-full rounded-lg" />
                  <Skeleton className="h-24 w-full rounded-lg" />
                </div>
              )}

              {!handoffLoading && readinessView.status === "not_assessed" && (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>Not assessed</EmptyTitle>
                    <EmptyDescription>
                      Research readiness has not been assessed yet. Load and check a dataset version to evaluate the
                      readiness conditions.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}

              {readinessView.status !== "not_assessed" && (
                <>
                  {readinessView.primaryReason && (
                    <p className="rounded-lg border bg-muted/20 px-3 py-2 text-muted-foreground text-xs leading-relaxed">
                      <span className="font-medium text-foreground">Reason: </span>
                      {readinessView.primaryReason}
                    </p>
                  )}

                  <div className="flex flex-col gap-3">
                    {readinessView.levels.map((lvl) => (
                      <div key={lvl.level} className="flex flex-col gap-2 rounded-lg border bg-muted/15 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-foreground text-xs">{lvl.label}</span>
                          <Badge
                            variant="outline"
                            className={
                              lvl.reached
                                ? "border-emerald-600/30 bg-emerald-500/12 text-[10px] text-emerald-800 dark:text-emerald-300"
                                : "text-[10px] text-muted-foreground"
                            }
                          >
                            {tierStatusText(lvl.reached, lvl.assessed)}
                          </Badge>
                        </div>
                        {lvl.conditions.length === 0 ? (
                          <p className="text-muted-foreground text-xs">No conditions evaluated for this tier yet.</p>
                        ) : (
                          <ul className="flex flex-col gap-1.5 text-xs">
                            {lvl.conditions.map((cond) => (
                              <li key={cond.name} className="flex items-start gap-2">
                                {cond.holds ? (
                                  <CheckCircle2
                                    className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Circle
                                    className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                                    aria-hidden="true"
                                  />
                                )}
                                <div className="flex min-w-0 flex-col">
                                  <span className="font-mono text-[11px] text-foreground">{cond.name}</span>
                                  <span className="text-muted-foreground leading-snug">{cond.why}</span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Scoped column / view readiness limitations */}
                  {readinessView.scoped.length > 0 && (
                    <Alert className="border-amber-500/35 bg-amber-500/10">
                      <AlertTriangle className="text-amber-700 dark:text-amber-300" />
                      <AlertTitle className="text-amber-950 dark:text-amber-100">
                        Scoped readiness limitations ({readinessView.scoped.length})
                      </AlertTitle>
                      <AlertDescription className="flex flex-col gap-1.5 text-amber-900/90 text-xs dark:text-amber-200/90">
                        {readinessView.scoped.map((item) => (
                          <div key={`${item.limitation}:${item.columns.join(",")}`} className="flex flex-col gap-0.5">
                            <span>
                              Columns <code className="font-mono">{item.columns.join(", ")}</code> held at{" "}
                              <strong className="capitalize">{item.level}</strong>
                              {item.views.length > 0
                                ? ` (affects ${item.views.length} view${item.views.length === 1 ? "" : "s"})`
                                : ""}
                              : {item.why}
                            </span>
                          </div>
                        ))}
                      </AlertDescription>
                    </Alert>
                  )}

                  {/* Critique limitations attached to readiness */}
                  {critiqueLimitations.length > 0 && (
                    <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/15 p-3 text-xs">
                      <span className="font-medium text-foreground">
                        Critique limitations ({critiqueLimitations.length})
                      </span>
                      <ul className="flex flex-col gap-1 text-muted-foreground">
                        {critiqueLimitations.map((text) => (
                          <li key={text} className="leading-snug">
                            {text}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Independent Verification card */}
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
                <CheckCircle2 className="size-4 text-muted-foreground" aria-hidden="true" />
                <span>Verification</span>
                <Badge variant="outline" className={verificationTone(verification ? verification.clean : null)}>
                  {verificationStatusLabel}
                </Badge>
              </CardTitle>
              <CardDescription>
                Checks clean-revision rebuild and cleaning integrity separately from research readiness.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="min-w-0 flex-1 text-muted-foreground leading-relaxed">
                  {verification?.label.trim() ||
                    progress.label?.trim() ||
                    "Run Phase 7 verification to certify the 5 clean-data conditions."}
                </p>
                {!verification?.clean && (
                  <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase("verify")}>
                    Go to Verify
                  </Button>
                )}
              </div>

              {verificationLimitations.length > 0 && (
                <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/15 p-3 text-xs">
                  <span className="font-medium text-foreground">
                    Verification limitations ({verificationLimitations.length})
                  </span>
                  <ul className="flex flex-col gap-1 text-muted-foreground">
                    {verificationLimitations.map((lim) => (
                      <li key={lim.id} className="leading-snug">
                        {lim.code && <code className="mr-1.5 font-mono text-[11px] text-foreground">{lim.code}</code>}
                        {lim.text}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Publish state, preview & reproducible exports */}
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
              <Rocket className="size-4 text-muted-foreground" aria-hidden="true" />
              <span>Publish & handoff pack</span>
              <Badge
                variant="outline"
                className={
                  published
                    ? "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
                    : "text-muted-foreground"
                }
              >
                {published ? "Published" : "Not published"}
              </Badge>
            </CardTitle>
            <CardDescription>
              Preview integrity gates, freeze a published dataset version from the latest Working Revision, and export
              the reproducible notebook or review pack.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-3.5">
            {/* Clean version summary */}
            {handoff && (
              <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/20 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-foreground">
                    Clean v{handoff.clean_version.number} ({handoff.clean_version.branch})
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {numFmt.format(handoff.clean_version.rows)} rows · {numFmt.format(handoff.clean_version.columns)}{" "}
                    cols · {numFmt.format(handoff.clean_version.steps)} steps
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span className="truncate font-mono" title={handoff.clean_version.tier2_sha256}>
                    tier2: {handoff.clean_version.tier2_sha256.slice(0, 12)}…
                    {handoff.clean_version.tier2_sha256.slice(-6)}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => handleCopyRecipeHash(handoff.clean_version.recipe_sha256)}
                  >
                    {copiedHash ? (
                      <Check data-icon="inline-start" className="text-emerald-600" />
                    ) : (
                      <Copy data-icon="inline-start" />
                    )}
                    {copiedHash ? "Copied recipe hash" : "Copy recipe hash"}
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span>Schema v{handoff.schema_version}</span>
                  <span>· Suite v{handoff.suite_version}</span>
                  {handoff.outcome && (
                    <span>
                      · Outcome: <code className="font-mono text-foreground">{handoff.outcome}</code>
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Publish preview & actions when revision is known */}
            {revisionNumber !== null && (
              <>
                {previewQuery.isPending && (
                  <div className="flex flex-col gap-2" role="status" aria-label="Loading publish preview">
                    <Skeleton className="h-16 w-full rounded-lg" />
                  </div>
                )}

                {previewQuery.data && (
                  <div className="flex flex-col gap-2.5 rounded-lg border bg-background p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        Publish preview · Revision #{previewQuery.data.revision}
                      </span>
                      <Badge variant="outline" className="capitalize">
                        {previewQuery.data.claim_level}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground">{previewQuery.data.label}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span>Looks: {numFmt.format(previewQuery.data.looks)}</span>
                      <span>· Before seal: {numFmt.format(previewQuery.data.looks_before_seal)}</span>
                      {previewQuery.data.seal && <span>· Seal: {previewQuery.data.seal.method}</span>}
                    </div>

                    {previewQuery.data.integrity_errors.length > 0 && (
                      <div className="flex flex-col gap-1 rounded-md border border-destructive/40 bg-destructive/5 p-2.5">
                        <span className="flex items-center gap-1.5 font-medium text-destructive">
                          <XCircle className="size-3.5" aria-hidden="true" />
                          Blocking integrity errors ({previewQuery.data.integrity_errors.length})
                        </span>
                        <ul className="flex flex-col gap-1 text-[11px]">
                          {previewQuery.data.integrity_errors.map((ie) => (
                            <li key={ie.code}>
                              <code className="font-mono text-destructive">{ie.code}</code>: {ie.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {previewQuery.data.limitations.length > 0 && (
                      <div className="flex flex-col gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 p-2.5">
                        <span className="font-medium text-amber-900 dark:text-amber-200">
                          Limitations carried into label ({previewQuery.data.limitations.length})
                        </span>
                        <ul className="flex flex-col gap-1 text-[11px] text-amber-900/90 dark:text-amber-200/90">
                          {previewQuery.data.limitations.map((lim, idx) => (
                            <li key={`${lim.code}:${idx}`}>
                              <code className="font-mono">{lim.code}</code>: {lim.text}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {canWrite && (
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="publish-restatement">
                        Summary in your own words (required in guided mode)
                      </FieldLabel>
                      <FieldDescription>
                        Describe what this clean version did and what limitations still remain.
                      </FieldDescription>
                      <Textarea
                        id="publish-restatement"
                        rows={2}
                        disabled={publishing}
                        value={restatement}
                        onChange={(e) => setRestatement(e.target.value)}
                        placeholder="Optional in standard mode; required when working in guided mode."
                      />
                    </Field>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={publishing || (previewQuery.data?.integrity_errors.length ?? 0) > 0}
                        onClick={() => void handlePublish()}
                      >
                        {publishing ? <Spinner data-icon="inline-start" /> : <Rocket data-icon="inline-start" />}
                        {publishing ? "Rebuilding & publishing…" : `Publish revision #${revisionNumber}`}
                      </Button>
                    </div>
                  </FieldGroup>
                )}

                {publishNotice && (
                  <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
                    {publishNotice}
                  </p>
                )}
                {publishError && <StudioErrorAlert error={publishError} />}

                <Separator />

                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild size="xs" variant="outline">
                    <a href={dswHandoff.notebookDownloadUrl(projectId, workspaceId, revisionNumber)} download>
                      <FileCode2 data-icon="inline-start" />
                      Notebook (.ipynb)
                      <Download data-icon="inline-end" />
                    </a>
                  </Button>
                  <Button asChild size="xs" variant="outline">
                    <a href={dswHandoff.reviewPackDownloadUrl(projectId, workspaceId, revisionNumber)} download>
                      <FileArchive data-icon="inline-start" />
                      Review pack (.zip)
                      <Download data-icon="inline-end" />
                    </a>
                  </Button>
                </div>
              </>
            )}

            {checked && revisionNumber === null && !lineageQuery.isPending && (
              <div className="flex flex-col gap-2 rounded-lg border border-dashed bg-muted/20 p-3 text-xs">
                <p className="text-muted-foreground leading-relaxed">
                  No Working Revision is linked to this workspace yet. Open a Working Revision with a study purpose in
                  Phase 1 (<code className="font-mono">POST /data/open</code>) to preview integrity gates, publish a
                  frozen dataset version, and download the notebook or review pack.
                </p>
                <div>
                  <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase("intake")}>
                    Configure study purpose in Intake
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Machine-Readable Constraints */}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
            <Lock className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Machine-readable constraints</span>
            <Badge variant="secondary" className="font-mono text-[11px]">
              {binding.length} binding · {informational.length} informational
            </Badge>
          </CardTitle>
          <CardDescription>
            Constraints handed automatically to downstream stages (Question, Design, Execution). Binding constraints are
            enforced in code; informational constraints guide in-fold fitting.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {constraints.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No constraints recorded</EmptyTitle>
                <EmptyDescription>
                  Outcome declarations, seal decisions, structural column roles (unit, time, weight), and post-outcome
                  timing answers automatically generate constraints here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              {[...binding, ...informational].map((constraint, idx) => (
                <ConstraintItemRow
                  key={`${constraint.kind}:${constraint.columns.join(",")}:${idx}`}
                  constraint={constraint}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
