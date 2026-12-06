"use client";

import { useContext, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check, FileText, Merge, RotateCcw } from "lucide-react";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import type { SearchContent } from "@/lib/run-stream/run-state";

import { AnimatedNumber } from "../animated-number";
import { AgentCursor, PulseDot } from "../run-bits";
import { useReveal, WorkspaceContext } from "../workspace-context";
import { sourceDisplayName } from "./harness-live-panel";
import { BoneRows, Bones, FrameSlot, Pane, Placeholder, TypeText } from "./scene-ui";
import { SearchPlan, useProtocol } from "./search-plan";
import { fmt, plural, StepSummary, type SummaryTile, scrollTo, type TileState, useStep } from "./step-summary";

const SOURCE_TONE: Record<string, string> = {
  openalex: "bg-cyan-600",
  s2: "bg-blue-600",
  semantic_scholar: "bg-blue-600",
  crossref: "bg-amber-600",
  arxiv: "bg-rose-600",
};

/** Heat for a cell: more hits, deeper colour. */
function heat(hits: number) {
  if (hits === 0) return "text-muted-foreground";
  if (hits < 5) return "bg-cyan-500/8";
  if (hits < 20) return "bg-cyan-500/16";
  if (hits < 35) return "bg-cyan-500/28";
  return "bg-cyan-500/40";
}

/** Dots for a query's length: the engines want 3 to 6 words. */
function WordMeter({ words }: { words: number }) {
  const ok = words >= 3 && words <= 6;
  return (
    <span className="flex items-center gap-1.5" title={`${words} words; 3 to 6 is the rule`}>
      <span className="flex gap-0.5">
        {Array.from({ length: 6 }, (_, i) => (
          <i
            key={i}
            className={cn(
              "size-1.5 rounded-full",
              i < words ? (ok ? "bg-emerald-500" : "bg-amber-500") : "bg-foreground/15",
            )}
          />
        ))}
      </span>
      <span className="text-[11px] text-muted-foreground tabular-nums">{words} words</span>
    </span>
  );
}

/** A strategy title the model wrote as an identifier, "benchmarks_and_evidence", reads "Benchmarks and evidence". */
const titleOf = (title: string) =>
  /^[a-z0-9]+(_[a-z0-9]+)+$/.test(title) ? `${title[0].toUpperCase()}${title.slice(1).replaceAll("_", " ")}` : title;

/** Why a source returned less than it was asked for, from the errors the engine kept. */
function sourceTrouble(name: string, stats?: { requests: number; errors?: string[] }) {
  const failed = stats?.errors?.length ?? 0;
  if (!stats || !failed) return null;
  if (!stats.requests) return `${name} did not answer: its column stays empty.`;
  const limited = stats.errors?.some((e) => /429|rate.?limit/i.test(e));
  const of = failed >= stats.requests ? `all ${stats.requests}` : `${failed} of ${stats.requests}`;
  return limited
    ? `${name} turned away ${of} requests: it rate-limited the search, so its column stays empty.`
    : `${name} failed on ${of} requests.`;
}

/** "2026-10-06T07:48:12Z" → "07:48 UTC". */
const utcTime = (iso: string) => `${iso.slice(11, 16)} UTC`;

type Merged = SearchContent["merged"][number];
type MergedRecord = Merged["records"][number];

/** One source can return a paper twice under different ids, so the record id decides when it is known. */
const isKept = (m: Merged, r: MergedRecord) => (m.kept_record ? r.record_id === m.kept_record : r.source === m.kept);

/** Merged papers shown before "Show all". */
const MERGED_SHOWN = 6;

/** Why the kept record won: the most citations, then the longer abstract. */
function keptWhy(m: Merged) {
  const kept = m.records.find((r) => isKept(m, r));
  if (!kept) return "first found";
  const tied = m.records.some((r) => r !== kept && r.citations === kept.citations);
  return tied ? "tied on citations, so the longer abstract" : "the most citations";
}

/** Rows of the search grid shown before "Show all". */
const ROWS_SHOWN = 10;

/** The takeaway of the search, read left to right: the strings sent, the databases asked, what came back and how
 * many different papers that is once duplicates are merged. */
function SearchSummary({
  data,
  raw,
  live,
  finished,
  trouble,
}: {
  data: SearchContent;
  raw: number;
  live: boolean;
  finished: boolean;
  trouble: string[];
}) {
  const step = useStep();
  const protocol = useProtocol(data);
  const screen = step.content("screen");
  const total = data.queries.length * data.sources.length;
  const sent = Object.keys(data.cells).length;
  const answered = Object.values(data.cells).filter((v) => v !== null).length;
  const unique = data.collected?.unique;
  const waiting = Boolean(step.gate) && Boolean(protocol) && !protocol?.locked;

  const plan: SummaryTile = protocol?.locked
    ? { key: "plan", name: "Search plan", state: "ok", label: `Locked · version ${protocol.version}` }
    : waiting
      ? { key: "plan", name: "Search plan", state: "warn", label: "Waiting for your approval", asks: true }
      : protocol
        ? { key: "plan", name: "Search plan", state: live ? "now" : "wait", label: `Draft ${protocol.version}` }
        : data.queries.length && (sent || finished)
          ? // a run from before the plan was sent: the strings it searched are the plan that ran
            { key: "plan", name: "Search plan", state: "ok", label: plural(data.queries.length, "string", "strings") }
          : { key: "plan", name: "Search plan", state: live ? "now" : "wait", label: "Being written" };
  const sending: TileState = finished ? (trouble.length ? "warn" : "ok") : sent ? "now" : "wait";
  const merged: TileState = unique !== undefined ? "ok" : sending === "now" ? "now" : "wait";
  const tiles: SummaryTile[] = [
    {
      key: "from",
      name: "Your question",
      link: "from",
      state: protocol?.question || plan.state === "ok" ? "ok" : "wait",
      label: protocol?.question ? protocol.question : plan.state === "ok" ? "Set before the search" : "Not set yet",
      onClick: scrollTo("[data-search-plan]"),
    },
    { ...plan, onClick: scrollTo("[data-search-plan]") },
    {
      key: "send",
      name: "Ask the databases",
      state: sending,
      label: sent ? `${fmt.format(answered)} of ${fmt.format(total)} answered` : "Not sent yet",
      onClick: scrollTo("[data-search-grid]"),
    },
    {
      key: "merge",
      name: "Remove repeats",
      state: merged,
      label:
        unique !== undefined
          ? `${plural(unique, "paper", "papers")} left of ${fmt.format(raw)}`
          : `${fmt.format(raw)} returned so far`,
      onClick: scrollTo("[data-search-merge]"),
    },
    {
      key: "to",
      name: "Screening",
      link: "to",
      state: screen?.eligibility.length ? "ok" : unique !== undefined ? "now" : "wait",
      label:
        screen?.flow?.screened || screen?.eligibility.length
          ? `${plural(screen.flow?.screened ?? screen.eligibility.length, "paper", "papers")} checked`
          : unique !== undefined
            ? `${plural(unique, "paper", "papers")} to check`
            : "Waits for the search",
      onClick: step.open("screen"),
    },
  ];
  // a later search round adds papers this step did not collect; the screening's PRISMA flow counts them all
  const later = screen?.flow && screen.flow.identified > raw ? screen.flow : null;
  const title =
    unique !== undefined
      ? `${plural(unique, "different paper", "different papers")} found with ${plural(data.queries.length, "search string", "search strings")}${later ? " in the first round" : ""}`
      : sent
        ? "Searching the databases with the locked plan"
        : waiting
          ? "The search plan waits for your approval"
          : "Writing the search plan";
  const line = !finished
    ? sent
      ? `${fmt.format(answered)} of ${fmt.format(total)} requests answered · ${fmt.format(raw)} papers returned so far.`
      : waiting
        ? "Check the words and the rules below, then approve the plan. Nothing is searched before."
        : "The Librarian turns your question into search words and rules for keeping a paper."
    : [
        later
          ? `A later round searched again: ${fmt.format(later.identified)} papers returned in all, ${fmt.format(Math.max(later.identified - later.duplicates_removed, 0))} different. Screening counts them all.`
          : "",
        trouble.length
          ? `${trouble[0]}${trouble.length > 1 ? ` · ${trouble.length - 1} more` : ""}`
          : later
            ? ""
            : "Every database answered. Each different paper is checked against the rules next.",
      ]
        .filter(Boolean)
        .join(" ");
  return (
    <StepSummary
      label="Search in numbers"
      title={title}
      line={line}
      counts={[
        { label: "Strings", value: data.queries.length },
        { label: "Returned", value: raw },
        { label: "Different", value: unique, tone: "text-sky-700 dark:text-sky-300" },
      ]}
      tiles={tiles}
    />
  );
}

/** The parts the search writes after its plan, before any of them has data: the table of papers each string
 * returned from each database, and the list it saves for screening. */
function SearchFrames({ live, sending }: { live: boolean; sending: boolean }) {
  return (
    <div className="grid gap-4">
      <FrameSlot
        title="Papers returned per search string"
        purpose="Code sends every string of the locked plan to each database and counts what comes back."
        now={live && sending}
        wait="After you approve the plan"
      >
        <div className="mb-1 flex h-2.5 items-center gap-1" aria-hidden>
          {Array.from({ length: 24 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: placeholder ticks never reorder
            <i key={i} className="h-1 w-full rounded-full bg-muted" />
          ))}
        </div>
        <BoneRows rows={5} columns={5} active={live && sending} />
      </FrameSlot>
      <FrameSlot
        title="Saved for the next stages"
        purpose="Each different paper once, with its source, ID and citation count, after repeats are merged."
        now={false}
        wait="After the search"
      >
        <Bones n={2} active={false} last="w-1/3" />
      </FrameSlot>
    </div>
  );
}

export function SearchScene({ data, live }: { data: SearchContent; live: boolean }) {
  const scene = useRef<HTMLDivElement>(null);
  const collectRef = useRef<HTMLDivElement>(null);
  const mergeRef = useRef<HTMLDivElement>(null);
  const [allMerged, setAllMerged] = useState(false);
  const [allRows, setAllRows] = useState(false);
  const sent = Object.keys(data.cells);
  useReveal(collectRef, sent.length > 0, live);
  useReveal(mergeRef, data.merged.length + (data.collected ? 1 : 0), live);

  const total = data.queries.length * data.sources.length;
  // The grid counts the plan's queries as they run; the final total also has the extra queries.
  const raw = data.collected?.raw ?? Object.values(data.cells).reduce<number>((a, v) => a + (v ?? 0), 0);
  const extra = data.collected?.expansion;
  // Duplicates that were another source's record of a listed paper; the engine counts the rest.
  const mergedRecords = data.merged.reduce((n, m) => n + m.records.length - 1, 0);
  const repeats = data.collected?.repeats;
  const shownMerged = allMerged ? data.merged : data.merged.slice(0, MERGED_SHOWN);
  const order = data.sources.map((s) => s.name);
  const bySourceOrder = (records: SearchContent["merged"][number]["records"]) =>
    [...records].sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
  const bySource = (sourceId: string) => data.queries.reduce((a, q) => a + (data.cells[`${q.id}:${sourceId}`] ?? 0), 0);
  // The planner usually gives three angles; it may give more.
  const angles = Math.max(3, data.strategies.length);
  const trouble = data.sources
    .map((s) => sourceTrouble(s.name, data.collected?.per_source?.[s.id]))
    .filter((t): t is string => Boolean(t));
  // The merge list shows only the papers the engine reported; a total without any of them has nothing to list.
  const merging = data.merged.length > 0;
  // The search is over once the engine saved what it collected, or when the run is no longer live: a request still
  // out by then got no answer.
  const finished = Boolean(data.collected) || !live;
  // While it runs, the rows show the strings being sent now; after, the first rows, all on request.
  const lastSent = data.queries.reduce(
    (at, q, i) => (data.sources.some((s) => `${q.id}:${s.id}` in data.cells) ? i : at),
    -1,
  );
  const windowEnd = Math.max(ROWS_SHOWN, lastSent + 1);
  const rows =
    allRows || data.queries.length <= ROWS_SHOWN + 2
      ? data.queries
      : finished
        ? data.queries.slice(0, ROWS_SHOWN)
        : data.queries.slice(windowEnd - ROWS_SHOWN, windowEnd);
  const workspace = useContext(WorkspaceContext);
  const hasLegacyScope = Boolean(workspace?.state.stages.scope);
  // A shortlist you rejected sends the run back here; the new search replaces the old one on this screen.
  const again = (workspace?.state.decisions ?? []).filter((d) => d.gateKind === "screen" && d.option === "reject");
  const lastAgain = again.at(-1);

  const planningQueryTarget: string | null =
    hasLegacyScope && sent.length === 0 && data.queries.length
      ? `query:${data.queries[data.queries.length - 1].id}`
      : null;

  const emptyGrid = live ? (
    <SearchFrames live={live} sending={Boolean(data.protocol?.locked)} />
  ) : (
    <Placeholder>Each query then goes to every source</Placeholder>
  );

  const harnessOnly =
    !data.strategies.length &&
    !data.sources.length &&
    (Boolean(data.progress) || data.activities.length > 0 || data.checks.length > 0);

  if (harnessOnly) {
    const rounds = data.rounds.length > 0 ? data.rounds : data.progress ? [data.progress] : [];
    const totalQueries = rounds.reduce((sum, item) => sum + item.queries, 0);
    const allSources = [...new Set(rounds.flatMap((item) => item.sources))];
    return (
      <div ref={scene} className="relative flex flex-col gap-4">
        {!hasLegacyScope && <SearchPlan data={data} live={live} />}
        {!rounds.length && live && <SearchFrames live={live} sending={false} />}
        {rounds.length > 0 && (
          <Pane
            title="Literature search"
            aside={
              rounds.length > 1
                ? `${rounds.length} rounds · ${totalQueries} ${totalQueries === 1 ? "query" : "queries"}`
                : `Round ${rounds[0].round} · ${rounds[0].queries} ${rounds[0].queries === 1 ? "query" : "queries"}`
            }
          >
            <div className="flex flex-col gap-3">
              {rounds.length > 1 ? (
                <ol className="flex flex-col divide-y">
                  {rounds.map((round, index) => {
                    const isLatest = index === rounds.length - 1;
                    return (
                      <li key={round.round} className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 font-mono font-semibold text-[10.5px] text-foreground">
                            R{round.round}
                          </span>
                          <span className="font-mono text-muted-foreground tabular-nums">
                            {round.queries} {round.queries === 1 ? "query" : "queries"}
                          </span>
                          {isLatest && live && <PulseDot className="bg-cyan-500" />}
                        </div>
                        {round.summary && <p className="text-sm leading-relaxed">{round.summary}</p>}
                      </li>
                    );
                  })}
                </ol>
              ) : (
                rounds[0].summary && (
                  <p className="flex items-center gap-2 text-sm leading-relaxed">
                    {live && <PulseDot className="bg-cyan-500" />}
                    <span>{rounds[0].summary}</span>
                  </p>
                )
              )}
              {allSources.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {allSources.map((src) => (
                    <li
                      key={src}
                      className="inline-flex items-center gap-1.5 rounded-md bg-muted/70 px-2.5 py-1 font-medium text-xs ring-1 ring-foreground/10"
                    >
                      <i className={cn("size-2 rounded-sm", SOURCE_TONE[src] ?? "bg-sky-500")} />
                      {sourceDisplayName(src)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Pane>
        )}
      </div>
    );
  }

  return (
    <div ref={scene} className="relative flex flex-col gap-4">
      {lastAgain && (
        <p className="flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2 text-muted-foreground text-xs">
          <RotateCcw className="mt-px size-3.5 shrink-0" />
          <span>
            <b className="font-medium text-foreground">Search {again.length + 1}.</b> You rejected the shortlist of the
            search before, so this one replaces it
            {lastAgain.note ? (
              <>
                , with your note: <q className="text-foreground">{lastAgain.note}</q>
              </>
            ) : (
              "."
            )}
          </span>
        </p>
      )}
      {!hasLegacyScope && <SearchSummary data={data} raw={raw} live={live} finished={finished} trouble={trouble} />}
      {!hasLegacyScope ? (
        <div data-search-plan="" className="scroll-mt-4">
          <SearchPlan data={data} live={live} />
        </div>
      ) : (
        <div className={cn("grid gap-4", angles === 4 ? "lg:grid-cols-2" : "lg:grid-cols-3")}>
          {data.strategies.map((strategy, si) => {
            const queries = data.queries.filter((q) => q.strategy_id === strategy.id);
            return (
              <motion.section
                key={strategy.id}
                initial={live ? { opacity: 0, y: 10 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                className="flex min-w-0 flex-col gap-2.5 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
              >
                <header className="flex items-start gap-2 text-sm">
                  <b className="inline-flex h-5 shrink-0 items-center rounded-md bg-cyan-500/12 px-1.5 font-mono font-semibold text-[11px] text-cyan-700 dark:text-cyan-300">
                    {strategy.id}
                  </b>
                  <b className="min-w-0 text-pretty font-semibold leading-5">{titleOf(strategy.title)}</b>
                  <span className="ml-auto shrink-0 whitespace-nowrap text-[11px] text-muted-foreground leading-5">
                    angle {si + 1} of {angles}
                  </span>
                </header>
                <p className="-mt-1 text-muted-foreground text-xs">{strategy.why}</p>
                <ul className="flex flex-col gap-1.5">
                  {queries.map((q) => (
                    <motion.li
                      key={q.id}
                      data-cursor={`query:${q.id}`}
                      initial={live ? { opacity: 0, x: -6 } : false}
                      animate={{ opacity: 1, x: 0 }}
                      className="flex items-center gap-2.5 rounded-lg bg-muted/60 px-2.5 py-1.5"
                    >
                      <TypeText
                        text={q.text}
                        live={live}
                        speed={70}
                        className="min-w-0 flex-1 truncate font-mono text-xs"
                      />
                      <WordMeter words={q.text.split(" ").length} />
                    </motion.li>
                  ))}
                </ul>
                <span className="mt-auto flex items-center gap-1.5 border-t pt-2 text-[11px] text-muted-foreground">
                  {queries.length} {queries.length === 1 ? "query" : "queries"}
                  {queries.length > 0 && queries.every((q) => q.text.split(" ").length <= 6) && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                      <Check className="size-3" />
                      all short enough
                    </span>
                  )}
                </span>
              </motion.section>
            );
          })}
          {data.strategies.length > 0 &&
            data.strategies.length < angles &&
            Array.from({ length: angles - data.strategies.length }, (_, i) => (
              <Placeholder key={`angle-${data.strategies.length + i}`} className="h-full">
                Angle {data.strategies.length + i + 1} of {angles}
              </Placeholder>
            ))}
          {!data.strategies.length && (
            <Placeholder className="lg:col-span-3">Search angles are planned first</Placeholder>
          )}
        </div>
      )}

      <div className={cn("grid gap-4", merging && "xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)]")}>
        <div ref={collectRef} data-search-grid="" className="flex min-w-0 scroll-mt-4 flex-col gap-4">
          {data.sources.length ? (
            <Pane
              title={
                <span className="inline-flex items-center gap-2">
                  <span>Papers returned per search string</span>
                  <span className="rounded bg-muted px-1.5 py-px font-mono font-normal text-[10.5px] text-muted-foreground">
                    Code
                  </span>
                </span>
              }
              aside={
                finished ? `${sent.length} of ${total} requests sent` : `Sending ${sent.length} of ${total} requests`
              }
              className={data.collected ? undefined : "flex-1"}
            >
              <div className="mb-3 flex h-2.5 items-center gap-1" aria-hidden>
                {Array.from({ length: total }, (_, i) => {
                  const key = sent[i];
                  const source = key?.split(":")[1];
                  const pending = key ? data.cells[key] === null : false;
                  return (
                    <motion.i
                      key={key ?? `slot-${i}`}
                      className={cn(
                        "w-full rounded-full",
                        key ? SOURCE_TONE[source ?? ""] : "bg-muted",
                        key ? "h-full" : "h-1",
                        pending && "animate-pulse",
                      )}
                      initial={key && live ? { scaleY: 0.2, opacity: 0 } : false}
                      animate={{ scaleY: 1, opacity: 1 }}
                      style={{ transformOrigin: "bottom" }}
                    />
                  );
                })}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-muted-foreground text-xs">
                    <tr className="border-b">
                      <th className="pr-3 pb-2 text-left font-medium">Search string</th>
                      {data.sources.map((s) => (
                        <th key={s.id} className="whitespace-nowrap px-2.5 pb-2 text-right font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            <i className={cn("size-2 rounded-sm", SOURCE_TONE[s.id])} />
                            {s.name}
                          </span>
                        </th>
                      ))}
                      <th className="pb-2 pl-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((q) => {
                      const row = data.sources.map((s) => data.cells[`${q.id}:${s.id}`]);
                      const sum = row.reduce<number>((a, v) => a + (v ?? 0), 0);
                      return (
                        <tr key={q.id} className="border-b last:border-0">
                          <td className="w-full min-w-32 max-w-0 py-1.5 pr-3 text-[13px]">
                            <span className="block truncate" title={q.text}>
                              {q.text}
                            </span>
                          </td>
                          {data.sources.map((s, i) => {
                            const v = row[i];
                            const key = `${q.id}:${s.id}`;
                            return (
                              <td key={s.id} data-cursor={`cell:${key}`} className="px-0.5 py-0.5 text-right">
                                {v === undefined ? (
                                  <span className="block px-2 py-1 text-muted-foreground">·</span>
                                ) : v === null && finished ? (
                                  <span
                                    className="block px-2 py-1 text-muted-foreground"
                                    title={`No answer from ${s.name}`}
                                  >
                                    –
                                  </span>
                                ) : v === null ? (
                                  <span className="flex justify-end px-2 py-1.5">
                                    <PulseDot className={SOURCE_TONE[s.id]} />
                                  </span>
                                ) : (
                                  <motion.span
                                    initial={live ? { scale: 0.7, opacity: 0 } : false}
                                    animate={{ scale: 1, opacity: 1 }}
                                    transition={{ type: "spring", stiffness: 500, damping: 24 }}
                                    className={cn(
                                      "ml-auto block w-fit min-w-10 rounded-md px-2 py-1 text-right font-mono text-xs tabular-nums transition-colors",
                                      heat(v),
                                    )}
                                  >
                                    {v}
                                  </motion.span>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-1 pl-2 text-right font-mono font-semibold text-xs tabular-nums">
                            {row.some((v) => v !== undefined) ? sum : ""}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 font-mono font-semibold text-xs">
                      <td className="pt-2 pr-3 font-medium font-sans text-muted-foreground">
                        All {data.queries.length} strings
                      </td>
                      {data.sources.map((s) => (
                        <td key={s.id} className="px-2.5 pt-2 text-right tabular-nums">
                          <AnimatedNumber value={bySource(s.id)} duration={400} />
                        </td>
                      ))}
                      <td className="pt-2 pl-2 text-right tabular-nums">
                        <AnimatedNumber value={raw} duration={400} />
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {data.queries.length > rows.length || allRows
                ? data.queries.length > ROWS_SHOWN + 2 && (
                    <Button variant="ghost" size="xs" className="mt-2" onClick={() => setAllRows((v) => !v)}>
                      {allRows ? "Show fewer" : `Show all ${data.queries.length} search strings`}
                    </Button>
                  )
                : null}
              {trouble.map((t) => (
                <p key={t} className="mt-3 text-muted-foreground text-xs">
                  {t}
                </p>
              ))}
            </Pane>
          ) : (
            emptyGrid
          )}
          {data.collected && (
            <Pane title="Saved for the next stages" className="flex-1">
              <div data-cursor="files" className="flex flex-col gap-1.5">
                <span className="text-muted-foreground text-xs">
                  {data.collected.duplicates} duplicates merged. Collected at {utcTime(data.collected.collected_at)},
                  with each paper's source, ID and citation count.
                </span>
                {data.collected.files.map((f, i) => (
                  <motion.span
                    key={f.name}
                    initial={live ? { opacity: 0, x: -6 } : false}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.15 }}
                    className="flex items-center gap-2 text-xs"
                  >
                    <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                    <b className="shrink-0 font-medium">{f.name}</b>
                    <span className="truncate text-muted-foreground">{f.detail}</span>
                  </motion.span>
                ))}
              </div>
            </Pane>
          )}
        </div>

        {/* Side by side, the collecting column sets the height and the merge list scrolls inside it, so the
            cards on the left keep their own height. */}
        <div
          ref={mergeRef}
          data-search-merge=""
          className={cn("relative min-w-0 scroll-mt-4 flex-col", merging ? "flex" : "hidden")}
        >
          {merging && (
            <Pane title="The same paper from several databases" className="flex flex-1 flex-col xl:absolute xl:inset-0">
              <p className="-mt-2 mb-3 text-muted-foreground text-xs">
                Same DOI, arXiv ID or title. Keeps the record with the most citations, then the longer abstract; the
                others fill its gaps, such as a missing DOI.
              </p>
              {hasLegacyScope && (
                <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-center">
                  <span className="rounded-lg bg-muted/70 px-2 py-2">
                    <AnimatedNumber value={raw} className="block font-mono font-semibold text-xl tabular-nums" />
                    <span className="text-muted-foreground text-xs">hits</span>
                  </span>
                  <ArrowRight className="size-4 text-muted-foreground" />
                  <span className="rounded-lg bg-cyan-500/12 px-2 py-2">
                    {data.collected ? (
                      <AnimatedNumber
                        value={data.collected.unique}
                        className="block font-mono font-semibold text-cyan-700 text-xl tabular-nums dark:text-cyan-300"
                      />
                    ) : (
                      <span className="block font-mono font-semibold text-muted-foreground text-xl">…</span>
                    )}
                    <span className="text-muted-foreground text-xs">unique papers</span>
                  </span>
                </div>
              )}
              <div className="-mr-2 flex min-h-0 flex-1 flex-col overflow-y-auto pr-2">
                {extra && extra.queries > 0 && (
                  <p className="mb-3 text-muted-foreground text-xs">
                    The hits include {extra.hits.toLocaleString("en-US")} from {extra.queries} extra{" "}
                    {extra.queries === 1 ? "query" : "queries"} built from the topic's words, outside the plan above.
                  </p>
                )}
                <ul className="flex flex-col gap-2">
                  {shownMerged.map((m, i) => (
                    <motion.li
                      key={m.title}
                      data-cursor={`merged:${i}`}
                      initial={live ? { opacity: 0, y: 6 } : false}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex flex-col gap-1.5 rounded-lg border px-3 py-2 text-xs"
                    >
                      <span className="line-clamp-2 font-medium text-[12.5px] leading-snug">{m.title}</span>
                      <ul className="flex flex-col gap-1">
                        {bySourceOrder(m.records).map((r, k) => {
                          const kept = isKept(m, r);
                          return (
                            <motion.li
                              key={r.record_id}
                              initial={live ? { y: (k - (m.records.length - 1) / 2) * -10, opacity: 0 } : false}
                              animate={{ y: 0, opacity: kept ? 1 : 0.55 }}
                              transition={{ delay: live ? 0.15 + k * 0.1 : 0, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                              className={cn(
                                "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-md px-2 py-1 transition-colors duration-500",
                                kept ? "bg-cyan-500/10 ring-1 ring-cyan-500/30" : "bg-muted/60",
                              )}
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                {kept ? (
                                  <Check className="size-3 shrink-0 text-cyan-700 dark:text-cyan-300" />
                                ) : (
                                  <Merge className="size-3 shrink-0 text-muted-foreground" />
                                )}
                                <span className={cn("truncate", kept && "font-medium")}>{r.source}</span>
                              </span>
                              <span
                                className={cn(
                                  "inline-flex h-4 items-center rounded px-1 text-[10px]",
                                  r.has_doi
                                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                    : "bg-muted text-muted-foreground",
                                )}
                              >
                                {r.has_doi ? "DOI" : "No DOI"}
                              </span>
                              <span className="w-24 text-right text-muted-foreground tabular-nums">
                                {r.citations.toLocaleString("en-US")} citations
                              </span>
                            </motion.li>
                          );
                        })}
                      </ul>
                      <motion.span
                        initial={live ? { opacity: 0, y: 3 } : false}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: live ? 0.6 + m.records.length * 0.1 : 0 }}
                        className="text-[11px] text-muted-foreground"
                      >
                        {m.records.length} records → 1. Kept {m.kept}: {keptWhy(m)}.
                      </motion.span>
                    </motion.li>
                  ))}
                </ul>
                {data.merged.length > MERGED_SHOWN && (
                  <Button variant="ghost" size="xs" className="mt-2 self-start" onClick={() => setAllMerged((v) => !v)}>
                    {allMerged ? "Show fewer" : `Show all ${data.merged.length} merged papers`}
                  </Button>
                )}
                {data.collected && repeats != null && (
                  <p className="mt-3 text-muted-foreground text-xs">
                    {data.collected.duplicates.toLocaleString("en-US")} duplicates in all:{" "}
                    {mergedRecords.toLocaleString("en-US")} records merged into the {data.merged.length} papers above
                    {repeats > 0 &&
                      `, and ${repeats.toLocaleString("en-US")} times a source returned the same record to another query`}
                    .
                  </p>
                )}
              </div>
            </Pane>
          )}
        </div>
      </div>
      {planningQueryTarget && (
        <AgentCursor
          agent={live ? "librarian" : null}
          container={scene}
          target={planningQueryTarget}
          version={`${data.queries.length}`}
        />
      )}
    </div>
  );
}
