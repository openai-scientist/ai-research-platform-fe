"use client";
"use no memo";

/* ===== Live screens: the editor and the reviewers (S20), then the revision (S21) =====
   A handling editor screens the paper first: it sends it to the reviewers, sends it back to the step that made a fault,
   or holds it for you. Three reviewers (method, evidence, writing) read each part of the paper twice, independently;
   where the two readings disagree an adjudicator settles it, and a cross-section reader checks that numbers, claims and
   citations agree everywhere. Their issues go into one backlog, each routed: to the revision, to the authors, or to
   the experiment. The revision patches the sentences each issue names, checks every patch, and the paper goes back
   to the reviewers while a round is left and something moved. */

import { useState } from "react";

import { item, S, step } from "../engine";
import { cn } from "../lib";
import { human, issueText, PlaceLink, partName, severityTone, stateTone } from "./check-kit";
import { need, StageWorking, shown } from "./kit";
import { plural } from "./outline-data";
import { SERIF } from "./outline-kit";
import { file, fill, LIVE } from "./run";
import { StatusPill, TONE, type Tone } from "./stage-kit";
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
import type { BacklogIssue, DeskRound } from "./types";

export const REVIEW_SID = "S20";
export const REVISION_SID = "S21";
const VL = { parts: "rv.parts", issues: "rv.issues", fixed: "rs.issues" };

/* ---------- the editor ---------- */
function deskTone(outcome: string): Tone {
  if (outcome === "send") return "ok";
  if (outcome === "return") return "look";
  return "bad";
}
function deskWords(r: Pick<DeskRound, "outcome" | "target">) {
  if (r.outcome === "send") return "Sent to the reviewers";
  if (r.outcome === "return") return `Sent back to ${r.target ? human(r.target) : "an earlier step"}`;
  return "Held for you";
}
const RECOMMEND: Record<string, { words: string; tone: Tone }> = {
  accept: { words: "Accept", tone: "ok" },
  "minor-revision": { words: "Minor revision", tone: "ok" },
  "major-revision": { words: "Major revision", tone: "look" },
  "reject-and-rewrite": { words: "Reject and rewrite", tone: "bad" },
  reject: { words: "Reject", tone: "bad" },
  "not-reviewed": { words: "Not reviewed", tone: "none" },
};
const recommendation = (r: string) => RECOMMEND[r] ?? { words: human(r), tone: "none" as Tone };
const ROUTE: Record<string, string> = {
  revision: "the revision patches it",
  author: "for the authors to act on",
  experiment: "needs a new analysis or run",
};
const SEVERITIES = ["critical", "major", "minor"] as const;

export async function playReview() {
  if (!(await need(REVIEW_SID, "DeskLetter.json"))) return;
  const desk = file("DeskLetter.json")?.rounds ?? [];
  const last = desk[desk.length - 1];
  await step(REVIEW_SID, "e1", undefined, {
    text: last ? `${deskWords(last)}: ${last.summary}` : "The editor screened the paper.",
  });
  if (!(await need(REVIEW_SID, "Scorecard.json", "IssueBacklog.json"))) return;
  const card = file("Scorecard.json");
  const issues = file("IssueBacklog.json")?.issues ?? [];
  await step(
    REVIEW_SID,
    "e2",
    async () => {
      for (const [i, p] of (card?.parts ?? []).entries()) await item(VL.parts, i, { id: p.part, wait: 160 });
    },
    {
      text: card
        ? `${plural(card.parts.length, "part")} reviewed, each read twice: ${Object.entries(card.states)
            .map(([k, v]) => `${v} ${human(k.toLowerCase())}`)
            .join(", ")}.`
        : "Each part of the paper was read twice.",
    },
  );
  await step(REVIEW_SID, "e3", undefined, {
    text:
      card?.kappa != null
        ? `The two readings agree with κ = ${card.kappa.toFixed(2)}; ${Math.round((card.adjudicated_share ?? 0) * 100)}% of their scores needed an adjudicator.`
        : "Where the readings disagreed, an adjudicator settled it.",
  });
  await step(
    REVIEW_SID,
    "e4",
    async () => {
      for (const [i, x] of issues.entries()) await item(VL.issues, i, { id: x.comment_id, wait: 25 });
    },
    {
      text: `${plural(issues.length, "issue")} in the backlog; recommendation: ${recommendation(card?.recommendation ?? "").words.toLowerCase()}.`,
    },
  );
}
export function reviewSummary() {
  const card = file("Scorecard.json");
  const issues = file("IssueBacklog.json")?.issues ?? [];
  if (!card) return "The editor and the reviewers read the paper.";
  const open = issues.filter((i) => !i.settled).length;
  return `Round ${card.round}: ${recommendation(card.recommendation).words.toLowerCase()}; ${plural(open, "open issue")}.`;
}

/** The fix an issue suggests, from the reviewer or the check that raised it. */
const fixOf = (i: BacklogIssue) => (i.fix?.trim() ? i.fix : (i.suggestion ?? ""));

function IssueRow({ i }: { i: BacklogIssue }) {
  const text = issueText(i.problem?.trim() ? i.problem : i.issue);
  const quote = i.quote && i.quote !== "absent" ? fill(i.quote) : "";
  return (
    <li className="flex flex-col gap-1.5 px-4 py-3 sm:px-5">
      <span className="flex flex-wrap items-center gap-2">
        <StatusPill tone={i.settled ? "ok" : severityTone(i.severity)}>
          {i.settled ? "Settled" : human(i.severity)}
        </StatusPill>
        <PlaceLink locator={i.locator} />
        <span className="text-[12px] text-muted-foreground">
          {human(i.reviewer)} reviewer · {ROUTE[i.route] ?? human(i.route)}
        </span>
      </span>
      <p className="text-pretty text-[13.5px] leading-snug">{text}</p>
      {quote && (
        <blockquote className={cn(SERIF, "border-l-2 pl-3 text-[13.5px] text-muted-foreground italic leading-snug")}>
          {quote}
        </blockquote>
      )}
      {fixOf(i) && (
        <span className="text-[12.5px] leading-snug">
          <b className="font-medium">Suggested fix:</b> {fill(fixOf(i))}
        </span>
      )}
      {(i.notes ?? []).length > 0 && (
        <span className="text-[12px] text-muted-foreground">{(i.notes ?? []).join("; ")}</span>
      )}
    </li>
  );
}

export function ReviewLive({ live }: { live: boolean }) {
  const sid = REVIEW_SID;
  const desk = file("DeskLetter.json")?.rounds ?? [];
  const card = file("Scorecard.json");
  const all = file("IssueBacklog.json")?.issues ?? [];
  const [sev, setSev] = useState<string | null>(null);
  const [part, setPart] = useState<string | null>(null);
  const [openOnly, setOpenOnly] = useState(true);
  const [more, setMore] = useState(false);
  if (!desk.length && !LIVE.desk.length) return <StageWorking sid={sid} what="The editor screens the paper" />;
  const done = S.st[sid]?.status === "done";
  const issues = all.slice(0, shown(sid, VL.issues, all.length));
  const parts = (card?.parts ?? []).slice(0, shown(sid, VL.parts, card?.parts.length ?? 0));
  const picked = issues.filter(
    (i) =>
      (!openOnly || !i.settled) &&
      (!sev || i.severity === sev || (sev === "critical" && i.severity === "blocking")) &&
      (!part || i.block === part),
  );
  const list = more ? picked : picked.slice(0, 12);
  const open = all.filter((i) => !i.settled);
  const count = (s: string) =>
    open.filter((i) => i.severity === s || (s === "critical" && i.severity === "blocking")).length;
  const rec = recommendation(
    card?.recommendation ?? (desk.length && desk[desk.length - 1].outcome !== "send" ? "not-reviewed" : ""),
  );
  const states: Part[] = ["PASS", "REVISE", "CRITICAL_FAIL", "BLOCKED"].map((k) => ({
    key: k,
    label: human(k.toLowerCase()),
    value: card?.states[k] ?? 0,
    swatch: k === "PASS" ? "ok" : k === "REVISE" ? "look" : "bad",
  }));
  const routes = Object.keys(ROUTE).map((r) => ({ r, n: open.filter((i) => i.route === r).length }));
  const headline = card
    ? `The reviewers recommend: ${rec.words.toLowerCase()}. ${plural(open.length, "issue")} open: ${count("critical")} critical, ${count("major")} major, ${count("minor")} minor.`
    : desk.length
      ? `${deskWords(desk[desk.length - 1])}: ${desk[desk.length - 1].summary}`
      : (LIVE.desk[LIVE.desk.length - 1]?.summary ?? "");
  const checklist = Object.entries(card?.checklist ?? {}).filter(([k]) => /^C\d+$/.test(k));
  const failing = checklist.filter(([, v]) => v.answer === "no");
  return (
    <StageAccent accent="indigo">
      <div className="flex min-w-0 flex-col gap-5">
        <Section
          icon="target"
          title="What the editor and the reviewers found"
          tells="The editor's decision, the reviewers' recommendation, and how many issues are still open."
          now={live && !done ? "The reviewers read each part of the paper twice, independently." : undefined}
        >
          <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
            <Takeaway ready={Boolean(card) || desk.length > 0}>{headline}</Takeaway>
            <TileRow>
              <StatTile
                ready={Boolean(card)}
                label="Recommendation"
                value={rec.words}
                tone={rec.tone}
                hint={card ? `round ${card.round}` : undefined}
              />
              <StatTile
                ready
                label="Critical"
                value={count("critical")}
                tone={count("critical") ? "bad" : "ok"}
                hint="must be fixed before submission"
              />
              <StatTile
                ready
                label="Major"
                value={count("major")}
                tone={count("major") ? "look" : "ok"}
                hint="you decide each one at the sign-off"
              />
              <StatTile
                ready={Boolean(card)}
                label="Readings agree"
                value={card?.kappa != null ? `κ ${card.kappa.toFixed(2)}` : "—"}
                tone={card?.kappa != null && card.kappa >= 0.6 ? "ok" : "look"}
                hint="agreement of the two independent readings of each part"
              />
            </TileRow>
            {card && (
              <div className="flex flex-col gap-2">
                <SubHead title="Parts of the paper by verdict" aside={plural(card.parts.length, "part")} />
                <SegmentBar
                  parts={states}
                  total={card.parts.length}
                  label="Parts of the paper by verdict"
                  height="h-4"
                />
                <Legend parts={states} total={card.parts.length} />
              </div>
            )}
          </div>
        </Section>

        <Section
          icon="gavel"
          title="The editor's decision"
          tells="Before any reviewer reads it, the editor sends the paper on, sends it back to the step that made a fault, or holds it."
          aside={plural(desk.length || LIVE.desk.length, "round")}
        >
          <ol className="divide-y">
            {(desk.length
              ? desk
              : LIVE.desk.map((d) => ({ ...d, reasons: [] as DeskRound["reasons"] }) as DeskRound)
            ).map((r) => {
              const flagged = r.reasons.filter((x) => x.severity !== "ok");
              return (
                <li key={`${r.round}:${r.attempt ?? 0}`} className="flex flex-col gap-1.5 px-4 py-3 sm:px-5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11.5px] text-muted-foreground">Round {r.round}</span>
                    <StatusPill tone={deskTone(r.outcome)}>{deskWords(r)}</StatusPill>
                  </span>
                  <p className="text-pretty text-[13.5px] leading-snug">{r.summary}</p>
                  {r.reasons.length > 0 && (
                    <span className="text-[12.5px] text-muted-foreground">
                      {r.reasons.length - flagged.length} of {r.reasons.length}{" "}
                      {r.reasons.length === 1 ? "criterion" : "criteria"} met
                      {r.checklist ? ` · reporting checklist: ${r.checklist}` : ""}
                    </span>
                  )}
                  {flagged.map((x) => (
                    <span key={x.criterion + x.issue} className="flex items-start gap-2 text-[12.5px]">
                      <StatusPill tone={x.severity === "fatal" ? "bad" : "look"}>{human(x.severity)}</StatusPill>
                      <span className="min-w-0 text-pretty">
                        <b className="font-medium">{human(x.criterion)}:</b> {x.issue}
                      </span>
                    </span>
                  ))}
                </li>
              );
            })}
          </ol>
        </Section>

        {card && (
          <Section
            icon="users"
            title="Each part, as reviewed"
            tells="Pick a part to see only its issues. Its score is the reviewers' levels on the criteria of that part."
            aside={part ? "1 part picked" : "All parts"}
          >
            <ul className="grid gap-2 px-4 py-4 sm:grid-cols-2 sm:px-5 xl:grid-cols-3">
              {parts.map((p) => {
                const on = part === p.block;
                const n = open.filter((i) => i.block === p.block).length;
                return (
                  <li key={p.part}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => setPart(on ? null : p.block)}
                      title={Object.entries(p.levels)
                        .map(([k, v]) => `${human(k)}: ${v} of 4`)
                        .join(" · ")}
                      className={cn(
                        "flex w-full flex-col gap-1.5 rounded-lg px-3 py-2.5 text-left outline-none ring-1 ring-foreground/10 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
                        on && "bg-indigo-50 ring-indigo-500/60 dark:bg-indigo-950/40",
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <b className="truncate font-semibold text-[13.5px]">{partName(p.part)}</b>
                        <StatusPill tone={stateTone(p.state)}>{human(p.state.toLowerCase())}</StatusPill>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
                          <span
                            className={cn("block h-full rounded-full", TONE[stateTone(p.state)].dot)}
                            style={{ width: `${Math.max(2, Math.min(100, p.score))}%` }}
                          />
                        </span>
                        <span className="font-mono text-[11.5px] tabular-nums">{Math.round(p.score)}</span>
                      </span>
                      <span className="text-[12px] text-muted-foreground">
                        {human(p.reviewer)} reviewer · {plural(n, "open issue")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Section>
        )}

        {all.length > 0 && (
          <Section
            icon="list"
            title="The issue backlog"
            tells="Every issue with its place in the paper: click it to read the sentence. Each one goes to the revision, to the authors, or needs a new analysis."
            aside={`${plural(picked.length, "issue")} shown`}
          >
            <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2 sm:px-5">
              {SEVERITIES.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={sev === s}
                  onClick={() => setSev(sev === s ? null : s)}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] outline-none ring-1 ring-foreground/15 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                    sev === s && "bg-foreground text-background hover:bg-foreground/90",
                  )}
                >
                  {human(s)} <b className="tabular-nums">{count(s)}</b>
                </button>
              ))}
              <button
                type="button"
                aria-pressed={openOnly}
                onClick={() => setOpenOnly((o) => !o)}
                className={cn(
                  "inline-flex h-7 items-center rounded-full px-2.5 text-[12.5px] outline-none ring-1 ring-foreground/15 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                  openOnly && "bg-foreground text-background hover:bg-foreground/90",
                )}
              >
                Open only
              </button>
              <span className="ml-auto text-[12px] text-muted-foreground">
                {routes.map((x) => `${x.n} ${ROUTE[x.r]}`).join(" · ")}
              </span>
            </div>
            {picked.length ? (
              <>
                <ul className="divide-y border-t">
                  {list.map((i) => (
                    <IssueRow key={i.comment_id} i={i} />
                  ))}
                </ul>
                {picked.length > 12 && (
                  <div className="border-t px-4 py-2.5 sm:px-5">
                    <TailToggle
                      open={more}
                      onToggle={() => setMore((m) => !m)}
                      more={picked.length - 12}
                      noun="issues"
                    />
                  </div>
                )}
              </>
            ) : (
              <p className="border-t px-4 py-3 text-muted-foreground text-sm sm:px-5">No issue matches.</p>
            )}
          </Section>
        )}

        {failing.length > 0 && (
          <Section
            icon="fileCheck"
            title="Reporting checklist items not met"
            tells="What a reader of this kind of study expects the paper to report, as the reviewers and code checked it."
            aside={`${checklist.length - failing.length} of ${checklist.length} met`}
          >
            <ul className="divide-y">
              {failing.map(([k, v]) => (
                <li key={k} className="flex flex-col gap-1 px-4 py-2.5 sm:px-5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11.5px] text-muted-foreground">{k}</span>
                    <PlaceLink locator={v.locator} />
                    <span className="text-[12px] text-muted-foreground">checked by {v.by}</span>
                  </span>
                  <span className="text-pretty text-[13px] leading-snug">{fill(v.note)}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </StageAccent>
  );
}

/* ---------- the revision ---------- */
export async function playRevision() {
  if (!(await need(REVISION_SID, "ChangeLog.json"))) return;
  const log = file("ChangeLog.json")?.rounds ?? [];
  const last = log[log.length - 1];
  const issues = last?.issues ?? [];
  await step(
    REVISION_SID,
    "v1",
    async () => {
      for (const [i, x] of issues.entries()) await item(VL.fixed, i, { id: x.issue_id, wait: 140 });
    },
    {
      text: last
        ? `Round ${last.round}: ${plural(last.diff.length, "sentence")} patched for ${plural(issues.length, "issue")}.`
        : "The paper is revised for the reviewers.",
    },
  );
  await step(REVISION_SID, "v2", undefined, {
    text: `${issues.filter((x) => x.outcome === "fixed").length} fixed, ${issues.filter((x) => x.outcome !== "fixed").length} not fixed: a patch that says more than it may is refused.`,
  });
  await step(REVISION_SID, "v3", undefined, {
    text: last?.requested_analyses.length
      ? `${plural(last.requested_analyses.length, "issue")} needs an analysis the paper cannot add without a new run.`
      : "The change log and the response letter are written.",
  });
}
export function revisionSummary() {
  const log = file("ChangeLog.json")?.rounds ?? [];
  if (!log.length) return "The paper is revised for the reviewers.";
  const fixed = log.reduce((n, r) => n + r.issues.filter((x) => x.outcome === "fixed").length, 0);
  const all = log.reduce((n, r) => n + r.issues.length, 0);
  return `${plural(log.length, "round")}: ${fixed} of ${plural(all, "issue")} fixed.`;
}

const sentenceText = (sid: string) => {
  const paper = file("paper.json");
  const m = /^(.+)\.s(\d+)$/.exec(sid);
  if (!paper || !m) return "";
  const para = paper.sections.flatMap((s) => s.paragraphs).find((p) => p.paragraph_id === m[1]);
  return para?.sentences[Number(m[2]) - 1]?.text ?? "";
};

export function RevisionLive({ live }: { live: boolean }) {
  const sid = REVISION_SID;
  const log = file("ChangeLog.json")?.rounds ?? [];
  const [round, setRound] = useState<number | null>(null);
  const [more, setMore] = useState(false);
  if (!log.length) return <StageWorking sid={sid} what="Revising the paper for the reviewers' issues" />;
  const done = S.st[sid]?.status === "done";
  const r = log.find((x) => x.round === round) ?? log[log.length - 1];
  const isLast = r === log[log.length - 1];
  const issues = isLast ? r.issues.slice(0, shown(sid, VL.fixed, r.issues.length)) : r.issues;
  const fixed = log.reduce((n, x) => n + x.issues.filter((i) => i.outcome === "fixed").length, 0);
  const all = log.reduce((n, x) => n + x.issues.length, 0);
  const patched = log.reduce((n, x) => n + x.diff.length, 0);
  // Each round of revision lists what is still open, so a request no round could answer comes back
  // every round: it is one request, shown once.
  const requested = [
    ...new Map(log.flatMap((x) => x.requested_analyses).map((x) => [x.issue_id + x.analysis, x])).values(),
  ];
  const list = more ? issues : issues.slice(0, 12);
  return (
    <StageAccent accent="indigo">
      <div className="flex min-w-0 flex-col gap-5">
        <Section
          icon="target"
          title="What the revision changed"
          tells="Each round patches the sentences the reviewers' issues name; a patch that says more than the record allows is refused, and the issue stays open."
          now={
            live && !done
              ? "The copy editor patches each paragraph an issue names; a judge checks every patch."
              : undefined
          }
        >
          <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
            <Takeaway ready>
              {`${plural(log.length, "round")} of revision: ${fixed} of ${plural(all, "issue")} fixed, ${plural(patched, "sentence")} patched${
                requested.length ? `; ${plural(requested.length, "issue")} needs a new analysis` : ""
              }.`}
            </Takeaway>
            <TileRow>
              <StatTile
                ready
                label="Issues fixed"
                value={fixed}
                of={`of ${all}`}
                tone={fixed === all ? "ok" : "look"}
                hint="across every round"
              />
              <StatTile ready label="Sentences patched" value={patched} hint="each checked before it is kept" />
              <StatTile
                ready
                label="Need a new analysis"
                value={requested.length}
                tone={requested.length ? "look" : "ok"}
                hint="the paper cannot add these by rewording"
              />
            </TileRow>
          </div>
        </Section>

        <Section
          icon="pen"
          title="Round by round"
          tells="Pick a round. Each issue says whether it was fixed and why not; click a place to read the sentence as it stands now."
          aside={`Round ${r.round}`}
        >
          <div className="flex flex-wrap gap-2 px-4 pt-3 pb-2 sm:px-5">
            {log.map((x) => (
              <button
                key={x.round}
                type="button"
                aria-pressed={x === r}
                onClick={() => setRound(x.round)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] outline-none ring-1 ring-foreground/15 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                  x === r && "bg-foreground text-background hover:bg-foreground/90",
                )}
              >
                Round {x.round}
                <span className="tabular-nums opacity-80">
                  {x.issues.filter((i) => i.outcome === "fixed").length}/{x.issues.length}
                </span>
              </button>
            ))}
          </div>
          <ul className="divide-y border-t">
            {list.map((x) => (
              <li key={x.issue_id} className="flex flex-col gap-1.5 px-4 py-3 sm:px-5">
                <span className="flex flex-wrap items-center gap-2">
                  <StatusPill tone={x.outcome === "fixed" ? "ok" : "look"}>
                    {x.outcome === "fixed" ? "Fixed" : "Not fixed"}
                  </StatusPill>
                  <StatusPill tone={severityTone(x.severity)}>{human(x.severity)}</StatusPill>
                  <PlaceLink locator={x.locator} />
                </span>
                <p className="text-pretty text-[13.5px] leading-snug">{issueText(x.issue)}</p>
                {x.note && <span className="text-[12.5px] text-muted-foreground leading-snug">{fill(x.note)}</span>}
              </li>
            ))}
          </ul>
          {issues.length > 12 && (
            <div className="border-t px-4 py-2.5 sm:px-5">
              <TailToggle open={more} onToggle={() => setMore((m) => !m)} more={issues.length - 12} noun="issues" />
            </div>
          )}
          {r.diff.length > 0 && (
            <div className="flex flex-col gap-2 border-t px-4 py-3 sm:px-5">
              <SubHead
                title="Sentences patched this round"
                tells="What each patch changed in numbers, citations and strength; the sentence as it reads now."
              />
              <ul className="flex flex-col gap-2">
                {r.diff.map((d) => (
                  <li key={d.sentence_id} className="flex flex-col gap-1 rounded-lg bg-muted/40 px-3 py-2">
                    <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                      <PlaceLink locator={d.sentence_id} />
                      {d.strength[0] !== d.strength[1] && (
                        <span>
                          strength {d.strength[0]} → {d.strength[1]}
                        </span>
                      )}
                      {d.values_added.length + d.values_removed.length > 0 && (
                        <span>
                          numbers +{d.values_added.length} −{d.values_removed.length}
                        </span>
                      )}
                      {d.citations_added.length + d.citations_removed.length > 0 && (
                        <span>
                          citations +{d.citations_added.length} −{d.citations_removed.length}
                        </span>
                      )}
                    </span>
                    {sentenceText(d.sentence_id) && (
                      <p className={cn(SERIF, "text-pretty text-[14px] leading-relaxed")}>
                        {fill(sentenceText(d.sentence_id))}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>

        {requested.length > 0 && (
          <Section
            icon="flask"
            title="Analyses the reviewers asked for"
            tells="Rewording cannot answer these: each needs the experiment to run an analysis it did not plan. They stay open in the paper."
            aside={plural(requested.length, "analysis")}
          >
            <ul className="divide-y">
              {requested.map((x) => (
                <li key={x.issue_id + x.analysis} className="flex flex-col gap-0.5 px-4 py-2.5 sm:px-5">
                  <span className="font-mono text-[11.5px] text-muted-foreground">{x.issue_id}</span>
                  <span className="text-pretty text-[13.5px] leading-snug">{x.analysis}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </StageAccent>
  );
}
