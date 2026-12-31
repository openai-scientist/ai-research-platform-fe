import { findingWords } from "../../../_components/finding-words";
import { stripInternalIdsFromCopy, type TimelineItem, type ToolCardItem } from "./timeline-reducer";
import type { WorkflowPhaseKey } from "./workflow/types";

/* What the people and agents of a run did, for a reader who was not there: one line for each thing
   done, repeated work gathered under one line, and nothing that only the platform needs. */

export type ActivityRole = "agent" | "critic" | "system" | "you";

export interface ActivityRow {
  id: string;
  seq: number;
  role: ActivityRole;
  text: string;
  phase?: WorkflowPhaseKey;
  /** What each of the gathered steps was for; empty for a single step. */
  steps: string[];
}

/** Text the platform wrote for an agent. It carries the researcher's name in the record, but nobody typed it. */
export function isInternalWorkflowPrompt(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.includes("The question asked to the researcher:") ||
    trimmed.includes("The researcher's answer:") ||
    /^Run #\d+ ".*" starts\. Work from /i.test(trimmed) ||
    /^Work through the question stage\b/i.test(trimmed) ||
    /^Your independent analysis is locked:/i.test(trimmed) ||
    /^The Workspace's original inputs/i.test(trimmed) ||
    /^Work through (Understand|Survey|Diagnose|Treat|Explore|Verify|Validate|Handoff):/i.test(trimmed) ||
    /^Continue to (Understand|Survey|Diagnose|Treat|Explore|Verify|Validate|Handoff):/i.test(trimmed) ||
    /^Run Survey on this dataset:/i.test(trimmed) ||
    /^Complete Handoff:/i.test(trimmed) ||
    /^Propose missing column meanings, units and roles/i.test(trimmed) ||
    /^Use .+ and take it in through platform/i.test(trimmed)
  );
}

type Group = { one: string; many: (n: number) => string };

const LOOKUP: Group = { one: "Looked something up", many: (n) => `Looked up what is recorded, ${n} times` };
const ANALYSIS: Group = { one: "Ran an analysis", many: (n) => `Ran ${n} analyses` };
const NOTES: Group = { one: "Wrote a note of its own", many: (n) => `Wrote ${n} notes of its own` };

/** Tools that are used many times in a row: one line for all of them. */
const GROUPS: Record<string, Group> = {
  exec_command: ANALYSIS,
  question_run_code: ANALYSIS,
  critic_note: NOTES,
  question_read_fulltext: { one: "Read a paper in full", many: (n) => `Read papers in full, ${n} passages` },
  question_note_paper: { one: "Noted what a paper found", many: (n) => `Noted what the papers found, ${n} notes` },
  question_screen_round: { one: "Screened the papers", many: (n) => `Screened the papers, ${n} rounds` },
  critic_screen: { one: "Screened a paper independently", many: (n) => `Screened ${n} papers independently` },
  critic_expect: { one: "Named a study it expects to see", many: (n) => `Named ${n} studies it expects to see` },
  critic_disagree: { one: "Raised a point", many: (n) => `Raised ${n} points` },
  challenge_point: { one: "Raised a point", many: (n) => `Raised ${n} points` },
  challenge_score: { one: "Scored an item", many: (n) => `Scored ${n} items` },
  recheck_verdict: { one: "Judged an answer", many: (n) => `Judged ${n} answers` },
  record_finding_recheck: { one: "Answered a review point", many: (n) => `Answered the review, ${n} times` },
  data_assess_pattern: { one: "Assessed a pattern", many: (n) => `Assessed ${n} patterns` },
  data_add_pattern: { one: "Recorded a pattern", many: (n) => `Recorded ${n} patterns` },
};

const LOOKUPS = new Set([
  "challenge_read",
  "challenge_read_data",
  "context_index",
  "context_read",
  "context_search",
  "critic_assistant_work",
  "critic_columns",
  "critic_documents",
  "critic_library_findings",
  "critic_read_brief",
  "critic_read_document",
  "critic_screening_sample",
  "data_columns",
  "data_coverage",
  "data_documents",
  "data_eda",
  "data_findings",
  "data_load_outcome",
  "question_critic_object",
  "question_critic_read",
  "question_preview_handoff",
  "question_read_data",
  "question_read_papers",
  "question_review_work",
  "read_input",
  "read_review_feedback",
  "recheck_read",
  "study_record",
]);

/** Tools whose result the record writes again in words right after: the words are kept. */
const TOLD_BY_A_NOTE = new Set([
  "critic_conclude",
  "data_classify_finding",
  "data_confirm_role",
  "data_settle_timing",
  "data_wait_for_critique",
]);

const PLATFORM_NOTES =
  /^(Entered step \d|Entered phase |Context of \d+ sources? assembled|Outcome look recorded|Raw row output withheld)/i;

const JUDGED: Record<string, (what: string) => string> = {
  error: (what) => `${what}: an error in the data`,
  signal: (what) => `${what}: real, not an error`,
  unknown: (what) => `${what}: the cause is not known`,
};

/** "end_code is error", as the record keeps what was judged of a finding, in words. */
const judged = (text: string) =>
  text.replace(/^(The agent settled: )([a-z]+(?:_[a-z]+)*) is (error|signal|unknown)(?=;|$)/, (_, by, code, status) => {
    const said = findingWords(code);
    return `${by}${JUDGED[status](said === code ? code.replaceAll("_", " ") : said)}`;
  });

/** A sentence of the record without ids, timings and lists written as code. */
export function plainActivity(text: string): string {
  return stripInternalIdsFromCopy(
    judged(text)
      .replace(/\s·\s[\d.]+\s?(ms|s|min)\s*$/i, "")
      .replace(/\['?([^\]]*?)'?\]/g, (_, inner: string) => inner.replace(/'\s*,\s*'/g, ", "))
      .replace(/\bobject input:\S+|\brecord:\d+/g, ""),
  )
    .replace(/\s·\s*(Failed)?$/i, "")
    .trim();
}

/** What the researcher did with a question of the assistant: putting it off or handing it back is no answer. */
function answered(item: Extract<TimelineItem, { kind: "ask_question" }>): string {
  switch (item.responseKind) {
    case "defer":
      return `Put off for later: ${item.question}`;
    case "delegate":
      return `Left to the assistant: ${item.question}`;
    case "clarify":
      return `Asked back: ${item.answerText || item.question}`;
    default:
      return `Answered: ${item.answerText || item.question}`;
  }
}

const capital = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);
/** The studio calls this step Verify; the record says validate. */
const stepName = (key: string) => (/^validate$/i.test(key) ? "Verify" : capital(key.replaceAll("_", " ")));

function groupOf(tool: string): { key: string; group: Group } | null {
  if (LOOKUPS.has(tool)) return { key: "lookup", group: LOOKUP };
  const group = GROUPS[tool];
  return group ? { key: group.many(0), group } : null;
}

/** Rows of `items`, the first one first. `labelOf` names a tool in words. */
export function activityRows(items: readonly TimelineItem[], labelOf: (tool: ToolCardItem) => string): ActivityRow[] {
  const rows: (ActivityRow & { group?: string; many?: (n: number) => string; move?: boolean })[] = [];
  const push = (id: string, role: ActivityRole, text: string, phase?: WorkflowPhaseKey) => {
    const clean = plainActivity(text);
    if (!clean) return null;
    const last = rows.at(-1);
    if (last?.role === role && last.text === clean) return last;
    const row = { id, seq: 0, role, text: clean, phase, steps: [] as string[] };
    rows.push(row);
    return row as (typeof rows)[number];
  };
  /** One more step of a kind: added to the line of the same role, unless that role did something else since. */
  const gather = (id: string, role: ActivityRole, key: string, group: Group, why: string, phase?: WorkflowPhaseKey) => {
    const step = plainActivity(why);
    const last = rows.findLast((row) => row.role === role);
    if (last?.group === key && last.phase === phase) {
      if (step) last.steps.push(step);
      last.text = group.many(Math.max(last.steps.length, 2));
      return;
    }
    const row = push(id, role, step ? `${group.one}: ${step}` : group.one, phase);
    if (row) Object.assign(row, { group: key, steps: step ? [step] : [] });
  };

  for (const item of items) {
    if (item.kind === "system_job") {
      push(
        item.id,
        "system",
        item.detail ? `${item.label}. ${item.detail}` : item.label,
        item.artifactPhase ?? item.phase,
      );
      continue;
    }

    if (item.kind === "tool_card") {
      // read probes stopped by a guardrail say nothing of the work
      if (item.status === "refused" || item.status === "withheld" || TOLD_BY_A_NOTE.has(item.tool)) continue;
      const role = item.actor === "critic" ? "critic" : "agent";
      const phase = item.artifactPhase ?? item.phase;
      const why = item.subtitle && item.subtitle !== "Running…" ? item.subtitle : "";
      if (item.tool === "propose_phase_change") {
        const row = push(item.id, role, why ? `Finished the step: ${why}` : "Finished the step", item.phase ?? phase);
        if (row) row.move = true;
        continue;
      }
      const found = groupOf(item.tool);
      if (found) {
        const failed = item.status === "failed" ? " (failed)" : "";
        gather(item.id, role, found.key, found.group, plainActivity(why) + failed, phase);
        continue;
      }
      const label = labelOf(item);
      push(item.id, role, why && why !== label ? `${label}: ${why}` : label, phase);
      continue;
    }

    if (item.kind === "critic_card") {
      push(item.id, "critic", item.subtitle || item.title, item.artifactPhase);
      continue;
    }

    if (item.kind === "decision_note") {
      const text = item.detail ? `${item.title.replace(/\.$/, "")}: ${item.detail}` : item.title;
      const move = rows.findLast((row) => row.move);
      const summary = /^Summary of (?:\d+ )?(.+?)(?: — |: )([\s\S]+)$/.exec(text);
      if (summary) {
        // the agent's own request to move on says the same thing: one line for both
        if (move)
          Object.assign(move, { text: plainActivity(`Finished ${stepName(summary[1])}: ${summary[2]}`), move: false });
        else push(item.id, "agent", `Finished ${stepName(summary[1])}: ${summary[2]}`, item.phase);
        continue;
      }
      const entered = /^Entered phase \S+ from (\w+)/i.exec(text);
      if (entered && move) {
        move.text = move.text.replace(/^Finished the step/, `Finished ${stepName(entered[1])}`);
        move.move = false;
      }
      if (PLATFORM_NOTES.test(text)) continue;
      const sorted = /^The agent classified (\w+): (\w+)/i.exec(text);
      if (sorted) {
        const verdict = sorted[2] === "signal" ? "a real signal, kept" : sorted[2].replaceAll("_", " ");
        gather(
          item.id,
          "agent",
          "sorted",
          { one: "Sorted a finding", many: (n) => `Sorted ${n} findings` },
          `${stepName(sorted[1])}: ${verdict}`,
          item.phase,
        );
        continue;
      }
      const checking = /^The critic is checking your answer:?\s*([\s\S]*)$/i.exec(text);
      if (checking) {
        push(item.id, "critic", `Checking your answer to: ${checking[1]}`, item.phase);
        continue;
      }
      const stands =
        /^The critic found nothing that settles your answer:[\s\S]*?The answer stands as yours\.?\s*(?:Missing: )?([\s\S]*)$/i.exec(
          text,
        );
      if (stands) {
        push(item.id, "critic", `Your answer stands: nothing recorded settles it. ${stands[1]}`, item.phase);
        continue;
      }
      push(item.id, "agent", text, item.phase);
      continue;
    }

    if (item.kind === "approval_request" && item.state !== "open") {
      const verb = item.state === "approved" ? "Approved" : "Rejected";
      push(
        item.id,
        "you",
        `${verb}: ${item.title === "Phase transition" ? "move to the next step" : item.title}`,
        item.phase,
      );
      continue;
    }

    if (item.kind === "ask_question" && item.state === "answered") {
      push(item.id, "you", answered(item), item.phase);
      continue;
    }

    if (item.kind === "user_message") {
      const text = item.text.trim();
      if (text.startsWith("Your independent analysis is locked:")) {
        push(item.id, "critic", "Locked its own analysis before reading the agent's work", item.phase);
      } else if (!isInternalWorkflowPrompt(text)) {
        push(item.id, "you", text.replace(/\n(View|Dataset):\s*[\s\S]*$/i, ""), item.phase);
      }
    }
  }
  return rows.map(({ id, role, text, phase, steps }, index) => ({
    id,
    seq: index + 1,
    role,
    text,
    phase,
    steps: steps.length > 1 ? steps : [],
  }));
}
