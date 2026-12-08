"use client";
"use no memo";

/* ===== What the screens after the draft share: a sentence named anywhere opens in the paper, a file downloads, a
   revised sentence shows what changed, and a severity or a state keeps the one colour meaning ===== */

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { diffWords } from "@/lib/run-stream/revision";

import { emit, S } from "../engine";
import { cn, Icon } from "../lib";
import { SERIF, scrollSoon } from "./outline-kit";
import { downloadRunFile, fill, LIVE } from "./run";
import type { Tone } from "./stage-kit";

/** The screen that shows the paper as written: every sentence named on a later screen opens there. */
const PAPER_SCREEN = "paper";
/** Shows a screen of the track (as a click on it does). */
function setLiveView(key: string) {
  S.view = key === S.live ? null : key;
  emit();
}

/** The paragraph and sentence a locator names ("discussion-105.s1", "⟨abstract⟩.s3", "results"), as the paper marks
 * them. */
export function placeOf(locator: string) {
  const first = locator.split(/[;,]\s*/)[0]?.trim() ?? "";
  const clean = first.replace(/[⟨⟩]/g, "");
  const m = /^(.+?)\.s(\d+)$/.exec(clean);
  return m ? { pid: m[1], sid: clean } : { pid: clean, sid: null };
}

/** Opens the paper at the sentence (or paragraph, or section) a locator names, and marks it for a moment. */
export function goToSentence(locator: string) {
  const { pid, sid } = placeOf(locator);
  setLiveView(PAPER_SCREEN);
  const sel = [
    sid && `[data-sentence="${CSS.escape(sid)}"]`,
    `[data-wpara="${CSS.escape(pid)}"]`,
    `[data-sec="${CSS.escape(pid)}"]`,
    pid === "abstract" || pid === "title" ? '[data-cursor="front"]' : null,
  ]
    .filter(Boolean)
    .join(", ");
  scrollSoon(sel, "center");
  // Once the paper is laid out, mark what was opened so the eye finds it.
  setTimeout(() => {
    const el = document.querySelector<HTMLElement>(sel);
    el?.animate(
      [
        { backgroundColor: "rgb(251 191 36 / 0.45)", borderRadius: "4px" },
        { backgroundColor: "rgb(251 191 36 / 0)", borderRadius: "4px" },
      ],
      { duration: 2200, easing: "ease-out" },
    );
  }, 650);
}

/** A sentence's place as a small link: a click opens it in the paper. */
export function PlaceLink({ locator, className }: { locator: string; className?: string }) {
  if (!locator || locator === "paper")
    return <span className="font-mono text-[11.5px] text-muted-foreground">paper</span>;
  return (
    <button
      type="button"
      onClick={() => goToSentence(locator)}
      title="Open it in the paper"
      className={cn(
        "inline-flex max-w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 font-mono text-[11.5px] text-sky-800 underline-offset-2 outline-none ring-1 ring-sky-600/20 hover:bg-sky-50 hover:underline focus-visible:ring-2 focus-visible:ring-ring dark:text-sky-200 dark:ring-sky-400/25 dark:hover:bg-sky-950/40",
        className,
      )}
    >
      <Icon n="file" className="size-3" />
      <span className="truncate">{locator.replace(/[⟨⟩]/g, "")}</span>
    </button>
  );
}

/** A file of the run, downloaded on a click (the PDF, the package, a markdown file). */
export function DownloadButton({
  name,
  label,
  variant = "outline",
  disabled,
}: {
  name: string;
  label: string;
  variant?: "default" | "outline";
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const ready = Boolean(LIVE.downloads[name] || LIVE.files[name as keyof typeof LIVE.files] !== undefined);
  return (
    <Button
      type="button"
      size="sm"
      variant={variant}
      disabled={(disabled ?? false) || busy || !ready}
      onClick={async () => {
        setBusy(true);
        await downloadRunFile(name);
        setBusy(false);
      }}
      title={ready ? `Download ${name}` : `${name} is not published yet`}
    >
      {busy ? <Spinner /> : <Icon n="down" />}
      {label}
    </Button>
  );
}

/** A sentence as revised: the words taken out struck through, the words put in marked, the rest as it was. */
export function BeforeAfter({ before, after, className }: { before: string; after: string; className?: string }) {
  const parts = diffWords(fill(before), fill(after));
  return (
    <p className={cn(SERIF, "text-pretty text-[14px] leading-relaxed", className)}>
      {parts.map((p, i) =>
        p.kind === "same" ? (
          <span key={i}>{p.text}</span>
        ) : p.kind === "removed" ? (
          <del
            key={i}
            className="bg-rose-100/70 text-rose-900 decoration-rose-500/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {p.text}
          </del>
        ) : (
          <ins
            key={i}
            className="bg-emerald-100/80 text-emerald-950 no-underline dark:bg-emerald-950/50 dark:text-emerald-100"
          >
            {p.text}
          </ins>
        ),
      )}
    </p>
  );
}

/** A review issue's severity in the one colour meaning: critical and blocking red, major amber, minor grey. */
export function severityTone(severity: string): Tone {
  if (severity === "critical" || severity === "blocking" || severity === "fatal") return "bad";
  if (severity === "major") return "look";
  return "none";
}
/** A review part's state, from the scorecard: PASS green, REVISE amber, the rest red. */
export function stateTone(state: string): Tone {
  if (state === "PASS") return "ok";
  if (state === "REVISE") return "look";
  return "bad";
}
/** A check's state, from the final verification: passed, partly checked, failed. */
export function gateTone(status: string): Tone {
  if (status === "passed") return "ok";
  if (status === "partial") return "look";
  return "bad";
}
/** A word of the engine (snake case, a kebab id) in plain words. */
export const human = (s: string) => s.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
/** A review part's name ("results@results", "threats-to-validity@limitations") in plain words. */
export const partName = (part: string) => human(part.replace(/@.*$/, ""));
/** An issue's words without the place it opens with ("discussion-105.s1: …"), starting with a capital. */
export const issueText = (text: string) =>
  fill(text)
    .replace(/^[\w⟨⟩.-]+\.s\d+:\s*/, "")
    .replace(/^\w/, (c) => c.toUpperCase());
export const pct1 = (x: number) => `${Math.round(x * 1000) / 10}%`;

/** A number before and after, with its change: whether up is good decides the colour. */
export function Delta({
  before,
  after,
  better = "none",
  digits = 0,
  unit = "",
}: {
  before: number;
  after: number;
  better?: "up" | "down" | "none";
  digits?: number;
  unit?: string;
}) {
  const d = after - before;
  const f = (n: number) => `${n.toFixed(digits)}${unit}`;
  const tone =
    d === 0 || better === "none"
      ? "text-muted-foreground"
      : d > 0 === (better === "up")
        ? "text-emerald-700 dark:text-emerald-300"
        : "text-amber-700 dark:text-amber-300";
  return (
    <span className="inline-flex items-baseline gap-1.5 tabular-nums">
      <span className="text-muted-foreground">{f(before)}</span>
      <Icon n="arrow" className="size-3 self-center text-muted-foreground" />
      <b className="font-semibold">{f(after)}</b>
      {d !== 0 && (
        <span className={cn("text-[11.5px]", tone)}>
          ({d > 0 ? "+" : ""}
          {f(d)})
        </span>
      )}
    </span>
  );
}
