import type { StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";
import type { ExecutionState, PhaseKey } from "@/lib/api/services/fetch-execution";

import type {
  LiveAgentChoreography,
  LivePipelineStage,
} from "../../workspaces/_components/data-studio/sheet/live-agent-choreography";
import { plain } from "./execution-model";
import { momentOf, STAGES } from "./scene-model";

/* Who works in the run right now, at what and why, for the bar at the top of every step. Every word comes from the
   state or the study record: nothing here guesses how far the work is. */

export interface LiveWork {
  task: "test" | "rules" | "assistant" | "review" | "package";
  choreography: LiveAgentChoreography;
  /** Where the work belongs, and the other steps on which the whole bar is shown; null when it is about none. */
  home: PhaseKey | null;
  also: readonly PhaseKey[];
  /** Why the assistant runs the check it is at. */
  check?: string;
  /** What the reviewer has written so far. */
  points?: readonly string[];
  /** When to look again: nothing may arrive to say that a hand-over came to nothing. */
  until?: number;
}

interface Situation {
  state: ExecutionState;
  records: readonly StudyRecordItem[];
  /** The answers being written, by turn. */
  live: Record<string, StreamDelta & { full: string }>;
  /** The turns the assistant's running sessions are at. */
  turns: readonly (string | null)[];
  assembling: boolean;
  reviewing: boolean;
  now?: number;
}

/** A hand-over between two workers takes a few seconds; a longer one is not under way. */
const HAND_OVER_MS = 60_000;
/** Once the rules are read the assistant is asked at once, or not at all. */
const ASKED_MS = 8000;

const text = (value: unknown) => (typeof value === "string" && value.trim() ? plain(value.trim()) : null);

function stagesOf(
  list: readonly { key: string; label: string }[],
  active: string | null,
  done: ReadonlySet<string>,
): LivePipelineStage[] {
  return list.map(({ key, label }) => {
    let state: LivePipelineStage["state"] = done.has(key) ? "done" : "pending";
    if (key === active) state = "active";
    return { id: key, label, state };
  });
}

function told(
  name: string,
  action: string,
  detail: string | null,
  stages: LivePipelineStage[] = [],
  critic = false,
): LiveAgentChoreography {
  return {
    working: true,
    actor: critic ? "critic" : "agent",
    actorCode: name.slice(0, 2).toUpperCase(),
    actorName: name,
    action,
    detail,
    stages,
    activeStageId: stages.find((s) => s.state === "active")?.id ?? null,
    focusedColumns: [],
    focusedIssueHint: null,
  };
}

/* ---- the sandbox --------------------------------------------------------------------------------------------------- */

function sandboxWork(state: ExecutionState): LiveWork | null {
  const running = state.runs.filter((run) => run.status === "running");
  // the test itself is told before the extra checks that run beside it
  const main = running.filter((run) => !run.fork);
  const run = main[0] ?? running[0];
  if (!run) return null;
  const rows = run.part === "sealed" ? "the rows kept aside" : "the development rows";
  let action = `Testing the models on ${rows}`;
  if (!main.length) action = `Running an extra check on ${rows}`;
  else if (main.length > 1) action = `Running ${main.length} tests on ${rows}`;
  const at = momentOf(run.stage, { design: undefined, part: run.part, kept: 0 }).stage;
  const index = STAGES.findIndex((s) => s.key === at);
  const done = new Set<string>(STAGES.slice(0, index).map((s) => s.key));
  const home = run.part === "sealed" ? "confirm" : "run";
  return {
    task: "test",
    choreography: told(
      "Sandbox",
      action,
      "Locked code, no AI. The scores come together at the end.",
      stagesOf(STAGES, at, done),
    ),
    home,
    also: [],
  };
}

/* ---- a turn of an agent ---------------------------------------------------------------------------------------------- */

interface Call {
  tool: string;
  title: string;
  why: string | null;
  args: Record<string, unknown>;
  done: boolean;
}

/** What an agent did in one turn, oldest first. */
function callsOf(records: readonly StudyRecordItem[], turn: string): Call[] {
  const calls = new Map<unknown, Call>();
  for (const { kind, payload } of records) {
    if (payload.turn_id !== turn) continue;
    if (kind === "tool.started")
      calls.set(payload.call_id, {
        tool: String(payload.tool ?? ""),
        title: String(payload.title ?? ""),
        why: text(payload.why),
        args: (payload.arguments ?? {}) as Record<string, unknown>,
        done: false,
      });
    const call = kind === "tool.finished" ? calls.get(payload.call_id) : undefined;
    if (call) call.done = true;
  }
  return [...calls.values()];
}

const WRITES = new Set(["execution_draft_conclusion", "execution_write_report", "show_researcher"]);
const CHECKS = new Set(["execution_analyse", "execution_request"]);

function kindOf(call: Call): "read" | "check" | "write" {
  if (WRITES.has(call.tool)) return "write";
  return CHECKS.has(call.tool) ? "check" : "read";
}

function doing(call: Call): string {
  switch (call.tool) {
    case "execution_analyse":
      return "Running an extra check";
    case "execution_request":
      return /^ask the data step/i.test(call.title) ? "Asking the Data step a question" : "Asking another step";
    case "execution_draft_conclusion":
      return "Drafting a conclusion for you";
    case "execution_write_report":
      return "Writing the report";
    case "show_researcher":
      return "Showing you what it found";
    default:
      return "Reading the results";
  }
}

/** What the model is at between two actions. */
const AFTER = {
  // it looks at many things in a row, each in a moment: said once
  read: "Reading the results",
  check: "Weighing what the check found",
  write: "Finishing its answer",
} as const;

/** The moment the platform asked about, when it is the platform that started this turn. */
function momentBefore(records: readonly StudyRecordItem[], turn: string): string | null {
  const start = records.findIndex((r) => r.kind === "turn.started" && r.payload.turn_id === turn);
  const before = records.slice(0, Math.max(0, start)).findLast((r) => /^(turn\.|execution\.turn_asked)/.test(r.kind));
  return before?.kind === "execution.turn_asked" ? String(before.payload.moment ?? "") : null;
}

const assistantStages = (end: string, at: string, done: ReadonlySet<string>) =>
  stagesOf(
    [
      { key: "read", label: "Read the results" },
      { key: "check", label: "Check further" },
      { key: "write", label: end },
    ],
    at,
    done,
  );
const DRAFT = "Draft a conclusion";
const ANSWER = "Answer the reviewer";
const NONE: ReadonlySet<string> = new Set();

function assistantWork({ records, live, turns }: Situation): LiveWork | null {
  const ended = new Set(records.filter((r) => r.kind === "turn.finished").map((r) => r.payload.turn_id));
  const turn = turns.find((t): t is string => t !== null && !ended.has(t));
  if (!turn) return null;
  const moment = momentBefore(records, turn);
  const calls = callsOf(records, turn);
  const last = calls.at(-1);
  const writing = Boolean(live[turn]?.full.trim()) && (last?.done ?? true);

  let at: "read" | "check" | "write" = last ? kindOf(last) : "read";
  let action = "Reading the results";
  if (writing) {
    at = "write";
    action = "Writing to you";
  } else if (last) action = last.done ? AFTER[at] : doing(last);

  let end = "Answer you";
  if (moment !== null) end = moment === "reviewed" ? ANSWER : DRAFT;
  const done = new Set<string>(calls.filter((c) => c.done).map(kindOf));
  const fallback =
    moment === null ? "It answers your question." : "It looks for weak spots, then drafts a conclusion. You decide.";
  const busy = last && !last.done && at !== "read" ? last : undefined;
  return {
    task: "assistant",
    check: busy && at === "check" ? (busy.why ?? action) : undefined,
    choreography: told("Assistant", action, busy?.why ?? fallback, assistantStages(end, at, done)),
    // a question asked by a person belongs to no step
    home: moment === null ? null : "read",
    also: ["run", "confirm"],
  };
}

function reviewerWork(records: readonly StudyRecordItem[]): LiveWork {
  const turn = records.findLast((r) => r.kind === "turn.started" && r.payload.role === "critic")?.payload.turn_id;
  const calls = callsOf(records, String(turn));
  const points = calls.filter((c) => c.tool === "review_point");
  const read = calls.some((c) => c.tool === "review_read" && c.done);
  let at = "read";
  let action = "Reading the work";
  if (points.length) {
    at = "points";
    action = `Wrote ${points.length} ${points.length === 1 ? "point" : "points"} so far`;
  } else if (read) {
    at = "weigh";
    action = "Weighing the work";
  }
  const done = new Set<string>(read ? ["read"] : []);
  if (points.length) done.add("weigh");
  const latest = text(points.at(-1)?.args.short) ?? text(points.at(-1)?.args.text);
  return {
    task: "review",
    points: points.flatMap((p) => text(p.args.short) ?? text(p.args.text) ?? []),
    choreography: told(
      "Critic",
      action,
      latest
        ? `Latest: ${latest}`
        : "A second AI that did not write the conclusion. The assistant answers each point, and you weigh them.",
      stagesOf(
        [
          { key: "read", label: "Read the work" },
          { key: "weigh", label: "Weigh it" },
          { key: "points", label: "Write its points" },
        ],
        at,
        done,
      ),
      true,
    ),
    home: "package",
    also: ["read"],
  };
}

/* ---- between two workers ---------------------------------------------------------------------------------------------- */

/** The few seconds in which one has ended and the next has not begun, so that the bar does not blink away. */
function handOver({ state, records, now = Date.now() }: Situation): LiveWork | null {
  const last = records.findLast((r) =>
    ["execution.run_done", "execution.turn_asked", "turn.started", "execution.read"].includes(r.kind),
  );
  if (!last) return null;
  const until = Date.parse(last.created_at) + (last.kind === "execution.read" ? ASKED_MS : HAND_OVER_MS);
  if (now > until) return null;
  if (last.kind === "execution.turn_asked")
    return {
      task: "assistant",
      until,
      choreography: told(
        "Assistant",
        "Reading the results",
        "The platform asked it to look at them.",
        assistantStages(last.payload.moment === "reviewed" ? ANSWER : DRAFT, "read", NONE),
      ),
      home: "read",
      also: ["run", "confirm"],
    };
  // with rows to open first, it is the person who is asked next
  const ran = last.kind === "execution.run_done" && !last.payload.failure && !state.family?.confirms.length;
  if (ran || last.kind === "execution.read")
    return {
      task: "rules",
      until,
      choreography: told(
        "Platform",
        "Reading the scores by the locked rules",
        "Fixed before the run, no AI: nobody can bend them afterwards.",
        stagesOf(
          [
            { key: "test", label: "Run the test" },
            { key: "rules", label: "Read the scores" },
          ],
          "rules",
          new Set(["test"]),
        ),
      ),
      home: "read",
      also: ["run", "confirm"],
    };
  return null;
}

/** Who works right now; null when nobody does, or when the work waits for a person. */
export function liveWork(situation: Situation): LiveWork | null {
  const { state, records, assembling, reviewing } = situation;
  if (!state.family) return null;
  const sandbox = sandboxWork(state);
  if (sandbox) return sandbox;
  if (reviewing) return reviewerWork(records);
  if (assembling)
    return {
      task: "package",
      choreography: told(
        "Platform",
        "Assembling the package",
        "About a minute: a reviewer reads the conclusions first. You can leave this page.",
      ),
      home: "package",
      also: [],
    };
  return assistantWork(situation) ?? handOver(situation);
}
