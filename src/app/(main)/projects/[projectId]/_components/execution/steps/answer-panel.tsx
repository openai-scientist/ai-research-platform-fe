"use client";

import { cn } from "cn";

import type { HypothesisAnswer } from "@/lib/api/services/fetch-execution";

import { byEvidence } from "../answers-model";
import { type Comparison, finding, hypothesisTag } from "../execution-model";
import { Reveal, Streamed } from "../live";
import { type ChipTone, Eyebrow, Panel, verdictMeta } from "../step-parts";
import { Ask } from "./ask";
import { NumbersList } from "./numbers-list";
import type { StepProps } from "./step-props";

export interface Answered {
  member: NonNullable<StepProps["state"]["family"]>["members"][number];
  answer: HypothesisAnswer;
  tag: string | null;
}

/** The answers of the run, in the order of its hypotheses. */
export function answersOf({ state, contents }: Pick<StepProps, "state" | "contents">): Answered[] {
  const members = state.family?.members ?? [];
  return members
    .flatMap((member) => {
      const answer = state.answers.find((a) => a.design === member.design_id);
      return answer ? [{ member, answer, tag: hypothesisTag(member.design_id, members, contents) }] : [];
    })
    .sort((a, b) => String(a.tag).localeCompare(String(b.tag), "en", { numeric: true }));
}

/** The comparisons said in words: the list under them has every one, so when all say the same the first will do. */
const spoken = (evidence: readonly Comparison[]) => {
  const found = new Set(evidence.map((c) => (c.confirmation ?? c.lead)?.decision?.conclusion));
  return found.size === 1 ? evidence.slice(0, 1) : evidence;
};

const TINT: Record<ChipTone, string> = {
  emerald: "border-teal-600/30 bg-teal-500/[0.08] dark:border-teal-400/30",
  sky: "border-teal-600/30 bg-teal-500/[0.08] dark:border-teal-400/30",
  rose: "border-rose-600/30 bg-rose-500/[0.07] dark:border-rose-400/30",
  amber: "border-amber-600/30 bg-amber-500/[0.08] dark:border-amber-400/30",
  muted: "border-border bg-muted/50",
};

/** The question, what the test found, and its numbers. */
export function AnswerPanel({
  state,
  contents,
  read,
  play,
}: Pick<StepProps, "state" | "contents"> & {
  read: readonly Comparison[];
  /** Grows when the answer has just come in: it is written out. */
  play: number;
}) {
  const asked = contents?.question?.question?.text;
  const answers = answersOf({ state, contents });
  const said = byEvidence(answers, read).flatMap(({ evidence }) =>
    spoken(evidence).flatMap((c) => {
      const main = c.confirmation ?? c.lead;
      return main
        ? [{ id: c.id, tone: verdictMeta(main.decision?.conclusion, !c.reference).tone, ...finding(c, main, state) }]
        : [];
    }),
  );
  return (
    <Panel bodyClassName="gap-0 p-0">
      <div className="flex flex-col gap-4 px-4 py-4">
        {asked && (
          <div className="flex flex-col gap-1.5">
            <Eyebrow>The question</Eyebrow>
            <p className="font-(family-name:--font-lora) font-normal text-[19px] text-foreground leading-snug [overflow-wrap:anywhere]">
              {asked}
            </p>
          </div>
        )}
        {said.map(({ id, tone, head, detail }) => (
          <div
            key={id}
            className={cn("flex flex-col gap-1 rounded-xl border px-4 py-3.5 [overflow-wrap:anywhere]", TINT[tone])}
          >
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <h3 className="min-w-0 flex-1 basis-56 font-heading font-semibold text-foreground text-lg leading-snug">
                <Streamed text={head} play={play} />
              </h3>
              <Ask
                about={head}
                question={`Explain the answer "${[head, detail].filter(Boolean).join(" ")}" in plain words: which numbers is it based on, and how sure can I be?`}
              />
            </div>
            {detail && <p className="text-foreground/85 text-sm leading-relaxed">{detail}</p>}
          </div>
        ))}
      </div>
      {read.length > 0 && (
        <Reveal play={play} after={1400} className="border-border/70 border-t px-4 pt-1.5 pb-3.5">
          <NumbersList state={state} contents={contents} read={read} />
        </Reveal>
      )}
    </Panel>
  );
}
