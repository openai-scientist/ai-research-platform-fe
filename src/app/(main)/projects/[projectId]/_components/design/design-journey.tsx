"use client";

import { Database, FileQuestion } from "lucide-react";

import type { Design } from "@/lib/api/services/fetch-design";

import { gapStep, hypothesisBadge } from "./design-labels";

/** What the design takes: the hypothesis the Hypothesis stage handed on, and the data version it reads. */
export function InputCard({ design }: { design: Design }) {
  const h = design.question.hypothesis as
    | { id?: string; prediction?: string; falsification?: string; claim?: string; origin?: { kind?: string } }
    | null
    | undefined;
  const gaps = design.question.input_gaps ?? [];
  const badge = hypothesisBadge(h?.id, design.family?.members);
  return (
    <section className="@container rounded-2xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5">
      <div className="grid gap-4 @2xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-2">
          <span className="flex items-center gap-2 text-muted-foreground text-xs">
            <FileQuestion className="size-3.5" aria-hidden />
            {h ? "The hypothesis the Hypothesis stage handed off" : "The question, typed in by hand"}
          </span>
          <p className="font-(family-name:--font-lora) font-normal text-lg leading-snug">
            {badge && (
              <span className="mr-2 rounded-md bg-foreground px-1.5 py-0.5 font-sans font-semibold text-background text-xs">
                {badge}
              </span>
            )}
            {design.question.text}
          </p>
          {h && (
            <div className="grid gap-2 sm:grid-cols-2">
              {h.prediction && (
                <span className="rounded-xl bg-emerald-500/8 px-3 py-2 text-sm">
                  <span className="block text-emerald-900 text-xs dark:text-emerald-200">It predicts</span>
                  {h.prediction}
                </span>
              )}
              {h.falsification && (
                <span className="rounded-xl bg-rose-500/8 px-3 py-2 text-sm">
                  <span className="block text-rose-900 text-xs dark:text-rose-200">It is refuted by</span>
                  {h.falsification}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <span className="flex items-center gap-2 text-muted-foreground text-xs">
            <Database className="size-3.5" aria-hidden />
            The data the Data stage published
          </span>
          <dl className="grid grid-cols-3 gap-2">
            {[
              [design.data.rows.toLocaleString("en-US"), "rows"],
              [String(design.data.sealed_rows ?? 0), "sealed"],
              [design.data.outcome ?? "–", "outcome"],
            ].map(([v, k]) => (
              <div key={k} className="rounded-xl bg-muted/50 px-3 py-2">
                <dd className="truncate font-semibold tabular-nums">{v}</dd>
                <dt className="text-muted-foreground text-xs">{k}</dt>
              </div>
            ))}
          </dl>
          {gaps.length > 0 && (
            <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
              The hypothesis left {gaps.length === 1 ? "1 thing" : `${gaps.length} things`} open, and the plan says so:{" "}
              {[...new Set(gaps.map((gap) => gapStep(gap.step).toLowerCase()))].join(", ")}.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
