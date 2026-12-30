"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { ExternalLink } from "lucide-react";

import type { Analysis, ExecutionDesign, PaperComparison } from "@/lib/api/services/fetch-execution";

import { ActorAvatar } from "../../design/design-agents";
import { papersReading, RELATIONS } from "../evidence";
import { byHypothesis, intervalText, itemText, memberTitle, plain, questionOfDesign } from "../execution-model";
import { HypothesisGroup } from "../hypothesis-group";
import { limitsOf } from "../limits-model";
import { idleReason } from "../plan-words";
import { byWeight, isOpen, type ReviewPoint, raised, wordsOf } from "../reviewer-model";
import { firstSentences } from "../short-text";
import { Chip, type ChipTone, Panel, when } from "../step-parts";
import { answersOf } from "./answer-panel";
import { Ask } from "./ask";
import { DetailsDialog } from "./details-dialog";
import type { StepProps } from "./step-props";

type Evidence = Pick<StepProps, "state" | "contents">;

const lines = "divide-y divide-border/70 border-border/70 border-t";
const line = "px-4 py-2.5 text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]";
const box = "divide-y divide-border/70 rounded-xl border border-border/75 bg-muted/15";

/* ---- what limits the result ---- */

export function LimitsPanel({ state, contents }: Evidence) {
  const designs = contents?.designs ?? [];
  const { shown, more, groups } = limitsOf(
    state,
    contents,
    answersOf({ state, contents }).map(({ member, answer, tag }) => ({
      tag,
      answer,
      statement: questionOfDesign(member, contents) ?? member.statement ?? memberTitle(member, contents),
    })),
  );
  if (!shown.length && !groups.length) return null;
  return (
    <Panel
      title="What limits this result"
      note={more > 0 ? `${more} more in Details` : undefined}
      aside={
        <>
          <Ask
            about="What limits this result"
            question="Which limits of this result matter most, how does each change what I may claim, and what could I do about them?"
          />
          {groups.length > 0 && (
            <DetailsDialog
              title="What limits this result"
              description="Everything the stages recorded, by what it is about."
            >
              {groups.map((g) => (
                <section key={g.key} className="flex min-w-0 flex-col gap-2">
                  <div>
                    <h3 className="font-medium text-foreground text-sm">{g.title}</h3>
                    <p className="text-muted-foreground text-xs">{g.note}</p>
                  </div>
                  <ul className="flex list-disc flex-col gap-1.5 pl-5 text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
                    {g.items.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                </section>
              ))}
              {state.requests.map((r) => (
                <section key={r.at} className="flex min-w-0 flex-col gap-1">
                  <h3 className="font-medium text-foreground text-sm">
                    Asked of {r.to === "design" ? "Design" : "Data"}
                  </h3>
                  <p className="text-foreground/90 text-sm leading-relaxed">{itemText(r.what, designs)}</p>
                  {r.why && r.why !== r.what && (
                    <p className="text-muted-foreground text-xs leading-relaxed">Why: {itemText(r.why, designs)}</p>
                  )}
                </section>
              ))}
            </DetailsDialog>
          )}
        </>
      }
      className="border-amber-500/40 bg-amber-500/[0.05] dark:border-amber-400/35"
      bodyClassName="p-0"
    >
      <ul className="divide-y divide-amber-500/20 border-amber-500/20 border-t">
        {shown.map((text) => (
          <li key={text} className={cn(line, "first-letter:uppercase")}>
            {text}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* ---- the reviewer ---- */

const ANSWERED = {
  fixed: "Fixed",
  limit: "Accepted as a limit",
  disagree: "Disagreed",
  mentioned: "Taken up",
} as const;

const shortOf = (point: ReviewPoint, designs: readonly ExecutionDesign[]) =>
  firstSentences(itemText(wordsOf(point), designs));

const pointQuestion = (point: ReviewPoint, designs: readonly ExecutionDesign[]) =>
  `The reviewer raised this: "${shortOf(point, designs)}" What does it mean, is it right, and how should I answer it?`;

/** Where the point stands: open, answered, or closed by the reviewer. */
function Standing({ point }: { point: ReviewPoint }) {
  if (point.closed) return <Chip tone="emerald">Closed by the reviewer</Chip>;
  if (point.answer) return <Chip tone={point.answer === "disagree" ? "sky" : "emerald"}>{ANSWERED[point.answer]}</Chip>;
  return <Chip tone="amber">Open</Chip>;
}

/** Where a warning about open points leads. */
export const REVIEWER_ID = "reviewer-points";

export function ReviewerPanel({ state, contents }: Evidence) {
  const designs = contents?.designs ?? [];
  const points = raised(state.reviews);
  if (!points.length) return null;
  const open = points.filter(isOpen).length;
  // what nobody has answered comes first
  const ordered = points.toSorted(byWeight);
  return (
    <div id={REVIEWER_ID} className="scroll-mt-4">
      <Panel
        title={
          <span className="flex flex-wrap items-center gap-2">
            <ActorAvatar actor="critic" size="sm" />
            Reviewer's points
            <Chip tone={open ? "amber" : "emerald"}>{open ? `${open} open` : "All answered"}</Chip>
          </span>
        }
        aside={
          <DetailsDialog
            title="What the reviewer raised"
            description="A second, independent AI read the work. Weigh each open point yourself."
          >
            <ol className="flex flex-col divide-y divide-border/70">
              {ordered.map((one) => (
                <li key={one.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-4 first:pt-0 last:pb-0">
                  <ActorAvatar actor="critic" size="md" />
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-foreground text-xs">Critic</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Ask about={shortOf(one, designs)} question={pointQuestion(one, designs)} />
                        <Standing point={one} />
                      </div>
                    </div>
                    <p className="text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
                      {itemText(wordsOf(one), designs)}
                    </p>
                    {one.harm && (
                      <p className="text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
                        Why it matters: {itemText(one.harm, designs)}
                      </p>
                    )}
                    {one.reason && (
                      <p className="rounded-lg bg-muted/50 px-3 py-2 text-foreground/90 text-xs leading-relaxed [overflow-wrap:anywhere]">
                        <span className="font-medium">
                          {one.by === "the researcher" ? "Your team answered" : "The assistant answered"}:
                        </span>{" "}
                        {itemText(one.reason, designs)}
                      </p>
                    )}
                    {one.why && (
                      <p className="text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
                        The reviewer said: {itemText(one.why, designs)}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </DetailsDialog>
        }
        bodyClassName="p-0"
      >
        <ul className={lines}>
          {ordered.map((one) => (
            <li key={one.id} className={cn(line, "flex items-start justify-between gap-3")}>
              <span className="flex min-w-0 flex-col items-start gap-1.5">
                {shortOf(one, designs)}
                <Standing point={one} />
              </span>
              <Ask about={shortOf(one, designs)} question={pointQuestion(one, designs)} />
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

/* ---- the other checks ---- */

function Paper({ paper }: { paper: PaperComparison }) {
  const relation = RELATIONS.find((r) => r.key === paper.relation) ?? RELATIONS[3];
  const title = paper.title ?? paper.paper;
  return (
    <li className="flex flex-col gap-1.5 px-4 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 basis-52 font-medium text-foreground text-sm leading-snug [overflow-wrap:anywhere]">
          {paper.doi ? (
            <a
              href={`https://doi.org/${paper.doi}`}
              target="_blank"
              rel="noreferrer"
              className="rounded-sm underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {title}
              <ExternalLink className="ml-1 inline size-3 text-muted-foreground" aria-label="Opens the paper" />
            </a>
          ) : (
            title
          )}
        </p>
        <Chip tone={relation.tone}>{relation.label}</Chip>
      </div>
      <p className="text-foreground/90 text-xs leading-relaxed">{paper.why}</p>
      {paper.quote && (
        <blockquote className="border-border border-l-2 pl-3 text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
          “{paper.quote.replace(/\s+/g, " ").trim()}”
          {paper.quote_checked === false && " (this quote was not found in the paper)"}
        </blockquote>
      )}
      {paper.risk_of_bias === "high" && (
        <p className="text-amber-800 text-xs dark:text-amber-300">High risk of bias: read it with care.</p>
      )}
    </li>
  );
}

type AnalysisItem = NonNullable<NonNullable<Analysis["result"]>["items"]>[number];

const itemValue = ({ estimate, low, high }: AnalysisItem) => {
  if (estimate === null) return "no number";
  return `${estimate.toFixed(2)}${low != null && high != null ? ` (interval: ${intervalText([low, high])})` : ""}`;
};

function AnalysisDetails({ analysis, designs }: { analysis: Analysis; designs: readonly ExecutionDesign[] }) {
  return (
    <li className="flex flex-col gap-2 px-4 py-3.5 text-xs">
      <p className="font-medium text-foreground text-sm leading-relaxed">{plain(analysis.purpose)}</p>
      {analysis.failure ? <p className="font-medium text-rose-700 dark:text-rose-300">This analysis failed.</p> : null}
      {analysis.result?.items?.map((item) => (
        <p key={item.label} className="flex flex-wrap justify-between gap-x-3 tabular-nums">
          <span className="min-w-0 text-muted-foreground">{itemText(item.label, designs)}</span>
          <span className="font-medium text-foreground">{itemValue(item)}</span>
        </p>
      ))}
      {analysis.result?.notes && (
        <p className="text-muted-foreground leading-relaxed">{plain(analysis.result.notes)}</p>
      )}
      <p className="text-muted-foreground">
        {analysis.part === "sealed" ? "Rows kept aside" : "Development rows"} · {when(analysis.at)}
      </p>
    </li>
  );
}

function Check({
  title,
  chip,
  details,
  question,
  children,
}: {
  title: string;
  chip?: { label: string; tone: ChipTone };
  details?: ReactNode;
  question: string;
  children: ReactNode;
}) {
  return (
    <li className="grid @lg:grid-cols-[11rem_minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 px-4 py-3">
      <h4 className="font-medium text-foreground text-sm">{title}</h4>
      <div className="min-w-0 text-foreground/85 text-sm leading-relaxed [overflow-wrap:anywhere]">{children}</div>
      <div className="flex flex-wrap items-start gap-2 justify-self-end">
        <Ask about={title} question={question} />
        {chip && <Chip tone={chip.tone}>{chip.label}</Chip>}
        {details}
      </div>
    </li>
  );
}

/** What was checked beside the main result, a line each. */
export function ChecksPanel({ state, contents }: Evidence) {
  const designs = contents?.designs ?? [];
  const members = state.family?.members ?? [];
  const forks = state.reading?.forks ?? [];
  const compared = forks.filter((f) => f.holds !== null);
  const held = compared.filter((f) => f.holds).length;
  // a check that compared nothing is said once when two designs asked for it
  const idle = [
    ...new Map(
      forks
        .filter((f) => f.holds === null)
        .map((f) => [`${f.name}|${f.why}`, { name: f.name, why: f.why ? idleReason(itemText(f.why, designs)) : null }]),
    ).values(),
  ];
  const papers = contents?.literature ?? [];
  const { analyses, requests } = state;
  if (!forks.length && !papers.length && !analyses.length && !requests.length) return null;
  const first = analyses.find((a) => a.result?.items?.length)?.result?.items?.[0];
  const heldText =
    compared.length === 1
      ? `The finding ${held ? "stays the same" : "changes"} in the one that could be compared.`
      : `The finding stays the same in ${held} of the ${compared.length} that could be compared.`;
  return (
    <Panel bodyClassName="@container p-0" className="bg-muted/30">
      <ul className="divide-y divide-border/70">
        {forks.length > 0 && (
          <Check
            title="Checks in the plan"
            question="Explain the extra checks in the plan: what did each one change, does the finding hold, and what if one could not be compared?"
            chip={
              compared.length
                ? held === compared.length
                  ? { label: "Finding holds", tone: "emerald" }
                  : { label: "Finding changes", tone: "amber" }
                : undefined
            }
          >
            {compared.length > 0 && <p>{heldText}</p>}
            {idle.map(({ name, why }) => (
              <p key={`${name}|${why}`}>
                <span className="inline-block first-letter:uppercase">{name}</span>:{" "}
                {why ?? "it could not be compared with the main result."}
              </p>
            ))}
          </Check>
        )}
        {papers.length > 0 && (
          <Check
            title="Papers read"
            question="How does my result compare with the papers that were read: which agree, which do not, and why might they differ?"
            details={
              <DetailsDialog
                title="Papers read"
                description="Compared by the assistant. Check a paper before you cite it."
              >
                {byHypothesis(
                  papers,
                  (p) => members.find((m) => m.member === p.member)?.design_id ?? "",
                  members,
                  contents,
                ).map((group) => (
                  <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
                    <ul className={box}>
                      {group.items.map((p) => (
                        <Paper key={p.paper} paper={p} />
                      ))}
                    </ul>
                  </HypothesisGroup>
                ))}
              </DetailsDialog>
            }
          >
            {papersReading(papers)}
          </Check>
        )}
        {analyses.length > 0 && (
          <Check
            title={analyses.length === 1 ? "The assistant's analysis" : `The assistant's ${analyses.length} analyses`}
            question="Explain your own analyses: why did you choose them, what did they find, and how may I use them in the report?"
            details={
              <DetailsDialog
                title="The assistant's own analyses"
                description="Chosen after seeing results. They explore: they do not confirm anything."
              >
                <ul className={box}>
                  {analyses.map((a) => (
                    <AnalysisDetails key={a.seq} analysis={a} designs={designs} />
                  ))}
                </ul>
              </DetailsDialog>
            }
          >
            {first && (
              <span className="inline-block first-letter:uppercase">
                {itemText(first.label, designs)}: {itemValue(first)}.
              </span>
            )}{" "}
            Chosen after seeing results, so {analyses.length === 1 ? "it confirms" : "they confirm"} nothing.
          </Check>
        )}
        {requests.map((r) => (
          <Check
            key={r.at}
            title={`Asked of ${r.to === "design" ? "Design" : "Data"}`}
            question={`Why did you ask ${r.to === "design" ? "Design" : "Data"} for this: "${itemText(r.what, designs)}" What should I do with it?`}
            chip={{ label: "Not answered", tone: "amber" }}
          >
            {itemText(r.what, designs)}
          </Check>
        ))}
      </ul>
    </Panel>
  );
}
