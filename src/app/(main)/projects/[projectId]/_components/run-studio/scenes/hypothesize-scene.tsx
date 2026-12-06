"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import {
  ArrowRight,
  CircleCheck,
  CircleSlash,
  LayoutList,
  Lightbulb,
  MessagesSquare,
  Scale,
  ScanSearch,
  Swords,
  TriangleAlert,
} from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";

import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import type {
  AgentRole,
  DebateTurn,
  Gap,
  Hypothesis,
  NoveltyCheck,
  ReviewFinding,
  StandingObjection,
  Tension,
} from "@/lib/run-stream/contract";
import type { DraftState, FeedItem, HypothesizeContent } from "@/lib/run-stream/run-state";

import { CitedText } from "../cite";
import { FalsifyLine } from "../falsify-line";
import { AgentAvatar, AgentCursor, PulseDot, WorkOrb } from "../run-bits";
import { AGENTS } from "../run-meta";
import { useReveal, useWorkspace } from "../workspace-context";
import { DebateBoard, FLAW, SEVERITY, STANCE, STANCE_ORDER } from "./debate-board";
import { threadsOf, VERDICT_THREAD } from "./debate-positions";
import { bySeverity, FINDING_SEVERITY, findingTarget } from "./findings";
import { LiveProposalsPane, parseHarnessCheckReason } from "./harness-live-panel";
import { LogosHypothesisOutput, useLogosHypothesisArtifacts } from "./logos-hypothesis-artifacts";
import { RevisionPanel } from "./revision-panel";
import { Bone, BoneRows, DecisionLedger, FrameSlot, Pane, Placeholder, Strike } from "./scene-ui";
import { RunningBar, ScanSweep } from "./stage-live-ui";
import { fmt, plural, StepSummary, type SummaryTile, scrollTo, type TileState, useStep } from "./step-summary";

const LANES: { agent: AgentRole; asks: string }[] = [
  { agent: "theorist", asks: "Proposes claims from the gaps" },
  { agent: "methodologist", asks: "Asks whether it can be measured" },
  { agent: "skeptic", asks: "Looks for how it could fail" },
];

/** "3 proposals · 3 answers · ranked by the PI": what a debate of whole positions held. */
function debateSummary(turns: DebateTurn[]) {
  const proposals = turns.filter((t) => t.stance === "propose").length;
  const answers = turns.filter((t) => t.stance === "refine").length;
  const parts = [`${proposals} ${proposals === 1 ? "proposal" : "proposals"}`];
  if (answers) parts.push(`${answers} ${answers === 1 ? "answer" : "answers"}`);
  if (turns.some((t) => t.actor === "pi")) parts.push("ranked by the PI");
  return parts.join(" · ");
}

/** Turns that name the idea they argue about form threads; whole positions (one per perspective) do not. */
function debateAside(turns: DebateTurn[], threads: number) {
  if (!turns.length) return "Three perspectives debate the gaps first";
  if (!turns.some((t) => t.about)) return debateSummary(turns);
  return `${threads} ${threads === 1 ? "idea" : "ideas"} · ${turns.length} turns · every idea must survive all three`;
}

/** How deep a reply sits: a reply to a reply is indented twice. */
function depthOf(turn: DebateTurn, byId: Map<string, DebateTurn>) {
  let depth = 0;
  let at = turn;
  while (at.reply_to && depth < 2) {
    const parent = byId.get(at.reply_to);
    if (!parent) break;
    depth += 1;
    at = parent;
  }
  return depth;
}

function Outcome({
  id,
  data,
  threadIds,
  debating,
  quiet,
}: {
  id: string;
  data: HypothesizeContent;
  threadIds: string[];
  debating: boolean;
  /** Say only how the idea ended: written or set aside. */
  quiet?: boolean;
}) {
  const drafted = data.drafts[id];
  // An idea set aside without its own thread belongs to the thread that raised it, matched by its letter.
  const asides = data.asides.filter((a) => a.id === id || (!threadIds.includes(a.id) && a.id[0] === id[0]));
  if (drafted)
    return (
      <motion.span
        initial={{ scale: 0.7, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="inline-flex h-5 items-center gap-1 rounded-full bg-emerald-500/12 px-2 font-medium text-[11px] text-emerald-700 dark:text-emerald-300"
      >
        <CircleCheck className="size-3" />
        Written as {id}
      </motion.span>
    );
  if (asides.length)
    return (
      <motion.span
        initial={{ scale: 0.7, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="inline-flex h-5 items-center gap-1 rounded-full bg-rose-500/10 px-2 font-medium text-[11px] text-rose-700 dark:text-rose-300"
      >
        <CircleSlash className="size-3" />
        Set aside{asides.length > 1 ? ` · ${asides.length} ideas` : ""}
      </motion.span>
    );
  if (quiet) return null;
  return debating ? (
    <span className="inline-flex h-5 items-center gap-1.5 rounded-full bg-sky-500/10 px-2 font-medium text-[11px] text-sky-700 dark:text-sky-300">
      <PulseDot className="bg-sky-500" />
      Debating
    </span>
  ) : (
    <span className="inline-flex h-5 items-center rounded-full bg-muted px-2 text-[11px] text-muted-foreground">
      Debated
    </span>
  );
}

/** A challenge's severity, and for a fatal one its flaw and where it is. */
function SeverityTag({ turn, pop }: { turn: DebateTurn; pop: boolean }) {
  if (turn.stance !== "challenge" || !turn.severity) return null;
  const meta = SEVERITY[turn.severity];
  const detail = turn.flaw ? `${FLAW[turn.flaw]}${turn.field ? ` (in ${turn.field})` : ""}` : "";
  return (
    <motion.span
      initial={pop ? { opacity: 0, x: -4 } : false}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: pop ? 0.15 : 0, duration: 0.3 }}
      title={turn.card_id ? `${detail}; see ${turn.card_id}` : detail || undefined}
      className={cn("inline-flex h-5 items-center rounded-md px-1.5 font-medium text-[11px]", meta.className)}
    >
      {meta.label}
      {turn.flaw && <span className="ml-1 font-normal opacity-80">· {FLAW[turn.flaw]}</span>}
    </motion.span>
  );
}

function StanceChip({ turn, pop }: { turn: DebateTurn; pop: boolean }) {
  const meta = STANCE[turn.stance] ?? STANCE.propose;
  const Icon = meta.icon;
  // In the review a critic either accepts the answer to its objection or upholds the objection.
  let label = meta.label;
  if (turn.phase === "review" && turn.answers?.length)
    label = turn.stance === "concede" ? "Accepts the answer" : "Objection stands";
  return (
    <motion.span
      initial={pop ? { scale: 0.5, opacity: 0 } : false}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 520, damping: 22, delay: 0.05 }}
      className={cn("inline-flex h-5 items-center gap-1 rounded-md px-1.5 font-medium text-[11px]", meta.className)}
    >
      <motion.span
        initial={pop ? { rotate: -25 } : false}
        animate={{ rotate: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 12, delay: 0.1 }}
        className="inline-flex"
      >
        <Icon className="size-3" />
      </motion.span>
      {label}
    </motion.span>
  );
}

/** The replies a turn drew, one chip per stance: who challenged it, who agreed, who asked how to test it. */
function Reactions({ replies, live }: { replies: DebateTurn[]; live: boolean }) {
  if (!replies.length) return null;
  const groups = STANCE_ORDER.map((stance) => ({
    stance,
    agents: [...new Set(replies.filter((r) => r.stance === stance).map((r) => r.actor))],
  })).filter((g) => g.agents.length);
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      <AnimatePresence initial={false}>
        {groups.map(({ stance, agents }) => {
          const meta = STANCE[stance];
          const Icon = meta.icon;
          const who = agents.map((a) => AGENTS[a]?.name ?? a).join(" and ");
          return (
            <motion.span
              key={stance}
              layout
              initial={live ? { scale: 0.4, opacity: 0, y: 4 } : false}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 480, damping: 24 }}
              title={`${who} ${agents.length === 1 ? meta.label.toLowerCase() : meta.label.toLowerCase().replace(/s$/, "")} this`}
              className={cn(
                "inline-flex h-6 items-center gap-1.5 rounded-full py-0.5 pr-1 pl-2 font-medium text-[11px]",
                meta.className,
              )}
            >
              <Icon className="size-3" />
              <span className="relative inline-flex h-4 min-w-2 justify-center overflow-hidden font-mono tabular-nums">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={agents.length}
                    initial={{ y: 10, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: -10, opacity: 0 }}
                    transition={{ type: "spring", stiffness: 500, damping: 30 }}
                  >
                    {agents.length}
                  </motion.span>
                </AnimatePresence>
              </span>
              <span className="flex -space-x-1.5">
                {agents.map((agent) => (
                  <motion.span
                    key={agent}
                    layout
                    initial={live ? { scale: 0, x: -6 } : false}
                    animate={{ scale: 1, x: 0 }}
                    transition={{ type: "spring", stiffness: 500, damping: 26 }}
                    className="inline-flex rounded-full ring-2 ring-card"
                  >
                    <AgentAvatar agent={agent} size="sm" />
                  </motion.span>
                ))}
              </span>
            </motion.span>
          );
        })}
      </AnimatePresence>
    </span>
  );
}

/** A soft wash that fades out: a reply just landed on this turn, or the summary pointed here. */
function Flash({ className }: { className?: string }) {
  return (
    <motion.span
      aria-hidden
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{ duration: 1.6, ease: "easeOut" }}
      className={cn("pointer-events-none absolute rounded-xl bg-sky-500/10 ring-1 ring-sky-500/30", className)}
    />
  );
}

function Thread({
  id,
  turns,
  byId,
  replies,
  data,
  threadIds,
  newest,
  debating,
  live,
  flash,
}: {
  id: string;
  turns: DebateTurn[];
  byId: Map<string, DebateTurn>;
  replies: Map<string, DebateTurn[]>;
  data: HypothesizeContent;
  threadIds: string[];
  newest?: DebateTurn;
  debating: boolean;
  live: boolean;
  /** Changes each time the summary points at this thread. */
  flash?: number;
}) {
  const isIdea = !id.startsWith("H");
  return (
    <motion.section
      layout="position"
      data-thread={id}
      initial={live ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className="relative grid scroll-mt-24 gap-x-4 gap-y-2.5 border-t pt-3.5 first:border-t-0 first:pt-0 md:grid-cols-[132px_minmax(0,1fr)]"
    >
      {flash !== undefined && <Flash key={flash} className="-inset-x-2 -top-1 -bottom-2" />}
      <div className="flex flex-wrap items-center gap-2 md:flex-col md:items-start">
        <b
          className={cn(
            "inline-flex h-6 items-center rounded-md px-2 font-bold font-mono text-xs",
            isIdea ? "bg-muted text-muted-foreground" : "bg-primary text-primary-foreground",
          )}
        >
          {id}
        </b>
        {/* The PI's verdict closes the debate; it is not an idea that is still argued. */}
        {id !== VERDICT_THREAD && <Outcome id={id} data={data} threadIds={threadIds} debating={debating} />}
        <span className="text-[11px] text-muted-foreground">
          {turns.length} turn{turns.length === 1 ? "" : "s"}
        </span>
      </div>
      <ol className="flex min-w-0 flex-col gap-2.5">
        {turns.map((turn) => {
          const reply = turn.reply_to ? byId.get(turn.reply_to) : undefined;
          const depth = depthOf(turn, byId);
          const agent = turn.actor && AGENTS[turn.actor] ? AGENTS[turn.actor] : AGENTS.theorist;
          const isNewest = live && turn.id === newest?.id;
          // A reply that just came in washes over the turn it answers, so the eye goes there too.
          const struck = live && newest?.reply_to === turn.id;
          return (
            <motion.li
              key={turn.id}
              data-cursor={`turn:${turn.id}`}
              initial={live ? { opacity: 0, x: -6 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.35 }}
              className={cn(
                "relative grid grid-cols-[28px_minmax(0,1fr)] gap-2.5",
                depth === 1 && "ml-6",
                depth === 2 && "ml-12",
              )}
            >
              {depth > 0 && (
                <span
                  aria-hidden
                  className="absolute -top-2 -left-4 h-5 w-3 rounded-bl-md border-foreground/15 border-b border-l"
                />
              )}
              {struck && <Flash key={newest?.id} className="-inset-x-1.5 -inset-y-1" />}
              <AgentAvatar agent={turn.actor} />
              <div className="min-w-0">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <b className={cn("font-semibold", agent.text)}>{agent.name}</b>
                  <StanceChip turn={turn} pop={isNewest} />
                  <SeverityTag turn={turn} pop={isNewest} />
                  {reply && AGENTS[reply.actor] && (
                    <span className="text-muted-foreground">replying to {AGENTS[reply.actor].name}</span>
                  )}
                </span>
                <p className="mt-0.5 max-w-[78ch] whitespace-pre-line text-sm leading-snug">
                  <CitedText text={turn.text} live={isNewest} speed={150} />
                </p>
                {turn.note && (
                  <motion.p
                    initial={isNewest ? { opacity: 0 } : false}
                    animate={{ opacity: 1 }}
                    transition={{ delay: isNewest ? 0.4 : 0, duration: 0.35 }}
                    className="mt-1 max-w-[78ch] text-muted-foreground text-xs leading-snug"
                  >
                    <b className="font-medium text-foreground/80">Why: </b>
                    <CitedText text={turn.note} />
                  </motion.p>
                )}
                <Reactions replies={replies.get(turn.id) ?? []} live={live} />
              </div>
            </motion.li>
          );
        })}
      </ol>
    </motion.section>
  );
}

/** Turns held in the debate before the first one is said. */
const FRAME_TURNS = 2;

/** A turn's place in the debate, before anyone has spoken. */
function PendingTurn({ active }: { active: boolean }) {
  return (
    <div aria-hidden className="grid grid-cols-[28px_minmax(0,1fr)] gap-2.5">
      <span className="size-7 rounded-full bg-muted" />
      <span className="flex min-w-0 flex-col gap-2 pt-1">
        <Bone active={active} className="h-2 w-1/4" />
        <Bone active={active} />
        <Bone active={active} className="w-3/5" />
      </span>
    </div>
  );
}

/** Seconds between the four parts of a hypothesis while it is written. */
const PART_STEP = 0.35;

type Aside = HypothesizeContent["asides"][number];

/** An idea set aside. At a hypotheses gate in change mode, one the debate left out can be kept anyway. */
function AsideRow({
  aside,
  live,
  editing,
  keepable,
}: {
  aside: Aside;
  live: boolean;
  editing: boolean;
  keepable: string[];
}) {
  const { kept, toggleKeep } = useWorkspace();
  const canKeep = editing && keepable.includes(aside.id);
  const isKept = kept.includes(aside.id);
  const body = (
    <>
      <span className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono font-semibold">
        {aside.id}
      </span>
      <span className="pt-0.5">
        {isKept ? (
          <span>{aside.statement}</span>
        ) : (
          <Strike live={live} className="text-muted-foreground">
            {aside.statement}
          </Strike>
        )}
        <span
          className={cn(
            "ml-1.5",
            aside.kind === "not_used" ? "text-muted-foreground" : "text-rose-700 dark:text-rose-300",
          )}
        >
          {aside.reason}
        </span>
        {canKeep && (
          <motion.span
            layout
            className={cn(
              "ml-2 inline-flex h-5 items-center gap-1 rounded-full px-2 align-[1px] font-medium text-[11px]",
              isKept ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground",
            )}
          >
            {isKept && <CircleCheck className="size-3" />}
            {isKept ? "Kept by you" : "Keep anyway"}
          </motion.span>
        )}
      </span>
    </>
  );
  if (canKeep)
    return (
      <button
        type="button"
        onClick={() => toggleKeep(aside.id)}
        aria-pressed={isKept}
        className={cn(
          "-m-1.5 grid grid-cols-[auto_1fr] items-start gap-2 rounded-lg p-1.5 text-left text-xs ring-1 transition-[background-color,box-shadow] duration-300",
          isKept ? "bg-emerald-500/8 ring-emerald-500/40" : "ring-transparent hover:ring-foreground/20",
        )}
      >
        {body}
      </button>
    );
  return (
    <motion.div
      initial={live ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      className="grid grid-cols-[auto_1fr] items-start gap-2 text-xs"
    >
      {body}
    </motion.div>
  );
}

/** When the novelty search found nothing, only the run's own papers were compared: no match there is not a green light. */
function noveltyVerdict(novelty: NoveltyCheck): { label: string; tone: string } {
  if (novelty.verdict === "tested") return { label: "Already tested", tone: "text-amber-800 dark:text-amber-300" };
  if (!novelty.novel) return { label: "Close match found", tone: "text-amber-800 dark:text-amber-300" };
  if (novelty.searched === false)
    return {
      label:
        novelty.verdict === "related" ? "Related work in this run's papers" : "No close match in this run's papers",
      tone: "text-muted-foreground",
    };
  if (novelty.verdict === "related")
    return { label: "Related work, not yet tested", tone: "text-sky-700 dark:text-sky-300" };
  if (novelty.verdict === "new")
    return { label: "No prior test found", tone: "text-emerald-700 dark:text-emerald-300" };
  return { label: "No close match found", tone: "text-emerald-700 dark:text-emerald-300" };
}

/** How the novelty check was made, so the verdict is read for what it is. */
function noveltyFootnote(novelty: NoveltyCheck): string {
  if (novelty.verdict)
    return novelty.searched === false
      ? "The search for other papers found nothing, so the model read only this run's closest papers and judged whether one tests this prediction. Not proof of novelty."
      : "The model read the closest papers the search found and judged whether one tests this prediction. Not proof of novelty.";
  return novelty.searched === false
    ? "The search for other papers found nothing, so only this run's papers were checked, by word overlap. A heuristic, not proof of novelty."
    : "Checked against the papers this run retrieved, by word overlap. A heuristic, not proof of novelty.";
}

function ObjectionLine({ o }: { o: StandingObjection }) {
  return (
    <li className="grid grid-cols-[auto_1fr] items-start gap-2">
      <AgentAvatar agent={o.by} size="sm" />
      <span className="leading-snug">
        {o.flaw && <b className="mr-1 font-medium">{FLAW[o.flaw]}.</b>}
        <CitedText text={o.text} />
        <span className="ml-1 text-muted-foreground">({o.about})</span>
      </span>
    </li>
  );
}

/** Where a hypothesis comes from in the debate: the threads it is built from and, when merged, what each gave. */
function Provenance({ h, fresh }: { h: Hypothesis; fresh: boolean }) {
  if (!h.from?.length && !h.merge_note) return null;
  return (
    <motion.div
      initial={fresh ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: fresh ? 0.1 : 0, duration: 0.35 }}
      className="flex flex-col gap-2 text-xs"
    >
      {h.from?.length ? (
        <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
          Built from
          {h.from.map((id) => (
            <span
              key={id}
              className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono font-semibold text-[11px] text-foreground"
            >
              {id}
            </span>
          ))}
          <span>in the debate</span>
        </span>
      ) : null}
      {h.merge_note && <span className="text-muted-foreground leading-snug">{h.merge_note}</span>}
    </motion.div>
  );
}

/**
 * What still stands against a hypothesis after the debate: a fatal objection (and, if you kept it anyway, your reason)
 * and the caveats kept as limitations. It follows the four parts, so its length never pushes the claim down.
 */
function Standing({ h, fresh }: { h: Hypothesis; fresh: boolean }) {
  const contested = h.contested ?? [];
  const caveats = h.caveats ?? [];
  if (!contested.length && !caveats.length) return null;
  return (
    <motion.div
      initial={fresh ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: fresh ? 0.2 + 4 * PART_STEP : 0, duration: 0.35 }}
      className="flex flex-col gap-2 text-xs"
    >
      {contested.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-lg bg-rose-500/8 px-2.5 py-2 ring-1 ring-rose-500/25">
          <span className="flex items-center gap-1.5 font-medium text-rose-700 dark:text-rose-300">
            <Swords className="size-3.5" />
            {h.kept_by_reviewer ? "Kept by you despite a fatal objection" : "Contested: a fatal objection still stands"}
          </span>
          <ul className="flex flex-col gap-1.5">
            {contested.map((o) => (
              <ObjectionLine key={`${o.by}-${o.about}-${o.text}`} o={o} />
            ))}
          </ul>
          {h.kept_by_reviewer && (
            <span className="text-muted-foreground">
              <b className="font-medium text-foreground/80">Your reason: </b>
              {h.kept_by_reviewer}
            </span>
          )}
        </div>
      )}
      {caveats.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-lg bg-amber-500/8 px-2.5 py-2 ring-1 ring-amber-500/20">
          <span className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
            <TriangleAlert className="size-3.5" />
            Caveats from the debate · kept as limitations
          </span>
          <ul className="flex flex-col gap-1.5">
            {caveats.map((o) => (
              <ObjectionLine key={`${o.by}-${o.about}-${o.text}`} o={o} />
            ))}
          </ul>
        </div>
      )}
    </motion.div>
  );
}

/**
 * A tension of the literature the hypothesis settles, as a badge in its header. Several hypotheses can settle the same
 * tension, so the tension and the finding on either side open on hover or focus instead of filling every card.
 */
function SettlesBadge({ tension: t, delay }: { tension: Tension; delay: number | null }) {
  return (
    <HoverCard openDelay={120} closeDelay={80}>
      <HoverCardTrigger asChild>
        <motion.button
          type="button"
          initial={delay === null ? false : { opacity: 0, scale: 0.85 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: "spring", stiffness: 420, damping: 26, delay: delay ?? 0 }}
          // Hovering or opening it is not a click on the card, which drops the hypothesis while you edit the set.
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label={`Settles tension ${t.id}: predicts which side holds, and when`}
          className="inline-flex h-5 cursor-help items-center gap-1 rounded-md bg-orange-500/10 px-1.5 font-medium text-[11px] text-orange-800 ring-1 ring-orange-500/20 transition-colors duration-200 hover:bg-orange-500/18 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 data-[state=open]:bg-orange-500/18 dark:text-orange-300"
        >
          <Scale className="size-3" />
          Settles {t.id}
        </motion.button>
      </HoverCardTrigger>
      <HoverCardContent
        align="start"
        sideOffset={6}
        className="w-[min(26rem,calc(100vw-2rem))] p-3 text-xs duration-200 ease-out"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="flex items-center gap-1.5 font-medium text-orange-800 dark:text-orange-300">
          <Scale className="size-3.5" />
          Settles {t.id}
          <span className="font-normal text-muted-foreground">· predicts which side holds, and when</span>
        </span>
        <p className="mt-1.5 leading-snug">{t.text}</p>
        {t.sides && (
          <span className="mt-2 grid gap-1.5">
            {t.sides.map((side, j) => (
              <span key={side.claim} className="rounded-md bg-muted/60 px-2 py-1.5 leading-snug">
                <b className="mr-1 font-mono font-semibold text-[10.5px] text-muted-foreground">{j ? "B" : "A"}</b>
                {side.claim}
                <span className="ml-1 text-muted-foreground">
                  ({side.card_ids.length} card{side.card_ids.length === 1 ? "" : "s"})
                </span>
              </span>
            ))}
          </span>
        )}
      </HoverCardContent>
    </HoverCard>
  );
}

/** Characters a second the newest finding is typed at. */
const FINDING_SPEED = 220;

/**
 * What the independent reviewer found in one hypothesis, worst first. While live, the finding that just came in is
 * typed out and its suggestion follows.
 */
function Findings({ findings, newest }: { findings: ReviewFinding[]; newest?: string }) {
  const typed = useRef<HTMLLIElement>(null);
  const live = Boolean(newest && findings.some((f) => f.finding_id === newest));
  // The finding being typed is brought into view, as the cursor goes to it.
  useReveal(typed, newest, live);
  return (
    <div className="flex flex-col gap-2 border-t pt-2.5 text-xs">
      <span className="flex items-center gap-2">
        <AgentAvatar agent="reviewer" size="sm" />
        <b className={cn("font-semibold", AGENTS.reviewer.text)}>Independent review</b>
        <span className="text-muted-foreground">
          {findings.length} {findings.length === 1 ? "finding" : "findings"}
        </span>
      </span>
      <ul className="flex flex-col gap-2">
        {[...findings].sort(bySeverity).map((f) => {
          const tone = FINDING_SEVERITY[f.severity] ?? FINDING_SEVERITY.minor;
          const { field } = findingTarget(f.locator);
          const typing = f.finding_id === newest;
          return (
            <motion.li
              key={f.finding_id}
              ref={typing ? typed : undefined}
              data-cursor={`finding:${f.finding_id}`}
              layout="position"
              initial={typing ? { opacity: 0, x: -6 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3 }}
              className={cn("flex flex-col gap-0.5 border-l-2 pl-2.5", tone.bar)}
            >
              <span className="flex flex-wrap items-baseline gap-x-1.5 text-[11px]">
                <b className={cn("font-semibold", tone.text)}>{tone.label}</b>
                {field && <span className="text-foreground/80">· {field}</span>}
                <span className="text-muted-foreground">
                  · {f.category.replaceAll("_", " ")}
                  {f.kind === "needs_evidence" ? " · needs a source" : ""}
                </span>
              </span>
              <p className="leading-snug">
                <CitedText text={f.issue} live={typing} speed={FINDING_SPEED} />
              </p>
              {f.suggestion && (
                <motion.p
                  initial={typing ? { opacity: 0 } : false}
                  animate={{ opacity: 1 }}
                  transition={{ delay: typing ? f.issue.length / FINDING_SPEED : 0, duration: 0.3 }}
                  className="flex gap-1.5 text-muted-foreground leading-snug"
                >
                  <ArrowRight className="mt-0.5 size-3 shrink-0" />
                  <CitedText text={f.suggestion} />
                </motion.p>
              )}
            </motion.li>
          );
        })}
      </ul>
    </div>
  );
}

/** A gap's text without the evidence status the engine appends (`…: insufficient`). */
/** The question that hands the set to experiment design. */
export const SELECT_SET = "hypothesis.select_set";

const splitGapText = (text: string) => text.replace(/:\s*[a-z_ ,]+$/i, "").trim();

/** The gap a hypothesis fills: by its evidence map cell, or, for a run from before cells were sent, by the pair the
    gap names. */
export function gapFor(h: Hypothesis, gaps: Gap[] | undefined): Gap | undefined {
  const named = (h.gap || "").trim();
  const pair = named.replace(/\s*\([^)]*\)$/, "");
  return gaps?.find((g) =>
    h.cell && g.cell ? g.cell === h.cell : Boolean(named) && (named === g.id || pair === splitGapText(g.text)),
  );
}

/** A predicted sign in words: `> 0` is "expects the outcome to go up". The raw sign when it is none of these. */
export function predictionWords(prediction: string, outcome: string): string {
  const what = outcome.trim() || "the outcome";
  const sign = prediction.replace(/\s+/g, "");
  if (/^(>|≥|>=)0$/.test(sign)) return `expects ${what} to go up`;
  if (/^(<|≤|<=)0$/.test(sign)) return `expects ${what} to go down`;
  if (/^(≠|!=)0$/.test(sign)) return `expects ${what} to change`;
  if (/^(≈|~|=)0$/.test(sign)) return `expects ${what} to stay about the same`;
  return `predicts ${prediction}`;
}

function HypothesisCard({
  draft,
  findings,
  newestFinding,
  tensions,
  fresh,
  live,
  dropped,
  editing,
  onToggle,
}: {
  draft: DraftState;
  /** What the independent reviewer reported on it. */
  findings: ReviewFinding[];
  /** The finding that just came in, typed out while live. */
  newestFinding?: string;
  /** The tensions it settles. */
  tensions: Tension[];
  /** The card was just written, so its parts animate in. */
  fresh: boolean;
  live: boolean;
  dropped: boolean;
  editing: boolean;
  onToggle(): void;
}) {
  const { hypothesis: h, novelty, feasibility } = draft;
  const [scanning, setScanning] = useState(false);
  const checked = Boolean(novelty);
  const wasChecked = useRef(checked);
  useEffect(() => {
    if (checked && !wasChecked.current && live) {
      setScanning(true);
      const timer = window.setTimeout(() => setScanning(false), 1100);
      wasChecked.current = true;
      return () => window.clearTimeout(timer);
    }
    wasChecked.current = checked;
  }, [checked, live]);

  const gapText = (h.gap || "").trim();
  const isLongGap = gapText.length > 14;
  const subQuestion = (h.sub_question || "").trim();
  const prediction = (h.prediction || "").trim();
  const step = useStep();
  const synthesis = step.content("synthesize");
  const openSynthesis = step.open("synthesize");
  const gap = gapFor(h, synthesis?.gaps);

  const parts = [
    {
      n: 1,
      label: "Claim",
      body: (
        <p className="font-medium leading-snug">
          <CitedText text={h.statement} />
        </p>
      ),
    },
    {
      n: 2,
      label: "Why it's new",
      body: isLongGap ? (
        <div className="flex flex-col gap-1.5">
          <span className="inline-flex max-w-full items-start gap-1.5 rounded-md bg-amber-500/12 px-2 py-1 font-medium text-[11px] leading-snug text-amber-800 dark:text-amber-300">
            <Lightbulb className="mt-0.5 size-3 shrink-0" />
            <span className="min-w-0 break-words">{gapText}</span>
          </span>
          <p className="leading-snug">
            <CitedText text={h.novelty} />
          </p>
        </div>
      ) : (
        <p className="leading-snug">
          {gapText && (
            <b className="mr-1.5 inline-flex h-[18px] items-center gap-0.5 rounded bg-amber-500/15 px-1 align-[1px] font-mono font-semibold text-[10.5px] text-amber-800 dark:text-amber-300">
              <Lightbulb className="size-2.5" />
              {gapText}
            </b>
          )}
          <CitedText text={h.novelty} />
        </p>
      ),
    },
    {
      n: 3,
      label: "Why it should hold",
      body: (
        <p className="leading-snug">
          <CitedText text={h.rationale} />
        </p>
      ),
    },
    {
      n: 4,
      label: "Wrong if",
      body: (
        <div className="flex flex-col gap-1">
          <p className="leading-snug">
            <CitedText text={h.falsify.text} />
          </p>
          <div className="mt-1 rounded-lg bg-muted/40 px-2 pt-1.5 pb-0.5">
            <FalsifyLine falsify={h.falsify} delay={fresh ? 4 * PART_STEP : 0} className="max-w-[380px]" />
            <span className="block pb-1 text-[10.5px] text-muted-foreground">
              {(h.falsify as any)?.unit
                ? `${String((h.falsify as any).unit)
                    .replace(/[.\s]+$/, "")
                    .replace(/^./, (c) => c.toUpperCase())}. `
                : "Standardized effect size. "}
              The result's 95% range must stay out of the red.
            </span>
          </div>
        </div>
      ),
    },
  ];

  return (
    <motion.article
      data-cursor={`h:${h.id}`}
      initial={fresh ? { opacity: 0, y: 12 } : false}
      animate={{ opacity: dropped ? 0.5 : 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      onClick={editing ? onToggle : undefined}
      onKeyDown={editing ? (e) => (e.key === "Enter" || e.key === " ") && onToggle() : undefined}
      role={editing ? "button" : undefined}
      tabIndex={editing ? 0 : undefined}
      aria-pressed={editing ? dropped : undefined}
      // Eight rows of the set's grid (header, provenance, the four parts, what still stands, then the novelty check
      // with the review), shared with the card beside it so each part starts at the same height in both. A part a
      // card lacks keeps its row, empty; each row carries its own top space so an empty one adds none. The check and
      // the review share the last row, so the review follows the card's own text with no gap.
      className={cn(
        "relative row-span-8 grid min-w-0 grid-rows-subgrid gap-y-0 overflow-hidden rounded-xl bg-card px-4 py-3.5 text-sm ring-1 transition-shadow duration-500",
        draft.selected && !dropped ? "shadow-sm ring-foreground/30" : "ring-foreground/10",
        editing && "cursor-pointer hover:ring-foreground",
      )}
    >
      {scanning && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-cyan-500/20 to-transparent"
          initial={{ left: "-25%" }}
          animate={{ left: "110%" }}
          transition={{ duration: 1, ease: "easeInOut" }}
        />
      )}
      <header className="flex flex-wrap items-center gap-2">
        <motion.span
          initial={fresh ? { scale: 0.6 } : false}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 500, damping: 18, delay: 0.1 }}
          className="inline-flex h-6 items-center rounded-md bg-primary px-2 font-bold font-mono text-primary-foreground text-xs"
        >
          {h.id}
        </motion.span>
        {(subQuestion || prediction) && (
          <span className="text-muted-foreground text-xs">
            {subQuestion && (
              <>
                answers <b className="font-mono text-foreground">{subQuestion}</b>
              </>
            )}
            {subQuestion && prediction && " · "}
            {prediction &&
              (subQuestion
                ? predictionWords(prediction, h.outcome)
                : predictionWords(prediction, h.outcome).replace(/^./, (c) => c.toUpperCase()))}
          </span>
        )}
        {gap && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              openSynthesis?.();
            }}
            disabled={!openSynthesis}
            title={splitGapText(gap.text)}
            className="inline-flex h-5 items-center gap-1 rounded-md bg-amber-500/15 px-1.5 font-medium text-[11px] text-amber-800 outline-none hover:bg-amber-500/25 focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-300"
          >
            <Lightbulb className="size-3" />
            fills {gap.id}
          </button>
        )}
        {tensions.map((t, i) => (
          <SettlesBadge key={t.id} tension={t} delay={fresh ? 0.2 + i * 0.08 : null} />
        ))}
        <span className="ml-auto">
          {dropped ? (
            <span className="font-semibold text-amber-800 text-xs dark:text-amber-300">Dropped by you</span>
          ) : draft.selected ? (
            <motion.span
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="inline-flex h-5 items-center gap-1 rounded-full bg-emerald-500/12 px-2 font-medium text-emerald-700 text-xs dark:text-emerald-300"
            >
              <CircleCheck className="size-3" />
              In the set
            </motion.span>
          ) : (
            <span className="text-muted-foreground text-xs">Draft</span>
          )}
        </span>
      </header>
      <div className="min-w-0 pt-3 empty:pt-0">
        <Provenance h={h} fresh={fresh} />
      </div>
      <ol className="contents">
        {parts.map((part, i) => (
          <motion.li
            key={part.n}
            initial={fresh ? { opacity: 0, y: 4 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: fresh ? 0.2 + i * PART_STEP : 0, duration: 0.35 }}
            className={cn("grid grid-cols-[20px_minmax(0,1fr)] content-start gap-2.5", i ? "pt-2.5" : "pt-3")}
          >
            <span
              className={cn(
                "grid size-5 place-items-center rounded-full font-mono font-semibold text-[10.5px]",
                part.n === 4 ? "bg-rose-500/12 text-rose-700 dark:text-rose-300" : "bg-muted text-muted-foreground",
              )}
            >
              {part.n}
            </span>
            <div className="min-w-0">
              <span className="block text-[11px] text-muted-foreground">{part.label}</span>
              {part.body}
            </div>
          </motion.li>
        ))}
      </ol>
      <div className="min-w-0 pt-3 empty:pt-0">
        <Standing h={h} fresh={fresh} />
      </div>
      <div className="flex min-w-0 flex-col">
        {/* The novelty check can come alone: the engine does not judge feasibility, and none is made up here. */}
        {novelty && (
          <motion.div
            data-cursor={`check:${h.id}`}
            initial={live ? { opacity: 0, height: 0 } : false}
            animate={{ opacity: 1, height: "auto" }}
            transition={{ delay: live ? 0.9 : 0, duration: 0.35 }}
            className="mt-3 flex flex-col gap-1.5 overflow-hidden border-t pt-2.5 text-xs"
          >
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <ScanSearch className="size-3.5 text-cyan-700" />
              {/* A check against the papers this run retrieved: it can find a prior test, never prove that nothing like
                the hypothesis was published. */}
              <b
                title={
                  novelty.verdict
                    ? "The model's reading of the closest papers this run retrieved; not proof of novelty"
                    : "Word overlap with the papers this run retrieved; a heuristic, not proof of novelty"
                }
                className={cn("font-semibold", noveltyVerdict(novelty).tone)}
              >
                {noveltyVerdict(novelty).label}
              </b>
              <span className="text-muted-foreground">closest: {novelty.closest}</span>
              <span className="ml-auto flex items-center gap-1.5">
                <span className="relative h-1.5 w-16 rounded-full bg-muted">
                  <motion.i
                    className="absolute inset-y-0 left-0 rounded-full bg-cyan-600"
                    initial={{ width: 0 }}
                    animate={{ width: `${novelty.similarity * 100}%` }}
                    transition={{ delay: live ? 1 : 0, duration: 0.6 }}
                  />
                </span>
                <span className="font-mono tabular-nums">{Math.round(novelty.similarity * 100)}% word overlap</span>
              </span>
            </span>
            {novelty.reason && <span className="text-muted-foreground">{novelty.reason}</span>}
            <span className="text-[11px] text-muted-foreground">{noveltyFootnote(novelty)}</span>
            {feasibility && (
              <span className="flex items-start gap-2">
                <CircleCheck
                  className={cn("mt-px size-3.5 shrink-0", feasibility.ok ? "text-emerald-700" : "text-rose-600")}
                />
                <span className="text-muted-foreground">{feasibility.note}</span>
              </span>
            )}
          </motion.div>
        )}
        {findings.length > 0 && (
          <div className="min-w-0 pt-3">
            <Findings findings={findings} newest={newestFinding} />
          </div>
        )}
      </div>
      {draft.overrideNote && (
        <p className="grid grid-cols-[auto_1fr] gap-2 rounded-lg bg-muted px-2 py-1.5 text-xs">
          <AgentAvatar agent="pi" size="sm" />
          {draft.overrideNote}
        </p>
      )}
    </motion.article>
  );
}

function DraftingHypothesisSlot({
  nextIndex,
  check,
  actor,
  statusLine,
}: {
  nextIndex: number;
  check: HypothesizeContent["checks"][number];
  actor: AgentRole;
  statusLine?: string;
}) {
  const parsed = parseHarnessCheckReason(check.key, check.reason);
  const agentMeta = AGENTS[actor] ?? AGENTS.theorist;
  const parts = HYPOTHESIS_PARTS;
  return (
    <motion.article
      data-cursor="drafting-slot"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      // beside a written card it takes the eight rows that card spans, so the card's header row keeps its own height
      className="relative row-span-8 flex min-w-0 flex-col gap-3 self-start overflow-hidden rounded-xl border border-dashed border-sky-500/40 bg-card/70 p-4"
    >
      <ScanSweep active accent="indigo" />
      <header className="flex flex-wrap items-center gap-2">
        <span className="inline-flex h-5 items-center rounded-md bg-sky-500/15 px-1.5 font-mono font-semibold text-[11px] text-sky-800 dark:text-sky-300">
          H{nextIndex}
        </span>
        <span className="font-medium text-sm">{check.label}</span>
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-sky-500/12 px-2 py-0.5 font-medium text-[11px] text-sky-700 dark:text-sky-300">
          <PulseDot className="bg-sky-500" />
          Drafting
        </span>
      </header>
      <div className="flex items-start gap-2 text-xs">
        {actor === "code" ? (
          <span className="mt-0.5 inline-flex h-5 shrink-0 items-center rounded-md bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">
            Code
          </span>
        ) : (
          <AgentAvatar agent={actor} size="sm" className="mt-0.5 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <p className="leading-relaxed text-muted-foreground">
            {actor !== "code" && <b className={cn("font-medium", agentMeta.text)}>{agentMeta.name} </b>}
            {(parsed.summary.trim() ? parsed.summary : null) ??
              (statusLine?.trim() ? statusLine : null) ??
              "Synthesizing evidence into the next testable hypothesis."}
          </p>
          {parsed.metrics.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {parsed.metrics.map((metric) => (
                <span
                  key={metric}
                  className="rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85"
                >
                  {metric}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <RunningBar active accent="indigo" />
      <ol className="flex flex-col gap-2.5 pt-1" aria-label="Hypothesis fields being drafted">
        {parts.map((label, idx) => (
          <li key={label} className="grid grid-cols-[18px_minmax(0,1fr)] items-start gap-2.5">
            <span className="grid size-[18px] place-items-center rounded-full bg-muted font-mono text-[10px] text-muted-foreground">
              {idx + 1}
            </span>
            <div className="flex min-w-0 flex-col gap-1 pt-0.5">
              <span className="text-[11px] text-muted-foreground">{label}</span>
              <Bone active={idx === 0} className={idx === 0 ? "w-5/6" : idx === 3 ? "w-2/3" : "w-3/4"} />
            </div>
          </li>
        ))}
      </ol>
    </motion.article>
  );
}

const HYPOTHESIS_PARTS = ["The claim", "Why it's new", "Why it should hold", "Wrong if"] as const;

/** The hypotheses still to write, one frame per gap the synthesis left, after the one being written now: each holds the
 * gap it starts from and the four parts it will fill. A hypothesis may answer more than one gap, so a frame is a
 * place to start from, not a promise of one hypothesis each. */
function PlannedHypotheses({ from }: { from: number }) {
  const step = useStep();
  const gaps = step.content("synthesize")?.gaps ?? [];
  const rest = gaps.slice(from);
  if (!rest.length) return null;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {rest.map((gap, i) => (
        <article
          key={gap.id}
          aria-hidden
          className="flex min-w-0 flex-col gap-2.5 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
        >
          <header className="flex items-center gap-2">
            <span className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono font-semibold text-[11px] text-muted-foreground">
              H{from + i + 1}
            </span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs" title={gap.text}>
              From the gap: <span className="text-foreground">{gap.text}</span>
            </span>
            <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-muted px-2 font-medium text-[11px] text-muted-foreground">
              Next
            </span>
          </header>
          <ol className="flex flex-col gap-2">
            {HYPOTHESIS_PARTS.map((label, k) => (
              <li key={label} className="grid grid-cols-[18px_minmax(0,1fr)] items-start gap-2.5">
                <span className="grid size-[18px] place-items-center rounded-full bg-muted font-mono text-[10px] text-muted-foreground">
                  {k + 1}
                </span>
                <span className="flex min-w-0 flex-col gap-1 pt-0.5">
                  <span className="text-[11px] text-muted-foreground">{label}</span>
                  <Bone active={false} className={k === 3 ? "w-2/3" : "w-5/6"} />
                </span>
              </li>
            ))}
          </ol>
        </article>
      ))}
    </div>
  );
}

/** The step at a glance, as the steps before it: one tile per part in run order, the one working now animated. */
function HypothesisSummary({
  data,
  live,
  drafting,
  reviewing,
}: {
  data: HypothesizeContent;
  live: boolean;
  drafting: boolean;
  reviewing: boolean;
}) {
  const step = useStep();
  const synthesis = step.content("synthesize");
  const drafts = data.order.map((id) => data.drafts[id]).filter(Boolean);
  const kept = drafts.filter((d) => !data.dropped.includes(d.hypothesis.id));
  const inSet = drafts.filter((d) => d.selected).length;
  const findings = data.findings;
  const blocking = findings.filter((f) => f.severity === "blocking").length;
  const asking = step.gate?.action === SELECT_SET;
  const gaps = synthesis?.gaps.length ?? 0;
  const tiles: SummaryTile[] = [
    {
      key: "from",
      name: "Gaps",
      link: "from",
      state: gaps ? "ok" : "wait",
      label: gaps ? `${plural(gaps, "gap", "gaps")} to test` : "Still finding gaps",
      onClick: step.open("synthesize"),
    },
    ...(data.turns.length
      ? [
          {
            key: "debate",
            name: "Debate",
            state: (live && !drafts.length ? "now" : "ok") as TileState,
            label: plural(data.turns.length, "turn", "turns"),
          },
        ]
      : []),
    {
      key: "draft",
      name: "Write hypotheses",
      state: drafting ? "now" : drafts.length ? "ok" : "wait",
      label: drafts.length ? `${plural(kept.length, "hypothesis", "hypotheses")} written` : "Not started",
      onClick: scrollTo("[data-hyp-drafts]"),
    },
    {
      key: "review",
      name: "Independent review",
      state: reviewing ? "now" : findings.length ? (blocking ? "warn" : "ok") : asking ? "warn" : "wait",
      label: reviewing
        ? "Checking each hypothesis"
        : findings.length
          ? `${plural(findings.length, "remark", "remarks")}${blocking ? `, ${fmt.format(blocking)} blocking` : ""}`
          : asking
            ? "No remarks came back"
            : "After they are written",
    },
    {
      key: "you",
      name: "Your choice",
      asks: asking,
      state: asking ? "warn" : inSet ? "ok" : "wait",
      label: asking ? "Waiting for you" : inSet ? `${fmt.format(inSet)} in the set` : "After the review",
    },
  ];
  const title = asking
    ? "Choose the hypotheses that go on to experiment design"
    : drafts.length
      ? `${plural(kept.length, "hypothesis", "hypotheses")} ${gaps ? `from ${plural(gaps, "gap", "gaps")}` : "written"}`
      : "Turning the gaps into testable hypotheses";
  const line = asking
    ? "Each card below says what it claims, why it is new, why it should hold and what would prove it wrong."
    : reviewing
      ? "An independent reviewer checks each one against its data and the evidence behind it."
      : drafting
        ? "Writing the next hypothesis from a chosen gap."
        : "Each hypothesis names the gap it fills and the result that would prove it wrong.";
  return (
    <StepSummary
      label="Hypotheses in numbers"
      title={title}
      line={line}
      counts={[
        { label: "Written", value: kept.length },
        { label: "Remarks", value: findings.length, tone: blocking ? "text-amber-700 dark:text-amber-300" : undefined },
        { label: "In the set", value: inSet, tone: "text-emerald-700 dark:text-emerald-300" },
      ]}
      tiles={tiles}
    />
  );
}

export function HypothesizeScene({
  data,
  tensions,
  round,
  stageKey,
  decisions,
  live,
  step,
}: {
  data: HypothesizeContent;
  /** The synthesis tensions, which hypotheses may settle. */
  tensions: Tension[];
  round: number;
  stageKey: string;
  decisions: FeedItem[];
  live: boolean;
  /** The step running now, while the run is followed live. */
  step: string | null;
}) {
  const scene = useRef<HTMLDivElement>(null);
  const draftsRef = useRef<HTMLDivElement>(null);
  const debateEnd = useRef<HTMLDivElement>(null);
  const { dropMode, dropped, toggleDrop, state, session } = useWorkspace();
  // The set is edited on the latest round, also while the run waits on the map.
  const latest = state.stageOrder.findLast((k) => state.stages[k]?.content.stage === "hypothesize");
  const currentWorkflow = session.pipeline && !state.plan.some((stage) => stage.stage === "map");
  const hypothesisStatus = session.pipelineStages?.hypothesis;
  const artifacts = useLogosHypothesisArtifacts(
    session.projectId,
    session.runId,
    currentWorkflow && !data.order.length && ["COMPLETED", "ACCEPTED"].includes(hypothesisStatus ?? ""),
  );
  const editing = dropMode && (live || (state.gate?.kind === "hypotheses" && stageKey === latest));
  const keepable = editing && state.gate?.kind === "hypotheses" ? (state.gate.keepable ?? []) : [];
  const notes = decisions.filter((d) => d.stageKey === stageKey);
  const drafts = data.order.map((id) => data.drafts[id]);
  const set = drafts.filter((d) => d.selected);
  const settled = new Set(drafts.flatMap((d) => d.hypothesis.tension_ids ?? []));
  // Open only once every hypothesis is written: a tension is not open while the next one may still settle it.
  const writing = live && (step === "debate" || step === "write" || step === "develop");
  const openTensions = writing || !drafts.length ? [] : tensions.filter((t) => t.id && !settled.has(t.id));
  const seenDrafts = useRef(drafts.length);
  const firstFresh = live ? seenDrafts.current : drafts.length;
  useEffect(() => {
    seenDrafts.current = drafts.length;
  });
  useReveal(debateEnd, data.turns.length, live && !drafts.length);
  useReveal(draftsRef, drafts.length + set.length, live);

  const [view, setView] = useState<"conversation" | "summary">("conversation");
  const [flash, setFlash] = useState<{ id: string; n: number } | null>(null);
  const byId = new Map(data.turns.map((t) => [t.id, t]));
  const replies = new Map<string, DebateTurn[]>();
  for (const turn of data.turns)
    if (turn.reply_to) replies.set(turn.reply_to, [...(replies.get(turn.reply_to) ?? []), turn]);
  const threads = threadsOf(data.turns);
  const threadIds = threads.map((t) => t.id);
  const lastTurn = data.turns[data.turns.length - 1];
  const debating = live && !drafts.length;
  let agent: AgentRole = lastTurn?.actor ?? "theorist";
  let target: string | null = lastTurn ? `turn:${lastTurn.id}` : null;
  if (drafts.length) {
    agent = "theorist";
    target = `h:${drafts[drafts.length - 1].hypothesis.id}`;
  }
  const checkedDrafts = drafts.filter((d) => d.novelty);
  if (checkedDrafts.length) {
    agent = "librarian";
    target = `check:${checkedDrafts[checkedDrafts.length - 1].hypothesis.id}`;
  }
  if (set.length) {
    agent = "pi";
    target = `h:${set[set.length - 1].hypothesis.id}`;
  }
  const findings = data.findings;
  // once the set is put to the person the review has ended, whatever step the run still names
  const reviewing = live && (step === "review" || step === "independent_review") && state.gate?.action !== SELECT_SET;
  if (reviewing) {
    agent = "reviewer";
    const last = findings[findings.length - 1];
    target = last ? `finding:${last.finding_id}` : target;
  }
  const newestFinding = reviewing ? findings[findings.length - 1]?.finding_id : undefined;
  const blocking = findings.filter((f) => f.severity === "blocking").length;

  /** The summary points at an idea: bring its thread into view and wash over it. */
  const focusThread = (id: string) => {
    setView("conversation");
    setFlash((f) => ({ id, n: (f?.n ?? 0) + 1 }));
    // After the conversation is shown again on narrow screens.
    requestAnimationFrame(() => {
      const el = scene.current?.querySelector<HTMLElement>(`[data-thread="${CSS.escape(id)}"]`);
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    });
  };

  const currentPublishedStage = currentWorkflow && stageKey === latest;
  const hasHarness = data.proposals.length > 0 || data.activities.length > 0 || data.checks.length > 0;
  const publishedReady = ["COMPLETED", "ACCEPTED"].includes(hypothesisStatus ?? "");
  const openDraftCheck =
    live && !reviewing
      ? (data.checks.find(
          (item) =>
            item.state !== "green" &&
            item.state !== "not_applicable" &&
            (item.key === "literature_hypotheses" || item.key.includes("data") || item.key === "hypotheses"),
        ) ?? data.checks.find((item) => item.state !== "green" && item.state !== "not_applicable"))
      : undefined;
  const latestActivity = data.activities.at(-1);
  const activeThinkingActor: AgentRole =
    state.message?.actor ?? latestActivity?.actor ?? (openDraftCheck?.key.includes("data") ? "methodologist" : agent);
  const activeThinkingLine =
    state.message?.text ||
    (openDraftCheck ? parseHarnessCheckReason(openDraftCheck.key, openDraftCheck.reason).summary : "") ||
    latestActivity?.detail ||
    latestActivity?.title ||
    "Developing and checking candidate hypotheses…";
  // while the set waits on the person nothing is being written
  const choosing = state.gate?.action === SELECT_SET;
  const showLiveDraftSlot = Boolean(live && !reviewing && !choosing && openDraftCheck && !publishedReady);
  const drafting = showLiveDraftSlot || (writing && !reviewing && !choosing);
  if (showLiveDraftSlot) {
    agent = activeThinkingActor;
    target = "drafting-slot";
  }

  if (currentPublishedStage && !data.order.length && !data.turns.length && (publishedReady || hasHarness)) {
    return (
      <div ref={scene} className="relative flex flex-col gap-4">
        <HypothesisSummary data={data} live={live} drafting={drafting} reviewing={reviewing} />
        {publishedReady && (
          <LogosHypothesisOutput
            artifacts={artifacts.artifacts}
            hasHypothesisArtifact={artifacts.hasHypothesisArtifact}
            available={artifacts.available}
            failed={artifacts.failed}
            listFailed={artifacts.listFailed}
            loading={artifacts.loading}
            mode={session.interactionMode}
          />
        )}
        {reviewing && !findings.length && (
          <p
            className={cn(
              "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm ring-1 ring-inset",
              AGENTS.reviewer.soft,
            )}
            role="status"
          >
            <AgentAvatar agent="reviewer" />
            <span className="min-w-0 flex-1">
              <b className={cn("font-semibold", AGENTS.reviewer.text)}>Reviewer</b>{" "}
              <span className="text-muted-foreground">
                is checking each hypothesis: its conditions, statistics and the evidence behind it.
              </span>
            </span>
            <WorkOrb step="review" />
          </p>
        )}
        {showLiveDraftSlot && openDraftCheck && (
          <DraftingHypothesisSlot
            nextIndex={data.proposals.filter((p) => p.status === "accepted").length + 1}
            check={openDraftCheck}
            actor={activeThinkingActor}
            statusLine={activeThinkingLine}
          />
        )}
        {showLiveDraftSlot && (
          <PlannedHypotheses from={data.proposals.filter((p) => p.status === "accepted").length + 1} />
        )}
        {live && !publishedReady && !findings.length && !reviewing && (
          <FrameSlot
            title="Independent review"
            purpose="A reviewer who did not write them checks each hypothesis against its data and evidence."
            now={false}
            wait="After they are written"
          >
            <BoneRows rows={2} columns={2} active={false} />
          </FrameSlot>
        )}
        {live && <LiveProposalsPane proposals={data.proposals} live={live} />}
        <DecisionLedger items={notes} />
      </div>
    );
  }

  return (
    <div ref={scene} className="relative flex flex-col gap-4">
      <HypothesisSummary data={data} live={live} drafting={drafting} reviewing={reviewing} />
      {data.sent.length > 0 && (
        <RevisionPanel
          sent={data.sent}
          by={data.sentBy}
          round={round}
          ready={!live || step === "hypotheses_gate" || findings.length > 0}
        />
      )}
      {/* The three lanes stand from the start; the turns fill in below them. */}
      {data.turns.length > 0 || (!drafts.length && !currentWorkflow) ? (
        <Pane title="Debate" aside={debateAside(data.turns, threads.filter((t) => t.id !== VERDICT_THREAD).length)}>
          <div className="mb-4 grid gap-2 sm:grid-cols-3">
            {LANES.map((lane) => {
              const speaking = debating && lastTurn?.actor === lane.agent;
              const said = data.turns.filter((t) => t.actor === lane.agent).length;
              return (
                <span
                  key={lane.agent}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs ring-1 transition-colors duration-300",
                    speaking ? cn(AGENTS[lane.agent].soft, "ring-current/20") : "bg-muted/50 ring-transparent",
                  )}
                >
                  <AgentAvatar agent={lane.agent} size="lg" />
                  <span className="min-w-0 flex-1">
                    <b className={cn("block font-semibold", AGENTS[lane.agent].text)}>{AGENTS[lane.agent].name}</b>
                    <span className="text-muted-foreground">{lane.asks}</span>
                  </span>
                  {speaking ? (
                    <span className="flex gap-0.5" role="status" aria-label="Speaking">
                      {[0, 1, 2].map((i) => (
                        <motion.i
                          key={i}
                          className={cn("size-1 rounded-full bg-current", AGENTS[lane.agent].text)}
                          animate={{ opacity: [0.25, 1, 0.25] }}
                          transition={{ duration: 0.9, repeat: Number.POSITIVE_INFINITY, delay: i * 0.15 }}
                        />
                      ))}
                    </span>
                  ) : (
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{said}</span>
                  )}
                </span>
              );
            })}
          </div>
          <MotionConfig reducedMotion="user">
            {/* Narrow screens show one side at a time; wide ones show both. */}
            <div className="@container">
              <div className="mb-3 flex @4xl:hidden gap-1 rounded-lg bg-muted/60 p-0.5" role="tablist">
                {(
                  [
                    { id: "conversation", label: "Conversation", icon: MessagesSquare },
                    { id: "summary", label: "Summary", icon: LayoutList },
                  ] as const
                ).map((tab) => (
                  <Button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={view === tab.id}
                    variant="ghost"
                    size="sm"
                    onClick={() => setView(tab.id)}
                    className={cn("relative flex-1", view === tab.id && "hover:bg-transparent")}
                  >
                    {view === tab.id && (
                      <motion.span
                        layoutId="debate-view-tab"
                        className="absolute inset-0 rounded-md bg-card shadow-sm ring-1 ring-foreground/10"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      />
                    )}
                    <tab.icon className="relative" />
                    <span className="relative">{tab.label}</span>
                  </Button>
                ))}
              </div>
              <div className="grid @4xl:grid-cols-[minmax(0,1fr)_minmax(300px,380px)] gap-5">
                {/* The conversation scrolls in its own column, no taller than the summary beside it, so the hypotheses
                    below stay in reach. */}
                <div
                  className={cn(
                    "-mr-2 flex max-h-[calc(100dvh-6rem)] min-w-0 flex-col gap-3.5 overflow-y-auto pr-2",
                    view !== "conversation" && "@4xl:flex hidden",
                  )}
                  role="tabpanel"
                  aria-label="Conversation"
                >
                  {!data.turns.length &&
                    Array.from({ length: FRAME_TURNS }, (_, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: turns not yet said have no ids
                      <PendingTurn key={i} active={step === "debate" || step === "develop"} />
                    ))}
                  {threads.map((thread) => (
                    <Thread
                      key={thread.id}
                      id={thread.id}
                      turns={thread.turns}
                      byId={byId}
                      replies={replies}
                      data={data}
                      threadIds={threadIds}
                      newest={lastTurn}
                      debating={debating && thread.id === lastTurn?.about}
                      live={live}
                      flash={flash?.id === thread.id ? flash.n : undefined}
                    />
                  ))}
                  <div ref={debateEnd} />
                </div>
                <aside
                  className={cn(
                    "@4xl:sticky @4xl:top-4 -m-1 max-h-[calc(100dvh-6rem)] min-w-0 @4xl:self-start overflow-y-auto p-1",
                    view !== "summary" && "@4xl:block hidden",
                  )}
                  role="tabpanel"
                  aria-label="Summary"
                >
                  <DebateBoard
                    turns={data.turns}
                    live={live}
                    activeId={debating ? lastTurn?.about : undefined}
                    pending={step === "debate" || step === "develop"}
                    outcome={(id) => <Outcome id={id} data={data} threadIds={threadIds} debating={false} quiet />}
                    onFocus={focusThread}
                  />
                  {/* A summary taller than the screen scrolls: its lower edge fades instead of cutting a line in half. */}
                  <div aria-hidden className="h-6" />
                  <div
                    aria-hidden
                    className="pointer-events-none sticky bottom-0 -mt-6 h-6 bg-gradient-to-t from-card to-transparent"
                  />
                </aside>
              </div>
            </div>
          </MotionConfig>
        </Pane>
      ) : !currentWorkflow ? (
        <Placeholder>Three perspectives debate the gaps first</Placeholder>
      ) : null}

      <div ref={draftsRef} data-hyp-drafts="" className="flex scroll-mt-4 flex-col gap-3">
        {drafts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <b className="font-semibold">Hypotheses{round > 1 ? ` · round ${round}` : ""}</b>
            <span className="text-muted-foreground text-xs">
              four parts each: the claim, why it's new, why it should hold, and the result that proves it wrong
            </span>
            {findings.length > 0 && (
              <motion.span
                initial={live ? { opacity: 0, scale: 0.9 } : false}
                animate={{ opacity: 1, scale: 1 }}
                className={cn(
                  "inline-flex h-5 items-center gap-1.5 rounded-full px-2 font-medium text-xs",
                  AGENTS.reviewer.soft.split(" ")[0],
                  AGENTS.reviewer.text,
                )}
              >
                Reviewed · {findings.length} {findings.length === 1 ? "finding" : "findings"}
                {blocking > 0 && <span className="text-rose-700 dark:text-rose-300">· {blocking} blocking</span>}
              </motion.span>
            )}
            <span className="ml-auto flex items-center gap-1.5 text-muted-foreground text-xs">
              Set:
              {set.length ? (
                set.map((d) => (
                  <motion.span
                    key={d.hypothesis.id}
                    layout
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className={cn(
                      "inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground",
                      (data.dropped.includes(d.hypothesis.id) || (editing && dropped.includes(d.hypothesis.id))) &&
                        "bg-muted text-muted-foreground line-through",
                    )}
                  >
                    {d.hypothesis.id}
                  </motion.span>
                ))
              ) : (
                <span>not picked yet</span>
              )}
            </span>
          </div>
        )}
        {openTensions.length > 0 && (
          <motion.p
            initial={live ? { opacity: 0, y: 4 } : false}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs"
          >
            <Scale className="size-3.5 text-orange-700" />
            Left open by this set:
            {openTensions.map((t) => (
              <span
                key={t.id}
                title={t.text}
                className="inline-flex h-5 items-center rounded-md bg-orange-500/10 px-1.5 font-mono font-semibold text-[11px] text-orange-700 dark:text-orange-300"
              >
                {t.id}
              </span>
            ))}
            <span>no hypothesis here decides between their sides</span>
          </motion.p>
        )}
        <AnimatePresence initial={false}>
          {reviewing && !findings.length && (
            <motion.p
              key="reviewing"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              className={cn(
                "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm ring-1 ring-inset",
                AGENTS.reviewer.soft,
              )}
              role="status"
            >
              <AgentAvatar agent="reviewer" />
              <span className="min-w-0 flex-1">
                <b className={cn("font-semibold", AGENTS.reviewer.text)}>Reviewer</b>{" "}
                <span className="text-muted-foreground">
                  is checking each hypothesis: its conditions, statistics and the evidence behind it.
                </span>
              </span>
              <WorkOrb step="review" />
            </motion.p>
          )}
        </AnimatePresence>
        <div className={cn("grid gap-3 lg:grid-cols-2", editing && "rounded-2xl ring-3 ring-amber-500/40")}>
          {drafts.map((draft, i) => (
            <HypothesisCard
              key={draft.hypothesis.id}
              draft={draft}
              findings={findings.filter((f) => findingTarget(f.locator).id === draft.hypothesis.id)}
              newestFinding={newestFinding}
              tensions={tensions.filter((t) => t.id && draft.hypothesis.tension_ids?.includes(t.id))}
              fresh={live && i >= firstFresh}
              live={live}
              dropped={data.dropped.includes(draft.hypothesis.id) || (editing && dropped.includes(draft.hypothesis.id))}
              editing={editing && draft.selected}
              onToggle={() => toggleDrop(draft.hypothesis.id)}
            />
          ))}
          {showLiveDraftSlot && openDraftCheck && (
            <DraftingHypothesisSlot
              nextIndex={drafts.length + 1}
              check={openDraftCheck}
              actor={activeThinkingActor}
              statusLine={activeThinkingLine}
            />
          )}
        </div>
        {!drafts.length && data.turns.length > 0 && (
          <Placeholder>What survives the debate is written as a hypothesis</Placeholder>
        )}
        {data.asides.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-dashed px-3.5 py-3">
            <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">Set aside</span>
            {data.asides.map((aside) => (
              <AsideRow key={aside.id} aside={aside} live={live} editing={editing} keepable={keepable} />
            ))}
          </div>
        )}
      </div>
      <DecisionLedger items={notes} />
      <AgentCursor
        agent={live ? agent : null}
        container={scene}
        target={target}
        version={`${data.turns.length}-${drafts.length}-${checkedDrafts.length}-${set.length}-${findings.length}`}
      />
    </div>
  );
}
