import type { TimelineItem } from "../data-studio/timeline-reducer";

const HSW_STEPS = ["Context", "Question", "Literature", "Synthesis", "Hypothesis", "Critique", "Handoff"];

export function hswStepLabel(raw: string) {
  const key = raw
    .replace(/^\d+\s+/, "")
    .trim()
    .toLowerCase();
  const index = HSW_STEPS.findIndex((label) => label.toLowerCase() === key);
  return index < 0 ? raw : `${String(index + 1).padStart(2, "0")} ${HSW_STEPS[index]}`;
}

/** Correct shared DSW display labels only at the HSW boundary; decision IDs and payloads stay intact. */
export function adaptHswGate(item: TimelineItem): TimelineItem {
  if ((item.kind !== "approval_request" && item.kind !== "tool_card") || item.tool !== "propose_phase_change")
    return item;
  const title = item.title.replace(/^Move to (.+)$/, (_, target: string) => `Move to ${hswStepLabel(target)}`);
  if (item.kind === "tool_card" || !item.preview) return { ...item, title };
  return {
    ...item,
    title,
    preview: {
      ...item.preview,
      fromPhase: item.preview.fromPhase ? hswStepLabel(item.preview.fromPhase) : undefined,
      toPhase: item.preview.toPhase ? hswStepLabel(item.preview.toPhase) : undefined,
    },
  };
}
