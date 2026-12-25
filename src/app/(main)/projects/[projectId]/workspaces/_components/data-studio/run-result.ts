import type { StudioSummary } from "@/lib/api/services/dsw";
import type { HswStudioSummary } from "@/lib/api/services/hsw/studio-summary";

import { objectionReply } from "../question-studio/plain-copy";
import { type OutcomeEvidence, outcomeHeadline } from "./sheet/finding-summary";
import { readinessGap } from "./sheet/readiness-names";

/** What a finished run came to, for the panel beside its steps. */
export interface RunResult {
  title: string;
  points: { text: string; careful?: boolean }[];
  next: { label: string; text: string; href: string };
}

/** Where the run leads: `made` when a run of the next stage already works on it. */
type Next = { href: string; label: string; made: boolean };

export function dataRunResult(
  summary: StudioSummary | null | undefined,
  links: OutcomeEvidence | null | undefined,
  next: Next,
): RunResult | null {
  if (!summary) return null;
  const { readiness } = summary.review;
  const { total, classified, open } = summary.diagnose;
  const points: RunResult["points"] = [];
  if (links) points.push({ text: `${outcomeHeadline(links)}.` });
  if (total === 0) points.push({ text: "The checks found no problem in the data." });
  else if (open === 0)
    points.push({ text: `${total === 1 ? "The one finding is" : `All ${total} findings are`} settled.` });
  else points.push({ text: `${classified} of ${total} findings are settled, ${open} left open.`, careful: true });
  for (const check of readiness.assessed ? readiness.tiers.flatMap((tier) => tier.checks) : []) {
    if (check.status === "blocked") points.push({ text: `${readinessGap(check.name)}.`, careful: true });
  }
  const level = readiness.assessed ? readiness.level?.toLowerCase() : null;
  return {
    title:
      level === "confirmation"
        ? "This data can test a hypothesis"
        : level === "analysis"
          ? "This data is ready for analysis"
          : "This data is ready to explore",
    points,
    next: {
      label: next.label,
      text: next.made
        ? "A hypothesis run already works on this data."
        : "Turn what this data shows into a question and hypotheses you can test.",
      href: next.href,
    },
  };
}

export function hypothesisRunResult(summary: HswStudioSummary | null | undefined, next: Next): RunResult | null {
  if (!summary) return null;
  const { critique } = summary.review;
  const named = (rival: boolean) =>
    summary.hypotheses.flatMap((item, i) => ((item.role === "rival") === rival ? [`H${i + 1}`] : []));
  const main = named(false);
  const rivals = named(true);
  const points: RunResult["points"] = [];
  if (main.length > 0) {
    points.push({
      text: `${main.join(" and ")} can be tested${rivals.length > 0 ? `, against ${rivals.join(" and ")} as the other explanation` : ""}.`,
    });
  }
  const answered = critique.objections.filter((item) => item.resolution?.outcome);
  const settled = answered.filter((item) => objectionReply(item.resolution?.outcome ?? "").settled).length;
  if (answered.length > 0) {
    points.push(
      settled === answered.length
        ? {
            text: `${settled === 1 ? "The one objection" : `All ${settled} objections`} of the reviewer ${settled === 1 ? "is" : "are"} settled.`,
          }
        : {
            text: `${settled} of ${answered.length} objections of the reviewer are settled, ${answered.length - settled} ${answered.length - settled === 1 ? "is" : "are"} not.`,
            careful: true,
          },
    );
  }
  if (critique.state?.toLowerCase() === "stale") {
    points.push({ text: "The reviewer has not read the last changes.", careful: true });
  }
  return {
    title:
      main.length === 1
        ? "The hypothesis is ready for its test design"
        : "The hypotheses are ready for their test design",
    points,
    next: {
      label: next.label,
      text: next.made
        ? "A design run already plans how to test it."
        : "Choose how to test the hypothesis on the rows kept aside.",
      href: next.href,
    },
  };
}
