"use client";
"use no memo";

/* ===== Live screen: the paper fitted to the journal (S19) =====
   Four revision passes from the whole to the word, in the order of The Craft of Research: the reverse outline, flow and
   terms, concision and the sentence, consistency across sections. Code finds what each pass should look at, the model
   rewrites those sentences, and code keeps a rewrite only when it keeps the sentence's values, citations and strength.
   Then a reader who never saw the plan reads the paper cold and says what it argues. What does not fit the journal is
   listed, never forced. */

import { useState } from "react";

import { item, S, step } from "../engine";
import { cn } from "../lib";
import { BeforeAfter, Delta, human, PlaceLink, pct1 } from "./check-kit";
import { need, StageWorking, shown } from "./kit";
import { plural } from "./outline-data";
import { SERIF } from "./outline-kit";
import { file, fill, LIVE } from "./run";
import { StatusPill } from "./stage-kit";
import {
  type BarRow,
  BarRows,
  Meter,
  Section,
  StageAccent,
  StatTile,
  SubHead,
  TailToggle,
  Takeaway,
  TileRow,
} from "./stage-visual";
import type { FitEdit, JournalFitFile } from "./types";

export const FIT_SID = "S19";
const FL = { edits: "fit.edits" };
/** The revision passes, by the number the engine gives them (the read-back was the first). */
const PASSES: { no: number; name: string; does: string }[] = [
  { no: 2, name: "reverse outline", does: "the frame of the paper and its main point" },
  { no: 3, name: "flow and terms", does: "old before new, topic strings, one name for each key term" },
  { no: 4, name: "concision and the sentence", does: "characters as subjects, actions as verbs, plain words" },
  { no: 5, name: "consistency across sections", does: "nothing said twice, one label for one thing" },
];
const passName = (no: number) => PASSES.find((p) => p.no === no)?.name ?? `pass ${no}`;

export async function playFit() {
  if (!(await need(FIT_SID, "JournalFitReport.json"))) return;
  const f = file("JournalFitReport.json");
  if (!f) return;
  const kept = f.edits.filter((e) => e.kept);
  await step(FIT_SID, "j1", undefined, {
    text: `The draft measured against the journal: ${f.before.words.toLocaleString("en-US")} words, ${f.before.readability.mean_words.toFixed(1)} words a sentence.`,
  });
  await step(
    FIT_SID,
    "j2",
    async () => {
      for (const [i, e] of f.edits.entries()) await item(FL.edits, i, { id: e.sentence_id, wait: 240 });
    },
    {
      text: `${plural(kept.length, "rewrite")} kept over four passes, ${plural(f.edits.length - kept.length, "rewrite")} undone because it changed what the sentence says.`,
    },
  );
  await step(FIT_SID, "j3", undefined, {
    text: f.cold_read
      ? `A cold reader took the main point as: “${f.cold_read.main_point}”${f.cold_read.missed.length ? `; ${plural(f.cold_read.missed.length, "thing")} missed` : ""}.`
      : "The paper was read cold.",
  });
  await step(FIT_SID, "j4", undefined, {
    text: `${f.after.words.toLocaleString("en-US")} words after the passes; ${plural(f.exceptions.length, "exception")} listed, not forced.`,
  });
}

export function fitSummary() {
  const f = file("JournalFitReport.json");
  if (!f) return "The paper is fitted to the journal.";
  const kept = f.edits.filter((e) => e.kept).length;
  return `${plural(kept, "rewrite")} kept over four passes; ${f.after.words.toLocaleString("en-US")} words; ${plural(f.exceptions.length, "exception")} listed.`;
}

function EditRow({ e }: { e: FitEdit }) {
  return (
    <li className="flex flex-col gap-1.5 px-4 py-3 sm:px-5">
      <span className="flex flex-wrap items-center gap-2">
        <StatusPill tone={e.kept ? "ok" : "look"}>{e.kept ? "Kept" : "Undone"}</StatusPill>
        <PlaceLink locator={e.sentence_id} />
        <span className="text-[12px] text-muted-foreground">{human(passName(e.pass))}</span>
      </span>
      <BeforeAfter before={e.before} after={e.after} />
      {e.reasons.length > 0 && (
        <span className="text-[12.5px] text-muted-foreground leading-snug">Why: {fill(e.reasons[0])}</span>
      )}
      {e.reverted_because && (
        <span className="text-[12.5px] text-amber-800 dark:text-amber-200">Undone: {e.reverted_because}.</span>
      )}
    </li>
  );
}

/** The rewrites as they happen, before the report is in: from the run's events. */
function LiveChanges() {
  const list = LIVE.fitChanges;
  if (!list.length) return null;
  return (
    <Section
      icon="pen"
      title="Rewrites so far"
      tells="Each sentence the passes rewrote, as it happens."
      aside={plural(list.length, "rewrite")}
    >
      <ul className="divide-y">
        {list.slice(-12).map((c, i) => (
          <li key={`${c.sid}:${i}`} className="flex flex-col gap-1.5 px-4 py-3 sm:px-5">
            <span className="flex flex-wrap items-center gap-2">
              <PlaceLink locator={c.sid} />
              <span className="text-[12px] text-muted-foreground">{human(c.pass)}</span>
            </span>
            <BeforeAfter before={c.before} after={c.after} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function FitLive({ live }: { live: boolean }) {
  const sid = FIT_SID;
  const f = file("JournalFitReport.json");
  const [pass, setPass] = useState<number | null>(null);
  const [more, setMore] = useState(false);
  if (!f)
    return (
      <div className="flex flex-col gap-5">
        <StageWorking sid={sid} what="Fitting the paper to the journal, pass by pass" />
        <LiveChanges />
      </div>
    );
  const done = S.st[sid]?.status === "done";
  const edits = f.edits.slice(0, shown(sid, FL.edits, f.edits.length));
  const kept = f.edits.filter((e) => e.kept).length;
  const picked = pass == null ? edits : edits.filter((e) => e.pass === pass);
  const list = more ? picked : picked.slice(0, 10);
  const b = f.before;
  const a = f.after;
  const rows: BarRow[] = a.sections.map((s) => {
    const [lo, hi] = s.budget as number[];
    return {
      key: s.section_id,
      name: human(s.section_id),
      label: human(s.section_id),
      sub: lo != null && hi != null ? `the journal asks ${lo}–${hi} words` : undefined,
      parts: [{ key: "w", label: "Words", value: s.words, swatch: s.fits ? "ok" : "look" }],
      total: Math.max(s.words, hi ?? s.words),
      end: (
        <span className={cn(s.fits ? "" : "font-medium text-amber-700 dark:text-amber-300")}>
          {s.words.toLocaleString("en-US")} words{s.fits ? "" : " · out of range"}
        </span>
      ),
    };
  });
  const out = a.sections.filter((s) => !s.fits).length;
  const headline = `${plural(kept, "sentence")} rewritten for the journal's style without changing what any says; ${
    out ? `${plural(out, "section")} outside its word range` : "every section within its word range"
  }; ${plural(f.exceptions.length, "exception")} listed for you.`;
  return (
    <StageAccent accent="indigo">
      <div className="flex min-w-0 flex-col gap-5">
        <Section
          icon="target"
          title="How the paper fits the journal"
          tells="The paper before and after the four revision passes, measured the way the journal profile measures it."
          now={
            live && !done
              ? "The passes rewrite the sentences code flagged, from the whole paper down to the word."
              : undefined
          }
        >
          <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
            <Takeaway ready>{headline}</Takeaway>
            <TileRow>
              <StatTile ready label="Words" value={<Delta before={b.words} after={a.words} />} hint="the whole paper" />
              <StatTile
                ready
                label="Words a sentence"
                value={
                  <Delta before={b.readability.mean_words} after={a.readability.mean_words} better="down" digits={1} />
                }
                hint={`longest ${a.readability.max_words}; ${plural(a.readability.long.length, "long sentence")}`}
              />
              <StatTile
                ready
                label="Passive voice"
                value={
                  <Delta
                    before={b.readability.passive_share * 100}
                    after={a.readability.passive_share * 100}
                    better="down"
                    digits={1}
                    unit="%"
                  />
                }
                hint="share of sentences in the passive"
              />
              <StatTile
                ready
                label="Citations per 1,000 words"
                value={<Delta before={b.citations_per_1000_words} after={a.citations_per_1000_words} digits={1} />}
                hint={`hedges in ${pct1(a.readability.hedge_rate)} of sentences`}
              />
            </TileRow>
          </div>
        </Section>

        <Section
          icon="layers"
          title="Each section's length"
          tells="Words in each section against the range the journal asks for."
          aside={out ? `${out} out of range` : "All in range"}
        >
          <div className="px-4 py-4 sm:px-5">
            <BarRows rows={rows} />
          </div>
        </Section>

        <Section
          icon="pen"
          title="The four revision passes"
          tells="Pick a pass to see its rewrites. A rewrite is kept only when the sentence keeps its numbers, citations and strength; click a place to read it in the paper."
          aside={`${kept} kept · ${f.edits.length - kept} undone`}
        >
          <div className="flex flex-col gap-3 px-4 pt-4 pb-2 sm:px-5">
            <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {PASSES.map((p) => {
                const r = f.passes[p.name] ?? { found: [], left: [] };
                const n = f.edits.filter((e) => e.pass === p.no).length;
                const on = pass === p.no;
                return (
                  <li key={p.no}>
                    <button
                      type="button"
                      onClick={() => setPass(on ? null : p.no)}
                      aria-pressed={on}
                      className={cn(
                        "flex w-full flex-col gap-1.5 rounded-lg px-3 py-2.5 text-left outline-none ring-1 ring-foreground/10 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
                        on && "bg-indigo-50 ring-indigo-500/60 dark:bg-indigo-950/40",
                      )}
                    >
                      <span className="font-semibold text-[13.5px]">{human(p.name)}</span>
                      <span className="text-[12px] text-muted-foreground leading-snug">{p.does}</span>
                      <Meter
                        value={r.found.length - r.left.length}
                        max={Math.max(1, r.found.length)}
                        tone="ok"
                        label={`${p.name}: settled`}
                      />
                      <span className="text-[12px] text-muted-foreground tabular-nums">
                        {r.found.length} found · {r.found.length - r.left.length} settled · {plural(n, "rewrite")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <SubHead
              title={pass == null ? "Every rewrite" : `Rewrites of ${passName(pass)}`}
              aside={plural(picked.length, "rewrite")}
            />
          </div>
          {picked.length ? (
            <>
              <ul className="divide-y border-t">
                {list.map((e) => (
                  <EditRow key={`${e.pass}:${e.sentence_id}`} e={e} />
                ))}
              </ul>
              {picked.length > 10 && (
                <div className="border-t px-4 py-2.5 sm:px-5">
                  <TailToggle
                    open={more}
                    onToggle={() => setMore((m) => !m)}
                    more={picked.length - 10}
                    noun="rewrites"
                  />
                </div>
              )}
            </>
          ) : (
            <p className="border-t px-4 py-3 text-muted-foreground text-sm sm:px-5">
              No sentence was rewritten in this pass.
            </p>
          )}
        </Section>

        {f.cold_read && (
          <Section
            icon="users"
            title="A stranger's reading"
            tells="A reader who never saw the plan read the Introduction, each section's opening and the Conclusion, and said what the paper argues."
          >
            <div className="grid gap-4 px-4 py-4 sm:px-5 lg:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <SubHead title="The main point they took" />
                <p className={cn(SERIF, "text-pretty text-[15px] leading-relaxed")}>“{f.cold_read.main_point}”</p>
                {f.cold_read.missed.length > 0 && (
                  <ul className="mt-1 flex flex-col gap-1 text-[12.5px] text-amber-800 dark:text-amber-200">
                    {f.cold_read.missed.map((m) => (
                      <li key={m}>Missed: {m}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <SubHead
                  title="The paper, one line a section"
                  tells="The reverse outline: what each section says, in order."
                />
                <ol className="flex list-decimal flex-col gap-1 pl-5 text-[13px] leading-snug">
                  {f.reverse_outline.map((r) => (
                    <li key={r}>{fill(r)}</li>
                  ))}
                </ol>
              </div>
            </div>
          </Section>
        )}

        {(f.exceptions.length > 0 || a.undefined_abbreviations.length > 0) && (
          <Section
            icon="alert"
            title="Listed, not forced"
            tells="What does not fit the journal is left for you to decide; the run never forces it."
          >
            <ul className="flex flex-col gap-1.5 px-4 py-4 text-[13.5px] sm:px-5">
              {f.exceptions.map((x) => (
                <li key={x} className="flex items-start gap-2">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-amber-500" />
                  {x}
                </li>
              ))}
              {a.undefined_abbreviations.length > 0 && (
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-amber-500" />
                  Abbreviations used before they are defined: {a.undefined_abbreviations.join(", ")}
                </li>
              )}
            </ul>
          </Section>
        )}
      </div>
    </StageAccent>
  );
}
