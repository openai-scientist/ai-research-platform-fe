"use client";

import { useState } from "react";

import { cn } from "cn";
import { CheckCircle2, ExternalLink, FileText, Filter, Search, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import type { QuestionEvidenceResponse, QuestionLiteratureResponse } from "@/lib/api/services/hsw";

interface ScreeningHistoryRow {
  paper_id?: string;
  round?: string;
  outcome?: string;
  criterion?: string;
  reason?: string;
}

type CorpusFilter = "all" | "included" | "excluded" | "verified";
type LiteratureLens = "corpus" | "protocol";

export function cleanExtractedQuote(rawQuote: string, title?: string): string {
  let text = rawQuote.trim();
  if (title) {
    const cleanTitle = title.trim();
    if (cleanTitle && text.toLowerCase().startsWith(`${cleanTitle.toLowerCase()}:`)) {
      text = text.slice(cleanTitle.length + 1).trim();
    }
  }
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("“") && text.endsWith("”")) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

function readSearchRow(
  row: Record<string, unknown>,
  idx: number,
): {
  id: string;
  query: string;
  source?: string;
  hits?: number;
} {
  const query =
    (typeof row.query === "string" && row.query.trim()) ||
    (typeof row.terms === "string" && row.terms.trim()) ||
    (typeof row.text === "string" && row.text.trim()) ||
    `Search #${idx + 1}`;
  const source =
    (typeof row.source === "string" && row.source.trim()) ||
    (typeof row.database === "string" && row.database.trim()) ||
    (typeof row.provider === "string" && row.provider.trim()) ||
    undefined;
  const rawHits = row.hits ?? row.found ?? row.count ?? row.results ?? row.identified;
  const hits = typeof rawHits === "number" ? rawHits : undefined;
  const id = typeof row.id === "string" && row.id ? row.id : `search-${idx}`;
  return { id, query, source, hits };
}

export function HswLiteratureTab({
  onStart,
  running,
  literature,
  evidence,
}: {
  onStart?: () => void;
  running: boolean;
  literature: QuestionLiteratureResponse | undefined;
  evidence: QuestionEvidenceResponse | undefined;
}) {
  const [lens, setLens] = useState<LiteratureLens>("corpus");
  const [corpusFilter, setCorpusFilter] = useState<CorpusFilter>("all");

  const reports = literature?.reports ?? [];
  const searches = literature?.searches ?? [];
  const protocol = literature?.protocol;
  const flow = literature?.flow ?? {};
  const entries = evidence?.entries ?? [];
  const rawHistory = (literature?.screening as { history?: unknown } | undefined)?.history;
  const history: ScreeningHistoryRow[] = Array.isArray(rawHistory) ? (rawHistory as ScreeningHistoryRow[]) : [];

  // Map latest screening decision per paper_id from backend screening.history
  const decisionByPaper = new Map<string, ScreeningHistoryRow>();
  for (const row of history) {
    if (row.paper_id) decisionByPaper.set(row.paper_id, row);
  }

  // Match verified literature evidence entries by DOI or title
  const evidenceByKey = new Map<string, NonNullable<QuestionEvidenceResponse["entries"]>[number]>();
  for (const entry of entries) {
    if (entry.source && typeof entry.source === "object") {
      if (typeof entry.source.doi === "string" && entry.source.doi.trim()) {
        evidenceByKey.set(entry.source.doi.trim().toLowerCase(), entry);
      }
      if (typeof entry.source.title === "string" && entry.source.title.trim()) {
        evidenceByKey.set(entry.source.title.trim().toLowerCase(), entry);
      }
    }
  }

  const enrichedReports = reports.map((r) => {
    const decision = r.id ? decisionByPaper.get(r.id) : undefined;
    const ev =
      (r.doi ? evidenceByKey.get(r.doi.trim().toLowerCase()) : undefined) ??
      (r.title ? evidenceByKey.get(r.title.trim().toLowerCase()) : undefined);
    const included =
      typeof r.included === "boolean"
        ? r.included
        : decision?.outcome === "exclude"
          ? false
          : decision?.outcome === "pass" || ev
            ? true
            : undefined;
    const verified = Boolean(r.verified || ev?.verification === "verified");
    const rawQuote = r.quote ?? (typeof ev?.claim === "string" ? ev.claim : undefined);
    const quote = rawQuote ? cleanExtractedQuote(rawQuote, r.title) : undefined;
    const reason = r.reason ?? decision?.reason;
    const round = decision?.round;
    return { ...r, included, verified, quote, reason, round };
  });

  const identified = typeof flow.identified === "number" ? flow.identified : reports.length;
  const includedCount = enrichedReports.filter((report) => report.included === true).length;
  const excludedCount = enrichedReports.filter((report) => report.included === false).length;
  const included = typeof flow.included === "number" ? flow.included : includedCount;
  const excluded = typeof flow.excluded === "number" ? flow.excluded : excludedCount;
  const pending = Math.max(0, enrichedReports.length - includedCount - excludedCount);
  const verifiedLit = enrichedReports.filter((report) => report.verified).length;
  const totalVerified = entries.filter((entry) => entry.verification === "verified" && !entry.stale).length;
  const otherEntriesCount = Math.max(0, entries.length - verifiedLit);

  const screenedBase = Math.max(1, enrichedReports.length);
  const includedPct = Math.min(100, Math.round((included / screenedBase) * 100));
  const excludedPct = Math.min(100, Math.round((excluded / screenedBase) * 100));
  const verifiedBase = Math.max(1, included || enrichedReports.length);
  const verifiedPct = Math.min(100, Math.round((verifiedLit / verifiedBase) * 100));

  const visibleReports = enrichedReports.filter((r) => {
    if (corpusFilter === "included") return r.included === true;
    if (corpusFilter === "excluded") return r.included === false;
    if (corpusFilter === "verified") return r.verified;
    return true;
  });

  const parsedSearches = searches.map(readSearchRow);
  const protocolQueries = protocol?.queries ?? [];
  const hasProtocolOrSearches = Boolean(protocol) || parsedSearches.length > 0;
  const reviewLabel = protocol?.kind ?? protocol?.review;

  const selectStage = (nextFilter: CorpusFilter) => {
    setCorpusFilter(nextFilter);
    setLens("corpus");
  };

  return (
    <article className="@container flex w-full min-w-0 flex-col gap-5">
      {/* 1. Compact PRISMA header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
          PRISMA screening flow · Click a stage to filter
        </span>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs text-muted-foreground tabular-nums">
          {reviewLabel && <span className="font-medium text-foreground capitalize">{reviewLabel} review</span>}
          {reviewLabel && <span aria-hidden>·</span>}
          <span>{searches.length} searches</span>
          <span aria-hidden>·</span>
          <span>
            {verifiedLit} lit + {otherEntriesCount} data entries
          </span>
        </div>
      </div>

      {/* 2. Interactive PRISMA Funnel Cards */}
      {enrichedReports.length + entries.length > 0 && (
        <section aria-label="PRISMA screening funnel stages" className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
          <button
            type="button"
            onClick={() => selectStage("all")}
            aria-pressed={lens === "corpus" && corpusFilter === "all"}
            className={cn(
              "flex cursor-pointer flex-col gap-1 rounded-xl border bg-card px-4 py-3.5 text-left transition-all",
              lens === "corpus" && corpusFilter === "all"
                ? "border-foreground/40 ring-1 ring-foreground/15"
                : "border-border/80 hover:border-foreground/30",
            )}
          >
            <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
              <span>01 Identified</span>
              <span className="tabular-nums">100%</span>
            </div>
            <div className="font-mono text-2xl font-semibold text-foreground tabular-nums leading-tight">
              {identified}
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {enrichedReports.length} screened full-text
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full w-full rounded-full bg-slate-500/70 dark:bg-slate-400/70" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => selectStage("included")}
            aria-pressed={lens === "corpus" && corpusFilter === "included"}
            className={cn(
              "flex cursor-pointer flex-col gap-1 rounded-xl border px-4 py-3.5 text-left transition-all",
              lens === "corpus" && corpusFilter === "included"
                ? "border-teal-600/60 bg-teal-500/[0.07] ring-1 ring-teal-600/20 dark:border-teal-400/60"
                : "border-border/80 bg-card hover:border-teal-600/40 dark:hover:border-teal-400/40",
            )}
          >
            <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
              <span>02 Included</span>
              <span className="tabular-nums">{includedPct}%</span>
            </div>
            <div className="font-mono text-2xl font-semibold text-teal-800 tabular-nums leading-tight dark:text-teal-300">
              {included}
            </div>
            <div className="text-xs text-muted-foreground">Passed screening</div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-teal-600 transition-all dark:bg-teal-400"
                style={{ width: `${includedPct}%` }}
              />
            </div>
          </button>

          <button
            type="button"
            onClick={() => selectStage("excluded")}
            aria-pressed={lens === "corpus" && corpusFilter === "excluded"}
            className={cn(
              "flex cursor-pointer flex-col gap-1 rounded-xl border px-4 py-3.5 text-left transition-all",
              lens === "corpus" && corpusFilter === "excluded"
                ? "border-rose-600/60 bg-rose-500/[0.06] ring-1 ring-rose-600/20 dark:border-rose-400/60"
                : "border-border/80 bg-card hover:border-rose-600/40 dark:hover:border-rose-400/40",
            )}
          >
            <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
              <span>03 Excluded</span>
              <span className="tabular-nums">{excludedPct}%</span>
            </div>
            <div className="font-mono text-2xl font-semibold text-rose-800 tabular-nums leading-tight dark:text-rose-300">
              {excluded}
            </div>
            <div className="text-xs text-muted-foreground">
              {pending > 0 ? `${pending} pending review` : "Screened out"}
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-rose-600 transition-all dark:bg-rose-400"
                style={{ width: `${excludedPct}%` }}
              />
            </div>
          </button>

          <button
            type="button"
            onClick={() => selectStage("verified")}
            aria-pressed={lens === "corpus" && corpusFilter === "verified"}
            className={cn(
              "flex cursor-pointer flex-col gap-1 rounded-xl border px-4 py-3.5 text-left transition-all",
              lens === "corpus" && corpusFilter === "verified"
                ? "border-emerald-600/60 bg-emerald-500/[0.07] ring-1 ring-emerald-600/20 dark:border-emerald-400/60"
                : "border-border/80 bg-card hover:border-emerald-600/40 dark:hover:border-emerald-400/40",
            )}
          >
            <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
              <span>04 Verified</span>
              <span className="tabular-nums">
                {verifiedLit}/{included || enrichedReports.length} lit
              </span>
            </div>
            <div className="font-mono text-2xl font-semibold text-emerald-800 tabular-nums leading-tight dark:text-emerald-300">
              {verifiedLit}
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {otherEntriesCount > 0
                ? `+ ${otherEntriesCount} data (${entries.length} total)`
                : `${totalVerified}/${entries.length} evidence entries`}
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all dark:bg-emerald-400"
                style={{ width: `${verifiedPct}%` }}
              />
            </div>
          </button>
        </section>
      )}

      {/* 3. Lens switcher + inline status filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3">
        <div role="tablist" aria-label="Literature views" className="inline-flex rounded-lg bg-muted p-0.5">
          <button
            type="button"
            role="tab"
            aria-selected={lens === "corpus"}
            onClick={() => setLens("corpus")}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors",
              lens === "corpus"
                ? "bg-background text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <FileText className="size-3.5" aria-hidden />
            Screened corpus
            <span className="font-mono text-xs text-muted-foreground tabular-nums">{enrichedReports.length}</span>
          </button>
          {hasProtocolOrSearches && (
            <button
              type="button"
              role="tab"
              aria-selected={lens === "protocol"}
              onClick={() => setLens("protocol")}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors",
                lens === "protocol"
                  ? "bg-background text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Filter className="size-3.5" aria-hidden />
              Protocol & searches
              {protocolQueries.length + parsedSearches.length > 0 && (
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {protocolQueries.length || parsedSearches.length}
                </span>
              )}
            </button>
          )}
        </div>

        {lens === "corpus" && enrichedReports.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "All", count: enrichedReports.length },
                { id: "included", label: "Included", count: includedCount },
                { id: "excluded", label: "Excluded", count: excludedCount },
                { id: "verified", label: "Verified", count: verifiedLit },
              ] as const
            ).map((pill) => {
              const active = corpusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setCorpusFilter(pill.id)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs whitespace-nowrap transition-colors",
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border/80 bg-background text-muted-foreground hover:border-foreground/40 hover:text-foreground",
                  )}
                >
                  <span>{pill.label}</span>
                  <span className={cn("tabular-nums", active ? "opacity-80" : "text-muted-foreground/80")}>
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 4A. Lens: Screened corpus */}
      {lens === "corpus" && (
        <section className="flex flex-col gap-3">
          {enrichedReports.length === 0 && entries.length > 0 ? (
            <p className="text-muted-foreground text-sm">Review the extracted evidence in Synthesis.</p>
          ) : enrichedReports.length === 0 ? (
            <Empty>
              <EmptyTitle>{running ? "Hypothesis agent is working" : "No studies recorded yet"}</EmptyTitle>
              <EmptyDescription>
                Search for prior work, screen studies and extract evidence for your question.
              </EmptyDescription>
              {onStart && !running && <Button onClick={onStart}>Start literature review</Button>}
            </Empty>
          ) : visibleReports.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-5 text-xs text-muted-foreground">
              <span>No screened reports match this stage filter.</span>
              <Button variant="outline" size="sm" onClick={() => setCorpusFilter("all")}>
                Show all reports
              </Button>
            </div>
          ) : (
            <ol className="divide-y divide-border/60">
              {visibleReports.map((r, idx) => (
                <li
                  key={r.id ?? `rep-${idx}`}
                  className="grid grid-cols-1 gap-3 py-5 text-sm first:pt-2 @md:grid-cols-[4rem_minmax(0,1fr)] @md:gap-5"
                >
                  {/* Year column */}
                  <div className="flex items-center gap-2 @md:flex-col @md:items-center @md:pt-0.5">
                    <span className="inline-flex rounded-md bg-muted px-2.5 py-1 font-mono text-xs font-semibold text-foreground tabular-nums">
                      {r.year ?? "—"}
                    </span>
                  </div>

                  {/* Report body */}
                  <div className="flex min-w-0 flex-col gap-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-heading text-base font-semibold text-foreground leading-snug">
                          {r.title || "Untitled study"}
                        </h3>
                        {(r.authors?.length || r.venue || r.doi) && (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs text-muted-foreground">
                            {r.authors && r.authors.length > 0 && (
                              <span>
                                {r.authors.slice(0, 3).join(", ")}
                                {r.authors.length > 3 ? " et al." : ""}
                              </span>
                            )}
                            {r.venue && <span>· {r.venue}</span>}
                            {r.doi && (
                              <>
                                {(r.authors?.length || r.venue) && <span aria-hidden>·</span>}
                                <a
                                  href={`https://doi.org/${encodeURIComponent(r.doi)}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                >
                                  <span>doi:{r.doi}</span>
                                  <ExternalLink className="size-3" aria-hidden />
                                </a>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2 font-mono text-xs">
                        {r.included === true ? (
                          <span className="rounded-full bg-teal-500/12 px-2.5 py-0.5 text-teal-800 whitespace-nowrap dark:text-teal-300">
                            Included{r.round ? ` · ${r.round.replaceAll("_", " ")}` : ""}
                          </span>
                        ) : r.included === false ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-rose-800 whitespace-nowrap dark:text-rose-300">
                            <XCircle className="size-3.5" aria-hidden />
                            Excluded{r.round ? ` · ${r.round.replaceAll("_", " ")}` : ""}
                          </span>
                        ) : (
                          <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground whitespace-nowrap">
                            Pending
                          </span>
                        )}
                        {r.stance && <span className="text-muted-foreground capitalize">{r.stance}</span>}
                        {r.verified ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-emerald-800 whitespace-nowrap dark:text-emerald-300">
                            <CheckCircle2 className="size-3.5" aria-hidden />
                            Verified
                          </span>
                        ) : r.included !== false ? (
                          <span className="text-muted-foreground">Unchecked</span>
                        ) : null}
                      </div>
                    </div>

                    {r.quote && (
                      <blockquote className="rounded-r-lg border-l-2 border-teal-600/50 bg-teal-500/[0.04] px-3.5 py-2.5 text-[14.5px] text-foreground/90 leading-relaxed dark:border-teal-400/50 dark:bg-teal-400/[0.05]">
                        “{r.quote}”
                      </blockquote>
                    )}

                    {r.reason &&
                      (r.included === false && !r.quote ? (
                        <p className="rounded-r-lg border-l-2 border-rose-500/50 bg-rose-500/[0.04] px-3.5 py-2.5 text-sm text-rose-900 leading-relaxed dark:border-rose-400/50 dark:text-rose-200">
                          {r.reason}
                        </p>
                      ) : (
                        <p className="text-[13.5px] text-muted-foreground leading-relaxed">
                          <span className="font-medium text-foreground/85">Screening note:</span> {r.reason}
                        </p>
                      ))}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {/* 4B. Lens: Protocol & searches */}
      {lens === "protocol" && hasProtocolOrSearches && (
        <section className="flex flex-col gap-5 text-sm">
          {/* Executed search runs or protocol queries */}
          {(parsedSearches.length > 0 || protocolQueries.length > 0) && (
            <div className="flex flex-col gap-2.5">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
                <Search className="size-3.5" aria-hidden />
                {parsedSearches.length > 0 ? "Executed searches" : "Search queries"}
              </span>
              <div className="flex flex-wrap gap-2">
                {parsedSearches.length > 0
                  ? parsedSearches.map((s) => (
                      <div
                        key={s.id}
                        className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-border/80 bg-muted/30 px-3 py-2 font-mono text-xs"
                      >
                        <code className="break-all text-foreground">{s.query}</code>
                        {s.source && <span className="text-muted-foreground">· {s.source}</span>}
                        {typeof s.hits === "number" && (
                          <span className="rounded bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums ring-1 ring-border/60">
                            {s.hits} hits
                          </span>
                        )}
                      </div>
                    ))
                  : protocolQueries.map((q) => (
                      <code
                        key={q}
                        className="rounded-lg border border-border/80 bg-muted/30 px-3 py-2 font-mono text-xs text-foreground"
                      >
                        {q}
                      </code>
                    ))}
              </div>
              {parsedSearches.length > 0 && protocolQueries.length > 0 && (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
                    Protocol queries:
                  </span>
                  {protocolQueries.map((q) => (
                    <code
                      key={q}
                      className="rounded-md bg-background px-2.5 py-1 font-mono text-xs text-muted-foreground ring-1 ring-border/60"
                    >
                      {q}
                    </code>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Include / Exclude criteria cards */}
          {((protocol?.include?.length ?? 0) > 0 || (protocol?.exclude?.length ?? 0) > 0) && (
            <div className="grid gap-3.5 @xl:grid-cols-2">
              {protocol.include && protocol.include.length > 0 && (
                <div className="flex flex-col gap-2.5 rounded-xl border border-teal-700/25 bg-teal-500/[0.03] p-4 dark:border-teal-400/25">
                  <span className="font-mono text-[11px] font-semibold text-teal-800 uppercase tracking-wider dark:text-teal-300">
                    Include criteria ({protocol.include.length})
                  </span>
                  <ul className="list-disc space-y-2 pl-5 text-sm text-foreground/90 leading-relaxed">
                    {protocol.include.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
              {protocol.exclude && protocol.exclude.length > 0 && (
                <div className="flex flex-col gap-2.5 rounded-xl border border-rose-700/25 bg-rose-500/[0.03] p-4 dark:border-rose-400/25">
                  <span className="font-mono text-[11px] font-semibold text-rose-800 uppercase tracking-wider dark:text-rose-300">
                    Exclude criteria ({protocol.exclude.length})
                  </span>
                  <ul className="list-disc space-y-2 pl-5 text-sm text-foreground/90 leading-relaxed">
                    {protocol.exclude.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {protocol?.stopping_rule && (
            <div className="rounded-lg border border-border/70 bg-muted/30 px-4 py-3 text-sm text-muted-foreground leading-relaxed">
              <span className="font-medium text-foreground">Stopping rule:</span> {protocol.stopping_rule}
            </div>
          )}

          {protocol?.reason && (
            <p className="text-sm text-muted-foreground leading-relaxed">
              <span className="font-medium text-foreground/85">Protocol rationale:</span> {protocol.reason}
            </p>
          )}
        </section>
      )}
    </article>
  );
}

export function formatEvidenceSource(
  source: string | { kind?: string; title?: string; doi?: string | null } | null | undefined,
): { title: string | null; meta: string | null } {
  if (!source) return { title: null, meta: null };
  if (typeof source === "string") return { title: source, meta: null };
  const title = typeof source.title === "string" && source.title.trim() ? source.title.trim() : null;
  const metaParts = [
    typeof source.kind === "string" && source.kind.trim() ? source.kind.trim() : null,
    typeof source.doi === "string" && source.doi.trim() ? `doi:${source.doi.trim()}` : null,
  ].filter(Boolean);
  return { title, meta: metaParts.length > 0 ? metaParts.join(" · ") : null };
}
