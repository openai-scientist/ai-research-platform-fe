/** What the "New run" dialog says: the handoffs it offers and, in a sentence, what each hypothesis compares. */

import type { Direction, HandoffDraft } from "@/lib/api/services/fetch-design";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";
import type { ProjectDesign } from "@/lib/design-runs";

import { byAmount, type DraftForm, hypothesisLabel, initialForm, isComparative, readColumns } from "./new-design-draft";
import { columnWords } from "./new-design-picture";

/** One part of an accepted handoff, offered to be tested. */
export interface HandoffCard {
  id: string;
  linkId: string;
  /** The fingerprint of the part's draft; null when the link does not tell it. */
  sha: string | null;
  part: number;
  parts: number;
  runNumber: number | null;
  question: string | null;
  count: number | null;
  acceptedBy: string | null;
  acceptedAt: string | null;
  /** What the designs made from this part carry as their question key. */
  questionKey: string | null;
  /** The numbers of the Design runs that hold a design of it. */
  usedIn: number[];
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/**
 * A card for each part of each handoff, in the order given. Everything shown comes from the link; `drafts`,
 * read for one link, adds the parts the link does not list.
 */
export function handoffCards(
  links: readonly WorkspaceLinkRecord[],
  designs: readonly ProjectDesign[],
  drafts?: { linkId: string; shas: readonly string[] },
): HandoffCard[] {
  return links.flatMap((link) => {
    const handed = (link.items ?? []).filter((item) => item.kind === "question.handed");
    const parts = handed.map((item) => {
      const preview = (item as { preview?: Record<string, unknown> }).preview ?? {};
      return {
        sha: text(preview.document_sha256),
        question: text(preview.question_text),
        count: typeof preview.hypothesis_count === "number" ? preview.hypothesis_count : null,
        questionKey: `${item.object_id}:${item.version}`,
      };
    });
    const known = new Set(parts.map((p) => p.sha));
    const extra = drafts?.linkId === link.id ? drafts.shas.slice(parts.length).filter((sha) => !known.has(sha)) : [];
    for (const sha of extra) parts.push({ sha, question: null, count: null, questionKey: "" });
    if (!parts.length) parts.push({ sha: null, question: null, count: null, questionKey: "" });
    return parts.map((part, index) => {
      const used = designs.filter((d) => d.run && d.question.key === part.questionKey).map((d) => d.run?.number ?? 0);
      return {
        ...part,
        id: `${link.id}:${index}`,
        linkId: link.id,
        part: index,
        parts: parts.length,
        runNumber: link.source?.run_number ?? null,
        acceptedBy: link.response?.by ?? null,
        acceptedAt: link.response?.at ?? null,
        questionKey: part.questionKey || null,
        usedIn: [...new Set(used)].sort((a, b) => a - b),
      };
    });
  });
}

/** A piece of a sentence; `strong` marks a column or a value of the data. */
export type Piece = string | { strong: string };

export interface Comparison {
  /** The hypotheses that compare the same thing, in the order chosen. */
  ids: string[];
  /** "H1, H2", or empty when every chosen hypothesis compares the same. */
  label: string;
  pieces: Piece[];
  /** The columns it reads, to be moved between known and tested; empty when it names none. */
  columns: string[];
}

function listed(names: readonly string[]): Piece[] {
  return names.flatMap((name, i): Piece[] => {
    const piece = { strong: columnWords(name) };
    if (i === 0) return [piece];
    return [i === names.length - 1 ? " and " : ", ", piece];
  });
}

/** How the outcome is claimed to move with an amount. */
const WITH_MORE: Record<Direction, string> = {
  increase: " go up",
  decrease: " go down",
  no_difference: " stay about the same",
  differ: " change",
  none: " change",
};

/** What one hypothesis compares, as one plain sentence. */
export function sentence(draft: HandoffDraft, form: DraftForm, id: string): Piece[] {
  const h = form.hypotheses[id];
  const outcome: Piece = h.outcome ? { strong: columnWords(h.outcome) } : "the outcome";
  const columns = readColumns(draft, form, id);
  // the hypothesis claims there is nothing to find: asked the other way, it would read as its opposite
  const same = h.direction === "no_difference";
  if (columns.length) {
    const tested = columns.filter((c) => !h.baseline.includes(c));
    const known = columns.filter((c) => h.baseline.includes(c));
    if (!tested.length) return ["Nothing new is tested yet: choose what is added to predict ", outcome, "."];
    if (same && !known.length)
      return ["Does reading ", ...listed(tested), " predict ", outcome, " no better than a simple guess?"];
    if (same)
      return [
        "Does adding ",
        ...listed(tested),
        " to ",
        ...listed(known),
        " leave the prediction of ",
        outcome,
        " about as good?",
      ];
    if (!known.length)
      return ["Does reading ", ...listed(tested), " predict ", outcome, " better than a simple guess?"];
    return ["Does adding ", ...listed(tested), " predict ", outcome, " better than ", ...listed(known), " alone?"];
  }
  if (byAmount(draft, form, id)) {
    const [amount] = draft.hypotheses.find((x) => x.id === id)?.predictors ?? [];
    return [
      "Does ",
      outcome,
      WITH_MORE[h.direction],
      " with more ",
      amount ? { strong: columnWords(amount) } : "of the amount",
      "?",
    ];
  }
  if (h.questionType === "compare_groups") {
    if (!h.groupColumn || !h.groupA.trim() || !h.groupB.trim())
      return ["Does ", outcome, " differ between two groups?"];
    return [
      same ? "Is " : "Does ",
      outcome,
      same ? " about the same between rows where " : " differ between rows where ",
      { strong: columnWords(h.groupColumn) },
      " is ",
      { strong: h.groupA.trim() },
      " and rows where it is ",
      { strong: h.groupB.trim() },
      "?",
    ];
  }
  if (isComparative(h.questionType)) {
    const contrast = h.contrast.trim().replace(/[.?!]+$/, "");
    if (!contrast) return ["What is compared is not said yet."];
    return [`Compared: ${contrast}. It is judged by `, outcome, "."];
  }
  if (h.questionType === "describe") return ["How large is ", outcome, ", and how precisely can that be said?"];
  if (h.questionType === "cluster") return ["Are there stable groups in the data?"];
  const statement = draft.hypotheses
    .find((x) => x.id === id)
    ?.statement?.trim()
    .replace(/[.?!]+$/, "");
  if (statement) return ["Explored, not tested: ", { strong: statement }, "."];
  return ["Which relations in the data deserve a hypothesis?"];
}

/**
 * The sentences of the chosen hypotheses: one for those that compare the same, and one each for those that
 * differ. Those handed over as different stay apart, also while their columns are being moved.
 */
export function comparisons(draft: HandoffDraft, form: DraftForm, chosen: readonly string[]): Comparison[] {
  const handed = initialForm(draft);
  const groups = new Map<string, Comparison>();
  for (const id of chosen) {
    const pieces = sentence(draft, form, id);
    const key = JSON.stringify([sentence(draft, handed, id), pieces]);
    const group = groups.get(key);
    if (group) group.ids.push(id);
    else groups.set(key, { ids: [id], label: "", pieces, columns: readColumns(draft, form, id) });
  }
  const all = [...groups.values()];
  if (all.length > 1)
    for (const group of all) group.label = group.ids.map((id) => hypothesisLabel(draft, id)).join(", ");
  return all;
}

/** The line about the rows kept aside, unopened or already read; null when the data keeps none. */
export function sealedLine(draft: HandoffDraft): string | null {
  const sealed = draft.fields.data?.sealed;
  if (!sealed || sealed.rows <= 0) return null;
  if (sealed.opened) {
    const kept =
      sealed.rows === 1 ? "The row kept aside was" : `The ${sealed.rows.toLocaleString("en-US")} rows kept aside were`;
    return `${kept} already opened by an earlier run, so this design can give a lead, not a confirmed result.`;
  }
  const rows = sealed.rows === 1 ? "1 row is" : `${sealed.rows.toLocaleString("en-US")} rows are`;
  return `${rows} kept unopened and ${sealed.rows === 1 ? "is" : "are"} used once, at the end, to confirm the result.`;
}
