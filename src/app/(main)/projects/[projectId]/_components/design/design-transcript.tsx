"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { Check, CircleSlash, Wrench } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ThinkingOrb } from "thinking-orbs";

import { Button } from "@/components/ui/button";
import type { Design, StepReview, StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { AskButton } from "./design-ask";
import { problemCount, words } from "./design-labels";

/* What the agents said to each other, as they said it: every call an agent makes carries its words (a proposal
   with its reason and source, a note, a challenge with its target and weight, a critique item with the rule it
   breaks), so the record streams the debate itself, not the names of tools. */

export type Speaker = "methodologist" | "skeptic" | "critic" | "assistant";

const WHO: Record<Speaker, { name: string; short: string; tone: string; bubble: string }> = {
  methodologist: {
    name: "Methodologist",
    short: "Me",
    tone: "bg-blue-500/15 text-blue-700 ring-blue-500/30 dark:text-blue-300",
    bubble: "bg-blue-500/[0.06] ring-blue-500/20",
  },
  skeptic: {
    name: "Skeptic",
    short: "Sk",
    tone: "bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300",
    bubble: "bg-rose-500/[0.06] ring-rose-500/20",
  },
  critic: {
    name: "Independent critic",
    short: "Cr",
    tone: "bg-violet-500/15 text-violet-700 ring-violet-500/30 dark:text-violet-300",
    bubble: "bg-violet-500/[0.06] ring-violet-500/20",
  },
  assistant: {
    name: "Assistant",
    short: "As",
    tone: "bg-sky-500/15 text-sky-700 ring-sky-500/30 dark:text-sky-300",
    bubble: "bg-sky-500/[0.06] ring-sky-500/20",
  },
};

type Entry = {
  key: string;
  seq: number;
  at: string;
  who: Speaker;
  kind: "start" | "propose" | "note" | "challenge" | "critique" | "action" | "answer" | "typing";
  head: string;
  body?: string;
  meta?: string;
  weight?: "major" | "minor" | "fix" | "limit";
  refused?: boolean;
  running?: boolean;
  field?: string;
  value?: unknown;
};

/** Which agent a turn belongs to, or null when the turn is not part of this transcript. */
export type TurnFilter = (role: string, text: string) => Speaker | null;

/** The debate of the turns ``filter`` keeps, after ``sinceSeq``: what each agent said, in order. */
export function transcriptOf(
  records: StudyRecordItem[],
  live: Record<string, StreamDelta & { full: string }>,
  sinceSeq: number,
  filter: TurnFilter,
): { entries: Entry[]; running: boolean } {
  const speakerOf = new Map<string, Speaker>();
  const done = new Map<string, StudyRecordItem>();
  const ended = new Set<string>();
  for (const r of records) {
    if (r.kind === "tool.finished") done.set(String(r.payload.call_id), r);
    if (r.kind === "turn.finished") ended.add(String(r.payload.turn_id));
  }
  const entries: Entry[] = [];
  for (const r of records) {
    if (r.seq <= sinceSeq) continue;
    const p = r.payload;
    const turn = String(p.turn_id ?? "");
    if (r.kind === "turn.started") {
      const who = filter(String(p.role ?? ""), String(p.text ?? ""));
      if (!who) continue;
      speakerOf.set(turn, who);
      entries.push({
        key: `start-${r.seq}`,
        seq: r.seq,
        at: r.created_at,
        who,
        kind: "start",
        head: START[who],
      });
      continue;
    }
    const who = speakerOf.get(turn);
    if (!who) continue;
    if (r.kind === "tool.started") {
      const a = (p.arguments ?? {}) as Record<string, unknown>;
      const fin = done.get(String(p.call_id));
      // "withheld" ran and was kept: only its result did not go back to the agent
      const refused = fin ? fin.payload.status !== "ran" && fin.payload.status !== "withheld" : false;
      entries.push({
        ...toolEntry(String(p.tool ?? ""), a, String(p.title ?? ""), String(p.why ?? "")),
        key: String(p.call_id),
        seq: r.seq,
        at: r.created_at,
        who,
        refused,
        running: !fin,
      });
    } else if (r.kind === "message.done" && typeof p.text === "string" && p.text.trim()) {
      entries.push({
        key: `said-${r.seq}`,
        seq: r.seq,
        at: r.created_at,
        who,
        kind: "answer",
        head: "Sums up",
        body: p.text,
      });
    }
  }
  for (const [turn, who] of speakerOf) {
    const text = live[turn]?.full;
    if (text && !ended.has(turn)) {
      entries.push({
        key: `typing-${turn}`,
        seq: Number.MAX_SAFE_INTEGER,
        at: "",
        who,
        kind: "typing",
        head: "Writing",
        body: text,
      });
    }
  }
  const running = [...speakerOf.keys()].some((t) => !ended.has(t));
  return { entries, running };
}

const START: Record<Speaker, string> = {
  methodologist: "Reads the plan, part by part",
  skeptic: "Reads the methodologist's proposals",
  critic: "Reads the plan alone: not the chat, not the agents' reasoning",
  assistant: "Takes the failed dry run",
};

function shown(value: unknown): string {
  if (value == null) return "–";
  if (typeof value === "string") return words(value);
  if (Array.isArray(value)) return value.length > 3 ? `${value.length} items` : value.map((x) => shown(x)).join(", ");
  if (typeof value === "object") return JSON.stringify(value).slice(0, 160);
  return String(value);
}

function toolEntry(
  tool: string,
  a: Record<string, unknown>,
  title: string,
  why: string,
): Omit<Entry, "key" | "seq" | "at" | "who"> {
  switch (tool) {
    case "step_propose": {
      let value: unknown = a.value_json;
      try {
        value = JSON.parse(String(a.value_json));
      } catch {
        // the raw text is shown as it was written
      }
      return {
        kind: "propose",
        head: `Proposes ${words(String(a.field ?? "")).toLowerCase()}: ${shown(value)}`,
        body: String(a.reason ?? ""),
        meta: a.source ? `Source: ${String(a.source)}` : undefined,
        field: String(a.field ?? ""),
        value,
      };
    }
    case "step_note":
      return { kind: "note", head: "Notes", body: String(a.text ?? "") };
    case "step_challenge":
      return {
        kind: "challenge",
        head: `Challenges ${String(a.target ?? "the plan")
          // the whole plan is one step to the agent
          .replace(/^step$/, "the plan")
          // an address inside the record: "methodologist.proposals[0].note"
          .replace(/^methodologist\.proposals\b.*$/, "a proposal of the methodologist")
          .replace(/^methodologist\.\w+(\[\d+\].*)?$/, "what the methodologist said")
          .replace(/^part\./, "")
          .replace(/_/g, " ")}`,
        body: String(a.text ?? ""),
        weight: a.severity === "major" ? "major" : "minor",
        meta: why || undefined,
      };
    case "design_critique_note":
      return {
        kind: "critique",
        head: "Finds a problem",
        body: String(a.text ?? ""),
        weight: a.verdict === "limit" ? "limit" : "fix",
        meta: a.level_one ? `Rule at stake: ${words(String(a.level_one)).toLowerCase()}` : undefined,
      };
    case "design_fix_check":
      return {
        kind: "critique",
        head: a.resolved ? "Agrees the fix holds" : "Finds it not fixed yet",
        body: String(a.because ?? ""),
        weight: a.resolved ? undefined : "fix",
      };
    case "design_write_run_function":
      return {
        kind: "action",
        head: "Writes a new run function (waits for your approval)",
        body: String(a.why_text ?? why),
      };
    case "design_dry_run":
      return { kind: "action", head: "Starts the dry run again", body: why };
    case "design_dry_run_wait":
      return { kind: "action", head: "Waits for the dry run to end", body: why };
    default:
      return { kind: "action", head: title || tool.replace(/_/g, " "), body: why };
  }
}

function Avatar({ who }: { who: Speaker }) {
  return (
    <span
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-full font-semibold text-xs ring-1 ring-inset",
        WHO[who].tone,
      )}
      aria-hidden
    >
      {WHO[who].short}
    </span>
  );
}

const WEIGHT: Record<NonNullable<Entry["weight"]>, { label: string; tone: string }> = {
  major: { label: "Major", tone: "bg-rose-500/15 text-rose-800 dark:text-rose-200" },
  minor: { label: "Minor", tone: "bg-muted text-muted-foreground" },
  fix: { label: "Worth fixing", tone: "bg-rose-500/15 text-rose-800 dark:text-rose-200" },
  limit: { label: "A limit to state", tone: "bg-amber-500/15 text-amber-900 dark:text-amber-200" },
};

/** Points of one kind made one after the other are read as one list; everything else stands alone. */
const LISTED: readonly Entry["kind"][] = ["note", "challenge", "critique"];

type Spoken = { who: Speaker; at: string; blocks: Entry[][] };

/** The debate as turns of speech: who speaks is said once, and points of one kind under one another are one block. */
export function spokenIn(entries: readonly Entry[]): Spoken[] {
  const groups: Spoken[] = [];
  for (const e of entries) {
    const group = groups.at(-1);
    if (group?.who !== e.who) {
      groups.push({ who: e.who, at: e.at, blocks: [[e]] });
      continue;
    }
    const block = group.blocks.at(-1);
    if (block?.[0].kind === e.kind && LISTED.includes(e.kind)) block.push(e);
    else group.blocks.push([e]);
  }
  return groups;
}

function headOf(entries: readonly Entry[]): string {
  const n = entries.length;
  if (entries[0].kind === "note") return `${n} notes`;
  if (entries[0].kind === "critique") return `${n} points`;
  return `${n} challenges`;
}

function Weight({ weight }: { weight: NonNullable<Entry["weight"]> }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[11px]", WEIGHT[weight].tone)}>{WEIGHT[weight].label}</span>
  );
}

/** Several points of one kind, in one bubble. */
function Points({ entries }: { entries: readonly Entry[] }) {
  const heads = new Set(entries.map((e) => e.head));
  return (
    <div className={cn("flex w-full flex-col rounded-2xl px-3.5 py-2.5 text-sm ring-1", WHO[entries[0].who].bubble)}>
      <span className="font-medium">{headOf(entries)}</span>
      <ul className="divide-y divide-foreground/10">
        {entries.map((e) => (
          <li key={e.key} className="flex flex-col gap-1 py-2 last:pb-0.5">
            {(e.weight || heads.size > 1 || e.refused) && (
              <span className="flex flex-wrap items-center gap-1.5">
                {heads.size > 1 && <span className="font-medium text-[13px]">{e.head}</span>}
                {e.weight && <Weight weight={e.weight} />}
                {e.refused && <span className="text-[11px] text-muted-foreground">Not accepted</span>}
              </span>
            )}
            <p className="leading-relaxed">{e.body}</p>
            {e.meta && <span className="text-muted-foreground text-xs">{e.meta}</span>}
            {e.kind === "challenge" && (
              <span className="flex justify-end">
                <AskButton focus={{ kind: "challenge", label: e.head, text: e.body ?? "" }} label="Ask about it" />
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One thing an agent said or did. */
function Said({
  entry: e,
  check,
  over,
  onUse,
}: {
  entry: Entry;
  check?: StepReview["proposals"][number]["checks"];
  /** The debate has ended: a proposal can be used. */
  over: boolean;
  onUse?(field: string, value: unknown): void;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5 rounded-2xl px-3.5 py-2.5 text-sm ring-1", WHO[e.who].bubble)}>
      <div className="flex flex-wrap items-center gap-1.5">
        {e.kind === "action" && <Wrench className="size-3.5 text-muted-foreground" aria-hidden />}
        <span className="font-medium">{e.head}</span>
        {e.weight && (
          <span className={cn("rounded-full px-2 py-0.5 text-[11px]", WEIGHT[e.weight].tone)}>
            {WEIGHT[e.weight].label}
          </span>
        )}
        {e.running && e.kind !== "typing" && <ThinkingOrb state="working" size={20} aria-label="In progress" />}
        {e.refused && (
          <span className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            <CircleSlash className="size-3" aria-hidden /> Not accepted
          </span>
        )}
      </div>
      {e.body && e.kind !== "answer" && e.kind !== "typing" && <p className="leading-relaxed">{e.body}</p>}
      {(e.kind === "answer" || e.kind === "typing") && e.body && (
        <div className="prose prose-sm dark:prose-invert max-w-none">
          <Markdown remarkPlugins={[remarkGfm]}>{e.body}</Markdown>
        </div>
      )}
      {e.meta && <span className="text-muted-foreground text-xs">{e.meta}</span>}
      {/* a proposal the platform did not take has no verdict of its own */}
      {check && !e.refused && (
        <span className="flex flex-wrap items-center gap-1.5 text-xs">
          <span
            className={cn(
              "flex items-center gap-1 rounded-full px-2 py-0.5",
              check.valid
                ? "bg-emerald-500/12 text-emerald-800 dark:text-emerald-200"
                : "bg-rose-500/12 text-rose-800 dark:text-rose-200",
            )}
          >
            {check.valid ? <Check className="size-3" aria-hidden /> : <CircleSlash className="size-3" aria-hidden />}
            {check.valid ? "The plan stays valid with it" : (check.message ?? "Does not fit the plan")}
          </span>
          {Boolean(check.removes?.length) && (
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-emerald-800 dark:text-emerald-200">
              {problemCount("Solves", check.removes)}
            </span>
          )}
          {Boolean(check.adds?.length) && (
            <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-rose-800 dark:text-rose-200">
              {problemCount("Adds", check.adds)}
            </span>
          )}
        </span>
      )}
      {e.kind === "propose" && over && (
        <span className="flex flex-wrap items-center justify-end gap-2">
          <AskButton focus={{ kind: "proposal", label: e.head, text: e.body ?? "" }} label="Ask about it" />
          {onUse && !e.refused && check?.valid !== false && e.field && (
            <Button
              size="sm"
              className="h-7 bg-blue-600 text-white hover:bg-blue-700"
              onClick={() => onUse(e.field as string, e.value)}
            >
              <Check data-icon="inline-start" />
              Use it
            </Button>
          )}
        </span>
      )}
      {e.kind === "challenge" && (
        <AskButton focus={{ kind: "challenge", label: e.head, text: e.body ?? "" }} label="Ask about it" />
      )}
    </div>
  );
}

/** The debate of a stage, as it happens. ``review``: the latest review of the plan, for the code's check of each
    proposal; ``onUse``: the researcher uses a proposal. */
export function Transcript({
  title,
  records,
  live,
  sinceSeq,
  filter,
  review,
  editable,
  onUse,
  empty,
  side,
}: {
  title: string;
  records: StudyRecordItem[];
  live: Record<string, StreamDelta & { full: string }>;
  sinceSeq: number;
  filter: TurnFilter;
  review?: StepReview;
  editable?: boolean;
  onUse?(field: string, value: unknown): void;
  empty?: string;
  side?: ReactNode;
}) {
  const still = useReducedMotion();
  const { entries, running } = transcriptOf(records, live, sinceSeq, filter);
  if (!entries.length && !empty) return null;
  const checks = new Map((review?.proposals ?? []).map((p) => [p.field, p.checks]));
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-sm">{title}</h3>
        {running ? (
          <span className="flex items-center gap-1.5 text-sky-700 text-xs dark:text-sky-300">
            <span className="size-1.5 animate-pulse rounded-full bg-sky-500" /> Live
          </span>
        ) : (
          entries.length > 0 && <span className="text-muted-foreground text-xs">{entries.length} moves</span>
        )}
        <span className="ml-auto">{side}</span>
      </div>
      {!entries.length && <p className="text-muted-foreground text-sm">{empty}</p>}
      <ol className="flex flex-col gap-4">
        {spokenIn(entries).map((group) => {
          const { who, at, blocks } = group;
          const right = who === "skeptic";
          return (
            <motion.li
              key={blocks[0][0].key}
              initial={still ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 280, damping: 30 }}
              className={cn("flex gap-2.5", right && "flex-row-reverse")}
            >
              <Avatar who={who} />
              <div className={cn("flex min-w-0 max-w-[88%] flex-col gap-1.5", right && "items-end")}>
                <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
                  <span className="font-medium text-foreground">{WHO[who].name}</span>
                  {at && (
                    <time dateTime={at}>
                      {new Date(at).toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </time>
                  )}
                </span>
                {blocks.map((block) => {
                  const [e] = block;
                  if (e.kind === "start")
                    return (
                      <span key={e.key} className="text-muted-foreground text-sm italic">
                        {e.head}
                      </span>
                    );
                  if (block.length > 1) return <Points key={e.key} entries={block} />;
                  return (
                    <Said
                      key={e.key}
                      entry={e}
                      check={e.kind === "propose" && e.field ? checks.get(e.field) : undefined}
                      over={!running}
                      onUse={editable ? onUse : undefined}
                    />
                  );
                })}
              </div>
            </motion.li>
          );
        })}
      </ol>
    </section>
  );
}

/* ---- which turns belong to which stage ---------------------------------------------------------------------- */

/** The agents' review of this design's plan: the methodologist then the skeptic. */
export function reviewTurns(design: Design): TurnFilter {
  const tag = `[design ${design.id}]`;
  return (role, text) => {
    if (!text.startsWith(tag) || text.includes("\nProtocol:")) return null;
    return role === "critic" ? "skeptic" : "methodologist";
  };
}

/** The independent critic of this design. */
export function criticTurns(design: Design): TurnFilter {
  const tag = `[design ${design.id}]`;
  return (_role, text) => (text.startsWith(tag) && text.includes("\nProtocol:") ? "critic" : null);
}

/** The assistant fixing this design's failed dry run. */
export function fixTurns(design: Design): TurnFilter {
  return (_role, text) => (text.includes(`(id ${design.id}): [dry run failed]`) ? "assistant" : null);
}

/** Where the latest run of the turns ``filter`` keeps began: its transcript starts there. */
export function lastStart(records: StudyRecordItem[], filter: TurnFilter): number {
  const found = records.filter(
    (r) => r.kind === "turn.started" && filter(String(r.payload.role ?? ""), String(r.payload.text ?? "")),
  );
  const last = found.at(-1);
  return last ? last.seq - 1 : -1;
}
