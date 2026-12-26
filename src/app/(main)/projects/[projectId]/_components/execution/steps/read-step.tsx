"use client";

import { useState } from "react";

import { cn } from "cn";
import { CheckCircle2, ChevronDown, Pencil, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { Analysis, ExecutionDesign, Fork, Review } from "@/lib/api/services/fetch-execution";

import { ActorAvatar } from "../../design/design-agents";
import { ResultFigure } from "../curves";
import { conclusionKey, initialKey } from "../execution-gate-queue";
import {
  byHypothesis,
  type Comparison,
  comparisons,
  concludedEarly,
  hypothesisTag,
  inSentence,
  intervalName,
  isDraft,
  itemText,
  KEPT_DRAFT,
  memberTitle,
  metricOf,
  plain,
  sharedEdges,
  signed,
  verdict,
} from "../execution-model";
import { FitFigure, FoldsFigure, OtherAnalysesFigure } from "../figures";
import { figureOf, otherAnalyses, undrawnFigures } from "../figures-model";
import { Fold, Folds } from "../folds";
import { HypothesisGroup } from "../hypothesis-group";
import { IntervalPlot, type IntervalRow } from "../interval-plot";
import { Reveal, useArrival } from "../live";
import { Chip, Note, Panel, verdictMeta, when } from "../step-parts";
import { DeviationsPanel } from "./deviations-panel";
import { AnswerPanel, LimitsFold, PapersFold } from "./evidence-panels";
import { RoundTwoPanel } from "./round-two-panel";
import type { StepProps } from "./step-props";

function ComparisonCard({ c, openedBefore, edge }: { c: Comparison; openedBefore: boolean; edge?: number }) {
  const main = c.confirmation ?? c.lead;
  if (!main) return null;
  const metric = metricOf(c.metric);
  const meta = verdictMeta(main.decision?.conclusion);
  const confirmed = Boolean(c.confirmation) && !openedBefore;

  const rows: IntervalRow[] = [];
  const confirmation = c.confirmation?.decision;
  if (confirmation && confirmation.estimate !== null) {
    rows.push({
      label: "On the rows kept aside",
      estimate: confirmation.estimate,
      low: confirmation.interval?.[0] ?? null,
      high: confirmation.interval?.[1] ?? null,
      faint: false,
      tone: meta.plotTone,
    });
  }
  const lead = c.lead?.decision;
  if (lead && lead.estimate !== null) {
    rows.push({
      label: "On the development rows (a lead)",
      estimate: lead.estimate,
      low: lead.interval?.[0] ?? null,
      high: lead.interval?.[1] ?? null,
      faint: true,
      tone: c.confirmation ? undefined : meta.plotTone,
    });
  }

  return (
    <Panel
      title={`${c.compared} against ${inSentence(c.reference)}`}
      aside={
        <>
          <Chip tone={meta.tone}>{meta.label}</Chip>
          <Chip tone={confirmed ? "emerald" : "amber"}>{confirmed ? "Confirmed test" : "Lead, not proof"}</Chip>
        </>
      }
      footer={
        <p className="text-muted-foreground text-xs">
          {rows.length > 0 && `Dot: the difference · Bar: ${intervalName(main.decision?.alpha)} · `}
          <strong className="font-medium text-foreground">{metric.short}</strong> is {metric.meaning}.
        </p>
      }
    >
      <p className="text-foreground text-sm leading-relaxed">{verdict(c, main)}</p>
      {rows.length > 0 && (
        <IntervalPlot rows={rows} margin={c.margin} unit={metric.short} edge={edge} higherIsBetter={c.higherIsBetter} />
      )}
    </Panel>
  );
}

const hasFigures = (designId: string, contents: StepProps["contents"]) =>
  Boolean(figureOf(contents, designId, "folds") || figureOf(contents, designId, "residuals")) ||
  undrawnFigures(contents, designId).length > 0;

function forksChip(forks: readonly Fork[]) {
  const tested = forks.filter((f) => f.holds !== null);
  if (!tested.length) return undefined;
  return tested.every((f) => f.holds)
    ? { label: "Finding holds", tone: "emerald" as const }
    : { label: "Finding changes", tone: "amber" as const };
}

/** What the extra checks say together. */
function forksReading(forks: readonly Fork[]): string {
  const tested = forks.filter((f) => f.holds !== null);
  if (!tested.length) return "Locked before the results. None of them could be compared with the main result.";
  const hold = tested.filter((f) => f.holds).length;
  if (tested.length === 1)
    return `Locked before the results. The finding ${hold ? "survives" : "does not survive"} the one that could be compared.`;
  return `Locked before the results. The finding survives ${hold} of the ${tested.length} that could be compared.`;
}

/** What stands behind the comparisons of one design: how steady they are, and where the models miss. */
function ResultFigures({ designId, contents }: { designId: string; contents: StepProps["contents"] }) {
  const design = contents?.designs.find((d) => d.design === designId);
  const folds = figureOf(contents, designId, "folds");
  const fit = figureOf(contents, designId, "residuals");
  return (
    <>
      {folds && <FoldsFigure figure={folds} design={design} />}
      {fit && <FitFigure figure={fit} design={design} />}
      {undrawnFigures(contents, designId).map((figure) => (
        <ResultFigure key={figure.id} figure={figure} design={design} />
      ))}
    </>
  );
}

function ForkCheck({
  f,
  design,
  drawn,
}: {
  f: Fork;
  design: ExecutionDesign | undefined;
  /** Its numbers are in the figure above. */
  drawn: boolean;
}) {
  const interval = f.decision?.interval;
  const unit = metricOf(design?.metric ?? "").short;
  const noMargin = f.decision?.conclusion === "better_size_unclear" && !design?.rule.smallest_difference;
  return (
    <li className="flex flex-col gap-1.5 px-4 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-foreground text-sm first-letter:uppercase">
            {f.name}
            <span className="ml-2 font-normal text-muted-foreground text-xs">
              {f.part === "sealed" ? "rows kept aside" : "development rows"}
            </span>
          </p>
          {f.item && <p className="mt-0.5 text-muted-foreground text-xs">{itemText(f.item, [design])}</p>}
        </div>
        {f.holds !== null && (
          <Chip tone={f.holds ? "emerald" : "amber"}>
            {f.holds ? (
              <CheckCircle2 className="size-3" aria-hidden />
            ) : (
              <TriangleAlert className="size-3" aria-hidden />
            )}
            {f.holds ? "Finding holds" : "Finding changes"}
          </Chip>
        )}
      </div>
      {!drawn && f.decision?.estimate != null && (
        <p className="font-mono text-[11.5px] text-muted-foreground tabular-nums">
          {noMargin ? "Better (the plan sets no smallest difference that matters)" : f.decision.text}: difference{" "}
          <strong className="font-medium text-foreground">{signed(f.decision.estimate)}</strong> in {unit}
          {interval && ` (${intervalName(f.decision.alpha)} ${signed(interval[0])} to ${signed(interval[1])})`}
        </p>
      )}
      {f.why && <p className="text-muted-foreground text-xs leading-relaxed">{itemText(f.why, [design])}</p>}
    </li>
  );
}

function AnalysisRow({ analysis, designs }: { analysis: Analysis; designs: readonly ExecutionDesign[] }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="px-4 py-3">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full cursor-pointer items-start justify-between gap-3 text-left text-foreground text-sm leading-relaxed"
          >
            <span className="min-w-0 flex-1">{plain(analysis.purpose)}</span>
            <ChevronDown
              className={cn("mt-1 size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
              aria-hidden
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2.5 flex flex-col gap-2 border-border/60 border-t pt-2.5 text-xs">
          {analysis.failure ? (
            <p className="font-medium text-rose-700 dark:text-rose-300">This analysis failed.</p>
          ) : null}
          {analysis.result?.items && analysis.result.items.length > 0 && (
            <div className="divide-y divide-border/60 rounded-lg border border-border/70 bg-background/70">
              {analysis.result.items.map((item) => (
                <p key={item.label} className="flex flex-wrap justify-between gap-x-3 px-3 py-1.5 tabular-nums">
                  <span className="min-w-0 text-muted-foreground">{itemText(item.label, designs)}</span>
                  <span className="font-medium font-mono text-foreground">
                    {item.estimate === null ? "–" : item.estimate.toFixed(2)}
                    {item.low != null && item.high != null && ` [${item.low.toFixed(2)}, ${item.high.toFixed(2)}]`}
                  </span>
                </p>
              ))}
            </div>
          )}
          {analysis.result?.notes && (
            <p className="text-muted-foreground leading-relaxed">{plain(analysis.result.notes)}</p>
          )}
          <p className="font-mono text-[11px] text-muted-foreground">
            {analysis.part === "sealed" ? "Rows kept aside" : "Development rows"} · {when(analysis.at)}
          </p>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

/** Independent reviewer points rendered in the HSW Critique thread layout. */
function ReviewPoints({ reviews, designs }: { reviews: Review[]; designs: readonly ExecutionDesign[] }) {
  const points = reviews.flatMap((r) => r.points);
  if (!points.length) return null;
  const open = points.filter((p) => !p.taken_up_by.length).length;
  const took: Record<string, string> = {
    draft: "Answered in draft",
    analysis: "Checked by analysis",
    request: "Sent back to Design",
  };
  return (
    <Fold
      title="What the reviewer raised"
      reading={`A second, independent AI read the work and raised ${points.length === 1 ? "1 point" : `${points.length} points`}.`}
      chip={open ? { label: `${open} still open`, tone: "amber" } : { label: "All answered", tone: "emerald" }}
    >
      <ol className="divide-y divide-border/70">
        {points.map((point, i) => {
          const taken = [...new Set(point.taken_up_by.map((t) => took[t.kind] ?? "Taken up"))];
          return (
            <li key={point.id} className="py-3.5 first:pt-0 last:pb-0">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
                <ActorAvatar actor="critic" size="md" />
                <div className="flex min-w-0 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-foreground text-xs">Critic</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        #{String(i + 1).padStart(2, "0")}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {taken.length > 0 ? (
                        taken.map((label) => (
                          <Chip key={label} tone="emerald" className="h-5 px-2 text-[10.5px]">
                            {label}
                          </Chip>
                        ))
                      ) : (
                        <Chip tone="amber" className="h-5 px-2 text-[10.5px]">
                          Weigh yourself
                        </Chip>
                      )}
                    </div>
                  </div>
                  <p className="text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
                    {itemText(point.text, designs)}
                  </p>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </Fold>
  );
}

function ConclusionRow({
  tag,
  member,
  title,
  props,
  early,
  onReview,
}: {
  tag: string | null;
  member: string;
  title: string;
  props: StepProps;
  /** Concluded with the rows kept aside closed. */
  early: boolean;
  onReview(key: string): void;
}) {
  const { state, canWrite } = props;
  const saved = (early ? state.initial : state.conclusions)[member];
  // whoever writes finds the draft in the gate, beside the field
  const draft = !canWrite && !saved ? state.drafts[member]?.text : undefined;
  return (
    <li className="flex flex-col items-start gap-3 px-4 py-4">
      <div className="flex w-full flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {tag && (
            <span className="mt-0.5 shrink-0 rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
              {tag}
            </span>
          )}
          <p className="font-medium text-foreground text-sm leading-snug [overflow-wrap:anywhere]">{title}</p>
        </div>
        <Chip tone={saved ? "emerald" : "amber"} className="h-5 px-2 text-[10.5px]">
          {saved ? "Saved" : "Needs conclusion"}
        </Chip>
      </div>
      {saved && (
        <p className="whitespace-pre-wrap text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
          {saved.text}
        </p>
      )}
      {isDraft(state, member, saved) && <p className="text-muted-foreground text-xs">{KEPT_DRAFT}</p>}
      {!saved && !canWrite && <p className="text-muted-foreground text-sm">No conclusion was written.</p>}
      {draft && (
        <div className="flex flex-col gap-1.5">
          <p className="flex items-center gap-2 text-muted-foreground text-xs">
            <ActorAvatar actor="assistant" size="sm" /> The assistant's draft
          </p>
          <p className="whitespace-pre-wrap border-sky-500/70 border-l-2 bg-sky-500/[0.04] py-2 pr-3 pl-3.5 text-muted-foreground text-xs leading-relaxed dark:border-sky-400/70">
            {itemText(draft, props.contents?.designs ?? [])}
          </p>
        </div>
      )}
      {canWrite && (
        <Button
          size="sm"
          variant="outline"
          className="self-end"
          onClick={() => onReview((early ? initialKey : conclusionKey)(member))}
        >
          <Pencil data-icon="inline-start" /> {saved ? "Edit conclusion" : "Write conclusion"}
        </Button>
      )}
    </li>
  );
}

/** The findings of the locked rules, what was checked besides, and the researcher's conclusion. */
export function ReadStep({
  onReview,
  ...props
}: StepProps & {
  /** Opens one of the run's decisions in the gate. */
  onReview(key: string): void;
}) {
  const { state, contents } = props;
  const early = concludedEarly(state);
  const arrival = useArrival(`read:${props.runId}`, Boolean(state.reading));
  if (!state.reading && !early)
    return (
      <Panel title="No results to read yet" aside={<Chip tone="muted">Waiting</Chip>}>
        <p className="text-muted-foreground text-sm leading-relaxed">
          The platform reads the results by the locked rules once every run is in
          {state.family?.confirms.length && !state.seal ? ", including the runs on the rows kept aside" : ""}.
        </p>
      </Panel>
    );

  const forks = state.reading?.forks ?? [];
  const designs = contents?.designs ?? [];
  const read = comparisons(state, contents);
  const edges = sharedEdges(
    read.map((c) => ({
      metric: c.metric,
      margin: c.margin,
      values: [c.confirmation, c.lead].flatMap((r) => [r?.decision?.estimate, ...(r?.decision?.interval ?? [])]),
    })),
  );
  const members = state.family?.members ?? [];
  const savedCount = members.filter((m) => Boolean((early ? state.initial : state.conclusions)[m.member])).length;
  const results = byHypothesis(read, (c) => c.id.split("/")[0], members, contents);
  const forkGroups = byHypothesis(forks, (f) => f.design, members, contents);

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {early ? (
        <Note tone="warn">
          <strong className="font-semibold">A first answer, not confirmed.</strong> It comes from the development rows
          only. The rows kept aside are still closed: you can open them in the Confirm step.
        </Note>
      ) : (
        <AnswerPanel state={state} contents={contents} play={arrival.play} />
      )}

      <Reveal play={arrival.play} after={1400} className="flex flex-col gap-4">
        {results.map((group) => (
          <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
            <div className="flex flex-col gap-3">
              {group.items.map((c) => (
                <ComparisonCard
                  key={c.id}
                  c={c}
                  openedBefore={Boolean(state.seal?.opened_before)}
                  edge={edges.get(c.metric)}
                />
              ))}
            </div>
          </HypothesisGroup>
        ))}
      </Reveal>

      <Folds
        title="Look closer"
        note="What was checked beside the main result. Open what you need for your conclusion."
      >
        {results.some((g) => hasFigures(g.items[0].id.split("/")[0], contents)) && (
          <Fold
            title="How steady it is, and where the models miss"
            reading="Charts of the result on every test split, and of the predictions beside what was observed."
          >
            {results.map((group) => (
              <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
                <div className="flex flex-col gap-3">
                  <ResultFigures designId={group.items[0].id.split("/")[0]} contents={contents} />
                </div>
              </HypothesisGroup>
            ))}
          </Fold>
        )}
        {forks.length > 0 && (
          <Fold title="Extra checks the plan asked for" reading={forksReading(forks)} chip={forksChip(forks)}>
            {forkGroups.map((group) => {
              const id = group.items[0].design;
              const design = designs.find((d) => d.design === id);
              const figure = figureOf(contents, id, "robustness");
              const drawn = figure && otherAnalyses(figure, design).length > 0;
              return (
                <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
                  {drawn && <OtherAnalysesFigure figure={figure} design={design} />}
                  <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/75 bg-muted/15">
                    {group.items.map((f) => (
                      <ForkCheck
                        key={`${f.design}-${f.part}-${f.fork}-${f.item}`}
                        f={f}
                        design={design}
                        drawn={Boolean(drawn)}
                      />
                    ))}
                  </ul>
                </HypothesisGroup>
              );
            })}
          </Fold>
        )}
        <PapersFold members={members} contents={contents} />
        {state.analyses.length > 0 && (
          <Fold
            title="The assistant's own analyses"
            reading={`${state.analyses.length === 1 ? "1 analysis" : `${state.analyses.length} analyses`}, chosen after seeing results. They explore: they do not confirm anything.`}
          >
            <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/75 bg-muted/15">
              {state.analyses.map((a) => (
                <AnalysisRow key={a.seq} analysis={a} designs={designs} />
              ))}
            </ul>
          </Fold>
        )}
        {state.requests.length > 0 && (
          <Fold
            title="Requests to earlier stages"
            reading={`The assistant asked for ${state.requests.length === 1 ? "1 thing" : `${state.requests.length} things`} nobody has answered here. Weigh what it means for your conclusion.`}
            chip={{ label: "Not answered", tone: "amber" }}
          >
            {state.requests.map((r) => (
              <Note key={r.at}>
                <strong className="font-semibold">Asked of {r.to === "design" ? "Design" : "Data"}:</strong>{" "}
                {itemText(r.what, designs)}
                {r.why && r.why !== r.what && (
                  <span className="mt-1 block text-muted-foreground">Why: {itemText(r.why, designs)}</span>
                )}
              </Note>
            ))}
          </Fold>
        )}
        <ReviewPoints reviews={state.reviews} designs={designs} />
        <LimitsFold state={state} contents={contents} />
      </Folds>

      <DeviationsPanel {...props} onReview={onReview} />

      <Panel
        title={early ? "Your first conclusion" : "Your conclusion"}
        note="One for each hypothesis. Writing again replaces it."
        aside={
          members.length > 0 && (
            <Chip tone={savedCount === members.length ? "emerald" : "amber"}>
              {savedCount}/{members.length} saved
            </Chip>
          )
        }
        bodyClassName="p-0"
      >
        <ul className="divide-y divide-border/70 border-border/70 border-t">
          {members.map((m) => (
            <ConclusionRow
              key={m.member}
              tag={hypothesisTag(m.design_id, members, contents)}
              member={m.member}
              title={memberTitle(m, contents).replace(/^H\d+:\s*/, "")}
              props={props}
              early={early}
              onReview={onReview}
            />
          ))}
        </ul>
      </Panel>

      {!early && <RoundTwoPanel {...props} onReview={onReview} />}
    </div>
  );
}
