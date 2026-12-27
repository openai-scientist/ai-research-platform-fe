"use client";

import type { ReactNode } from "react";

import type { ExecutionFigure } from "@/lib/api/services/fetch-execution";

import { distinct, listed } from "../answers-model";
import { ResultFigure } from "../curves";
import { byHypothesis, type Comparison, figureText } from "../execution-model";
import { FitFigure, FoldsFigure, OtherAnalysesFigure } from "../figures";
import { figureOf, foldRows, otherAnalyses, undrawnFigures } from "../figures-model";
import { HypothesisGroup } from "../hypothesis-group";
import { Panel } from "../step-parts";
import { Ask, forTag } from "./ask";
import type { StepProps } from "./step-props";

type Contents = StepProps["contents"];

interface Chart {
  key: string;
  title: string;
  /** What is drawn, for a question about it: the assistant reads the numbers, not the page. */
  shows: string;
  drawing: ReactNode;
}

/** The charts behind the comparisons of one design: how steady they are, where the models miss, and what else says so. */
function chartsOf(designId: string, contents: Contents, checked: boolean, order: readonly string[]): Chart[] {
  const design = contents?.designs.find((d) => d.design === designId);
  const folds = figureOf(contents, designId, "folds");
  const fit = figureOf(contents, designId, "residuals");
  const others = checked ? figureOf(contents, designId, "robustness") : undefined;
  const more = (figure: ExecutionFigure) => ({
    key: figure.id,
    title: figureText(figure.title),
    shows: figureText(figure.shows),
    drawing: <ResultFigure figure={figure} design={design} />,
  });
  return [
    ...(folds
      ? [
          {
            key: "folds",
            title: "Is the result steady?",
            shows: [
              "Each dot is the difference between two models on one test split of the development rows.",
              ...foldRows(folds, design, order).map((r) => `${r.label}: ${r.reading}`),
            ].join(" "),
            drawing: <FoldsFigure figure={folds} design={design} order={order} />,
          },
        ]
      : []),
    ...(fit
      ? [
          {
            key: "fit",
            title: "Predicted against observed",
            shows: "Each dot groups rows with similar predictions, against the average that was observed for them.",
            drawing: <FitFigure figure={fit} design={design} />,
          },
        ]
      : []),
    ...(others && otherAnalyses(others, design).length
      ? [
          {
            key: "others",
            title: "Does it hold when one choice of the plan changes?",
            shows: "The main comparison, and the same comparison again with one choice of the plan changed.",
            drawing: <OtherAnalysesFigure figure={others} design={design} />,
          },
        ]
      : []),
    ...undrawnFigures(contents, designId).map(more),
  ];
}

/** Every chart of the result, open. */
export function ChartsPanel({
  state,
  contents,
  read,
}: Pick<StepProps, "state" | "contents"> & { read: readonly Comparison[] }) {
  const designOf = (c: Comparison) => c.id.split("/")[0];
  // two designs with the very same numbers have the very same charts
  const drawn = new Set(distinct(read).map(({ c }) => designOf(c)));
  const checked = new Set((state.reading?.forks ?? []).filter((f) => f.holds !== null).map((f) => f.design));
  const groups = byHypothesis(read, designOf, state.family?.members ?? [], contents)
    .map((group) => {
      const id = designOf(group.items[0]);
      const order = listed(group.items, state.answers).map(({ c }) => c.id.split("/").at(-1) ?? "");
      return { ...group, charts: drawn.has(id) ? chartsOf(id, contents, checked.has(id), order) : [] };
    })
    .filter((group) => group.charts.length);
  if (!groups.length) return null;
  return groups.map((group) => (
    <HypothesisGroup key={group.tag ?? "all"} tag={groups.length > 1 ? group.tag : null} title={group.title}>
      {group.charts.map(({ key, title, shows, drawing }) => (
        <Panel
          key={key}
          title={title}
          aside={
            <Ask
              about={title}
              question={`Explain the chart "${title}"${forTag(groups.length > 1 ? group.tag : null)}: how do I read it, what does it say here, and does it make the answer stronger or weaker? What it shows: ${shows}`}
            />
          }
          bodyClassName="@container"
        >
          {drawing}
        </Panel>
      ))}
    </HypothesisGroup>
  ));
}
