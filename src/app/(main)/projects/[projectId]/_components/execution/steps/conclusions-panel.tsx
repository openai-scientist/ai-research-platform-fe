"use client";

import { Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { HypothesisAnswer } from "@/lib/api/services/fetch-execution";

import { ActorAvatar } from "../../design/design-agents";
import { answerShown, worthOf } from "../evidence";
import { conclusionKey, initialKey } from "../execution-gate-queue";
import { hypothesisTag, isDraft, itemText, KEPT_DRAFT, memberTitle, questionOfDesign } from "../execution-model";
import { besideTheHypothesis } from "../plan-words";
import { causeText } from "../round-two";
import { isWhole, opening } from "../short-text";
import { Chip, Panel } from "../step-parts";
import { Ask, forTag } from "./ask";
import { DetailsDialog } from "./details-dialog";
import { HypothesisTag } from "./numbers-list";
import type { StepProps } from "./step-props";

type Member = NonNullable<StepProps["state"]["family"]>["members"][number];

/** Why a hypothesis has no clear answer; with a second round drafted, its card gives the causes. */
const whyOf = (answer: HypothesisAnswer) => [
  ...new Set([
    ...(answer.why_no_result ? [answer.why_no_result] : []),
    ...(answer.round_two ? [] : answer.causes.map(causeText)),
  ]),
];

function Row({
  member,
  props,
  early,
  onReview,
}: {
  member: Member;
  props: StepProps;
  /** Concluded with the rows kept aside closed. */
  early: boolean;
  onReview(key: string): void;
}) {
  const { state, contents, canWrite } = props;
  const designs = contents?.designs ?? [];
  const design = designs.find((d) => d.design === member.design_id);
  const statement = (questionOfDesign(member, contents) ?? memberTitle(member, contents)).replace(/^H\d+:\s*/, "");
  const tag = hypothesisTag(member.design_id, state.family?.members ?? [], contents);
  const answer = early ? undefined : state.answers.find((a) => a.design === member.design_id);
  const meta = answer && answerShown(answer, statement);
  // a lead is already said by its answer ("so far")
  const worth = answer && answer.answer !== "not_answerable" && answer.level !== "exploration" && worthOf(answer);
  const saved = (early ? state.initial : state.conclusions)[member.member];
  // whoever writes finds the draft in the gate, beside the field
  const draft = !canWrite && !saved ? state.drafts[member.member]?.text : undefined;
  const text = saved?.text ?? (draft && itemText(draft, designs));
  const short = text && opening(text);
  const kept = isDraft(state, member.member, saved);
  const author = saved && !kept ? "you" : "assistant";
  const own = canWrite ? "Your conclusion" : "The researcher's conclusion";
  const name = draft ? "The assistant's draft" : own;
  return (
    <li className="flex flex-col gap-3 px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-64 items-start gap-2.5">
          {tag && <HypothesisTag>{tag}</HypothesisTag>}
          <p className="min-w-0 font-medium text-foreground text-sm leading-snug [overflow-wrap:anywhere]">
            {statement}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Ask
            about={tag ? `The conclusion on ${tag}` : "The conclusion"}
            question={
              saved
                ? `Check the conclusion${forTag(tag)} against the results: does it claim more than they show, and what is missing?`
                : `What may I conclude${forTag(tag)} from the results so far, and what may I not claim?`
            }
          />
          {meta && <Chip tone={meta.tone}>{meta.label}</Chip>}
          {worth && <Chip tone={worth.tone}>{worth.label}</Chip>}
          {design && besideTheHypothesis(design) && <Chip tone="amber">May not test the hypothesis</Chip>}
        </div>
      </div>
      {answer && whyOf(answer).length > 0 && (
        <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground text-xs leading-relaxed">
          {whyOf(answer).map((why) => (
            <li key={why}>{itemText(why, designs)}</li>
          ))}
        </ul>
      )}
      {text && short && (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1 border-border border-l-2 pl-3">
            <p className="text-muted-foreground text-xs">
              {name}
              {kept && `. ${KEPT_DRAFT}`}
            </p>
            <p className="text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">{short}</p>
          </div>
          {!isWhole(text, short) && (
            <div className="ml-auto">
              <DetailsDialog title={tag ? `${name} on ${tag}` : name} description={statement}>
                <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
                  <ActorAvatar actor={author} size="md" />
                  <p className="whitespace-pre-wrap text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
                    {text}
                  </p>
                </div>
              </DetailsDialog>
            </div>
          )}
        </div>
      )}
      {!saved && !canWrite && !draft && <p className="text-muted-foreground text-sm">No conclusion was written.</p>}
      {canWrite && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!saved && (
            <Chip tone="amber" className="mr-auto">
              Needs your conclusion
            </Chip>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => onReview((early ? initialKey : conclusionKey)(member.member))}
          >
            <Pencil data-icon="inline-start" /> {saved ? "Edit conclusion" : "Write conclusion"}
          </Button>
        </div>
      )}
    </li>
  );
}

/** Each hypothesis with its answer, and what the researcher concludes of it. */
export function ConclusionsPanel({
  props,
  early,
  onReview,
}: {
  props: StepProps;
  early: boolean;
  onReview(key: string): void;
}) {
  const { state, contents } = props;
  const members = state.family?.members ?? [];
  if (!members.length) return null;
  const tagOf = (m: Member) => String(hypothesisTag(m.design_id, members, contents));
  const ordered = [...members].sort((a, b) => tagOf(a).localeCompare(tagOf(b), "en", { numeric: true }));
  return (
    <Panel bodyClassName="p-0">
      <ul className="divide-y divide-border/70">
        {ordered.map((member) => (
          <Row key={member.member} member={member} props={props} early={early} onReview={onReview} />
        ))}
      </ul>
    </Panel>
  );
}
