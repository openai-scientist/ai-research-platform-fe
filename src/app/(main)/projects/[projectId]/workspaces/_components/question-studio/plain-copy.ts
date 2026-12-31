import type { HswStudioReview } from "@/lib/api/services/hsw";

import { findingWords } from "../../../_components/finding-words";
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

/** A unit as it is said after an amount: "1 exam score point per study hour", "2 exam score points per study hour". */
export function unitAfter(value: number | string | null | undefined, unit: string): string {
  if (Number(value) !== 1) return unit;
  return unit.replace(/^((?:[\w-]+ )*?[a-z]{2,}[^s\W])s(?= (?:per|of|in|on)\b| *$)/i, "$1");
}

/** What the agents and the platform wrote for the record, with every internal id and field name said in words. */
export function reviewCopy(text: string): string {
  return (
    stripInternalIdsFromCopy(
      // first: how many papers a note names is lost once their ids are words
      findingWords(text)
        .replace(/\b(\d+) of five items unanswered\b/i, "Ethics questions without an answer: $1 of 5")
        .replace(
          /^(\d+) objections are not answered$/i,
          (_, n: string) =>
            `${n} of the open objections ${n === "1" ? "is serious and needs" : "are serious and need"} an answer`,
        )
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
      // the name of a stop only points the agent at its question
      .replace(/\s*\(stop [a-z_]+\)/g, "")
      .replace(/\bis not handed on yet\b/gi, "has not been handed off yet")
      .replace(/\brefuted_if\b/g, "refutation")
      .replace(/\b(in|ex)clude_(\d+)\b/g, "$1clusion rule $2")
      .replace(/([.!?]):(?=\s)/g, "$1")
      .replace(/\bsesoi is null\b/gi, "no minimum effect was set")
      .replace(/\bprediction(?: is)?\s*!=\s*0\b(?!\.\d)/gi, "prediction is nonzero")
      .replace(/([.!?;]\s+)the (source|review|run|record|decision|finding|pattern)\b/g, "$1The $2")
  );
}

const OPEN_CHECKS: Record<string, string> = {
  appraised: "Nobody has rated how reliable these studies are, so weigh what they say with care.",
  evidence: "The reading of the studies was not finished, so something relevant may be missing.",
  grounded: "Part of this does not rest on a study that was checked.",
  novelty: "It is not known whether someone has already answered this.",
  threats: "What could distort the result is not written down for every question.",
  look: "It is not clear whether a hypothesis was written before or after looking at the data.",
  prediction: "A result may be hard to call for or against the hypothesis.",
  falsifiable: "No result was agreed on that would count against the hypothesis.",
  tested: "Design has to choose the test itself.",
  magnitude: "A result can show a direction, but not whether the effect is large enough to matter.",
  challenged: "A doubt of the reviewer has no answer yet. Read it before you design the test.",
  critique: "The reviewer has not read the version that is handed off.",
  ethics: "Some ethics questions have no answer yet.",
};

/** What an open check means for whoever uses the result, where that can be said for every study. */
export function openCheckMeaning(name: string): string | null {
  return OPEN_CHECKS[name] ?? null;
}

/** The field a study is about. It is often a typed answer to "is this about …?", so the "Yes," goes. */
export function plainDomain(domain: string | null | undefined): string | null {
  const text = (domain ?? "")
    .trim()
    .replace(/^(?:yes|yeah|yep|correct|right|ok(?:ay)?|sure|confirmed?)\b[\s,.:;!–—-]*/i, "")
    .trim();
  return text ? sentence(text) : null;
}

const TERMS: readonly [RegExp, string][] = [
  [/\bRMSE\b/, "RMSE is the typical size of a prediction error, in the units of the outcome. Lower is better."],
  [/\bMAE\b/, "MAE is the average size of a prediction error, in the units of the outcome. Lower is better."],
  [/(?:\bR²|\bR\^2|\bR-squared\b)/i, "R² is the share of the differences in the outcome a model explains, up to 1."],
  [/\bAUC\b/, "AUC says how well a model tells two groups apart: 0.5 is chance, 1 is perfect."],
  [/\bheld[- ]out\b|\bholdout\b/i, "Held-out rows are the ones kept aside, not used to find the pattern."],
  [/\bSESOI\b/, "SESOI is the smallest effect that would matter to you."],
];

/** The research terms in these texts, each in one plain sentence. */
export function termNotes(texts: readonly string[]): string[] {
  const text = texts.join(" ");
  return TERMS.flatMap(([term, note]) => (term.test(text) ? [note] : []));
}

const STEPS = "Context|Question|Literature|Synthesis|Hypothesis|Critique|Handoff";

/**
 * A limitation as the reader needs it: the step it comes from and what is missing. The record files it as
 * `Step: goal: the whole rule (fail: what is missing)`, and the rule says nothing about this study.
 */
export function plainLimitation(text: string): { step: string | null; text: string } {
  const [, step = null, body] = new RegExp(`^(?:(${STEPS})\\s*:\\s*)?([\\s\\S]+)$`, "i").exec(text.trim()) ?? [];
  const missing = /\((?:fail|left open|not met)\s*:\s*([\s\S]+?)\)?\s*$/i.exec(body ?? "")?.[1];
  const said = reviewCopy(missing ?? body ?? "")
    .replace(/^Challenge point \d+ remains/i, "One point of the reviewer remains")
    .trim();
  return { step, text: sentence(said) };
}

/** A line of the research canvas without the platform's own notation. */
export function canvasCopy(text: string): string {
  if (/\((?:fail|left open|not met)\s*:/i.test(text)) return plainLimitation(text).text;
  return sentence(
    reviewCopy(
      (plainDomain(text) ?? text)
        .replace(/^data version\s+[a-z]+-[a-f0-9]+(?:@\d+)?\s*,?\s*/i, "")
        .replace(/\b(?:Yes|Correct|Right|OK(?:ay)?),\s+(?=[a-z])/, "")
        .replace(
          /^([A-Za-z][\w -]{1,40}) in ([A-Z][^:]+?)\.?$/,
          (_, unit: string, group: string) => `${group}. The unit of study is one ${unit.toLowerCase()}.`,
        )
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
  limit: { label: "Kept as a limitation", settled: false },
  disagree: { label: "Not settled: the agent disagrees", settled: false },
};

/** How an objection was answered. Only a fix settles it; the other answers leave something for the reader to weigh. */
export function objectionReply(outcome: string): { label: string; settled: boolean } {
  return REPLIES[outcome.trim().toLowerCase()] ?? { label: sentence(outcome.replaceAll("_", " ")), settled: false };
}
