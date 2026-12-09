"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  HelpCircle,
  Lock,
  LockOpen,
  ShieldAlert,
  Sparkles,
  Target,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { dswEdaFeaturesPatternsOutcome, type OutcomeViewResponse } from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import type { WorkflowPhaseKey } from "../types";
import { EdaChartRenderer } from "./eda-chart-renderer";
import { describeEdaError, writeCachedOutcomeView } from "./eda-spec-parser";

const numFmt = new Intl.NumberFormat("en-US");

function formatPValue(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (value < 0.001) return value.toExponential(2);
  return value.toFixed(4);
}

export function OutcomeGateCard({
  projectId,
  workspaceId,
  datasetId,
  cleanVersion,
  canWrite,
  checked,
  sealed,
  exploratoryOnly,
  declaredOutcome,
  candidateColumns,
  recordedPredictionsCount,
  recordedLooksCount,
  outcomeView,
  onOutcomeView,
  onOpenSeal,
  onOpenAddData,
  onSelectPhase,
}: {
  projectId: string;
  workspaceId: string;
  datasetId: string | null | undefined;
  cleanVersion: string | null;
  canWrite: boolean;
  checked: boolean;
  sealed: boolean;
  exploratoryOnly: boolean;
  declaredOutcome: string | null;
  candidateColumns: string[];
  recordedPredictionsCount: number;
  recordedLooksCount: number;
  outcomeView: OutcomeViewResponse | null;
  onOutcomeView: (view: OutcomeViewResponse) => void;
  onOpenSeal: () => void;
  onOpenAddData: () => void;
  onSelectPhase: (phase: WorkflowPhaseKey) => void;
}) {
  const queryClient = useQueryClient();

  const [expected, setExpected] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<StudioInlineError | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [allowPurposeTry, setAllowPurposeTry] = useState(false);

  const toggleExpected = (col: string) => {
    setExpected((prev) => (prev.includes(col) ? prev.filter((item) => item !== col) : [...prev, col]));
  };

  const canSubmitPrediction = useMemo(
    () => canWrite && checked && Boolean(declaredOutcome) && (expected.length > 0 || note.trim().length > 0),
    [canWrite, checked, declaredOutcome, expected.length, note],
  );

  const handleOpenOutcome = async () => {
    if (!canSubmitPrediction || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await dswEdaFeaturesPatternsOutcome.showOutcome(projectId, workspaceId, {
        expected,
        note: note.trim() || null,
      });
      onOutcomeView(res.data);
      writeCachedOutcomeView(workspaceId, cleanVersion, res.data);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      setError(describeEdaError(err, { area: "outcome", projectId, datasetId }));
    } finally {
      setSubmitting(false);
    }
  };

  const handleErrorAction = (action: { kind: string }) => {
    if (action.kind === "open_seal") onOpenSeal();
    else if (action.kind === "choose_data") onOpenAddData();
    else if (action.kind === "retry") void handleOpenOutcome();
  };

  const showGateForm = sealed || recordedLooksCount > 0 || allowPurposeTry;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
            {sealed || recordedLooksCount > 0 ? (
              <LockOpen className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <Lock className="size-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            )}
            <span>L4 · Outcome gate (prediction required)</span>
            {declaredOutcome && (
              <Badge variant="secondary" className="font-mono text-[11px]">
                outcome: {declaredOutcome}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            State which columns you expect to beat the permutation noise bar before opening the outcome relation chart.
            Every open records a Prediction and logs a Look in the Study Record.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="font-mono text-[11px]">
            {numFmt.format(recordedPredictionsCount)} prediction{recordedPredictionsCount === 1 ? "" : "s"}
          </Badge>
          <Badge variant="outline" className="font-mono text-[11px]">
            {numFmt.format(recordedLooksCount)} recorded look{recordedLooksCount === 1 ? "" : "s"}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {!checked && (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No dataset checked yet</EmptyTitle>
              <EmptyDescription>
                Load and check a dataset version in Phase 1 before exploring outcome relations.
              </EmptyDescription>
            </EmptyHeader>
            <Button type="button" size="sm" variant="outline" onClick={() => onSelectPhase("intake")}>
              Go to Intake
            </Button>
          </Empty>
        )}

        {checked && !declaredOutcome && (
          <Alert className="border-amber-500/35 bg-amber-500/10">
            <AlertTriangle className="text-amber-700 dark:text-amber-300" />
            <AlertTitle className="text-amber-950 dark:text-amber-100">Outcome column not declared</AlertTitle>
            <AlertDescription className="flex flex-col gap-2 text-amber-900/90 text-xs dark:text-amber-200/90">
              <span>Declare an outcome column in Phase 1 before opening outcome relations.</span>
              <div>
                <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase("intake")}>
                  Declare outcome in Intake
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {checked && declaredOutcome && !sealed && (
          <Alert className="border-amber-500/35 bg-amber-500/10">
            <ShieldAlert className="text-amber-700 dark:text-amber-300" />
            <AlertTitle className="text-amber-950 dark:text-amber-100">Blocked before the confirmation seal</AlertTitle>
            <AlertDescription className="flex flex-col gap-2.5 text-amber-900/90 text-xs dark:text-amber-200/90">
              <p>
                Reading how columns relate to <code className="font-mono">{declaredOutcome}</code> is blocked before a
                seal decision so confirmation rows stay untouched — unless this workspace was explicitly opened with a
                study purpose (<code className="font-mono">POST /data/open</code>), which logs every outcome read on all
                rows as exploratory.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {canWrite && (
                  <Button type="button" size="xs" onClick={onOpenSeal}>
                    <Lock data-icon="inline-start" />
                    Decide seal
                  </Button>
                )}
                <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase("intake")}>
                  Review intake & purpose
                </Button>
                {canWrite && !allowPurposeTry && recordedLooksCount === 0 && (
                  <Button type="button" size="xs" variant="ghost" onClick={() => setAllowPurposeTry(true)}>
                    Opened with a purpose? State prediction
                  </Button>
                )}
              </div>
            </AlertDescription>
          </Alert>
        )}

        {checked && declaredOutcome && showGateForm && (
          <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="size-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span className="font-medium text-foreground text-xs">
                  Step 1 · State your prediction before looking
                </span>
              </div>
              {sealed && (
                <Badge
                  variant="outline"
                  className={
                    exploratoryOnly
                      ? "border-amber-600/30 bg-amber-500/15 text-amber-900 dark:text-amber-200"
                      : "border-emerald-600/30 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200"
                  }
                >
                  {exploratoryOnly ? "Exploratory · all rows" : "Sealed · exploration rows only"}
                </Badge>
              )}
            </div>

            {canWrite ? (
              <FieldGroup>
                {candidateColumns.length > 0 && (
                  <Field>
                    <FieldLabel>Columns you expect to beat the noise bar ({expected.length} selected)</FieldLabel>
                    <FieldDescription>
                      Pick the columns you think genuinely relate to{" "}
                      <code className="font-mono">{declaredOutcome}</code> before seeing the chart.
                    </FieldDescription>
                    <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto rounded-md border bg-background p-2.5">
                      {candidateColumns.map((col) => {
                        const isChecked = expected.includes(col);
                        const checkboxId = `outcome-predict-${col}`;
                        return (
                          <label
                            key={col}
                            htmlFor={checkboxId}
                            className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors hover:bg-muted/50"
                          >
                            <Checkbox
                              id={checkboxId}
                              checked={isChecked}
                              disabled={submitting}
                              onCheckedChange={() => toggleExpected(col)}
                            />
                            <span className="font-mono text-foreground">{col}</span>
                          </label>
                        );
                      })}
                    </div>
                  </Field>
                )}

                <Field>
                  <FieldLabel htmlFor="outcome-prediction-note">Prediction note</FieldLabel>
                  <Textarea
                    id="outcome-prediction-note"
                    rows={2}
                    disabled={submitting}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder={`Explain what you expect to see for ${declaredOutcome} and why (required if no columns are checked).`}
                  />
                </Field>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canSubmitPrediction || submitting}
                    onClick={() => void handleOpenOutcome()}
                  >
                    {submitting ? <Spinner data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
                    {submitting
                      ? "Recording prediction & scanning…"
                      : outcomeView
                        ? "Record new prediction & re-open chart"
                        : "Record prediction & open outcome chart"}
                  </Button>
                  <span className="text-muted-foreground text-xs">Logged as an official Look in the Study Record.</span>
                </div>
              </FieldGroup>
            ) : (
              <p className="text-muted-foreground text-xs">
                Write access is required to record a prediction and open the outcome chart.
              </p>
            )}

            {error && <StudioErrorAlert error={error} onAction={handleErrorAction} />}
          </div>
        )}

        {/* Recorded outcome view result */}
        {outcomeView && (
          <div className="flex flex-col gap-4 rounded-lg border border-sky-500/35 bg-sky-500/5 p-4">
            {/* Explicit exploratory / hypothesis unverified + recorded look banner */}
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="outline"
                    className="border-amber-600/35 bg-amber-500/15 font-medium text-amber-900 dark:text-amber-200"
                  >
                    Hypothesis, unverified · exploratory, not tested
                  </Badge>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    Recorded Look: {outcomeView.look}
                  </Badge>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    Prediction #{outcomeView.prediction.sequence + 1} · {outcomeView.item.part} rows (n ={" "}
                    {numFmt.format(outcomeView.item.n)})
                  </Badge>
                </div>
                <h4 className="font-semibold text-foreground text-sm">{outcomeView.item.title}</h4>
              </div>
            </div>

            <p className="text-foreground/90 text-xs leading-relaxed">{outcomeView.item.explanation.see}</p>

            {/* Outcome relation vs permutation noise bar chart */}
            <EdaChartRenderer spec={outcomeView.item.spec} />

            {/* Prediction vs observed breakdown */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5 rounded-lg border bg-background p-3 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  Expected & beat noise bar ({outcomeView.against_prediction.beat_the_bar.length})
                </span>
                {outcomeView.against_prediction.beat_the_bar.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {outcomeView.against_prediction.beat_the_bar.map((c) => (
                      <Badge key={c} variant="secondary" className="font-mono text-[10px]">
                        {c}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <span className="text-muted-foreground">None</span>
                )}
              </div>

              <div className="flex flex-col gap-1.5 rounded-lg border bg-background p-3 text-xs">
                <span className="font-medium text-muted-foreground">
                  Expected, did not beat bar ({outcomeView.against_prediction.did_not.length})
                </span>
                {outcomeView.against_prediction.did_not.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {outcomeView.against_prediction.did_not.map((c) => (
                      <Badge key={c} variant="outline" className="font-mono text-[10px]">
                        {c}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <span className="text-muted-foreground">None</span>
                )}
              </div>

              <div className="flex flex-col gap-1.5 rounded-lg border bg-background p-3 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  Unexpected above noise ({outcomeView.against_prediction.not_expected.length})
                </span>
                {outcomeView.against_prediction.not_expected.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {outcomeView.against_prediction.not_expected.map((c) => (
                      <Badge
                        key={c}
                        variant="outline"
                        className="border-amber-500/40 bg-amber-500/10 font-mono text-[10px]"
                      >
                        {c}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <span className="text-muted-foreground">None</span>
                )}
              </div>
            </div>

            {/* Columns beating the noise bar table */}
            {outcomeView.above_noise.length > 0 && (
              <div className="overflow-hidden rounded-lg border bg-background">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead>Column above noise bar</TableHead>
                      <TableHead className="text-right">p-value</TableHead>
                      <TableHead className="text-right">Rows tested</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {outcomeView.above_noise.map((row) => {
                      const colName = String(row.column ?? "");
                      return (
                        <TableRow key={colName}>
                          <TableCell className="font-medium font-mono text-xs">{colName}</TableCell>
                          <TableCell className="text-right font-mono text-xs">{formatPValue(row.p_value)}</TableCell>
                          <TableCell className="text-right font-mono text-xs">
                            {typeof row.rows === "number" ? numFmt.format(row.rows) : "—"}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[10px]">
                              Hypothesis, unverified
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}

            {/* Follow-up candidate questions generated after looking */}
            {outcomeView.questions.length > 0 && (
              <div className="flex flex-col gap-2 rounded-lg border bg-background p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-medium text-foreground text-xs">
                    <HelpCircle className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    Candidate follow-up questions ({outcomeView.questions.length})
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    Generated after looking
                  </Badge>
                </div>
                <ul className="flex flex-col divide-y text-xs">
                  {outcomeView.questions.map((q) => (
                    <li key={`${q.form}:${q.text}`} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary" className="capitalize text-[10px]">
                          {q.form}
                        </Badge>
                        <span className="text-foreground">{q.text}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        {q.columns.length > 0 && <span className="font-mono">{q.columns.join(", ")}</span>}
                        <span>· {q.note}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Why & technical method */}
            <div className="flex flex-col gap-1.5 text-muted-foreground text-xs">
              <p className="leading-relaxed">{outcomeView.item.explanation.why}</p>
              <Collapsible open={detailOpen} onOpenChange={setDetailOpen}>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="ghost" size="xs" className="px-0 text-muted-foreground">
                    {detailOpen ? "Hide technical method" : "Show technical method & permutation details"}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <p className="mt-1 rounded-md border bg-background p-2.5 font-mono text-[11px] text-foreground/90 leading-relaxed">
                    {outcomeView.item.explanation.detail}
                  </p>
                </CollapsibleContent>
              </Collapsible>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
