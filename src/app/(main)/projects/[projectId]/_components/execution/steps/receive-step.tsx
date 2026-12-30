"use client";

import type { ReactNode } from "react";

import Link from "next/link";

import { cn } from "cn";
import { ArrowUpRight, FlaskConical, Lock, Scale, Target, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ExecutionDesign, ExecutionMember } from "@/lib/api/services/fetch-execution";

import {
  hypothesisTag,
  isEstimate,
  itemText,
  type KeptAside,
  keptAside,
  keptAsideText,
  memberLabel,
  tagText,
} from "../execution-model";
import { alike, clearly, outcomes, sameInputs, testKey, tuningText, weakness } from "../plan-words";
import { questionOf, scoreUnit, targetText, turnsOf } from "../scene-model";
import { sizeClaim } from "../size-claim";
import { Chip, type ChipTone, Eyebrow, Note, Panel } from "../step-parts";
import { Ask, forTag } from "./ask";
import { DetailsDialog } from "./details-dialog";
import { DeviationsPanel } from "./deviations-panel";
import type { StepProps } from "./step-props";
import { Scene } from "./test-scene";
import { TurnsKey, TurnTable } from "./turn-table";
import { Zone } from "./zone";

const DOT: Record<ChipTone, string> = {
  emerald: "bg-teal-600 dark:bg-teal-400",
  rose: "bg-rose-600 dark:bg-rose-400",
  amber: "bg-amber-500",
  sky: "bg-sky-500",
  muted: "bg-muted-foreground",
};

/** What was approved with the plan, word for word, and what shows that it is still the same plan. */
function PlanDetails({ design, member, label }: { design: ExecutionDesign; member: ExecutionMember; label: string }) {
  const parts: [string, ReactNode][] = [
    ["What it will conclude", design.statement && itemText(design.statement, [design])],
    ["How the number is worked out", design.estimator?.model],
    ["Its interval", design.estimator?.interval],
    ["The rule that decides", itemText(design.rule.text, [design])],
    [
      "Proof that the plan did not change",
      <span key="hash">
        Any change to the plan would change this code.
        <span className="mt-1.5 block break-all rounded-lg border border-border/70 bg-muted/30 px-3 py-2 font-mono text-[11px] text-muted-foreground">
          {member.lock_hash}
        </span>
      </span>,
    ],
  ];
  return (
    <DetailsDialog title={label} description="The words that were approved and locked with the plan.">
      {parts.map(
        ([title, said]) =>
          said && (
            <section key={title} className="flex min-w-0 flex-col gap-1">
              <h3 className="font-medium text-foreground text-sm">{title}</h3>
              <div className="text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">{said}</div>
            </section>
          ),
      )}
    </DetailsDialog>
  );
}

/** The locked plan in plain words, in four parts. Hypotheses put to the very same test share its picture. Read only. */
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
  const one = family.members.length === 1;

  const plans = family.members.map((member) => ({
    member,
    design: contents?.designs.find((d) => d.design === member.design_id),
    tag: hypothesisTag(member.design_id, family.members, contents),
    // a family can test only some of its designs on the rows kept aside
    mine: { ...kept, planned: Boolean(family.confirms.includes(member.design_id)) } satisfies KeptAside,
  }));
  const tests = alike(plans, ({ design, mine }) => design && `${mine.planned}|${testKey(design)}`).flatMap((group) => {
    const { design, mine } = group[0];
    if (!design) return [];
    // a size the hypothesis names and the plan leaves out: no result settles it
    const untested = group.filter((p) => !design.rule.smallest_difference && sizeClaim(p.design?.question));
    return [{ key: design.design, design, mine, tags: tagText(group.map((p) => p.tag)), untested }];
  });

  return (
    <div className="@container flex min-w-0 flex-col gap-9 pt-2">
      {state.data_readable === false && <Note tone="warn">The data cannot be read right now, so nothing can run.</Note>}

      <Zone
        icon={Target}
        tone="teal"
        title={one ? "The hypothesis" : "The hypotheses"}
        note="What this run puts to the test. Locked: nothing here can change."
      >
        {plans.map(({ member, design, tag }) => {
          const href = designHref(member.design_id);
          const label = memberLabel(member, family.members, contents);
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
                <>
                  <Ask
                    about={label}
                    question={`Explain the hypothesis${forTag(tag)} in plain words: what does this run test, and which result would prove it wrong?`}
                  />
                  {href && (
                    <Button asChild variant="ghost" size="sm">
                      <Link href={href}>
                        Open design <ArrowUpRight data-icon="inline-end" />
                      </Link>
                    </Button>
                  )}
                  {design && <PlanDetails design={design} member={member} label={label} />}
                </>
              }
            >
              {design ? (
                <>
                  <p className="font-(family-name:--font-lora) font-normal text-[17px] text-foreground leading-snug [overflow-wrap:anywhere]">
                    {design.question}
                  </p>
                  {design.estimand.falsification && (
                    <div className="flex flex-col gap-1 border-border/60 border-t pt-3">
                      <Eyebrow>What would prove it wrong</Eyebrow>
                      <p className="text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
                        {itemText(design.estimand.falsification, [design])}
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-col gap-2.5">
                  <Skeleton className="h-5 w-3/4 rounded" />
                  <Skeleton className="h-16 w-full rounded-xl" />
                </div>
              )}
            </Panel>
          );
        })}
      </Zone>

      <Zone
        icon={FlaskConical}
        tone="sky"
        title="How it is tested"
        note={
          tests.every(({ design }) => isEstimate(design))
            ? "What is worked out, and on which rows."
            : "Every model is scored on rows it did not learn from."
        }
      >
        {rows !== undefined &&
          tests.map(({ key, design, mine, tags }) => {
            const tuning = tuningText(design);
            return (
              design.configs.length > 0 && (
                <Panel
                  key={key}
                  title={tags ? `The test of ${tags}` : turnsOf(design) ? "The test, turn by turn" : "The test"}
                  aside={
                    <Ask
                      about="How it is tested"
                      question={
                        isEstimate(design)
                          ? `Explain how the test${forTag(tags)} works: which number is worked out, on which rows, and how does it show how sure we can be?`
                          : `Explain how the test${forTag(tags)} works, turn by turn: which models are compared, on which rows, and why is that a fair test?`
                      }
                    />
                  }
                >
                  <Scene now={questionOf(design, scoreUnit(design, contents))}>
                    <TurnTable
                      design={design}
                      development={Math.max(0, rows - kept.rows)}
                      kept={mine}
                      lastNote="Once, at the end"
                    />
                    <TurnsKey design={design} measure />
                  </Scene>
                  {(tuning !== null || kept.rows > 0) && (
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      {[tuning, kept.rows > 0 && keptAsideText(mine)].filter(Boolean).join(" ")}
                    </p>
                  )}
                  {isEstimate(design) && design.estimator?.name && (
                    <p className="border-border/60 border-t pt-3.5 text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
                      <span className="text-muted-foreground">Worked out with: </span>
                      {design.estimator.name}
                    </p>
                  )}
                  {design.features.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 border-border/60 border-t pt-3.5 text-muted-foreground text-xs">
                      <span className="mr-1">{design.features.length === 1 ? "Input" : "Inputs"}</span>
                      {design.features.map((column) => (
                        <Badge
                          key={column}
                          variant="outline"
                          className="h-auto min-h-6 border-border/80 bg-muted/35 px-2 font-mono font-normal text-[11px] text-foreground/90"
                        >
                          {column}
                        </Badge>
                      ))}
                      {outcome && (
                        <>
                          <span className="mx-1">to predict</span>
                          <Badge
                            variant="outline"
                            className="h-auto min-h-6 border-sky-600/30 bg-sky-500/10 px-2 font-mono font-normal text-[11px] text-sky-800 dark:border-sky-400/35 dark:text-sky-300"
                          >
                            {outcome}
                          </Badge>
                        </>
                      )}
                    </div>
                  )}
                </Panel>
              )
            );
          })}
      </Zone>

      <Zone
        icon={Scale}
        tone="violet"
        title="What each result would mean"
        note="Fixed before any result, so that nobody can change the rule after seeing it."
      >
        {tests.map(({ key, design, tags }) => {
          const unit = scoreUnit(design, contents);
          const results = outcomes(design, unit);
          return (
            results.length > 0 && (
              <Panel
                key={key}
                title={tests.length > 1 && tags ? `For ${tags}` : "The possible results"}
                aside={
                  <Ask
                    about="What each result would mean"
                    question={`Explain the possible results of the test${forTag(tags)}, with an example number for each: what could I claim, and what could I not?`}
                  />
                }
                bodyClassName="gap-0 p-0"
              >
                <ul className="divide-y divide-border/60 border-border/60 border-t">
                  {results.map((r) => (
                    <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                      <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", DOT[r.tone])} aria-hidden />
                      <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                        <div className="min-w-0 flex-1 basis-56">
                          <p className="font-medium text-foreground text-sm leading-snug">{r.name}</p>
                          <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{r.say}</p>
                        </div>
                        <Chip tone={r.tone}>{r.label}</Chip>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="border-border/60 border-t bg-muted/25 px-4 py-3 text-muted-foreground text-xs leading-relaxed">
                  {clearly(design)} {targetText(design, unit)}
                </p>
              </Panel>
            )
          );
        })}
      </Zone>

      <Zone
        icon={TriangleAlert}
        tone="amber"
        title="What to know beforehand"
        note="What this plan cannot show, whatever the result."
      >
        {tests.map(({ key, design, tags, untested }) => {
          const weak = weakness(design);
          const same = sameInputs(design);
          return (
            (weak.length > 0 || same !== null || untested.length > 0) && (
              <Note key={key} tone="warn" className="px-4 py-3 text-sm">
                <div className="flex flex-col gap-1.5">
                  {tests.length > 1 && tags && <strong className="font-semibold">{tags}</strong>}
                  {weak.length > 0 && (
                    <p>
                      <strong className="font-semibold">The test is weak.</strong> {weak.join(" ")}
                    </p>
                  )}
                  {untested.length > 0 && (
                    <p>
                      {tagText(untested.map((p) => p.tag)) || "The hypothesis"} {untested.length > 1 ? "name" : "names"}{" "}
                      the size of the difference. The plan only tests which model is better, not that size.
                    </p>
                  )}
                  {same && <p>{same}</p>}
                  <div className="-mr-1 flex justify-end">
                    <Ask
                      about="What to know beforehand"
                      question={`What does the plan warn me about${forTag(tags)}, how much does it weaken the result, and what can I still learn from this run?`}
                    />
                  </div>
                </div>
              </Note>
            )
          );
        })}
      </Zone>

      <DeviationsPanel state={state} contents={contents} onReview={onReview} {...props} />
    </div>
  );
}
