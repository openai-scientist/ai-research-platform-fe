"use client";

/* ===== Before writing starts: the journal and research context the paper is written to (logos spec 11, WB-102 to WB-104) =====
   The researcher sees only what an admin offers, the default context picked. A context opens in the Writing Bank's
   own views (outline, venue requirements, style), read only. Confirming takes a snapshot of the bank for the run;
   the writing stage then starts on it, and keeps it through every revision. */

import { useEffect, useMemo, useState } from "react";

import { toast } from "sonner";

import { CardDialog, type OpenCard } from "@/app/(main)/admin/writing-bank/_components/card-dialog";
import { ContextOutline } from "@/app/(main)/admin/writing-bank/_components/context-outline";
import { StyleChoices, VenueRequirements } from "@/app/(main)/admin/writing-bank/_components/context-overview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WritingBankScopeProvider } from "@/hooks/use-writing-bank-query";
import {
  useConfirmFrameMutation,
  useOfferedContextQuery,
  useOfferedJournalsQuery,
  useRunFrameQuery,
} from "@/hooks/use-writing-frame-query";
import type { DesignOption, OpenMethod } from "@/lib/api/services/fetch-writing-frame";

import { PulseDot } from "../../run-bits";
import { cn, Icon } from "../lib";
import { TONE } from "../shared";
import { LIVE, type LiveStop } from "./run";

type DetailTab = "outline" | "venue" | "style";

/** The ERP's method, in words. */
const METHOD_NAME: Record<string, string> = {
  observational_evaluation: "an observational evaluation",
  controlled_experiment: "a controlled experiment",
};

const optionKey = (o: DesignOption) => `${o.design}|${o.evidence_type ?? ""}`;

function ContextDetail({ journalId, contextId }: { readonly journalId: string; readonly contextId: string }) {
  const query = useOfferedContextQuery(journalId, contextId);
  const [tab, setTab] = useState<DetailTab>("outline");
  const [card, setCard] = useState<OpenCard | null>(null);
  if (query.isPending)
    return (
      <div className="flex flex-col gap-2.5" role="status" aria-label="Reading the research context">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  if (!query.data) return null;
  const { journal, context, blueprint, techniques } = query.data;
  const openCard = (collection: string, id: string, title: string) => setCard({ collection, id, title, usedIn: [] });
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h4 className="font-semibold text-base">{context.shortName}</h4>
        <p className="text-muted-foreground text-sm leading-relaxed">{context.whenToUse}</p>
      </div>
      <Tabs value={tab} onValueChange={(value) => setTab(value as DetailTab)} className="min-w-0 gap-3">
        <TabsList variant="line">
          <TabsTrigger value="outline">Outline</TabsTrigger>
          <TabsTrigger value="venue">Venue requirements</TabsTrigger>
          <TabsTrigger value="style">Style</TabsTrigger>
        </TabsList>
        <TabsContent value="outline">
          <ContextOutline
            journal={journal}
            blueprint={blueprint}
            techniques={techniques}
            designIds={context.designs ?? []}
            onOpenCard={openCard}
          />
        </TabsContent>
        <TabsContent value="venue">
          <VenueRequirements journal={journal} blueprint={blueprint} />
        </TabsContent>
        <TabsContent value="style">
          <StyleChoices blueprint={blueprint} enabled onOpenCard={openCard} onOpenRules={() => setTab("outline")} />
        </TabsContent>
      </Tabs>
      <CardDialog card={card} onClose={() => setCard(null)} onOpen={openCard} />
    </div>
  );
}

function DesignChoice({
  method,
  value,
  onChange,
}: {
  readonly method: OpenMethod;
  readonly value: string;
  readonly onChange: (key: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm">
        <b className="font-semibold">The results record {METHOD_NAME[method.method] ?? method.method}.</b>{" "}
        <span className="text-muted-foreground">
          It does not say how units were assigned or sampled, so say which design it was: it sets how strongly a claim
          may be worded.
        </span>
      </legend>
      <RadioGroup value={value} onValueChange={onChange} className="gap-2" aria-label={`Design of ${method.method}`}>
        {method.options.map((o) => {
          const key = optionKey(o);
          const id = `design-${method.method}-${key}`;
          return (
            <label
              key={key}
              htmlFor={id}
              className={cn(
                "grid cursor-pointer grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-xl border px-3.5 py-2.5 transition-[background-color,border-color] hover:bg-muted/60",
                value === key && "border-foreground ring-1 ring-foreground",
              )}
            >
              <RadioGroupItem id={id} value={key} className="mt-0.5" />
              <span className="font-medium text-sm">{o.design_name ?? o.design}</span>
              <span className="col-start-2 text-muted-foreground text-xs">
                {o.evidence_name ? `Evidence: ${o.evidence_name}` : "The bank has no evidence type for this design yet"}
                {o.assignment ? ` · assignment ${o.assignment.replace("_", "-")}` : ""}
              </span>
            </label>
          );
        })}
      </RadioGroup>
    </fieldset>
  );
}

export function FrameChooser({ stop }: { readonly stop: LiveStop }) {
  const projectId = LIVE.projectId;
  const runId = LIVE.runId;
  const offered = useOfferedJournalsQuery(true);
  const state = useRunFrameQuery(projectId, runId, true);
  const confirm = useConfirmFrameMutation(projectId, runId);
  const [journalId, setJournalId] = useState<string | null>(null);
  const [contextId, setContextId] = useState<string | null>(null);
  const [designs, setDesigns] = useState<Record<string, string>>({});

  // The admin's default is picked to begin with; else the first context offered.
  useEffect(() => {
    if (journalId || !offered.data?.items.length) return;
    const fallback = offered.data.default ?? {
      journal_id: offered.data.items[0].id,
      context_id: offered.data.items[0].contexts[0]?.id ?? "",
    };
    setJournalId(fallback.journal_id);
    setContextId(fallback.context_id);
  }, [offered.data, journalId]);

  const journal = useMemo(() => offered.data?.items.find((j) => j.id === journalId) ?? null, [offered.data, journalId]);
  const methods = state.data?.open_methods ?? [];
  const missing = methods.filter((m) => !designs[m.method]);
  const release = offered.data?.release ?? null;

  const submit = () => {
    if (!journalId || !contextId || missing.length) return;
    const chosen = Object.fromEntries(
      methods.map((m) => {
        const o = m.options.find((x) => optionKey(x) === designs[m.method]);
        return [m.method, { design: o?.design ?? "", evidence_type: o?.evidence_type ?? null }];
      }),
    );
    const context = journal?.contexts.find((c) => c.id === contextId);
    confirm.mutate(
      { journal_id: journalId, context_id: contextId, designs: chosen },
      {
        onSuccess: () =>
          toast.success("Writing frame set", { description: `${journal?.name ?? journalId} · ${context?.shortName}` }),
      },
    );
  };

  return (
    <div
      role="dialog"
      aria-label={stop.prompt}
      className="absolute inset-2 z-30 mx-auto flex max-w-[1180px] flex-col overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-2xl ring-1 ring-foreground/10 sm:inset-4"
    >
      <div className="flex flex-col gap-1.5 border-b px-5 pt-4 pb-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={TONE.waiting.c}>
            <PulseDot className="bg-amber-500" />
            Your turn
          </Badge>
          <span className="text-muted-foreground text-xs">Before writing starts</span>
        </div>
        <h3 className="text-balance font-semibold text-lg tracking-tight">{stop.prompt}</h3>
        <p className="text-muted-foreground text-sm">{stop.why}</p>
      </div>
      <WritingBankScopeProvider value="user">
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[20rem_minmax(0,1fr)] lg:overflow-hidden">
          <div className="flex flex-col gap-4 border-b px-5 py-4 lg:overflow-y-auto lg:border-r lg:border-b-0">
            {offered.isPending && <Skeleton className="h-9 w-full" />}
            {offered.data && offered.data.items.length === 0 && (
              <p className="text-sm">
                No journal is offered yet. An admin turns journals on in the Writing Bank; the run waits until then.
              </p>
            )}
            {offered.data && offered.data.items.length > 0 && (
              <>
                <div className="flex flex-col gap-1.5">
                  <span className="font-medium text-sm">Journal</span>
                  <Select
                    value={journalId ?? undefined}
                    onValueChange={(value) => {
                      setJournalId(value);
                      const next = offered.data.items.find((j) => j.id === value);
                      setContextId(next?.contexts[0]?.id ?? null);
                    }}
                  >
                    <SelectTrigger aria-label="Journal" className="w-full">
                      <SelectValue placeholder="Pick a journal" />
                    </SelectTrigger>
                    <SelectContent>
                      {offered.data.items.map((j) => (
                        <SelectItem key={j.id} value={j.id}>
                          {j.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {journal && (
                  <div className="flex flex-col gap-1.5">
                    <span className="font-medium text-sm">
                      Research context{journal.contexts.length > 1 ? ` · ${journal.contexts.length} offered` : ""}
                    </span>
                    <RadioGroup
                      value={contextId ?? ""}
                      onValueChange={setContextId}
                      className="gap-2"
                      aria-label="Research context"
                    >
                      {journal.contexts.map((c) => {
                        const isDefault =
                          offered.data.default?.journal_id === journal.id && offered.data.default?.context_id === c.id;
                        return (
                          <label
                            key={c.id}
                            htmlFor={`context-${c.id}`}
                            className={cn(
                              "grid cursor-pointer grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-xl border px-3.5 py-2.5 transition-[background-color,border-color] hover:bg-muted/60",
                              contextId === c.id && "border-foreground ring-1 ring-foreground",
                            )}
                          >
                            <RadioGroupItem id={`context-${c.id}`} value={c.id} className="mt-0.5" />
                            <span className="flex flex-wrap items-center gap-2 font-medium text-sm">
                              {c.shortName}
                              {isDefault && <Badge variant="secondary">Default</Badge>}
                            </span>
                            <span className="col-start-2 text-muted-foreground text-xs">
                              {c.articleType.name} · {c.macroStructure.name} · {c.sections} sections
                            </span>
                          </label>
                        );
                      })}
                    </RadioGroup>
                  </div>
                )}
                {methods.map((m) => (
                  <DesignChoice
                    key={m.method}
                    method={m}
                    value={designs[m.method] ?? ""}
                    onChange={(key) => setDesigns((d) => ({ ...d, [m.method]: key }))}
                  />
                ))}
              </>
            )}
          </div>
          <div className="min-w-0 px-5 py-4 lg:overflow-y-auto">
            {journalId && contextId ? (
              <ContextDetail key={`${journalId}/${contextId}`} journalId={journalId} contextId={contextId} />
            ) : (
              !offered.isPending && <p className="text-muted-foreground text-sm">Pick a research context to read it.</p>
            )}
          </div>
        </div>
      </WritingBankScopeProvider>
      <div className="flex flex-wrap items-center gap-3 border-t px-5 py-3">
        <p className="min-w-0 flex-1 text-muted-foreground text-xs">
          {release ? (
            <>
              <Icon n="info" className="mr-1 inline size-3.5 align-[-2px]" />
              Writing Bank release <span className="font-medium tabular-nums">{release.release}</span>.
              {release.includes_drafts &&
                " Draft entries no reviewer has approved yet only suggest; they never block a sentence."}{" "}
              The run keeps this frame through every revision.
            </>
          ) : null}
        </p>
        <Button
          type="button"
          disabled={!journalId || !contextId || missing.length > 0 || confirm.isPending}
          onClick={submit}
          className="max-sm:w-full"
        >
          {confirm.isPending ? "Reading the Writing Bank…" : "Write to this frame"}
        </Button>
      </div>
    </div>
  );
}
