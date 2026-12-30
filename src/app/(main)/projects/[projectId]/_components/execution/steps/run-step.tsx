"use client";

import { ChartScatter, FlaskConical, Rows3, ShieldCheck } from "lucide-react";

import {
  comparisonName,
  comparisons,
  hypothesisTag,
  isEstimate,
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
import { Reveal, useArrival } from "../live";
import { alike } from "../plan-words";
import { resultKey } from "../scene-model";
import { Chip, Panel } from "../step-parts";
import { Ask, forTag } from "./ask";
import { Blueprint, ChecksGhost, DifferenceGhost, ModelsGhost, RowsGhost } from "./blueprint";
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
              label: comparisonName(c),
              estimate: d.estimate,
              low: d.interval?.[0] ?? null,
              high: d.interval?.[1] ?? null,
              faint: true,
            },
          ];
        })
      : (run?.result?.items ?? []).map((item) => ({
          label:
            item.compared && item.reference ? `${name(item.compared)} against ${name(item.reference)}` : item.label,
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

  // the charts are drawn on the server, a moment after the scores: their place is held until they are here
  const testing = props.work?.task === "test";
  const underWay = testing || props.work?.task === "rules";
  const plan = plans[0]?.design;
  const estimate = plans.length > 0 && plans.every(({ design }) => isEstimate(design));
  const noScores = underWay && !scored.some(([{ configs, rows }]) => configs && rows.length);
  const noChecks = testing && !devRuns.some(({ run }) => runState(run) === "done");
  const noRows = underWay && !flows.length;

  return (
    <div className="@container flex min-w-0 flex-col gap-9 pt-2">
      <Zone
        icon={FlaskConical}
        tone="sky"
        title="The test"
        note={
          estimate
            ? "One number, worked out from the rows by the locked method."
            : "Turn by turn, every model is scored on rows it did not learn from."
        }
      >
        <RunRows {...props} part="development" arrival={arrival} />
      </Zone>

      <Reveal play={arrival.play} className="flex flex-col gap-9 empty:hidden">
        <Zone
          icon={ChartScatter}
          tone="teal"
          title={estimate ? "What the rows suggest" : "What the scores suggest"}
          note={
            estimate
              ? "A lead, not proof: these rows were looked at before the test."
              : "A lead, not proof: these rows were also used to build the models."
          }
        >
          {noScores && (
            <>
              {!estimate && (
                <Blueprint title="Every model side by side">
                  <ModelsGhost design={plan} />
                </Blueprint>
              )}
              <Blueprint title={estimate ? "The estimate" : "The difference between them"}>
                <DifferenceGhost count={(plan?.configs.length ?? 3) > 2 ? 3 : 1} />
              </Blueprint>
            </>
          )}
          {(noScores ? [] : scored).map((group) => {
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
                    aside={
                      <>
                        <Ask
                          about="Every model side by side"
                          question={`Explain the chart "Every model side by side"${forTag(tags)}: how do I read it, which model does best, and is the gap large? It shows the average score of each model over the test splits of the development rows, from its lowest split to its highest.`}
                        />
                        {scored.length === 1 && tags && <Chip tone="muted">{tags}</Chip>}
                      </>
                    }
                  >
                    <ConfigsFigure figure={configs} design={design} part="development" />
                  </Panel>
                )}
                {rows.length > 0 && (
                  <Panel
                    title={isEstimate(design) ? "The estimate" : "The difference between them"}
                    aside={
                      <>
                        <Ask
                          about={isEstimate(design) ? "The estimate" : "The difference between them"}
                          question={`Explain the chart "${isEstimate(design) ? "The estimate" : "The difference between them"}"${forTag(tags)} on the development rows: how do I read the dot and the bar, and why is it a lead and not proof? It shows: ${rows.map((r) => r.label).join("; ")}.`}
                        />
                        <Chip tone="amber">Lead, not proof</Chip>
                      </>
                    }
                  >
                    <IntervalPlot
                      rows={rows}
                      margin={design?.rule.smallest_difference}
                      edge={edges.get(design?.metric ?? "")}
                      unit={design ? metricOf(design.metric, design.estimand?.contrast).short : "the measure"}
                      higherIsBetter={isEstimate(design) ? undefined : design?.rule.higher_is_better}
                    />
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      {rows.some((r) => r.low !== null) &&
                        `Dot: the ${isEstimate(design) ? "estimate" : "difference"}. Bar: the range it may really be in. `}
                      {isEstimate(design)
                        ? "At zero there would be no relation."
                        : "A difference above zero means the first model has the higher value."}
                    </p>
                  </Panel>
                )}
              </HypothesisGroup>
            );
          })}
        </Zone>

        <Zone icon={ShieldCheck} tone="violet" title="Is the test fair?" note="Checked by the platform, not by an AI.">
          {noChecks ? (
            <Blueprint title="Checks on the test">
              <ChecksGhost />
            </Blueprint>
          ) : (
            <LeakChecks state={state} contents={contents} part="development" />
          )}
        </Zone>

        <Zone icon={Rows3} tone="muted" title="The rows" note="Which rows were used, and which were left out.">
          {noRows && (
            <Blueprint title="From the data to the analysis">
              <RowsGhost />
            </Blueprint>
          )}
          {flows.map((group) => {
            const { member, design, flow } = group[0];
            return (
              flow && (
                <Panel
                  key={member.design_id}
                  title="From the data to the analysis"
                  aside={
                    <>
                      <Ask
                        about="From the data to the analysis"
                        question={`Which rows were used${forTag(tagText(group.map(({ tag }) => tag)))}, which were left out and why, and could leaving them out change the result?`}
                      />
                      {flows.length > 1 && <Chip tone="muted">{tagText(group.map(({ tag }) => tag))}</Chip>}
                    </>
                  }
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
