"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import {
  type DockedDecisionOption,
  type DockedDecisionSpec,
  SheetDecisionPanel,
  SheetGateBody,
} from "./sheet/sheet-decision-panel";
import { dedupeDecisionContext, type SheetHoverPreview } from "./sheet/sheet-model";
import {
  type ApprovalRequestItem,
  type AskQuestionItem,
  type QuestionChoiceChallenge,
  type QuestionChoicePreview,
  stripInternalIdsFromCopy,
  summarizeQuestionRefs,
} from "./timeline-reducer";

const ComposerDockContext = createContext(false);

/** True when `StudioComposer` is rendered inside the unified expanding decision dock. */
export function useComposerDocked(): boolean {
  return useContext(ComposerDockContext);
}

const noopHoverPreview = () => undefined;

function actorDisplayName(actor: AskQuestionItem["actor"] | ApprovalRequestItem["actor"], agentLabel: string): string {
  if (actor === "steward") return "Steward";
  if (actor === "critic") return "Skeptic";
  return agentLabel;
}

function formatChallengeScoreBadges(challenge: QuestionChoiceChallenge | null): string[] {
  const s = challenge?.score;
  if (!s) return [];
  return [
    `Data ${s.data}/10`,
    `Lit ${s.literature}/10`,
    `Test ${s.testable}/10`,
    `Purpose ${s.purpose}/10`,
    `Novelty ${s.novelty}/10`,
  ];
}

function QuestionChoicePreviewBlock({ choice }: { choice: QuestionChoicePreview }) {
  const proposedRefs = summarizeQuestionRefs(choice.proposed.refs);
  const proposedScores = formatChallengeScoreBadges(choice.proposed.challenge);
  const proposedPoints = choice.proposed.challenge?.points ?? [];

  return (
    <div className="flex flex-col gap-2.5 text-xs">
      <div className="flex flex-col gap-1.5 rounded-lg border border-border/80 bg-background/80 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="font-mono text-[10px] font-semibold text-foreground/80 uppercase tracking-wider">
            Proposed primary question
          </span>
          <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] text-muted-foreground">
            {choice.proposed.family && <span className="capitalize">{choice.proposed.family}</span>}
            {choice.proposed.ceiling && (
              <>
                <span aria-hidden>·</span>
                <span className="capitalize">{choice.proposed.ceiling}</span>
              </>
            )}
            {choice.proposed.papersCount > 0 && (
              <>
                <span aria-hidden>·</span>
                <span>
                  {choice.proposed.papersCount} {choice.proposed.papersCount === 1 ? "study" : "studies"}
                </span>
              </>
            )}
          </div>
        </div>

        <p className="font-medium text-foreground leading-snug">{choice.proposed.text}</p>

        {proposedRefs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            <span className="font-mono text-[10px] text-muted-foreground">Grounded in:</span>
            {proposedRefs.map((ref) => (
              <span
                key={ref}
                className="rounded border border-border/70 bg-muted/40 px-1.5 py-px font-mono text-[10px] text-muted-foreground"
              >
                {ref}
              </span>
            ))}
          </div>
        )}

        {proposedScores.length > 0 && (
          <div className="flex flex-col gap-1 border-border/60 border-t pt-1.5">
            <div className="flex flex-wrap gap-1">
              {proposedScores.map((badge) => (
                <span
                  key={badge}
                  className="rounded bg-secondary/80 px-1.5 py-px font-mono text-[10px] text-foreground/85 tabular-nums"
                >
                  {badge}
                </span>
              ))}
            </div>
            {choice.proposed.challenge?.score?.why && (
              <p className="text-[11px] text-muted-foreground leading-relaxed">{choice.proposed.challenge.score.why}</p>
            )}
          </div>
        )}

        {proposedPoints.length > 0 && (
          <ul className="flex flex-col gap-1 border-border/60 border-t pt-1.5 text-[11px] text-muted-foreground">
            {proposedPoints.slice(0, 3).map((pt) => (
              <li key={pt.text} className="leading-snug">
                <span className="font-medium text-foreground/80">Challenge note:</span> {pt.text}
              </li>
            ))}
          </ul>
        )}
      </div>

      {choice.alternatives.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              Other open questions ({choice.alternatives.length})
            </span>
          </div>
          <ul className="divide-y divide-border/60 rounded-lg border border-border/70 bg-muted/20">
            {choice.alternatives.map((alt) => {
              const altRefs = summarizeQuestionRefs(alt.refs);
              const altScores = formatChallengeScoreBadges(alt.challenge);
              return (
                <li key={alt.id} className="flex flex-col gap-1 px-2.5 py-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-1.5">
                    <p className="font-medium text-foreground/90 leading-snug">{alt.text}</p>
                    {alt.papersCount > 0 && (
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                        {alt.papersCount} {alt.papersCount === 1 ? "study" : "studies"}
                      </span>
                    )}
                  </div>
                  {alt.whyNot && (
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      <span className="font-medium text-foreground/75">Why not main:</span> {alt.whyNot}
                    </p>
                  )}
                  {(altRefs.length > 0 || altScores.length > 0) && (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {altRefs.map((ref) => (
                        <span
                          key={ref}
                          className="rounded border border-border/60 bg-background/80 px-1.5 py-px font-mono text-[10px] text-muted-foreground"
                        >
                          {ref}
                        </span>
                      ))}
                      {altScores.map((badge) => (
                        <span
                          key={badge}
                          className="rounded bg-secondary/70 px-1.5 py-px font-mono text-[10px] text-muted-foreground tabular-nums"
                        >
                          {badge}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {choice.untakenPapersCount > 0 && (
        <p className="font-mono text-[10.5px] text-muted-foreground">
          {choice.untakenPapersCount} kept {choice.untakenPapersCount === 1 ? "study is" : "studies are"} not yet
          covered by any open question.
        </p>
      )}
    </div>
  );
}

/**
 * Unified bottom composer shell that expands smoothly upward whenever the agent
 * asks the user a question, requests approval, or surfaces a phase decision.
 *
 * The decision tray and the composer share one continuous framed container so
 * picking an option or typing a free-text reply below feels like a single control.
 */
export function ComposerDecisionDock({
  agentLabel = "Data agent",
  activeDecision,
  openAsk,
  openApproval,
  skepticNote,
  canWrite,
  submittingCallId,
  setupChat = false,
  inCanvas = false,
  selectedOptionId,
  onSelectOption,
  onHoverPreview,
  onAnswerAsk,
  onDecideApproval,
  composer,
}: {
  agentLabel?: string;
  activeDecision: DockedDecisionSpec | null;
  openAsk: AskQuestionItem | null;
  openApproval: ApprovalRequestItem | null;
  skepticNote?: string | null;
  canWrite: boolean;
  submittingCallId: string | null;
  setupChat?: boolean;
  inCanvas?: boolean;
  selectedOptionId?: string;
  onSelectOption?: (value: string) => void;
  onHoverPreview?: (preview: SheetHoverPreview | null) => void;
  onAnswerAsk: (
    callId: string,
    payload: { response: "choose" | "answer" | "clarify"; answer: string } | { response: "delegate" | "defer" },
  ) => void;
  onDecideApproval: (input: { callId: string; approve: boolean; prediction?: string; rejectReason?: string }) => void;
  composer: ReactNode;
}) {
  const [prediction, setPrediction] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  const fallbackApprovalId = !activeDecision && !openAsk ? (openApproval?.callId ?? null) : null;
  useEffect(() => {
    void fallbackApprovalId;
    setPrediction("");
    setRejecting(false);
    setRejectReason("");
  }, [fallbackApprovalId]);

  const resolvedDecision = useMemo<DockedDecisionSpec | null>(() => {
    if (activeDecision) return activeDecision;

    if (openAsk) {
      const submitting = submittingCallId === openAsk.callId;
      const allowsDelegate = openAsk.responses.includes("delegate");
      const allowsDefer = openAsk.responses.includes("defer");
      const cleanAskQuestion = stripInternalIdsFromCopy(openAsk.question) || openAsk.question;
      const cleanContextSeen = openAsk.contextSeen ? stripInternalIdsFromCopy(openAsk.contextSeen) : null;
      const cleanExplanation = openAsk.explanation ? stripInternalIdsFromCopy(openAsk.explanation) : null;
      const opts: DockedDecisionOption[] = openAsk.options.map((opt, idx) => ({
        id: `ask-opt-${idx}`,
        label: stripInternalIdsFromCopy(opt.label) || opt.label,
        consequence: opt.consequence ? stripInternalIdsFromCopy(opt.consequence) : undefined,
        recommended: opt.recommended,
        onPick: () => onAnswerAsk(openAsk.callId, { response: "choose", answer: opt.label }),
      }));

      return {
        id: openAsk.callId,
        kicker: `${actorDisplayName(openAsk.actor, agentLabel)} asks you`,
        question: cleanAskQuestion,
        context: dedupeDecisionContext(cleanAskQuestion, cleanContextSeen, cleanExplanation),
        options: opts,
        hint:
          opts.length > 0
            ? inCanvas
              ? `Keys 1–${Math.min(opts.length, 9)}`
              : `Keys 1–${Math.min(opts.length, 9)} or reply below`
            : "Reply below",
        submitting,
        footerActions:
          allowsDelegate || allowsDefer ? (
            <>
              {allowsDelegate && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={!canWrite || submitting}
                  title={openAsk.safeDefault ? `Safe default: ${openAsk.safeDefault}` : undefined}
                  onClick={() => onAnswerAsk(openAsk.callId, { response: "delegate" })}
                >
                  I don&apos;t know
                </Button>
              )}
              {allowsDefer && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={!canWrite || submitting}
                  onClick={() => onAnswerAsk(openAsk.callId, { response: "defer" })}
                >
                  Later
                </Button>
              )}
            </>
          ) : undefined,
      };
    }

    if (openApproval) {
      const submitting = submittingCallId === openApproval.callId;
      const isBudget = openApproval.reason === "budget";
      const approveDisabled = openApproval.needsPrediction && !prediction.trim();
      const rawQuestion = isBudget ? "Turn paused: project budget reached" : openApproval.title;
      const question = stripInternalIdsFromCopy(rawQuestion) || rawQuestion;
      const cleanWhy = openApproval.why ? stripInternalIdsFromCopy(openApproval.why) : null;

      const opts: DockedDecisionOption[] = [
        {
          id: "approve",
          label: isBudget ? "Continue" : "Approve",
          consequence: isBudget ? "Resume the agent turn" : "Apply this change and continue",
          recommended: true,
          disabled: approveDisabled,
          onPick: () =>
            onDecideApproval({
              callId: openApproval.callId,
              approve: true,
              prediction: prediction.trim() || undefined,
            }),
        },
        {
          id: "reject",
          label: rejecting ? "Confirm reject" : "Reject",
          consequence: rejecting ? "Reject and tell the agent why" : "Keep the current state unchanged",
          tone: "destructive",
          onPick: () => {
            if (!rejecting) {
              setRejecting(true);
              return;
            }
            onDecideApproval({
              callId: openApproval.callId,
              approve: false,
              rejectReason: rejectReason.trim() || undefined,
            });
          },
        },
      ];

      const hasPhasePreview = Boolean(openApproval.preview?.fromPhase && openApproval.preview?.toPhase);
      const questionChoice = openApproval.preview?.questionChoice;
      const hasBudgetInfo = isBudget && (openApproval.doneList.length > 0 || openApproval.nextTitle);
      const hasExtra =
        openApproval.needsPrediction || rejecting || hasPhasePreview || Boolean(questionChoice) || hasBudgetInfo;

      return {
        id: openApproval.callId,
        kicker: `${actorDisplayName(openApproval.actor, agentLabel)} asks you`,
        counter: isBudget ? "Budget pause" : "Approval needed",
        question,
        context: dedupeDecisionContext(question, cleanWhy ?? questionChoice?.reason ?? null),
        metrics: openApproval.preview?.metrics ?? [],
        options: opts,
        submitting,
        extraControls: hasExtra ? (
          <div className="flex flex-col gap-2">
            {hasPhasePreview && openApproval.preview?.fromPhase && openApproval.preview?.toPhase && (
              <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground text-xs">
                <Badge variant="secondary" className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                  {openApproval.preview.fromPhase}
                </Badge>
                <ArrowRight className="size-3 text-muted-foreground" aria-hidden="true" />
                <Badge variant="secondary" className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                  {openApproval.preview.toPhase}
                </Badge>
              </div>
            )}
            {questionChoice && <QuestionChoicePreviewBlock choice={questionChoice} />}
            {hasBudgetInfo && (
              <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-2 text-xs">
                {openApproval.doneList.length > 0 && (
                  <p className="text-muted-foreground">Done so far: {openApproval.doneList.join(", ")}</p>
                )}
                {openApproval.nextTitle && (
                  <p className="font-medium text-foreground">Next: {openApproval.nextTitle}</p>
                )}
              </div>
            )}
            {openApproval.needsPrediction && (
              <Input
                value={prediction}
                disabled={!canWrite || submitting}
                maxLength={4000}
                placeholder="Guided mode: state what you expect to happen…"
                aria-label="Prediction before approving"
                onChange={(event) => setPrediction(event.target.value)}
                className="h-8 bg-background text-xs"
              />
            )}
            {rejecting && (
              <Input
                value={rejectReason}
                disabled={!canWrite || submitting}
                maxLength={4000}
                placeholder="Optional reason for rejecting…"
                aria-label="Reason for rejecting"
                onChange={(event) => setRejectReason(event.target.value)}
                className="h-8 bg-background text-xs"
              />
            )}
          </div>
        ) : undefined,
        footerActions: rejecting ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              setRejecting(false);
              setRejectReason("");
            }}
          >
            Cancel reject
          </Button>
        ) : undefined,
      };
    }

    return null;
  }, [
    agentLabel,
    activeDecision,
    canWrite,
    inCanvas,
    onAnswerAsk,
    onDecideApproval,
    openApproval,
    openAsk,
    prediction,
    rejectReason,
    rejecting,
    submittingCallId,
  ]);

  const reducedMotion = useReducedMotion();
  const hasDockedDecision = resolvedDecision !== null;
  const showDecisionComposer = Boolean(composer) && (!inCanvas || (resolvedDecision?.options.length ?? 0) === 0);

  return (
    <ComposerDockContext.Provider value={hasDockedDecision}>
      <div
        data-composer-dock={hasDockedDecision ? "expanded" : "compact"}
        className={cn(
          inCanvas ? "mx-auto min-h-0 w-full max-w-4xl flex-1" : "max-h-[75%] shrink-0",
          hasDockedDecision && "flex min-h-0 flex-col",
          hasDockedDecision && !inCanvas && "bg-background px-3 pt-1.5 pb-3",
          hasDockedDecision && setupChat && "bg-transparent px-4 pb-4",
          hasDockedDecision && !inCanvas && process.env.NODE_ENV !== "production" && "max-md:pb-16",
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          {resolvedDecision ? (
            <motion.div
              key="dock-decision-shell"
              id={`decision-${resolvedDecision.id}`}
              tabIndex={-1}
              initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
              transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
              className={
                inCanvas
                  ? "flex min-h-0 flex-1 flex-col overflow-hidden outline-none"
                  : "flex min-h-0 flex-col overflow-y-auto rounded-2xl border border-amber-500/55 bg-card shadow-sm ring-1 ring-amber-500/20 transition-[border-color,box-shadow] focus-within:border-amber-500/75 dark:border-amber-400/45 dark:ring-amber-400/20"
              }
            >
              {skepticNote && (
                <p className="border-b border-border/60 bg-orange-500/8 px-3.5 py-1.5 text-[11.5px] text-orange-900 dark:text-orange-200">
                  <strong className="font-semibold">Skeptic · </strong>
                  {skepticNote}
                </p>
              )}
              {activeDecision && !setupChat ? (
                <div
                  className={cn(
                    "flex min-h-0 flex-col [overflow-wrap:anywhere]",
                    showDecisionComposer ? "max-h-[48dvh]" : "flex-1",
                  )}
                >
                  <SheetGateBody
                    key={activeDecision.id}
                    selectedOptionId={selectedOptionId}
                    onSelectOption={onSelectOption}
                    header={
                      <div className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">
                          {activeDecision.kicker}
                          {activeDecision.counter && " · " + activeDecision.counter}
                        </span>
                        <h3 id="sheet-decision-title" className="font-medium text-sm">
                          {activeDecision.question}
                        </h3>
                      </div>
                    }
                    decision={activeDecision}
                    canWrite={canWrite}
                    onHoverPreview={onHoverPreview ?? noopHoverPreview}
                  />
                </div>
              ) : (
                <SheetDecisionPanel
                  hideMinimize={inCanvas}
                  docked
                  decision={resolvedDecision}
                  canWrite={canWrite}
                  onHoverPreview={onHoverPreview ?? noopHoverPreview}
                />
              )}
              {showDecisionComposer && <div className="shrink-0 border-t border-border/75 bg-card">{composer}</div>}
            </motion.div>
          ) : (
            <motion.div
              key="dock-composer-only"
              initial={reducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
              transition={{ duration: 0.16 }}
            >
              {composer}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ComposerDockContext.Provider>
  );
}
