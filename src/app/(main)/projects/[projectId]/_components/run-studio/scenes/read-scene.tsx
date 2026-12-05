"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { BookOpen, TextQuote } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";
import type { CardField, KnowledgeCard, ShortlistPaper } from "@/lib/run-stream/contract";
import type { ReadContent } from "@/lib/run-stream/run-state";

import { AgentCursor, launchFlight } from "../run-bits";
import { shortCite } from "../run-meta";
import { useWorkspace } from "../workspace-context";
import { HarnessActivityFeed, HarnessCheckStrip, ProgressBarRow } from "./harness-live-panel";
import { LogosEvidenceCards, useLogosHypothesisArtifacts } from "./logos-hypothesis-artifacts";
import { Bone, Pane, Placeholder } from "./scene-ui";

const FIELDS: { key: CardField; label: string }[] = [
  { key: "problem", label: "Problem" },
  { key: "method", label: "Method" },
  { key: "data", label: "Data" },
  { key: "metrics", label: "Metrics" },
  { key: "findings", label: "Findings" },
  { key: "limitations", label: "Limitation" },
];

/** Seconds between fields while a card fills in. */
const FIELD_STEP = 0.14;
/** Seconds between the quotes of one card as they open, top field first. */
const QUOTE_STEP = 0.05;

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
      {quotes.map((quote) => (
        <q
          key={quote}
          className="mt-1 block border-foreground/20 border-l-2 pl-2 text-[11px] text-muted-foreground italic leading-snug"
        >
          {quote}
        </q>
      ))}
    </motion.span>
  );
}

function CardView({ card, index, fresh, wide }: { card: KnowledgeCard; index: number; fresh: boolean; wide: boolean }) {
  const [quoted, setQuoted] = useState(false);
  // Fields backed by the abstract's own words; cards from before quotes existed have none.
  const quotes = card.quotes ?? {};
  const backed = FIELDS.filter(({ key }) => card[key] && quotes[key]?.length).map(({ key }) => key);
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
      )}
    >
      <header className="flex items-center gap-2 border-b bg-muted/50 px-3 py-2">
        <BookOpen className="size-3.5 shrink-0 text-muted-foreground" />
        <b className="truncate font-semibold text-xs">{card.citation}</b>
        <span className="ml-auto shrink-0 text-[11px] text-muted-foreground tabular-nums">
          Card {String(index + 1).padStart(2, "0")}
        </span>
        {backed.length > 0 && (
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={quoted}
            title="Every filled field is backed by these words from the abstract, checked word for word"
            onClick={() => setQuoted((open) => !open)}
            className={cn("-my-1 -mr-1.5", quoted && "bg-muted text-foreground")}
          >
            <TextQuote />
            {quoted ? "Hide quotes" : "Quotes"}
          </Button>
        )}
      </header>
      <dl
        className={cn("flex flex-1 flex-col gap-1.5 px-3 py-2.5", wide && "md:grid md:grid-cols-2 md:gap-x-6 2xl:flex")}
      >
        {FIELDS.map(({ key, label }, i) => {
          const value = card[key];
          // Cards are read from abstracts; a field the abstract does not support stays empty.
          const limit = key === "limitations" && Boolean(value);
          return (
            <motion.div
              key={key}
              data-limit={limit ? card.id : undefined}
              initial={fresh ? { opacity: 0, x: -4 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: fresh ? 0.25 + i * FIELD_STEP : 0, duration: 0.3 }}
              className={cn(
                "grid grid-cols-[70px_minmax(0,1fr)] content-start gap-2 text-xs",
                limit && "-mx-1.5 mt-auto rounded-md bg-amber-500/12 px-1.5 py-1",
                limit && wide && "md:col-span-2 2xl:col-span-1",
              )}
            >
              <dt className={cn("text-muted-foreground", limit && "font-medium text-amber-800 dark:text-amber-300")}>
                {label}
              </dt>
              <dd
                className={cn(
                  "leading-snug",
                  key === "findings" && value && "font-medium",
                  !value && "text-muted-foreground/70 italic",
                )}
              >
                {value || "Not in the abstract"}
                <AnimatePresence initial={false}>
                  {quoted && value && quotes[key]?.length ? (
                    <FieldQuotes key="quotes" quotes={quotes[key] ?? []} order={backed.indexOf(key)} />
                  ) : null}
                </AnimatePresence>
              </dd>
            </motion.div>
          );
        })}
      </dl>
    </motion.article>
  );
}

/** A shortlisted paper whose card is still being read, in the place its card will take. */
function PendingCard({
  paper,
  index,
  active,
  wide,
}: {
  paper: ShortlistPaper;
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
            <dt className="text-muted-foreground/70">{label}</dt>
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
  const tray = useRef<HTMLDivElement>(null);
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

  // Once a card's limitation is written, it flies into the gap-material tray.
  useEffect(() => {
    if (data.cards.length <= seen.current || !live) {
      seen.current = data.cards.length;
      return;
    }
    seen.current = data.cards.length;
    const card = data.cards[data.cards.length - 1];
    if (!card.limitations) return;
    const timer = window.setTimeout(
      () => {
        launchFlight(
          scene.current?.querySelector(`[data-limit="${card.id}"]`),
          tray.current?.querySelector(`[data-tray="${card.id}"]`) ?? tray.current,
          "limitation",
          "bg-amber-500 text-amber-950",
        );
      },
      (0.25 + FIELDS.length * FIELD_STEP) * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [data.cards, live]);

  // While cards are read, each shortlisted paper keeps the place its card will fill. A paper without an abstract
  // gets no card, so the places go once the step ends.
  const carded = new Set(data.cards.map((card) => card.paper_id));
  const waiting = step === "extract" || step === "read" ? shortlist.filter((paper) => !carded.has(paper.id)) : [];
  const total = data.cards.length + waiting.length;
  const limited = data.cards.filter((card) => card.limitations);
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
        <HarnessCheckStrip checks={data.checks} live={live} />
        <HarnessActivityFeed activities={data.activities} live={live} />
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
      {currentWorkflow && !live && !artifactsReady && data.cards.length === 0 ? (
        <Pane title="Gap material" aside="No Read cards recorded">
          <Placeholder>No limitation fields were reported during reading.</Placeholder>
        </Pane>
      ) : (
        <div ref={tray}>
          <Pane title="Gap material" aside={`${limited.length} limitation${limited.length === 1 ? "" : "s"}`}>
            {limited.length ? (
              // Each card already shows its limitation in full; here they only collect, so the strip stays short.
              <ul className="flex flex-wrap gap-1.5">
                {limited.map((card) => {
                  const isNew = live && data.cards.indexOf(card) >= fresh;
                  return (
                    <motion.li
                      key={card.id}
                      data-tray={card.id}
                      title={card.limitations}
                      initial={isNew ? { opacity: 0, scale: 0.8 } : false}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: isNew ? 0.25 + FIELDS.length * FIELD_STEP + 0.6 : 0 }}
                      className="inline-flex h-6 items-center whitespace-nowrap rounded-md bg-amber-500/12 px-2 font-medium text-[11px] text-amber-800 dark:text-amber-300"
                    >
                      {shortCite(card.citation)}
                    </motion.li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-muted-foreground text-xs">
                {data.cards.length
                  ? "None of the abstracts states a limitation so far."
                  : "What each paper couldn't answer collects here."}
              </p>
            )}
          </Pane>
        </div>
      )}
      <div className="grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {data.cards.map((card, i) => (
          <CardView
            key={card.id}
            card={card}
            index={i}
            fresh={live && i >= fresh}
            wide={total % 2 === 1 && i === total - 1}
          />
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
                      <dt className="text-muted-foreground/70">{label}</dt>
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
            {currentWorkflow
              ? "No extracted knowledge cards were reported for this step."
              : "Each shortlisted paper becomes a card"}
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
