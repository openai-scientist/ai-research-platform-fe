import { listed } from "../answers-model";
import {
  amount,
  type Comparison,
  comparisonName,
  hypothesisTag,
  intervalName,
  metricOf,
  rangeText,
  sizeText,
  verdict,
} from "../execution-model";
import type { StepProps } from "./step-props";

export const HypothesisTag = ({ children }: { children: string }) => (
  <span className="shrink-0 rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
    {children}
  </span>
);

/** Every comparison of the plan on one line: who against whom, and by how much they differ. */
export function NumbersList({
  state,
  contents,
  read,
  spoken = false,
}: Pick<StepProps, "state" | "contents"> & {
  read: readonly Comparison[];
  /** Says each result in a sentence too, when no answer above does. */
  spoken?: boolean;
}) {
  const members = state.family?.members ?? [];
  const rows = listed(read, state.answers);
  const metrics = [...new Map(read.map((c) => metricOf(c.metric, c.compared)).map((m) => [m.short, m])).values()];
  const margins = [...new Set(read.flatMap((c) => (c.margin ? [amount(c.margin, c.unit)] : [])))];
  return (
    <div className="flex min-w-0 flex-col">
      <ul className="divide-y divide-border/60" aria-label="The numbers">
        {rows.map(({ c, ids, answers }) => {
          const main = c.confirmation ?? c.lead;
          if (!main) return null;
          const d = main.decision;
          const lead = c.confirmation ? c.lead?.decision : null;
          const tags = [...new Set(ids.flatMap((id) => hypothesisTag(id.split("/")[0], members, contents) ?? []))];
          return (
            <li key={c.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5">
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-foreground text-sm leading-snug [overflow-wrap:anywhere]">{comparisonName(c)}</p>
                {answers && tags.length > 0 && (
                  <p className="mt-0.5 text-muted-foreground text-xs">Answers {tags.join(" and ")}</p>
                )}
                {spoken && <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{verdict(c, main)}</p>}
              </div>
              {d && d.estimate !== null && (
                <div className="text-sm tabular-nums sm:text-right">
                  <p className="font-semibold text-foreground">{sizeText(c, d.estimate)}</p>
                  {d.interval && (
                    <p className="text-muted-foreground text-xs">
                      {intervalName(d.alpha)}: {rangeText(c, d.interval)}
                    </p>
                  )}
                  {lead && lead.estimate !== null && (
                    <p className="text-muted-foreground text-xs">Development rows: {sizeText(c, lead.estimate)}</p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="border-border/60 border-t pt-2.5 text-muted-foreground text-xs leading-relaxed">
        {metrics.map((metric) => (
          <span key={metric.short}>
            {metric.short} is {metric.meaning}.{" "}
          </span>
        ))}
        {margins.length > 0 &&
          `${metrics.every((m) => /change/i.test(m.short)) ? "A change" : "A difference"} under ${margins.join(" or ")} is too small to matter.`}
      </p>
    </div>
  );
}
