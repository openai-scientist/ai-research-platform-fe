"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { Check, Lock, Plus } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { invalidateHswWorkspace } from "@/hooks/use-hsw-workflow";
import {
  hswApi,
  type QuestionCanvasResponse,
  type QuestionProgressResponse,
  type ResearchQuestionItem,
} from "@/lib/api/services/hsw";

import { IntakeDialog, ProposeQuestionDialog } from "./hsw-dialogs";
import { DiscourseFlowGraph } from "./hsw-visuals";

const CLAIM_CEILING_BY_FAMILY: Record<string, string> = {
  describe: "Descriptive",
  monitor: "Descriptive",
  measure: "Descriptive",
  explore: "Exploratory",
  structure: "Exploratory",
  compare: "Association",
  associate: "Association",
  predict: "Predictive",
  effect: "Causal",
  other: "Exploratory",
};

export function HswContextTab({
  projectId,
  workspaceId,
  canWrite,
  progress,
  canvas,
  onOpenHypotheses,
}: {
  projectId: string;
  workspaceId: string;
  canWrite: boolean;
  progress: QuestionProgressResponse | undefined;
  canvas: QuestionCanvasResponse | undefined;
  onOpenHypotheses?: () => void;
}) {
  const queryClient = useQueryClient();

  const questions: ResearchQuestionItem[] = progress?.questions ?? [];
  const primary = questions.find((question) => question.chosen || question.chosen_by);
  const hypothesesCount = progress?.hypotheses?.length ?? 0;
  const intake = canvas?.intake;
  const linkedData = progress?.data;
  const unseenRows = linkedData?.held_out?.unseen ?? null;

  const [intakeOpen, setIntakeOpen] = useState(false);
  const [proposeOpen, setProposeOpen] = useState(false);
  const [choosingId, setChoosingId] = useState<string | null>(null);

  const flowColumns = useMemo(() => {
    const cols = new Set<string>();
    for (const q of questions) {
      for (const list of Object.values(q.targets ?? {})) {
        for (const c of list) cols.add(c);
      }
    }
    return Array.from(cols);
  }, [questions]);

  const handleChooseQuestion = async (q: ResearchQuestionItem) => {
    if (!canWrite || choosingId) return;
    setChoosingId(q.id);
    try {
      await hswApi.chooseQuestion(
        projectId,
        workspaceId,
        q.id,
        "Selected as primary research question for downstream hypothesis and design stages.",
      );
      toast.success("Primary research question selected.");
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not choose research question.");
    } finally {
      setChoosingId(null);
    }
  };

  return (
    <article className="@container flex w-full flex-col gap-6 bg-background px-5 py-5 sm:px-6">
      {/* 1. Compact provenance & action strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
          {linkedData?.workspace_id ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Lock className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden />
              Data Card pinned
            </span>
          ) : (
            <span>No Data Card pinned</span>
          )}
          {linkedData?.readiness && (
            <>
              <span aria-hidden>·</span>
              <span className="capitalize">{linkedData.readiness} ceiling</span>
            </>
          )}
          {unseenRows != null && (
            <>
              <span aria-hidden>·</span>
              <span>{unseenRows} unseen holdout rows</span>
            </>
          )}
        </div>

        {canWrite && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 whitespace-nowrap"
              onClick={() => setIntakeOpen(true)}
            >
              {intake?.problem ? "Edit context" : "Define problem"}
            </Button>
            <Button type="button" size="xs" className="h-7 whitespace-nowrap" onClick={() => setProposeOpen(true)}>
              <Plus data-icon="inline-start" />
              Propose question
            </Button>
          </div>
        )}
      </div>

      {/* 3. Flat 2-column context (Problem & Scope | Inherited Data Context) */}
      <section className="grid grid-cols-1 gap-6 border-b border-border/60 pb-5 @2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5">
          <h3 className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
            Problem &amp; scope
          </h3>
          {intake?.problem ? (
            <>
              <p className="text-sm font-medium text-foreground leading-relaxed">{intake.problem}</p>
              {intake.scope && (
                <p className="font-mono text-[11.5px] text-muted-foreground leading-relaxed">{intake.scope}</p>
              )}
            </>
          ) : (
            <p className="text-muted-foreground text-xs leading-relaxed">
              No problem statement recorded yet. Start the Question agent or click &ldquo;Define problem&rdquo; to frame
              the decision this study informs.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5 md:border-l md:border-border/60 md:pl-6">
          <h3 className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
            Inherited data context
          </h3>
          <p className="text-foreground/85 text-xs leading-relaxed">
            {linkedData?.domain ??
              "Domain not confirmed yet — only describe, explore, or structure questions are allowed until confirmed."}
          </p>
        </div>
      </section>

      {primary && (
        <section className="border-l-2 border-primary pl-4">
          <h3 className="text-muted-foreground text-xs">Primary research question</h3>
          <p className="mt-1 font-medium">{primary.text}</p>
        </section>
      )}

      {/* 2. Soft Curved Bézier Discourse Flow Graph */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
            Research flow · Data → Question → Hypotheses
          </span>
          <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
            {questions.length}Q → {hypothesesCount}H
          </span>
        </div>
        <DiscourseFlowGraph
          dataLabel={
            linkedData?.readiness
              ? `Data Card (${linkedData.readiness})`
              : linkedData?.workspace_id
                ? "Data Card"
                : "No linked data"
          }
          linkedQuestions={new Set(progress?.hypotheses?.map((h) => h.question_id))}
          columns={flowColumns}
          questions={questions}
          hypothesesCount={hypothesesCount}
          onOpenHypotheses={onOpenHypotheses}
        />
      </section>

      {/* 4. Clean Research Questions list */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-heading font-semibold text-base text-foreground tracking-tight">
            Research questions and alternatives
          </h3>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{questions.length} recorded</span>
        </div>

        {questions.length === 0 ? (
          <p className="border-y border-border/60 py-4 text-muted-foreground text-xs leading-relaxed">
            No research questions proposed yet. Start the Question agent to draft candidates from your Data Card, or
            click &ldquo;Propose question&rdquo; above.
          </p>
        ) : (
          <ol className="divide-y divide-border/60 border-y border-border/60">
            {questions.map((q, idx) => {
              const isPrimary = Boolean(q.chosen || q.chosen_by);
              const ceiling = CLAIM_CEILING_BY_FAMILY[q.family] ?? "Exploratory";
              const targetEntries = Object.entries(q.targets ?? {}).filter(([, cols]) => cols.length > 0);
              return (
                <motion.li
                  id={"question-" + q.id}
                  tabIndex={-1}
                  key={q.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, delay: idx * 0.06, ease: [0.16, 1, 0.3, 1] }}
                  className="flex flex-wrap items-start justify-between gap-4 py-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                        Q{idx + 1}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground capitalize">
                        {q.family} · ceiling: {ceiling}
                      </span>
                      {q.unit && <span className="font-mono text-[11px] text-muted-foreground">· {q.unit}</span>}
                    </div>
                    <p className="mt-1.5 font-heading text-[15px] font-medium text-foreground leading-snug">{q.text}</p>
                    {q.why_it_matters && (
                      <p className="mt-1 text-muted-foreground text-xs leading-relaxed">{q.why_it_matters}</p>
                    )}
                    {targetEntries.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[11px]">
                        {targetEntries.map(([role, cols]) => (
                          <span
                            key={role}
                            className="rounded-md bg-sky-500/8 px-2 py-0.5 text-sky-900 dark:text-sky-200"
                          >
                            {role}: {cols.join(", ")}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0">
                    {isPrimary ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                        <Check className="size-3" aria-hidden />
                        Primary
                      </span>
                    ) : canWrite ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={choosingId !== null}
                        onClick={() => void handleChooseQuestion(q)}
                        className="h-7 text-xs"
                      >
                        {choosingId === q.id ? "Choosing…" : "Choose primary"}
                      </Button>
                    ) : (
                      <span className="font-mono text-[11px] text-muted-foreground">Candidate</span>
                    )}
                  </div>
                </motion.li>
              );
            })}
          </ol>
        )}
      </section>

      {canWrite && (
        <>
          <IntakeDialog
            open={intakeOpen}
            onOpenChange={setIntakeOpen}
            projectId={projectId}
            workspaceId={workspaceId}
            initialProblem={intake?.problem ?? ""}
            initialScope={intake?.scope ?? ""}
          />
          <ProposeQuestionDialog
            open={proposeOpen}
            onOpenChange={setProposeOpen}
            projectId={projectId}
            workspaceId={workspaceId}
          />
        </>
      )}
    </article>
  );
}
