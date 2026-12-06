"use client";

import { useContext } from "react";

import { cn } from "cn";
import { CircleDashed, Lock, Minus, Plus, Users, X } from "lucide-react";
import { motion } from "motion/react";

import { useApiQuery } from "@/hooks/use-api";
import { fetchArtifacts } from "@/lib/api/services/fetch-artifacts";
import type { ProtocolConcept, SearchProtocol } from "@/lib/run-stream/contract";
import type { SearchContent } from "@/lib/run-stream/run-state";

import { PulseDot } from "../run-bits";
import { WorkspaceContext } from "../workspace-context";
import { sourceDisplayName } from "./harness-live-panel";
import { Bone, Bones } from "./scene-ui";

const EASE = [0.16, 1, 0.3, 1] as const;
type JsonRecord = Record<string, unknown>;

const record = (value: unknown): JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : {};
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "") : [];
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** A run recorded before the protocol was sent live keeps its versions in the literature base at the stage end. */
function storedProtocol(litBase: JsonRecord): SearchProtocol | undefined {
  const latest = (Array.isArray(litBase.protocol_versions) ? litBase.protocol_versions : []).map(record).at(-1);
  if (!latest) return undefined;
  const peco = record(latest.peco);
  const concepts = (raw: unknown): ProtocolConcept[] =>
    (Array.isArray(raw) ? raw : []).map(record).map((c) => ({
      key: text(c.key),
      label: text(c.label) || text(c.key).replaceAll("_", " "),
      columns: strings(c.columns),
      terms: strings(c.terms),
    }));
  return {
    version: typeof latest.version === "number" ? latest.version : 1,
    locked: latest.locked !== false,
    question: text(latest.question),
    kind_of_person: text(peco.kind_of_person) || text(peco.population),
    stratum: text(peco.stratum),
    comparator: text(peco.comparator),
    exposures: concepts(latest.exposures),
    outcomes: concepts(latest.outcomes),
    inclusion: strings(latest.inclusion),
    exclusion: strings(latest.exclusion),
    year_min: typeof latest.year_min === "number" ? latest.year_min : 0,
    sources: strings(latest.sources),
    search_strings: strings(latest.search_strings),
    lenses: (Array.isArray(latest.lenses) ? latest.lenses : [])
      .map(record)
      .map((l) => ({ string: text(l.string), cell: text(l.cell), why: text(l.why) })),
    amendment_reason: text(latest.amendment_reason),
  };
}

const LIT_BASE = "hypothesis.literature_base/v1";

/** The protocol the stream sent; for an older run, the one the literature base stored. */
export function useProtocol(data: SearchContent): SearchProtocol | undefined {
  const session = useContext(WorkspaceContext)?.session;
  const projectId = session?.projectId ?? "";
  const runId = session?.runId ?? "";
  const need = !data.protocol && Boolean(projectId && runId) && data.queries.length > 0;
  const list = useApiQuery(
    ["search-plan-artifacts", projectId, runId],
    (signal) => fetchArtifacts.getList(projectId, runId, signal),
    { enabled: need, staleTime: 60_000, retry: false, refetchOnWindowFocus: false },
  );
  const artifact = (list.data?.data ?? [])
    .filter((a) => a.schema_id === LIT_BASE)
    .sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
  const body = useApiQuery(
    ["search-plan-lit-base", projectId, runId, artifact?.id],
    (signal) => fetchArtifacts.readJson(projectId, runId, artifact?.id ?? "", signal),
    { enabled: need && Boolean(artifact), staleTime: Number.POSITIVE_INFINITY, retry: false },
  );
  return data.protocol ?? storedProtocol(record(body.data));
}

/** One colour per side of the question, the same as the data card's roles. */
const SIDE = {
  exposure: {
    name: "Exposure",
    plain: "What may drive it",
    card: "bg-sky-500/[0.06] ring-sky-500/25 dark:bg-sky-500/10",
    tag: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
    term: "bg-sky-500/10 text-sky-900 ring-sky-500/20 dark:text-sky-100",
  },
  outcome: {
    name: "Outcome",
    plain: "What it may change",
    card: "bg-violet-500/[0.06] ring-violet-500/25 dark:bg-violet-500/10",
    tag: "bg-violet-500/15 text-violet-800 dark:text-violet-200",
    term: "bg-violet-500/10 text-violet-900 ring-violet-500/20 dark:text-violet-100",
  },
} as const;
type Side = keyof typeof SIDE;

const fmt = new Intl.NumberFormat("en-US");

/** The question as asked, and the notes the plan added after it. */
function splitQuestion(question: string) {
  const end = question.indexOf("?");
  if (end <= 0 || end === question.length - 1) return { ask: question, notes: "" };
  return { ask: question.slice(0, end + 1), notes: question.slice(end + 1).trim() };
}

function ConceptCard({
  concept,
  side,
  index,
  live,
}: {
  concept: ProtocolConcept;
  side: Side;
  index: number;
  live: boolean;
}) {
  const tone = SIDE[side];
  return (
    <motion.li
      initial={live ? { opacity: 0, y: 6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: live ? index * 0.08 : 0, duration: 0.4, ease: EASE }}
      className={cn("flex min-w-0 flex-col gap-2 rounded-lg px-3 py-2.5 ring-1", tone.card)}
    >
      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <b className="text-pretty font-semibold text-[15px] leading-snug">{concept.label}</b>
        {concept.columns.length > 0 && (
          <span className="text-muted-foreground text-xs">
            your column{concept.columns.length > 1 ? "s" : ""}{" "}
            <span className="font-medium text-foreground">{concept.columns.join(", ")}</span>
          </span>
        )}
      </span>
      {concept.terms.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={`Searched as, for ${concept.label}`}>
          {concept.terms.map((term, i) => (
            <motion.li
              key={term}
              initial={live ? { opacity: 0, scale: 0.9 } : false}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: live ? 0.2 + index * 0.08 + i * 0.05 : 0, duration: 0.3, ease: EASE }}
              className={cn("rounded-full px-2.5 py-0.5 text-xs ring-1 ring-inset", tone.term)}
            >
              {term}
            </motion.li>
          ))}
        </ul>
      ) : (
        <span className="text-muted-foreground text-xs">No search words</span>
      )}
    </motion.li>
  );
}

function SideColumn({
  side,
  concepts,
  live,
  pending,
}: {
  side: Side;
  concepts: ProtocolConcept[];
  live: boolean;
  pending?: number;
}) {
  const tone = SIDE[side];
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="flex items-center gap-2 text-xs">
        <span className={cn("rounded px-1.5 py-0.5 font-semibold text-[11px]", tone.tag)}>{tone.name}</span>
        <span className="text-muted-foreground">{tone.plain}</span>
      </span>
      <ul className="flex flex-col gap-2">
        {pending
          ? Array.from({ length: pending }, (_, i) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: placeholder cards never reorder
                key={i}
                className={cn("flex flex-col gap-2.5 rounded-lg px-3 py-3 ring-1", tone.card)}
              >
                <Bone active={live} className="h-3 w-1/2" />
                <span className="flex flex-wrap gap-1.5">
                  {["w-20", "w-24", "w-16", "w-28"].map((w, k) => (
                    <Bone key={w} active={live} delay={k * 0.1} className={cn("h-5", w)} />
                  ))}
                </span>
              </li>
            ))
          : concepts.map((concept, i) => (
              <ConceptCard key={concept.key || concept.label} concept={concept} side={side} index={i} live={live} />
            ))}
      </ul>
    </div>
  );
}

/** The two sides of the question joined: each search string pairs a word on the left with a word on the right. */
function Formula({ protocol, live }: { protocol?: SearchProtocol; live: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="grid items-stretch gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <SideColumn side="exposure" concepts={protocol?.exposures ?? []} live={live} pending={protocol ? 0 : 2} />
        <span
          aria-hidden
          className="grid size-8 place-items-center self-center justify-self-center rounded-full bg-background text-foreground shadow-sm ring-1 ring-foreground/15 md:mt-6"
        >
          <X className="size-4" strokeWidth={2.5} />
        </span>
        <SideColumn side="outcome" concepts={protocol?.outcomes ?? []} live={live} pending={protocol ? 0 : 1} />
      </div>
      <p className="text-muted-foreground text-xs">
        Each search string pairs a word for the exposure with a word for the outcome.
      </p>
    </div>
  );
}

function Rules({ kind, rules, live }: { kind: "keep" | "drop"; rules?: string[]; live: boolean }) {
  const keep = kind === "keep";
  const Icon = keep ? Plus : Minus;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-lg px-3 py-2.5 ring-1",
        keep ? "bg-emerald-500/[0.05] ring-emerald-500/25" : "bg-rose-500/[0.05] ring-rose-500/25",
      )}
    >
      <span
        className={cn(
          "inline-flex items-center gap-1.5 font-semibold text-xs",
          keep ? "text-emerald-800 dark:text-emerald-300" : "text-rose-800 dark:text-rose-300",
        )}
      >
        <span
          className={cn(
            "grid size-4 place-items-center rounded-full text-white",
            keep ? "bg-emerald-600" : "bg-rose-600",
          )}
        >
          <Icon className="size-3" strokeWidth={3} />
        </span>
        {keep ? "A paper is kept when" : "A paper is left out when"}
      </span>
      {!rules && <Bones n={3} active={live} />}
      {rules && rules.length === 0 && <span className="text-muted-foreground text-xs">No rule</span>}
      {rules && rules.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {rules.map((rule) => (
            <li key={rule} className="text-pretty text-sm leading-snug">
              {rule}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Status({ protocol, waiting, live }: { protocol?: SearchProtocol; waiting: boolean; live: boolean }) {
  if (!protocol)
    return (
      <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-sky-500/12 px-2.5 font-medium text-sky-700 text-xs dark:text-sky-300">
        <PulseDot className="bg-sky-500" pulse={live} />
        The Librarian is writing it
      </span>
    );
  if (protocol.locked)
    return (
      <span
        title="The search and the screening use this version only"
        className="inline-flex h-6 items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 font-medium text-emerald-700 text-xs dark:text-emerald-300"
      >
        <Lock className="size-3" />
        Locked{protocol.version > 1 ? ` · version ${protocol.version}` : ""}
      </span>
    );
  if (waiting)
    return (
      <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-amber-500/14 px-2.5 font-medium text-amber-800 text-xs dark:text-amber-300">
        <PulseDot className="bg-amber-500" pulse={live} />
        Waiting for your approval
      </span>
    );
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-muted px-2.5 font-medium text-muted-foreground text-xs">
      <CircleDashed className="size-3" />
      Draft {protocol.version}
    </span>
  );
}

function Figure({ value, label, live }: { value?: number; label: string; live: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 px-4 py-2.5 first:pl-0">
      {value === undefined ? (
        <Bone active={live} className="my-1.5 h-5 w-12" />
      ) : (
        <span className="font-semibold text-2xl tabular-nums tracking-tight">{fmt.format(value)}</span>
      )}
      <span className="text-muted-foreground text-xs">{label}</span>
    </div>
  );
}

/** The search plan the Librarian wrote and you approve: the question, the words searched for each side of it and how
 * they pair into search strings, and the rules that keep or leave out a paper. Before it is written, the same frame
 * stands with bars where each part will go. */
export function SearchPlan({ data, live }: { data: SearchContent; live: boolean }) {
  const workspace = useContext(WorkspaceContext);
  const protocol = useProtocol(data);
  const waiting = Boolean(workspace?.state.gate) && !protocol?.locked;

  // A finished search with no recorded plan has nothing to show here; the numbers below still tell the search.
  if (!protocol && !live) return null;

  const question = protocol ? splitQuestion(protocol.question) : undefined;
  const words = protocol
    ? [...protocol.exposures, ...protocol.outcomes].reduce((n, c) => n + c.terms.length, 0)
    : undefined;
  const sources = protocol
    ? (protocol.sources.length ? protocol.sources : data.sources.map((s) => s.id)).map(sourceDisplayName)
    : [];

  return (
    <motion.section
      initial={live ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE }}
      className="min-w-0 overflow-hidden rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10"
    >
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <b className="font-semibold text-sm">Search plan</b>
        <span className="text-muted-foreground text-xs">written by the Librarian</span>
        <span className="ml-auto">
          <Status protocol={protocol} waiting={waiting} live={live} />
        </span>
      </header>

      <div className="flex flex-col gap-5 p-4">
        {/* The question it searches for, and who the papers must study */}
        <div className="flex flex-col gap-2">
          <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider">Question</span>
          {question ? (
            <>
              <p className="text-balance font-semibold text-lg leading-snug">{question.ask}</p>
              {question.notes && (
                <p className="text-pretty text-muted-foreground text-sm leading-relaxed">{question.notes}</p>
              )}
            </>
          ) : (
            <Bones n={2} active={live} last="w-3/5" className="[&>*]:h-3.5" />
          )}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-2.5 py-1 font-medium text-background text-xs">
              <Users className="size-3.5" />
              Papers must study
              {protocol ? (
                <b className="font-semibold">{protocol.kind_of_person || "anyone"}</b>
              ) : (
                <Bone active={live} className="h-2 w-20 bg-background/30" />
              )}
            </span>
            {protocol?.year_min ? (
              <span className="text-muted-foreground text-xs">Published {protocol.year_min} or later</span>
            ) : null}
            {protocol?.stratum && (
              <span className="text-muted-foreground text-xs">
                Your data: <span className="text-foreground">{protocol.stratum}</span> · noted, never a reason to leave
                a paper out
              </span>
            )}
          </div>
        </div>

        {/* The plan in numbers */}
        <div className="grid grid-cols-2 divide-border border-y sm:grid-cols-4 sm:divide-x">
          <Figure value={protocol?.search_strings.length} label="search strings" live={live} />
          <Figure value={protocol ? sources.length : undefined} label="databases" live={live} />
          <Figure value={words} label="search words" live={live} />
          <Figure value={protocol?.lenses.length} label="added by the Librarian" live={live} />
        </div>

        <Formula protocol={protocol} live={live} />

        <div className="grid items-start gap-3 md:grid-cols-2">
          <Rules kind="keep" rules={protocol?.inclusion} live={live} />
          <Rules kind="drop" rules={protocol?.exclusion} live={live} />
        </div>

        {protocol && protocol.lenses.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="font-medium text-muted-foreground text-xs">Searches the Librarian added, and why</span>
            <ul className="flex flex-col gap-2">
              {protocol.lenses.map((lens) => (
                <li key={lens.string} className="flex min-w-0 flex-col gap-1">
                  <code className="block overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-muted px-2.5 py-1.5 font-mono text-xs leading-relaxed">
                    {lens.string}
                  </code>
                  {lens.why && (
                    <span className="text-pretty text-muted-foreground text-xs leading-snug">{lens.why}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {protocol && protocol.version > 1 && protocol.amendment_reason && (
          <p className="text-sm">
            <span className="text-muted-foreground">Changed in version {protocol.version}: </span>
            {protocol.amendment_reason}
          </p>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-4 py-2.5 text-muted-foreground text-xs">
        <span>Sent to</span>
        {sources.length
          ? sources.map((name) => (
              <span
                key={name}
                className="rounded-md bg-background px-2 py-0.5 font-medium text-foreground ring-1 ring-foreground/10"
              >
                {name}
              </span>
            ))
          : ["w-16", "w-20", "w-24", "w-14"].map((w, k) => (
              <Bone key={w} active={live} delay={k * 0.1} className={cn("h-5", w)} />
            ))}
      </footer>
    </motion.section>
  );
}
