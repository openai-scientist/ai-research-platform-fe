"use client";

import { ChartScatter, ListChecks, PenLine, Target, TriangleAlert } from "lucide-react";

import { comparisons, concludedEarly } from "../execution-model";
import { Reveal, useArrival } from "../live";
import { Chip, Note, Panel } from "../step-parts";
import { AnswerPanel, answersOf } from "./answer-panel";
import { AnswerGhost, Blueprint, DifferenceGhost, PointsGhost, TextGhost } from "./blueprint";
import { ChartsPanel } from "./charts-panel";
import { ConclusionsPanel } from "./conclusions-panel";
import { DeviationsPanel } from "./deviations-panel";
import { ChecksPanel, LimitsPanel, ReviewerPanel } from "./evidence-panels";
import { NumbersList } from "./numbers-list";
import { RoundTwoPanel } from "./round-two-panel";
import type { StepProps } from "./step-props";
import { Zone } from "./zone";

/** What was found, the charts behind it, the researcher's conclusion, and what to know before relying on it. */
export function ReadStep({
  onReview,
  ...props
}: StepProps & {
  /** Opens one of the run's decisions in the gate. */
  onReview(key: string): void;
}) {
  const { state, contents, work } = props;
  const early = concludedEarly(state);
  const arrival = useArrival(`read:${props.runId}`, Boolean(state.reading));
  const task = work?.task;
  if (!state.reading && !early && (task === "test" || task === "rules"))
    return (
      <div className="@container flex min-w-0 flex-col gap-9 pt-2">
        <Zone icon={Target} tone="teal" title="The answer" note="What the test found, and by how much.">
          <Blueprint title="The question and its answer" by={task === "rules" ? "Platform" : undefined}>
            <AnswerGhost question={contents?.question?.question?.text} />
          </Blueprint>
        </Zone>
        <Zone icon={ChartScatter} tone="sky" title="The evidence" note="The charts behind that answer.">
          <Blueprint title="How steady the result is">
            <DifferenceGhost />
          </Blueprint>
        </Zone>
      </div>
    );
  if (!state.reading && !early)
    return (
      <Panel title="No results to read yet" aside={<Chip tone="muted">Waiting</Chip>}>
        <p className="text-muted-foreground text-sm leading-relaxed">
          The platform reads the results by the locked rules once every run is in
          {state.family?.confirms.length && !state.seal ? ", including the runs on the rows kept aside" : ""}.
        </p>
      </Panel>
    );

  const read = comparisons(state, contents);
  const hasDoubts = Boolean(
    state.reviews.some((r) => r.points.length) || contents?.limitations?.length || state.answers.length,
  );
  const answered = !early && answersOf({ state, contents }).length > 0;
  // the platform asked for a draft, and somebody still waits for it
  const drafting =
    task === "assistant" &&
    work?.home === "read" &&
    !early &&
    (state.family?.members ?? []).some((m) => !state.conclusions[m.member] && !state.drafts[m.member]);
  const reviewing = task === "review";
  const one = (state.family?.members.length ?? 0) === 1;
  return (
    <div className="@container flex min-w-0 flex-col gap-9 pt-2">
      {early && (
        <Note tone="warn">
          <strong className="font-semibold">A first answer, not confirmed.</strong> It comes from the development rows
          only. The rows kept aside are still closed: you can open them in the Confirm step.
        </Note>
      )}
      <Zone icon={Target} tone="teal" title="The answer" note="What the test found, and by how much.">
        {answered ? (
          <AnswerPanel state={state} contents={contents} read={read} play={arrival.play} />
        ) : (
          read.length > 0 && (
            <Reveal play={arrival.play}>
              <Panel title="What the comparisons found">
                <NumbersList state={state} contents={contents} read={read} spoken />
              </Panel>
            </Reveal>
          )
        )}
      </Zone>
      <Zone icon={ChartScatter} tone="sky" title="The evidence" note="The charts behind that answer.">
        <ChartsPanel state={state} contents={contents} read={read} />
      </Zone>
      <Zone
        icon={PenLine}
        tone="violet"
        title={`${one ? "The hypothesis" : "The hypotheses"} and ${props.canWrite ? "your" : "the"} ${early ? "first " : ""}conclusion${one ? "" : "s"}`}
        note={`What the answer means for each hypothesis, in ${props.canWrite ? "your" : "the researcher's"} words.`}
      >
        <ConclusionsPanel props={props} early={early} onReview={onReview} />
        {drafting && (
          <Blueprint title="A draft for you to change or keep" by="Assistant">
            <TextGhost />
          </Blueprint>
        )}
        {!early && <RoundTwoPanel {...props} onReview={onReview} />}
      </Zone>
      <Zone
        icon={TriangleAlert}
        tone="amber"
        title="Before you rely on this answer"
        note="What weakens it, and what an independent reviewer said."
      >
        {reviewing && (
          <Blueprint title="What the reviewer raises" by="Critic" critic>
            <PointsGhost points={work?.points ?? []} />
          </Blueprint>
        )}
        {hasDoubts && (
          // a panel alone takes the whole width
          <div className="grid @2xl:grid-cols-2 items-start gap-4 @2xl:[&>:only-child]:col-span-2">
            <LimitsPanel state={state} contents={contents} />
            <ReviewerPanel state={state} contents={contents} />
          </div>
        )}
      </Zone>
      <Zone icon={ListChecks} tone="muted" title="Other checks" note="What was looked at beside the main result.">
        {work?.check && (
          <Blueprint title={work.check} by="Assistant">
            <TextGhost lines={2} />
          </Blueprint>
        )}
        <ChecksPanel state={state} contents={contents} />
        <DeviationsPanel {...props} onReview={onReview} />
      </Zone>
    </div>
  );
}
