"use client";

import { type FormEvent, useState } from "react";

import { cn } from "cn";
import { Check, HelpCircle, Send } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

import type { AskQuestionItem } from "./timeline-reducer";

export interface AskAnswerPayload {
  response: "choose" | "answer" | "clarify" | "delegate" | "defer";
  answer?: string;
}

function formatAnsweredLine(item: AskQuestionItem): string {
  switch (item.responseKind) {
    case "delegate":
      return "Delegated to the system safe default";
    case "defer":
      return "Deferred for later";
    case "clarify":
      return item.answerText ? `You asked to clarify: ${item.answerText}` : "You asked for clarification";
    case "answer":
      return item.answerText ? `You answered: ${item.answerText}` : "Answered";
    default:
      return item.answerText ? `You chose: ${item.answerText}` : "Answered";
  }
}

/**
 * Amber "asks you" card for `ask_researcher` questions in the workspace timeline.
 * Shows question, context, options (with consequence and recommended tag), free-text answer,
 * "I don't know" (delegate), and "Later" (defer). Answering submits via `POST /sessions/{sid}/approvals`.
 */
export function AskResearcherCard({
  item,
  canWrite,
  submitting,
  onAnswer,
}: {
  item: AskQuestionItem;
  canWrite: boolean;
  submitting: boolean;
  onAnswer: (
    callId: string,
    payload: { response: "choose" | "answer" | "clarify"; answer: string } | { response: "delegate" | "defer" },
  ) => void;
}) {
  const [freeText, setFreeText] = useState("");
  const isOpen = item.state === "open";
  const disabled = !canWrite || submitting;
  const allowsClarify = item.responses.includes("clarify");
  const allowsDelegate = item.responses.includes("delegate");
  const allowsDefer = item.responses.includes("defer");

  const handleSubmitText = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = freeText.trim();
    if (!trimmed || disabled) return;
    setFreeText("");
    onAnswer(item.callId, { response: "answer", answer: trimmed });
  };

  const handleClarify = () => {
    const trimmed = freeText.trim();
    if (!trimmed || disabled) return;
    setFreeText("");
    onAnswer(item.callId, { response: "clarify", answer: trimmed });
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-2.5 rounded-xl bg-amber-500/10 p-3 text-left dark:bg-amber-400/10",
        isOpen ? "ring-2 ring-amber-500/70 dark:ring-amber-400/70" : "ring-1 ring-amber-500/30 dark:ring-amber-400/30",
      )}
    >
      <div className="flex flex-col gap-1">
        <p className="font-semibold text-[13.5px] text-foreground leading-snug">{item.question}</p>
        {item.contextSeen && <p className="text-muted-foreground text-xs leading-relaxed">{item.contextSeen}</p>}
        {item.explanation && (
          <p className="text-muted-foreground/90 text-[11.5px] leading-relaxed">{item.explanation}</p>
        )}
      </div>

      {isOpen ? (
        <div className="flex flex-col gap-2">
          {item.options.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {item.options.map((option) => (
                <Button
                  variant="ghost"
                  size="sm"
                  key={option.label}
                  type="button"
                  disabled={disabled}
                  onClick={() => onAnswer(item.callId, { response: "choose", answer: option.label })}
                  className="h-auto justify-start whitespace-normal flex w-full cursor-pointer flex-col gap-0.5 rounded-lg bg-background px-2.5 py-2 text-left shadow-2xs ring-1 ring-border transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="flex flex-wrap items-center gap-1.5 font-medium text-[13px] text-foreground">
                    <span>{option.label}</span>
                    {option.recommended && (
                      <Badge
                        variant="outline"
                        className="inline-flex h-4 items-center rounded-full border-emerald-600/30 bg-emerald-500/15 px-1.5 font-semibold text-[10px] text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-300"
                      >
                        recommended
                      </Badge>
                    )}
                  </span>
                  {option.consequence && (
                    <span className="text-[11.5px] text-muted-foreground leading-snug">{option.consequence}</span>
                  )}
                </Button>
              ))}
            </div>
          )}

          {canWrite ? (
            <>
              <form onSubmit={handleSubmitText} className="flex items-center gap-1.5">
                <Input
                  value={freeText}
                  disabled={disabled}
                  maxLength={4000}
                  aria-label="Write your own answer"
                  placeholder="Write your own answer…"
                  onChange={(event) => setFreeText(event.target.value)}
                  className="h-8 bg-background text-xs"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  disabled={disabled || !freeText.trim()}
                  className="h-8 shrink-0 whitespace-nowrap px-2.5 text-xs"
                >
                  {submitting ? <Spinner className="size-3" /> : <Send className="size-3" />}
                  Answer
                </Button>
              </form>

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {allowsClarify && freeText.trim().length > 0 && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={disabled}
                    onClick={handleClarify}
                    className="whitespace-nowrap bg-background text-xs"
                  >
                    <HelpCircle data-icon="inline-start" />
                    Ask to clarify
                  </Button>
                )}
                {allowsDelegate && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={disabled}
                    title={
                      item.safeDefault ? `Safe default: ${item.safeDefault}` : "Let the system apply its safe default"
                    }
                    onClick={() => onAnswer(item.callId, { response: "delegate" })}
                    className="whitespace-nowrap bg-background text-xs"
                  >
                    I don&apos;t know
                  </Button>
                )}
                {allowsDefer && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => onAnswer(item.callId, { response: "defer" })}
                    className="whitespace-nowrap text-muted-foreground text-xs hover:text-foreground"
                  >
                    Later
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="text-[11.5px] text-muted-foreground">
              Only the person who started this run or a Project Manager can answer this question.
            </p>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-1.5 font-medium text-emerald-700 text-xs dark:text-emerald-300">
          <Check className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{formatAnsweredLine(item)}</span>
        </div>
      )}
    </div>
  );
}
