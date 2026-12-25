import type { HswStudioReview } from "@/lib/api/services/hsw";

import { stripInternalIdsFromCopy } from "../data-studio/timeline-reducer";

const RECORD_NAMES: Record<string, string> = {
  sourcecard: "the source",
  challengecheck: "the review",
  run: "the run",
  question: "the question",
  hypothesis: "the hypothesis",
  protocol: "the protocol",
  decision: "the decision",
  pattern: "the pattern",
  finding: "the finding",
};

const sentence = (text: string) => text.replace(/^[a-z]/, (c) => c.toUpperCase());

/** What the agents and the platform wrote for the record, with every internal id and field name said in words. */
export function reviewCopy(text: string): string {
  return stripInternalIdsFromCopy(
    text
      // an id in brackets only points at a record, the sentence reads without it
      .replace(/\s*\((?:[a-z]+-[a-f0-9]{8,}(?:@\d+)?(?:,\s*)?)+\)/gi, "")
      .replace(
        /\b(run|question|hypothesis|protocol|sourcecard|decision|challengecheck|analysis|pattern|finding|claim|card|job|step)-[a-f0-9]{8,}(?:@\d+)?\b/gi,
        (_, type: string) => RECORD_NAMES[type.toLowerCase()] ?? "the record",
      ),
  )
    .replace(/\bthe the\b/gi, "the")
    .replace(
      /\bthe challenge scored no (\d+) of what it was on\b/gi,
      "the independent challenge gave no score to $1 of the items it reviewed",
    )
    .replace(/\bthe record and the record\b/gi, "the records")
    .replace(/\brefuted_if\b/g, "refutation")
    .replace(/\b(in|ex)clude_(\d+)\b/g, "$1clusion rule $2")
    .replace(/([.!?]):(?=\s)/g, "$1")
    .replace(/\bsesoi is null\b/gi, "no minimum effect was set")
    .replace(/\bprediction(?: is)?\s*!=\s*0\b(?!\.\d)/gi, "prediction is nonzero")
    .replace(/([.!?;]\s+)the (source|review|run|record|decision|finding|pattern)\b/g, "$1The $2");
}

const STEPS = "Context|Question|Literature|Synthesis|Hypothesis|Critique|Handoff";

/**
 * A limitation as the reader needs it: the step it comes from and what is missing. The record files it as
 * `Step: goal: the whole rule (fail: what is missing)`, and the rule says nothing about this study.
 */
export function plainLimitation(text: string): { step: string | null; text: string } {
  const [, step = null, body] = new RegExp(`^(?:(${STEPS})\\s*:\\s*)?([\\s\\S]+)$`, "i").exec(text.trim()) ?? [];
  const missing = /\((?:fail|left open)\s*:\s*([\s\S]+?)\)?\s*$/i.exec(body ?? "")?.[1];
  const said = reviewCopy(missing ?? body ?? "")
    .replace(/^Challenge point \d+ remains/i, "One point of the reviewer remains")
    .trim();
  return { step, text: sentence(said) };
}

/** A line of the research canvas without the platform's own notation. */
export function canvasCopy(text: string): string {
  if (/\((?:fail|left open)\s*:/i.test(text)) return plainLimitation(text).text;
  return sentence(
    reviewCopy(
      text
        .replace(/^data version\s+[a-z]+-[a-f0-9]+(?:@\d+)?\s*,?\s*/i, "")
        .replace(/^if A:\s*/i, "If the hypothesis holds: ")
        .replace(/^if B:\s*/i, "If it does not hold: "),
    ),
  );
}

/** Where the ethics questions stand, or why the study does not need them. */
export function ethicsStatus(review: HswStudioReview | null | undefined): {
  needed: boolean;
  open: number;
  text: string;
} | null {
  const items = review?.ethics?.items ?? [];
  if (items.length === 0) return null;
  const check = (review?.exit_requirements ?? [])
    .flatMap((step) => step.checks)
    .find((item) => item.name === "ethics" && item.state === "na");
  if (check) return { needed: false, open: 0, text: check.why ? `Not needed: ${reviewCopy(check.why)}` : "Not needed" };
  const answered = items.filter((item) => item.answered || item.known).length;
  return { needed: true, open: items.length - answered, text: `${answered} of ${items.length} questions answered` };
}

const REPLIES: Record<string, { label: string; settled: boolean }> = {
  fixed: { label: "Fixed", settled: true },
  resolved: { label: "Fixed", settled: true },
  addressed: { label: "Fixed", settled: true },
  confirmed: { label: "Accepted, not solved", settled: false },
  limitation: { label: "Kept as a limitation", settled: false },
  disagree: { label: "Agent disagrees", settled: false },
};

/** How an objection was answered. Only a fix settles it; the other answers leave something for the reader to weigh. */
export function objectionReply(outcome: string): { label: string; settled: boolean } {
  return REPLIES[outcome.trim().toLowerCase()] ?? { label: sentence(outcome.replaceAll("_", " ")), settled: false };
}
