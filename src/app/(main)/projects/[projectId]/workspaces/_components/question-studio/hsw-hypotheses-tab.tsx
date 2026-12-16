"use client";

import { type ReactNode, useState } from "react";

import { cn } from "cn";
import { Check, CheckCircle2, Lightbulb, Plus, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { HypothesisItem, QuestionProgressResponse } from "@/lib/api/services/hsw";

import { WriteHypothesisDialog } from "./hsw-dialogs";

const INTERNAL_ID_PATTERN = /^[a-z_]+-[a-f0-9]{8,}$/i;

const TOKEN_HIGHLIGHT_RE =
  /((?:>=|<=|>|<|≥|≤)\s*[+-]?\d+(?:\.\d+)?%?(?:\s*(?:AUC|ROC-AUC|pts|pp|SD))?|\b\d+(?:\.\d+)?%(?:\s+(?:bootstrap\s+)?CI)?|[+-]\d+(?:\.\d+)?(?:\s*(?:AUC|ROC-AUC|pts|pp))?|\b0\.\d+(?:\s*→\s*0\.\d+\+?)?|\b[a-z]+_[a-z0-9_]+\b)/gi;

function renderHighlightedText(text: string, tone: "neutral" | "support" | "refute" = "neutral"): ReactNode {
  const parts = text.split(TOKEN_HIGHLIGHT_RE);
  if (parts.length <= 1) return text;

  const numCls =
    tone === "support"
      ? "rounded bg-teal-500/15 px-1 py-px font-mono text-[0.9em] font-semibold text-teal-900 tabular-nums dark:text-teal-200"
      : tone === "refute"
        ? "rounded bg-rose-500/14 px-1 py-px font-mono text-[0.9em] font-semibold text-rose-900 tabular-nums dark:text-rose-200"
        : "rounded bg-amber-500/14 px-1 py-px font-mono text-[0.9em] font-semibold text-foreground tabular-nums";

  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^[a-z]+_[a-z0-9_]+$/i.test(part)) {
      return (
        <code
          key={`${idx}-${part}`}
          className="rounded bg-muted px-1 py-px font-mono text-[0.85em] font-medium text-foreground/90"
        >
          {part}
        </code>
      );
    }
    if (/\d/.test(part) && TOKEN_HIGHLIGHT_RE.test(part)) {
      TOKEN_HIGHLIGHT_RE.lastIndex = 0;
      return (
        <mark key={`${idx}-${part}`} className={cn("not-italic", numCls)}>
          {part}
        </mark>
      );
    }
    TOKEN_HIGHLIGHT_RE.lastIndex = 0;
    return <span key={`${idx}-${part}`}>{part}</span>;
  });
}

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
    <article className="@container flex w-full min-w-0 flex-col gap-5">
      {/* 1. Soft header: Set pills + Write action */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h3 className="font-heading text-base font-semibold text-foreground tracking-tight">Hypotheses</h3>
          <span className="text-xs text-muted-foreground">
            Claim, anchored question, mechanism, falsification rule, and test bar.
          </span>
        </div>

        <div className="flex items-center gap-3">
          {hypotheses.length > 0 && (
            <div className="hidden items-center gap-1.5 sm:flex">
              <span className="font-mono text-xs text-muted-foreground">Set:</span>
              {hypotheses.map((h, i) => (
                <a
                  key={h.id}
                  href={`#hypothesis-${h.id}`}
                  className="rounded-md bg-foreground/90 px-2 py-0.5 font-mono text-[11px] font-semibold text-background transition-opacity hover:opacity-80"
                >
                  H{i + 1}
                </a>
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border/60 py-5 text-sm text-muted-foreground">
          <span>
            {questions.length === 0
              ? "Record and select a primary research question in Context & Questions before writing hypotheses."
              : "No hypotheses yet. A testable claim needs a linked question, a rationale and a clear refutation rule."}
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
          {hypotheses.map((h, idx) => {
            const colEntries = Object.entries(h.columns ?? {}).filter(([, cols]) => cols.length > 0);
            const anchoredQId = h.question_id ?? h.question;
            const anchoredQ = questions.find((q) => q.id === anchoredQId);
            const readableGrounds = (h.grounds ?? []).filter((g) => !INTERNAL_ID_PATTERN.test(g.trim()));
            return (
              <section
                key={h.id}
                id={`hypothesis-${h.id}`}
                className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/80 bg-card p-4 shadow-2xs"
              >
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-foreground px-1.5 py-0.5 font-mono text-[11px] font-semibold text-background">
                      H{idx + 1}
                    </span>
                    <span className="text-xs font-medium text-muted-foreground capitalize">{h.form} hypothesis</span>
                  </div>
                  {h.rival ? (
                    <span className="rounded-full bg-amber-500/14 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-800 dark:text-amber-300">
                      Rival explanation
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                      <Check className="size-3" aria-hidden />
                      In the set
                    </span>
                  )}
                </header>

                <ol className="flex flex-col gap-3 text-[12.5px]">
                  {/* 1. Claim */}
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-foreground/10 font-mono text-[10px] font-semibold text-foreground">
                      1
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                        Claim
                      </div>
                      <p className="mt-0.5 font-heading text-[14px] font-semibold text-foreground leading-snug">
                        {renderHighlightedText(h.statement, "neutral")}
                      </p>
                    </div>
                  </li>

                  {/* 2. Anchored question (highlighted callout) */}
                  {anchoredQ && (
                    <li className="flex items-start gap-2.5">
                      <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-amber-500/15 font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                        2
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                          Anchored question
                        </div>
                        <div className="mt-1 flex items-start gap-1.5 rounded-r-md border-l-2 border-amber-500 bg-amber-500/[0.08] px-2.5 py-1.5 text-[12.5px] font-medium text-amber-950 dark:border-amber-400 dark:bg-amber-400/[0.08] dark:text-amber-100">
                          <Lightbulb
                            className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-300"
                            aria-hidden
                          />
                          <span className="leading-snug">{renderHighlightedText(anchoredQ.text, "neutral")}</span>
                        </div>
                      </div>
                    </li>
                  )}

                  {/* 3. Why it should hold */}
                  {(h.reasoning?.length || readableGrounds.length > 0 || colEntries.length > 0) && (
                    <li className="flex items-start gap-2.5">
                      <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-muted font-mono text-[10px] font-medium text-muted-foreground">
                        3
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                          Why it should hold
                        </div>
                        {h.reasoning && h.reasoning.length > 0 && (
                          <p className="mt-0.5 text-foreground/90 leading-relaxed">
                            {renderHighlightedText(h.reasoning.join(" "), "neutral")}
                          </p>
                        )}
                        {readableGrounds.length > 0 && (
                          <p className="mt-0.5 text-foreground/85 leading-relaxed">{readableGrounds.join(" · ")}</p>
                        )}
                        {colEntries.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1 font-mono text-[10.5px]">
                            {colEntries.map(([role, cols]) => (
                              <span
                                key={role}
                                className="inline-flex items-center gap-1 rounded border border-border/70 bg-muted/45 px-1.5 py-px text-foreground/85"
                              >
                                <span className="text-muted-foreground">{role}:</span>
                                <span className="font-medium">{cols.join(", ")}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  )}

                  {/* 4. Wrong if (highlighted thresholds in rose) */}
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-rose-500/14 font-mono text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                      4
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[10px] font-semibold text-rose-700 uppercase tracking-wider dark:text-rose-300">
                        Wrong if
                      </div>
                      <p className="mt-1 rounded-r-md border-l-2 border-rose-500/50 bg-rose-500/[0.04] px-2.5 py-1.5 text-foreground/90 leading-relaxed dark:border-rose-400/50">
                        {h.refuted_if ? renderHighlightedText(h.refuted_if, "refute") : "No refutation rule recorded."}
                      </p>
                    </div>
                  </li>

                  {/* 5. Test plan & effect bar */}
                  {(h.test || h.sesoi) && (
                    <li className="flex items-start gap-2.5 border-t border-border/60 pt-3">
                      <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-teal-500/15 font-mono text-[10px] font-semibold text-teal-800 dark:text-teal-300">
                        5
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-mono text-[10px] font-semibold text-teal-800 uppercase tracking-wider dark:text-teal-300">
                            Test plan &amp; effect bar
                          </span>
                          {h.sesoi && typeof h.sesoi.value === "number" && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-teal-600/30 bg-teal-500/10 px-2 py-px font-mono text-[11px] text-teal-900 tabular-nums dark:border-teal-400/30 dark:text-teal-200">
                              <span className="text-[10px] text-teal-800/80 uppercase dark:text-teal-300">SESOI</span>
                              <strong className="font-bold">{h.sesoi.value}</strong>
                              {h.sesoi.metric && (
                                <span className="text-[10.5px] text-teal-800/85 dark:text-teal-300/90">
                                  · {h.sesoi.metric}
                                </span>
                              )}
                            </span>
                          )}
                        </div>

                        {h.test?.quantity && (
                          <p className="text-foreground/90 leading-relaxed">
                            {renderHighlightedText(h.test.quantity, "neutral")}
                          </p>
                        )}

                        {(h.test?.supports || h.test?.refutes) && (
                          <div className="grid gap-1.5 @md:grid-cols-2">
                            {h.test.supports && (
                              <div className="flex flex-col gap-0.5 rounded-lg border border-teal-600/25 bg-teal-500/[0.05] px-2.5 py-2 dark:border-teal-400/25">
                                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-teal-800 uppercase tracking-wider dark:text-teal-300">
                                  <CheckCircle2 className="size-3" aria-hidden />
                                  Supports
                                </span>
                                <p className="text-[12px] text-foreground/90 leading-relaxed">
                                  {renderHighlightedText(h.test.supports, "support")}
                                </p>
                              </div>
                            )}
                            {h.test.refutes && (
                              <div className="flex flex-col gap-0.5 rounded-lg border border-rose-600/25 bg-rose-500/[0.045] px-2.5 py-2 dark:border-rose-400/25">
                                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-rose-800 uppercase tracking-wider dark:text-rose-300">
                                  <XCircle className="size-3" aria-hidden />
                                  Refutes
                                </span>
                                <p className="text-[12px] text-foreground/90 leading-relaxed">
                                  {renderHighlightedText(h.test.refutes, "refute")}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  )}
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
