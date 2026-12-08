"use client";
"use no memo";

/* ===== Live screens: the final check before you sign (S22), and the package exported (S23) =====
   The final check reads the paper once more: every printed value traced to the package, every citation to a verified
   source, every sentence against its premises, every hypothesis verdict as code reached it, and the reporting gates of
   the journal. It never decides readiness alone: the paper is "ready" only when every gate passed, nothing blocks and
   you signed; otherwise it is a draft that lists its open items. You sign at the end, deciding each open major issue.
   The export runs the gates once more with your signature and writes the package. */

import { useState } from "react";

import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { documentComponents } from "../../../artifact-document";
import { emit, S, step } from "../engine";
import { cn, Icon } from "../lib";
import { DownloadButton, gateTone, human, issueText, PlaceLink, severityTone } from "./check-kit";
import { need, StageWorking } from "./kit";
import { gateName, plural } from "./outline-data";
import { file, fill, isSignStop, LIVE } from "./run";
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
import type { BacklogIssue } from "./types";

export const SIGNOFF_SID = "S22";
export const EXPORT_SID = "S23";

const OWNER: Record<string, string> = { author: "the authors", system: "the system", researcher: "you" };
const verdictTone = (v: string): Tone =>
  v === "supported" ? "ok" : v === "inconclusive" ? "look" : v === "not supported" || v === "refuted" ? "bad" : "none";

export async function playSignoff() {
  if (!(await need(SIGNOFF_SID, "verification.json"))) return;
  const v = file("verification.json");
  if (!v) return;
  const passed = v.gates.filter((g) => g.status === "passed").length;
  await step(SIGNOFF_SID, "g1", undefined, {
    text: `${plural(v.values.length, "printed value")} traced to the package; ${plural(v.citations.length, "citation")} verified at their source.`,
  });
  await step(SIGNOFF_SID, "g2", undefined, {
    text: `${v.counts.entailed} of ${plural(v.counts.sentences, "sentence")} checked against their premises; ${v.counts.code} printed by code.`,
  });
  await step(SIGNOFF_SID, "g3", undefined, {
    text: `${passed} of ${plural(v.gates.length, "check")} passed; the paper is a ${v.status === "ready" ? "ready manuscript" : "draft"} with ${plural(v.reasons.length, "open item")}.`,
  });
}
export function signoffSummary() {
  const v = file("verification.json");
  if (!v) return "The paper is checked once more for your signature.";
  return `${v.status === "ready" ? "Ready" : "Draft"}: ${plural(v.reasons.length, "open item")}; ${plural(v.values.length, "value")} and ${plural(v.citations.length, "citation")} traced.`;
}
export async function playExport() {
  if (!(await need(EXPORT_SID, "ApprovalLedger.json"))) return;
  const a = file("ApprovalLedger.json");
  await step(EXPORT_SID, "x1", undefined, {
    text: LIVE.exported
      ? `Exported as ${LIVE.exported.status}${LIVE.exported.open_items ? ` with ${plural(LIVE.exported.open_items, "open item")}` : ""}.`
      : "The package is exported.",
  });
  await step(EXPORT_SID, "x2", undefined, {
    text: a
      ? `${plural(a.decisions.length, "decision")} and ${plural(a.gates.length, "gate")} recorded, each with who took it.`
      : "The approvals are recorded.",
  });
}
export function exportSummary() {
  const e = LIVE.exported;
  if (!e) return "The package is exported.";
  return `Exported as ${e.status}${e.open_items ? ` with ${plural(e.open_items, "open item")}` : ""}; ${e.signed ? "signed" : "not signed"}.`;
}

/** The waiting signature, as a call to answer it: the stop sheet opens on a click. */
function SignWaiting() {
  if (!isSignStop(LIVE.stop)) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 ring-1 ring-amber-500/50 dark:bg-amber-950/30">
      <Icon n="pen" className="size-5 text-amber-700 dark:text-amber-300" />
      <span className="min-w-0 flex-1 text-sm">
        <b className="font-semibold">Waiting for your signature.</b> Read the checks below, then decide each open major
        issue and sign. The paper is never submitted for you.
      </span>
      <Button
        type="button"
        size="sm"
        onClick={() => {
          S.sheetMin = false;
          emit();
        }}
      >
        <Icon n="pen" />
        Review and sign
      </Button>
    </div>
  );
}

export function SignoffLive({ live }: { live: boolean }) {
  const sid = SIGNOFF_SID;
  const v = file("verification.json");
  const [moreValues, setMoreValues] = useState(false);
  if (!v) return <StageWorking sid={sid} what="Checking the paper once more for your signature" />;
  const done = S.st[sid]?.status === "done";
  const gates: Part[] = (["passed", "partial", "failed"] as const).map((k) => ({
    key: k,
    label: k === "partial" ? "Partly checked" : human(k),
    value: v.gates.filter((g) => g.status === k).length,
    swatch: k === "passed" ? "ok" : k === "partial" ? "look" : "bad",
  }));
  const passed = v.gates.filter((g) => g.status === "passed").length;
  const toComplete = v.problems
    .filter((p) => p.startsWith("to complete:"))
    .map((p) => p.replace(/^to complete:\s*/, ""));
  const values = moreValues ? v.values : v.values.slice(0, 10);
  const headline =
    v.status === "ready"
      ? "Every check passed and nothing blocks: the paper is ready once you sign."
      : `A draft, not yet ready: ${plural(v.reasons.length, "open item")} — ${Object.entries(
          v.reasons.reduce<Record<string, number>>((m, r) => ({ ...m, [r.owner]: (m[r.owner] ?? 0) + 1 }), {}),
        )
          .map(([o, n]) => `${n} for ${OWNER[o] ?? o}`)
          .join(", ")}. Every printed number and citation traces to its source.`;
  return (
    <StageAccent accent="indigo">
      <div className="flex min-w-0 flex-col gap-5">
        <SignWaiting />
        <Section
          icon="shield"
          title="The final check"
          tells="Every number, citation, sentence and verdict of the paper, checked once more. “Ready” needs every check passed and your signature."
          now={live && !done ? "The verifier reads each sentence against its premises, in batches." : undefined}
        >
          <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
            <Takeaway ready>{headline}</Takeaway>
            <TileRow>
              <StatTile
                ready
                label="Status"
                value={v.status === "ready" ? "Ready" : "Draft"}
                tone={v.status === "ready" ? "ok" : "look"}
                hint={plural(v.reasons.length, "open item")}
              />
              <StatTile
                ready
                label="Values traced"
                value={v.values.length}
                tone="ok"
                hint="each printed number traced to the package"
              />
              <StatTile
                ready
                label="Citations verified"
                value={v.citations.length}
                tone={v.not_cited.length ? "look" : "ok"}
                hint={
                  v.not_cited.length
                    ? `${v.not_cited.length} references could not be verified: never cited`
                    : "each resolved at its source"
                }
              />
              <StatTile
                ready
                label="Sentences checked"
                value={v.counts.entailed}
                of={`of ${v.counts.sentences}`}
                tone="ok"
                hint={`${v.counts.code} more printed by code`}
              />
            </TileRow>
            <div className="flex flex-col gap-2">
              <SubHead title="The checks" aside={`${passed} of ${v.gates.length} passed`} />
              <SegmentBar parts={gates} total={v.gates.length} label="Final checks by state" height="h-4" />
              <Legend parts={gates} total={v.gates.length} />
            </div>
            <div className="flex flex-wrap gap-2">
              <DownloadButton name="paper.pdf" label="Paper (PDF)" variant="default" />
              <DownloadButton name="paper.md" label="Paper (Markdown)" />
            </div>
          </div>
        </Section>

        <Section
          icon="list"
          title="What is still open"
          tells="Each item says who acts on it. The run fixes what is the system's; the authors' items are theirs to complete."
          aside={plural(v.reasons.length, "item")}
        >
          <ul className="divide-y">
            {v.gates
              .filter((g) => g.status !== "passed")
              .map((g) => (
                <li key={g.gate} className="flex flex-col gap-1 px-4 py-2.5 sm:px-5">
                  <span className="flex flex-wrap items-center gap-2">
                    <StatusPill tone={gateTone(g.status)}>
                      {g.status === "partial" ? "Partly checked" : human(g.status)}
                    </StatusPill>
                    <b className="font-medium text-[13.5px]">{g.title}</b>
                    <span className="text-[12px] text-muted-foreground">for {OWNER[g.owner] ?? g.owner}</span>
                  </span>
                  {g.note && (
                    <span className="text-pretty text-[12.5px] text-muted-foreground leading-snug">{g.note}</span>
                  )}
                </li>
              ))}
          </ul>
          {toComplete.length > 0 && (
            <div className="flex flex-col gap-1.5 border-t px-4 py-3 sm:px-5">
              <SubHead
                title="For the authors to complete"
                tells="Declarations and reporting items only the authors can fill in; the paper marks each place."
                aside={plural(toComplete.length, "item")}
              />
              <ul className="flex flex-wrap gap-1.5">
                {toComplete.map((t) => (
                  <li key={t} className="rounded-md bg-muted px-2 py-1 text-[12.5px]">
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>

        {v.verdicts.length > 0 && (
          <Section
            icon="gavel"
            title="Hypothesis verdicts in the paper"
            tells="Each verdict as code reached it from the protocol's decision rule; the paper prints it as it is."
            aside={plural(v.verdicts.length, "hypothesis")}
          >
            <ul className="divide-y">
              {v.verdicts.map((x) => (
                <li key={x.hypothesis_id} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[4rem_minmax(0,1fr)] sm:px-5">
                  <span className="flex items-center gap-2 sm:flex-col sm:items-start">
                    <b className="font-mono text-[13px]">{x.hypothesis_id}</b>
                    <span className="text-[11.5px] text-muted-foreground">{x.priority}</span>
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <StatusPill tone={verdictTone(x.verdict)}>{human(x.verdict)}</StatusPill>
                    </span>
                    <span className="text-pretty text-[13.5px] leading-snug">{fill(x.statement)}</span>
                    <span className="text-pretty text-[12.5px] text-muted-foreground leading-snug">
                      {fill(x.reason)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section
          icon="hash"
          title="Every printed value, traced"
          tells="Each number as the paper prints it, the record it comes from, and where it stands. Click a place to read it."
          aside={plural(v.values.length, "value")}
        >
          <ul className="divide-y">
            {values.map((x) => (
              <li
                key={`${x.key}:${x.where}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 sm:px-5"
              >
                <span className="min-w-0">
                  <b className="font-semibold text-[13.5px] tabular-nums">{x.printed}</b>
                  <span className="ml-2 font-mono text-[11.5px] text-muted-foreground">{x.key}</span>
                </span>
                <PlaceLink locator={x.where} />
              </li>
            ))}
          </ul>
          {v.values.length > 10 && (
            <div className="border-t px-4 py-2.5 sm:px-5">
              <TailToggle
                open={moreValues}
                onToggle={() => setMoreValues((m) => !m)}
                more={v.values.length - 10}
                noun="values"
              />
            </div>
          )}
        </Section>

        <Section
          icon="book"
          title="References"
          tells="Every reference the paper cites was resolved at its source; one that could not be verified is never cited."
          aside={`${v.citations.length} cited · ${v.not_cited.length} not cited`}
        >
          <ul className="divide-y">
            {v.citations.map((c) => (
              <li key={c.key} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2 sm:px-5">
                <StatusPill tone="ok">Verified</StatusPill>
                <span className="min-w-[12rem] flex-1 text-[13.5px] [overflow-wrap:anywhere]">{c.title}</span>
                {c.doi && (
                  <a
                    href={`https://doi.org/${c.doi}`}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 font-mono text-[11.5px] text-sky-700 [overflow-wrap:anywhere] hover:underline dark:text-sky-300"
                  >
                    {c.doi}
                  </a>
                )}
              </li>
            ))}
            {v.not_cited.map((c) => (
              <li key={c.citation} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2 sm:px-5">
                <StatusPill tone="none">Not cited</StatusPill>
                <span className="min-w-[12rem] flex-1 text-[13.5px] text-muted-foreground [overflow-wrap:anywhere]">
                  {c.citation}
                </span>
                <span className="text-[11.5px] text-muted-foreground">{c.reason}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </StageAccent>
  );
}

/* ---------- the export ---------- */
function Doc({ source }: { source: string }) {
  return (
    <div className="max-h-[28rem] overflow-y-auto px-4 py-3 text-[13.5px] sm:px-5 [&_table]:text-[12.5px]">
      <Markdown skipHtml remarkPlugins={[remarkGfm]} components={documentComponents}>
        {source}
      </Markdown>
    </div>
  );
}

export function ExportLive({ live }: { live: boolean }) {
  const sid = EXPORT_SID;
  const a = file("ApprovalLedger.json");
  const v = file("verification.json");
  const [tab, setTab] = useState<"open" | "disclosure">("open");
  if (!a && !LIVE.exported)
    return <StageWorking sid={sid} what="Running the checks once more with your signature, and writing the package" />;
  const done = S.st[sid]?.status === "done";
  const e = LIVE.exported;
  const ready = (e?.status ?? a?.status ?? v?.status) === "ready";
  const openItems = e?.open_items ?? v?.reasons.length ?? 0;
  const signed = e?.signed ?? Boolean(a?.signature);
  const byWho = Object.entries(
    (a?.decisions ?? []).reduce<Record<string, number>>((m, d) => ({ ...m, [d.by]: (m[d.by] ?? 0) + 1 }), {}),
  );
  const whoParts: Part[] = byWho.map(([k, n]) => ({
    key: k,
    label: k === "researcher" ? "You" : k === "policy" ? "Light-mode policy" : k === "agent" ? "The agents" : human(k),
    value: n,
    swatch: k === "researcher" ? "ok" : k === "policy" ? "lookSoft" : "none",
  }));
  return (
    <StageAccent accent="indigo">
      <div className="flex min-w-0 flex-col gap-5">
        <Section
          icon="package"
          title="The package"
          tells="What the writing stage hands over: the paper, its PDF, the open issues, the AI-use statement and the record of who decided what."
          now={live && !done ? "The checks run once more with your signature; the package is written." : undefined}
        >
          <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
            <div
              className={cn(
                "flex flex-wrap items-center gap-4 rounded-xl px-4 py-4 ring-1",
                ready
                  ? "bg-emerald-50 ring-emerald-500/40 dark:bg-emerald-950/30"
                  : "bg-amber-50 ring-amber-500/40 dark:bg-amber-950/30",
              )}
            >
              <Icon
                n={ready ? "circleCheck" : "file"}
                className={cn("size-8", ready ? "text-emerald-600" : "text-amber-600")}
              />
              <span className="min-w-0 flex-1">
                <b className="block font-semibold text-lg">
                  {ready ? "Ready for submission" : `Draft · ${plural(openItems, "open item")}`}
                </b>
                <span className="text-muted-foreground text-sm">
                  {signed ? "Signed by you" : "Not signed"} ·{" "}
                  {(e?.pdf ?? Boolean(LIVE.downloads["paper.pdf"])) ? "PDF built" : "No PDF"} ·{" "}
                  {ready ? "every check passed" : "a draft until every open item is closed"}. It is never submitted for
                  you.
                </span>
              </span>
              <DownloadButton name="SubmissionPackage.zip" label="Download the package" variant="default" />
            </div>
            <div className="flex flex-wrap gap-2">
              <DownloadButton name="paper.pdf" label="Paper (PDF)" />
              <DownloadButton name="paper.md" label="Paper (Markdown)" />
              <DownloadButton name="OpenIssues.md" label="Open issues" />
              <DownloadButton name="DisclosureDraft.md" label="AI-use statement" />
              <DownloadButton name="ResponseLetter.md" label="Response to reviewers" />
            </div>
          </div>
        </Section>

        {(file("OpenIssues.md") || file("DisclosureDraft.md")) && (
          <Section
            icon="file"
            title="Read before you submit"
            tells="The open issues the paper still lists, and the AI-use statement to complete."
          >
            <div className="flex gap-2 border-b px-4 py-2 sm:px-5">
              {(["open", "disclosure"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={tab === k}
                  onClick={() => setTab(k)}
                  className={cn(
                    "inline-flex h-7 items-center rounded-full px-2.5 text-[12.5px] outline-none ring-1 ring-foreground/15 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                    tab === k && "bg-foreground text-background hover:bg-foreground/90",
                  )}
                >
                  {k === "open" ? "Open issues" : "AI-use statement"}
                </button>
              ))}
            </div>
            <Doc source={(tab === "open" ? file("OpenIssues.md") : file("DisclosureDraft.md")) ?? ""} />
          </Section>
        )}

        {a && (
          <Section
            icon="users"
            title="Who decided what"
            tells="Every decision of the writing stage, with who took it: you, the light-mode policy on a rule that passed, or the agents within their limits."
            aside={plural(a.decisions.length, "decision")}
          >
            <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
              <SegmentBar parts={whoParts} total={a.decisions.length} label="Decisions by who took them" height="h-3" />
              <Legend parts={whoParts} total={a.decisions.length} />
              <SubHead title="The gates" tells="Each checkpoint and gate, in order, with how it was passed." />
              <ol className="flex flex-wrap gap-1.5">
                {a.gates.map((g, i) => (
                  <li
                    key={`${g.gate}:${i}`}
                    title={`${g.gate}: ${g.action} by ${g.by}${g.at ? ` at ${g.at}` : ""}`}
                    className={cn(
                      "rounded-md px-2 py-1 text-[12px] ring-1",
                      g.by === "policy" || g.action === "comment"
                        ? "bg-muted ring-foreground/10"
                        : "bg-emerald-50 ring-emerald-500/30 dark:bg-emerald-950/30",
                    )}
                  >
                    {gateName(g.gate)} ·{" "}
                    {g.action === "comment"
                      ? "your comment"
                      : g.by === "policy"
                        ? "policy"
                        : g.actor === "user" || g.by === "researcher" || /^[0-9a-f-]{36}$/.test(g.by)
                          ? "you"
                          : g.by}
                  </li>
                ))}
              </ol>
              <span className="text-[12px] text-muted-foreground">
                {a.mode} mode · models:{" "}
                {Object.entries(a.models)
                  .map(([k, m]) => `${k} ${m}`)
                  .join(", ")}
                {a.erp ? ` · from ${a.erp.erp_id} v${a.erp.version}` : ""}
              </span>
            </div>
          </Section>
        )}
      </div>
    </StageAccent>
  );
}

/* ---------- the signature: decide each open major issue, then sign or send back ---------- */
const CHOICES: Record<string, string[]> = {
  correctness: ["accept", "open", "contest"],
  scientific: ["accept", "open", "contest", "override"],
  other: ["accept", "open", "dismiss"],
};
const CHOICE_WORDS: Record<string, string> = {
  accept: "Accept: revise it",
  open: "Leave it open",
  contest: "Contest it",
  override: "Override it",
  dismiss: "Dismiss it",
};
export interface IssueDecision {
  decision: string;
  reason?: string;
  evidence_ref?: string;
  support_span?: string;
}
/** The open critical and major issues you must decide before you sign. */
export function issuesToDecide(): BacklogIssue[] {
  return (file("IssueBacklog.json")?.issues ?? []).filter(
    (i) => !i.settled && ["critical", "blocking", "major"].includes(i.severity),
  );
}
/** Why a decision cannot stand, as the run would refuse it; null when it can. */
export function decisionProblem(i: BacklogIssue, d: IssueDecision | undefined) {
  if (!d?.decision) return "not decided";
  if ((d.decision === "dismiss" || d.decision === "override") && !d.reason?.trim())
    return `${d.decision} needs a reason`;
  if (
    d.decision === "contest" &&
    i.decision_class === "scientific" &&
    !(d.reason?.trim() && d.evidence_ref?.trim() && d.support_span?.trim())
  )
    return "contesting a scientific issue needs a reason, an evidence ref and its words";
  return null;
}

export function SignDecisions({
  value,
  onChange,
}: {
  value: Record<string, IssueDecision>;
  onChange(next: Record<string, IssueDecision>): void;
}) {
  const list = issuesToDecide();
  const v = file("verification.json");
  const [more, setMore] = useState(false);
  const set = (id: string, d: Partial<IssueDecision>) =>
    onChange({ ...value, [id]: { ...value[id], ...d } as IssueDecision });
  const undecided = list.filter((i) => !value[i.comment_id]?.decision);
  const shownList = more ? list : list.slice(0, 8);
  return (
    <div className="flex flex-col gap-3">
      {v && (
        <p className="rounded-xl bg-muted px-3 py-2.5 text-sm">
          The final check: <b className="font-semibold">{v.status === "ready" ? "ready" : "a draft"}</b>,{" "}
          {plural(v.reasons.length, "open item")}; {plural(v.values.length, "value")} and{" "}
          {plural(v.citations.length, "citation")} traced. Signing makes it submission-ready only when nothing else is
          open.
        </p>
      )}
      {list.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium text-xs">
              Decide each open major issue ({list.length - undecided.length} of {list.length} decided)
            </p>
            {undecided.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  onChange({
                    ...value,
                    ...Object.fromEntries(undecided.map((i) => [i.comment_id, { decision: "open" }])),
                  })
                }
              >
                Leave the {undecided.length} undecided open
              </Button>
            )}
          </div>
          <ul className="flex flex-col gap-2">
            {shownList.map((i) => {
              const d = value[i.comment_id];
              const choices = CHOICES[i.decision_class ?? "other"] ?? CHOICES.other;
              return (
                <li key={i.comment_id} className="flex flex-col gap-1.5 rounded-xl border px-3 py-2.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <StatusPill tone={severityTone(i.severity)}>{human(i.severity)}</StatusPill>
                    <PlaceLink locator={i.locator} />
                    <span className="text-[11.5px] text-muted-foreground">{human(i.decision_class ?? "other")}</span>
                  </span>
                  <span className="text-pretty text-[13px] leading-snug">
                    {issueText(i.problem?.trim() ? i.problem : i.issue)}
                  </span>
                  <fieldset className="flex flex-wrap gap-1.5" aria-label={`Decision on ${i.comment_id}`}>
                    {choices.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={d?.decision === c}
                        onClick={() => set(i.comment_id, { decision: c })}
                        className={cn(
                          "inline-flex h-7 items-center rounded-full px-2.5 text-[12px] outline-none ring-1 ring-foreground/15 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                          d?.decision === c && "bg-foreground text-background hover:bg-foreground/90",
                        )}
                      >
                        {CHOICE_WORDS[c] ?? human(c)}
                      </button>
                    ))}
                  </fieldset>
                  {d?.decision && ["dismiss", "override", "contest"].includes(d.decision) && (
                    <Input
                      value={d.reason ?? ""}
                      onChange={(e) => set(i.comment_id, { reason: e.target.value })}
                      placeholder="Your reason"
                      aria-label="Your reason"
                    />
                  )}
                  {d?.decision === "contest" && i.decision_class === "scientific" && (
                    <span className="grid gap-1.5 sm:grid-cols-2">
                      <Input
                        value={d.evidence_ref ?? ""}
                        onChange={(e) => set(i.comment_id, { evidence_ref: e.target.value })}
                        placeholder="Evidence ref (a ledger key or source)"
                        aria-label="Evidence ref"
                      />
                      <Input
                        value={d.support_span ?? ""}
                        onChange={(e) => set(i.comment_id, { support_span: e.target.value })}
                        placeholder="Its words that answer the issue"
                        aria-label="Supporting words"
                      />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {list.length > 8 && (
            <TailToggle open={more} onToggle={() => setMore((m) => !m)} more={list.length - 8} noun="issues" />
          )}
        </div>
      )}
    </div>
  );
}
