"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Ban, CheckCircle2, Clock, Lock, Quote, Search } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useApiQuery } from "@/hooks/use-api";
import { dswTimingQuestionsKey, invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { dswHandoff, type TimingQuestionItem } from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import type { WorkflowPhaseKey } from "../types";
import {
  describeHandoffError,
  filterTimingQuestions,
  summarizeTimingQuestions,
  type TimingFilterMode,
} from "./handoff-helpers";

const SILENT_CODES = ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "PARENT_UNREADABLE", "NOT_FOUND"] as const;

function TimingQuestionRow({
  item,
  canWrite,
  onSave,
}: {
  item: TimingQuestionItem;
  canWrite: boolean;
  onSave: (column: string, knownBefore: boolean, reason: string) => Promise<void>;
}) {
  const column = item.column ?? "";
  const [editing, setEditing] = useState(item.answer === null);
  const [choice, setChoice] = useState<"before" | "after">(
    item.answer === null ? "before" : item.answer.known_before ? "before" : "after",
  );
  const [reason, setReason] = useState(item.answer?.reason ?? "");
  const [saving, setSaving] = useState(false);
  const [rowError, setRowError] = useState<StudioInlineError | null>(null);

  const handleSubmit = async () => {
    if (!canWrite || !column || !reason.trim() || saving) return;
    setSaving(true);
    setRowError(null);
    try {
      await onSave(column, choice === "before", reason.trim());
      setEditing(false);
    } catch (err) {
      setRowError(err as StudioInlineError);
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="flex flex-col gap-2.5 rounded-lg border bg-muted/15 p-3 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono font-semibold text-foreground">{column}</span>
            {item.answer === null && (
              <Badge
                variant="outline"
                className="border-amber-600/35 bg-amber-500/15 text-[10px] text-amber-900 dark:text-amber-200"
              >
                Needs you
              </Badge>
            )}
            {item.answer?.known_before === true && (
              <Badge
                variant="outline"
                className="border-emerald-600/30 bg-emerald-500/12 text-[10px] text-emerald-800 dark:text-emerald-300"
              >
                <CheckCircle2 className="mr-1 size-3" aria-hidden="true" />
                Known before outcome
              </Badge>
            )}
            {item.answer?.known_before === false && (
              <Badge variant="outline" className="border-destructive/35 bg-destructive/10 text-[10px] text-destructive">
                <Ban className="mr-1 size-3" aria-hidden="true" />
                Forbidden predictor
              </Badge>
            )}
          </div>
          {item.question && <p className="font-medium text-foreground">{item.question}</p>}
        </div>

        {canWrite && item.answer !== null && !editing && (
          <Button type="button" variant="outline" size="xs" onClick={() => setEditing(true)}>
            Update answer
          </Button>
        )}
      </div>

      <p className="text-muted-foreground leading-relaxed">{item.why}</p>

      {/* Document timing hints from uploaded codebooks */}
      {item.hints && item.hints.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-md border bg-background p-2.5">
          <span className="font-medium text-[11px] text-foreground">Source document timing hints</span>
          {item.hints.map((hint) => (
            <div key={hint.id} className="flex flex-col gap-0.5 text-[11px]">
              <span className="text-foreground/90">{hint.content}</span>
              {hint.quote && (
                <span className="inline-flex items-start gap-1 text-muted-foreground">
                  <Quote className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                  <span>{hint.quote}</span>
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Existing answer summary when not editing */}
      {item.answer !== null && !editing && (
        <div className="rounded-md border bg-background px-2.5 py-2 text-[11px]">
          <span className="text-muted-foreground">Recorded reason: </span>
          <span className="text-foreground">{item.answer.reason}</span>
        </div>
      )}

      {/* Inline answer editor */}
      {canWrite && editing && (
        <div className="flex flex-col gap-2.5 rounded-md border bg-background p-3">
          <FieldGroup>
            <Field>
              <FieldLabel>Is {column} known before the outcome is observed?</FieldLabel>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant={choice === "before" ? "default" : "outline"}
                  disabled={saving}
                  onClick={() => setChoice("before")}
                >
                  <CheckCircle2 data-icon="inline-start" />
                  Yes — known before outcome
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={choice === "after" ? "destructive" : "outline"}
                  disabled={saving}
                  onClick={() => setChoice("after")}
                >
                  <Ban data-icon="inline-start" />
                  No — known after outcome (forbid)
                </Button>
              </div>
            </Field>

            <Field>
              <FieldLabel htmlFor={`timing-reason-${column}`}>Reason (required)</FieldLabel>
              <Textarea
                id={`timing-reason-${column}`}
                rows={2}
                disabled={saving}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={
                  choice === "before"
                    ? "e.g. Recorded at registration before any outcome event occurs."
                    : "e.g. Measured only after the call or outcome completes — leaks target."
                }
              />
            </Field>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="xs" disabled={saving || !reason.trim()} onClick={() => void handleSubmit()}>
                {saving && <Spinner data-icon="inline-start" />}
                Save timing answer
              </Button>
              {item.answer !== null && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => {
                    setChoice(item.answer?.known_before ? "before" : "after");
                    setReason(item.answer?.reason ?? "");
                    setRowError(null);
                    setEditing(false);
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>
          </FieldGroup>

          {rowError && <StudioErrorAlert error={rowError} />}
        </div>
      )}

      {!canWrite && item.answer === null && (
        <span className="text-[11px] text-muted-foreground">Write access required to record a timing answer.</span>
      )}
    </li>
  );
}

export function TimingQuestionsCard({
  projectId,
  workspaceId,
  datasetId,
  canWrite,
  checked,
  onSelectPhase,
}: {
  projectId: string;
  workspaceId: string;
  datasetId: string | null | undefined;
  canWrite: boolean;
  checked: boolean;
  onSelectPhase: (phase: WorkflowPhaseKey) => void;
}) {
  const queryClient = useQueryClient();
  const [filterMode, setFilterMode] = useState<TimingFilterMode>("all");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const questionsQuery = useApiQuery(
    dswTimingQuestionsKey(projectId, workspaceId),
    async (signal) => (await dswHandoff.getTimingQuestions(projectId, workspaceId, signal)).data,
    {
      enabled: checked && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const questions = questionsQuery.data ?? [];
  const summary = useMemo(() => summarizeTimingQuestions(questions), [questions]);
  const visible = useMemo(() => filterTimingQuestions(questions, filterMode, search), [questions, filterMode, search]);

  const handleSaveAnswer = async (column: string, knownBefore: boolean, reason: string) => {
    setNotice(null);
    try {
      const res = await dswHandoff.answerTiming(projectId, workspaceId, {
        column,
        known_before: knownBefore,
        reason,
      });
      setNotice(
        res.data.constraint
          ? `Recorded timing for "${column}" (known after outcome) and added a binding forbidden_column constraint.`
          : `Recorded timing for "${column}" (known before outcome).`,
      );
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      throw describeHandoffError(err, { area: "answer", projectId, datasetId });
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
            <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Timing & leakage questions</span>
            {!summary.isWithheld && summary.total > 0 && (
              <Badge variant="secondary" className="font-mono text-[11px]">
                {summary.answeredCount}/{summary.total} answered
              </Badge>
            )}
            {summary.forbiddenCount > 0 && (
              <Badge variant="outline" className="border-destructive/35 bg-destructive/10 text-[11px] text-destructive">
                {summary.forbiddenCount} forbidden
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            Confirm for every non-outcome column whether it is known before the outcome is observed. Any column marked
            known after the outcome becomes a binding <code className="font-mono">forbidden_column</code> constraint.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {!checked && (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No dataset checked yet</EmptyTitle>
              <EmptyDescription>Run intake checks first to generate per-column timing questions.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}

        {checked && questionsQuery.isPending && (
          <div className="flex flex-col gap-2" role="status" aria-label="Loading timing questions">
            <Skeleton className="h-20 w-full rounded-lg" />
            <Skeleton className="h-20 w-full rounded-lg" />
          </div>
        )}

        {checked && questionsQuery.isError && (
          <StudioErrorAlert
            error={describeHandoffError(questionsQuery.error, { area: "questions", projectId, datasetId })}
            onAction={() => void questionsQuery.refetch()}
          />
        )}

        {checked && !questionsQuery.isPending && !questionsQuery.isError && summary.isWithheld && (
          <Alert className="border-amber-500/35 bg-amber-500/10">
            <Lock className="text-amber-700 dark:text-amber-300" />
            <AlertTitle className="text-amber-950 dark:text-amber-100">
              {summary.withheldCount} timing question{summary.withheldCount === 1 ? "" : "s"} withheld
            </AlertTitle>
            <AlertDescription className="flex flex-col gap-2.5 text-amber-900/90 text-xs dark:text-amber-200/90">
              <p>
                Column names and leakage effect sizes stay hidden until you state a prediction and open the outcome
                chart in Phase 6 (<code className="font-mono">POST /eda/outcome</code>).
              </p>
              <div>
                <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase("explore")}>
                  Open outcome gate in Explore
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {checked &&
          !questionsQuery.isPending &&
          !questionsQuery.isError &&
          !summary.isWithheld &&
          summary.total === 0 && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No timing questions</EmptyTitle>
                <EmptyDescription>No non-outcome columns need timing confirmation for this dataset.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

        {checked &&
          !questionsQuery.isPending &&
          !questionsQuery.isError &&
          !summary.isWithheld &&
          summary.total > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-44 flex-1 sm:max-w-xs">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Filter timing questions by column…"
                    aria-label="Filter timing questions"
                    className="pl-8 text-xs"
                  />
                </div>

                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  spacing={0}
                  value={filterMode}
                  onValueChange={(value) => {
                    if (value === "all" || value === "open" || value === "answered" || value === "forbidden") {
                      setFilterMode(value);
                    }
                  }}
                  aria-label="Filter timing question status"
                >
                  <ToggleGroupItem value="all" className="text-xs">
                    All ({summary.total})
                  </ToggleGroupItem>
                  <ToggleGroupItem value="open" className="text-xs">
                    Open ({summary.openCount})
                  </ToggleGroupItem>
                  <ToggleGroupItem value="answered" className="text-xs">
                    Answered ({summary.answeredCount})
                  </ToggleGroupItem>
                  <ToggleGroupItem value="forbidden" className="text-xs">
                    Forbidden ({summary.forbiddenCount})
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>

              {notice && (
                <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
                  {notice}
                </p>
              )}

              {visible.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>No matching timing questions</EmptyTitle>
                    <EmptyDescription>Adjust your search or status filter.</EmptyDescription>
                  </EmptyHeader>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setSearch("");
                      setFilterMode("all");
                    }}
                  >
                    Clear filters
                  </Button>
                </Empty>
              ) : (
                <ul className="flex flex-col gap-2.5">
                  {visible.map((item) => (
                    <TimingQuestionRow key={item.id} item={item} canWrite={canWrite} onSave={handleSaveAnswer} />
                  ))}
                </ul>
              )}
            </>
          )}
      </CardContent>
    </Card>
  );
}
