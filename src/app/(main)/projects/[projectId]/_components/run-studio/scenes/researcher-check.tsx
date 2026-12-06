"use client";

import { useState } from "react";

import { cn } from "cn";
import { ArrowRight, Quote } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type {
  CertaintyCheckRow,
  FindingsCheckRow,
  ResearcherCheck,
  ScreeningCheckRow,
} from "@/lib/run-stream/contract";

import { humanReason, sure } from "./screen-scene";

/* A check of the review the person answers row by row: they mark the rows they disagree with, and only those change.
   Each row shows what the decision rests on (the abstract, the quote, the reason), so the check is made on the
   evidence, not on the agent's word. */

/** What marking a row does, by check. */
export const MARK: Record<ResearcherCheck["check"], { verb: string; noun: [string, string] }> = {
  screening: { verb: "Reverse", noun: ["paper", "papers"] },
  findings: { verb: "Set aside", noun: ["paper", "papers"] },
  certainty: { verb: "Lift", noun: ["reason", "reasons"] },
};

export const CERTAINTY_WORDS: Record<string, string> = {
  high: "High",
  moderate: "Moderate",
  low: "Low",
  very_low: "Very low",
};

const SCREENER: Record<string, string> = { first: "Screener 1", second: "Screener 2", third: "Screener 3" };

function Decision({ kept, reason }: { kept: boolean; reason?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-md px-1.5 font-medium text-[11px]",
        kept ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground",
      )}
    >
      {kept ? "Kept" : reason ? `Left out · ${humanReason(reason)}` : "Left out"}
    </span>
  );
}

function Clamp({ text, lines = 3 }: { text: string; lines?: 2 | 3 }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  const long = text.length > 220;
  return (
    <span className="block">
      <span
        className={cn(
          "block text-muted-foreground text-xs leading-relaxed",
          !open && long && (lines === 2 ? "line-clamp-2" : "line-clamp-3"),
        )}
      >
        {text}
      </span>
      {long && (
        <button
          type="button"
          onClick={(event) => {
            event.preventDefault();
            setOpen(!open);
          }}
          className="mt-0.5 font-medium text-[11.5px] text-foreground/80 underline-offset-2 hover:underline"
        >
          {open ? "Show less" : "Read the abstract"}
        </button>
      )}
    </span>
  );
}

function ScreeningRow({ row, marked }: { row: ScreeningCheckRow; marked: boolean }) {
  return (
    <>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="font-medium text-foreground/80">
          {row.citation}
          {row.year && !row.citation.includes(String(row.year)) ? `, ${row.year}` : ""}
        </span>
        <Decision kept={row.kept} reason={row.reason} />
        {marked && (
          <span className="inline-flex items-center gap-1 font-medium text-[11px] text-amber-700 dark:text-amber-300">
            <ArrowRight className="size-3" />
            {row.kept ? "You leave it out" : "You keep it"}
          </span>
        )}
        <span className="text-muted-foreground tabular-nums">{sure(row.sure)}</span>
      </span>
      <span className="font-medium text-[13px] leading-snug">{row.title}</span>
      {row.why === "disagreement" ? (
        <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-muted-foreground">
          {row.screeners.map((s) => (
            <span key={s.who}>
              {SCREENER[s.who] ?? s.who}:{" "}
              {s.kept ? "kept" : `left out${s.reason ? ` (${humanReason(s.reason).toLowerCase()})` : ""}`}
            </span>
          ))}
        </span>
      ) : (
        row.kept && row.purpose && <span className="text-[11.5px] text-muted-foreground">Kept for: {row.purpose}</span>
      )}
      {row.abstract && <Clamp text={row.abstract} />}
    </>
  );
}

function FindingsRow({ row }: { row: FindingsCheckRow }) {
  return (
    <>
      <span className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-foreground/80">{row.citation}</span>
        <Badge variant="outline" className="h-5 px-1.5 text-[11px]">
          {row.scope === "full_text" ? "Full text" : "Abstract only"}
        </Badge>
      </span>
      {row.title && <span className="font-medium text-[13px] leading-snug">{row.title}</span>}
      <span className="flex flex-col gap-2">
        {row.findings.map((finding, at) => (
          // a card can hold the same finding twice; its place keeps the key apart
          // biome-ignore lint/suspicious/noArrayIndexKey: findings have no id and may repeat
          <span key={`${at}|${finding.text}`} className="flex flex-col gap-0.5">
            <span className="text-[12.5px]">{finding.text}</span>
            <span className="grid grid-cols-[auto_minmax(0,1fr)] gap-1.5 text-muted-foreground text-xs leading-relaxed">
              <Quote className="mt-0.5 size-3 shrink-0" />
              <span className="italic">{finding.quote}</span>
            </span>
          </span>
        ))}
      </span>
    </>
  );
}

function CertaintyRow({ row }: { row: CertaintyCheckRow }) {
  const [domain, detail] = (() => {
    const at = row.reason.indexOf(":");
    return at > 0 ? [row.reason.slice(0, at), row.reason.slice(at + 1).trim()] : [row.reason, ""];
  })();
  return (
    <>
      <span className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-foreground/80">
          {row.exposure} → {row.outcome}
        </span>
        {row.certainty && (
          <span className="text-muted-foreground">
            Certainty now: {CERTAINTY_WORDS[row.certainty] ?? row.certainty} · {row.studies}{" "}
            {row.studies === 1 ? "study" : "studies"}
          </span>
        )}
      </span>
      <span className="text-[13px]">
        <span className="inline-block font-medium first-letter:uppercase">{domain}</span>
        {detail && <span className="text-muted-foreground"> — {detail}</span>}
      </span>
    </>
  );
}

/** The rows of a check, each with a box to mark it; `marked` holds the ids marked so far. */
export function ResearcherCheckList({
  check,
  marked,
  onMark,
}: {
  check: ResearcherCheck;
  marked: string[];
  onMark(ids: string[]): void;
}) {
  const verb = MARK[check.check].verb;
  const toggle = (id: string) => onMark(marked.includes(id) ? marked.filter((x) => x !== id) : [...marked, id]);
  const groups =
    check.check === "screening"
      ? ([
          ["The screeners disagreed", check.rows.filter((r) => r.why === "disagreement")],
          ["Least sure, to pilot the criteria", check.rows.filter((r) => r.why === "pilot")],
        ] as const)
      : ([["", check.rows]] as const);
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1.5 flex w-full items-baseline justify-between gap-2 text-xs">
        <span className="font-medium">Mark the ones to {verb.toLowerCase()}</span>
        <span className="flex items-center gap-2 text-muted-foreground tabular-nums">
          {marked.length} of {check.rows.length} marked
          {marked.length > 0 && (
            <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => onMark([])}>
              Clear
            </Button>
          )}
        </span>
      </legend>
      {groups.map(([heading, rows]) =>
        rows.length ? (
          <div key={heading || "rows"} className="flex flex-col gap-1.5">
            {heading && <h4 className="font-medium text-muted-foreground text-xs">{heading}</h4>}
            {rows.map((row) => {
              const on = marked.includes(row.id);
              const box = `check-${row.id}`;
              return (
                <label
                  key={row.id}
                  htmlFor={box}
                  className={cn(
                    "grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 rounded-xl border px-3.5 py-2.5 transition-colors hover:bg-muted/60",
                    on ? "border-amber-500/60 bg-amber-500/5" : "border-foreground/10",
                  )}
                >
                  <Checkbox
                    id={box}
                    checked={on}
                    onCheckedChange={() => toggle(row.id)}
                    aria-label={`${verb} ${row.id}`}
                    className="mt-0.5"
                  />
                  <span className="flex min-w-0 flex-col gap-1">
                    {check.check === "screening" ? (
                      <ScreeningRow row={row as ScreeningCheckRow} marked={on} />
                    ) : check.check === "findings" ? (
                      <FindingsRow row={row as FindingsCheckRow} />
                    ) : (
                      <CertaintyRow row={row as CertaintyCheckRow} />
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        ) : null,
      )}
    </fieldset>
  );
}
