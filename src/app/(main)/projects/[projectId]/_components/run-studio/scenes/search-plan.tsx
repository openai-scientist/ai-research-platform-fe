"use client";

import { useContext } from "react";

import { cn } from "cn";
import { Check, CircleDashed, Lock, Minus, Plus } from "lucide-react";
import { motion } from "motion/react";

import { useApiQuery } from "@/hooks/use-api";
import { fetchArtifacts } from "@/lib/api/services/fetch-artifacts";
import type { ProtocolConcept, SearchProtocol } from "@/lib/run-stream/contract";
import type { SearchContent } from "@/lib/run-stream/run-state";

import { PulseDot } from "../run-bits";
import { WorkspaceContext } from "../workspace-context";
import { sourceDisplayName } from "./harness-live-panel";
import { PendingLines } from "./scene-ui";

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

function Term({ children, index, live }: { children: string; index: number; live: boolean }) {
  return (
    <motion.li
      initial={live ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: live ? 0.15 + index * 0.06 : 0, duration: 0.35, ease: EASE }}
      className="rounded-md bg-muted px-2 py-0.5 text-xs"
    >
      {children}
    </motion.li>
  );
}

function ConceptCell({ concept, live }: { concept: ProtocolConcept; live: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <b className="text-pretty font-medium text-sm leading-snug">{concept.label}</b>
      {concept.columns.length > 0 && (
        <span className="text-muted-foreground text-xs">
          Your column{concept.columns.length > 1 ? "s" : ""}:{" "}
          <span className="text-foreground">{concept.columns.join(", ")}</span>
        </span>
      )}
      {concept.terms.length > 0 ? (
        <ul className="flex flex-wrap gap-1" aria-label={`Searched as, for ${concept.label}`}>
          {concept.terms.map((term, i) => (
            <Term key={term} index={i} live={live}>
              {term}
            </Term>
          ))}
        </ul>
      ) : (
        <span className="text-muted-foreground text-xs">No search words</span>
      )}
    </div>
  );
}

function Rules({ kind, rules }: { kind: "keep" | "drop"; rules: string[] }) {
  if (!rules.length) return null;
  const Icon = kind === "keep" ? Plus : Minus;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="font-medium text-muted-foreground text-xs">
        {kind === "keep" ? "A paper is kept when" : "A paper is left out when"}
      </span>
      <ul className="flex flex-col gap-1.5">
        {rules.map((rule) => (
          <li key={rule} className="flex gap-2 text-sm leading-snug">
            <Icon
              className={cn(
                "mt-0.5 size-3.5 shrink-0",
                kind === "keep" ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground",
              )}
              aria-hidden
            />
            <span className="min-w-0 text-pretty">{rule}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Status({ protocol, waiting, live }: { protocol: SearchProtocol; waiting: boolean; live: boolean }) {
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

/** The search plan the Librarian wrote and you approve: what the papers must study, the words searched for each
 * side of the question, and the rules that keep or leave out a paper. */
export function SearchPlan({ data, live }: { data: SearchContent; live: boolean }) {
  const workspace = useContext(WorkspaceContext);
  const protocol = useProtocol(data);
  const waiting = Boolean(workspace?.state.gate) && !protocol?.locked;

  if (!protocol) {
    // A finished search with no recorded plan has nothing to show here; the numbers below still tell the search.
    if (!live) return null;
    return (
      <section className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <header className="mb-3 flex items-center gap-2 text-sm">
          <b className="font-semibold">Search plan</b>
          <span className="ml-auto inline-flex items-center gap-2 text-muted-foreground text-xs">
            <PulseDot className="bg-sky-500" />
            The Librarian is writing it
          </span>
        </header>
        <PendingLines lines={3} />
      </section>
    );
  }

  const strings = protocol.search_strings.length;
  const own = protocol.lenses.length;
  const sources = (protocol.sources.length ? protocol.sources : data.sources.map((s) => s.id)).map(sourceDisplayName);

  return (
    <motion.section
      initial={live ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE }}
      className="min-w-0 overflow-hidden rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10"
    >
      <header className="flex flex-wrap items-center gap-2 px-4 pt-4">
        <b className="font-semibold text-sm">Search plan</b>
        <span className="text-muted-foreground text-xs">written by the Librarian</span>
        <span className="ml-auto">
          <Status protocol={protocol} waiting={waiting} live={live} />
        </span>
      </header>

      {protocol.question && <p className="mx-4 mt-3 text-pretty text-[15px] leading-relaxed">{protocol.question}</p>}

      <dl className="mx-4 mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
        {protocol.kind_of_person && (
          <>
            <dt className="text-muted-foreground">Papers must study</dt>
            <dd className="font-medium">{protocol.kind_of_person}</dd>
          </>
        )}
        {protocol.stratum && (
          <>
            <dt className="text-muted-foreground">Your data comes from</dt>
            <dd>
              {protocol.stratum}
              <span className="text-muted-foreground"> · noted, never a reason to leave a paper out</span>
            </dd>
          </>
        )}
        {protocol.year_min > 0 && (
          <>
            <dt className="text-muted-foreground">Published</dt>
            <dd>{protocol.year_min} or later</dd>
          </>
        )}
      </dl>

      <div className="mx-4 mt-4 grid overflow-hidden rounded-lg ring-1 ring-foreground/10 sm:grid-cols-2">
        {(
          [
            ["What may drive it", "exposure", protocol.exposures],
            ["What it may change", "outcome", protocol.outcomes],
          ] as const
        ).map(([title, side, concepts]) => (
          <div
            key={side}
            className="flex min-w-0 flex-col border-t first:border-t-0 sm:border-t-0 sm:border-l sm:first:border-l-0"
          >
            <span className="bg-muted/50 px-3 py-2 font-medium text-muted-foreground text-xs">
              {title} <span className="font-normal">({side})</span>
            </span>
            <ul className="flex flex-col divide-y">
              {concepts.map((concept) => (
                <li key={concept.key || concept.label} className="px-3 py-3">
                  <ConceptCell concept={concept} live={live} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {(protocol.inclusion.length > 0 || protocol.exclusion.length > 0) && (
        <div className="mx-4 mt-4 grid gap-4 sm:grid-cols-2">
          <Rules kind="keep" rules={protocol.inclusion} />
          <Rules kind="drop" rules={protocol.exclusion} />
        </div>
      )}

      {own > 0 && (
        <div className="mx-4 mt-4 flex flex-col gap-2">
          <span className="font-medium text-muted-foreground text-xs">Searches the Librarian added</span>
          <ul className="flex flex-col gap-2">
            {protocol.lenses.map((lens) => (
              <li key={lens.string} className="text-sm leading-snug">
                <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs">{lens.string}</span>
                {lens.why && <span className="ml-2 text-muted-foreground">{lens.why}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {protocol.version > 1 && protocol.amendment_reason && (
        <p className="mx-4 mt-4 text-sm">
          <span className="text-muted-foreground">Changed in version {protocol.version}: </span>
          {protocol.amendment_reason}
        </p>
      )}

      <footer className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t bg-muted/30 px-4 py-2.5 text-muted-foreground text-xs">
        <Check className="size-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden />
        <span>
          <b className="font-medium text-foreground tabular-nums">{strings}</b> search{" "}
          {strings === 1 ? "string" : "strings"} built from the words above
          {own > 0 ? `, ${own} of them added by the Librarian` : ""}
        </span>
        {sources.length > 0 && <span>· sent to {sources.join(", ")}</span>}
      </footer>
    </motion.section>
  );
}
