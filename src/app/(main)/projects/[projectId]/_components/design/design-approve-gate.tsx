"use client";

import { ArrowRight, Lock, Undo2 } from "lucide-react";

import { Disclosure } from "@/components/disclosure";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { Design, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { DecisionSummary } from "../../workspaces/_components/decision-summary";
import { designBrief, sentAgain } from "./design-brief";
import { pointText } from "./design-labels";
import { statementSource } from "./design-sign";

export const APPROVE_TITLE_ID = "design-approve-title";

/** The body of the gate on which a Project Manager locks a plan or returns it. */
export function DesignApproveBody({
  design,
  records,
  approving,
  onApprove,
  onReturn,
  onReadPlan,
}: {
  design: Design;
  records: readonly StudyRecordItem[];
  approving: boolean;
  onApprove(): void;
  onReturn(): void;
  onReadPlan(): void;
}) {
  const brief = designBrief(design);
  const again = sentAgain(records, design.id);
  const source = statementSource(records, design.id);
  const items = design.protocol?.critique?.items ?? [];
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        <div className="flex flex-col gap-3">
          <h3 id={APPROVE_TITLE_ID} tabIndex={-1} className="font-medium text-sm outline-none">
            Approve and lock this plan, or return it?
          </h3>
          {again && (
            <section
              aria-label="What changed since it was returned"
              className="flex flex-col gap-1.5 rounded-xl bg-muted/50 p-3.5 text-[13px] leading-snug"
            >
              <h4 className="flex items-center gap-2 font-medium">
                <Undo2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                Returned before, sent again
              </h4>
              <p className="text-muted-foreground">Asked for: “{again.reason}”</p>
              {again.changes.length > 0 ? (
                <ul className="flex list-disc flex-col gap-1 pl-5">
                  {again.changes.map((change) => (
                    <li key={change}>{change}</li>
                  ))}
                </ul>
              ) : (
                <p>The plan itself was not changed since.</p>
              )}
              {again.answered.length > 0 && (
                <div className="mt-1 flex flex-col gap-2 border-t pt-2.5">
                  <h5 className="font-medium">
                    {again.answered.length === 1
                      ? "1 point of the review answered since"
                      : `${again.answered.length} points of the review answered since`}
                  </h5>
                  <ul className="flex flex-col gap-2.5">
                    {again.answered.map((answer) => {
                      const point = items.find((i) => i.id === answer.id);
                      return (
                        <li key={answer.id} className="flex flex-col gap-0.5">
                          {point && <span className="text-muted-foreground">{pointText(point.text)}</span>}
                          <span>
                            {answer.fixed ? "Marked as fixed" : "Accepted as a limit"}
                            {answer.reason && `: “${answer.reason}”`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          )}
          <DecisionSummary brief={brief}>
            {brief.accepted.map((change) => (
              <div key={change.text} className="flex flex-col gap-1">
                <h4 className="text-muted-foreground text-xs">A change of the approved question, accepted</h4>
                <p className="leading-snug">{change.text}</p>
                {change.reason && <p className="text-muted-foreground leading-snug">Reason: “{change.reason}”</p>}
                {change.drafted && (
                  <p className="text-muted-foreground text-xs">Drafted by the assistant, accepted by the researcher</p>
                )}
              </div>
            ))}
            {design.statement && (
              <div className="flex flex-col gap-1">
                <h4 className="text-muted-foreground text-xs">What the researcher will conclude</h4>
                <p className="leading-snug">“{design.statement}”</p>
                {source && <p className="text-muted-foreground text-xs">{source}</p>}
              </div>
            )}
            {brief.open.length > 0 && (
              <Disclosure
                className="text-[13px]"
                triggerClassName="font-medium"
                title={`Read the ${brief.open.length === 1 ? "point" : `${brief.open.length} points`} left without an answer`}
              >
                <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-muted-foreground leading-snug">
                  {brief.open.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </Disclosure>
            )}
          </DecisionSummary>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-2.5">
        <Button variant="ghost" className="mr-auto text-muted-foreground" onClick={onReadPlan}>
          Read the whole plan
          <ArrowRight data-icon="inline-end" />
        </Button>
        <Button variant="outline" disabled={approving} onClick={onReturn}>
          Return with a reason
        </Button>
        <Button disabled={approving} onClick={onApprove}>
          {approving ? <Spinner data-icon="inline-start" /> : <Lock data-icon="inline-start" />}
          Approve and lock
        </Button>
      </div>
    </>
  );
}
