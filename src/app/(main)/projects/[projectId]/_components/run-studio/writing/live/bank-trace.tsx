"use client";

/* ===== A sentence's Writing Bank trace, beside the sentence (logos spec 11, WB-702, WB-703) =====
   The step the sentence does, the rules and overclaims it was written under with their review state, and the level
   its claims may take. Each entry opens in the Writing Bank's own card, read only. A sentence code wrote rests on
   the record and carries no trace. */

import { useState } from "react";

import { CardDialog, type OpenCard } from "@/app/(main)/admin/writing-bank/_components/card-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { WritingBankScopeProvider } from "@/hooks/use-writing-bank-query";

import { file } from "./run";
import type { BankTraceEntry, BankTraceSentence } from "./types";

/** The trace of one sentence, by its id (`<paragraph id>.s<n>`), once the paper's trace is in. */
export function traceOf(sentenceId: string): BankTraceSentence | undefined {
  return file("BankTrace.json")?.sentences.find((s) => s.sentence === sentenceId);
}

function state(e: BankTraceEntry) {
  if (e.status === "approved") return "approved";
  if (e.use === "suggestion") return "suggestion";
  return e.status ?? "draft";
}

function EntryRow({
  collection,
  entry,
  onOpen,
}: {
  readonly collection: string;
  readonly entry: BankTraceEntry;
  readonly onOpen: (card: OpenCard) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => onOpen({ collection, id: entry.id, title: entry.id, usedIn: [] })}
      >
        <span className="min-w-0 flex-1 truncate font-mono">{entry.id}</span>
        <Badge variant={entry.status === "approved" ? "secondary" : "outline"} className="font-normal">
          {state(entry)}
        </Badge>
      </button>
    </li>
  );
}

export function BankTraceLine({ sentenceId }: { readonly sentenceId: string }) {
  const trace = traceOf(sentenceId);
  const [card, setCard] = useState<OpenCard | null>(null);
  if (trace?.source !== "model") return null;
  const rules = trace.rules ?? [];
  const overclaims = trace.overclaims ?? [];
  const approved = rules.filter((r) => r.status === "approved").length;
  const claims = trace.claims ?? [];
  return (
    <WritingBankScopeProvider value="user">
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-auto self-start px-1.5 py-0.5 font-normal text-muted-foreground text-xs"
          >
            Writing Bank · {trace.step ?? "no step named"} · {rules.length} rules
            {approved ? ` (${approved} approved)` : ""}
            {claims.length ? ` · ${claims.map((c) => `${c.statement} at most “${c.final_strength}”`).join(", ")}` : ""}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex max-h-96 w-96 flex-col gap-3 overflow-y-auto text-sm">
          <div className="flex flex-col gap-0.5">
            <span className="font-medium">
              {trace.step ? `Step ${trace.step}` : "The writer named no step"}
              {trace.move ? ` · move ${trace.move}` : ""}
            </span>
            {!trace.step && (trace.step_candidates?.length ?? 0) > 0 && (
              <span className="text-muted-foreground text-xs">One of {trace.step_candidates?.join(", ")}</span>
            )}
            <span className="text-muted-foreground text-xs">Writing Bank release {trace.release}</span>
          </div>
          {claims.map((c) => (
            <div key={c.statement} className="flex flex-col gap-0.5 text-xs">
              <span className="font-medium">
                {c.statement}: {c.claim_type.value ?? "type open"} on {c.evidence.value ?? "evidence open"}
              </span>
              <span className="text-muted-foreground">
                {c.cell ? `Evidence ${c.cell.start} → ${c.cell.effective}. ` : ""}
                The bank allows “{c.bank_strength ?? "no level yet"}”; the paper says at most “{c.final_strength}”.
                {c.modifiers.length ? ` Lowered by ${c.modifiers.map((m) => m.modifier).join(", ")}.` : ""}
              </span>
            </div>
          ))}
          {rules.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-xs">Rules at this step</span>
              <ul className="flex flex-col">
                {rules.map((r) => (
                  <EntryRow key={r.id} collection="rules" entry={r} onOpen={setCard} />
                ))}
              </ul>
            </div>
          )}
          {overclaims.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-xs">Overclaims to avoid</span>
              <ul className="flex flex-col">
                {overclaims.map((o) => (
                  <EntryRow key={o.id} collection="overclaims" entry={o} onOpen={setCard} />
                ))}
              </ul>
            </div>
          )}
          <p className="text-muted-foreground text-xs">
            Approved entries hold the sentence to them; a suggestion only advises.
          </p>
        </PopoverContent>
      </Popover>
      <CardDialog
        card={card}
        onClose={() => setCard(null)}
        onOpen={(c, id, title) => setCard({ collection: c, id, title, usedIn: [] })}
      />
    </WritingBankScopeProvider>
  );
}
