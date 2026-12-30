"use client";

import { useEffect, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, FlaskConical, HelpCircle, Target } from "lucide-react";
import { toast } from "sonner";

import { RunAnswerNotice, useRunAnswerGate } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { invalidateHswWorkspace, useHswMutationScope, useHswStudioSummary } from "@/hooks/use-hsw-workflow";
import { type HypothesisItem, hswApi, type ResearchQuestionItem } from "@/lib/api/services/hsw";

import { FAMILY_CARDS } from "./question-families";

/* ============================================================================
 * 1. RESEARCH INTAKE & PURPOSE DIALOG
 * ========================================================================== */
export function IntakeDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
  initialProblem = "",
  initialScope = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string;
  initialProblem?: string;
  initialScope?: string;
}) {
  const queryClient = useQueryClient();
  const gate = useRunAnswerGate();
  const { runId, reportError } = useHswMutationScope(projectId, workspaceId);
  const [problem, setProblem] = useState(initialProblem);
  const [scope, setScope] = useState(initialScope);
  const [decisionUse, setDecisionUse] = useState("");
  const [ifA, setIfA] = useState("");
  const [ifB, setIfB] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setProblem(initialProblem);
      setScope(initialScope);
    }
  }, [open, initialProblem, initialScope]);

  const handleSave = async () => {
    if (saving || !problem.trim()) return;
    if (!(await gate.confirm("the research intake and problem framing"))) return;
    setSaving(true);
    try {
      await hswApi.saveIntake(
        projectId,
        workspaceId,
        {
          problem: problem.trim(),
          scope: scope.trim(),
        },
        runId,
      );
      if (decisionUse.trim() && ifA.trim() && ifB.trim()) {
        await hswApi.savePurpose(
          projectId,
          workspaceId,
          {
            use: decisionUse.trim(),
            if_a: ifA.trim(),
            if_b: ifB.trim(),
            same_action: false,
          },
          runId,
        );
      }
      toast.success("Research intake & problem framing saved.");
      onOpenChange(false);
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      reportError(err, "Could not save research intake.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-6 py-5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
              <Target className="size-4" aria-hidden />
            </span>
            <div>
              <DialogTitle className="font-heading text-base font-semibold">
                Define research problem &amp; purpose
              </DialogTitle>
              <DialogDescription className="text-xs">
                State the scientific problem, boundaries, and what decision the study&apos;s answer will change.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">
          <FieldGroup className="gap-5">
            <Field>
              <FieldLabel htmlFor="dlg-hsw-problem">Research problem</FieldLabel>
              <FieldDescription>What core question or operational decision does this study serve?</FieldDescription>
              <Textarea
                id="dlg-hsw-problem"
                rows={3}
                value={problem}
                onChange={(e) => setProblem(e.target.value)}
                placeholder="e.g., Identify which pre-decision applicant attributes predict loan approval without leaking post-decision fields."
                className="text-sm"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="dlg-hsw-scope">Scope &amp; boundaries</FieldLabel>
              <FieldDescription>
                Target population, time window, and key exclusions inherited from your Data Card.
              </FieldDescription>
              <Input
                id="dlg-hsw-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                placeholder="e.g., 1,520 retail loan applications (2024–2025), grouped by customer_id"
                className="w-full text-sm"
              />
            </Field>

            <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-4">
              <div className="flex flex-col gap-0.5">
                <span className="font-medium text-xs text-foreground">How the findings will be used (optional)</span>
                <span className="text-[11.5px] text-muted-foreground">
                  Specify how two different findings (Answer A vs Answer B) lead to different actions.
                </span>
              </div>
              <Input
                value={decisionUse}
                onChange={(e) => setDecisionUse(e.target.value)}
                placeholder="Decision informed (e.g., Credit underwriting scoring rules)"
                className="w-full bg-background text-xs"
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  value={ifA}
                  onChange={(e) => setIfA(e.target.value)}
                  placeholder="If answer A → action taken…"
                  className="w-full bg-background text-xs"
                />
                <Input
                  value={ifB}
                  onChange={(e) => setIfB(e.target.value)}
                  placeholder="If answer B → different action…"
                  className="w-full bg-background text-xs"
                />
              </div>
            </div>
          </FieldGroup>
        </div>

        <RunAnswerNotice className="border-t px-6 py-2" />
        <DialogFooter className="m-0 border-t bg-muted/40 px-6 py-3.5">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={saving || !problem.trim()} onClick={() => void handleSave()}>
            {saving && <Spinner data-icon="inline-start" />}
            Save problem framing
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
 * 2. PROPOSE RESEARCH QUESTION DIALOG (with Family Selector Cards)
 * ========================================================================== */

export function ProposeQuestionDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string;
}) {
  const queryClient = useQueryClient();
  const gate = useRunAnswerGate();
  const { runId, reportError } = useHswMutationScope(projectId, workspaceId);
  const [family, setFamily] = useState<string>("explore");
  const [roleInputs, setRoleInputs] = useState<Record<string, string>>({});
  const [text, setText] = useState("");
  const [whyItMatters, setWhyItMatters] = useState("");
  const [unit, setUnit] = useState("");
  const [population, setPopulation] = useState("");
  const [doneWhen, setDoneWhen] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selectedCard = FAMILY_CARDS.find((c) => c.value === family) ?? FAMILY_CARDS[0];

  const handleSubmit = async () => {
    if (submitting || !text.trim()) return;
    const targets: Record<string, string[]> = {};
    for (const roleKey of selectedCard.requiredRoles) {
      const cols = (roleInputs[roleKey] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (cols.length > 0) targets[roleKey] = cols;
    }
    if (!(await gate.confirm("a research question of your own"))) return;
    setSubmitting(true);
    try {
      await hswApi.proposeQuestion(
        projectId,
        workspaceId,
        {
          text: text.trim(),
          kind: family,
          family,
          why_it_matters: whyItMatters.trim(),
          unit: unit.trim(),
          population: population.trim(),
          targets,
          done_when: doneWhen.trim(),
        },
        runId,
      );
      toast.success("Research question recorded.");
      setText("");
      setRoleInputs({});
      setWhyItMatters("");
      setUnit("");
      setPopulation("");
      setDoneWhen("");
      onOpenChange(false);
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      reportError(err, "Could not record research question.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-6 py-5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
              <HelpCircle className="size-4" aria-hidden />
            </span>
            <div>
              <DialogTitle className="font-heading text-base font-semibold">Propose a research question</DialogTitle>
              <DialogDescription className="text-xs">
                Choose the scientific question family (determines required roles and claim ceiling), then state the
                question precisely.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">
          <FieldGroup className="gap-5">
            {/* Visual Question Family Selector */}
            <Field>
              <FieldLabel>Question family</FieldLabel>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {FAMILY_CARDS.map((card) => {
                  const selected = family === card.value;
                  return (
                    <button
                      key={card.value}
                      type="button"
                      onClick={() => setFamily(card.value)}
                      className={cn(
                        "flex flex-col gap-1 rounded-lg border p-2.5 text-left transition-colors",
                        selected
                          ? "border-foreground bg-muted/40 ring-1 ring-foreground/20"
                          : "border-border bg-background hover:bg-muted/30",
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-medium text-xs text-foreground">{card.label}</span>
                        {selected && <Check className="size-3.5 text-foreground" aria-hidden />}
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground">{card.roles}</span>
                      <span className="text-[11px] text-muted-foreground leading-snug">{card.desc}</span>
                    </button>
                  );
                })}
              </div>
            </Field>

            {/* Dynamic required column roles for the selected family */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {selectedCard.requiredRoles.map((roleKey) => (
                <Field key={roleKey}>
                  <FieldLabel htmlFor={`dlg-role-${roleKey}`} className="capitalize">
                    {roleKey} column(s)
                  </FieldLabel>
                  <Input
                    id={`dlg-role-${roleKey}`}
                    value={roleInputs[roleKey] ?? ""}
                    onChange={(e) => setRoleInputs((prev) => ({ ...prev, [roleKey]: e.target.value }))}
                    placeholder={
                      roleKey === "target" || roleKey === "outcome"
                        ? "e.g., loan_approved"
                        : "e.g., credit_score, annual_income, existing_debt"
                    }
                    className="w-full font-mono text-xs"
                  />
                </Field>
              ))}
            </div>

            <Field>
              <FieldLabel htmlFor="dlg-q-text">Research question</FieldLabel>
              <Textarea
                id="dlg-q-text"
                rows={2}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="e.g., How accurately do credit_score, annual_income, and existing_debt predict loan_approved on unseen applicants?"
                className="text-sm"
              />
            </Field>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="dlg-q-unit">Unit of observation</FieldLabel>
                <Input
                  id="dlg-q-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="e.g., loan application (grouped by customer_id)"
                  className="w-full text-sm"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="dlg-q-pop">Target population</FieldLabel>
                <Input
                  id="dlg-q-pop"
                  value={population}
                  onChange={(e) => setPopulation(e.target.value)}
                  placeholder="e.g., Retail loan applicants (2024–2025)"
                  className="w-full text-sm"
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="dlg-q-why">Why it matters (optional)</FieldLabel>
                <Input
                  id="dlg-q-why"
                  value={whyItMatters}
                  onChange={(e) => setWhyItMatters(e.target.value)}
                  placeholder="Scientific or practical motivation"
                  className="w-full text-sm"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="dlg-q-done">Completion criterion (optional)</FieldLabel>
                <Input
                  id="dlg-q-done"
                  value={doneWhen}
                  onChange={(e) => setDoneWhen(e.target.value)}
                  placeholder="e.g., Out-of-sample AUC & calibration on holdout"
                  className="w-full text-sm"
                />
              </Field>
            </div>
          </FieldGroup>
        </div>

        <RunAnswerNotice className="border-t px-6 py-2" />
        <DialogFooter className="m-0 border-t bg-muted/40 px-6 py-3.5">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={submitting || !text.trim()} onClick={() => void handleSubmit()}>
            {submitting && <Spinner data-icon="inline-start" />}
            Record question
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
 * 3. WRITE FORMAL HYPOTHESIS DIALOG
 * ========================================================================== */
const HYPOTHESIS_FORM_CARDS = [
  { value: "effect", label: "Effect", desc: "Directional change or causal effect" },
  { value: "performance", label: "Performance", desc: "Predictive gain over baseline" },
  { value: "structure", label: "Structure", desc: "Cluster, latent factor, or subgroup" },
  { value: "equivalence", label: "Equivalence", desc: "Effect lies within a null bound" },
] as const;

export function WriteHypothesisDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
  questions,
  revising = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string;
  questions: ResearchQuestionItem[];
  /** A current hypothesis to write a new version of: the form starts from it and the new one replaces it. */
  revising?: HypothesisItem | null;
}) {
  const queryClient = useQueryClient();
  const gate = useRunAnswerGate();
  const { runId, reportError } = useHswMutationScope(projectId, workspaceId);
  const primaryQuestion = questions.find((q) => Boolean(q.chosen || q.chosen_by)) ?? questions[0];

  const [questionId, setQuestionId] = useState(primaryQuestion?.id ?? "");
  const [form, setForm] = useState<string>("performance");
  const [statement, setStatement] = useState("");
  const [refutedIf, setRefutedIf] = useState("");
  const [rival, setRival] = useState(false);
  const [theory, setTheory] = useState("");
  const [grounds, setGrounds] = useState<string[]>([]);
  const [mechanism, setMechanism] = useState("");
  const [rivalPrediction, setRivalPrediction] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const summary = useHswStudioSummary(projectId, workspaceId, runId);
  // A theory rests on kept sources whose quote was checked; the handoff refuses any other.
  const sources = (summary.data?.evidence?.verified_literature ?? []).filter(
    (card) => card.included && card.quote_checked,
  );
  const rounds = summary.data?.review?.critique?.rounds ?? null;
  const reviewSpent = Boolean(rounds && rounds.used >= rounds.max);
  const missing = [
    ...(statement.trim() ? [] : ["the statement"]),
    ...(mechanism.trim() ? [] : ["the mechanism"]),
    ...(grounds.length > 0 ? [] : ["at least one source for the theory"]),
    ...(rival && !rivalPrediction.trim() ? ["how the rival's prediction differs"] : []),
  ];

  // Start from the hypothesis being revised, each time the dialog opens on it.
  useEffect(() => {
    if (!open || !revising) return;
    // The progress payload names the question `question`; older payloads, `question_id`.
    setQuestionId(revising.question_id ?? revising.question ?? "");
    setForm(revising.form || "performance");
    setStatement(revising.statement ?? "");
    setRefutedIf(revising.refuted_if ?? "");
    setRival(Boolean(revising.rival));
    setTheory(revising.chain?.theory ?? "");
    setGrounds(revising.chain?.theory_grounds ?? []);
    setMechanism(revising.chain?.mechanism ?? "");
    setRivalPrediction(revising.rival_prediction ?? "");
  }, [open, revising]);

  // A new hypothesis starts on the run's chosen question each time the form opens, not on the
  // question a revision opened before.
  useEffect(() => {
    if (open && !revising && primaryQuestion?.id) setQuestionId(primaryQuestion.id);
  }, [open, revising, primaryQuestion?.id]);

  const handleSubmit = async () => {
    const targetQ = questionId || primaryQuestion?.id;
    if (submitting || !targetQ) return;
    if (missing.length > 0) {
      toast.error("The hypothesis is not complete", { description: `Add ${missing.join(", ")}.` });
      return;
    }
    if (!(await gate.confirm("a hypothesis"))) return;
    setSubmitting(true);
    try {
      await hswApi.writeHypothesis(
        projectId,
        workspaceId,
        {
          question_id: targetQ,
          form,
          statement: statement.trim(),
          refuted_if: refutedIf.trim() || null,
          rival,
          chain: { theory: theory.trim(), theory_grounds: grounds, mechanism: mechanism.trim() },
          ...(rival ? { rival_prediction: rivalPrediction.trim() } : {}),
          ...(revising ? { replaces: revising.id } : {}),
        },
        runId,
      );
      toast.success(revising ? "Hypothesis revised." : "Hypothesis recorded.");
      setStatement("");
      setRefutedIf("");
      setRival(false);
      setTheory("");
      setGrounds([]);
      setMechanism("");
      setRivalPrediction("");
      onOpenChange(false);
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      reportError(err, "Could not record hypothesis.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-6 py-5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
              <FlaskConical className="size-4" aria-hidden />
            </span>
            <div>
              <DialogTitle className="font-heading text-base font-semibold">
                {revising ? "Revise this hypothesis" : "Write a formal hypothesis"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                {revising
                  ? "Change what needs changing; the new version replaces the old one, which stays on the record."
                  : "Anchor a testable claim to a research question and specify what empirical result would refute it."}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">
          {reviewSpent && (
            <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
              All {rounds?.max} review rounds of this run are used, so no review will read what you write now. The run
              can hand it off only if it repairs a finding of the last review; otherwise, start a new run from the same
              Data Card.
            </p>
          )}
          <FieldGroup className="gap-5">
            <Field>
              <FieldLabel>Anchored research question</FieldLabel>
              {revising && (
                <FieldDescription>
                  A revision stays on the same question. To put it on another question, withdraw it and write a new one.
                </FieldDescription>
              )}
              <Select
                value={questionId || primaryQuestion?.id || ""}
                onValueChange={setQuestionId}
                disabled={Boolean(revising)}
              >
                <SelectTrigger className="w-full text-xs">
                  <SelectValue placeholder="Select research question" />
                </SelectTrigger>
                <SelectContent>
                  {questions.map((q) => (
                    <SelectItem key={q.id} value={q.id} className="text-xs">
                      {q.text}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel>Hypothesis form</FieldLabel>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {HYPOTHESIS_FORM_CARDS.map((card) => {
                  const selected = form === card.value;
                  return (
                    <button
                      key={card.value}
                      type="button"
                      onClick={() => setForm(card.value)}
                      className={cn(
                        "flex flex-col gap-0.5 rounded-lg border p-2.5 text-left transition-colors",
                        selected
                          ? "border-foreground bg-muted/40 ring-1 ring-foreground/20"
                          : "border-border bg-background hover:bg-muted/30",
                      )}
                    >
                      <span className="font-medium text-xs text-foreground">{card.label}</span>
                      <span className="text-[10.5px] text-muted-foreground leading-snug">{card.desc}</span>
                    </button>
                  );
                })}
              </div>
            </Field>

            <Field>
              <FieldLabel htmlFor="dlg-h-stmt">Hypothesis statement</FieldLabel>
              <Textarea
                id="dlg-h-stmt"
                rows={2}
                value={statement}
                onChange={(e) => setStatement(e.target.value)}
                placeholder="e.g., Pre-decision credit_score and debt-to-income ratio achieve ROC-AUC >= 0.78 on the sealed confirmation holdout."
                className="text-sm"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="dlg-h-refute">Falsification criterion (Refuted if)</FieldLabel>
              <FieldDescription>What concrete outcome on the sealed holdout would falsify this claim?</FieldDescription>
              <Textarea
                id="dlg-h-refute"
                rows={2}
                value={refutedIf}
                onChange={(e) => setRefutedIf(e.target.value)}
                placeholder="e.g., Holdout ROC-AUC falls below 0.65 or does not outperform the majority-class baseline after grouping by customer_id."
                className="text-sm"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="dlg-h-theory">Theory</FieldLabel>
              <FieldDescription>
                The general idea this hypothesis follows from, as the sources state it.
              </FieldDescription>
              <Textarea
                id="dlg-h-theory"
                rows={2}
                value={theory}
                onChange={(e) => setTheory(e.target.value)}
                placeholder="e.g., Delivery delays lower customer satisfaction regardless of region."
                className="text-sm"
              />
            </Field>

            <Field>
              <FieldLabel>Sources for the theory</FieldLabel>
              <FieldDescription>
                {sources.length > 0
                  ? "Pick the kept sources whose checked quote supports the theory."
                  : "No kept source with a checked quote yet: verify sources in Literature first."}
              </FieldDescription>
              {sources.length > 0 && (
                <div className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-lg border p-2">
                  {sources.map((card) => (
                    <label
                      key={card.id}
                      htmlFor={`ground-${card.id}`}
                      className="flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-muted/40"
                    >
                      <Checkbox
                        id={`ground-${card.id}`}
                        checked={grounds.includes(card.id)}
                        onCheckedChange={(v) =>
                          setGrounds((prev) => (v ? [...prev, card.id] : prev.filter((id) => id !== card.id)))
                        }
                        className="mt-0.5"
                      />
                      <span className="min-w-0 text-foreground leading-snug">{card.title}</span>
                    </label>
                  ))}
                </div>
              )}
            </Field>

            <Field>
              <FieldLabel htmlFor="dlg-h-mechanism">Mechanism</FieldLabel>
              <FieldDescription>How the theory produces the predicted result in this data.</FieldDescription>
              <Textarea
                id="dlg-h-mechanism"
                rows={2}
                value={mechanism}
                onChange={(e) => setMechanism(e.target.value)}
                placeholder="e.g., Late orders arrive after the promised date, so buyers rate the order lower."
                className="text-sm"
              />
            </Field>

            <label
              htmlFor="hypothesis-rival"
              className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"
            >
              <Checkbox id="hypothesis-rival" checked={rival} onCheckedChange={(v) => setRival(Boolean(v))} />
              <span>Record as a competing / rival explanation</span>
            </label>

            {rival && (
              <Field>
                <FieldLabel htmlFor="dlg-h-rival">How its prediction differs</FieldLabel>
                <FieldDescription>What this rival predicts that the main hypothesis does not.</FieldDescription>
                <Textarea
                  id="dlg-h-rival"
                  rows={2}
                  value={rivalPrediction}
                  onChange={(e) => setRivalPrediction(e.target.value)}
                  placeholder="e.g., If region, not delay, drives ratings, the gap stays the same for on-time orders."
                  className="text-sm"
                />
              </Field>
            )}
          </FieldGroup>
        </div>

        <RunAnswerNotice className="border-t px-6 py-2" />
        <DialogFooter className="m-0 border-t bg-muted/40 px-6 py-3.5">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={submitting || missing.length > 0}
            title={missing.length > 0 ? `Add ${missing.join(", ")}` : undefined}
            onClick={() => void handleSubmit()}
          >
            {submitting && <Spinner data-icon="inline-start" />}
            {revising ? "Save new version" : "Save hypothesis"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Withdraw a hypothesis with the reason; it stays on the record, out of the current set. */
export function WithdrawHypothesisDialog({
  hypothesis,
  onOpenChange,
  projectId,
  workspaceId,
}: {
  hypothesis: HypothesisItem | null;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string;
}) {
  const queryClient = useQueryClient();
  const gate = useRunAnswerGate();
  const { runId, reportError } = useHswMutationScope(projectId, workspaceId);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!hypothesis || submitting || !reason.trim()) return;
    if (!(await gate.confirm("the withdrawal of a hypothesis"))) return;
    setSubmitting(true);
    try {
      await hswApi.withdrawHypothesis(projectId, workspaceId, hypothesis.id, reason.trim(), runId);
      toast.success("Hypothesis withdrawn.");
      setReason("");
      onOpenChange(false);
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      reportError(err, "Could not withdraw the hypothesis.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={hypothesis !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Withdraw this hypothesis?</DialogTitle>
          <DialogDescription className="line-clamp-3">{hypothesis?.statement}</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="withdraw-reason">Why</FieldLabel>
          <FieldDescription>It stays on the record. To change it, withdraw it and write it again.</FieldDescription>
          <Textarea
            id="withdraw-reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Written without its reasoning; replaced by a complete version."
            className="text-sm"
          />
        </Field>
        <RunAnswerNotice />
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={submitting || !reason.trim()} onClick={() => void submit()}>
            {submitting && <Spinner data-icon="inline-start" />}
            Withdraw
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
