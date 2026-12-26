"use client";

import { cn } from "cn";
import { ChevronDown, ExternalLink } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { ExecutionMember, PaperComparison } from "@/lib/api/services/fetch-execution";

import { answerMeta, limitGroups, papersReading, RELATIONS, worthOf } from "../evidence";
import { byHypothesis, hypothesisTag, itemText, memberTitle, questionOfDesign } from "../execution-model";
import { Fold } from "../folds";
import { HypothesisGroup } from "../hypothesis-group";
import { Streamed } from "../live";
import { besideTheHypothesis, caveats } from "../plan-words";
import { causeText } from "../round-two";
import { Chip, Eyebrow, INK, Note, Panel } from "../step-parts";
import type { StepProps } from "./step-props";

type Contents = StepProps["contents"];

const focus = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** The question, the straight answer to each hypothesis, and what to know before relying on it. */
export function AnswerPanel({
  state,
  contents,
  play,
}: Pick<StepProps, "state" | "contents"> & {
  /** Grows when the answer has just come in: it is written out. */
  play: number;
}) {
  const members = state.family?.members ?? [];
  const designs = contents?.designs ?? [];
  const answers = members
    .flatMap((member) => {
      const answer = state.answers.find((a) => a.design === member.design_id);
      return answer ? [{ member, answer, tag: hypothesisTag(member.design_id, members, contents) }] : [];
    })
    .sort((a, b) => String(a.tag).localeCompare(String(b.tag), "en", { numeric: true }));
  if (!answers.length) return null;
  const asked = contents?.question?.question?.text;
  const purpose = contents?.question?.purpose;
  const decides = [
    ["If it holds", purpose?.if_a],
    ["If not", purpose?.if_b],
  ].filter((d): d is [string, string] => Boolean(d[1]));
  // a test sent back to Design may not test what the hypothesis says
  const sentBack = state.requests.filter((r) => r.to === "design");
  // nor may the data hold what the assistant asked to have checked
  const unchecked = state.requests.filter((r) => r.to !== "design");
  const cautions = caveats(state, designs);
  return (
    <Panel bodyClassName="p-0">
      {asked && (
        <div className="flex flex-col gap-1.5 border-border/70 border-b px-4 py-4">
          <Eyebrow>The question</Eyebrow>
          <p className="font-(family-name:--font-lora) font-normal text-[19px] text-foreground leading-snug [overflow-wrap:anywhere]">
            {asked}
          </p>
          {Boolean(purpose?.use ?? decides.length) && (
            <Collapsible className="group">
              <CollapsibleTrigger
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-muted-foreground text-xs transition-colors hover:text-foreground",
                  focus,
                )}
              >
                What the answer is for
                <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
              </CollapsibleTrigger>
              <CollapsibleContent className="flex flex-col gap-1 pt-2 text-foreground/85 text-xs leading-relaxed [overflow-wrap:anywhere]">
                {purpose?.use && <p>{purpose.use}</p>}
                {decides.map(([label, text]) => (
                  <p key={label}>
                    <strong className="font-medium text-foreground">{label}:</strong> {text}
                  </p>
                ))}
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      )}
      <ul className="divide-y divide-border/70">
        {answers.map(({ member, answer, tag }) => {
          const meta = answerMeta(answer.answer);
          const design = designs.find((d) => d.design === member.design_id);
          const worth = answer.answer === "not_answerable" ? null : worthOf(answer);
          const why = [
            ...(answer.why_no_result ? [answer.why_no_result] : []),
            // with a second round drafted, its card gives the causes
            ...(answer.round_two ? [] : answer.causes.map(causeText)),
            ...(answer.reasons ?? []),
            ...(answer.conditions ?? []),
          ];
          return (
            <li key={member.member} className="flex flex-col gap-2 px-4 py-4">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                {tag && (
                  <span className="rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
                    {tag}
                  </span>
                )}
                <h3 className={cn("font-heading font-semibold text-lg leading-tight", INK[meta.tone])}>{meta.label}</h3>
                {worth && <Chip tone={worth.tone}>{worth.label}</Chip>}
                {design && besideTheHypothesis(design) && <Chip tone="amber">May not test the hypothesis</Chip>}
              </div>
              <p className="font-medium text-foreground text-sm leading-relaxed">
                <Streamed text={meta.text} play={play} />
              </p>
              <p className="text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
                The hypothesis:{" "}
                {(questionOfDesign(member, contents) ?? memberTitle(member, contents)).replace(/^H\d+:\s*/, "")}
              </p>
              {why.length > 0 && (
                <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground text-xs leading-relaxed">
                  {[...new Set(why)].map((text) => (
                    <li key={text}>{itemText(text, designs)}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {(sentBack.length > 0 || unchecked.length > 0 || cautions.length > 0) && (
        <div className="px-4 pb-4">
          <Note tone="warn">
            <strong className="font-semibold">Before you rely on this answer</strong>
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 [overflow-wrap:anywhere]">
              {cautions.map((text) => (
                <li key={text}>{text}</li>
              ))}
              {sentBack.map((r) => (
                <li key={r.at}>
                  The assistant asked Design for another test. Why: {itemText(r.why || r.what, designs)}
                </li>
              ))}
              {unchecked.map((r) => (
                <li key={r.at}>
                  The assistant asked for a check of the data that nobody has answered: {itemText(r.what, designs)}
                </li>
              ))}
            </ul>
          </Note>
        </div>
      )}
    </Panel>
  );
}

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
              className={cn("rounded-sm underline-offset-2 hover:underline", focus)}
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

function Papers({ papers }: { papers: PaperComparison[] }) {
  const order = (p: PaperComparison) => RELATIONS.findIndex((r) => r.key === p.relation);
  const comparable = papers.filter((p) => p.relation !== "not_comparable").sort((a, b) => order(a) - order(b));
  const others = papers.filter((p) => p.relation === "not_comparable");
  const list = "divide-y divide-border/70 overflow-hidden rounded-xl border border-border/75 bg-muted/15";
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="text-foreground text-sm leading-relaxed">{papersReading(papers)}</p>
      {comparable.length > 0 && (
        <ul className={list}>
          {comparable.map((p) => (
            <Paper key={p.paper} paper={p} />
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <Collapsible className="group flex flex-col gap-2.5">
          <CollapsibleTrigger
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 self-start rounded-sm text-muted-foreground text-xs transition-colors hover:text-foreground",
              focus,
            )}
          >
            Why {others.length === 1 ? "1 paper" : `${others.length} papers`} cannot be compared
            <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className={list}>
              {others.map((p) => (
                <Paper key={p.paper} paper={p} />
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

/** Each result beside what the papers read in the Hypothesis stage report. */
export function PapersFold({ members, contents }: { members: readonly ExecutionMember[]; contents: Contents }) {
  const designOf = (p: PaperComparison) => members.find((m) => m.member === p.member)?.design_id ?? "";
  const papers = contents?.literature ?? [];
  const groups = byHypothesis(papers, designOf, members, contents);
  if (!groups.length) return null;
  return (
    <Fold title="Beside the papers you read" reading={papersReading(papers)}>
      <p className="text-muted-foreground text-xs">Compared by the assistant. Check a paper before you cite it.</p>
      {groups.map((group) => (
        <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
          <Papers papers={group.items} />
        </HypothesisGroup>
      ))}
    </Fold>
  );
}

/** What limits the result, by what it is about. */
export function LimitsFold({ state, contents }: Pick<StepProps, "state" | "contents">) {
  const said = state.answers.flatMap((a) => [...(a.reasons ?? []), ...(a.conditions ?? [])]);
  const groups = limitGroups(contents?.limitations ?? [], contents?.designs ?? [], said);
  if (!groups.length) return null;
  const count = groups.reduce((n, g) => n + g.items.length, 0);
  return (
    <Fold
      title="What limits this result"
      reading={`${count} ${count === 1 ? "thing" : "things"} to keep in mind when you write the conclusion.`}
    >
      {groups.map((g) => (
        <section key={g.key} className="flex flex-col gap-1.5">
          <h4 className="font-medium text-foreground text-sm">{g.title}</h4>
          <p className="text-muted-foreground text-xs">{g.note}</p>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
            {g.items.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </section>
      ))}
    </Fold>
  );
}
