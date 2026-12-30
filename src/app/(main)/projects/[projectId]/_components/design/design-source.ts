import type { AskScreen, StudyRecordItem } from "@/lib/api/services/fetch-design";

import type { AssistantSource } from "./design-assistant";
import { PLATFORM, type RunConversation, SCREEN } from "./run-conversation";

/** What the person has open, in the words the assistant reads beside their question. */
export function screenWords(design: { id: string; title: string }, now: AskScreen | null): string {
  const lines = [`The researcher asks about the design "${design.title}" (id ${design.id}).`];
  if (!now) return lines[0];
  if (now.focus)
    lines.push(`They point at: ${now.focus.label}${now.focus.text ? `\n${now.focus.text.slice(0, 2000)}` : ""}`);
  lines.push(`They have this step open: ${now.stage_label ?? now.stage}.`);
  if (now.in_view?.length) lines.push(`In view: ${now.in_view.join("; ")}.`);
  if (now.shown?.length) lines.push(`Figures in view: ${now.shown.join("; ")}.`);
  if (now.unsaved?.length)
    lines.push(
      `Typed and not saved: ${now.unsaved.map((u) => `${u.field} from ${u.saved || "nothing"} to ${u.draft || "nothing"}`).join("; ")}.`,
    );
  if (now.waiting?.length) lines.push(`Waiting for them: ${now.waiting.join("; ")}.`);
  if (now.editable === false) lines.push("They can only read this design.");
  return lines.join("\n");
}

/**
 * The question a recorded turn was given, as the thread shows it; null when the turn is not part of this design's
 * conversation: a reading by the reviewers, or a question about another design asked before the Run had one thread.
 */
export function heardIn(text: string, design: { id: string; title: string }) {
  if (text.startsWith("[design ")) return null;
  if (text.startsWith(PLATFORM)) return { text: "Go on with the plan.", platform: true };
  if (text.startsWith("About the design ")) {
    const prefix = [
      `About the design "${design.title}" (id ${design.id}): `,
      `About the design "${design.title}": `,
    ].find((p) => text.startsWith(p));
    if (!prefix) return null;
    const words = text.slice(prefix.length).split(SCREEN)[0].trim();
    if (words.startsWith("[dry run failed]"))
      return { text: "The dry run failed. Find the cause and fix it.", platform: true };
    return { text: words, platform: false };
  }
  return { text: text.split(SCREEN)[0], platform: false };
}

export function designSource(
  conversation: RunConversation | null,
  design: { id: string; title: string },
): AssistantSource {
  return {
    ask: async (text, view, now) => {
      if (!conversation) throw new Error("The assistant works inside a run.");
      return conversation.ask(text, view || now?.focus ? screenWords(design, now) : null);
    },
    heard: (record: StudyRecordItem) => heardIn(String(record.payload.text), design),
    title: "Ask about this design",
    platformTitle: "Worked on the plan",
    help: "It works on the plan, says why it chose each part, and changes what you ask it to change. Your Project Manager still approves the plan.",
    suggestions: [
      "What did you choose for me, and why?",
      "What is the weakest point of this plan?",
      "What should my smallest difference be, and why?",
    ],
  };
}
