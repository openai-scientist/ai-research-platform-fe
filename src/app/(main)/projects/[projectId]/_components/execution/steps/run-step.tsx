"use client";

import { ChartScatter, FlaskConical, Rows3, ShieldCheck } from "lucide-react";

import {
  comparisons,
  hypothesisTag,
  memberName,
  metricOf,
  partRuns,
  runState,
  sharedEdges,
  tagText,
} from "../execution-model";
import { ConfigsFigure, FlowFigure } from "../figures";
import { configScores, figureOf, flowSteps } from "../figures-model";
import { HypothesisGroup } from "../hypothesis-group";
import { IntervalPlot, type IntervalRow } from "../interval-plot";
import { LOG_MS, Reveal, useArrival } from "../live";
import { alike } from "../plan-words";
import { resultKey } from "../scene-model";
import { Chip, Panel } from "../step-parts";
import { LeakChecks } from "./leak-checks";
import { RunRows } from "./run-rows";
import type { StepProps } from "./step-props";
import { Zone } from "./zone";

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

  const plans = leads.map((lead) => {
    const id = lead.member.design_id;
    return {
      ...lead,
      tag: hypothesisTag(id, members, contents),
      result: resultKey(devRuns.find(({ member }) => member.design_id === id)?.run, lead.design),
      flow: figureOf(contents, id, "flow") || undefined,
      configs: figureOf(contents, id, "configs") || undefined,
    };
  });
  // hypotheses put to the same test have the same scores, and usually the same rows: each is drawn once
  const scored = alike(plans, ({ result, rows }) => result && `${result}|${JSON.stringify(rows)}`);
  const flows = alike(
    plans.filter(({ flow }) => flow && flowSteps(flow, "development").length > 1),
    ({ flow }) => JSON.stringify(flow && flowSteps(flow, "development")),
  );

  return (
    <div className="@container flex min-w-0 flex-col gap-9 pt-2">
      <Zone
        icon={FlaskConical}
        tone="sky"
        title="The test"
        note="Turn by turn, every model is scored on rows it did not learn from."
      >
        <RunRows {...props} part="development" arrival={arrival} />
      </Zone>

      <Reveal play={arrival.play} after={LOG_MS} className="flex flex-col gap-9 empty:hidden">
        <Zone
          icon={ChartScatter}
          tone="teal"
          title="What the scores suggest"
          note="A lead, not proof: these rows were also used to build the models."
        >
          {scored.map((group) => {
            const { member, design, rows, configs } = group[0];
            if (!rows.length && !configs) return null;
            const tags = tagText(group.map(({ tag }) => tag));
            return (
              <HypothesisGroup
                key={member.design_id}
                tag={scored.length > 1 ? tags : null}
                title={design?.question ?? memberName(member, members, contents)}
              >
                {configs && design && configScores(configs, design, "development").length > 0 && (
                  <Panel
                    title="Every model side by side"
                    aside={scored.length === 1 && tags && <Chip tone="muted">{tags}</Chip>}
                  >
                    <ConfigsFigure figure={configs} design={design} part="development" />
                  </Panel>
                )}
                {rows.length > 0 && (
                  <Panel title="The difference between them" aside={<Chip tone="amber">Lead, not proof</Chip>}>
                    <IntervalPlot
                      rows={rows}
                      margin={design?.rule.smallest_difference}
                      edge={edges.get(design?.metric ?? "")}
                      unit={design ? metricOf(design.metric).short : "the measure"}
                      higherIsBetter={design?.rule.higher_is_better}
                    />
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      {rows.some((r) => r.low !== null) && "Dot: the difference. Bar: the range it may really be in. "}A
                      difference above zero means the first model has the higher value.
                    </p>
                  </Panel>
                )}
              </HypothesisGroup>
            );
          })}
        </Zone>

        <Zone
          icon={ShieldCheck}
          tone="violet"
          title="Is the test fair?"
          note="Checked by the platform, not by an AI: no answer may leak into the models."
        >
          <LeakChecks state={state} contents={contents} part="development" />
        </Zone>

        <Zone icon={Rows3} tone="muted" title="The rows" note="Which rows were used, and which were left out.">
          {flows.map((group) => {
            const { member, design, flow } = group[0];
            return (
              flow && (
                <Panel
                  key={member.design_id}
                  title="From the data to the analysis"
                  aside={flows.length > 1 && <Chip tone="muted">{tagText(group.map(({ tag }) => tag))}</Chip>}
                >
                  <FlowFigure figure={flow} design={design} part="development" />
                </Panel>
              )
            );
          })}
        </Zone>
      </Reveal>
    </div>
  );
}
