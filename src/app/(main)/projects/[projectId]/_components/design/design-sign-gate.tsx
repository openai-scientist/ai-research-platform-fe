"use client";

import { useState } from "react";

import { cn } from "cn";
import { CircleCheck, CircleDashed, CircleDot, CircleX, Send, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { Design } from "@/lib/api/services/fetch-design";

import { WeakPoints } from "../../workspaces/_components/decision-summary";
import { designBrief } from "./design-brief";
import { ChosenByAssistant } from "./design-chosen";
import { CLEARLY, offeredStatement, planStatement, readOn, unusedSize, type Verdict, verdicts } from "./design-sign";

export const SIGN_TITLE_ID = "design-sign-title";

const MARK: Record<Verdict["key"], { icon: typeof CircleCheck; tone: string }> = {
  fits: { icon: CircleCheck, tone: "text-emerald-700 dark:text-emerald-400" },
  fits_side: { icon: CircleDot, tone: "text-teal-700 dark:text-teal-400" },
  against: { icon: CircleX, tone: "text-rose-700 dark:text-rose-400" },
  not_settled: { icon: CircleDashed, tone: "text-amber-700 dark:text-amber-400" },
};

/** The body of the sheet on which the researcher signs what the plan will conclude and sends it. */
export function DesignSignBody({
  design,
  planWorded,
  sending,
  onSign,
  onChangePlan,
}: {
  design: Design;
  /** The sentence written before is the plan's own. */
  planWorded: boolean;
  sending: boolean;
  /** `fromPlan`: the sentence is the plan's own, word for word. */
  onSign(statement: string, fromPlan: boolean): void;
  onChangePlan(): void;
}) {
  const offered = offeredStatement(design, planWorded);
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? offered.text;
  const rows = verdicts(design);
  // how the hypotheses of one study share the chance of a false claim
  const shared = design.protocol?.readings?.find((r) => r.id.startsWith("family_"));
  const sesoi = design.decisions?.sesoi;
  const cannotHold = rows.length > 0 && !rows.some((r) => r.key === "fits" || r.key === "fits_side");
  const unused = unusedSize(design);
  let warning: string | null = null;
  if (unused !== null)
    warning = `The hypothesis names a smallest difference that matters of ${unused}, and this plan does not use it: a smaller difference would count as well.`;
  else if (cannotHold)
    warning =
      sesoi === null || sesoi === undefined
        ? "No result of this plan can show that the hypothesis holds, because no smallest difference that matters is set."
        : "No result of this plan can show that the hypothesis holds.";
  // the warning above already says that no smallest difference is set
  const weak = designBrief(design).weak.filter((line) => !warning || !line.startsWith("No smallest difference"));
  const clearly = rows.some((row) => row.when.some((when) => when.includes("clearly")));
  const explores = design.protocol?.level === "exploration";
  const [reading, setReading] = useState(false);
  // the rows above already say what the plan's own sentence says
  const folded = offered.from === "plan" && !offered.outdated && rows.length > 0 && typed === null && !reading;
  const editing = typed !== null || !offered.text;
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-0.5">
            <h3 id={SIGN_TITLE_ID} tabIndex={-1} className="font-medium text-sm outline-none">
              Sign what this plan will conclude
            </h3>
            <p className="text-muted-foreground text-xs">
              Fixed before any result. The Project Manager reads it, then approves and locks the plan.
            </p>
          </div>

          {warning && (
            <div className="flex flex-wrap items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-[13px] leading-snug">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
              <span className="min-w-0 flex-1 basis-56">{warning}</span>
              <Button size="xs" variant="outline" onClick={onChangePlan}>
                Set it in the plan
              </Button>
            </div>
          )}

          {weak.length > 0 && <WeakPoints lines={weak} />}

          <ChosenByAssistant design={design} />

          {rows.length > 0 && (
            <section
              aria-label="What each result will mean"
              className="flex flex-col gap-3 rounded-xl border border-border/80 p-3.5 text-[13px]"
            >
              <p className="text-muted-foreground text-xs">
                Read on {readOn(design)}
                {sesoi !== null && sesoi !== undefined && `, smallest difference that matters: ${sesoi}`}
              </p>
              <ul className="flex flex-col gap-3">
                {rows.map((row) => {
                  const { icon: Icon, tone } = MARK[row.key];
                  return (
                    <li key={row.key} className="flex items-start gap-2.5">
                      <Icon className={cn("mt-0.5 size-4 shrink-0", tone)} aria-hidden />
                      <div className="flex min-w-0 flex-col gap-0.5 leading-snug">
                        <span className="font-medium">{row.title}</span>
                        {row.when.map((when) => (
                          <span key={when} className="text-muted-foreground [overflow-wrap:anywhere]">
                            {when}
                          </span>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {(clearly || explores) && (
                <p className="text-muted-foreground text-xs leading-relaxed">
                  {[clearly && CLEARLY, explores && "This plan explores, so any result is a lead to test again."]
                    .filter(Boolean)
                    .join(" ")}
                </p>
              )}
              {shared && <p className="border-t pt-2.5 text-muted-foreground text-xs leading-relaxed">{shared.say}</p>}
            </section>
          )}

          <section className="flex flex-col gap-1.5 text-[13px]">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-muted-foreground text-xs">The sentence that goes into the plan</h4>
              {folded && (
                <Button size="xs" variant="ghost" onClick={() => setReading(true)}>
                  Read or edit it
                </Button>
              )}
              {!folded && !editing && (
                <Button size="xs" variant="ghost" onClick={() => setTyped(offered.text)}>
                  Edit wording
                </Button>
              )}
              {typed !== null && offered.text && (
                <Button size="xs" variant="ghost" onClick={() => setTyped(null)}>
                  Undo my edits
                </Button>
              )}
            </div>
            {folded ? null : editing ? (
              <Textarea
                aria-label="What you will conclude"
                rows={5}
                value={text}
                disabled={sending}
                onChange={(e) => setTyped(e.target.value)}
              />
            ) : (
              <p className="leading-relaxed [overflow-wrap:anywhere]">{text}</p>
            )}
            {offered.outdated && typed === null && (
              <p className="text-muted-foreground text-xs">
                The sentence written earlier no longer matches this version of the plan, so this one replaces it.
              </p>
            )}
          </section>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-2.5">
        <Button
          disabled={sending}
          onClick={() => {
            const said = text.trim();
            if (!said) {
              toast.error("Write what you will conclude first.");
              return;
            }
            onSign(said, said === planStatement(design));
          }}
        >
          {sending ? <Spinner data-icon="inline-start" /> : <Send data-icon="inline-start" />}
          Sign and submit
        </Button>
      </div>
    </>
  );
}
