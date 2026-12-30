import type { StudyRecordItem } from "@/lib/api/services/fetch-design";

import type { Actor } from "../design/design-meta";
import { plain } from "./execution-model";

export interface ActivityLine {
  seq: number;
  actor: Actor;
  /** Who, when a person did it. */
  by: string | null;
  text: string;
  at: string;
}

type Payload = StudyRecordItem["payload"];

const said = (value: unknown) => (typeof value === "string" ? plain(value).replace(/[\s.]+$/, "") : "");
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const partOf = (p: Payload) => (p.part === "sealed" ? "the rows kept aside" : "the development rows");

/** What the platform asks the assistant to look at, by the moment it asks. */
const MOMENTS: Record<string, string> = {
  developed: "Asked the assistant to look at the first results.",
  read: "Asked the assistant to look at the final results.",
  reviewed: "Asked the assistant to answer the reviewer.",
};

/** A look the assistant or the reviewer took; what they write has a record of its own. */
function lookedAt(summary: string): string {
  const what = summary.match(/^Done: Read (?:study\s+)?(.*?)\s*\(\d+ ms\)/)?.[1];
  if (what === "result") return "Looked at the results.";
  if (what?.startsWith("paper")) return `Looked at ${what}.`;
  if (what === "designs" || what === "study designs") return "Looked at the design.";
  return what === "the work" ? "Read the work." : "";
}

/** What each kind of record says to a reader; an empty text is not shown. */
const LINES: Record<string, (p: Payload, critic: boolean) => string> = {
  "execution.phase": () => "",
  "execution.review_asked": () => "Asked for an independent review.",
  "execution.run_started": (p) =>
    p.fork
      ? `Started an extra check on ${partOf(p)}: ${said(p.fork).replaceAll("_", " ")}.`
      : `Started the test on ${partOf(p)}.`,
  "execution.run_done": (p) => {
    if (p.failure) return `The test on ${partOf(p)} did not finish.`;
    const items = (p.result as { items?: unknown[] } | undefined)?.items?.length;
    return `Finished the test on ${partOf(p)}${items ? `: ${count(items, "comparison")} recorded` : ""}.`;
  },
  "execution.seal_opened": () => "Opened the rows kept aside, once.",
  "execution.read": () => "Read the results by the locked rules.",
  "execution.turn_asked": (p) => MOMENTS[String(p.moment)] ?? "Asked the assistant to look at the work.",
  "execution.analysis": (p) =>
    said(p.purpose) ? `Ran an analysis of its own: ${said(p.purpose)}.` : "Ran an analysis of its own.",
  "execution.request": (p) => (said(p.what) ? `Asked for a change of the design: ${said(p.what)}.` : ""),
  "execution.conclusion_drafted": () => "Drafted a conclusion for the researcher to check.",
  "execution.critique": (p) => {
    const points = Array.isArray(p.points) ? p.points.length : null;
    if (points === null) return "Reviewed the work.";
    return points ? `Reviewed the work and raised ${count(points, "point")}.` : "Reviewed the work: nothing to raise.";
  },
  "execution.deviation": (p) => `Recorded a departure from the plan${said(p.what) ? `: ${said(p.what)}` : ""}.`,
  "execution.conclusion": () => "Saved a conclusion.",
  "execution.initial_conclusion": () => "Saved a first conclusion, with the rows kept aside still closed.",
  "execution.round_two_approved": () => "Approved a second round.",
  "tool.finished": (p) => lookedAt(String(p.summary ?? "")),
  // the review itself has a line
  "message.done": (_, critic) => (critic ? "" : "Wrote an answer: read it in Ask the assistant."),
  "rule.look_recorded": () => "",
};

/** Other records worth a line, in the words the backend gave them. */
const SHOWN = ["execution.", "object.committed", "approval.", "rule."];

function actorOf(record: StudyRecordItem): Actor {
  if (record.kind === "execution.run_started" || record.kind === "execution.run_done") return "sandbox";
  if (record.actor.kind === "agent") return record.actor.label?.startsWith("critic") ? "critic" : "assistant";
  return record.actor.kind === "user" ? "you" : "platform";
}

/** The study record of the run as short lines, oldest first. */
export function activityLines(records: readonly StudyRecordItem[]): ActivityLine[] {
  const lines: ActivityLine[] = [];
  for (const record of records) {
    const actor = actorOf(record);
    const known = LINES[record.kind];
    let text = known?.(record.payload, actor === "critic") ?? "";
    if (!known && SHOWN.some((kind) => record.kind.startsWith(kind))) {
      const summary = record.payload.summary;
      text = (typeof summary === "string" ? plain(summary) : "")
        .replace(/\bsealed rows\b/g, "rows kept aside")
        .replace(/^Research package: /, "Assembled the package: ")
        .replace(/^\w/, (c) => c.toUpperCase());
    }
    const last = lines.at(-1);
    // the same look twice in a row is one
    if (!text || (last?.actor === actor && last.text === text)) continue;
    lines.push({ seq: record.seq, actor, by: record.actor.user_id, text, at: record.created_at });
  }
  return lines;
}
