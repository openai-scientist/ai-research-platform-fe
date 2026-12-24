"use client";

import { comparisons, memberName, metricOf, sharedEdges } from "../execution-model";
import { IntervalPlot, type IntervalRow } from "../interval-plot";
import { Note, Panel } from "../step-parts";
import { RunRows } from "./run-rows";
import type { StepProps } from "./step-props";

/** The development runs and what they suggest. */
export function RunStep(props: StepProps) {
  const { state, contents } = props;
  const read = comparisons(state, contents);
  // before the reading there are only the runs' own estimates
  const leads = (state.family?.members ?? []).map((member) => {
    const run = state.runs.find((r) => r.design === member.design_id && r.part === "development" && !r.fork);
    const design = contents?.designs.find((d) => d.design === member.design_id);
    const found = read.filter((c) => c.member === member.member);
    const name = (config: string) => {
      const c = design?.configs.find((x) => x.id === config);
      return c?.arm_label ?? run?.result?.arms.find((a) => a.config === config)?.name.replaceAll("_", " ") ?? config;
    };
    const rows: IntervalRow[] = found.length
      ? found.flatMap((c) => {
          const d = c.lead?.decision;
          if (!d || d.estimate === null) return [];
          return [
            {
              label: `${c.compared} against ${c.reference.toLowerCase()}`,
              estimate: d.estimate,
              low: d.interval?.[0] ?? null,
              high: d.interval?.[1] ?? null,
              faint: true,
            },
          ];
        })
      : (run?.result?.items ?? []).map((item) => ({
          label: `${name(item.compared)} against ${name(item.reference)}`,
          estimate: item.evidence.estimate,
          low: null,
          high: null,
          faint: true,
        }));
    return { member, design, rows };
  });
  const edges = sharedEdges(
    leads.map(({ design, rows }) => ({
      metric: design?.metric ?? "",
      margin: design?.rule.smallest_difference,
      values: rows.flatMap((r) => [r.estimate, r.low, r.high]),
    })),
  );
  return (
    <>
      <RunRows {...props} part="development" />
      {leads.some((l) => l.rows.length) && (
        <Panel title="What the development rows suggest">
          <Note tone="warn">A lead, not proof: these rows were used to build the models.</Note>
          {leads.map(
            ({ member, design, rows }) =>
              rows.length > 0 && (
                <div key={member.design_id} className="flex flex-col gap-2">
                  {(state.family?.members.length ?? 0) > 1 && (
                    <p className="font-medium text-sm">{memberName(member, state.family?.members ?? [], contents)}</p>
                  )}
                  <IntervalPlot
                    rows={rows}
                    margin={design?.rule.smallest_difference}
                    edge={edges.get(design?.metric ?? "")}
                    unit={design ? metricOf(design.metric).short : "the measure"}
                  />
                  {design && (
                    <p className="text-muted-foreground text-xs">
                      {metricOf(design.metric).short} is {metricOf(design.metric).meaning}. A difference above zero
                      means the first model has the higher value.
                    </p>
                  )}
                </div>
              ),
          )}
        </Panel>
      )}
    </>
  );
}
