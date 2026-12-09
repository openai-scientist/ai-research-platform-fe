"use client";

import { useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert, FileCheck2, GitCompareArrows, PlayCircle, ShieldCheck, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useDswJob } from "@/hooks/use-dsw-job";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { dswVerifyCompare, type VerificationResult } from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import { TonePill } from "../phase-5-treat/tone-pill";
import { describeTreatError } from "../phase-5-treat/treat-errors";
import { currentVersionId, shortHash, versionLabel } from "../phase-5-treat/treat-model";
import { useTreatVersionsQuery } from "../phase-5-treat/treat-queries";
import type { WorkflowPhaseProps } from "../types";
import { ComparePanel } from "./compare-panel";
import {
  type ConditionView,
  englishVerdict,
  groupLimitations,
  type LimitationView,
  splitLabel,
  viewLimitations,
  viewVerification,
} from "./verify-model";

const CRITIQUE_LABELS: Record<string, { label: string; tone: "done" | "working" | "needs_you" | "muted" }> = {
  running: { label: "Independent critique running", tone: "working" },
  done: { label: "Independent critique done", tone: "done" },
  stale: { label: "Critique is stale: verify again", tone: "needs_you" },
  not_independent: { label: "No independent critic model configured", tone: "muted" },
};

function ConditionRow({ condition }: { condition: ConditionView }) {
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-xl border p-3.5">
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          className={
            condition.holds
              ? "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive"
          }
        >
          {condition.holds ? (
            <Check className="size-3" aria-hidden="true" />
          ) : (
            <X className="size-3" aria-hidden="true" />
          )}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium text-sm">
            {condition.title}
            <span className="sr-only">{condition.holds ? " — holds" : " — does not hold"}</span>
          </span>
          {condition.question && (
            <span className="text-muted-foreground text-xs leading-relaxed">{condition.question}</span>
          )}
        </div>
        <TonePill tone={condition.holds ? "done" : "error"}>{condition.holds ? "Holds" : "Fails"}</TonePill>
      </div>
      {condition.facts.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 pl-7.5 text-xs sm:grid-cols-4">
          {condition.facts.map((fact) => (
            <div key={fact.label} className="flex min-w-0 flex-col">
              <dt className="text-muted-foreground">{fact.label}</dt>
              <dd className={fact.mono ? "break-all font-mono" : "font-mono tabular-nums"}>{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {condition.problems.length > 0 && (
        <ul className="flex flex-col gap-1 pl-7.5 text-destructive text-xs">
          {condition.problems.map((p) => (
            <li key={p} className="break-words">
              {p}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function LimitationList({ items }: { items: LimitationView[] }) {
  if (items.length === 0) return <p className="text-muted-foreground text-xs">No limitation recorded.</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((item) => (
        <li key={item.key} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
          <Badge variant="outline" className="shrink-0 text-[10px] capitalize">
            {item.kind}
          </Badge>
          <span className="font-medium">{item.title}</span>
          {item.detail && <span className="break-words text-muted-foreground">{item.detail}</span>}
        </li>
      ))}
    </ul>
  );
}

export function VerifyPhase({
  project,
  workspace,
  canWrite,
  progress,
  datasetInfo,
  onSelectPhase,
}: WorkflowPhaseProps) {
  const projectId = project.id;
  const queryClient = useQueryClient();
  const checked = Boolean(progress.clean_version);
  const datasetId = datasetInfo?.datasetId;

  const versionsQuery = useTreatVersionsQuery(projectId, workspace.id, checked);
  const verifyJob = useDswJob<VerificationResult>(projectId, workspace.id, { label: "Verification" });

  const versions = versionsQuery.data ?? [];
  const head = currentVersionId(versions, progress.clean_version);
  const [picked, setPicked] = useState<string | null>(null);
  const targetId = picked ?? head;
  const target = versions.find((v) => v.id === targetId) ?? null;

  const [result, setResult] = useState<VerificationResult | null>(null);
  const [error, setError] = useState<StudioInlineError | null>(null);

  const runVerify = async () => {
    if (!canWrite || verifyJob.isRunning) return;
    setError(null);
    try {
      const done = await verifyJob.start(() =>
        dswVerifyCompare.verify(projectId, workspace.id, { version: picked ?? null }),
      );
      setResult(done);
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setError(describeTreatError(e, { area: "verify", projectId, datasetId }));
    }
  };

  if (!checked) {
    return (
      <Empty className="border border-dashed">
        <EmptyHeader>
          <EmptyTitle>Nothing to verify yet</EmptyTitle>
          <EmptyDescription>
            Verification runs on a clean version. Run the checks in Intake, then treat the findings.
          </EmptyDescription>
        </EmptyHeader>
        <Button type="button" size="sm" variant="outline" onClick={() => onSelectPhase("intake")}>
          Go to Intake
        </Button>
      </Empty>
    );
  }

  const view = result ? viewVerification(result) : null;
  const earlier = progress.verification;
  const earlierLimits = earlier ? viewLimitations(earlier.limitations) : [];
  const limitations = view ? view.limitations : earlierLimits;
  const grouped = groupLimitations(limitations);
  const verdictLabel = view?.label ?? earlier?.label ?? null;
  const verdictClean = view ? view.clean : (earlier?.clean ?? false);
  const english = verdictLabel ? englishVerdict(verdictLabel, view?.failing ?? []) : null;
  const split = verdictLabel ? splitLabel(verdictLabel) : null;
  const critique = progress.critique ? CRITIQUE_LABELS[progress.critique] : null;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <PlayCircle className="size-4 text-muted-foreground" aria-hidden="true" />
            Verify a clean version
          </CardTitle>
          <CardDescription>
            Re-runs the checks on the clean table and builds it again from the source in a fresh process. Starting it
            also starts the independent critique when one is needed.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {versionsQuery.isPending ? (
              <Skeleton className="h-8 w-44" />
            ) : (
              <Select
                value={targetId ?? ""}
                onValueChange={setPicked}
                disabled={verifyJob.isRunning || versions.length === 0}
              >
                <SelectTrigger size="sm" aria-label="Version to verify" className="w-full min-w-0 sm:w-56">
                  <SelectValue placeholder="No clean version" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {[...versions]
                      .sort((a, b) => b.number - a.number)
                      .map((v) => (
                        <SelectItem key={v.id} value={v.id}>
                          {versionLabel(v)}
                          {v.id === head ? " · current" : ""}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}
            <Button
              type="button"
              size="sm"
              disabled={!canWrite || verifyJob.isRunning || versions.length === 0}
              onClick={() => void runVerify()}
            >
              {verifyJob.isRunning ? <Spinner data-icon="inline-start" /> : <ShieldCheck data-icon="inline-start" />}
              {result ? "Verify again" : "Run verification"}
            </Button>
            {!canWrite && (
              <span className="text-muted-foreground text-xs">Only a writer can start a verification.</span>
            )}
          </div>
          {target && (
            <p className="text-muted-foreground text-xs">
              {versionLabel(target)} · {target.recipe.length} step{target.recipe.length === 1 ? "" : "s"} ·{" "}
              {target.rows.toLocaleString("en-US")} rows × {target.columns} columns · #{shortHash(target.tier2_sha256)}
            </p>
          )}
          {versionsQuery.isError && !versionsQuery.isPending && (
            <StudioErrorAlert
              error={describeTreatError(versionsQuery.error, { area: "verify", projectId, datasetId })}
            />
          )}
          {!versionsQuery.isPending && !versionsQuery.isError && versions.length === 0 && (
            <p className="text-muted-foreground text-sm">No clean version yet. Approve a step in Treat to build one.</p>
          )}
          {error && <StudioErrorAlert error={error} />}
          {verifyJob.isRunning && (
            <div className="flex flex-col gap-2" role="status" aria-label="Verifying">
              <p className="text-muted-foreground text-xs">
                Rebuilding from the source and re-running the suite. This can take a minute.
              </p>
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          )}
        </CardContent>
      </Card>

      {split && (
        <Card className={verdictClean ? "border-emerald-500/35" : "border-amber-500/40"}>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <TonePill tone={verdictClean ? "done" : "needs_you"}>
                {verdictClean ? (
                  <Check className="size-3" aria-hidden="true" />
                ) : (
                  <CircleAlert className="size-3" aria-hidden="true" />
                )}
                {verdictClean ? "Clean" : "Not clean yet"}
              </TonePill>
              {!view && <span className="text-muted-foreground text-xs">Last recorded verification</span>}
            </div>
            <CardTitle className="text-base">{english ?? split.headline}</CardTitle>
            <CardDescription className="flex flex-col gap-0.5">
              <span className="break-words font-mono text-[11px]">{split.headline}</span>
              {split.changed && <span className="break-words font-mono text-[11px]">{split.changed}</span>}
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <FileCheck2 className="size-4 text-muted-foreground" aria-hidden="true" />
            Conditions re-checked
          </CardTitle>
          <CardDescription>A version is clean only when every condition below holds.</CardDescription>
        </CardHeader>
        <CardContent>
          {view ? (
            <ul className="flex flex-col gap-2.5">
              {view.conditions.map((c) => (
                <ConditionRow key={c.name} condition={c} />
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">
              {canWrite
                ? "Run the verification to see each condition re-checked."
                : "No verification has been run in this session."}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Quality sheet</CardTitle>
          <CardDescription>What the verified data still cannot promise.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3.5">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              [
                "Conditions met",
                view ? `${view.conditions.filter((c) => c.holds).length}/${view.conditions.length}` : "—",
              ],
              ["Findings left open", String(grouped.finding)],
              ["Error kinds unchecked", String(grouped.coverage)],
              ["Recorded limits", String(grouped.limitation + grouped.other)],
            ].map(([label, value]) => (
              <div key={label} className="flex min-w-0 flex-col gap-0.5 rounded-lg border bg-muted/20 px-3 py-2">
                <dt className="text-[11px] text-muted-foreground">{label}</dt>
                <dd className="font-mono font-semibold text-base tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {view?.rebuiltSha256 && (
            <p className="text-xs">
              <span className="text-muted-foreground">Rebuilt table hash </span>
              <span className="break-all font-mono">{view.rebuiltSha256}</span>
            </p>
          )}
          {critique && (
            <div className="flex flex-col gap-1.5">
              <TonePill tone={critique.tone} className="w-fit">
                {critique.label}
              </TonePill>
              {progress.critique_limitations.length > 0 && (
                <ul className="flex flex-col gap-1 text-muted-foreground text-xs">
                  {progress.critique_limitations.map((l) => (
                    <li key={l} className="break-words">
                      {l}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="font-medium text-xs">Limitations</span>
            {versionsQuery.isPending && !view && !earlier ? (
              <Skeleton className="h-10 w-full" />
            ) : (
              <LimitationList items={limitations} />
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <GitCompareArrows className="size-4 text-muted-foreground" aria-hidden="true" />
            Compare two versions
          </CardTitle>
          <CardDescription>What differs, how much it changes, why, and who approved it.</CardDescription>
        </CardHeader>
        <CardContent>
          {versionsQuery.isPending ? (
            <Skeleton className="h-8 w-full" />
          ) : (
            <ComparePanel
              projectId={projectId}
              workspaceId={workspace.id}
              datasetId={datasetId}
              versions={versions}
              canWrite={canWrite}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
