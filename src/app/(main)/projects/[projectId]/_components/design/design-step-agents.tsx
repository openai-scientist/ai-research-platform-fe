"use client";

import { cn } from "cn";
import { ArrowDownRight, ArrowUpRight, Check, MessageSquareWarning, Sparkles } from "lucide-react";
import { ThinkingOrb } from "thinking-orbs";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Design, StepReview } from "@/lib/api/services/fetch-design";

import { ActorAvatar } from "./design-agents";
import { AskButton } from "./design-ask";
import { problemCount, words } from "./design-labels";

/* The agents of a step (ed-flow.html): the methodologist proposes, the skeptic, on another model, challenges, and
   code says what each proposal would change. Nothing here decides: a proposal goes into your draft only when you use
   it, and you still save it. */

function shown(value: unknown): string {
  if (typeof value === "string") return words(value);
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value.map((v) => words(v)).join(", ");
  return JSON.stringify(value);
}

const ASK_AGAIN = "bg-blue-500/10 text-blue-800 hover:bg-blue-500/18 dark:text-blue-200";
const ASK_FIRST = "bg-blue-600 text-white hover:bg-blue-700";

export function StepAgents({
  design,
  step,
  editable,
  asking,
  onAsk,
  onUse,
}: {
  design: Design;
  step: string;
  editable: boolean;
  asking: boolean;
  onAsk(): void;
  onUse(field: string, value: unknown): void;
}) {
  const review: StepReview | undefined = design.reviews?.[step];
  let askLabel = review ? "Ask again" : "Ask the agents";
  if (asking) askLabel = "Agents at work…";
  return (
    <section
      className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5"
      data-cursor="step-agents"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex pl-2">
          <span className="-ml-2 rounded-full bg-background p-0.5">
            <ActorAvatar actor="assistant" name="Methodologist" />
          </span>
          <span className="-ml-2 rounded-full bg-background p-0.5">
            <ActorAvatar actor="critic" name="Skeptic" />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-sm">The step's agents</h3>
          <p className="text-muted-foreground text-xs">
            A methodologist proposes, a skeptic on another model challenges, code checks. You decide.
          </p>
        </div>
        {editable && (
          <Button size="sm" className={review ? ASK_AGAIN : ASK_FIRST} disabled={asking} onClick={onAsk}>
            {asking ? <ThinkingOrb state="weaving" size={20} aria-hidden /> : <Sparkles data-icon="inline-start" />}
            {askLabel}
          </Button>
        )}
      </div>

      {asking && !review && (
        <div className="flex items-center gap-3 rounded-lg bg-muted/40 px-4 py-3 text-muted-foreground text-sm">
          <ThinkingOrb state="solving" size={20} aria-hidden />
          The methodologist reads this step of the plan; the skeptic reads its proposals next.
        </div>
      )}

      {review && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="flex flex-col gap-2">
            <span className="flex items-center gap-2 text-muted-foreground text-xs">
              <ActorAvatar actor="assistant" name="Methodologist" size="sm" />
              Methodologist
            </span>
            {review.proposals.length === 0 && review.notes.length === 0 && (
              <p className="text-muted-foreground text-sm">Nothing to change in this step.</p>
            )}
            {review.proposals.map((p) => (
              <article
                key={`${p.field}-${shown(p.value)}`}
                className="flex flex-col gap-1.5 rounded-lg bg-muted/40 p-3"
              >
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-muted-foreground text-xs">{words(p.field)}</span>
                  <span className="font-medium text-sm">{shown(p.value)}</span>
                </div>
                <p className="text-sm">{p.why}</p>
                <span className="text-muted-foreground text-xs">Source: {p.source}</span>
                {Boolean(p.checks.adds?.length || p.checks.removes?.length) && (
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {Boolean(p.checks.removes?.length) && (
                      <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                        <ArrowDownRight className="size-3" aria-hidden /> {problemCount("Solves", p.checks.removes)}
                      </span>
                    )}
                    {Boolean(p.checks.adds?.length) && (
                      <span className="flex items-center gap-1 text-rose-700 dark:text-rose-300">
                        <ArrowUpRight className="size-3" aria-hidden /> {problemCount("Adds", p.checks.adds)}
                      </span>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <AskButton
                    focus={{
                      kind: "proposal",
                      label: `${words(p.field)}: ${shown(p.value)}`,
                      text: `${p.why} (source: ${p.source})`,
                    }}
                    label="Ask about it"
                  />
                  {editable && (
                    <Button
                      size="sm"
                      className="w-fit bg-blue-600 text-white hover:bg-blue-700"
                      onClick={() => onUse(p.field, p.value)}
                    >
                      <Check data-icon="inline-start" />
                      Use in my draft
                    </Button>
                  )}
                </div>
              </article>
            ))}
            {review.notes.map((n) => (
              <p key={n} className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
                {n}
              </p>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <span className="flex items-center gap-2 text-muted-foreground text-xs">
              <ActorAvatar actor="critic" name="Skeptic" size="sm" />
              Skeptic
              {!review.independent && <Badge variant="outline">not independent</Badge>}
            </span>
            {review.challenges.length === 0 && <p className="text-muted-foreground text-sm">No challenge.</p>}
            {review.challenges.map((c) => (
              <article
                key={`${c.target}-${c.text}`}
                className={cn(
                  "flex gap-2.5 rounded-lg p-3 text-sm",
                  c.severity === "major" ? "bg-rose-500/8" : "bg-muted/40",
                )}
              >
                <MessageSquareWarning
                  className={cn(
                    "mt-0.5 size-4 shrink-0",
                    c.severity === "major" ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground",
                  )}
                  aria-label={c.severity === "major" ? "Major" : "Minor"}
                />
                <span className="min-w-0">
                  <span className="text-muted-foreground text-xs">
                    On {c.target === "step" ? "this step" : words(c.target)}
                  </span>
                  <span className="block">{c.text}</span>
                  <AskButton
                    focus={{
                      kind: "challenge",
                      label: `On ${c.target === "step" ? "this step" : words(c.target)}`,
                      text: c.text,
                    }}
                    label="Ask about it"
                    className="mt-1 -ml-2"
                  />
                </span>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
