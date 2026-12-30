"use client";

import { cn } from "cn";

import type { StudyRecordItem } from "@/lib/api/services/fetch-design";

import { decisionLabel } from "./design-labels";
import { ACTORS, type Actor } from "./design-meta";

/** The initials of the two agents of a step, which the page calls by their own names. */
const NAMED: Record<string, string> = { Methodologist: "Me", Skeptic: "Sk" };

function initialsOf(actor: Actor, name?: string): string {
  if (!name || name === ACTORS[actor].name) return ACTORS[actor].initials;
  if (actor !== "you") return NAMED[name] ?? ACTORS[actor].initials;
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
}

/** An actor as the run shows its agents: initials on a soft disc, in the actor's colour. */
export function ActorAvatar({
  actor,
  name,
  size = "md",
  className,
}: {
  actor: Actor;
  /** The name shown beside it, where the page gives the agent another one than its actor's. */
  name?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const meta = ACTORS[actor];
  return (
    <span
      title={name ?? meta.name}
      className={cn(
        "relative inline-grid shrink-0 place-items-center rounded-full font-semibold ring-1 ring-inset",
        meta.soft,
        meta.text,
        size === "sm" ? "size-5 text-[8.5px]" : "size-7 text-[10px]",
        className,
      )}
    >
      {initialsOf(actor, name)}
    </span>
  );
}

const TOOL_TITLES: Record<string, string> = {
  design_list: "Listed the designs",
  design_read: "Read the design",
  design_explain: "Looked up why a value was chosen",
  design_suggest: "Proposed a value",
  design_inputs: "Read the question and the data",
  design_create: "Drafted a plan",
  design_decide: "Settled part of the plan",
  design_compute: "Computed on the data",
  design_critique: "Asked for the independent review",
  design_own_method: "Wrote a method for the plan",
  design_request: "Asked another stage for more",
  design_record_answer: "Recorded your answer",
  design_write_report: "Wrote the report of the plans",
  answer_review: "Answered the review",
  propose_phase_change: "Moved to the next phase",
  ask_researcher: "Asked you a question",
  design_draft_answer: "Drafted an answer to a critique item",
  design_read_run_function: "Read the run function",
  design_write_run_function: "Wrote the run function",
  design_dry_run: "Started the dry run",
  design_critique_note: "Noted a problem",
  step_propose: "Proposed a decision",
  step_note: "Noted a risk",
  step_challenge: "Raised an objection",
  read_input: "Read a pinned input",
  show_researcher: "Showed you a note",
};

/** Long ids and hashes are never shown to people (they stay in the machine-readable plan): nothing to print. */
export const short = (_sha: unknown): string | null => null;

const STEP_TITLES: Record<string, string> = {
  data: "Read the twin data on the data host",
  sandbox: "Opened the sandbox",
  harness: "Ran the harness: fitted on the training folds",
  scorer: "Ran the scorer: scored and checked leakage",
};

/** What the dry-run step read and ran, line by line, by count and hash; never a row. */
export function stepEvidence(step: string, detail: Record<string, unknown> | undefined): string[] {
  if (!detail) return [];
  if (step === "data")
    return [
      `${String(detail.rows)} rows of the ${String(detail.part ?? "exploration part")}`,
      Array.isArray(detail.columns) ? `${detail.columns.length} columns: ${detail.columns.join(", ")}` : "",
      detail.outcome_shuffled_with_seed !== undefined
        ? `outcome shuffled with seed ${String(detail.outcome_shuffled_with_seed)}`
        : "",
      detail.sealed_rows_untouched !== undefined
        ? `${String(detail.sealed_rows_untouched)} rows kept aside, never read`
        : "",
    ].filter(Boolean);
  if (step === "sandbox")
    return [
      `${String(detail.backend ?? "").replace("SandboxClient", "")} · network ${String(detail.network ?? "none")}`,
      String(detail.image ?? ""),
    ].filter((x) => x.trim() && x.trim() !== "·");
  return [
    String(detail.script ?? step) === "harness.py"
      ? "The platform's harness, checked"
      : "The platform's scorer, checked",
  ];
}

interface Said {
  text: string;
  status?: string;
  bad?: boolean;
  lines?: string[];
  /** The points a review wrote, each with what it is about. */
  notes?: { about: string; text: string }[];
}

const ANSWERED: Record<string, string> = { fixed: "fixed", disagree: "disagreed", limit: "accepted as a limit" };

/** What a record says, in English, with the evidence it carries (hashes, counts), never a row. */
export function describe(record: StudyRecordItem): Said | null {
  const p = record.payload;
  const tool = String(p.tool ?? "");
  switch (record.kind) {
    case "turn.started":
      return { text: "Started a turn", lines: short(p.input_sha256) ? [`input sha256 ${short(p.input_sha256)}`] : [] };
    case "tool.started":
      return { text: TOOL_TITLES[tool] ?? tool.replaceAll("_", " ") };
    case "tool.finished":
      return {
        text: TOOL_TITLES[tool] ?? tool.replaceAll("_", " "),
        // that a step went well needs no word
        status: ["ran", "done", undefined].includes(p.status as string | undefined) ? undefined : String(p.status),
        bad: p.status === "error",
        lines: [
          [
            p.duration_ms ? `${String(p.duration_ms)} ms` : null,
            short(p.sent_sha256) && `result ${short(p.sent_sha256)}`,
          ]
            .filter(Boolean)
            .join(" · "),
        ].filter(Boolean),
      };
    case "message.done":
      // the answer is markdown: its marks are dropped for this one-line preview
      return {
        text: "Answered",
        lines: [
          String(p.text ?? "")
            .replace(/[*_`#>|]+/g, "")
            .slice(0, 240),
        ],
      };
    case "turn.finished":
      if (p.status === "failed" || p.status === "interrupted") return { text: "Did not finish" };
      return { text: p.status === "cancelled" ? "Stopped" : "Turn finished" };
    case "design.decided":
      return { text: "Decisions saved" };
    case "design.deviation":
      return { text: "Changed a default of the standard, with a reason" };
    case "design.statement":
      return { text: "Wrote the statement" };
    case "design.run_function":
      return {
        text: p.by === "platform" ? "Went back to the platform's run function" : "Wrote a run function",
        lines: short(p.sha256) ? [`run function sha256 ${short(p.sha256)}`] : [],
      };
    case "design.suggested":
      return {
        text: `Proposed: ${decisionLabel(String(p.field ?? "")).toLowerCase()}`,
        lines: p.why ? [String(p.why)] : [],
      };
    case "design.dry_run_started":
      return { text: "Dry run started", lines: p.attempt ? [`attempt ${String(p.attempt)}`] : [] };
    case "design.dry_run_step": {
      const step = String(p.step ?? "");
      return {
        text: STEP_TITLES[step] ?? String(p.summary ?? step),
        lines: stepEvidence(step, p.detail as Record<string, unknown> | undefined),
      };
    }
    case "design.dry_run": {
      const dry = (p.dry_run ?? {}) as { status?: string; estimate_seconds?: number };
      return { text: "Dry run ended", status: dry.status ?? "ended", bad: dry.status !== "passed" };
    }
    case "design.critique": {
      const items = Array.isArray(p.items) ? p.items.length : 0;
      const read = (p.read ?? {}) as { sha256?: string; characters?: number };
      return {
        text: p.independent
          ? `Read the plan and wrote ${items} ${items === 1 ? "note" : "notes"}`
          : "No independent model: recorded as a limit",
        bad: !p.independent,
        notes: Array.isArray(p.items)
          ? p.items.map((item) => ({ about: String(item?.ref ?? ""), text: String(item?.text ?? "") }))
          : [],
        lines: short(read.sha256)
          ? [`read the plan: ${String(read.characters ?? "")} characters, sha256 ${short(read.sha256)}`]
          : [],
      };
    }
    case "design.critique_answered":
      return { text: "Answered a critique point", status: ANSWERED[String(p.resolution)] };
    case "design.assigned":
      return { text: "Assigned the question" };
    case "object.created":
      return { text: `Version ${String(record.version ?? "")} created` };
    case "object.proposed":
      return { text: `Version ${String(record.version ?? "")} submitted for approval` };
    case "object.approved":
      return { text: `Version ${String(record.version ?? "")} approved` };
    case "object.rejected":
      return { text: `Version ${String(record.version ?? "")} returned`, bad: true };
    case "object.committed":
      return { text: `Version ${String(record.version ?? "")} locked` };
    default:
      return null;
  }
}

const NOTE_TOOL = "design_critique_note";

/** The tools an assistant calls once per point, many times in a row, and what the points are called together. */
const POINT_TOOLS: Record<string, (count: number) => string> = {
  step_note: (count) => (count === 1 ? "Noted a risk" : `Noted ${count} risks`),
  step_challenge: (count) => (count === 1 ? "Raised an objection" : `Raised ${count} objections`),
};

/**
 * The rows of the activity list: one for a tool call, not one when it starts and one when it ends, and one for all
 * the points an assistant writes in a row, naming each. The points of the independent review are counted while it is
 * written; once it is recorded, its own row names them.
 */
export function designActivity(records: readonly StudyRecordItem[]): { record: StudyRecordItem; said: Said }[] {
  const callOf = (record: StudyRecordItem) => (record.payload.call_id ? String(record.payload.call_id) : null);
  const ended = new Set(records.filter((r) => r.kind === "tool.finished").map(callOf));
  // what a call was given stands on the record of its start
  const givenTo = new Map(
    records
      .filter((r) => r.kind === "tool.started")
      .map((r) => [callOf(r), (r.payload.arguments ?? {}) as { text?: unknown }]),
  );
  const rows: { record: StudyRecordItem; said: Said }[] = [];
  // where the points noted since the last review stand in the list, and how many they are
  let at = -1;
  let count = 0;
  for (const record of records) {
    const call = callOf(record);
    if (record.kind === "tool.started" && call && ended.has(call)) continue;
    if (record.kind === "tool.finished" && record.payload.tool === NOTE_TOOL && record.payload.status !== "error") {
      count += 1;
      if (at < 0) at = rows.length;
      const row = { record, said: { text: `Noted ${count} ${count === 1 ? "point" : "points"} so far` } };
      rows[at] = row;
      continue;
    }
    const said = describe(record);
    if (!said) continue;
    const tool = String(record.payload.tool ?? "");
    const points = record.kind === "tool.finished" && !said.bad ? POINT_TOOLS[tool] : undefined;
    if (points) {
      const text = givenTo.get(call)?.text;
      const last = rows.at(-1);
      const before = last?.record.kind === "tool.finished" && last.record.payload.tool === tool && !last.said.bad;
      const notes = [...((before && last.said.notes) || []), { about: "", text: String(text ?? "") }];
      const row = { record, said: { text: points(notes.length), notes } };
      if (before) rows[rows.length - 1] = row;
      else rows.push(row);
      continue;
    }
    if (record.kind === "design.critique" && at >= 0) {
      rows.splice(at, 1);
      at = -1;
      count = 0;
    }
    rows.push({ record, said });
  }
  return rows;
}
