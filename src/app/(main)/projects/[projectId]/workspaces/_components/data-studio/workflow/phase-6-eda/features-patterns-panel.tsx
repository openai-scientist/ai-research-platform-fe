"use client";

import { AlertTriangle, FlaskConical, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiQuery } from "@/hooks/use-api";
import { useWorkspaceRunId } from "@/hooks/use-data-run-scope";
import { dswFeaturesKey, dswPatternsKey } from "@/hooks/use-dsw-workflow";
import { dswEdaFeaturesPatternsOutcome, type FeatureItem, type PatternItem } from "@/lib/api/services/dsw";

import { StudioErrorAlert } from "../../studio-error-alert";
import { dswTone } from "../../studio-tone";
import { describeEdaError } from "./eda-spec-parser";

const SILENT_CODES = ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "PARENT_UNREADABLE", "NOT_FOUND"] as const;

function featureStateBadgeClass(state: FeatureItem["state"]): string {
  switch (state) {
    case "approved":
      return "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300";
    case "in_fold":
      return "border-sky-600/30 bg-sky-500/12 text-sky-800 dark:text-sky-300";
    case "rejected":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    default:
      return "border-amber-600/30 bg-amber-500/12 text-amber-900 dark:text-amber-200";
  }
}

function claimBadgeClass(claim: FeatureItem["claim"] | PatternItem["claim"]): string {
  return claim === "corrected"
    ? "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
    : "border-amber-600/30 bg-amber-500/12 text-amber-900 dark:text-amber-200";
}

const count = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** Whether the number behind a claim allows for how many things were tried. */
function claimWords(claim: FeatureItem["claim"] | PatternItem["claim"], label?: string | null): string {
  if (claim === "corrected") return "Allows for the number of tries";
  if (claim === "exploratory_uncorrected") return "Does not allow for the number of tries";
  return label ?? claim;
}

export function FeaturesPatternsPanel({
  projectId,
  workspaceId,
  datasetId,
  checked,
}: {
  projectId: string;
  workspaceId: string;
  datasetId: string | null | undefined;
  checked: boolean;
}) {
  const runId = useWorkspaceRunId(projectId, workspaceId);
  const featuresQuery = useApiQuery(
    [...dswFeaturesKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => (await dswEdaFeaturesPatternsOutcome.listFeatures(projectId, workspaceId, signal, runId)).data,
    {
      enabled: checked && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const patternsQuery = useApiQuery(
    [...dswPatternsKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => (await dswEdaFeaturesPatternsOutcome.listPatterns(projectId, workspaceId, signal, runId)).data,
    {
      enabled: checked && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const features = featuresQuery.data ?? [];
  const patterns = patternsQuery.data ?? [];

  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
      {/* Engineered Features (GET /features) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <FlaskConical className="size-4 text-muted-foreground" aria-hidden="true" />
            Engineered features
            <Badge variant="secondary" className={`font-mono text-[11px] ${dswTone.analysis}`}>
              {features.length}
            </Badge>
          </CardTitle>
          <CardDescription>New columns computed from the ones you have, and how often each was tried.</CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {!checked && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>Waiting for checked dataset</EmptyTitle>
                <EmptyDescription>Engineered features appear here once a dataset version is checked.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {checked && featuresQuery.isPending && (
            <div className="flex flex-col gap-2" role="status" aria-label="Loading features">
              <Skeleton className="h-16 w-full rounded-lg" />
              <Skeleton className="h-16 w-full rounded-lg" />
            </div>
          )}

          {checked && featuresQuery.isError && (
            <StudioErrorAlert
              error={describeEdaError(featuresQuery.error, { area: "features", projectId, datasetId })}
              onAction={() => void featuresQuery.refetch()}
            />
          )}

          {checked && !featuresQuery.isPending && !featuresQuery.isError && features.length === 0 && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No engineered features yet</EmptyTitle>
                <EmptyDescription>
                  A new column made from the existing ones, by you or by the Data agent, appears here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {checked && !featuresQuery.isPending && !featuresQuery.isError && features.length > 0 && (
            <ul className="flex flex-col gap-2.5">
              {features.map((feat) => (
                <li key={feat.id} className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="truncate font-mono font-semibold text-foreground">{feat.name}</span>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {feat.kind}
                      </Badge>
                      <Badge variant="outline" className={featureStateBadgeClass(feat.state)}>
                        {feat.state}
                      </Badge>
                    </div>
                    <Badge variant="outline" className={claimBadgeClass(feat.claim)}>
                      {claimWords(feat.claim, feat.claim_label)}
                    </Badge>
                  </div>

                  {feat.formula && (
                    <code className="block overflow-x-auto rounded bg-background px-2 py-1 font-mono text-[11px] text-foreground">
                      {feat.formula}
                    </code>
                  )}

                  <p className="text-foreground/90 leading-relaxed">{feat.reason}</p>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>Columns: {feat.columns.join(", ") || "—"}</span>
                    <span>· Learning: {feat.learning}</span>
                    {feat.learned_from && <span>({feat.learned_from})</span>}
                    <span>· Found after {count(feat.attempts.looks, "look")} at the data</span>
                    {feat.after_outcome && (
                      <Badge
                        variant="outline"
                        className="border-amber-600/35 bg-amber-500/15 text-[10px] text-amber-900 dark:text-amber-200"
                      >
                        <AlertTriangle className="mr-1 size-3" aria-hidden="true" />
                        Proposed after looking at the outcome
                      </Badge>
                    )}
                  </div>

                  {feat.review_reason && (
                    <p className="border-t pt-1.5 text-[11px] text-muted-foreground">
                      Review note: <span className="text-foreground">{feat.review_reason}</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Exploration Patterns (GET /patterns) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Sparkles className="size-4 text-muted-foreground" aria-hidden="true" />
            Discovered patterns
            <Badge variant="secondary" className={`font-mono text-[11px] ${dswTone.analysis}`}>
              {patterns.length}
            </Badge>
          </CardTitle>
          <CardDescription>What stood out in the data, and the question each one raised.</CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {!checked && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>Waiting for checked dataset</EmptyTitle>
                <EmptyDescription>Patterns recorded from exploration runs appear here once checked.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {checked && patternsQuery.isPending && (
            <div className="flex flex-col gap-2" role="status" aria-label="Loading patterns">
              <Skeleton className="h-16 w-full rounded-lg" />
              <Skeleton className="h-16 w-full rounded-lg" />
            </div>
          )}

          {checked && patternsQuery.isError && (
            <StudioErrorAlert
              error={describeEdaError(patternsQuery.error, { area: "patterns", projectId, datasetId })}
              onAction={() => void patternsQuery.refetch()}
            />
          )}

          {checked && !patternsQuery.isPending && !patternsQuery.isError && patterns.length === 0 && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No patterns recorded yet</EmptyTitle>
                <EmptyDescription>
                  What stands out while the data is explored appears here, with the question it raises.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {checked && !patternsQuery.isPending && !patternsQuery.isError && patterns.length > 0 && (
            <ul className="flex flex-col gap-2.5">
              {patterns.map((pattern) => (
                <li key={pattern.id} className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="font-medium text-foreground leading-relaxed">{pattern.description}</p>
                    <Badge variant="outline" className={claimBadgeClass(pattern.claim)}>
                      {claimWords(pattern.claim, pattern.claim_label)}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>Columns: {pattern.columns.join(", ") || "—"}</span>
                    <span>· Size: {pattern.size.toLocaleString()} rows</span>
                    <span>· Found after {count(pattern.attempts.looks, "look")} at the data</span>
                    {pattern.reads_outcome && (
                      <Badge variant="outline" className="text-[10px]">
                        Uses the outcome
                      </Badge>
                    )}
                    {pattern.after_outcome && (
                      <Badge
                        variant="outline"
                        className="border-amber-600/35 bg-amber-500/15 text-[10px] text-amber-900 dark:text-amber-200"
                      >
                        Seen after looking at the outcome
                      </Badge>
                    )}
                  </div>

                  {pattern.question && (
                    <div className="flex flex-col gap-1 rounded-md border bg-background px-2.5 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-medium text-[11px] text-foreground">Question it raised</span>
                        <Badge variant="secondary" className="text-[10px]">
                          {(pattern.question_label ?? "raised after looking").replace(
                            /^raised after looking$/,
                            "Asked after seeing the data",
                          )}
                        </Badge>
                      </div>
                      <p className="text-foreground/90 text-xs">{pattern.question}</p>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
