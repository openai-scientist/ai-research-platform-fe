"use client";
"use no memo";

/* ===== Live screen: the draft read back against the frozen graph (S18) =====
   The Reverse Verifier reads every sentence back and matches each claim to the locked graph: a claim that matches a
   locked node or a fact of the record may stand; one that is new, wider than its node allows, or drops a caveat its node
   carries is marked, and its paragraph is rewritten by the Copy editor and checked again. A rewrite that breaks what
   the paper kept is undone and listed. */

import { useState } from "react";

import { item, S, step } from "../engine";
import { cn } from "../lib";
import { PlaceLink } from "./check-kit";
import { need, StageWorking, shown } from "./kit";
import { plural } from "./outline-data";
import { SERIF } from "./outline-kit";
import { file, fill } from "./run";
import { StatusPill, type Tone } from "./stage-kit";
import {
  Legend,
  type Part,
  Section,
  SegmentBar,
  StageAccent,
  StatTile,
  SubHead,
  TailToggle,
  Takeaway,
  TileRow,
} from "./stage-visual";
import type { DeltaClaim, GraphDeltaFile } from "./types";

export const READBACK_SID = "S18";
const RL = { claims: "rb.claims", out: "rb.out", fixed: "rb.fixed" };

/** The kinds of claim the read-back finds, in the order a reader weighs them, each in the one colour meaning. */
const KINDS: { k: keyof GraphDeltaFile; label: string; means: string; tone: Tone; swatch: Part["swatch"] }[] = [
  {
    k: "matched",
    label: "Match a locked claim",
    means: "says what a node of the frozen graph says",
    tone: "ok",
    swatch: "ok",
  },
  {
    k: "record",
    label: "A fact of the record",
    means: "a fact of the study, printed by code",
    tone: "ok",
    swatch: "okSoft",
  },
  {
    k: "widened",
    label: "Wider than allowed",
    means: "claims more than its node allows",
    tone: "look",
    swatch: "look",
  },
  {
    k: "missing_caveat",
    label: "Drops a caveat",
    means: "leaves out a caveat its node carries",
    tone: "look",
    swatch: "lookSoft",
  },
  {
    k: "new",
    label: "New, not in the graph",
    means: "states something no locked claim says",
    tone: "bad",
    swatch: "bad",
  },
  { k: "slips", label: "Slips", means: "a wording slip the read-back caught", tone: "look", swatch: "lookSoft" },
];
const listOf = (d: GraphDeltaFile, k: keyof GraphDeltaFile) => (d[k] as DeltaClaim[] | undefined) ?? [];
/** Every claim the read-back matched, in the order of the kinds. */
const allClaims = (d: GraphDeltaFile) => KINDS.flatMap((x) => listOf(d, x.k).map((c) => ({ ...c, kind: x })));
/** The claims a reader must look at: not a locked claim nor a fact of the record. */
const beyond = (d: GraphDeltaFile) => allClaims(d).filter((c) => c.kind.tone !== "ok");

export async function playReadback() {
  if (!(await need(READBACK_SID, "GraphDelta.json"))) return;
  const d = file("GraphDelta.json");
  if (!d) return;
  const claims = allClaims(d);
  const out = beyond(d);
  const fixed = d.rewritten ?? [];
  await step(
    READBACK_SID,
    "k1",
    async () => {
      for (const [i, c] of claims.entries()) await item(RL.claims, i, { id: c.sentence_id, wait: 18 });
    },
    { text: `${plural(claims.length, "claim")} read back, sentence by sentence, against the frozen graph.` },
  );
  await step(
    READBACK_SID,
    "k2",
    async () => {
      for (const [i, c] of out.entries()) await item(RL.out, i, { id: c.sentence_id, text: c.claim, wait: 260 });
    },
    {
      text: out.length
        ? `${plural(out.length, "claim")} said more than the graph: ${KINDS.filter(
            (k) => k.tone !== "ok" && listOf(d, k.k).length,
          )
            .map((k) => `${listOf(d, k.k).length} ${k.label.toLowerCase()}`)
            .join(", ")}.`
        : "Every claim stays within the frozen graph or the record.",
    },
  );
  await step(
    READBACK_SID,
    "k3",
    async () => {
      for (const [i, f] of fixed.entries()) await item(RL.fixed, i, { id: f.paragraph_id, wait: 320 });
    },
    {
      text: fixed.length
        ? `${plural(fixed.length, "paragraph")} rewritten so each says only what it may; ${fixed.filter((f) => f.undone).length} rewrite undone.`
        : "No paragraph needed rewriting.",
    },
  );
  await step(READBACK_SID, "k4", undefined, { text: "The verified draft is laid out for the journal fit." });
}

export function readbackSummary() {
  const d = file("GraphDelta.json");
  if (!d) return "The draft is read back against the frozen graph.";
  const claims = allClaims(d);
  const ok = claims.filter((c) => c.kind.tone === "ok").length;
  return `${ok} of ${plural(claims.length, "claim")} within the frozen graph or the record; ${plural(d.rewritten?.length ?? 0, "paragraph")} rewritten.`;
}

function ClaimRow({ c }: { c: DeltaClaim & { kind: (typeof KINDS)[number] } }) {
  return (
    <li className="grid gap-1.5 px-4 py-3 sm:px-5">
      <span className="flex flex-wrap items-center gap-2">
        <StatusPill tone={c.kind.tone}>{c.kind.label}</StatusPill>
        <PlaceLink locator={c.sentence_id} />
        {c.match && c.match !== "new" && c.match !== "record" && (
          <span className="text-[12px] text-muted-foreground">
            node <span className="font-mono">{c.match}</span>
          </span>
        )}
      </span>
      <p className={cn(SERIF, "text-pretty text-[14.5px] leading-relaxed")}>{fill(c.claim)}</p>
      <span className="text-[12.5px] text-muted-foreground">
        {c.kind.means}
        {c.allowed ? `: worded “${c.strength}”, the graph allows “${c.allowed}”` : ""}
        {c.caveat_present === false ? "; its caveat is missing" : c.caveat_present ? "; its caveat is there" : ""}.
      </span>
    </li>
  );
}

export function ReadbackLive({ live }: { live: boolean }) {
  const sid = READBACK_SID;
  const d = file("GraphDelta.json");
  const [more, setMore] = useState(false);
  if (!d) return <StageWorking sid={sid} what="Reading the draft back against the frozen graph" />;
  const done = S.st[sid]?.status === "done";
  const claims = allClaims(d);
  const read = shown(sid, RL.claims, claims.length);
  const out = beyond(d);
  const outShown = out.slice(0, shown(sid, RL.out, out.length));
  const fixed = (d.rewritten ?? []).slice(0, shown(sid, RL.fixed, d.rewritten?.length ?? 0));
  const parts: Part[] = KINDS.map((k) => ({
    key: k.k,
    label: k.label,
    value: claims.slice(0, read).filter((c) => c.kind.k === k.k).length,
    swatch: k.swatch,
  })).filter((p) => listOf(d, p.key as keyof GraphDeltaFile).length > 0);
  const ok = claims.filter((c) => c.kind.tone === "ok").length;
  const undone = (d.rewritten ?? []).filter((f) => f.undone).length;
  const headline = out.length
    ? `${ok} of ${claims.length} claims stay within the locked claims or the record; ${plural(out.length, "claim")} said more and ${
        (d.rewritten?.length ?? 0) > 0
          ? `${plural(d.rewritten?.length ?? 0, "paragraph")} were rewritten`
          : "were kept as found"
      }.`
    : `All ${claims.length} claims stay within the locked claims or the record: nothing says more than the graph.`;
  const list = more ? outShown : outShown.slice(0, 8);
  return (
    <StageAccent accent="indigo">
      <div className="flex min-w-0 flex-col gap-5">
        <Section
          icon="target"
          title="What the read-back found"
          tells="Every claim of the draft, matched to the claims you locked. A claim that is new, wider or drops a caveat is the one to look at."
          now={live && !done ? "The Reverse Verifier reads each sentence back against the frozen graph." : undefined}
        >
          <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
            <Takeaway ready={done || read >= claims.length}>{headline}</Takeaway>
            <TileRow>
              <StatTile
                ready
                label="Within the graph"
                value={ok}
                of={`of ${claims.length}`}
                tone="ok"
                hint="match a locked claim or a fact of the record"
              />
              <StatTile
                ready
                label="Said more"
                value={out.length}
                tone={out.length ? "look" : "ok"}
                hint="new, widened or missing a caveat"
              />
              <StatTile
                ready
                label="Paragraphs rewritten"
                value={d.rewritten?.length ?? 0}
                tone="none"
                hint={
                  undone
                    ? `${undone} rewrite undone: it broke what the paper kept`
                    : "each checked again after the rewrite"
                }
              />
            </TileRow>
            <div className="flex flex-col gap-2">
              <SubHead
                title="Every claim, by what it matched"
                tells="Each block is one claim; hover for its count."
                aside={`${read} of ${claims.length} read`}
              />
              <SegmentBar
                parts={parts}
                total={claims.length}
                label="Claims of the draft by what they matched"
                height="h-4"
              />
              <Legend parts={parts} total={claims.length} />
            </div>
          </div>
        </Section>

        <Section
          icon="alert"
          title="Claims that say more than the graph"
          tells="Click a place to read the sentence in the paper. Each was rewritten with its paragraph, or kept and listed for you."
          aside={out.length ? plural(out.length, "claim") : "None"}
        >
          {out.length ? (
            <>
              <ul className="divide-y">
                {list.map((c) => (
                  <ClaimRow key={`${c.kind.k}:${c.sentence_id}`} c={c} />
                ))}
              </ul>
              {outShown.length > 8 && (
                <div className="border-t px-4 py-2.5 sm:px-5">
                  <TailToggle
                    open={more}
                    onToggle={() => setMore((m) => !m)}
                    more={outShown.length - 8}
                    noun="claims"
                  />
                </div>
              )}
            </>
          ) : (
            <p className="px-4 py-4 text-muted-foreground text-sm sm:px-5">
              Every claim stays within the frozen graph.
            </p>
          )}
        </Section>

        {(d.rewritten?.length ?? 0) > 0 && (
          <Section
            icon="pen"
            title="Paragraphs rewritten"
            tells="Why each paragraph was rewritten, what is still open in it, and any rewrite that was undone."
            aside={plural(d.rewritten?.length ?? 0, "paragraph")}
          >
            <ul className="divide-y">
              {fixed.map((f) => (
                <li key={f.paragraph_id} className="flex flex-col gap-1.5 px-4 py-3 sm:px-5">
                  <span className="flex flex-wrap items-center gap-2">
                    <PlaceLink locator={f.paragraph_id} />
                    <StatusPill tone={f.undone ? "look" : f.left.length ? "look" : "ok"}>
                      {f.undone ? "Rewrite undone" : f.left.length ? "Partly fixed" : "Fixed"}
                    </StatusPill>
                  </span>
                  <ul className="flex list-disc flex-col gap-0.5 pl-5 text-[13px] leading-snug">
                    {f.problems.map((p) => (
                      <li key={p}>{fill(p)}</li>
                    ))}
                  </ul>
                  {f.left.length > 0 && (
                    <p className="text-[12.5px] text-amber-800 dark:text-amber-200">
                      Still open: {f.left.map(fill).join("; ")}
                    </p>
                  )}
                  {f.undone && <p className="text-[12.5px] text-muted-foreground">Undone because {f.undone}.</p>}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </StageAccent>
  );
}
