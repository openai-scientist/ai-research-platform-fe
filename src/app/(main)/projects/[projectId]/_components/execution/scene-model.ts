import type { ExecutionContents, ExecutionDesign, Part, SandboxRun } from "@/lib/api/services/fetch-execution";

import { amount, builtOn, configName, metricOf, unitWord } from "./execution-model";
import { testKey } from "./plan-words";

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

/** Two finished runs with the same key ran the same test and got the same scores. */
export function resultKey(run: SandboxRun | undefined, design: ExecutionDesign | undefined): string | undefined {
  const scores = scoresOf(run, design);
  return run?.status === "done" && scores.size ? JSON.stringify([testKey(design), [...scores]]) : undefined;
}

/** The unit of a score, for the measures that are in the outcome's own. */
export function scoreUnit(design: ExecutionDesign | undefined, contents: ExecutionContents | undefined): string | null {
  if (!design || !["rmse", "mae"].includes(design.metric)) return null;
  const outcome = design.estimand?.outcome ?? contents?.data?.outcome;
  return unitWord(contents?.data?.dictionary?.find((entry) => entry.column === outcome)?.unit);
}

/** The one question the numbers answer. */
export function questionOf(design: ExecutionDesign, unit: string | null): string {
  const metric = metricOf(design.metric).short;
  const word = design.rule.higher_is_better ? "higher" : "lower";
  const margin = design.rule.smallest_difference;
  return margin ? `Is the ${metric} ${word} by more than ${amount(margin, unit)}?` : `Which has the ${word} ${metric}?`;
}

/* ---- the turns of the test ---------------------------------------------------------------------------------------- */

/** More turns than this are not drawn one by one. */
const MOST_TURNS = 10;
const FEW_TURNS = 5;

export interface Turns {
  /** `parts`: every part of the rows is the test once. `forward`: the test is always what comes next in time. */
  way: "parts" | "forward";
  /** The turns drawn, and the parts the rows are drawn in. */
  drawn: number;
  parts: number;
  /** How many times the whole is done, the rows cut differently each time. */
  repeats: number;
  all: number;
  /** Fewer turns are drawn than the plan has. */
  cut: boolean;
  /** Each turn drawn is one turn of the plan, so its scores can stand beside it. */
  each: boolean;
}

/** The turns in which the plan tests the models on the development rows; null when it names no split. */
export function turnsOf(design: ExecutionDesign | undefined): Turns | null {
  const all = partsOf(design);
  if (all < 2) return null;
  const forward = Boolean(design?.validation?.scheme.startsWith("rolling_origin"));
  const repeats = forward ? 1 : Math.max(1, design?.validation?.repeats ?? 1);
  const planned = all / repeats;
  if (planned < 2) return null;
  const cut = planned > MOST_TURNS;
  const drawn = cut ? FEW_TURNS : planned;
  return {
    way: forward ? "forward" : "parts",
    drawn,
    parts: forward ? drawn + 1 : drawn,
    repeats,
    all,
    cut,
    each: !cut && repeats === 1,
  };
}

/** The model that did best in one turn, when one stands alone. */
export function bestAt(scores: Map<string, Score> | undefined, turn: number, higher: boolean): string | null {
  const values = [...(scores ?? [])].flatMap(([id, s]) =>
    s.byPart[turn] === undefined ? [] : [{ id, value: s.byPart[turn] }],
  );
  if (values.length < 2) return null;
  const top = (higher ? Math.max : Math.min)(...values.map((v) => v.value));
  const first = values.filter((v) => v.value === top);
  return first.length === 1 ? first[0].id : null;
}

/** In how many turns the model with the best score was also the best of the turn. */
export function turnsWon(design: ExecutionDesign, scores: Map<string, Score>): string | null {
  const higher = design.rule.higher_is_better;
  const best = bestModel(scores, higher);
  const rounds = Math.min(...[...scores.values()].map((s) => s.byPart.length));
  if (!best || scores.size < 2 || rounds < 2) return null;
  const name = sceneModels(design).find((m) => m.id === best)?.name ?? best;
  const won = Array.from({ length: rounds }, (_, t) => bestAt(scores, t, higher)).filter((id) => id === best).length;
  return won === rounds
    ? `“${name}” was best in all ${rounds} turns.`
    : `“${name}” was best in ${won} of the ${rounds} turns.`;
}

/** What a difference has to reach to count, as the plan fixed it. */
export function targetText(design: ExecutionDesign, unit: string | null): string {
  const margin = design.rule.smallest_difference;
  return margin
    ? `Fixed before any result: a difference counts only when it is more than ${amount(margin, unit)}, with the uncertainty included.`
    : "The plan names no smallest difference that matters.";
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
  // a set of columns is set against the one it adds to, as the answer does; other models against the baseline
  const config = design.configs.find((c) => c.id === best);
  const before = config && builtOn(config, design.configs)?.id;
  const base =
    models.find((m) => m.id === before && scores.has(m.id)) ?? models.find((m) => m.baseline && scores.has(m.id));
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
