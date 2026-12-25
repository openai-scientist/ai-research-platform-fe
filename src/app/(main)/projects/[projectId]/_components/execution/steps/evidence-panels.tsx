"use client";

import { cn } from "cn";
import { ChevronDown, ExternalLink } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { ExecutionMember, PaperComparison } from "@/lib/api/services/fetch-execution";

import { answerMeta, limitGroups, papersReading, RELATIONS, worthOf } from "../evidence";
import {
  byHypothesis,
  comparisons,
  hypothesisTag,
  inSentence,
  itemText,
  memberTitle,
  questionOfDesign,
} from "../execution-model";
import { HypothesisGroup } from "../hypothesis-group";
import { causeText } from "../round-two";
import { Chip, Note, Panel } from "../step-parts";
import type { StepProps } from "./step-props";

type Contents = StepProps["contents"];

const focus = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** The straight answer to each hypothesis, before any number. */
export function AnswerPanel({ state, contents }: Pick<StepProps, "state" | "contents">) {
  const members = state.family?.members ?? [];
  const designs = contents?.designs ?? [];
  const answers = members
    .flatMap((member) => {
      const answer = state.answers.find((a) => a.design === member.design_id);
      return answer ? [{ member, answer, tag: hypothesisTag(member.design_id, members, contents) }] : [];
    })
    .sort((a, b) => String(a.tag).localeCompare(String(b.tag), "en", { numeric: true }));
  if (!answers.length) return null;
  const read = comparisons(state, contents);
  const readFrom = (keys: readonly string[]) =>
    read
      .filter((c) =>
        keys.some((key) => key.startsWith(`${c.design?.design}/`) && c.id.endsWith(`/${key.split("/").at(-1)}`)),
      )
      .map((c) => `${inSentence(c.compared)} against ${inSentence(c.reference)}`);
  // a test sent back to Design may not test what the hypothesis says
  const sentBack = state.requests.some((r) => r.to === "design");
  return (
    <Panel
      title={answers.length === 1 ? "Does the hypothesis hold?" : "Do the hypotheses hold?"}
      note="Read by the rules locked in the plan, not by the assistant."
      bodyClassName="p-0"
    >
      <ul className="divide-y divide-border/70 border-border/70 border-t">
        {answers.map(({ member, answer, tag }) => {
          const meta = answerMeta(answer.answer);
          const worth = answer.answer === "not_answerable" ? null : worthOf(answer);
          const from = readFrom((answer.results ?? []).map((r) => r.key));
          const why = [
            ...(answer.why_no_result ? [answer.why_no_result] : []),
            // with a second round drafted, its card gives the causes
            ...(answer.round_two ? [] : answer.causes.map(causeText)),
            ...(answer.reasons ?? []),
            ...(answer.conditions ?? []),
          ];
          return (
            <li key={member.member} className="flex flex-col gap-2 px-4 py-4">
              <div className="flex flex-wrap items-center gap-2">
                {tag && (
                  <span className="rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
                    {tag}
                  </span>
                )}
                <Chip tone={meta.tone}>{meta.label}</Chip>
                {worth && <Chip tone={worth.tone}>{worth.label}</Chip>}
              </div>
              <p className="text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
                {(questionOfDesign(member, contents) ?? memberTitle(member, contents)).replace(/^H\d+:\s*/, "")}
              </p>
              <p className="font-medium text-foreground text-sm leading-relaxed">{meta.text}</p>
              {from.length > 0 && (
                <p className="text-muted-foreground text-xs leading-relaxed">Read from: {from.join("; ")}.</p>
              )}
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
      {sentBack && (
        <div className="px-4 pb-4">
          <Note tone="warn">
            The assistant asked Design to change this test. Before you rely on the answer, check that the comparison
            tests what the hypothesis says. The request is further down this page.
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
export function PapersPanel({ members, contents }: { members: readonly ExecutionMember[]; contents: Contents }) {
  const designOf = (p: PaperComparison) => members.find((m) => m.member === p.member)?.design_id ?? "";
  const groups = byHypothesis(contents?.literature ?? [], designOf, members, contents);
  if (!groups.length) return null;
  return (
    <Panel title="Beside the papers you read" note="Compared by the assistant. Check a paper before you cite it.">
      <div className="flex flex-col gap-5">
        {groups.map((group) => (
          <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
            <Papers papers={group.items} />
          </HypothesisGroup>
        ))}
      </div>
    </Panel>
  );
}

/** What limits the result, by what it is about. */
export function LimitsPanel({ state, contents }: Pick<StepProps, "state" | "contents">) {
  const said = state.answers.flatMap((a) => [...(a.reasons ?? []), ...(a.conditions ?? [])]);
  const groups = limitGroups(contents?.limitations ?? [], contents?.designs ?? [], said);
  if (!groups.length) return null;
  return (
    <Panel title="What limits this result" note="Keep these in mind when you write the conclusion." bodyClassName="p-0">
      <div className="divide-y divide-border/70 border-border/70 border-t">
        {groups.map((g) => (
          <Collapsible key={g.key} defaultOpen={g.key === "strength"} className="group">
            <CollapsibleTrigger
              className={cn(
                "flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/40",
                focus,
              )}
            >
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-medium text-foreground text-sm">
                  {g.title}
                  <span className="rounded bg-secondary px-1.5 py-px font-mono font-normal text-[11px] text-muted-foreground tabular-nums">
                    {g.items.length}
                  </span>
                </span>
                <span className="mt-0.5 block text-muted-foreground text-xs">{g.note}</span>
              </span>
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
                aria-hidden
              />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul className="flex list-disc flex-col gap-2 pr-4 pb-4 pl-9 text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
                {g.items.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        ))}
      </div>
    </Panel>
  );
}
