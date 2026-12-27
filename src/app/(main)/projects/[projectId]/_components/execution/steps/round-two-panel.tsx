"use client";

import Link from "next/link";

import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { projectRefOf } from "@/lib/projects/project-ref";
import { stageUrl } from "@/lib/projects/project-url";

import { roundKey } from "../execution-gate-queue";
import { hypothesisTag, memberTitle, missingConclusions } from "../execution-model";
import { type DraftedAnswer, draftedRounds, undecidedRounds } from "../round-two";
import { RoundTwoReasons } from "../round-two-reasons";
import { Chip, Panel } from "../step-parts";
import { Ask } from "./ask";
import type { StepProps } from "./step-props";

function RoundRow({
  answer,
  props,
  onReview,
}: {
  answer: DraftedAnswer;
  props: StepProps;
  onReview(key: string): void;
}) {
  const { projectId, state, contents, canWrite } = props;
  const members = state.family?.members ?? [];
  const member = members.find((m) => m.design_id === answer.design);
  const tag = hypothesisTag(answer.design, members, contents);
  const draft = answer.round_two;
  const approved = answer.round_two_approved;
  const saidNote = state.rounds[answer.member]?.note;
  const newData = draft.rows === "new_data_needed";
  const project = projectRefOf(projectId);
  // the conclusions come first: until they are written there is no second round to decide
  const early = missingConclusions(state).length > 0;
  return (
    <li className="flex flex-col gap-4 px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {tag && (
            <span className="mt-0.5 shrink-0 rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
              {tag}
            </span>
          )}
          <p className="font-medium text-foreground text-sm leading-snug [overflow-wrap:anywhere]">
            {member ? memberTitle(member, contents).replace(/^H\d+:\s*/, "") : "Hypothesis"}
          </p>
        </div>
        <Chip tone={approved ? "emerald" : "amber"} className="h-5 px-2 text-[10.5px]">
          {approved ? "Approved" : "Not decided"}
        </Chip>
      </div>

      <RoundTwoReasons answer={answer} />

      {!approved && canWrite && early && (
        <p className="text-muted-foreground text-sm">Write your conclusion first. You can decide on this after it.</p>
      )}

      {!approved && canWrite && !early && (
        <Button size="sm" variant="outline" className="self-end" onClick={() => onReview(roundKey(answer.member))}>
          Review decision
        </Button>
      )}

      {approved && (
        <div className="flex flex-col items-start gap-3">
          {saidNote && (
            <p className="whitespace-pre-wrap text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
              <span className="text-muted-foreground">Note: </span>
              {saidNote}
            </p>
          )}
          <p className="text-foreground/90 text-sm leading-relaxed">
            {newData
              ? "Next: prepare the new data, then make a new design for this hypothesis."
              : "Next: make a new design for this hypothesis."}
          </p>
          <div className="flex flex-wrap gap-2">
            {newData && (
              <Button asChild size="sm" variant="outline">
                <Link href={stageUrl(project, "data")}>
                  Go to Data preparation <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
            )}
            <Button asChild size="sm" variant="outline">
              <Link href={stageUrl(project, "design")}>
                Go to Design <ArrowRight data-icon="inline-end" />
              </Link>
            </Button>
          </div>
        </div>
      )}
      {!approved && !canWrite && <p className="text-muted-foreground text-sm">No second round was approved.</p>}
    </li>
  );
}

/** What to do about the hypotheses the results left open. Renders nothing when every one has its answer. */
export function RoundTwoPanel({ onReview, ...props }: StepProps & { onReview(key: string): void }) {
  const drafted = draftedRounds(props.state);
  if (!drafted.length) return null;
  const open = undecidedRounds(props.state).length;
  return (
    <Panel
      title="A second round"
      note="The results left this open. You decide whether to plan another round."
      aside={
        <>
          <Ask
            about="A second round"
            question="Why is a second round suggested, what would it need, and is it worth doing for my question?"
          />
          <Chip tone={open ? "amber" : "emerald"}>
            {drafted.length - open}/{drafted.length} approved
          </Chip>
        </>
      }
      bodyClassName="p-0"
    >
      <ul className="divide-y divide-border/70 border-border/70 border-t">
        {drafted.map((answer) => (
          <RoundRow key={answer.member} answer={answer} props={props} onReview={onReview} />
        ))}
      </ul>
    </Panel>
  );
}
