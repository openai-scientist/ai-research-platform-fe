import type { ExecutionContents, ExecutionDesign, Part, SandboxRun } from "@/lib/api/services/fetch-execution";

import { amount, configName, metricOf, unitWord } from "./execution-model";

/* What the picture of a test shows: its rows, its models, and what the sandbox has got to. */

const number = (n: number) => n.toLocaleString("en-US");

export const STAGES = [
  { key: "rows", label: "Read the rows" },
  { key: "train", label: "Train the models" },
  { key: "score", label: "Score them" },
  { key: "compare", label: "Compare" },
] as const;

export type StageKey = (typeof STAGES)[number]["key"];

/** In how many parts each model is tested on the development rows; 1 when the plan names no split. */
export function partsOf(design: ExecutionDesign | undefined): number {
  const v = design?.validation;
  if (!v) return 1;
  if (v.scheme.startsWith("rolling_origin")) return Math.max(1, v.origins ?? 1);
  return Math.max(1, (v.folds ?? 1) * Math.max(1, v.repeats ?? 1));
}

/** The plan cuts the rows once: then a part of the rows and a round of testing are the same thing. */
export const cutOnce = (design: ExecutionDesign | undefined) =>
  !design?.validation?.scheme.startsWith("rolling_origin") && !((design?.validation?.repeats ?? 1) > 1);

export interface SceneModel {
  id: string;
  name: string;
  /** What it is given to predict from. */
  reads: string;
  baseline: boolean;
}

const GUESSES = new Set(["constant", "mean_baseline"]);

export const sceneModels = (design: ExecutionDesign | undefined): SceneModel[] =>
  (design?.configs ?? []).map((c) => {
    const inputs = c.columns?.length ? c.columns : (design?.features ?? []);
    let reads = `Uses ${inputs.length} inputs`;
    if (GUESSES.has(c.model)) reads = "Always gives the same answer";
    else if (inputs.length <= 3) reads = `Uses ${inputs.join(", ")}`;
    return { id: c.id, name: configName(c, design?.configs), reads, baseline: c.role === "baseline" };
  });

export interface Score {
  value: number;
  /** One per part, in the order of the parts; empty when it was scored once. */
  byPart: number[];
}

/** The locked measure of every model of a finished run. */
export function scoresOf(run: SandboxRun | undefined, design: ExecutionDesign | undefined): Map<string, Score> {
  const known = new Set(design?.configs.map((c) => c.id));
  return new Map(
    (run?.result?.arms ?? [])
      .filter((a) => a.metric === design?.metric && known.has(a.config))
      .map((a) => [a.config, { value: a.value, byPart: (a.by_fold?.length ?? 0) > 1 ? (a.by_fold ?? []) : [] }]),
  );
}

/** The unit of a score, for the measures that are in the outcome's own. */
export function scoreUnit(design: ExecutionDesign | undefined, contents: ExecutionContents | undefined): string | null {
  if (!design || !["rmse", "mae"].includes(design.metric)) return null;
  const outcome = design.estimand?.outcome ?? contents?.data?.outcome;
  return unitWord(contents?.data?.dictionary?.find((entry) => entry.column === outcome)?.unit);
}

/** The one question the numbers answer, short enough for the end of a path. */
export function questionOf(design: ExecutionDesign, unit: string | null): string {
  const metric = metricOf(design.metric).short;
  const word = design.rule.higher_is_better ? "higher" : "lower";
  const margin = design.rule.smallest_difference;
  return margin ? `Is the ${metric} ${word} by ${amount(margin, unit)} or more?` : `Which has the ${word} ${metric}?`;
}

/* ---- the rows as dots ------------------------------------------------------------------------------------------- */

const PER_DOT = [1, 2, 3, 4, 5, 10, 20, 25, 50, 100, 200, 500];
const MOST_DOTS = 130;

/** How many rows one dot stands for, so that a cloud stays a cloud. */
export function rowsPerDot(rows: number): number {
  const known = PER_DOT.find((n) => rows / n <= MOST_DOTS);
  if (known) return known;
  const power = 10 ** Math.floor(Math.log10(rows / MOST_DOTS));
  return ([1, 2, 5, 10].find((m) => rows / (m * power) <= MOST_DOTS) ?? 10) * power;
}

export interface Dot {
  x: number;
  y: number;
  /** The part of the rows it belongs to: scattered, as the real parts are. */
  part: number;
}

/** Dots packed in a round cloud about (0, 0); the same count always gives the same cloud. */
export function cloud(count: number, spacing: number, parts = 1): Dot[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = i * 2.39996;
    const away = spacing * Math.sqrt(i + 0.5);
    return {
      x: Number((Math.cos(angle) * away).toFixed(2)),
      y: Number((Math.sin(angle) * away).toFixed(2)),
      part: ((i * 7919 + 104729) % 1009) % parts,
    };
  });
}

/** Places for labels that would sit on each other: moved apart, in order, within the figure. */
export function apart(places: readonly number[], gap: number, most: number): number[] {
  const order = places.map((_, i) => i).sort((a, b) => places[a] - places[b]);
  const out = [...places];
  order.forEach((at, i) => {
    if (i) out[at] = Math.max(out[at], out[order[i - 1]] + gap);
  });
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const ceiling = i === order.length - 1 ? most : out[order[i + 1]] - gap;
    out[order[i]] = Math.min(out[order[i]], ceiling);
  }
  return out;
}

const bestOf = (scores: Map<string, Score>, higher: boolean) =>
  [...scores].reduce<[string, Score] | null>(
    (best, one) => (!best || (higher ? one[1].value > best[1].value : one[1].value < best[1].value) ? one : best),
    null,
  );

/** The model with the best score, when one stands alone. */
export function bestModel(scores: Map<string, Score>, higher: boolean): string | null {
  const best = bestOf(scores, higher);
  if (!best || [...scores.values()].filter((s) => s.value === best[1].value).length > 1) return null;
  return best[0];
}

/** What the scores show side by side. Which difference counts is for the locked rules to say, not for this. */
export function scoresReading(run: SandboxRun | undefined, design: ExecutionDesign | undefined, unseen: boolean) {
  const scores = scoresOf(run, design);
  if (!design || scores.size < 2) return "";
  const higher = design.rule.higher_is_better;
  const best = bestModel(scores, higher);
  const models = sceneModels(design);
  const metric = metricOf(design.metric).short;
  const where = unseen ? "On rows nobody had looked at, " : "";
  const said = (text: string) => (where ? where + text : text);
  if (!best) return said("the models score the same.").replace(/^t/, "T");
  const name = models.find((m) => m.id === best)?.name ?? best;
  const word = higher ? "highest" : "lowest";
  const base = models.find((m) => m.baseline && scores.has(m.id));
  const value = (id: string) => scores.get(id)?.value.toFixed(2);
  if (!base) return said(`“${name}” has the ${word} ${metric}: ${value(best)}.`);
  if (base.id === best) return said(`no model beat “${name}”, at ${metric} ${value(best)}.`).replace(/^n/, "N");
  return said(`“${name}” has the ${word} ${metric}: ${value(best)}, against ${value(base.id)} for “${base.name}”.`);
}

/* ---- a run at work --------------------------------------------------------------------------------------------- */

export interface Moment {
  stage: StageKey;
  /** What happens now, for someone who has never seen a test run. */
  text: string;
}

interface Told {
  design: ExecutionDesign | undefined;
  part: Part;
  kept: number;
}

function trainingText({ design, part, kept }: Told): string {
  if (!design?.configs.length) return "The locked code works out its numbers from the rows.";
  if (part === "sealed")
    return `Each model learns from all the development rows, then predicts the ${number(kept)} rows it has never seen.`;
  const parts = design.validation?.folds ?? 0;
  if (cutOnce(design) && parts > 1)
    return `Each model learns from ${parts - 1} parts and predicts the one it has not seen, until every part had its turn.`;
  return "Each model learns from some of the rows and predicts others it has not seen, again and again.";
}

const scoringText = ({ design }: Told) =>
  design?.estimand?.outcome && design.configs.length
    ? `The predictions are compared with the real ${design.estimand.outcome}.`
    : "The numbers are scored by a separate program.";

/** Where a run at work has got to, as the server says it. */
export function momentOf(stage: string | null | undefined, told: Told): Moment {
  switch (stage) {
    case "rows":
      return { stage: "train", text: "The rows are read. A closed sandbox is being opened for the models." };
    case "sandbox":
      return { stage: "train", text: "The sandbox is open: no internet, only the locked code and these rows." };
    case "harness":
      return { stage: "train", text: trainingText(told) };
    case "scorer":
      return { stage: "score", text: scoringText(told) };
    default:
      return { stage: "rows", text: "The rows of the locked data are being read." };
  }
}

/* ---- a result written out again ---------------------------------------------------------------------------------- */

const READING = 3;
const TRAINING = 6;
const COMPARING = 4;

/** How many strokes the replay of a result takes: the rows, the training, one a score, and the comparison. */
export const strokes = (cells: number) => READING + TRAINING + cells + COMPARING;

/** The moment of a replay after `shown` strokes, and how many scores it has given by then. */
export function replayed(shown: number, cells: number, told: Told): Moment & { cells: number } {
  if (shown < READING) return { stage: "rows", text: "The rows of the locked data are read.", cells: 0 };
  if (shown < READING + TRAINING) return { stage: "train", text: trainingText(told), cells: 0 };
  const given = shown - READING - TRAINING;
  if (given < cells) return { stage: "score", text: scoringText(told), cells: given };
  return { stage: "compare", text: "The scores of the models are compared.", cells };
}
