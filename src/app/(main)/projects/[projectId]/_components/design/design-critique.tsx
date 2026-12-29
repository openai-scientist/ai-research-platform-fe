"use client";

import { useState } from "react";

import { cn } from "cn";
import { ChevronDown, CircleCheck, CircleDashed, ScanSearch, ShieldCheck, Sparkles, Undo2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { CritiqueItem, Design, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { PulseDot } from "../run-studio/run-bits";
import { critiqueCounts, isRequired, isSettled, PROMISE_ITEM, pointText } from "./design-labels";
import { isReviewed, leftToDo } from "./design-sign";

const STATE_WORDS: Record<string, { label: string; dot: string; text: string }> = {
  blocking: { label: "Required: fix it", dot: "bg-rose-500", text: "text-rose-700 dark:text-rose-300" },
  promise: {
    label: "Required: put it back, or accept the change",
    dot: "bg-rose-500",
    text: "text-rose-700 dark:text-rose-300",
  },
  fix: {
    label: "Optional: fix it, or accept it as a limit",
    dot: "bg-rose-400",
    text: "text-rose-700 dark:text-rose-300",
  },
  limit: { label: "Optional: answer it", dot: "bg-amber-500", text: "text-amber-800 dark:text-amber-300" },
  done: { label: "Answered", dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400" },
};

/** The answers of an item in the colours of what they do: a limit in amber, a fix in green, the assistant in its
    own blue; the same colours as the item's state and the actors elsewhere on the screen. */
const TONE = {
  limit:
    "bg-amber-500/12 text-amber-900 hover:bg-amber-500/20 hover:text-amber-950 dark:text-amber-200 dark:hover:text-amber-100",
  fixed:
    "bg-emerald-500/12 text-emerald-900 hover:bg-emerald-500/20 hover:text-emerald-950 dark:text-emerald-200 dark:hover:text-emerald-100",
  ask: "bg-blue-500/10 text-blue-800 hover:bg-blue-500/18 hover:text-blue-900 dark:text-blue-200 dark:hover:text-blue-100",
  use: "bg-blue-600 text-white hover:bg-blue-700",
} as const;

const itemAnchor = (id: string) => `review-${id.replace(/[^\w-]/g, "-")}`;

function goTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** What still holds up the submission, each with the way to it. */
function Blockers({ design, items }: { design: Design; items: readonly CritiqueItem[] }) {
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {leftToDo(design).map((p) => {
        const item = items.find((i) => i.id === p.field);
        const to = item ? itemAnchor(item.id) : null;
        return (
          <li key={`${p.code}-${p.field}`} className="flex items-start gap-2">
            <CircleDashed className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
            <span className="min-w-0 flex-1">{pointText(p.message)}</span>
            {to && (
              <Button size="sm" variant="outline" className="shrink-0" onClick={() => goTo(to)}>
                Go to it
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ItemCard({
  item,
  editable,
  saving,
  index,
  onAnswer,
  draft,
  onAsk,
  onRestore,
  check,
}: {
  item: CritiqueItem;
  editable: boolean;
  saving: boolean;
  index: number;
  onAnswer: (resolution: "fixed" | "limit", reason: string | null) => void;
  draft?: { resolution: "limit" | "fixed"; text: string };
  onAsk?: () => void;
  /** Put back what the approved question asked. */
  onRestore?: () => void;
  /** The critic's check of a fix, on this version of the plan. */
  check?: { resolved: boolean; why: string };
}) {
  const still = useReducedMotion();
  const [reason, setReason] = useState("");
  const promise = item.id === PROMISE_ITEM;
  // the answer being written: a reason is asked for only once one is chosen, or when the plan waits for it
  const [writing, setWriting] = useState<"limit" | "fixed" | null>(promise ? "limit" : null);
  const open = item.resolution === null;
  const canFix = item.source === "critic";
  let stripe = item.verdict === "fix" ? "fix" : "limit";
  if (item.blocking) stripe = "blocking";
  if (promise) stripe = "promise";
  let placeholder = "Why you accept it as a limit (20+ characters)";
  if (promise) placeholder = "Why the study may answer the changed question (20+ characters)";
  if (writing === "fixed") placeholder = "What you changed to fix it";
  if (!open) stripe = "done";
  const save = () => {
    const text = reason.trim();
    if (writing === "limit" && text.length < 20) {
      toast.error("Say why in at least 20 characters.");
      return;
    }
    onAnswer(writing ?? "limit", text || null);
  };
  const ask = onAsk && (
    <Button variant="ghost" className={TONE.ask} onClick={onAsk}>
      <Sparkles data-icon="inline-start" />
      Ask the assistant
    </Button>
  );
  return (
    <motion.li
      id={itemAnchor(item.id)}
      initial={still ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 280, damping: 28, delay: still ? 0 : index * 0.04 }}
      className="flex scroll-mt-4 flex-col gap-2 py-4 first:pt-1"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={cn(
            "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 font-medium",
            item.source === "critic"
              ? "bg-orange-500/12 text-orange-800 dark:text-orange-300"
              : "bg-muted text-muted-foreground",
          )}
        >
          {item.source === "critic" && <ShieldCheck className="size-3" aria-hidden />}
          {item.source === "critic" ? "Critic" : "Checked by code"}
        </span>
        <span className="text-muted-foreground">{item.ref}</span>
        {open && (
          <span className={cn("ml-auto inline-flex items-center gap-1.5 font-medium", STATE_WORDS[stripe].text)}>
            <span className={cn("size-1.5 rounded-full", STATE_WORDS[stripe].dot)} />
            {STATE_WORDS[stripe].label}
          </span>
        )}
        {!open && (
          <span className="ml-auto inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
            <CircleCheck className="size-3.5" aria-hidden />
            {item.resolution === "limit" ? (promise ? "Change accepted" : "Accepted as a limit") : "Fixed"}
          </span>
        )}
      </div>
      <p className="text-sm leading-relaxed">{pointText(item.text)}</p>
      {item.reason && <p className="text-muted-foreground text-sm">“{item.reason}”</p>}
      {item.source === "critic" && item.resolution === "fixed" && <FixCheck check={check} />}
      {open && editable && onRestore && (
        <Button size="sm" className="w-fit self-end" disabled={saving} onClick={onRestore}>
          <Undo2 data-icon="inline-start" />
          Put it back in the plan
        </Button>
      )}
      {open && editable && draft && (
        <div className="flex flex-col gap-2 rounded-xl bg-blue-500/8 p-3 text-sm sm:flex-row sm:items-start">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="text-muted-foreground text-xs">
              The assistant drafts {draft.resolution === "limit" ? "a limit" : "a fix"}
            </span>
            <span className="block">{draft.text}</span>
          </span>
          <Button
            size="sm"
            className={TONE.use}
            onClick={() => {
              setReason(draft.text);
              setWriting(draft.resolution);
            }}
          >
            Use
          </Button>
        </div>
      )}
      {open && editable && writing && (
        <div className="flex flex-col gap-2">
          <Textarea
            aria-label="Why you accept it, or what you changed"
            placeholder={placeholder}
            rows={2}
            value={reason}
            autoFocus={!promise}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {ask}
            {!promise && (
              <Button variant="ghost" disabled={saving} onClick={() => setWriting(null)}>
                Cancel
              </Button>
            )}
            <Button disabled={saving} onClick={save}>
              {writing === "fixed" ? "Mark as fixed" : promise ? "Accept the change" : "Accept as a limit"}
            </Button>
          </div>
        </div>
      )}
      {open && editable && !writing && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {ask}
          {canFix && (
            <Button
              variant="ghost"
              className={TONE.fixed}
              disabled={saving}
              onClick={() => (item.blocking ? setWriting("fixed") : onAnswer("fixed", null))}
            >
              <CircleCheck data-icon="inline-start" />I fixed it
            </Button>
          )}
          {!item.blocking && (
            <Button variant="ghost" className={TONE.limit} disabled={saving} onClick={() => setWriting("limit")}>
              Accept as a limit
            </Button>
          )}
        </div>
      )}
      {open && item.blocking && !canFix && (
        <p className="text-muted-foreground text-xs">Change the design at its step: this item then passes by itself.</p>
      )}
    </motion.li>
  );
}

/** What this step says once the plan has left it: it no longer asks for anything here. */
const SENT: Partial<Record<Design["status"], { title: string; text: string }>> = {
  proposed: { title: "Submitted", text: "The plan is with the Project Manager, who approves it or sends it back." },
  approved: { title: "Approved", text: "The Project Manager approved the plan." },
  superseded: { title: "Replaced", text: "A later version of this plan took its place." },
  committed: {
    title: "Approved and locked",
    text: "This step is done. What is left is in Lock & hand off.",
  },
};

function criticLine(ran: boolean, independent: boolean | undefined, reading = false, failed = false): string {
  if (!ran && reading)
    return "The critic is reading the plan, usually for about a minute. This screen updates by itself.";
  if (!ran && failed)
    return "The last critique did not finish, so nothing was recorded. Run it again. If the AI service was busy, wait a few minutes first.";
  if (!ran)
    return "Not run on this version yet. It reads the plan alone, never the assistant's reasoning or your chat.";
  if (independent) return "Read by a different AI model than the assistant, so it does not check its own work.";
  return "No independent model on this server: the plan carries that limit.";
}

/** Step B6: an independent review of the plan, your answers to it, your commitment, and the gate to approval. */
/** Whether the critic, reading the plan as it is now, finds a fix holds. */
function FixCheck({ check }: { check?: { resolved: boolean; why: string } }) {
  if (!check)
    return (
      <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
        Waits for the critic to check the plan now addresses it.
      </p>
    );
  return (
    <p
      className={cn(
        "rounded-lg px-3 py-2 text-xs",
        check.resolved
          ? "bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
          : "bg-rose-500/10 text-rose-900 dark:text-rose-200",
      )}
    >
      <span className="font-medium">{check.resolved ? "The critic agrees it is fixed: " : "Not fixed yet: "}</span>
      {check.why}
    </p>
  );
}

/** The critic's own summing-up of its last reading. Its points are listed one by one under it. */
function criticVerdict(records: readonly StudyRecordItem[], designId: string): string | null {
  const tag = `[design ${designId}]`;
  const start = records.findLast(
    (r) =>
      r.kind === "turn.started" &&
      String(r.payload.text ?? "").startsWith(tag) &&
      String(r.payload.text ?? "").includes("\nProtocol:"),
  );
  if (!start) return null;
  const said = records.findLast((r) => r.kind === "message.done" && r.payload.turn_id === start.payload.turn_id);
  const text = typeof said?.payload.text === "string" ? said.payload.text.trim() : "";
  return text || null;
}

/** The independent critic: who it is, where its reading stands, and the button that asks for it. */
export function CriticCard({
  design,
  records,
  editable,
  critiquing,
  critiqueFailed = false,
  onCritique,
}: {
  design: Design;
  records: StudyRecordItem[];
  editable: boolean;
  critiquing: boolean;
  /** The last reading did not finish and nothing was recorded of it. */
  critiqueFailed?: boolean;
  onCritique: () => void;
}) {
  const critique = design.protocol?.critique;
  const ran = isReviewed(design);
  // a returned plan may be read once more, though the review of it still holds
  const mayRunAgain = ran && design.critique.runs === 0;
  const verdict = ran && !critiquing ? criticVerdict(records, design.id) : null;
  return (
    <section className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:flex-row sm:items-center">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-rose-500/12 font-semibold text-rose-700 text-xs dark:text-rose-300">
        {critiquing ? <PulseDot className="bg-rose-500" /> : "Cr"}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-medium">Independent critic</span>
        <span className="text-muted-foreground text-sm">
          {criticLine(ran, critique?.independent, critiquing, critiqueFailed)}
        </span>
        {verdict && <span className="mt-1 text-sm leading-relaxed">“{verdict}”</span>}
      </div>
      {ran && !mayRunAgain && !critiquing && (
        <span className="flex items-center gap-1.5 text-emerald-700 text-sm dark:text-emerald-300">
          <CircleCheck className="size-4" aria-hidden /> Done
        </span>
      )}
      {editable && (critiquing || !ran || mayRunAgain) && (
        <Button onClick={onCritique} disabled={critiquing} variant={ran ? "outline" : "default"}>
          {critiquing ? <Spinner data-icon="inline-start" /> : <ScanSearch data-icon="inline-start" />}
          {(critiquing && "Reading the plan…") || (mayRunAgain ? "Run it again" : "Run the critique")}
        </Button>
      )}
    </section>
  );
}

export function CritiqueStep({
  design,
  editable,
  saving,
  critiquing,
  onAnswer,
  onAsk,
  onRestore,
  onVerify,
  verifying,
}: {
  design: Design;
  editable: boolean;
  saving: boolean;
  critiquing: boolean;
  onAnswer: (itemId: string, resolution: "fixed" | "limit", reason: string | null) => void;
  /** Ask the assistant about one item: it explains it and drafts an answer the researcher uses or not. */
  onAsk?: (item: CritiqueItem) => void;
  /** Put back what the approved question asked; absent when no decision of the plan can. */
  onRestore?: () => void;
  /** Ask the critic to check the items marked fixed against the plan as it is now. */
  onVerify?: () => void;
  verifying?: boolean;
}) {
  const critique = design.protocol?.critique;
  const ran = isReviewed(design);
  // what holds up the submission first, then what is still open
  const rank = (i: CritiqueItem) => (isRequired(i) ? 0 : 2) + (isSettled(i) ? 1 : 0);
  const items = (critique?.items ?? []).filter((i) => i.verdict !== "pass").sort((a, b) => rank(a) - rank(b));
  const passed = (critique?.items ?? []).filter((i) => i.verdict === "pass");
  const counts = critiqueCounts(items);
  const unchecked = items.filter(
    (i) => i.source === "critic" && i.resolution === "fixed" && !design.fix_checks?.[i.id],
  ).length;
  const left = leftToDo(design);
  const unanswered = counts.optional - counts.optionalAnswered;
  const sent = SENT[design.status];
  const listed = editable && ran && left.length > 0;
  const earlier = !ran && items.some((i) => i.source === "critic");

  return (
    <div className="flex flex-col gap-6">
      {listed && (
        <section className="flex flex-col gap-3 rounded-xl bg-amber-500/[0.08] p-4 ring-1 ring-amber-500/30">
          <h3 className="font-medium">
            {left.length === 1
              ? "One thing left before you can submit"
              : `${left.length} things left before you can submit`}
          </h3>
          <Blockers design={design} items={items} />
        </section>
      )}

      {items.length > 0 && (
        <section className="flex flex-col gap-3">
          {earlier && (
            <p className="rounded-xl bg-amber-500/[0.08] px-4 py-3 text-sm ring-1 ring-amber-500/30">
              The plan changed after this review, so the critic's points below are about the earlier version.
              {editable && !critiquing && " Run the critique again to have this version read."}
            </p>
          )}
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-medium">{earlier ? "What the earlier review found" : "What the review found"}</h3>
            <span className="text-muted-foreground text-sm">
              {counts.required
                ? `${counts.requiredAnswered} of ${counts.required} required points answered`
                : "No point is required"}
              {counts.optional > 0 && ` · ${counts.optionalAnswered} of ${counts.optional} optional answered`}
            </span>
          </div>
          {counts.required > 0 && (
            <Progress
              value={(counts.requiredAnswered / counts.required) * 100}
              aria-label="Required critique points answered"
            />
          )}
          {editable && onVerify && unchecked > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-500/[0.08] px-4 py-3 text-sm ring-1 ring-amber-500/30">
              <span className="min-w-0 flex-1">
                {unchecked} fix{unchecked === 1 ? "" : "es"} wait for the critic: a fix counts once the critic, reading
                the plan as it is now, finds the plan addresses it. A check holds only for the plan exactly as the
                critic read it, so any change to the plan, however small, asks for a new one.
              </span>
              <Button size="sm" disabled={verifying} onClick={onVerify}>
                {verifying ? <Spinner data-icon="inline-start" /> : <ShieldCheck data-icon="inline-start" />}
                Ask the critic to check my fixes
              </Button>
            </div>
          )}
          <ul className="flex flex-col divide-y">
            {items.map((item, i) => (
              <ItemCard
                key={item.id}
                item={item}
                index={i}
                editable={editable}
                saving={saving}
                onAnswer={(resolution, reason) => onAnswer(item.id, resolution, reason)}
                draft={design.drafts?.[item.id]}
                onAsk={onAsk ? () => onAsk(item) : undefined}
                onRestore={item.id === PROMISE_ITEM ? onRestore : undefined}
                check={design.fix_checks?.[item.id]}
              />
            ))}
          </ul>
        </section>
      )}

      {passed.length > 0 && (
        <Collapsible className="group/passed text-sm">
          <CollapsibleTrigger className="flex w-fit cursor-pointer items-center gap-2 rounded-md font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <CircleCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
            {passed.length === 1 ? "1 check passes" : `${passed.length} checks pass`}
            <ChevronDown
              className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/passed:rotate-180"
              aria-hidden
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {passed.map((i) => (
                <li key={i.id} className="flex gap-2">
                  <CircleCheck
                    className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden
                  />
                  <span className="min-w-0">
                    <span className="text-muted-foreground">{i.ref}: </span>
                    {pointText(i.text)}
                  </span>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}

      {(sent || !listed) && (
        <section
          className={cn(
            "flex flex-col gap-3 rounded-xl p-4",
            left.length === 0 && !sent ? "bg-emerald-500/8" : "bg-muted/50",
          )}
        >
          <h3 className="font-medium">
            {sent?.title ?? (left.length === 0 ? "Nothing blocks submitting" : "Before you submit")}
          </h3>
          {sent || left.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {sent?.text ??
                `${unanswered > 0 ? `${unanswered} optional ${unanswered === 1 ? "point has" : "points have"} no answer. You can answer them above, or leave them: the Project Manager sees how many are open. ` : ""}What is left is to sign what the plan will conclude, and send it to the Project Manager.`}
            </p>
          ) : (
            <Blockers design={design} items={items} />
          )}
        </section>
      )}
    </div>
  );
}
