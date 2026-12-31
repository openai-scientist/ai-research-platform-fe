import type { StudyRecordItem } from "@/lib/api/services/fetch-design";
import type {
  ExecutionContents,
  ExecutionDesign,
  ExecutionPhases,
  ExecutionRun,
  ExecutionState,
  Part,
  PhaseKey,
  Reading,
  SandboxRun,
} from "@/lib/api/services/fetch-execution";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";
import { waitingLabel } from "@/lib/runs/waiting-label";

import type { StudioStep } from "../../workspaces/_components/studio-steps";
import { isOpen, raised } from "./reviewer-model";
import { undecidedRounds } from "./round-two";

/* What the Execution screens derive from the server's answers: nothing here is kept on the client. */

/** A person reads no ids: the text of a record or a reviewer, without them. */
export function plain(text: string): string {
  return (
    text
      .replace(/\b(hypothesis|question)-[0-9a-f]{8,}\b/g, "the $1")
      .replace(/\s*\(?\b(?:id )?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b\)?/g, "")
      .replace(/\b[0-9a-f]{32,}\b/g, "")
      .replace(/\b(critic|data|seal):?-?[0-9a-f]{10,}(:\d+)?\b/g, "")
      // what is left of a list of ids
      .replace(/ ?\([\s,;]*\)/g, "")
      .replace(/\b([a-z]+(?:_[a-z]+)+)\b/g, (word) => (word in MODEL_NAMES ? MODEL_NAMES[word].toLowerCase() : word))
      .replace(/ {2,}/g, " ")
      .trim()
  );
}

/** What a warning about the rows kept aside says; the backend gives a text or an object that holds one. */
export function warningText(warning: unknown): string {
  if (typeof warning === "string") return plain(warning);
  const said = warning as { message?: string; text?: string; why?: string };
  return plain(said.message ?? said.text ?? said.why ?? "");
}

const MODEL_NAMES: Record<string, string> = {
  linear_regression: "Linear regression",
  logistic_regression: "Logistic regression",
  random_forest: "Random forest",
  gradient_boosting: "Gradient boosting",
  mean_baseline: "Mean baseline",
  constant: "A constant guess",
};

export function modelName(code: string): string {
  return MODEL_NAMES[code] ?? code.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}

const METRICS: Record<string, { short: string; meaning: string }> = {
  rmse: { short: "RMSE", meaning: "the typical error of a prediction; lower is better" },
  mae: { short: "MAE", meaning: "the average error of a prediction; lower is better" },
  r2: { short: "R²", meaning: "the share of the variation explained; higher is better" },
  auc: { short: "AUC", meaning: "how well the two outcomes are told apart; higher is better" },
  accuracy: { short: "Accuracy", meaning: "the share of predictions that are right; higher is better" },
  brier: { short: "Brier score", meaning: "the error of the predicted chances; lower is better" },
  mean_difference: { short: "Mean difference", meaning: "how much the average outcome differs" },
  risk_difference: { short: "Risk difference", meaning: "how much the share of rows with the outcome differs" },
};

/** The same measures when they stand for one more of an amount ("The change in … with each extra hour"). */
const CHANGES: Record<string, { short: string; meaning: string }> = {
  mean_difference: { short: "Average change", meaning: "how much the average outcome moves with each step" },
  risk_difference: {
    short: "Change in the share",
    meaning: "how much the share of rows with the outcome moves with each step",
  },
};

/** `of`: what the number is of, in the plan's words; it tells a change with an amount from two groups apart. */
export function metricOf(code: string, of?: string | null): { short: string; meaning: string } {
  if (of && /^the change in\b/i.test(of) && CHANGES[code]) return CHANGES[code];
  return METRICS[code] ?? { short: code.replaceAll("_", " "), meaning: "the measure the plan locked" };
}

export function signed(value: number, digits = 2): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(digits)}`;
}

/* ---- names a person reads ------------------------------------------------------------------------------------ */

type Config = ExecutionDesign["configs"][number];

const listed = (words: readonly string[]) =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

const isColumnSet = (config: Config) => Boolean(config.arm?.startsWith("features:") && config.columns?.length);

/** The largest set of columns this one adds to: what it is meant to be compared with. */
export const builtOn = (config: Config, all: readonly Config[]): Config | undefined =>
  isColumnSet(config)
    ? all
        .filter((c) => isColumnSet(c) && (c.columns ?? []).length < (config.columns ?? []).length)
        .filter((c) => c.columns?.every((column) => config.columns?.includes(column)))
        .sort((a, b) => (b.columns?.length ?? 0) - (a.columns?.length ?? 0))[0]
    : undefined;

/** A set of columns by what it adds: "With study_hours", or the smallest set "attendance and pretest only". */
export function configName(config: Config, all: readonly Config[] = []): string {
  if (config.model.startsWith("registered:")) return "The estimate";
  if (!isColumnSet(config)) return config.arm_label ?? modelName(config.model);
  const columns = config.columns ?? [];
  const before = builtOn(config, all);
  if (!before) return `${listed(columns)} only`;
  return `With ${listed(columns.filter((column) => !before.columns?.includes(column)))}`;
}

/** A name inside a sentence: column names keep their own capitals. */
export function inSentence(name: string): string {
  if (name.startsWith("With ")) return `w${name.slice(1)}`;
  return name.endsWith(" only") ? name : name.toLowerCase();
}

/** A line the platform wrote for itself ("… with features:known … in rmse"), without its internal keys. */
export function itemText(text: string, designs: readonly (ExecutionDesign | undefined)[]): string {
  const named = (id: string) => {
    for (const design of designs) {
      const config = design?.configs.find((c) => c.arm === `features:${id}`);
      if (config) return inSentence(configName(config, design?.configs));
    }
    return `the ${id.replaceAll("_", " ")} columns`;
  };
  return plain(
    text
      .replace(/\bwith features:(\w+)/g, (_, id: string) => {
        const name = named(id);
        return name.startsWith("with ") ? name : `with ${name}`;
      })
      .replace(/\bfeatures:(\w+)/g, (_, id: string) => named(id))
      .replace(/\b(rmse|mae|r2|auc|brier)\b/g, (code) => metricOf(code).short)
      .replace(/\bsealed rows\b/g, "rows kept aside"),
  );
}

/** What a figure of the standard shows, with the words the screens use. */
export const figureText = (text: string) =>
  plain(text)
    .replace(/\bsealed part\b/g, "rows kept aside")
    .replace(/\bsealed rows\b/g, "rows kept aside")
    .replace(/\btest fold(s?)\b/g, "test split$1")
    .replace(/\bEach configuration\b/g, "Each model")
    .replace(/\beach configuration\b/g, "each model")
    .replace(/\bprimary metric\b/g, "main measure");

/** "95% interval" only when the reading says at which level it was read. */
export const intervalName = (alpha: number | undefined) =>
  alpha === undefined ? "interval" : `${Math.round((1 - alpha) * 100)}% interval`;

/* ---- ready to start ------------------------------------------------------------------------------------------ */

/** The accepted links to Execution that no running or completed run works on (calls.md 2.1). */
export function readyLinks(
  links: readonly WorkspaceLinkRecord[],
  runs: readonly ExecutionRun[],
  workspaceId: string,
): WorkspaceLinkRecord[] {
  const taken = runs.filter((run) => run.status === "running" || run.status === "completed");
  return links.filter((link) => {
    if (link.status !== "accepted" || link.target?.workspace_id !== workspaceId) return false;
    // a Run takes the last family of its link
    const item = link.items?.at(-1);
    return !taken.some(
      (run) =>
        run.lineage?.link?.id === link.id ||
        run.inputs?.some((i) => i.object_id === item?.object_id && i.version === item?.version),
    );
  });
}

export interface HandedMember {
  member: string;
  title: string;
  kind: string;
  lock_hash: string;
  primary?: boolean;
}

/** The designs a link handed on, as its preview names them. */
export function handedMembers(link: WorkspaceLinkRecord | undefined): HandedMember[] {
  const item = link?.items?.at(-1) as { preview?: { members?: HandedMember[] } } | undefined;
  return item?.preview?.members ?? [];
}

export function keptAsideRows(link: WorkspaceLinkRecord | undefined): number | null {
  const item = link?.items?.at(-1) as { preview?: { sealed?: { rows?: number } | null } } | undefined;
  return item?.preview?.sealed?.rows ?? null;
}

/** The title of a run on a handed family: its main design's. */
export function familyTitle(members: readonly HandedMember[]): string {
  return (members.find((m) => m.primary !== false) ?? members[0])?.title ?? "Execution";
}

/* ---- the sandbox runs ---------------------------------------------------------------------------------------- */

export type RunState = "running" | "done" | "failed" | "interrupted" | "waiting";

export function runState(run: SandboxRun | undefined): RunState {
  if (!run) return "waiting";
  if (run.status !== "done") return run.status;
  return run.failure ? "failed" : "done";
}

export function failureText(run: SandboxRun): string {
  const failure = run.failure as { message?: string; error?: string } | string | null | undefined;
  if (typeof failure === "string") return plain(failure);
  const said = failure?.message ?? failure?.error;
  if (said) return plain(said);
  if (run.status === "interrupted") return "The run was interrupted before it finished, for example by a restart.";
  return "The run failed without a message.";
}

/** Each design that runs on `part`, with its run when there is one. */
export function partRuns(state: ExecutionState, part: Part) {
  const family = state.family;
  if (!family) return [];
  return family.members
    .filter((m) => family.parts[m.design_id]?.includes(part))
    .map((m) => ({ member: m, run: state.runs.find((r) => r.design === m.design_id && r.part === part && !r.fork) }));
}

export const developmentDone = (state: ExecutionState) => {
  const runs = partRuns(state, "development");
  return runs.length > 0 && runs.every(({ run }) => runState(run) === "done" && run?.check?.status === "passed");
};

export const anyRunning = (state: ExecutionState | undefined) =>
  Boolean(state?.runs.some((run) => run.status === "running"));

/** Whether a retry has something to start: a run that failed or stopped, or one that never started. */
export function needsRetry(state: ExecutionState, part: Part): boolean {
  if (part === "sealed" && !state.seal) return false;
  if (anyRunning(state)) return false;
  return partRuns(state, part).some(({ run }) => runState(run) !== "done");
}

/** Nothing of `part` was started yet: there is no run that failed. */
export const neverStarted = (state: ExecutionState, part: Part) => partRuns(state, part).every(({ run }) => !run);

/** The points of the independent reviewer nobody took up: the person weighs them. */
export const openPoints = (state: ExecutionState) => raised(state.reviews).filter(isOpen);

/** Said beside the package while the reviewer's points are open; empty when there are none. */
export function openPointsText(state: ExecutionState): string {
  const n = openPoints(state).length;
  if (!n) return "";
  return `The reviewer raised ${n === 1 ? "1 point" : `${n} points`} nobody has answered.`;
}

/** "it" or "them", for the points `openPointsText` counts. */
export const openPointsThem = (state: ExecutionState) => (openPoints(state).length === 1 ? "it" : "them");

export const missingConclusions = (state: ExecutionState) =>
  state.family?.members.filter((m) => !state.conclusions[m.member]) ?? [];

/* ---- stopping with the rows kept aside closed ---------------------------------------------------------------- */

/** The person may conclude now: the development runs are in and the rows kept aside are still closed. */
export const mayStopEarly = (state: ExecutionState) =>
  !state.reading && !state.seal && Boolean(state.family?.confirms.length) && developmentDone(state);

export const missingInitial = (state: ExecutionState) =>
  state.family?.members.filter((m) => !state.initial[m.member]) ?? [];

/** Whether a first conclusion was written, before any reading of the results. */
export const concludedEarly = (state: ExecutionState) => mayStopEarly(state) && Object.keys(state.initial).length > 0;

/** Every hypothesis has its first conclusion: the run can be packaged without opening the rows. */
export const stoppedEarly = (state: ExecutionState) => concludedEarly(state) && !missingInitial(state).length;

/** The hypotheses a package would leave without a conclusion. */
export const openConclusions = (state: ExecutionState) => (stoppedEarly(state) ? [] : missingConclusions(state));

/* ---- the rows kept aside ------------------------------------------------------------------------------------- */

export interface KeptAside {
  rows: number;
  /** The plan tests something on them. */
  planned: boolean;
  /** This run opened them. */
  opened: boolean;
  /** Someone had seen them before this run did: nothing on them is new confirmation. */
  openedBefore: boolean;
}

export function keptAside(state: ExecutionState): KeptAside {
  const sealed = state.family?.data.sealed;
  return {
    rows: sealed?.rows ?? 0,
    planned: Boolean(state.family?.confirms.length),
    opened: Boolean(state.seal),
    openedBefore: state.seal ? state.seal.opened_before : Boolean(sealed?.spent),
  };
}

export function keptAsideText({ rows, planned, opened, openedBefore }: KeptAside): string {
  const kept = `${rows.toLocaleString("en-US")} rows kept aside`;
  if (opened)
    return `${kept} were opened in the Confirm step.${openedBefore ? " They had been opened before, so the result is not new confirmation." : ""}`;
  if (planned)
    return openedBefore
      ? `${kept} were opened before. The Confirm step still tests the locked comparisons on them, but that is not new confirmation.`
      : `${kept} stay unread until you open them, once, in the Confirm step. A result on them counts as a test of the comparisons locked in the plan.`;
  return openedBefore
    ? `${kept} were opened before, in earlier work. This plan has no Confirm step for them, so its results stay a lead.`
    : `${kept} stay unread: this plan tests nothing on them, so its results stay a lead.`;
}

export function confirmCopy({ planned, openedBefore }: KeptAside): { note: string; purpose: string } {
  if (!planned) return { note: "Not part of this plan", purpose: "The locked plan tests nothing on rows kept aside." };
  if (openedBefore)
    return {
      note: "Rows opened before",
      purpose: "The locked comparisons are run on rows that were opened before. This is not new confirmation.",
    };
  return { note: STEP_COPY.confirm.note, purpose: STEP_COPY.confirm.purpose };
}

/** Whether the independent reviewer is reading now: a turn of the critic that started and has not ended. */
export function reviewerReading(records: readonly StudyRecordItem[], now = Date.now()): boolean {
  const open = new Map<unknown, number>();
  for (const r of records) {
    if (r.kind === "turn.started" && r.payload.role === "critic") open.set(r.payload.turn_id, Date.parse(r.created_at));
    if (r.kind === "turn.finished") open.delete(r.payload.turn_id);
  }
  // one older than this never ended: the server that ran it is gone
  return [...open.values()].some((started) => now - started < 15 * 60_000);
}

/* ---- the steps ----------------------------------------------------------------------------------------------- */

export const STEP_COPY: Record<PhaseKey, { label: string; stage: string; note: string; purpose: string }> = {
  receive: {
    label: "Receive the plan",
    stage: "Prepare",
    note: "The locked plan",
    purpose: "The plan as it was approved and locked. Nothing here can be changed.",
  },
  run: {
    label: "Run",
    stage: "Test",
    note: "Development rows",
    purpose: "The locked code runs on the development rows. What it finds is a lead, not proof.",
  },
  confirm: {
    label: "Confirm",
    stage: "Test",
    note: "Rows kept aside, once",
    purpose: "Rows nobody has looked at are opened once, to test the comparisons locked in the plan.",
  },
  read: {
    label: "Read the results",
    stage: "Conclude",
    note: "Findings and conclusion",
    purpose: "What was found, how sure it is, and what is concluded from it.",
  },
  package: {
    label: "Package",
    stage: "Conclude",
    note: "Files to hand off",
    purpose: "Everything needed to check or repeat this work, in one download.",
  },
};

export type Now = {
  tone: "yours" | "working" | "waiting" | "done";
  title: string;
  detail: string;
  step: PhaseKey;
  /** The package is made and up to date: only finishing the run is left. */
  ready?: true;
};

/** Said under a conclusion nobody rewrote. */
export const KEPT_DRAFT = "The assistant's draft, accepted without changes.";

export function isDraft(
  state: ExecutionState,
  member: string,
  saved: { text: string; from_draft?: boolean } | undefined,
): boolean {
  if (!saved) return false;
  // before it was recorded, the same words tell
  return saved.from_draft ?? state.drafts?.[member]?.text?.trim() === saved.text.trim();
}

/** One name for where an open run stands, the same on every screen that lists it. `mine`: the reader started it. */
export function openRunState(
  now: Now,
  mine = true,
  starter?: string | null,
): { label: string; yours: boolean; ready: boolean } {
  if (now.ready) return { label: "Ready to finish", yours: true, ready: true };
  if (now.tone === "yours") return { label: waitingLabel(mine, starter), yours: true, ready: false };
  return { label: "Running", yours: false, ready: false };
}

export interface Situation {
  state: ExecutionState;
  phases: ExecutionPhases | undefined;
  /** The run is finished: nothing more can be done. */
  finished: boolean;
  /** The statuses of the assistant's sessions. */
  sessions: readonly string[];
  /** The package is being assembled from this screen. */
  assembling?: boolean;
  /** The independent reviewer is reading the work now. */
  reviewing?: boolean;
  /** A conclusion or an approval came after the package was assembled. */
  changed?: boolean;
}

/** What is happening, or whose turn it is (calls.md section 5). */
export function whatNow({ state, phases, finished, sessions, assembling, reviewing, changed }: Situation): Now {
  const current = phases?.current ?? "receive";
  const say = (tone: Now["tone"], title: string, detail: string, step: PhaseKey = current): Now => ({
    tone,
    title,
    detail,
    step,
  });
  if (!state.family) return say("waiting", "Nothing to run", "No design was handed to this run.", "receive");
  if (finished) return say("done", "This run is finished", "It can be read, not changed.", "package");
  const running = state.runs.filter((run) => run.status === "running");
  if (running.length) {
    const sealed = running.some((run) => run.part === "sealed");
    return say(
      "working",
      sealed ? "Testing on the rows kept aside" : "Running on the development rows",
      "The locked code is running. This screen updates by itself.",
      sealed ? "confirm" : "run",
    );
  }
  if (assembling)
    return say(
      "working",
      "Assembling the package",
      "A reviewer reads the conclusions first. About a minute.",
      "package",
    );
  // before the conclusions are written the reviewer reads the drafts, and the person can go on
  if (reviewing && (state.reading || stoppedEarly(state)) && !openConclusions(state).length)
    return say(
      "working",
      "A reviewer is reading the work",
      "Packaging waits for it. This screen updates by itself.",
      "package",
    );
  if (sessions.includes("waiting_approval"))
    return say("yours", "The assistant waits for you", "Open Ask the assistant to approve or reject its proposal.");
  // the decision is on screen already, whatever the assistant still writes about the development rows
  const opening =
    !stoppedEarly(state) &&
    !state.reading &&
    !state.seal &&
    state.family.confirms.length > 0 &&
    developmentDone(state) &&
    !needsRetry(state, "development");
  if (opening)
    return say(
      "yours",
      "Your turn: confirm",
      keptAside(state).openedBefore
        ? "Open the rows kept aside and say why. They were opened before: this is not new confirmation."
        : "Open the rows kept aside, once, and say why. Or conclude without them.",
      "confirm",
    );
  // the conclusion is asked for on screen too, while the assistant still writes its draft
  const drafting = sessions.includes("running");
  if (drafting && state.reading && !needsRetry(state, "sealed") && missingConclusions(state).length)
    return say(
      "yours",
      "You can conclude, or wait",
      "The assistant is still checking the results and drafts a conclusion for you. You can also write your own now.",
      "read",
    );
  if (drafting)
    return say("working", "The assistant is working", "It reads the results and writes to you when it is done.");
  if (needsRetry(state, "development") && neverStarted(state, "development"))
    return say("working", "Starting the run", "It begins in a few seconds. If it does not, start it in Run.", "run");
  if (needsRetry(state, "development")) return say("yours", "A run did not finish", "See why, then retry it.", "run");
  if (needsRetry(state, "sealed"))
    return say("yours", "A confirmation run did not finish", "See why, then retry it.", "confirm");
  if (stoppedEarly(state)) {
    if (!state.package)
      return say(
        "yours",
        "Your turn: package",
        "You concluded with the rows kept aside closed. The package will say that nothing is confirmed.",
        "package",
      );
    if (state.package.stale.length || changed)
      return say("yours", "The package is out of date", "Assemble a new version.", "package");
    return {
      ...say(
        "yours",
        "The package is ready",
        "It holds a first answer, not confirmed. Finish the run, or open the rows kept aside to test it.",
        "package",
      ),
      ready: true,
    };
  }
  if (!state.reading) return say("waiting", "Waiting for the results", "The platform reads them once every run is in.");
  if (missingConclusions(state).length)
    return say("yours", "Your turn: conclude", "Write what the results mean for each hypothesis.", "read");
  // a second round is a choice, never a step to pass: it is only pointed to
  const round = undecidedRounds(state).length > 0;
  const points = openPointsText(state);
  if (!state.package)
    return say(
      "yours",
      "Your turn: package",
      [
        "Assemble the files of this run.",
        points && `${points} Weigh ${openPointsThem(state)} in Read the results first.`,
        round && "A second round is suggested in Read the results: decide on it first if you want one.",
      ]
        .filter(Boolean)
        .join(" "),
      "package",
    );
  if (state.package.stale.length || changed)
    return say("yours", "The package is out of date", "Assemble a new version.", "package");
  return {
    ...say(
      "yours",
      "The package is ready",
      [
        "Download it.",
        points && `${points} Weigh ${openPointsThem(state)} in Read the results before you finish.`,
        round
          ? "A second round is suggested in Read the results: decide before you finish the run."
          : "Finish the run when nothing more is needed.",
      ]
        .filter(Boolean)
        .join(" "),
      "package",
    ),
    ready: true,
  };
}

/** The same moment for someone who only watches: the decision is another person's. */
export const waitsFor = (name: string, now: Now): Now => ({
  ...now,
  tone: "waiting",
  title: `Waiting for ${name}`,
  detail: WAITS[now.step],
});

const WAITS: Record<PhaseKey, string> = {
  receive: "The run goes on once they answer.",
  run: "A test did not finish: they decide whether to retry it.",
  confirm: "They decide whether to open the rows kept aside.",
  read: "They write what the results mean for each hypothesis.",
  package: "They assemble the files of this run and finish it.",
};

export function executionSteps({
  phases,
  now,
  aside,
  early = false,
}: {
  phases: ExecutionPhases;
  now: Now;
  aside?: KeptAside;
  /** Concluded with the rows kept aside closed: the last two steps are open before the server reaches them. */
  early?: boolean;
}): StudioStep<PhaseKey>[] {
  const at = phases.phases.findIndex((p) => p.key === phases.current);
  return phases.phases.map((phase, index) => {
    const copy = STEP_COPY[phase.key];
    // a step already done stays done: a ready package is not a task left open
    const yours = now.tone === "yours" && now.step === phase.key && phase.state !== "done";
    let status: StudioStep["status"] = "not_started";
    if (phase.state === "not_applicable") status = "not_applicable";
    else if (yours) status = "needs_you";
    else if (now.tone === "working" && now.step === phase.key) status = "in_progress";
    else if (phase.state === "done") status = "done";
    else if (phase.state === "in_progress") status = "in_progress";
    const ahead = early && (phase.key === "read" || phase.key === "package");
    if (early && phase.key === "read") status = "done";
    if (early && phase.key === "confirm" && !yours) status = "not_started";
    let note = phase.key === "confirm" && aside ? confirmCopy(aside).note : copy.note;
    if (early && phase.key === "confirm") note = "Rows still closed";
    return {
      key: phase.key,
      stage: copy.stage,
      label: copy.label,
      note,
      status,
      disabled: phase.state === "not_started" && index > at && !yours && !ahead,
    };
  });
}

/* ---- the results --------------------------------------------------------------------------------------------- */

export interface Comparison {
  id: string;
  design: ExecutionDesign | undefined;
  member: string;
  /** The first of the two models, or what the one estimate is of. */
  compared: string;
  /** Empty for one estimate: it stands against zero, not against another model. */
  reference: string;
  metric: string;
  /** The unit the outcome is measured in ("ms"), when the data's dictionary names one. */
  unit: string | null;
  margin: number | null;
  /** Null for one estimate: it is higher or lower, neither is better. */
  higherIsBetter: boolean | null;
  confirmation: Reading | undefined;
  lead: Reading | undefined;
}

/** A dictionary's unit as it reads behind a number, or null when it says nothing sure ("currency unspecified"). */
export function unitWord(unit: string | null | undefined): string | null {
  const said = unit?.split(/[,;(]/)[0].trim() ?? "";
  if (
    !said ||
    said.length > 24 ||
    /unspecified|unknown|unclear|unitless|dimensionless|^(none|n\/a|-)$/i.test(unit ?? "")
  )
    return null;
  // a difference between two percentages is counted in points
  return /^(percent|percentage|%|pct)$/i.test(said) ? "percentage points" : said;
}

/** A number with its unit: "1 millisecond", "2 milliseconds". */
export const amount = (value: number | string, unit: string | null | undefined): string =>
  [value, Number(value) === 1 ? unit?.replace(/(second|minute|hour|day|week|month|year|point)s$/, "$1") : unit]
    .filter(Boolean)
    .join(" ");

/** One entry per comparison of the plan, with what was read on each part. */
export function comparisons(state: ExecutionState, contents: ExecutionContents | undefined): Comparison[] {
  const found = new Map<string, Comparison>();
  const units = new Map(contents?.data?.dictionary?.map((entry) => [entry.column, entry.unit]));
  // before the results are read, a first conclusion holds what the development rows said
  const readings = state.reading?.readings ?? Object.values(state.initial).flatMap((c) => c.readings);
  for (const reading of readings) {
    const [compared = "", reference = ""] = (reading.key.split("/").at(-1) ?? "").split("-");
    const design = contents?.designs.find((d) => d.design === reading.design);
    const id = `${reading.design}/${[compared, reference].filter(Boolean).join("-")}`;
    const name = (config: string) => {
      const c = design?.configs.find((x) => x.id === config);
      return c ? configName(c, design?.configs) : config;
    };
    const entry = found.get(id) ?? {
      id,
      design,
      member: reading.member,
      compared: reference ? name(compared) : reading.item,
      reference: reference && name(reference),
      metric: design?.metric ?? "",
      unit: unitWord(units.get(design?.estimand?.outcome ?? contents?.data?.outcome ?? "")),
      margin: design?.rule.smallest_difference ?? null,
      higherIsBetter: reference ? (design?.rule.higher_is_better ?? false) : null,
      confirmation: undefined,
      lead: undefined,
    };
    if (reading.part === "sealed") entry.confirmation = reading;
    else entry.lead = reading;
    found.set(id, entry);
  }
  return [...found.values()];
}

/** What each metric measures, as the end of "its ... is about 1 higher", and whether it is in the outcome's own unit. */
const MEASURED: Record<string, { what: string; inUnit?: true }> = {
  rmse: { what: "typical error", inUnit: true },
  mae: { what: "average error", inUnit: true },
  r2: { what: "share of variation explained" },
  auc: { what: "ability to tell the two outcomes apart" },
  accuracy: { what: "share of right predictions" },
  brier: { what: "error in its predicted chances" },
};

/** The measures of one estimate that are in the outcome's own unit. */
const inOutcomeUnit = (metric: string) => metric === "mean_difference";

/** Who against whom, or what the one estimate is of. */
export const comparisonName = (c: Pick<Comparison, "compared" | "reference">) =>
  c.reference ? `${c.compared} against ${inSentence(c.reference)}` : c.compared;

/** What one estimate says: it stands against zero, and against the size that matters. */
function estimateVerdict(c: Comparison, reading: Reading): string {
  const d = reading.decision;
  // "A minus B" is a difference; "The change in ..." says so itself
  const what = c.compared.includes(" minus ") ? `The difference (${c.compared})` : c.compared;
  if (!d || d.estimate === null) return `${what}: ${plain(d?.text ?? "no conclusion")}.`;
  const unit = inOutcomeUnit(c.metric) ? c.unit : null;
  const at = [signed(d.estimate, Math.abs(d.estimate) < 0.1 ? 3 : 2), unit].filter(Boolean).join(" ");
  const margin = c.margin ? amount(c.margin, unit) : null;
  const beyond = d.interval && c.margin && Math.min(...d.interval.map(Math.abs)) > c.margin;
  switch (d.conclusion) {
    case "better_meaningful":
      return `${what} is about ${at}${margin ? `, clearly more than the ${margin} that matters` : ""}.`;
    case "better_size_unclear":
      return `${what} is about ${at}: clearly above zero${margin ? `, but perhaps less than the ${margin} that matters` : ""}.`;
    case "worse":
      return `${what} is about ${at}: clearly below zero${beyond ? `, by more than the ${margin} that matters` : ""}.`;
    case "equivalent":
      return `${what} is about ${at}, too small to matter${margin ? ` (within ${margin} of zero)` : ""}.`;
    case "inconclusive":
      return `No clear answer: ${what.charAt(0).toLowerCase()}${what.slice(1)} is about ${at}, too uncertain to say whether it is above or below zero.`;
    default:
      return `${what}: ${plain(d.text)}.`;
  }
}

/**
 * What was found, with its size, in words a newcomer reads. Which side won comes from the backend's
 * decision; the estimate only says how far apart the two are.
 */
export function verdict(c: Comparison, reading: Reading): string {
  const d = reading.decision;
  if (!d) return reading.why_no_conclusion ? plain(reading.why_no_conclusion) : "No conclusion could be drawn.";
  if (!c.reference) return estimateVerdict(c, reading);
  const known = MEASURED[c.metric];
  const what = known?.what ?? (c.metric ? metricOf(c.metric).short : "result");
  const verb = known ? "predicts" : "does";
  const reference = inSentence(c.reference);
  const inUnit = (value: number | string) => amount(value, known?.inUnit ? c.unit : null);
  const measured = (value: number) => {
    const size = Math.abs(value);
    return inUnit(Number(size.toFixed(size < 0.1 ? 3 : 2)));
  };
  const size = d.estimate === null ? null : measured(d.estimate);
  const margin = c.margin ? inUnit(c.margin) : null;
  // on a measure where lower is better, the winner's is the lower one
  const gap = (won: boolean) =>
    size === null ? "" : `: its ${what} is about ${size} ${won === c.higherIsBetter ? "higher" : "lower"}`;
  const found = `${c.compared} ${verb}`;
  switch (d.conclusion) {
    case "better_meaningful":
      return `${found} better than ${reference}${gap(true)}${c.margin ? `, beyond the margin of ${margin} that matters` : ""}.`;
    case "better_size_unclear": {
      const unsure = c.margin
        ? `, but it is not clear that the difference reaches the margin of ${margin}.`
        : ". The plan sets no smallest difference that matters, so this does not say whether the gain is big enough to matter.";
      return `${found} better than ${reference}${gap(true)}${unsure}`;
    }
    case "worse":
      return `${found} worse than ${reference}${gap(false)}.`;
    case "equivalent": {
      const within = c.margin ? ` (within the margin of ${margin})` : "";
      return `${c.compared} and ${reference} ${known ? "predict" : "do"} about the same: the difference in ${what} is too small to matter${within}.`;
    }
    case "inconclusive": {
      const seen = size === null ? "" : ` The difference seen is about ${size}, too uncertain to rely on.`;
      return `No clear answer: the data cannot tell whether ${inSentence(c.compared)} ${verb} better or worse than ${reference}.${seen}`;
    }
    default:
      return `${c.compared} against ${reference}: ${plain(d.text)}.`;
  }
}

/** The score of the two models a comparison is of, with how often the first did better when the rows were split. */
export function scoresOf(c: Comparison, reading: Reading, state: Pick<ExecutionState, "runs">) {
  const [compared, reference] = c.id.split("/").at(-1)?.split("-") ?? [];
  const run = state.runs.find((r) => r.design === reading.design && r.part === reading.part && !r.fork && r.result);
  const arm = (config: string | undefined) =>
    run?.result?.arms.find((a) => a.config === config && a.metric === c.metric);
  const [a, b] = [arm(compared), arm(reference)];
  if (!a || !b) return null;
  const pairs =
    a.by_fold?.length === b.by_fold?.length ? (a.by_fold ?? []).map((v, i) => [v, b.by_fold?.[i] ?? v]) : [];
  const won = pairs.filter(([x, y]) => (c.higherIsBetter ? x > y : x < y)).length;
  return { compared: a.value, reference: b.value, turns: pairs.length, won };
}

/** What a comparison found: a line to read first, then its numbers. */
export function finding(
  c: Comparison,
  reading: Reading,
  state: Pick<ExecutionState, "runs">,
): { head: string; detail: string | null } {
  const conclusion = reading.decision?.conclusion;
  const known = MEASURED[c.metric];
  if (!c.reference) return { head: verdict(c, reading), detail: null };
  const scores = scoresOf(c, reading, state);
  if (conclusion === "inconclusive" || conclusion === "equivalent") {
    const [head, ...rest] = verdict(c, reading).split(": ");
    const detail = rest.join(": ");
    return { head: detail ? `${head}.` : head, detail: detail ? `${detail[0].toUpperCase()}${detail.slice(1)}` : null };
  }
  const side = conclusion?.startsWith("better") ? "better" : conclusion === "worse" ? "worse" : null;
  if (!side || !known || !scores) return { head: verdict(c, reading), detail: null };
  const round = (value: number) => value.toFixed(Math.abs(value) < 1 ? 3 : 2);
  const unit = known.inUnit && c.unit ? ` ${c.unit}` : "";
  const won = scores.won === scores.turns ? `all ${scores.turns}` : `${scores.won || "none"} of the ${scores.turns}`;
  const turns = scores.turns > 1 ? ` It did better in ${won} turns.` : "";
  return {
    head: `${c.compared} predicts ${side} than ${inSentence(c.reference)}.`,
    detail: `Its ${known.what} is ${round(scores.compared)}${unit}, against ${round(scores.reference)}${unit}.${turns}`,
  };
}

/** The one test of the plan is an estimate, not models set against each other. */
export const isEstimate = (design: Pick<ExecutionDesign, "configs"> | undefined) =>
  Boolean(design?.configs.length) && Boolean(design?.configs.every((c) => c.model.startsWith("registered:")));

/** A difference in words: which way it goes, without a sign to read. */
export function differenceText(value: number, metric: string): string {
  const size = Math.abs(value).toFixed(Math.abs(value) < 0.1 ? 3 : 2);
  return Number(size) === 0 ? "No difference" : `${metricOf(metric).short} ${size} ${value < 0 ? "lower" : "higher"}`;
}

/** How large a result is, as the list of numbers says it: one estimate keeps its sign, two models are told apart. */
export const sizeText = (c: Pick<Comparison, "reference" | "metric" | "unit">, value: number): string =>
  c.reference
    ? differenceText(value, c.metric)
    : amount(signed(value, Math.abs(value) < 0.1 ? 3 : 2), inOutcomeUnit(c.metric) ? c.unit : null);

/** The interval of a result, read as its size is. */
export const rangeText = (c: Pick<Comparison, "reference">, interval: readonly [number, number]): string => {
  if (c.reference) return intervalText(interval);
  const digits = Math.max(...interval.map(Math.abs)) < 0.1 ? 3 : 2;
  return interval.map((value) => signed(value, digits)).join(" to ");
};

/** An interval read the same way: a side is named only when it holds both. */
export function intervalText([low, high]: readonly [number, number]): string {
  const said = (value: number) => Math.abs(value).toFixed(Math.max(Math.abs(low), Math.abs(high)) < 0.1 ? 3 : 2);
  if (low < 0 && high > 0) return `${said(low)} lower to ${said(high)} higher`;
  return high <= 0 ? `${said(high)} to ${said(low)}` : `${said(low)} to ${said(high)}`;
}

/* ---- titles -------------------------------------------------------------------------------------------------- */

/** Where the backend cuts a design's title, mid-word or not. */
const TITLE_CUT = 120;

/** At most `max` characters, ending on a whole word. */
export function shortText(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max + 1);
  const end = head.lastIndexOf(" ");
  return `${head.slice(0, end > 0 ? end : max).replace(/[\s,;:.]+$/, "")}…`;
}

/** A design's title as it was meant: the full text it was cut from when at hand, else its whole words. */
export function wholeTitle(title: string, full?: string | null): string {
  const said = title.trim();
  // some titles were stored with the cut already marked
  const start = said.replace(/(…|\.{3})$/, "").trimEnd();
  if (full && full.length > start.length && full.startsWith(start)) return full;
  if (title.length < TITLE_CUT || full === said || /[.?!]$/.test(said)) return said;
  return shortText(said, said.length - 1);
}

type Member = NonNullable<ExecutionState["family"]>["members"][number];

export const questionOfDesign = (member: Member, contents: ExecutionContents | undefined) =>
  contents?.designs.find((d) => d.design === member.design_id)?.question;

export const memberTitle = (member: Member, contents: ExecutionContents | undefined) =>
  wholeTitle(member.title, questionOfDesign(member, contents));

/** "Hypothesis 1": the label the hypothesis stage gave, else its place in the family. */
export function memberLabel(member: Member, members: readonly Member[], contents: ExecutionContents | undefined) {
  const question = questionOfDesign(member, contents);
  const at = contents?.question?.hypotheses?.findIndex((h) => h.statement === question) ?? -1;
  if (member.kind !== "hypothesis") return "Design";
  if (at >= 0) return `Hypothesis ${at + 1}`;
  return members.length > 1 ? `Hypothesis ${members.indexOf(member) + 1}` : "Hypothesis";
}

/** A run's name where the whole sentence is already on the left: its label and the first words. */
export const memberName = (member: Member, members: readonly Member[], contents: ExecutionContents | undefined) =>
  `${memberLabel(member, members, contents)} · ${shortText(memberTitle(member, contents), 60)}`;

/** The tag of a member's hypothesis ("H1"); none when the run has only one. */
export function hypothesisTag(
  design: string,
  members: readonly Member[],
  contents: ExecutionContents | undefined,
): string | null {
  const at = members.findIndex((m) => m.design_id === design);
  if (members.length < 2 || at < 0) return null;
  const question = questionOfDesign(members[at], contents);
  const given = contents?.question?.hypotheses?.findIndex((h) => h.statement === question) ?? -1;
  return `H${(given >= 0 ? given : at) + 1}`;
}

/** "H1", "H1 and H2", "H1, H2 and H3"; empty when nothing is labelled. */
export function tagText(tags: readonly (string | null)[]): string {
  const said = tags.filter((t): t is string => Boolean(t));
  return said.length < 2 ? (said[0] ?? "") : `${said.slice(0, -1).join(", ")} and ${said.at(-1)}`;
}

export interface HypothesisGroup<T> {
  /** Null with one hypothesis: nothing is labelled. */
  tag: string | null;
  title: string;
  items: T[];
}

/** What was read, under the hypothesis it belongs to. */
export function byHypothesis<T>(
  items: readonly T[],
  designOf: (item: T) => string,
  members: readonly Member[],
  contents: ExecutionContents | undefined,
): HypothesisGroup<T>[] {
  if (members.length < 2) return items.length ? [{ tag: null, title: "", items: [...items] }] : [];
  return members
    .map((member) => ({
      tag: hypothesisTag(member.design_id, members, contents),
      // the hypothesis itself: a design's title often only repeats its tag
      title: questionOfDesign(member, contents) ?? memberTitle(member, contents),
      items: items.filter((item) => designOf(item) === member.design_id),
    }))
    .filter((group) => group.items.length)
    .sort((a, b) => String(a.tag).localeCompare(String(b.tag), "en", { numeric: true }));
}

/* ---- plots --------------------------------------------------------------------------------------------------- */

/** One axis for every plot of a metric: half its width, wide enough for all of them and their margins. */
export function sharedEdges(
  plots: readonly { metric: string; margin?: number | null; values: readonly (number | null | undefined)[] }[],
): Map<string, number> {
  const edges = new Map<string, number>();
  for (const { metric, margin, values } of plots) {
    const widest = Math.max(margin ?? 0, ...values.map((v) => Math.abs(v ?? 0)));
    edges.set(metric, Math.max(edges.get(metric) ?? 0, widest * 1.15));
  }
  return edges;
}

export function fileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
