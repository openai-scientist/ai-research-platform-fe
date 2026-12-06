"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { BookOpen, TextQuote } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";
import type { CardField, KnowledgeCard, ShortlistPaper } from "@/lib/run-stream/contract";
import type { ReadContent } from "@/lib/run-stream/run-state";

import { AgentCursor } from "../run-bits";
import { useWorkspace } from "../workspace-context";
import { ProgressBarRow } from "./harness-live-panel";
import { LogosEvidenceCards, useLogosHypothesisArtifacts } from "./logos-hypothesis-artifacts";
import { Bone, Pane, Placeholder } from "./scene-ui";
import { fmt, plural, StepSummary, type SummaryTile, scrollTo, useStep } from "./step-summary";

const FIELDS: { key: CardField; label: string }[] = [
  { key: "findings", label: "Findings" },
  { key: "problem", label: "Problem" },
  { key: "method", label: "Method" },
  { key: "data", label: "Data" },
  { key: "metrics", label: "Measures" },
];

/** Seconds between fields while a card fills in. */
const FIELD_STEP = 0.14;
/** Seconds between the quotes of one card as they open, top field first. */
const QUOTE_STEP = 0.05;

const READ_FOR: Record<string, string> = {
  cell: "Read for your question",
  mechanism: "Read for how it works",
  rival: "Read for a rival explanation",
  method: "Read for a method",
  hypothesis: "Read for a new hypothesis",
};

/** Why the card was read, apart from what the paper studies. Cards sent before the two were apart carry the purpose
 * in the problem field as "<kind>: <reason>". */
function purposeOf(card: KnowledgeCard): { kind: string; why: string; problem: string } {
  if (card.read_for_kind || card.read_for)
    return { kind: card.read_for_kind ?? "", why: card.read_for ?? "", problem: card.problem };
  const legacy = card.problem.match(/^(cell|mechanism|rival|method|hypothesis): ([\s\S]+)$/);
  return legacy ? { kind: legacy[1], why: legacy[2], problem: "" } : { kind: "", why: "", problem: card.problem };
}

const DIRECTION: Record<string, { label: string; tone: string }> = {
  positive: { label: "Positive link", tone: "bg-sky-500/12 text-sky-800 dark:text-sky-300" },
  negative: { label: "Negative link", tone: "bg-sky-500/12 text-sky-800 dark:text-sky-300" },
  null: { label: "No link", tone: "bg-muted text-muted-foreground" },
  mixed: { label: "Mixed results", tone: "bg-amber-500/14 text-amber-800 dark:text-amber-300" },
};

/** One finding the engine wrote as "exposure → outcome: direction (measure: value)". */
function Finding({ text }: { text: string }) {
  const m = text.match(/^([\s\S]+?) → ([\s\S]+?): (positive|negative|null|mixed)([\s\S]*)$/);
  if (!m) return <span className="block">{text}</span>;
  const [, exposure, outcome, direction, rest] = m;
  const dir = DIRECTION[direction];
  return (
    <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
      <span>
        {exposure}
        <span className="text-muted-foreground"> → </span>
        {outcome}
      </span>
      <span className={cn("inline-flex h-5 items-center rounded px-1.5 font-medium text-[10.5px]", dir.tone)}>
        {dir.label}
      </span>
      {rest.trim() && <span className="text-muted-foreground tabular-nums">{rest.trim()}</span>}
    </span>
  );
}

/** A title a database stored in capitals reads in sentence case. */
const readableTitle = (title: string) =>
  /[a-z]/.test(title) ? title : `${title.charAt(0)}${title.slice(1).toLowerCase()}`;

/** The abstract's own words behind one field, opened under it. */
function FieldQuotes({ quotes, order }: { quotes: string[]; order: number }) {
  const still = useReducedMotion();
  return (
    <motion.span
      initial={still ? false : { height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={still ? { opacity: 0 } : { height: 0, opacity: 0 }}
      transition={{ duration: 0.28, delay: still ? 0 : order * QUOTE_STEP, ease: [0.16, 1, 0.3, 1] }}
      className="block overflow-hidden"
    >
      {/* a card can cite the same sentence for a field twice; it is shown once */}
      {[...new Set(quotes)].map((quote) => (
        <q
          key={quote}
          className="mt-1 block border-foreground/20 border-l-2 pl-2 font-normal text-[11px] text-muted-foreground italic leading-snug"
        >
          {quote}
        </q>
      ))}
    </motion.span>
  );
}

function CardView({ card, fresh, wide }: { card: KnowledgeCard; fresh: boolean; wide: boolean }) {
  const [quoted, setQuoted] = useState(false);
  const purpose = purposeOf(card);
  const values: Record<CardField, string> = { ...card, problem: purpose.problem };
  // Fields backed by the abstract's own words; cards from before quotes existed have none.
  const quotes = card.quotes ?? {};
  const filled = FIELDS.filter(({ key }) => values[key]);
  const missing = FIELDS.filter(({ key }) => !values[key]).map(({ label }) => label.toLowerCase());
  const backed = filled.filter(({ key }) => quotes[key]?.length).map(({ key }) => key);
  const scope =
    card.evidence_scope === "full_text" ? "Full text" : card.evidence_scope === "abstract" ? "Abstract only" : null;
  return (
    <motion.article
      data-card={card.id}
      data-cursor={`card:${card.id}`}
      initial={fresh ? { opacity: 0, y: 10, scale: 0.98 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-xl bg-card text-sm ring-1 ring-foreground/10",
        wide && "md:col-span-2 2xl:col-span-1",
        card.check === "set_aside" && "ring-amber-500/40",
      )}
    >
      <header className="flex flex-col gap-1 border-b px-3.5 pt-3 pb-2.5">
        <span className="flex items-center gap-2">
          <b className="truncate font-semibold">{card.citation}</b>
          {scope && (
            <span
              title={
                scope === "Abstract only"
                  ? "Only the title and abstract were read; the full text was not opened"
                  : undefined
              }
              className="inline-flex h-5 shrink-0 items-center rounded bg-muted px-1.5 text-[10.5px] text-muted-foreground"
            >
              {scope}
            </span>
          )}
          {backed.length > 0 && (
            <Button
              variant="ghost"
              size="xs"
              aria-pressed={quoted}
              title="Every filled field is backed by these words from the abstract, checked word for word"
              onClick={() => setQuoted((open) => !open)}
              className={cn("-my-1 -mr-1.5 ml-auto", quoted && "bg-muted text-foreground")}
            >
              <TextQuote />
              {quoted ? "Hide quotes" : "Quotes"}
            </Button>
          )}
        </span>
        {card.title && (
          <span className="line-clamp-2 text-muted-foreground text-xs leading-snug">{readableTitle(card.title)}</span>
        )}
        {purpose.why && (
          <span className="mt-1 text-xs leading-snug">
            <span className="font-medium">{READ_FOR[purpose.kind] ?? "Why it was read"}: </span>
            <span className="text-muted-foreground">{purpose.why}</span>
          </span>
        )}
        {card.check === "set_aside" ? (
          <span className="mt-1 rounded-md bg-amber-500/10 px-2 py-1 text-amber-800 text-xs leading-snug dark:text-amber-300">
            <b className="font-medium">Set aside by you</b>
            {card.check_note ? `: ${card.check_note.trim().replace(/[.\s]+$/, "")}` : ""}. Its findings go into no cell
            and no hypothesis.
          </span>
        ) : (
          card.check === "confirmed" && (
            <span className="mt-1 text-emerald-700 text-xs dark:text-emerald-400">
              You checked the findings against the quotes.
            </span>
          )
        )}
      </header>
      <dl
        className={cn("flex flex-1 flex-col gap-2 px-3.5 py-3", wide && "md:grid md:grid-cols-2 md:gap-x-6 2xl:flex")}
      >
        {filled.map(({ key, label }, i) => {
          const value = values[key];
          return (
            <motion.div
              key={key}
              initial={fresh ? { opacity: 0, x: -4 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: fresh ? 0.25 + i * FIELD_STEP : 0, duration: 0.3 }}
              className={cn(
                "grid grid-cols-[64px_minmax(0,1fr)] content-start gap-2 text-xs",
                key === "findings" && wide && "md:col-span-2 2xl:col-span-1",
              )}
            >
              <dt className="text-muted-foreground">{label}</dt>
              <dd className={cn("leading-snug", key === "findings" && "flex flex-col gap-1 font-medium")}>
                {key === "findings" ? [...new Set(value.split("; "))].map((f) => <Finding key={f} text={f} />) : value}
                <AnimatePresence initial={false}>
                  {quoted && quotes[key]?.length ? (
                    <FieldQuotes key="quotes" quotes={quotes[key] ?? []} order={backed.indexOf(key)} />
                  ) : null}
                </AnimatePresence>
              </dd>
            </motion.div>
          );
        })}
        {missing.length > 0 && (
          <p className="mt-auto pt-1 text-[11px] text-muted-foreground">Not in the abstract: {missing.join(", ")}</p>
        )}
      </dl>
    </motion.article>
  );
}

/** The takeaway of the reading: how many papers became cards, how deeply they were read, and what for. */
function ReadSummary({ data, waiting, live }: { data: ReadContent; waiting: number; live: boolean }) {
  const step = useStep();
  const screen = step.content("screen");
  const synthesis = step.content("synthesize");
  const cards = data.cards;
  const kept = screen?.flow?.included ?? screen?.eligibility.filter((d) => d.included).length ?? 0;
  const extract = data.progress?.extract;
  const appraise = data.progress?.appraise;
  const asking = step.gate?.check?.check === "findings";
  const confirmed = cards.filter((c) => c.check === "confirmed").length;
  const aside = cards.filter((c) => c.check === "set_aside").length;
  const abstractOnly = cards.filter((c) => c.evidence_scope === "abstract").length;
  const reading = live && (waiting > 0 || Boolean(extract && extract.done < extract.total));
  const rating = live && Boolean(appraise && appraise.done < appraise.total);
  // the progress counts cover the newest round only; once earlier rounds wrote cards, say so
  const lastRound = (extract?.total ?? 0) < cards.length ? "Last round: " : "";
  const tiles: SummaryTile[] = [
    {
      key: "from",
      name: "Screening",
      link: "from",
      state: kept ? "ok" : "wait",
      label: kept ? `${plural(kept, "paper", "papers")} kept` : "Still screening",
      onClick: step.open("screen"),
    },
    {
      key: "read",
      name: "Read the papers",
      state: reading ? "now" : cards.length ? "ok" : "wait",
      label:
        extract?.total && (reading || !lastRound)
          ? `${lastRound}${fmt.format(extract.done)} of ${fmt.format(extract.total)} read`
          : cards.length
            ? `${plural(cards.length, "card", "cards")} written`
            : "Not started",
      onClick: scrollTo("[data-read-cards]"),
    },
    {
      key: "rate",
      name: "Rate each study",
      state: rating ? "now" : appraise?.done ? (appraise.failed ? "warn" : "ok") : "wait",
      label: appraise?.total
        ? `${lastRound}${fmt.format(appraise.done)} of ${fmt.format(appraise.total)} rated${appraise.failed ? ` · ${appraise.failed} failed` : ""}`
        : "Not started",
    },
    {
      key: "you",
      name: "Your check",
      asks: asking,
      state: asking ? "warn" : confirmed + aside ? "ok" : "wait",
      label: asking
        ? "Waiting for you"
        : confirmed + aside
          ? `${fmt.format(confirmed)} match · ${fmt.format(aside)} set aside`
          : "After the cards are read",
      onClick: scrollTo("[data-read-cards]"),
    },
    {
      key: "to",
      name: "Evidence map",
      link: "to",
      state: synthesis?.clusters.length ? "ok" : "wait",
      label: synthesis?.clusters.length
        ? `${plural(synthesis.clusters.length, "pair", "pairs")} with studies`
        : `${plural(cards.length - aside, "card", "cards")} to place`,
      onClick: step.open("synthesize"),
    },
  ];
  const title = asking
    ? "Check what was read from each paper against its quote"
    : cards.length
      ? `${plural(cards.length, "paper", "papers")} read${aside ? `, ${fmt.format(aside)} set aside by you` : ""}`
      : "Reading the kept papers";
  const line = asking
    ? "Mark a paper whose findings do not say what its quote says. A marked paper goes into no cell and no hypothesis."
    : reading
      ? (data.progress?.summary ?? `${plural(waiting, "paper", "papers")} still to read.`)
      : abstractOnly && abstractOnly === cards.length
        ? "Only titles and abstracts were read, so a field the abstract does not state stays empty."
        : "Each finding below comes with the paper's own words; open Quotes to see them.";
  return (
    <StepSummary
      label="Reading in numbers"
      title={title}
      line={line}
      counts={[
        { label: "Read", value: cards.length },
        { label: "Full text", value: cards.length - abstractOnly },
        { label: "Set aside", value: aside, tone: "text-amber-700 dark:text-amber-300" },
      ]}
      tiles={tiles}
    />
  );
}

/** How many kept papers stand as card frames while a harness run reads them. */
const HARNESS_FRAMES = 6;

/** A shortlisted paper whose card is still being read, in the place its card will take. */
function PendingCard({
  paper,
  index,
  active,
  wide,
}: {
  paper: Pick<ShortlistPaper, "citation">;
  index: number;
  active: boolean;
  wide: boolean;
}) {
  return (
    <article
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-xl border border-dashed text-sm",
        wide && "md:col-span-2 2xl:col-span-1",
      )}
    >
      <header className="flex items-center gap-2 border-b border-dashed px-3 py-2 text-muted-foreground">
        <BookOpen className="size-3.5 shrink-0" />
        <b className="truncate font-semibold text-xs">{paper.citation}</b>
        <span className="ml-auto shrink-0 text-[11px] tabular-nums">
          {active ? "Reading" : `Card ${String(index + 1).padStart(2, "0")}`}
        </span>
      </header>
      <dl
        className={cn("flex flex-1 flex-col gap-2 px-3 py-2.5", wide && "md:grid md:grid-cols-2 md:gap-x-6 2xl:flex")}
      >
        {FIELDS.map(({ key, label }) => (
          <div key={key} className="grid grid-cols-[70px_minmax(0,1fr)] items-center gap-2 text-xs">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>
              <Bone active={active} className={key === "findings" ? "w-full" : "w-3/4"} />
            </dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

export function ReadScene({
  data,
  shortlist,
  live,
  step,
}: {
  data: ReadContent;
  /** The papers kept at the screen, each to become a card. */
  shortlist: ShortlistPaper[];
  live: boolean;
  /** The step running now, while the run is followed live. */
  step: string | null;
}) {
  const scene = useRef<HTMLDivElement>(null);
  const { follow, session, state } = useWorkspace();
  const currentWorkflow = session.pipeline && !state.plan.some((stage) => stage.stage === "map");
  const hypothesisStatus = session.pipelineStages?.hypothesis;
  const artifactsReady = currentWorkflow && ["COMPLETED", "ACCEPTED"].includes(hypothesisStatus ?? "");
  const artifacts = useLogosHypothesisArtifacts(session.projectId, session.runId, artifactsReady);
  const seen = useRef(data.cards.length);
  const fresh = live ? seen.current : data.cards.length;
  const lastId = data.cards[data.cards.length - 1]?.id;
  useEffect(() => {
    if (!live || !follow || !lastId) return;
    scene.current?.querySelector(`[data-card="${lastId}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [lastId, live, follow]);

  useEffect(() => {
    seen.current = data.cards.length;
  }, [data.cards.length]);

  // While cards are read, each shortlisted paper keeps the place its card will fill. A paper without an abstract
  // gets no card, so the places go once the step ends.
  const carded = new Set(data.cards.map((card) => card.paper_id));
  const waiting = step === "extract" || step === "read" ? shortlist.filter((paper) => !carded.has(paper.id)) : [];
  const total = data.cards.length + waiting.length;
  const target = data.cards.length ? `card:${data.cards[data.cards.length - 1].id}` : null;
  const hasHarness = Boolean(data.progress) || data.activities.length > 0 || data.checks.length > 0;

  if (data.cards.length === 0 && hasHarness) {
    const extract = data.progress?.extract;
    const support = data.progress?.support;
    const appraise = data.progress?.appraise;
    return (
      <div ref={scene} className="relative flex flex-col gap-4">
        {data.progress && (
          <Pane title="Reading & evidence appraisal" aside={data.progress.summary ?? undefined}>
            <div className="flex flex-col gap-4">
              {extract && (
                <ProgressBarRow
                  label="Extracting knowledge cards"
                  done={extract.done}
                  total={extract.total}
                  detail={extract.records.length ? `Papers read: ${extract.records.slice(-6).join(", ")}` : undefined}
                  active={live && extract.done < extract.total}
                  tone="bg-sky-500"
                />
              )}
              {support && (
                <ProgressBarRow
                  label="Checking evidence support"
                  done={support.done}
                  total={support.total}
                  active={live && support.done < support.total}
                  tone="bg-violet-500"
                />
              )}
              {appraise && (
                <ProgressBarRow
                  label="Appraising evidence strength"
                  done={appraise.done}
                  total={appraise.total}
                  detail={
                    [
                      appraise.pending > 0 ? `${appraise.pending} pending` : null,
                      appraise.failed > 0 ? `${appraise.failed} failed` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || undefined
                  }
                  active={live && appraise.done < appraise.total}
                  tone="bg-emerald-500"
                />
              )}
            </div>
          </Pane>
        )}
        {/* the card each kept paper becomes, in the place it will take, while the papers are read */}
        {live && !artifactsReady && (
          <div className="flex flex-col gap-2">
            <div className="grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {(shortlist.length ? shortlist.slice(0, HARNESS_FRAMES) : []).map((paper, i) => (
                <PendingCard key={paper.id} paper={paper} index={i} active={i < 2} wide={false} />
              ))}
              {!shortlist.length &&
                Array.from({ length: 2 }, (_, i) => (
                  <PendingCard
                    // biome-ignore lint/suspicious/noArrayIndexKey: placeholder cards have no ids
                    key={i}
                    paper={{ citation: "A kept paper" }}
                    index={i}
                    active={i === 0}
                    wide={false}
                  />
                ))}
            </div>
            {shortlist.length > HARNESS_FRAMES && (
              <p className="text-center text-muted-foreground text-xs">
                and {shortlist.length - HARNESS_FRAMES} more kept papers, each read into a card the same way
              </p>
            )}
          </div>
        )}
        {artifactsReady && (
          <LogosEvidenceCards
            artifacts={artifacts.artifacts}
            hasHypothesisArtifact={artifacts.hasHypothesisArtifact}
            loading={artifacts.loading}
          />
        )}
      </div>
    );
  }

  return (
    // The limitations collect in a strip above the cards: a side column holding only them left the cards narrow and
    // the column mostly empty.
    <div ref={scene} className="relative flex flex-col gap-4">
      <ReadSummary data={data} waiting={waiting.length} live={live} />
      <div data-read-cards="" className="grid min-w-0 scroll-mt-4 gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {data.cards.map((card, i) => (
          <CardView key={card.id} card={card} fresh={live && i >= fresh} wide={total % 2 === 1 && i === total - 1} />
        ))}
        {waiting.map((paper, i) => (
          <PendingCard
            key={paper.id}
            paper={paper}
            index={data.cards.length + i}
            active={i === 0}
            wide={total % 2 === 1 && data.cards.length + i === total - 1}
          />
        ))}
        {!total && live && (
          <>
            {Array.from({ length: 2 }, (_, i) => (
              <article
                // biome-ignore lint/suspicious/noArrayIndexKey: pending placeholder cards have no ids
                key={`pending-read-${i}`}
                className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-dashed text-sm"
              >
                <header className="flex items-center gap-2 border-b border-dashed px-3 py-2 text-muted-foreground">
                  <BookOpen className="size-3.5 shrink-0" />
                  <Bone active={i === 0} className="w-40" />
                  <span className="ml-auto shrink-0 text-[11px] tabular-nums">
                    {i === 0 ? "Reading" : `Card ${String(i + 1).padStart(2, "0")}`}
                  </span>
                </header>
                <dl className="flex flex-1 flex-col gap-2 px-3 py-2.5">
                  {FIELDS.map(({ key, label }) => (
                    <div key={key} className="grid grid-cols-[70px_minmax(0,1fr)] items-center gap-2 text-xs">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd>
                        <Bone active={i === 0} className={key === "findings" ? "w-full" : "w-3/4"} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </>
        )}
        {!total && !live && (
          <Placeholder className="md:col-span-2 2xl:col-span-3">
            {currentWorkflow ? "No paper was read in this step." : "Each shortlisted paper becomes a card"}
          </Placeholder>
        )}
      </div>
      {artifactsReady && (
        <LogosEvidenceCards
          artifacts={artifacts.artifacts}
          hasHypothesisArtifact={artifacts.hasHypothesisArtifact}
          loading={artifacts.loading}
        />
      )}
      <AgentCursor
        agent={live ? "librarian" : null}
        container={scene}
        target={target}
        version={`${data.cards.length}`}
      />
    </div>
  );
}
