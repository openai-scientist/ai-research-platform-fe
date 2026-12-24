import type { StudyRecordItem } from "@/lib/api/services/fetch-design";

import type { Actor } from "../design/design-meta";
import { plain } from "./execution-model";

export interface ActivityLine {
  seq: number;
  actor: Actor;
  text: string;
  at: string;
}

/** Records a person has no use for: bookkeeping of the agent. */
const SHOWN = ["execution.", "object.committed", "tool.finished", "message.done", "approval.", "rule."];

function actorOf(record: StudyRecordItem): Actor {
  if (record.kind === "execution.run_started" || record.kind === "execution.run_done") return "sandbox";
  if (record.actor.kind === "agent") return record.actor.label?.startsWith("critic") ? "critic" : "assistant";
  return record.actor.kind === "user" ? "you" : "platform";
}

/** The study record of the run as short lines, oldest first. */
export function activityLines(records: readonly StudyRecordItem[]): ActivityLine[] {
  return records.flatMap((record) => {
    const summary = record.payload.summary;
    if (record.kind === "execution.phase" || !SHOWN.some((kind) => record.kind.startsWith(kind))) return [];
    let text = typeof summary === "string" ? plain(summary) : "";
    if (record.kind === "execution.turn_asked") text = "Asked the assistant to look at the work.";
    if (!text) return [];
    text = text
      .replace(/ \(claim: \w+\)/, "")
      .replace(/\bsealed rows\b/g, "rows kept aside")
      .replace(/^\w/, (c) => c.toUpperCase());
    return [{ seq: record.seq, actor: actorOf(record), text, at: record.created_at }];
  });
}
