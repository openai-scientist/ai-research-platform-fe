"use client";

import type { ExecutionFigure } from "@/lib/api/services/fetch-execution";

import { comparisons, hypothesisTag, memberName, metricOf, partRuns, runState, sharedEdges } from "../execution-model";
import { ConfigsFigure, FlowFigure } from "../figures";
import { figureOf, flowSteps } from "../figures-model";
import { Fold, Folds } from "../folds";
import { HypothesisGroup } from "../hypothesis-group";
import { IntervalPlot, type IntervalRow } from "../interval-plot";
import { LOG_MS, Reveal, useArrival } from "../live";
import { Chip, Panel } from "../step-parts";
import { RunRows } from "./run-rows";
import type { StepProps } from "./step-props";

/** The development runs and what they suggest. */
export function RunStep(props: StepProps) {
  const { state, contents } = props;
  const members = state.family?.members ?? [];
  const devRuns = partRuns(state, "development");
  const finished = devRuns.length > 0 && devRuns.every(({ run }) => runState(run) === "done");
  const arrival = useArrival(`development:${props.runId}`, finished);

  const read = comparisons(state, contents);
  // before the reading there are only the runs' own estimates
  const leads = members.map((member) => {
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

  const drawn = leads.map(({ member, design }) => ({
    member,
    design,
    flow: figureOf(contents, member.design_id, "flow") || undefined,
    configs: figureOf(contents, member.design_id, "configs") || undefined,
  }));
  const firstFlow = drawn.find((d) => d.flow);
  // the designs of a run usually read the same rows: then they are counted once
  const flowText = (flow: ExecutionFigure) => JSON.stringify(flowSteps(flow, "development"));
  const sameFlow = drawn.every((d) => !d.flow || !firstFlow?.flow || flowText(d.flow) === flowText(firstFlow.flow));

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      <RunRows {...props} part="development" arrival={arrival} />

      <Reveal play={arrival.play} after={LOG_MS} className="flex flex-col gap-4">
        {leads.some((l) => l.rows.length) && (
          <Panel
            title="What the development rows suggest"
            note="A lead, not proof: these rows were also used to build the models."
            aside={<Chip tone="amber">Lead, not proof</Chip>}
          >
            <div className="flex flex-col gap-5">
              {leads.map(
                ({ member, design, rows }) =>
                  rows.length > 0 && (
                    <HypothesisGroup
                      key={member.design_id}
                      tag={hypothesisTag(member.design_id, members, contents)}
                      title={design?.question ?? memberName(member, members, contents)}
                    >
                      <div className="flex flex-col gap-2">
                        <IntervalPlot
                          rows={rows}
                          margin={design?.rule.smallest_difference}
                          edge={edges.get(design?.metric ?? "")}
                          unit={design ? metricOf(design.metric).short : "the measure"}
                          higherIsBetter={design?.rule.higher_is_better}
                        />
                        {design && (
                          <p className="text-muted-foreground text-xs">
                            <strong className="font-medium text-foreground">{metricOf(design.metric).short}</strong> is{" "}
                            {metricOf(design.metric).meaning}. A difference above zero means the first model has the
                            higher value.
                          </p>
                        )}
                      </div>
                    </HypothesisGroup>
                  ),
              )}
            </div>
          </Panel>
        )}

        {drawn.some((d) => d.flow || d.configs) && (
          <Folds
            title="The figures of the plan"
            note="As the locked plan asked for them. They are also in the package."
          >
            {sameFlow && firstFlow?.flow && (
              <Fold title="From the data to the analysis" reading="Which rows were used, and which were left out.">
                <FlowFigure figure={firstFlow.flow} design={firstFlow.design} part="development" />
              </Fold>
            )}
            {drawn.map(
              ({ member, design, flow, configs }) =>
                (configs || (flow && !sameFlow)) && (
                  <Fold
                    key={member.design_id}
                    title={drawn.length > 1 ? memberName(member, members, contents) : "Each configuration"}
                    reading="The measure of every model, with its spread over the tests."
                  >
                    {flow && !sameFlow && <FlowFigure figure={flow} design={design} part="development" />}
                    {configs && <ConfigsFigure figure={configs} design={design} part="development" />}
                  </Fold>
                ),
            )}
          </Folds>
        )}
      </Reveal>
    </div>
  );
}
