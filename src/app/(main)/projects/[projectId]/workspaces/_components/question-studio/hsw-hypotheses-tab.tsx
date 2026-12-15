"use client";

import { useState } from "react";

import { Check, Lightbulb, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { HypothesisItem, QuestionProgressResponse } from "@/lib/api/services/hsw";

import { WriteHypothesisDialog } from "./hsw-dialogs";

export function HswHypothesesTab({
  projectId,
  workspaceId,
  canWrite,
  progress,
}: {
  projectId: string;
  workspaceId: string;
  canWrite: boolean;
  progress: QuestionProgressResponse | undefined;
}) {
  const questions = progress?.questions ?? [];
  const hypotheses: HypothesisItem[] = progress?.hypotheses ?? [];
  const [writeOpen, setWriteOpen] = useState(false);

  return (
    <article className="@container flex w-full flex-col gap-6 bg-background px-5 py-5 sm:px-6">
      {/* 1. Soft header: Set pills + Write action */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h3 className="font-heading font-semibold text-base text-foreground tracking-tight">Hypotheses</h3>
          <span className="text-xs text-muted-foreground">
            Four parts each: claim, anchored gap, mechanism, and the result that proves it wrong.
          </span>
        </div>

        <div className="flex items-center gap-3">
          {hypotheses.length > 0 && (
            <div className="hidden items-center gap-1.5 sm:flex">
              <span className="font-mono text-[11px] text-muted-foreground">Set:</span>
              {hypotheses.map((h, i) => (
                <span
                  key={h.id}
                  className="rounded-md bg-foreground/90 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-background"
                >
                  H{i + 1}
                </span>
              ))}
            </div>
          )}

          {canWrite && (
            <Button
              type="button"
              size="xs"
              className="h-7 whitespace-nowrap"
              disabled={questions.length === 0}
              onClick={() => setWriteOpen(true)}
            >
              <Plus data-icon="inline-start" />
              Write hypothesis
            </Button>
          )}
        </div>
      </div>

      {hypotheses.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border/60 py-5 text-xs text-muted-foreground">
          <span>
            {questions.length === 0
              ? "Record and select a primary research question in Context & Questions before writing hypotheses."
              : "No hypotheses yet. A testable claim needs a linked question, a rationale and a clear refutation rule."}
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 @3xl:grid-cols-2">
          {hypotheses.map((h, idx) => {
            const colEntries = Object.entries(h.columns ?? {}).filter(([, cols]) => cols.length > 0);
            const anchoredQ = questions.find((q) => q.id === h.question_id);
            return (
              <section
                key={h.id}
                className="flex min-w-0 flex-col gap-4 rounded-xl border border-border/70 bg-background p-5"
              >
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-foreground/90 px-2 py-0.5 font-mono text-xs font-semibold text-background">
                      H{idx + 1}
                    </span>
                    <span className="text-xs text-muted-foreground capitalize">{h.form} hypothesis</span>
                  </div>
                  {h.rival ? (
                    <span className="rounded-full bg-amber-500/12 px-2.5 py-0.5 font-mono text-[11px] font-medium text-amber-800 dark:text-amber-300">
                      Rival explanation
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                      <Check className="size-3" aria-hidden />
                      In the set
                    </span>
                  )}
                </header>

                <ol className="flex flex-col gap-3.5 text-xs">
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-muted font-mono text-[10.5px] text-muted-foreground">
                      1
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] text-muted-foreground">Claim</div>
                      <p className="mt-0.5 font-heading font-medium text-sm text-foreground leading-snug">
                        {h.statement}
                      </p>
                    </div>
                  </li>

                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-muted font-mono text-[10.5px] text-muted-foreground">
                      2
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] text-muted-foreground">Anchored question</div>
                      {anchoredQ && (
                        <div className="mt-1 flex items-start gap-1.5 rounded-lg bg-amber-500/8 px-2.5 py-1.5 text-[11.5px] text-amber-950 dark:text-amber-200">
                          <Lightbulb
                            className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-300"
                            aria-hidden
                          />
                          <span className="leading-snug">{anchoredQ.text}</span>
                        </div>
                      )}
                    </div>
                  </li>

                  {(h.reasoning?.length || h.grounds?.length || colEntries.length > 0) && (
                    <li className="flex items-start gap-3">
                      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-muted font-mono text-[10.5px] text-muted-foreground">
                        3
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] text-muted-foreground">Why it should hold</div>
                        {h.reasoning && h.reasoning.length > 0 && (
                          <p className="mt-0.5 text-foreground/90 leading-relaxed">{h.reasoning.join(" ")}</p>
                        )}
                        {h.grounds && h.grounds.length > 0 && (
                          <p className="mt-0.5 text-foreground/90 leading-relaxed">{h.grounds.join(" · ")}</p>
                        )}
                        {colEntries.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10.5px] text-muted-foreground">
                            {colEntries.map(([role, cols]) => (
                              <span key={role} className="rounded-md bg-muted px-1.5 py-0.5">
                                {role}: {cols.join(", ")}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  )}

                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-rose-500/12 font-mono text-[10.5px] font-medium text-rose-700 dark:text-rose-300">
                      4
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] text-muted-foreground">Wrong if</div>
                      <p className="mt-0.5 text-foreground/90 leading-relaxed">
                        {h.refuted_if || "No refutation rule recorded."}
                      </p>
                    </div>
                  </li>
                </ol>
              </section>
            );
          })}
        </div>
      )}

      {canWrite && (
        <WriteHypothesisDialog
          open={writeOpen}
          onOpenChange={setWriteOpen}
          projectId={projectId}
          workspaceId={workspaceId}
          questions={questions}
        />
      )}
    </article>
  );
}
