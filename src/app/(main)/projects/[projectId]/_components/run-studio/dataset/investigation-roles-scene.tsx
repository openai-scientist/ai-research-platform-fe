"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { Cpu, Flag, RotateCcw, SkipForward } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Button } from "@/components/ui/button";
import type { AgentRole } from "@/lib/run-stream/contract";
import {
  type DatasetActivity,
  type DatasetState,
  number,
  record,
  records,
  string,
  strings,
  words,
} from "@/lib/run-stream/dataset-model";

import { AgentAvatar, PulseDot, WorkOrb } from "../run-bits";
import { AGENTS } from "../run-meta";
import { Strike, TypeText } from "../scenes/scene-ui";
import { useSceneAutoPlay } from "../use-scene-auto-play";
import { RolesDiagram } from "./roles-diagram";
import { datasetActor } from "./screens";
import type { DatasetArtifacts } from "./use-artifacts";

const formatNum = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const completedDebateReveals = new Set<string>();

/** Actions the question-to-data map on the right shows. */
const ROLE_ONLY_ACTIONS = new Set([
  "map_question",
  "question_map",
  "define_outcome",
  "confirm_timing",
  "scan_relations",
  "research_leads",
  "draft_map",
  "question_variants",
  "role_map",
  "pair_fitness",
]);
/** Actions that only read: they change nothing a reader needs to follow. */
const READ_ONLY_ACTIONS = new Set([
  "read_document",
  "read_object",
  "project_brief",
  "project_records",
  "contract_status",
  "review_profile",
]);
const ACTION_HEADINGS: Record<string, string> = {
  map_question: "Linked the question to columns",
  define_outcome: "Proposed the outcome column",
  propose_check: "Proposed data checks",
  record_no_rule: "Left values as recorded",
  write_recipe_step: "Wrote a cleaning step",
  set_dictionary_row: "Edited the column dictionary",
  describe_columns: "Described columns",
  confirm_codes: "Asked what a value means",
  confirm_floor: "Asked about zeros",
  confirm_provenance: "Asked where the data came from",
  set_source_attributes: "Recorded how the data was collected",
  confirm_roles: "Confirmed the roles from your words",
  confirm_timing: "Asked when the columns were recorded",
  ask_population: "Asked which group the question covers",
  scan_relations: "Scanned how columns relate",
  repair: "Code check",
};
/** What a refused action set out to do: the record holds an attempt, not a result. */
const TRIED: Record<string, string> = {
  confirm_roles: "confirm the roles from your words",
  ask_population: "ask which group the question covers",
  confirm_timing: "ask when the columns were recorded",
  propose_check: "propose a data check",
  map_question: "link the question to columns",
  define_outcome: "propose the outcome column",
};
const SHOWN_LINES = 4;

function displayValue(value: unknown) {
  const n = number(value);
  return n === undefined ? (string(value) ?? "—") : formatNum.format(n);
}

function sentenceCase(text: string) {
  return text.replace(/^./, (first) => first.toUpperCase());
}

/** Text as recorded, or nothing when it is a tool call echo or code names rather than words. */
function readable(text?: string) {
  const trimmed = text?.trim();
  if (!trimmed) return undefined;
  if (/^dataset\.[a-z_]+\s*[{(]/.test(trimmed) || /^\s*[{[]/.test(trimmed)) return undefined;
  const code = /\b[a-z]+_[a-z_]+\b|`/;
  if (!code.test(trimmed)) return trimmed;
  // A refusal often ends with a hint to the agent in tool names: keep the clauses before it.
  const clauses = trimmed.split(/;\s+/);
  const cut = clauses.findIndex((clause) => code.test(clause));
  return cut > 0 ? `${clauses.slice(0, cut).join("; ")}.` : undefined;
}

/** The question an agent's tool call carried, from its recorded echo. */
function askedQuestion(proposal?: string) {
  const match = proposal?.match(/"question":\s*"((?:[^"\\]|\\.)*)/);
  return match ? match[1].replace(/\\"/g, '"').replace(/\.\.\.$/, "…") : undefined;
}

type Speaker = { kind: "agent"; role: AgentRole; name: string } | { kind: "code" | "you" | "ask"; name: string };

type Turn = {
  key: string;
  speaker: Speaker;
  chip?: { label: string; tone: "done" | "warn" | "you" };
  heading?: string;
  text?: string;
  lines?: string[];
  more?: number;
  before?: unknown;
  after?: unknown;
};

type DebateThread = { id: string; tag: string; column?: string; turns: Turn[] };

function findMentionedColumn(text: string, knownColumns: string[]): string | undefined {
  let rest = text.toLowerCase();
  const found: string[] = [];
  // the longest name first, so "Curricular units 1st sem (grade)" wins over a shorter name inside it
  for (const col of [...knownColumns].sort((a, b) => b.length - a.length)) {
    const name = col.toLowerCase();
    if (!rest.includes(name)) continue;
    found.push(col);
    rest = rest.replaceAll(name, " ");
  }
  // a turn about several columns names none of them in its tag
  return found.length === 1 ? found[0] : undefined;
}

/** Who recorded an action. An action of an agent carries no agent name, so it is taken from the agent's own
 * call of that tool: the call is reported once it returns, so the first one after the action is its own (the
 * last one before it while the call is still running); the role follows the stage's naming of its agents
 * (``datasetActor``). */
function speakerOf(event: DatasetActivity, toolCalls: DatasetActivity[]): Speaker {
  const raw = event.actor?.trim().toLowerCase();
  if (raw === "agent") {
    const call =
      toolCalls.find((tool) => tool.seq > event.seq && tool.action === event.action) ??
      toolCalls.findLast((tool) => tool.seq < event.seq && tool.action === event.action);
    const actor = datasetActor(call ?? { ...event, screen: "roles" });
    if (actor.role && actor.role !== "code") return { kind: "agent", role: actor.role, name: actor.name };
  }
  const actor = datasetActor(event);
  if (actor.name === "You") return { kind: "you", name: "You" };
  if (!actor.role || actor.role === "code") return { kind: "code", name: "Computed" };
  return { kind: "agent", role: actor.role, name: actor.name };
}

function splitLines(text: string) {
  const lines = text
    .split("\n")
    .map((line) => line.replace(/^[-•]\s*/, "").trim())
    .filter(Boolean);
  return lines.length > SHOWN_LINES
    ? { lines: lines.slice(0, SHOWN_LINES), more: lines.length - SHOWN_LINES }
    : { lines, more: 0 };
}

const OBJECT_WORDS: Record<string, string> = {
  data_card: "the data card",
  dictionary: "the column dictionary",
  profile: "the column profile",
  anomalies: "the screening anomalies",
  findings: "the screening findings",
  data_checks: "the data checks",
  question_map: "the question map",
  columns: "the column list",
  intent: "the research question",
  sources: "the source file",
  outcome: "the outcome",
  split: "the row split",
  limits: "the stage limits",
  plan_requirements: "the plan requirements",
  table_model: "the table model",
};
const TOOL_WORDS: Record<string, string> = {
  project_brief: "Reading the project brief",
  project_records: "Reading this project's earlier decisions",
  contract_status: "Checking what is still open",
  map_question: "Linking the question to columns",
  propose_check: "Proposing data checks",
  record_no_rule: "Recording values left as they are",
  write_recipe_step: "Writing a cleaning step",
  set_dictionary_row: "Editing the column dictionary",
  set_source_attributes: "Recording how the data was collected",
  finish: "Writing up its part",
};

const AGENT_EVENTS = new Set([
  "dataset.agent.call",
  "dataset.agent.turn",
  "dataset.agent.tool",
  "dataset.agent.tool.failed",
  "dataset.agent.done",
]);

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** The agent's state in words: done with its part, starting it, or waiting on the model for its next step. */
function nowText(latest: DatasetActivity, turn: number | undefined) {
  if (latest.type === "dataset.agent.call") return "Starting its part";
  if (latest.type !== "dataset.agent.done") return "Choosing its next step";
  const turns = latest.turns ?? turn;
  return turns ? `Finished its part after ${turns} turns` : "Finished its part";
}

/** How long ago `since` was, in words that tick every second; nothing without a time. */
function useElapsed(since: number | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === undefined) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  if (since === undefined) return "";
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
}

function argsOf(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return record(value);
  try {
    return record(JSON.parse(value));
  } catch {
    return {};
  }
}

/** A tool call in words: what the agent reads or does, from the arguments it recorded. */
function toolText(tool: string, rawArgs: unknown) {
  const args = argsOf(rawArgs);
  if (tool === "read_object") {
    const names = [string(args.name), ...strings(args.names)].filter((name): name is string => Boolean(name));
    const shown = names.slice(0, 2).map((name) => OBJECT_WORDS[name] ?? words(name));
    return shown.length
      ? `Reading ${shown.join(" and ")}${names.length > 2 ? " and more" : ""}`
      : "Reading the records";
  }
  if (tool === "read_document") {
    const query = string(args.query);
    return query ? `Searching the documentation for “${query}”` : "Reading the documentation";
  }
  if (tool === "scan_relations") {
    const columns = strings(args.columns);
    const target = string(args.target);
    return columns.length && target
      ? `Scanning how ${columns.slice(0, 2).join(" and ")} relate to ${target}`
      : "Scanning relations between columns";
  }
  if (tool === "define_outcome") {
    const column = string(args.column);
    return column ? `Defining the outcome: ${column}` : "Defining the outcome";
  }
  if (tool.startsWith("confirm_")) return "Preparing a question for you";
  return TOOL_WORDS[tool] ?? sentenceCase(words(tool));
}

const BAR_WIDTHS = ["w-11/12", "w-4/5"];

/** Words with a light sweeping across them while the agent works; still under reduced motion. */
function ShimmerText({ children, still, className }: { children: string; still: boolean; className?: string }) {
  if (still) return <span className={className}>{children}</span>;
  return (
    <motion.span
      animate={{ backgroundPositionX: ["200%", "0%"] }}
      transition={{ duration: 2.2, ease: "linear", repeat: Number.POSITIVE_INFINITY }}
      className={cn(
        "bg-[length:200%_100%] bg-linear-to-r from-foreground/45 via-foreground to-foreground/45 bg-clip-text text-transparent",
        className,
      )}
    >
      {children}
    </motion.span>
  );
}

/** The agent's next turn while it is being worked out: its mark with a ring breathing round it, and bars where its
 * words will go. Nothing is written for it until it records something. */
/** Three dots rising in turn, the way a chat shows someone typing. */
function TypingDots({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex items-end gap-0.5", className)}>
      {[0, 1, 2].map((dot) => (
        <motion.span
          key={dot}
          className="size-1 rounded-full bg-current"
          animate={{ y: [0, -3, 0], opacity: [0.35, 1, 0.35] }}
          transition={{ duration: 0.9, ease: "easeInOut", repeat: Number.POSITIVE_INFINITY, delay: dot * 0.15 }}
        />
      ))}
    </span>
  );
}

function WorkingTurn({ speaker, still, lines = 2 }: { speaker: Speaker; still: boolean; lines?: number }) {
  return (
    <motion.div
      initial={still ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={still ? undefined : { opacity: 0 }}
      transition={{ duration: 0.25 }}
      aria-hidden
      className="flex items-start gap-2.5 py-3"
    >
      <span className="relative inline-flex shrink-0">
        {!still && (
          <motion.span
            className={cn(
              "absolute -inset-1 rounded-full ring-2",
              speaker.kind === "agent" ? "ring-current" : "ring-sky-500",
              speakerClass(speaker),
            )}
            animate={{ opacity: [0.15, 0.6, 0.15], scale: [0.92, 1.08, 0.92] }}
            transition={{ duration: 1.6, ease: "easeInOut", repeat: Number.POSITIVE_INFINITY }}
          />
        )}
        <SpeakerMark speaker={speaker} />
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-0.5">
        <span className="flex items-center gap-1.5">
          <span className={cn("font-semibold text-xs", speakerClass(speaker))}>{speaker.name}</span>
          {!still && <TypingDots className={speakerClass(speaker)} />}
        </span>
        {Array.from({ length: lines }, (_, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: placeholder bars have no identity
            key={index}
            className={cn(
              "relative block h-2.5 overflow-hidden rounded-full bg-foreground/10 dark:bg-foreground/15",
              index === lines - 1 ? "w-2/5" : BAR_WIDTHS[index % BAR_WIDTHS.length],
            )}
          >
            {!still && (
              <motion.span
                className="absolute inset-y-0 left-0 w-1/2 bg-linear-to-r from-transparent via-foreground/15 to-transparent"
                animate={{ x: ["-100%", "220%"] }}
                transition={{
                  duration: 1.4,
                  ease: "linear",
                  repeat: Number.POSITIVE_INFINITY,
                  delay: index * 0.15,
                }}
              />
            )}
          </span>
        ))}
      </div>
    </motion.div>
  );
}

function SpeakerMark({ speaker }: { speaker: Speaker }) {
  if (speaker.kind === "agent") return <AgentAvatar agent={speaker.role} size="sm" />;
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid size-5 shrink-0 place-items-center rounded-full font-semibold text-[9px] ring-1 ring-inset",
        speaker.kind === "you"
          ? "bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300"
          : speaker.kind === "ask"
            ? "bg-amber-500/10 text-amber-700 ring-amber-500/25 dark:text-amber-300"
            : "bg-muted font-mono text-muted-foreground ring-border",
      )}
    >
      {speaker.kind === "you" ? (
        "You"
      ) : speaker.kind === "ask" ? (
        <Flag className="size-2.5" />
      ) : (
        <Cpu className="size-2.5" />
      )}
    </span>
  );
}

function speakerClass(speaker: Speaker) {
  if (speaker.kind === "agent") return AGENTS[speaker.role].text;
  if (speaker.kind === "you" || speaker.kind === "ask") return "text-amber-700 dark:text-amber-300";
  return "text-muted-foreground";
}

export function InvestigationAndRolesScene({
  state,
  artifacts,
  events,
  active,
  paused = false,
  reducedMotion,
  follow,
  stageId,
}: {
  state: DatasetState;
  artifacts: DatasetArtifacts;
  events: DatasetActivity[];
  active: boolean;
  paused?: boolean;
  reducedMotion: boolean;
  follow: boolean;
  stageId?: string;
}) {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const userPausedDebateScrollRef = useRef(false);
  const [sharedReplaySignal, setSharedReplaySignal] = useState(0);
  const [manualHighlightCol, setManualHighlightCol] = useState<string | null>(null);

  // On entering this step, smoothly scroll the 2-column workspace into full view so neither column is clipped.
  useEffect(() => {
    void stageId;
    const el = workspaceRef.current;
    if (!el) return;
    const scroller = el.closest<HTMLElement>('[aria-label="Dataset scene"]');
    if (!scroller) return;
    const timer = window.setTimeout(() => {
      const scrollerRect = scroller.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const targetTop = scroller.scrollTop + (elRect.top - scrollerRect.top) - 16;
      if (targetTop > 8) {
        scroller.scrollTo({ top: targetTop, behavior: reducedMotion ? "auto" : "smooth" });
      }
    }, 160);
    return () => window.clearTimeout(timer);
  }, [reducedMotion, stageId]);

  const knownColumns = useMemo(() => {
    const names = new Set<string>();
    for (const row of records(artifacts.snapshot.question_map)) {
      const col = string(row.column);
      if (col) names.add(col);
    }
    for (const row of records(artifacts.card.variables)) {
      const col = string(row.name);
      if (col) names.add(col);
    }
    return [...names];
  }, [artifacts.card.variables, artifacts.snapshot.question_map]);

  // Every turn below is a record of the run: an action with its proposal or reason, a question with the
  // researcher's answer, a cleaning step, or a check still open. Nothing is said for an agent that it did not record.
  const { threads, counts } = useMemo(() => {
    const workEvents = state.activity
      .filter((event) => event.screen === "roles" || event.step === "work")
      .sort((a, b) => a.seq - b.seq);
    const gateOptions = new Map<string, Map<string, string>>();
    for (const event of state.activity) {
      if (event.type !== "run.gate_opened") continue;
      const payload = record(event.source?.payload);
      const id = string(payload.gate_id);
      if (!id) continue;
      gateOptions.set(
        id,
        new Map(
          records(payload.options).flatMap((option) => {
            const optionId = string(option.option_id);
            const label = string(option.label);
            return optionId && label ? [[optionId, label] as const] : [];
          }),
        ),
      );
    }

    const toolCalls = state.activity.filter((event) => event.type === "dataset.agent.tool");
    const list: DebateThread[] = [];
    const recipe = records(record(artifacts.snapshot.cleaning_recipe).steps);
    const recordedFindings = records(artifacts.snapshot.findings);
    let lastAsk = -1;
    let lastAgent = -1;
    let done = 0;
    let refused = 0;
    let asked = 0;

    for (const event of workEvents) {
      if (event.type !== "dataset.action") continue;
      const action = (event.action ?? "").toLowerCase();
      const payload = record(event.source?.payload);
      const outcome = string(payload.outcome);
      const proposal = string(payload.proposal);
      const speaker = speakerOf(event, toolCalls);
      const gateId = string(payload.gate_id);

      // an agent's proposal the researcher decided at a gate: what it proposed, then what they chose
      if (speaker.kind === "agent" && gateId && string(payload.answered_by) === "researcher") {
        const chosen = string(payload.chosen);
        const typed = string(payload.typed)?.trim();
        const answer =
          typed ||
          (chosen ? gateOptions.get(gateId)?.get(chosen) : undefined) ||
          (chosen ? sentenceCase(words(chosen)) : undefined);
        const said = readable(proposal);
        const body = said ? splitLines(said) : { lines: [], more: 0 };
        asked += 1;
        lastAsk = event.seq;
        lastAgent = event.seq;
        list.push({
          id: `gated-${event.seq}`,
          tag: "",
          column: findMentionedColumn(said ?? "", knownColumns),
          turns: [
            {
              key: "proposed",
              speaker,
              chip: { label: "Asked you", tone: "you" },
              heading: ACTION_HEADINGS[action] ?? sentenceCase(words(action)),
              ...(body.lines.length === 1 ? { text: body.lines[0] } : body),
            },
            ...(answer
              ? [
                  {
                    key: "a",
                    speaker: { kind: "you", name: "You" } as Speaker,
                    chip: { label: "Answered", tone: "you" as const },
                    text: answer,
                  },
                ]
              : []),
          ],
        });
        continue;
      }
      if (ROLE_ONLY_ACTIONS.has(action) || READ_ONLY_ACTIONS.has(action)) continue;

      if (speaker.kind === "you") {
        // a question the researcher answered: the question as asked, then the option they chose or their words
        const [question, ...rest] = (proposal ?? "").split(/\n\n/);
        const details = splitLines(rest.join("\n").replace(/^Recommended:.*$/gm, ""));
        const chosen = string(payload.chosen);
        const typed = string(payload.typed)?.trim();
        const answer =
          typed ||
          (chosen && gateId ? gateOptions.get(gateId)?.get(chosen) : undefined) ||
          (chosen ? sentenceCase(words(chosen)) : undefined);
        if (!question.trim() && !answer) continue;
        asked += 1;
        lastAsk = event.seq;
        list.push({
          id: `ask-${event.seq}`,
          tag: "",
          column: findMentionedColumn(proposal ?? "", knownColumns),
          turns: [
            {
              key: "q",
              speaker: { kind: "ask", name: "Question to you" },
              text: question.trim() || undefined,
              ...details,
            },
            ...(answer
              ? [
                  {
                    key: "a",
                    speaker: { kind: "you", name: "You" } as Speaker,
                    chip: { label: "Answered", tone: "you" as const },
                    text: answer,
                  },
                ]
              : []),
          ],
        });
        continue;
      }

      const asking = action.startsWith("confirm_");
      // the tool that carried a question the researcher just answered adds nothing to that exchange
      if (asking && lastAsk > lastAgent && outcome === "done" && !readable(proposal)) {
        lastAgent = event.seq;
        continue;
      }
      lastAgent = event.seq;
      const isRefused = outcome === "refused";
      const reason = readable(string(payload.reason));
      const said = isRefused
        ? reason
        : (readable(proposal) ?? (asking ? askedQuestion(proposal) : undefined) ?? reason);
      if (speaker.kind === "code" && !said) continue;
      if (isRefused) refused += 1;
      else done += 1;
      const body = said ? splitLines(said) : { lines: [], more: 0 };
      list.push({
        id: `action-${event.seq}`,
        tag: "",
        column: findMentionedColumn(said ?? "", knownColumns),
        turns: [
          {
            key: "act",
            speaker,
            chip: isRefused ? { label: "Refused", tone: "warn" } : { label: "Recorded", tone: "done" },
            heading: isRefused
              ? `Tried to ${TRIED[action] ?? words(action)}`
              : (ACTION_HEADINGS[action] ?? sentenceCase(words(action))),
            ...(body.lines.length === 1 ? { text: body.lines[0] } : body),
          },
        ],
      });
    }

    recipe.forEach((step, index) => {
      const column = string(step.column);
      const linkedFinding = recordedFindings.find((candidate) =>
        column ? strings(candidate.columns).some((name) => name.toLowerCase() === column.toLowerCase()) : false,
      );
      const findingText = string(linkedFinding?.summary ?? linkedFinding?.reason);
      const kind = string(step.kind ?? step.action);
      done += 1;
      list.push({
        id: string(step.id) ?? `recipe-${index}`,
        tag: "",
        column,
        turns: [
          ...(findingText
            ? [{ key: "found", speaker: { kind: "code", name: "Screening" } as Speaker, text: findingText }]
            : []),
          {
            key: "step",
            speaker: { kind: "agent", role: "steward", name: AGENTS.steward.name },
            chip: { label: "Cleaning step", tone: "done" },
            heading: kind ? sentenceCase(words(kind)) : "Cleaning step",
            before: step.before ?? step.old_value,
            after: step.after ?? step.new_value,
            text: string(step.reason) ?? string(step.summary ?? step.change),
          },
        ],
      });
    });

    // the checks still open are the stage checklist's: the debate holds what was done about them
    list.forEach((thread, index) => {
      thread.tag = `#${index + 1}`;
    });
    return { threads: list, counts: { done, refused, asked } };
  }, [artifacts, knownColumns, state.activity]);

  // What an agent is doing now, from its latest recorded event of this step. A tool call is recorded when it
  // finishes, so after one the agent is waiting on the model for its next step: that wait is shown with its length.
  const liveNow = useMemo(() => {
    // the work step runs while the stage runs and asks nothing: the step the view calls current can lag behind it
    const working = state.status === "RUNNING" && !state.gate && state.phase?.toLowerCase() !== "paused" && !paused;
    if (!working) return undefined;
    const latest = state.activity.findLast(
      (event) => AGENT_EVENTS.has(event.type) && (event.screen === "roles" || event.step === "work"),
    );
    if (!latest) return undefined;
    const call = state.activity.findLast(
      (event) =>
        (event.type === "dataset.agent.tool" || event.type === "dataset.agent.tool.failed") &&
        event.seq <= latest.seq &&
        (event.screen === "roles" || event.step === "work"),
    );
    const turn = state.activity.findLast(
      (event) => event.seq <= latest.seq && event.turn !== undefined && event.agent === latest.agent,
    )?.turn;
    const speaker = speakerOf({ ...(call ?? latest), actor: "agent" }, call ? [call] : []);
    const since = Date.parse(latest.timestamp);
    const last =
      call && call.agent === latest.agent ? toolText(call.action ?? "", record(call.source?.payload).args) : "";
    return {
      seq: latest.seq,
      speaker: speaker.kind === "agent" ? speaker : ({ kind: "agent", role: "steward", name: "Steward" } as Speaker),
      text: nowText(latest, turn),
      last: latest.type === "dataset.agent.done" ? "" : last,
      turn: latest.type === "dataset.agent.done" ? undefined : turn,
      since: Number.isFinite(since) && latest.type !== "dataset.agent.done" ? since : undefined,
      retrying: call?.result === "Failed" && call.seq === latest.seq,
      starting: latest.type === "dataset.agent.call",
    };
  }, [paused, state.activity, state.gate, state.phase, state.status]);
  const waited = useElapsed(liveNow?.since);

  const turns = useMemo(
    () => threads.flatMap((thread, threadIndex) => thread.turns.map((turn) => ({ thread, threadIndex, turn }))),
    [threads],
  );
  const totalRevealSteps = turns.length;
  const debateKey = stageId ?? state.stageId ?? "roles";
  const autoPlay = useSceneAutoPlay(
    `dataset-debate:${debateKey}`,
    active,
    totalRevealSteps > 0,
    reducedMotion,
    completedDebateReveals.has(debateKey),
  );
  const initialDone = !autoPlay || completedDebateReveals.has(debateKey);
  const canPlay = (autoPlay && !completedDebateReveals.has(debateKey)) || sharedReplaySignal > 0;
  const automaticReveal = useRef({ key: debateKey, steps: totalRevealSteps });
  if (automaticReveal.current.key !== debateKey || automaticReveal.current.steps === 0) {
    automaticReveal.current = { key: debateKey, steps: totalRevealSteps };
  }
  const playbackSteps =
    sharedReplaySignal > 0 ? totalRevealSteps : Math.min(totalRevealSteps, automaticReveal.current.steps);

  const [revealStep, setRevealStep] = useState<number>(() => (initialDone ? totalRevealSteps : 1));
  const [readingHold, setReadingHold] = useState(false);

  useEffect(() => {
    if (totalRevealSteps === 0) {
      return;
    }
    if (reducedMotion || !canPlay) {
      if (reducedMotion && totalRevealSteps > 0) completedDebateReveals.add(debateKey);
      setRevealStep(totalRevealSteps);
      return;
    }
    setRevealStep((cur) => (cur <= 0 ? 1 : Math.min(cur, totalRevealSteps)));
  }, [canPlay, debateKey, reducedMotion, totalRevealSteps]);

  const isRevealing = playbackSteps > 0 && revealStep > 0 && revealStep < playbackSteps && !reducedMotion && canPlay;

  useEffect(() => {
    if (reducedMotion || playbackSteps === 0 || !canPlay) return;
    if (paused && sharedReplaySignal === 0) return;
    if (revealStep >= playbackSteps) {
      if (!completedDebateReveals.has(debateKey)) {
        setReadingHold(true);
        const holdTimer = window.setTimeout(
          () => {
            completedDebateReveals.add(debateKey);
            setReadingHold(false);
          },
          sharedReplaySignal > 0 ? 300 : 1800,
        );
        return () => window.clearTimeout(holdTimer);
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setRevealStep((prev) => Math.min(playbackSteps, prev + 1));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [canPlay, debateKey, paused, playbackSteps, reducedMotion, revealStep, sharedReplaySignal]);

  // Smoothly auto-scroll the debate pane to follow every newly revealed turn (even on Replay)
  useEffect(() => {
    void revealStep;
    if (!isRevealing || userPausedDebateScrollRef.current) return;
    const feed = feedRef.current;
    if (!feed) return;
    const scrollToEnd = () => {
      if (userPausedDebateScrollRef.current) return;
      feed.scrollTo({ top: feed.scrollHeight, behavior: reducedMotion ? "auto" : "smooth" });
    };
    const raf = window.requestAnimationFrame(scrollToEnd);
    const followUp = window.setTimeout(scrollToEnd, 140);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(followUp);
    };
  }, [isRevealing, reducedMotion, revealStep]);

  // keep the turn being worked out in view as the agent moves on, unless the reader scrolled up to read
  const liveSeq = liveNow?.seq;
  useEffect(() => {
    if (liveSeq === undefined || isRevealing || userPausedDebateScrollRef.current) return;
    const feed = feedRef.current;
    if (!feed) return;
    const raf = window.requestAnimationFrame(() =>
      feed.scrollTo({ top: feed.scrollHeight, behavior: reducedMotion ? "auto" : "smooth" }),
    );
    return () => window.cancelAnimationFrame(raf);
  }, [isRevealing, liveSeq, reducedMotion]);

  const effectiveRevealStep = reducedMotion || !canPlay ? totalRevealSteps : Math.min(revealStep, totalRevealSteps);
  const shownTurns = turns.slice(0, effectiveRevealStep);
  const visibleThreads = threads.slice(0, (shownTurns.at(-1)?.threadIndex ?? -1) + 1);
  const shownKeys = new Set(shownTurns.map(({ thread, turn }) => `${thread.id}:${turn.key}`));
  const current = isRevealing ? shownTurns.at(-1) : undefined;
  const speakingName = current?.turn.speaker.name ?? null;

  const autoHighlightCol = current?.thread.column ?? null;
  const highlightedColumn = manualHighlightCol ?? autoHighlightCol;

  const handleReplayBoth = () => {
    if (debateKey) completedDebateReveals.delete(debateKey);
    userPausedDebateScrollRef.current = false;
    setManualHighlightCol(null);
    setRevealStep(totalRevealSteps > 0 ? 1 : 0);
    setSharedReplaySignal((n) => n + 1);
    feedRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const tally = [
    { label: counts.done === 1 ? "action" : "actions", count: counts.done, bar: "bg-teal-500" },
    { label: counts.asked === 1 ? "answer from you" : "answers from you", count: counts.asked, bar: "bg-amber-500" },
    { label: "refused", count: counts.refused, bar: "bg-rose-500" },
  ];
  const tallyTotal = Math.max(1, counts.done + counts.asked + counts.refused);

  const participants = [
    ...new Map(
      threads.flatMap((thread) =>
        thread.turns.flatMap((turn) =>
          turn.speaker.kind === "ask" ? [] : [[turn.speaker.name, turn.speaker] as const],
        ),
      ),
    ).values(),
  ];

  return (
    <div
      ref={workspaceRef}
      className="-mx-3 grid min-w-0 items-stretch overflow-hidden border-border/70 border-y bg-background md:-mx-6 xl:h-[min(78vh,740px)] xl:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)] xl:divide-x xl:divide-border/70"
    >
      {/* LEFT PANE: what the agents, code and you recorded while checks were resolved */}
      <section
        data-intake-animating={isRevealing || readingHold ? "true" : undefined}
        className="flex min-h-0 min-w-0 flex-col bg-card/50 text-card-foreground max-xl:h-[min(62vh,520px)] max-xl:border-b xl:h-full"
      >
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="font-semibold text-sm">Agent debate</h3>
            <span className="text-muted-foreground text-xs tabular-nums">
              {threads.length} recorded {threads.length === 1 ? "step" : "steps"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {isRevealing ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onClick={() => {
                  if (debateKey) completedDebateReveals.add(debateKey);
                  setRevealStep(totalRevealSteps);
                }}
              >
                <SkipForward data-icon="inline-start" className="size-3" />
                Show all
              </Button>
            ) : (
              !reducedMotion && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-7 px-2 text-muted-foreground text-xs"
                  onClick={handleReplayBoth}
                >
                  <RotateCcw data-icon="inline-start" className="size-3" />
                  Replay both
                </Button>
              )
            )}
          </div>
        </header>

        {/* Who took part, and a 2px hairline of what they recorded */}
        {threads.length > 0 && (
          <div className="relative flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              {participants.map((speaker) => {
                const speaking =
                  speakingName === speaker.name || (!isRevealing && liveNow?.speaker.name === speaker.name);
                return (
                  <span
                    key={speaker.name}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 transition-colors",
                      speaking ? "bg-background shadow-xs ring-1 ring-border/70" : "opacity-80",
                    )}
                  >
                    <SpeakerMark speaker={speaker} />
                    <span className={cn("font-medium text-[11.5px]", speakerClass(speaker))}>{speaker.name}</span>
                    {speaking && <PulseDot className="bg-sky-500" />}
                  </span>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
              {tally
                .filter((part) => part.count > 0)
                .map((part) => (
                  <span key={part.label} className="inline-flex items-center gap-1">
                    <span aria-hidden className={cn("size-1.5 rounded-full", part.bar)} />
                    {part.count} {part.label}
                  </span>
                ))}
            </div>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[2px] bg-muted/60" aria-hidden>
              {tally
                .filter((part) => part.count > 0)
                .map((part) => (
                  <span
                    key={part.label}
                    className={part.bar}
                    style={{ width: `${(part.count / tallyTotal) * 100}%` }}
                  />
                ))}
            </div>
          </div>
        )}

        {/* Scrollable threads, one per recorded step */}
        <div
          ref={feedRef}
          onScroll={(event) => {
            const el = event.currentTarget;
            const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
            userPausedDebateScrollRef.current = !nearBottom;
          }}
          className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto px-4 pt-2 pb-10"
        >
          {visibleThreads.length > 0 ? (
            visibleThreads.map((thread) => {
              const isSelectedCol =
                Boolean(thread.column) &&
                Boolean(highlightedColumn) &&
                thread.column?.toLowerCase() === highlightedColumn?.toLowerCase();

              return (
                <motion.article
                  key={thread.id}
                  initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25 }}
                  onClick={() => {
                    if (thread.column) {
                      setManualHighlightCol((cur) => (cur === thread.column ? null : (thread.column ?? null)));
                    }
                  }}
                  className={cn(
                    "space-y-2.5 py-3 text-xs transition-colors",
                    thread.column && "cursor-pointer",
                    isSelectedCol && "-mx-2 rounded-lg bg-sky-500/[0.05] px-2",
                  )}
                >
                  {thread.turns.map((turn, index) => {
                    if (!shownKeys.has(`${thread.id}:${turn.key}`)) return null;
                    const fresh = current?.thread.id === thread.id && current.turn.key === turn.key;
                    return (
                      <motion.div
                        key={turn.key}
                        initial={reducedMotion || index === 0 ? false : { opacity: 0, x: -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.24 }}
                        className={cn("flex items-start gap-2.5", index > 0 && "ml-4 border-border/70 border-l pl-3")}
                      >
                        <SpeakerMark speaker={turn.speaker} />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {index === 0 && (
                              <span className="font-mono text-[10.5px] text-muted-foreground">{thread.tag}</span>
                            )}
                            <span className={cn("font-semibold", speakerClass(turn.speaker))}>{turn.speaker.name}</span>
                            {turn.chip && (
                              <span
                                className={cn(
                                  "rounded px-1.5 py-px font-medium text-[10px]",
                                  turn.chip.tone === "warn"
                                    ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                    : turn.chip.tone === "you"
                                      ? "bg-amber-500/10 text-amber-800 dark:text-amber-300"
                                      : "bg-teal-500/12 text-teal-700 dark:text-teal-300",
                                )}
                              >
                                {turn.chip.label}
                              </span>
                            )}
                            {index === 0 && thread.column && (
                              <span className="max-w-full truncate rounded bg-muted px-1.5 py-px text-[10px] text-foreground">
                                {thread.column}
                              </span>
                            )}
                          </div>
                          {turn.heading && <p className="font-medium text-foreground">{turn.heading}</p>}
                          {turn.before !== undefined && turn.after !== undefined && (
                            <p className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                              <Strike live={fresh && !reducedMotion}>{displayValue(turn.before)}</Strike>
                              <span className="text-muted-foreground">→</span>
                              <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                                {displayValue(turn.after)}
                              </span>
                            </p>
                          )}
                          {turn.text && (
                            <p
                              className={cn(
                                "leading-relaxed",
                                turn.speaker.kind === "you" ? "font-medium text-foreground" : "text-foreground/85",
                              )}
                            >
                              <TypeText text={turn.text} live={fresh && !reducedMotion} speed={190} />
                            </p>
                          )}
                          {turn.lines && turn.lines.length > 0 && (
                            <ul className="list-disc space-y-0.5 pl-4 text-foreground/85 leading-relaxed marker:text-muted-foreground/60">
                              {turn.lines.map((line) => (
                                <li key={line}>{line}</li>
                              ))}
                              {turn.more ? (
                                <li className="list-none text-muted-foreground">and {turn.more} more</li>
                              ) : null}
                            </ul>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </motion.article>
              );
            })
          ) : liveNow?.since !== undefined ? (
            <div className="divide-y divide-border/60">
              <WorkingTurn speaker={liveNow.speaker} still={reducedMotion} lines={3} />
              <WorkingTurn speaker={liveNow.speaker} still lines={2} />
            </div>
          ) : (
            <div className="flex min-h-[340px] flex-col items-center justify-center gap-2 text-center text-muted-foreground text-xs">
              {active ? (
                <span className="inline-flex items-center gap-2">
                  <PulseDot className="bg-teal-500" />
                  The agents are working on the open checks…
                </span>
              ) : (
                <p>No step was recorded here: no check needed an action.</p>
              )}
            </div>
          )}
          {/* the turn being worked out now, after the ones already recorded */}
          <AnimatePresence initial={false}>
            {liveNow?.since !== undefined && visibleThreads.length > 0 && !isRevealing && (
              <WorkingTurn key={liveNow.speaker.name} speaker={liveNow.speaker} still={reducedMotion} />
            )}
          </AnimatePresence>
        </div>

        {/* The agent at work now: what it is doing and for how long, then the last action it recorded */}
        {liveNow && (
          <div aria-live="polite" className="shrink-0 space-y-0.5 border-t bg-muted/20 px-4 py-2 text-xs">
            <div className="flex items-center gap-2.5">
              <WorkOrb step={liveNow.starting ? "boot" : "debate"} size={20} />
              <span className={cn("shrink-0 font-medium", speakerClass(liveNow.speaker))}>{liveNow.speaker.name}</span>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={liveNow.seq}
                  initial={reducedMotion ? false : { opacity: 0, y: 3 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0, y: -3 }}
                  transition={{ duration: 0.2 }}
                  className="min-w-0 flex-1 truncate text-foreground/85"
                >
                  <ShimmerText still={reducedMotion}>
                    {liveNow.retrying ? "A check refused its last action, trying another way" : liveNow.text}
                  </ShimmerText>
                </motion.span>
              </AnimatePresence>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {[liveNow.turn !== undefined ? `turn ${liveNow.turn}` : "", waited].filter(Boolean).join(" · ")}
              </span>
            </div>
            {liveNow.last && (
              <p className="truncate pl-[1.875rem] text-muted-foreground" title={liveNow.last}>
                Last action: {lowerFirst(liveNow.last)}
              </p>
            )}
          </div>
        )}
      </section>

      {/* RIGHT COLUMN: Live Relation Drawing (draws in parallel with the left Debate) */}
      <RolesDiagram
        artifacts={artifacts}
        events={events}
        active={active}
        paused={paused}
        reducedMotion={reducedMotion}
        follow={follow}
        stageId={stageId ?? state.stageId}
        compact
        highlightedColumn={highlightedColumn}
        replaySignal={sharedReplaySignal}
      />
    </div>
  );
}
