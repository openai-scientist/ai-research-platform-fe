import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import type { ClosingNumber, RunClosing } from "@/lib/api/services/stage-runs";
import { STAGE_NAME } from "@/lib/projects/stage-name";

import { metricOf } from "../../_components/execution/execution-model";
import { say } from "../../report/_components/report-model";

/** How the closing page names each stage. */
const STAGES: Array<{ kind: WorkspaceKind; said: string; leftOut: RegExp }> = [
  { kind: "data", said: "Dataset", leftOut: /^no version of the data was read/ },
  { kind: "question", said: "Question", leftOut: /^no question was settled/ },
  { kind: "design", said: "Design", leftOut: /^no test was planned/ },
  { kind: "execution", said: "Execution", leftOut: /^no planned test was run/ },
];

export interface ClosingStage {
  kind: WorkspaceKind;
  label: string;
  /** Handed on: a later stage took it up although some of its steps are not marked as finished. */
  state: "done" | "handed_on" | "unfinished" | "not_reached" | "later";
  /** The steps that were not finished. */
  steps: string[];
}

export interface ClosingView {
  tone: "tested" | "first" | "none";
  /** What the answer is worth, in a few words. */
  standing: string;
  why: string | null;
  /** The whole answer as the backend words it. */
  full: string;
  /** What the planned test says of each hypothesis. */
  verdicts: Array<{ claim: string; says: string }>;
  /** `claim` is the hypothesis an estimate is of, where the page says it. */
  numbers: Array<ClosingNumber & { label: string; claim: string | null }>;
  stages: ClosingStage[];
  /** What else was left open, each with the stage it is of. */
  open: string[];
  couldChange: string[];
}

const sentence = (text: string) => say(text.replace(/^The check \w+ found /, "")).replace(/([^.!?])$/, "$1.");

/** "Question: ..." as the screens say it: "Hypothesis: ...". */
function renamed(raw: string): string {
  const text = raw.replace(/\bagent:[a-z_]+/g, "an extra check");
  const stage = STAGES.find((s) => text.startsWith(`${s.said}: `));
  if (!stage) return sentence(text);
  return `${STAGE_NAME[stage.kind]}: ${sentence(text.slice(stage.said.length + 2))}`;
}

function standing(closing: RunClosing): Pick<ClosingView, "tone" | "standing"> {
  if (!closing.answered) return { tone: "none", standing: "Not answered yet" };
  if (closing.numbers.length === 0 && closing.answer.startsWith("What earlier studies say"))
    return { tone: "first", standing: "Said by earlier studies, not tested here" };
  if (closing.level === "confirmation") return { tone: "tested", standing: "Tested on rows nobody had seen" };
  if (closing.numbers.length > 0 && closing.numbers.every((n) => n.source.stage === "question"))
    return { tone: "first", standing: "A first look, not a test yet" };
  if (closing.level === "exploration" || closing.answer.includes("not confirmed"))
    return { tone: "first", standing: "A first answer, not confirmed" };
  return { tone: "tested", standing: "Answered by the planned test" };
}

/** The measure in words, numbered when several estimates of the answer are of the same one. */
function labelOf(number: ClosingNumber, all: readonly ClosingNumber[]): string {
  const name = number.what ? metricOf(number.what).short : "Estimate";
  const same = all.filter((other) => other.what === number.what);
  return same.length > 1 && number.source.stage === "execution"
    ? `${name}, comparison ${same.indexOf(number) + 1} of ${same.length}`
    : name;
}

/** What the closing page shows, sorted for a reader: the answer, how far each stage got, and the rest. */
export function closingView(closing: RunClosing, kind: WorkspaceKind): ClosingView {
  const claims = [...closing.answer.matchAll(/The claim, still to be tested: "(.+?)" On the rows already seen/g)].map(
    (match) => match[1],
  );
  const paired = claims.length === closing.numbers.length;

  const stages = STAGES.map(({ kind }): ClosingStage => ({ kind, label: STAGE_NAME[kind], state: "done", steps: [] }));
  const open: string[] = [];
  for (const text of closing.not_done) {
    const at = STAGES.findIndex((s) => text.startsWith(`${s.said}: `));
    const rest = at < 0 ? text : text.slice(STAGES[at].said.length + 2);
    const step = /^(.{1,60}) was not finished$/.exec(rest)?.[1];
    if (at >= 0 && STAGES[at].leftOut.test(rest)) stages[at].state = "not_reached";
    else if (at >= 0 && step) {
      stages[at].state = "unfinished";
      stages[at].steps.push(step);
    } else open.push(renamed(text));
  }

  // a finished run did its part: what comes after it is not missing, its page only does not read it
  const finished = closing.run.status === "completed";
  const own = STAGES.findIndex((stage) => stage.kind === kind);
  for (const stage of stages.slice(own + 1)) if (finished && stage.state === "not_reached") stage.state = "later";
  const last = stages.findLastIndex((stage) => stage.state !== "not_reached" && stage.state !== "later");
  const reached = finished ? own + 1 : last;
  for (const stage of stages.slice(0, reached)) {
    if (stage.state !== "unfinished") continue;
    stage.state = "handed_on";
    open.push(`${stage.label}: Handed on with steps not marked as finished (${stage.steps.join(", ")}).`);
    stage.steps = [];
  }

  let why = closing.why_not_answered ? sentence(closing.why_not_answered) : null;
  if (why && stages.some((stage) => stage.state === "later")) why = "This run did its part. The test comes after it.";

  return {
    ...standing(closing),
    verdicts: [...closing.answer.matchAll(/"([^"]+)": ([^"]+?\.)(?= The estimate is | "|$)/g)]
      .filter(() => !paired || claims.length === 0)
      .map(([, claim, says]) => ({ claim, says })),
    full: sentence(closing.answer),
    why,
    numbers: closing.numbers.map((number, index) => ({
      ...number,
      label: labelOf(number, closing.numbers),
      claim: paired ? claims[index] : null,
    })),
    stages,
    open: [...new Set(open)],
    couldChange: [...new Set(closing.could_change_it.map(renamed))],
  };
}
