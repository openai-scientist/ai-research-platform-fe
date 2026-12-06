"use client";

import { cn } from "cn";
import { Lightbulb } from "lucide-react";

import { gapFor, predictionWords } from "./hypothesize-scene";
import { useStep } from "./step-summary";

/* The question that hands the hypotheses to experiment design, read as the set it is: the question they answer, each
   hypothesis in it with what it expects and the gap it fills, the ones left out with the agent's reason, and what else
   the engine records about the set. The engine's words are its record; the set is drawn from the hypotheses this run
   already shows, so nothing here is new and nothing the engine flags is hidden. */

/** A line the engine shortened to fit its question length: a few words and an ellipsis, too little to read. */
const cut = (line: string) => /(\.\.\.|…)$/.test(line) && line.length < 60;

const SET_ITEM = /^-\s*(H\d+)(\s*\(primary\))?:\s*(.*)$/;

interface Parsed {
  question?: string;
  why?: string;
  brief?: string;
  chosen: { id: string; primary: boolean }[];
  left: { id: string; reason: string }[];
  rest: string[];
  shortened: boolean;
}

function parse(prompt: string): Parsed {
  const out: Parsed = { chosen: [], left: [], rest: [], shortened: false };
  let block: "set" | "left" | "other" = "other";
  for (const raw of prompt.split("\n")) {
    let line = raw.trim();
    if (!line) continue;
    if (/^Decision:/.test(line) || /^If you choose otherwise:/.test(line) || /^The rest is in the report/.test(line))
      continue;
    line = line.replace(/^The data shows:\s*/, "");
    const labelled = /^(Question[^:]*|Why this question|Researcher's brief):\s*(.*)$/.exec(line);
    if (labelled) {
      if (cut(line)) {
        out.shortened = true;
        continue;
      }
      if (labelled[1].startsWith("Question")) out.question = labelled[2];
      else if (labelled[1] === "Why this question") out.why = labelled[2];
      else out.brief = labelled[2];
      continue;
    }
    if (/^Selected \(\d+\)/.test(line)) {
      block = "set";
      continue;
    }
    if (/^Left out \(\d+\)/.test(line)) {
      block = "left";
      continue;
    }
    const item = SET_ITEM.exec(line);
    if (item && block === "set") {
      if (!out.chosen.some((c) => c.id === item[1])) out.chosen.push({ id: item[1], primary: Boolean(item[2]) });
      continue;
    }
    if (item && block === "left") {
      const reason = /agent's reason:\s*(.*)$/.exec(item[3])?.[1] ?? "";
      out.left.push({ id: item[1], reason: cut(reason) ? "" : reason });
      continue;
    }
    if (/^-\s*(literature|data):/.test(line) && block === "set") continue;
    if (line.endsWith(":")) {
      block = "other";
      out.rest.push(line);
      continue;
    }
    block = block === "set" && !line.startsWith("-") ? "other" : block;
    if (cut(line)) {
      out.shortened = true;
      continue;
    }
    out.rest.push(line);
  }
  // a heading left with no line under it says nothing
  out.rest = out.rest.filter((line, at, all) => !line.endsWith(":") || (all[at + 1] && !all[at + 1].endsWith(":")));
  return out;
}

export function SetReview({ prompt }: { prompt: string }) {
  const step = useStep();
  const hypotheses = step.content("hypothesize");
  const gaps = step.content("synthesize")?.gaps;
  const openSynthesis = step.open("synthesize");
  const parsed = parse(prompt);
  const known = (id: string) => hypotheses?.drafts[id]?.hypothesis;
  // the engine names the set; a shortened question that names none falls back to the hypotheses still standing
  const chosen = parsed.chosen.length
    ? parsed.chosen
    : (hypotheses?.order ?? []).filter((id) => !hypotheses?.dropped.includes(id)).map((id) => ({ id, primary: false }));
  return (
    <div className="flex flex-col gap-4 text-sm">
      {parsed.question && (
        <section className="flex flex-col gap-1">
          <h4 className="font-medium text-muted-foreground text-xs">The question the set answers</h4>
          <p className="font-medium leading-snug">{parsed.question}</p>
          {parsed.why && <p className="text-muted-foreground text-xs leading-relaxed">Why: {parsed.why}</p>}
          {parsed.brief && <p className="text-muted-foreground text-xs leading-relaxed">Your brief: {parsed.brief}</p>}
        </section>
      )}
      <section className="flex flex-col gap-1.5">
        <h4 className="flex items-baseline justify-between gap-2 text-xs">
          <span className="font-medium text-muted-foreground">In the set</span>
          <span className="text-muted-foreground tabular-nums">{chosen.length}</span>
        </h4>
        <ul className="flex flex-col divide-y rounded-xl border">
          {chosen.map(({ id, primary }) => {
            const h = known(id);
            const gap = h ? gapFor(h, gaps) : undefined;
            return (
              <li key={id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 px-3.5 py-3">
                <span className="mt-0.5 inline-flex h-6 items-center rounded-md bg-primary px-2 font-bold font-mono text-primary-foreground text-xs">
                  {id}
                </span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="line-clamp-3 font-medium leading-snug">
                    {h ? h.statement : "Not among the hypotheses shown in this run"}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
                    {primary && (
                      <span className="inline-flex h-5 items-center rounded-full bg-foreground px-2 font-medium text-[11px] text-background">
                        Primary
                      </span>
                    )}
                    {h?.prediction && (
                      <span>{predictionWords(h.prediction, h.outcome).replace(/^./, (c) => c.toUpperCase())}</span>
                    )}
                    {gap && (
                      <button
                        type="button"
                        onClick={openSynthesis}
                        disabled={!openSynthesis}
                        className="inline-flex h-5 items-center gap-1 rounded-md bg-amber-500/15 px-1.5 font-medium text-[11px] text-amber-800 outline-none hover:bg-amber-500/25 focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-300"
                      >
                        <Lightbulb className="size-3" />
                        fills {gap.id}
                      </button>
                    )}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      {parsed.left.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h4 className="font-medium text-muted-foreground text-xs">Left out</h4>
          <ul className="flex flex-col gap-1.5">
            {parsed.left.map(({ id, reason }) => (
              <li key={id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
                <span className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono font-semibold text-[11px] text-muted-foreground">
                  {id}
                </span>
                <span className="text-[13px] leading-snug">
                  {known(id)?.short || known(id)?.statement || ""}
                  {reason && <span className="text-muted-foreground"> — {reason}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {parsed.rest.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h4 className="font-medium text-muted-foreground text-xs">Also recorded with the set</h4>
          <ul className="flex flex-col gap-1 text-[13px] leading-snug">
            {parsed.rest.map((line, at) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: lines of the engine's text have no id and may repeat
                key={`${at}:${line}`}
                className={cn(line.endsWith(":") ? "pt-1 font-medium" : "break-words text-muted-foreground")}
              >
                {line.endsWith(":") ? line.slice(0, -1) : line.replace(/^-\s*/, "")}
              </li>
            ))}
          </ul>
        </section>
      )}
      {parsed.shortened && (
        <p className="text-muted-foreground text-xs">Some lines were cut short; the stage report holds them whole.</p>
      )}
    </div>
  );
}
