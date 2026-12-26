"use client";

import { type ReactNode, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { ArrowUpRight, ChevronDown, Lock, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import type { ExecutionDesign } from "@/lib/api/services/fetch-execution";

import {
  hypothesisTag,
  itemText,
  type KeptAside,
  keptAside,
  keptAsideText,
  memberLabel,
  metricOf,
} from "../execution-model";
import { outcomes, sameInputs, splitText, tuningText, weakness } from "../plan-words";
import { scoreUnit } from "../scene-model";
import { Chip, Eyebrow, Note, Panel } from "../step-parts";
import { DeviationsPanel } from "./deviations-panel";
import type { StepProps } from "./step-props";
import { PlanPath } from "./test-scene";

function LockHashProof({ hash }: { hash: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1.5 text-muted-foreground text-xs transition-colors hover:text-foreground"
        >
          <ShieldCheck className="size-3.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
          <span>Proof that the plan did not change</span>
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">
        <div className="break-all rounded-lg border border-border/70 bg-background/70 px-3 py-2 font-mono text-[11px] text-muted-foreground">
          {hash}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** How the hypothesis is put to the test, and what each result would mean: fixed before any result. */
function HowTested({ design, kept }: { design: ExecutionDesign; kept: KeptAside }) {
  const weak = weakness(design);
  const rows = kept.rows.toLocaleString("en-US");
  const steps = [
    splitText(design),
    tuningText(design),
    kept.planned &&
      `Then the ${rows} rows kept aside are scored once, by models that learned from all the development rows.`,
  ].filter((text): text is string => Boolean(text));
  const facts: [string, ReactNode][] = [];
  if (steps.length) facts.push(["How it is tested", steps.map((text) => <p key={text}>{text}</p>)]);
  const same = sameInputs(design);
  if (same) facts.push(["What it compares", <p key="same">{same}</p>]);
  if (design.estimand.falsification)
    facts.push(["What would prove it wrong", <p key="against">{itemText(design.estimand.falsification, [design])}</p>]);
  if (weak.length)
    facts.push([
      "How strong it is",
      <p key="weak" className="text-amber-900 dark:text-amber-200">
        The test is weak. {weak.join(" ")}
      </p>,
    ]);
  const results = outcomes(design);
  if (!facts.length && !results.length) return null;
  return (
    <div className="flex flex-col gap-3 border-border/60 border-t pt-3">
      <dl className="flex flex-col gap-3">
        {facts.map(([label, said]) => (
          <div key={label} className="grid @2xl:grid-cols-[11rem_minmax(0,1fr)] gap-x-4 gap-y-1">
            <dt className="font-medium text-foreground text-xs leading-relaxed">{label}</dt>
            <dd className="flex min-w-0 flex-col gap-1.5 text-foreground/85 text-xs leading-relaxed [overflow-wrap:anywhere]">
              {said}
            </dd>
          </div>
        ))}
      </dl>
      {results.length > 0 && (
        <Collapsible className="group">
          <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-muted-foreground text-xs outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            What each result would mean
            <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2.5">
            <ul className="divide-y divide-border/60 rounded-xl border border-border/75 bg-muted/20">
              {results.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1 basis-60 text-xs leading-relaxed">
                    <p className="font-medium text-foreground">{r.name}</p>
                    <p className="text-muted-foreground">{r.say}</p>
                  </div>
                  <Chip tone={r.tone}>{r.label}</Chip>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

/** The locked plan in plain words. Read only. */
export function ReceiveStep({
  state,
  contents,
  designHref,
  onReview,
  ...props
}: StepProps & { designHref(designId: string): string | null; onReview(key: string): void }) {
  const family = state.family;
  if (!family) return null;

  const kept = keptAside(state);
  const rows = contents?.data.rows;
  const outcome = contents?.data.outcome ?? null;

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {state.data_readable === false && <Note tone="warn">The data cannot be read right now, so nothing can run.</Note>}

      {family.members.map((member) => {
        const design = contents?.designs.find((d) => d.design === member.design_id);
        const href = designHref(member.design_id);
        const metric = design ? metricOf(design.metric) : null;
        const margin = design?.rule.smallest_difference;
        const label = memberLabel(member, family.members, contents);
        const tag = hypothesisTag(member.design_id, family.members, contents);

        return (
          <Panel
            key={member.design_id}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {tag && (
                  <span className="rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
                    {tag}
                  </span>
                )}
                <span>{label}</span>
                <Chip tone="emerald" className="h-5 px-2 text-[10.5px]">
                  <Lock className="size-2.5" aria-hidden />
                  Locked · v{member.version}
                </Chip>
              </span>
            }
            aside={
              href && (
                <Button asChild variant="outline" size="xs" className="h-7 gap-1">
                  <Link href={href}>
                    Open design <ArrowUpRight data-icon="inline-end" className="size-3.5" />
                  </Link>
                </Button>
              )
            }
            footer={<LockHashProof hash={member.lock_hash} />}
          >
            {design ? (
              <div className="flex flex-col gap-4">
                <div className="border-teal-600/75 border-l-2 pl-3.5 dark:border-teal-400/75">
                  <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                    What is tested
                  </div>
                  <p className="font-(family-name:--font-lora) mt-1 font-normal text-[17px] text-foreground leading-snug [overflow-wrap:anywhere]">
                    {design.question}
                  </p>
                </div>

                {rows !== undefined && (
                  <PlanPath
                    design={design}
                    development={Math.max(0, rows - kept.rows)}
                    kept={kept}
                    unit={scoreUnit(design, contents)}
                  />
                )}
                {kept.rows > 0 && (
                  <p className="text-muted-foreground text-xs leading-relaxed">{keptAsideText(kept)}</p>
                )}
                {weakness(design).length > 0 && (
                  <Note tone="warn">
                    <strong className="font-semibold">The test is weak.</strong> {weakness(design).join(" ")}
                  </Note>
                )}

                <Collapsible className="group/plan border-border/60 border-t pt-2">
                  <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-sm py-1 text-left font-medium text-foreground text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    Read the plan in full
                    <ChevronDown
                      className="size-4 text-muted-foreground transition-transform group-data-[state=open]/plan:rotate-180"
                      aria-hidden
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="flex flex-col gap-4 pt-3">
                    <div>
                      <div className="flex flex-col gap-2.5 rounded-xl border border-border/75 bg-muted/20 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                            Measure &amp; decision rule
                          </span>
                          {metric && (
                            <Badge
                              variant="outline"
                              className="h-5 border-sky-600/30 bg-sky-500/10 px-2 font-mono text-[10.5px] text-sky-800 dark:border-sky-400/35 dark:text-sky-300"
                            >
                              {metric.short}
                            </Badge>
                          )}
                        </div>
                        {metric && (
                          <p className="text-foreground/90 text-xs leading-relaxed">
                            <strong className="font-semibold text-foreground">{metric.short}:</strong> {metric.meaning}.
                          </p>
                        )}
                        <div className="border-border/60 border-t pt-2">
                          <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                            What counts
                          </div>
                          <p className="mt-1 text-muted-foreground text-xs leading-relaxed">
                            {margin
                              ? `A difference of at least ${margin} in ${metric?.short}. Anything smaller does not matter.`
                              : design.rule.text}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 border-border/60 border-t pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                          Inputs used ({design.features.length})
                        </span>
                        {outcome && (
                          <span className="font-mono text-[10.5px] text-muted-foreground">
                            Target: <strong className="font-medium text-foreground">{outcome}</strong>
                          </span>
                        )}
                      </div>
                      {design.features.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {design.features.map((col) => (
                            <Badge
                              key={col}
                              variant="outline"
                              className="h-auto min-h-6 border-border/80 bg-muted/35 px-2 font-mono font-normal text-[11px] text-foreground/90"
                            >
                              {col}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <p className="text-muted-foreground text-xs">No feature columns listed.</p>
                      )}
                    </div>

                    <HowTested design={design} kept={kept} />
                    {design.statement && (
                      <div className="flex flex-col gap-1.5 border-border/60 border-t pt-3">
                        <Eyebrow>What this plan can and cannot conclude</Eyebrow>
                        <p className="text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
                          {itemText(design.statement, [design])}
                        </p>
                      </div>
                    )}
                  </CollapsibleContent>
                </Collapsible>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <Skeleton className="h-5 w-3/4 rounded" />
                <Skeleton className="h-16 w-full rounded-xl" />
              </div>
            )}
          </Panel>
        );
      })}

      <DeviationsPanel state={state} contents={contents} onReview={onReview} {...props} />
    </div>
  );
}
