import type { StudioSummary } from "@/lib/api/services/dsw";
import type { HswStudioSummary } from "@/lib/api/services/hsw/studio-summary";

import { objectionCount } from "./handoff-brief";
import { type OutcomeEvidence, outcomeHeadline } from "./sheet/finding-summary";
import { readinessGap } from "./sheet/readiness-names";

/** What a finished run came to, for the panel beside its steps. */
export interface RunResult {
  title: string;
  points: { text: string; careful?: boolean }[];
  next: Next;
}

/** Where the run leads. With `onOpen` the button opens something here instead of going to `href`. */
interface Next {
  href: string;
  label: string;
  text: string;
  onOpen?: () => void;
  handoff?: { waiting: boolean };
}

export function dataRunResult(
  summary: StudioSummary | null | undefined,
  links: OutcomeEvidence | null | undefined,
  next: Next,
  /** A test read the rows kept aside already: they can confirm nothing new. */
  keptWasRead = false,
): RunResult | null {
  if (!summary) return null;
  const { readiness } = summary.review;
  const { total, classified, open } = summary.diagnose;
  const points: RunResult["points"] = [];
  if (links) points.push({ text: `${outcomeHeadline(links)}.` });
  if (total === 0) points.push({ text: "The checks found no problem in the data." });
  else if (open === 0)
    points.push({
      text: `${total === 1 ? "The one finding" : `All ${total} findings`} of the first checks ${total === 1 ? "is" : "are"} settled.`,
    });
  else
    points.push({
      text: `${classified} of ${total} findings of the first checks are settled, ${open} left open.`,
      careful: true,
    });
  for (const check of readiness.assessed ? readiness.tiers.flatMap((tier) => tier.checks) : []) {
    if (check.status === "blocked") points.push({ text: `${readinessGap(check.name)}.`, careful: true });
  }
  const level = readiness.assessed ? readiness.level?.toLowerCase() : null;
  return {
    title:
      level === "confirmation" && !keptWasRead
        ? "This data can test a hypothesis"
        : level === "analysis"
          ? "This data is ready for analysis"
          : "This data is ready to explore",
    points,
    next,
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
  const review = objectionCount(
    critique.objections.map((item) => ({ outcome: item.resolution?.outcome, dropped: Boolean(item.rejected_why) })),
  );
  if (review.total > 0)
    points.push(review.settled === review.total ? { text: review.text } : { text: review.text, careful: true });
  if (critique.state?.toLowerCase() === "stale") {
    points.push({ text: "The reviewer has not read the last changes.", careful: true });
  }
  return {
    title:
      main.length === 1
        ? "The hypothesis is ready for its test design"
        : "The hypotheses are ready for their test design",
    points,
    next,
  };
}
