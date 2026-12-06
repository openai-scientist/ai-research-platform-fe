"use client";

import { type ReactNode, useEffect, useState } from "react";

import { cn } from "cn";
import { CircleCheck, CornerDownRight, type LucideIcon, Undo2 } from "lucide-react";
import { motion } from "motion/react";

import type { AgentRole } from "@/lib/run-stream/contract";
import type { FeedItem } from "@/lib/run-stream/run-state";

import { Caret } from "../run-bits";
import { AGENTS } from "../run-meta";
import { useBusy } from "../workspace-context";

export function Pane({
  title,
  aside,
  children,
  className,
  action,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className={cn("min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10", className)}
    >
      <header className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <b className="font-semibold">{title}</b>
        {aside && <span className="ml-auto text-muted-foreground text-xs">{aside}</span>}
        {action}
      </header>
      {children}
    </motion.section>
  );
}

export function Placeholder({
  icon,
  children,
  className,
}: {
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-18 items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-4 text-center text-muted-foreground text-sm",
        className,
      )}
    >
      {icon}
      {children}
    </div>
  );
}

/** A decision or note left in the scene, by you or by an agent. */
export function SceneNote({
  actor,
  title,
  text,
  note,
}: {
  actor: AgentRole | "you";
  title: string;
  text: string;
  note?: string;
}) {
  const who = actor === "you" ? "You" : (AGENTS[actor]?.name ?? actor);
  const { Icon, tone } = decisionMark(text);
  // "Approved the hypotheses." reads on from the name: "You approved the hypotheses."
  const verb = /^[A-Z][a-z]+ed\b/.test(text);
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      aria-label={title}
      className="flex max-w-2xl items-start gap-2 border-t pt-2.5 text-muted-foreground text-sm"
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone)} aria-hidden />
      <div className="min-w-0">
        <p>
          <span className="font-medium text-foreground">{who}</span>
          {verb ? ` ${text.charAt(0).toLowerCase()}${text.slice(1)}` : ` · ${text}`}
        </p>
        {note && <p className="mt-1 border-l-2 pl-2 text-xs italic">“{note}”</p>}
      </div>
    </motion.div>
  );
}

/** "Selected “answer” for “question”." split in two; null for any other record. */
function selectedParts(text: string): { answer: string; question: string } | null {
  const m = /^Selected “([^”]+)” for “([\s\S]+)”\.?$/.exec(text.trim());
  return m ? { answer: m[1], question: m[2] } : null;
}

/** The first sentence of a question, without its "Decision:" lead, cut to a line. */
function shortQuestion(question: string): string {
  const plain = question.replace(/^Decision:\s*/, "").trim();
  const first = /^[\s\S]+?[.?](?=\s|$)/.exec(plain)?.[0] ?? plain;
  return first.length > 150 ? `${first.slice(0, 147).trimEnd()}…` : first;
}

/** The decisions of one stage as one compact table: what was asked, what was answered, the note. */
export function DecisionLedger({
  items,
  title = "Your decisions in this stage",
}: {
  items: FeedItem[];
  title?: string;
}) {
  if (!items.length) return null;
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <header className="flex items-baseline gap-2">
        <h3 className="font-semibold text-foreground text-sm">{title}</h3>
        <span className="text-muted-foreground text-xs tabular-nums">{items.length}</span>
      </header>
      <ol className="divide-y overflow-hidden rounded-xl bg-card ring-1 ring-foreground/12">
        {items.map((item, i) => {
          const parts = selectedParts(item.text);
          const verb = /^(Approved|Accepted|Asked)\b/.exec(item.text)?.[1];
          const question = parts ? shortQuestion(parts.question) : item.text;
          const answer =
            parts?.answer.replace(/\s*\(recommended\)$/i, "") ??
            (verb === "Asked" ? "Sent back" : verb ? "Approved" : null);
          const changed = item.option === "change" || verb === "Asked";
          const who = item.actor === "you" ? null : (AGENTS[item.actor]?.name ?? item.actor);
          return (
            <li
              key={item.seq}
              className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 px-3 py-2.5 sm:grid-cols-[1.5rem_minmax(0,1fr)_auto]"
            >
              <span className="pt-0.5 text-muted-foreground text-xs tabular-nums">{i + 1}</span>
              <p className="min-w-0 text-foreground text-sm leading-snug">
                {who && <span className="mr-1.5 font-semibold">{who} ·</span>}
                {question}
              </p>
              {answer && (
                <span
                  className={cn(
                    "col-start-2 mt-1.5 inline-flex h-6 w-fit max-w-full items-center truncate rounded-md px-2 font-semibold text-xs sm:col-start-3 sm:mt-0",
                    changed
                      ? "bg-amber-100 text-amber-900 dark:bg-amber-400/20 dark:text-amber-100"
                      : "bg-emerald-100 text-emerald-900 dark:bg-emerald-400/20 dark:text-emerald-100",
                  )}
                >
                  {answer}
                </span>
              )}
              {item.note && (
                <p className="col-start-2 mt-1 text-muted-foreground text-xs leading-snug sm:col-end-4">
                  <span className="font-medium text-foreground">Your note:</span> {item.note}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Approving goes on; asking again goes back; anything else is a plain record. */
function decisionMark(text: string): { Icon: LucideIcon; tone: string } {
  if (text.startsWith("Approved") || text.startsWith("Accepted"))
    return { Icon: CircleCheck, tone: "text-emerald-700 dark:text-emerald-400" };
  if (text.startsWith("Asked")) return { Icon: Undo2, tone: "text-amber-700 dark:text-amber-400" };
  return { Icon: CornerDownRight, tone: "text-muted-foreground" };
}

/** Remember texts already typed in this tab so revisiting a step shows them whole instead of retyping. */
const completedTypedTexts = new Set<string>();

function markTypedText(text: string) {
  if (!text) return;
  if (completedTypedTexts.size >= 1500) {
    const oldest = completedTypedTexts.values().next().value;
    if (oldest !== undefined) completedTypedTexts.delete(oldest);
  }
  completedTypedTexts.add(text);
}

/**
 * How many of `length` characters of `text` are shown: all of them at once, or counting up at `speed` a second while
 * live. The live view does not move to the next stage while text is still being typed.
 */
export function useTyping(text: string, length: number, live: boolean, speed: number) {
  const alreadySeen = !live || length === 0 || completedTypedTexts.has(text);
  const [shown, setShown] = useState(alreadySeen ? length : 0);
  useEffect(() => {
    if (
      !live ||
      length === 0 ||
      completedTypedTexts.has(text) ||
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      markTypedText(text);
      setShown(length);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    let progressed = false;
    const step = (now: number) => {
      const next = Math.min(length, Math.round(((now - t0) / 1000) * speed));
      if (next > 0) progressed = true;
      setShown(next);
      if (next < length) {
        raf = requestAnimationFrame(step);
      } else {
        markTypedText(text);
      }
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      if (progressed) markTypedText(text);
    };
  }, [text, length, live, speed]);
  useBusy(live && shown < length);
  return shown;
}

/** Types `text` out at `speed` characters a second while live; shows it whole otherwise. */
export function TypeText({
  text,
  live,
  speed = 110,
  className,
}: {
  text: any;
  live: boolean;
  speed?: number;
  className?: string;
}) {
  const safeText =
    typeof text === "string"
      ? text
      : typeof text === "object" && text !== null
        ? ((text as any).text ?? (text as any).value ?? (text as any).statement ?? JSON.stringify(text))
        : String(text ?? "");

  const shown = useTyping(safeText, safeText.length, live, speed);
  return (
    <span className={className}>
      {safeText.slice(0, shown)}
      {shown < safeText.length && <Caret />}
    </span>
  );
}

/** Grey bars standing in for text that is about to be written. */
export function PendingLines({ lines = 2, className }: { lines?: number; className?: string }) {
  return (
    <span aria-hidden className={cn("flex flex-col gap-1.5 py-1", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Bone
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholder bars never reorder
          key={i}
          active
          className={i === lines - 1 ? "w-2/5" : "w-full"}
          delay={i * 0.12}
        />
      ))}
    </span>
  );
}

/** A bar holding the place of a value still to come; a light sweeps across it only while that part is being worked
 * on, and it stays still under reduced motion. */
export function Bone({ active, className, delay = 0 }: { active: boolean; className?: string; delay?: number }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative block h-2.5 overflow-hidden rounded-full bg-foreground/[0.07] dark:bg-foreground/10",
        className,
      )}
    >
      {active && (
        <motion.span
          className="absolute inset-y-0 left-0 w-1/2 bg-linear-to-r from-transparent via-foreground/12 to-transparent motion-reduce:hidden"
          animate={{ x: ["-100%", "220%"] }}
          transition={{ duration: 1.5, ease: "linear", repeat: Number.POSITIVE_INFINITY, delay }}
        />
      )}
    </span>
  );
}

const BONE_WIDTHS = ["w-full", "w-11/12", "w-4/5", "w-5/6"];

/** Bars of about the height of the text to come, the last one short. */
export function Bones({
  n,
  active,
  last = "w-2/5",
  className,
}: {
  n: number;
  active: boolean;
  last?: string;
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("flex flex-col gap-2 py-1", className)}>
      {Array.from({ length: n }, (_, i) => (
        <Bone
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholder bars never reorder
          key={i}
          active={active}
          delay={i * 0.12}
          className={i === n - 1 && n > 1 ? last : BONE_WIDTHS[i % BONE_WIDTHS.length]}
        />
      ))}
    </span>
  );
}

/** Rows of a table still to come: one bar per column, so the table's shape is there before its values. */
export function BoneRows({
  rows,
  columns,
  active,
  className,
}: {
  rows: number;
  columns: number;
  active: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("flex flex-col divide-y divide-border/60", className)}>
      {Array.from({ length: rows }, (_, r) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholder rows never reorder
          key={r}
          className="grid items-center gap-3 py-2.5"
          style={{ gridTemplateColumns: `minmax(0,2fr) repeat(${Math.max(0, columns - 1)}, minmax(0,1fr))` }}
        >
          {Array.from({ length: columns }, (_, c) => (
            <Bone
              // biome-ignore lint/suspicious/noArrayIndexKey: placeholder cells never reorder
              key={c}
              active={active}
              delay={(r + c) * 0.08}
              className={c === 0 ? BONE_WIDTHS[r % BONE_WIDTHS.length] : "ml-auto w-3/5"}
            />
          ))}
        </span>
      ))}
    </span>
  );
}

/** Where one part of a step's output will stand, before it is written: its title and what it holds, whether it is
 * being worked on now or waits its turn, and bars of its shape. The part's own view replaces it once its data comes. */
export function FrameSlot({
  title,
  purpose,
  now,
  wait = "Next",
  children,
  className,
}: {
  title: ReactNode;
  purpose?: ReactNode;
  /** The part is being worked on now: its bars sweep and its state says so. */
  now: boolean;
  /** What the state says while the part waits its turn. */
  wait?: string;
  /** Bars in the part's shape; three plain bars by default. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10",
        className,
      )}
    >
      <header className="flex flex-wrap items-start gap-x-2 gap-y-1">
        <div className="min-w-0 flex-1 basis-48">
          <b className="font-semibold text-sm">{title}</b>
          {purpose && <p className="text-pretty text-muted-foreground text-xs leading-snug">{purpose}</p>}
        </div>
        <span
          className={cn(
            "ml-auto inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full px-2 font-medium text-[11px]",
            now ? "bg-sky-500/12 text-sky-700 dark:text-sky-300" : "bg-muted text-muted-foreground",
          )}
        >
          {now && <span className="size-1.5 animate-pulse rounded-full bg-sky-500" />}
          {now ? "Working on it" : wait}
        </span>
      </header>
      {children ?? <Bones n={3} active={now} />}
    </section>
  );
}

/** Text struck through in red. When `live`, the strike fades in so the change is noticed; it wraps with the text. */
export function Strike({ children, live, className }: { children: ReactNode; live: boolean; className?: string }) {
  const [on, setOn] = useState(!live);
  useEffect(() => {
    if (on) return;
    const timer = window.setTimeout(() => setOn(true), 60);
    return () => window.clearTimeout(timer);
  }, [on]);
  return (
    <span
      className={cn(
        "line-through decoration-1 transition-[text-decoration-color] duration-700",
        on ? "decoration-rose-500" : "decoration-transparent",
        className,
      )}
    >
      {children}
    </span>
  );
}
