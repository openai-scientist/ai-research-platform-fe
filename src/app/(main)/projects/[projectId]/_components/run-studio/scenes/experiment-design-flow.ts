import type { PipelineEnvelope } from "@/lib/run-stream/pipeline-adapter";

/* How the Experiment Design stage actually ran, read from its events. The engine works in four phases: code builds a
   complete first design for every hypothesis (the prelude), the agent improves it with tools and asks the researcher
   where only they can decide, an independent reviewer reads it before the lock question, and the lock seals it and
   hands it to Execution. Nothing here is inferred beyond grouping: every entry is one recorded event. */

type Rec = Record<string, unknown>;

const rec = (value: unknown): Rec | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : null;
const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

export type DesignPhaseKey = "draft" | "improve" | "review-plan" | "lock-handoff";

/** A step of code before the agent starts, with how long it took. */
export type DraftStep = { name: string; words: string; ms: number | null; seq: number };

export type ToolEntry = {
  kind: "tool";
  seq: number;
  at: string;
  tool: string;
  words: string;
  hypotheses: string[];
  detail: string | null;
  ok: boolean;
  /** Why a check refused the step. */
  why: string | null;
  /** The agent did it and left it for the researcher to look at (it was not asked first). */
  forReview: boolean;
};

export type ReadEntry = { kind: "read"; seq: number; at: string; count: number; what: string[] };

export type AskEntry = {
  kind: "ask";
  seq: number;
  at: string;
  gateId: string;
  header: string;
  action: string | null;
  question: string;
  answeredAt: string | null;
  answer: string | null;
  note: string | null;
  /** How many times the same question was put before this one. */
  repeat: number;
};

export type PauseEntry = { kind: "pause"; seq: number; at: string; text: string };

export type FlowEntry = ToolEntry | ReadEntry | AskEntry | PauseEntry;

export type RehearsalPart = { part: string; done: number | null; total: number | null };

export type RehearsalRound = {
  seq: number;
  at: string;
  tool: string;
  finished: boolean;
  hypotheses: { id: string; parts: RehearsalPart[] }[];
};

export type ReviewRound = {
  seq: number;
  at: string;
  round: number;
  complete: boolean;
  findings: number;
  blocking: number;
  ms: number | null;
};

/** The first design code drafted for one hypothesis, as the stage streamed it before the agent started. */
export type FirstDesign = { family: string; covariates: string[]; rows: string };

/** One record the reviewer read: the part of the plan and the hypotheses it covers. */
export type ReviewerRead = { part: string; hypotheses: string[] };

/** One pass of a reviewer over the plan, from its first action to the review round that closed it. */
export type ReviewerPass = {
  agent: string;
  started: string;
  lastAt: string;
  turns: number;
  modelMs: number;
  reads: ReviewerRead[];
  /** The review round that closed the pass; null while the reviewer still works. */
  round: ReviewRound | null;
};

export type DesignFlow = {
  started: string | null;
  draft: {
    steps: DraftStep[];
    ended: string | null;
    checks: { key: string; state: string }[];
    first: Record<string, FirstDesign>;
  };
  improve: { entries: FlowEntry[]; rounds: RehearsalRound[]; started: string | null; ended: string | null };
  review: ReviewRound[];
  /** The newest action of the independent reviewer: it works before it reports a round. */
  reviewerSeq: number | null;
  /** Each pass of a reviewer over the plan, oldest first. */
  reviewers: ReviewerPass[];
  lock: { asks: AskEntry[]; lockedAt: string | null; handoffAt: string | null; files: string[] };
};

/** Code steps of the prelude, in the order the engine runs them. */
const DRAFT_WORDS: Record<string, string> = {
  stage_start: "Opened the stage",
  prelude_inputs: "Read the accepted hypotheses and the dataset",
  prelude_bank_design: "Looked up study designs that fit the question",
  prelude_exposure_copies: "Prepared the columns each hypothesis changes",
  prelude_covariates: "Listed the columns that could be adjusted for",
  prelude_collinearity: "Checked which columns carry the same information",
  workbench_family: "The model picked a method for each hypothesis",
  prelude_workbench: "Built a complete first plan and ran it on a stand-in copy of the data",
  contract: "Checked what the plan still needs before a lock",
};

/** The tools the agent uses, said as what it did. */
const TOOL_WORDS: Record<string, string> = {
  set_margin: "Set the smallest effect that matters",
  set_adjustment: "Chose what the test adjusts for",
  try_adjustment: "Tried another set of adjustment columns",
  set_forks: "Planned the extra analyses run beside the main test",
  set_fork: "Changed an extra analysis run beside the main test",
  set_negative_control: "Looked for a column the exposure should not change",
  add_rival: "Added a rival explanation to test against",
  record_prior_knowledge: "Recorded what you had already seen of the data",
  record_student_forecasts: "Recorded your forecast of each result",
  run_diagnosis: "Rehearsed every test on simulated data",
  measure_power: "Measured how likely each test is to find the effect",
  change_family: "Changed the method of a test",
  set_population: "Changed which rows are compared",
  set_comparison: "Changed whom is compared with whom",
  ask_comparison: "Asked you whom to compare",
  confirm_timing: "Recorded when each column was measured",
  set_aside: "Set a hypothesis aside",
  keep_design: "Kept the current design",
  choose_design: "Chose between two designs",
  derive_variable: "Derived a new column",
  set_external_validation: "Paired the columns with a validation source",
  ask_researcher: "Asked you a question",
  answer_request: "Built in one of your edits",
  lock_plan: "Asked you to lock the plan",
  finish: "Finished the design",
};

/** Tools that only read: shown as one line per run of reads. */
const READ_TOOLS = new Set([
  "read_object",
  "read_record",
  "project_brief",
  "contract_status",
  "variable_rows",
  "show_levels",
  "read_threat",
]);

export const REHEARSAL_PARTS: { key: string; words: string }[] = [
  { key: "twin", words: "Stand-in copy of the data" },
  { key: "golden_output", words: "Test run on the copy" },
  { key: "planted_strength", words: "Effect of the size that matters planted" },
  { key: "replicates", words: "Repeated on fresh copies" },
];

const humanize = (value: string) => {
  const text = value.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function parseArgs(raw: unknown): Rec | null {
  if (rec(raw)) return rec(raw);
  if (typeof raw !== "string") return null;
  try {
    return rec(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** The hypotheses a call names, from its arguments; a cut argument string is still searched. */
function hypothesesOf(raw: unknown): string[] {
  const text = typeof raw === "string" ? raw : JSON.stringify(raw ?? "");
  const found = new Set<string>();
  for (const match of text.matchAll(/"hypothesis_ids?":\s*(\[[^\]]*\]|"[^"]+")/g)) {
    for (const id of match[1].matchAll(/"([^"]+)"/g)) found.add(id[1]);
  }
  return [...found];
}

function listWords(values: unknown) {
  return Array.isArray(values) ? values.map((v) => str(v)).filter(Boolean) : [];
}

/** One short line of what the call set, from its own arguments. */
function detailOf(tool: string, raw: unknown): string | null {
  const args = parseArgs(raw);
  if (!args) return null;
  if (tool === "set_adjustment") {
    const cols = listWords(args.covariates);
    return cols.length ? `adjusts for ${cols.join(", ")}` : "adjusts for nothing";
  }
  if (tool === "change_family") return str(args.family) ? `to ${humanize(str(args.family)).toLowerCase()}` : null;
  if (tool === "set_population") {
    const levels = listWords(args.levels);
    return levels.length ? `${str(args.column)}: ${levels.join(", ")}` : null;
  }
  if (tool === "set_negative_control") return str(args.column) || "none found";
  if (tool === "add_rival") return str(args.statement) || null;
  if (tool === "set_margin") {
    const sizes = (Array.isArray(args.proposals) ? args.proposals : []).flatMap((p) => {
      const row = rec(p);
      if (!row) return [];
      const value = num(row.value);
      return [`${str(row.hypothesis_id)} ${value ?? humanize(str(row.source)).toLowerCase()}`];
    });
    return sizes.length ? sizes.join(" · ") : null;
  }
  if (tool === "set_forks") {
    const names = (Array.isArray(args.forks) ? args.forks : []).flatMap((f) => str(rec(f)?.name) || []);
    return names.length ? names.join(" · ") : null;
  }
  return null;
}

/** The question a gate asks, without the labels the engine puts before it. */
export function questionLine(prompt: string) {
  const first = prompt.split("\n").find((line) => line.trim()) ?? "";
  return first.replace(/^(Decision|Asking you):\s*/i, "").trim();
}

function isReviewer(event: PipelineEnvelope) {
  return str(event.payload.agent).startsWith("review");
}

/** The records a reviewer's read names: each key is a hypothesis id or `part:Hn#version`; a cut argument is searched. */
function readsOf(raw: unknown): ReviewerRead[] {
  const text = typeof raw === "string" ? raw : JSON.stringify(raw ?? "");
  const name = /"name":\s*"([^"]+)"/.exec(text)?.[1] ?? "";
  const keys = [...(/"keys":\s*\[([^\]]*)/.exec(text)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const byPart = new Map<string, Set<string>>();
  for (const key of keys) {
    const parted = /^([a-z_]+):(H\d+)/.exec(key);
    const part = parted ? parted[1] : name;
    const hid = parted ? parted[2] : /^H\d+$/.test(key) ? key : "";
    if (!part) continue;
    const set = byPart.get(part) ?? new Set<string>();
    if (hid) set.add(hid);
    byPart.set(part, set);
  }
  if (!keys.length && name) byPart.set(name, new Set());
  return [...byPart.entries()].map(([part, ids]) => ({ part, hypotheses: [...ids] }));
}

/** The first program of each hypothesis in a live view of the plan, when the view carries one. */
function firstDesigns(payload: Rec): Record<string, FirstDesign> {
  const found: Record<string, FirstDesign> = {};
  const hypotheses = rec(rec(payload.patch)?.plan)?.hypotheses;
  for (const row of Array.isArray(hypotheses) ? hypotheses : []) {
    const h = rec(row);
    const program = rec(h?.program);
    const id = str(h?.id);
    if (!id || !program) continue;
    found[id] = { family: str(program.family), covariates: listWords(program.covariates), rows: str(program.rows) };
  }
  return found;
}

export function buildDesignFlow(events: PipelineEnvelope[]): DesignFlow {
  const flow: DesignFlow = {
    started: null,
    draft: { steps: [], ended: null, checks: [], first: {} },
    improve: { entries: [], rounds: [], started: null, ended: null },
    review: [],
    reviewerSeq: null,
    reviewers: [],
    lock: { asks: [], lockedAt: null, handoffAt: null, files: [] },
  };
  const firstTool = events.find((e) => e.type === "experiment_design.agent.tool");
  const draftEnd = firstTool?.seq ?? Number.POSITIVE_INFINITY;
  const lockedEvent = events.find((e) => e.type === "experiment_design.locked");
  flow.started = events.find((e) => e.type === "experiment_design.span")?.ts ?? null;

  // refusals and review items are recorded just before the tool event they belong to
  const refusedWhy = new Map<string, string>();
  const queued = new Set<string>();
  const asks = new Map<string, AskEntry>();
  const askCount = new Map<string, number>();
  const gateOptions = new Map<string, Rec[]>();
  let pendingProgress: PipelineEnvelope[] = [];

  for (const event of events) {
    const p = event.payload;
    if (event.type === "experiment_design.span") {
      const kind = str(p.kind);
      const name = str(p.name);
      if (event.seq < draftEnd && (kind === "prelude" || kind === "call" || kind === "check" || kind === "start")) {
        const key = kind === "check" ? "contract" : name;
        if (kind === "start" && flow.draft.steps.some((s) => s.name === key)) continue;
        flow.draft.steps.push({
          name: key,
          words: DRAFT_WORDS[key] ?? humanize(name),
          ms: num(p.ms),
          seq: event.seq,
        });
        flow.draft.ended = event.ts;
      }
      if (kind === "handoff") flow.lock.handoffAt = event.ts;
      continue;
    }
    if (event.type === "experiment_design.live.view" && event.seq < draftEnd) {
      // the last plan streamed before the agent's first action is the draft code built
      const designs = firstDesigns(p);
      if (Object.keys(designs).length) flow.draft.first = { ...flow.draft.first, ...designs };
      continue;
    }
    if (event.type === "experiment_design.item" && event.seq < draftEnd) {
      flow.draft.checks.push({ key: str(p.key), state: str(p.state) });
      continue;
    }
    if (event.type === "experiment_design.action" && str(p.outcome) === "refused") {
      refusedWhy.set(str(p.action).split(".").pop() ?? "", str(p.reason));
      continue;
    }
    if (event.type === "experiment_design.inbox_item" && str(p.kind) === "review_batch") {
      queued.add(str(p.action).split(".").pop() ?? "");
      continue;
    }
    if (event.type === "experiment_design.progress") {
      pendingProgress.push(event);
      continue;
    }
    if (event.type === "experiment_design.provider_unavailable") {
      flow.improve.entries.push({
        kind: "pause",
        seq: event.seq,
        at: event.ts,
        text: "The model service did not answer; the run waited and went on.",
      });
      continue;
    }
    if (event.type === "run.gate_opened" && str(p.kind) !== "stage_review") {
      const prompt = str(p.prompt);
      const question = questionLine(prompt);
      const repeat = askCount.get(question) ?? 0;
      askCount.set(question, repeat + 1);
      const entry: AskEntry = {
        kind: "ask",
        seq: event.seq,
        at: event.ts,
        gateId: str(p.gate_id),
        header: str(p.header),
        action: str(p.action) || null,
        question,
        answeredAt: null,
        answer: null,
        note: null,
        repeat,
      };
      asks.set(entry.gateId, entry);
      gateOptions.set(
        entry.gateId,
        (Array.isArray(p.options) ? p.options : []).flatMap((o): Rec[] => {
          const row = rec(o);
          return row ? [row] : [];
        }),
      );
      if (entry.action?.endsWith("lock_plan")) flow.lock.asks.push(entry);
      else flow.improve.entries.push(entry);
      continue;
    }
    if (event.type === "decision.recorded" && str(p.gate_id)) {
      const entry = asks.get(str(p.gate_id));
      if (!entry) continue;
      const chosen = (gateOptions.get(entry.gateId) ?? []).find((o) => str(o.option_id) === str(p.option_id));
      entry.answeredAt = event.ts;
      entry.answer =
        str(p.option_id) === "other" || /^type your (own )?answer/i.test(str(chosen?.label))
          ? "Your own answer"
          : str(chosen?.label) || humanize(str(p.option_id));
      entry.note = str(p.text) || null;
      continue;
    }
    if (event.type === "experiment_design.review") {
      const round: ReviewRound = {
        seq: event.seq,
        at: event.ts,
        round: num(p.round) ?? flow.review.length + 1,
        complete: p.review_complete === true,
        findings: num(p.findings) ?? 0,
        blocking: num(p.blocking) ?? 0,
        ms: num(p.ms),
      };
      flow.review.push(round);
      for (const pass of flow.reviewers) pass.round ??= round;
      continue;
    }
    if (event.type === "experiment_design.locked") {
      flow.lock.lockedAt = event.ts;
      continue;
    }
    if (event.type === "artifact.delivered" && lockedEvent && event.seq > lockedEvent.seq) {
      flow.lock.files.push(str(p.schema));
      continue;
    }
    if (
      (event.type === "experiment_design.agent.tool" || event.type === "experiment_design.agent.turn") &&
      isReviewer(event)
    ) {
      flow.reviewerSeq = event.seq;
      const agent = str(p.agent);
      let pass = flow.reviewers.findLast((r) => r.agent === agent && r.round === null);
      if (!pass) {
        pass = { agent, started: event.ts, lastAt: event.ts, turns: 0, modelMs: 0, reads: [], round: null };
        flow.reviewers.push(pass);
      }
      pass.lastAt = event.ts;
      if (event.type === "experiment_design.agent.turn") {
        pass.turns = Math.max(pass.turns, num(p.turn) ?? pass.turns + 1);
        pass.modelMs += num(p.model_ms) ?? 0;
      } else if (p.ok === true) {
        pass.reads.push(...readsOf(p.args));
      }
      continue;
    }
    if (event.type !== "experiment_design.agent.tool") continue;

    const tool = str(p.tool);
    flow.improve.started ??= event.ts;
    flow.improve.ended = event.ts;
    if (tool === "run_diagnosis" || tool === "measure_power") {
      const byHypothesis = new Map<string, Map<string, RehearsalPart>>();
      for (const progress of pendingProgress) {
        const hid = str(progress.payload.hypothesis_id);
        const part = str(progress.payload.part);
        if (!hid || !part) continue;
        const parts = byHypothesis.get(hid) ?? new Map<string, RehearsalPart>();
        parts.set(part, { part, done: num(progress.payload.done), total: num(progress.payload.total) });
        byHypothesis.set(hid, parts);
      }
      flow.improve.rounds.push({
        seq: event.seq,
        at: event.ts,
        tool,
        finished: p.ok === true,
        hypotheses: [...byHypothesis.entries()].map(([id, parts]) => ({ id, parts: [...parts.values()] })),
      });
    }
    pendingProgress = [];
    if (READ_TOOLS.has(tool)) {
      const last = flow.improve.entries.at(-1);
      const what = str(parseArgs(p.args)?.name) || humanize(tool).toLowerCase();
      if (last?.kind === "read") {
        last.count += 1;
        if (!last.what.includes(what)) last.what.push(what);
      } else {
        flow.improve.entries.push({ kind: "read", seq: event.seq, at: event.ts, count: 1, what: [what] });
      }
      continue;
    }
    if (tool === "ask_researcher" && p.ok === true) continue; // the question itself is listed
    const ok = p.ok === true;
    flow.improve.entries.push({
      kind: "tool",
      seq: event.seq,
      at: event.ts,
      tool,
      words: TOOL_WORDS[tool] ?? humanize(tool),
      hypotheses: hypothesesOf(p.args),
      detail: detailOf(tool, p.args),
      ok,
      why: ok ? null : (refusedWhy.get(tool) ?? (str(p.error) || null)),
      forReview: ok && queued.delete(tool),
    });
    refusedWhy.delete(tool);
  }
  // a run still rehearsing has progress after its last tool call
  if (pendingProgress.length) {
    const byHypothesis = new Map<string, Map<string, RehearsalPart>>();
    for (const progress of pendingProgress) {
      const hid = str(progress.payload.hypothesis_id);
      const part = str(progress.payload.part);
      if (!hid || !part) continue;
      const parts = byHypothesis.get(hid) ?? new Map<string, RehearsalPart>();
      parts.set(part, { part, done: num(progress.payload.done), total: num(progress.payload.total) });
      byHypothesis.set(hid, parts);
    }
    const last = pendingProgress.at(-1) as PipelineEnvelope;
    flow.improve.rounds.push({
      seq: last.seq,
      at: last.ts,
      tool: "run_diagnosis",
      finished: false,
      hypotheses: [...byHypothesis.entries()].map(([id, parts]) => ({ id, parts: [...parts.values()] })),
    });
  }
  return flow;
}

export function minutesBetween(from: string | null, to: string | null) {
  if (!from || !to) return null;
  const ms = Date.parse(to) - Date.parse(from);
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 60_000) : null;
}

export function clock(at: string) {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
