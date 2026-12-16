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
import { type ApprovalRequestItem, type AskQuestionItem, stripInternalIdsFromCopy } from "./timeline-reducer";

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
      const hasBudgetInfo = isBudget && (openApproval.doneList.length > 0 || openApproval.nextTitle);
      const hasExtra = openApproval.needsPrediction || rejecting || hasPhasePreview || hasBudgetInfo;

      return {
        id: openApproval.callId,
        kicker: `${actorDisplayName(openApproval.actor, agentLabel)} asks you`,
        counter: isBudget ? "Budget pause" : "Approval needed",
        question,
        context: dedupeDecisionContext(question, cleanWhy),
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
          inCanvas ? "mx-auto min-h-0 w-full max-w-4xl" : "max-h-[75%] shrink-0",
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
                  ? "flex min-h-0 flex-col overflow-y-auto outline-none"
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
