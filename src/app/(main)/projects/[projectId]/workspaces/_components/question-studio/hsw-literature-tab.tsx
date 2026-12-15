"use client";

import { CheckCircle2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import type { QuestionEvidenceResponse, QuestionLiteratureResponse } from "@/lib/api/services/hsw";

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
  const reports = literature?.reports ?? [];
  const searches = literature?.searches ?? [];
  const protocol = literature?.protocol;
  const entries = evidence?.entries ?? [];
  const included = reports.filter((report) => report.included === true).length;
  const excluded = reports.filter((report) => report.included === false).length;
  const verified = entries.filter((entry) => entry.verification === "verified" && !entry.stale).length;
  const stances = new Map<string, number>();
  for (const report of reports) {
    const label = report.stance?.trim().toLowerCase() || "unclassified";
    stances.set(label, (stances.get(label) ?? 0) + 1);
  }

  return (
    <article className="flex w-full flex-col gap-6 bg-background px-5 py-5 sm:px-6">
      {/* 1. Compact provenance strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
          <span className="font-medium text-foreground">Literature &amp; Synthesis</span>
          <span aria-hidden>·</span>
          <span>{searches.length} searches</span>
          <span aria-hidden>·</span>
          <span>{reports.length} reports</span>
          <span aria-hidden>·</span>
          <span>{entries.length} evidence entries</span>
        </div>
        {protocol?.kind && (
          <span className="font-mono text-[11px] text-muted-foreground capitalize">{protocol.kind} review</span>
        )}
      </div>

      {reports.length + entries.length > 0 && (
        <section className="flex flex-col gap-2 border-y py-4 text-sm">
          <h3 className="font-medium">Screening decisions</h3>
          <p>
            {included} included · {excluded} excluded · {reports.length - included - excluded} pending
          </p>
          <p className="text-muted-foreground">
            {Array.from(stances, ([name, count]) => count + " " + name).join(" · ")}
          </p>
          <p>
            {verified} of {entries.length} evidence entries verified
          </p>
        </section>
      )}
      {protocol && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Review protocol</summary>
          <div className="mt-3 flex flex-col gap-2">
            {protocol && (protocol.include?.length || protocol.queries?.length) ? (
              <div className="flex flex-wrap gap-1.5">
                {(protocol.queries ?? protocol.include ?? []).slice(0, 4).map((q, i) => (
                  <code
                    key={i}
                    className="rounded-md bg-background px-2 py-0.5 font-mono text-[11px] text-foreground ring-1 ring-border/60"
                  >
                    {q}
                  </code>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground text-xs leading-relaxed">
                Eligibility criteria and search queries populate automatically when the Question agent enters Phase 3
                (Literature).
              </p>
            )}
          </div>
        </details>
      )}

      {/* 3. Flat academic bibliography & evidence list */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-heading font-semibold text-base text-foreground tracking-tight">
            Evidence cards &amp; screened reports
          </h3>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {reports.length + entries.length} items
          </span>
        </div>

        {reports.length === 0 && entries.length === 0 ? (
          <Empty>
            <EmptyTitle>{running ? "Question agent is working" : "No studies recorded yet"}</EmptyTitle>
            <EmptyDescription>
              Search for prior work, screen studies and extract evidence for your question.
            </EmptyDescription>
            {onStart && !running && <Button onClick={onStart}>Start literature review</Button>}
          </Empty>
        ) : (
          <ol className="divide-y divide-border/60 border-y border-border/60">
            {reports.map((r, idx) => (
              <li key={r.id ?? `rep-${idx}`} className="flex flex-col gap-2 py-4 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <span className="font-heading text-sm font-medium text-foreground">
                      {r.title || "Untitled study"}
                    </span>
                    {(r.year || r.venue || r.doi) && (
                      <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                        {[r.year, r.venue, r.doi].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 font-mono text-[11px]">
                    <span>{r.included === true ? "Included" : r.included === false ? "Excluded" : "Pending"}</span>
                    {r.stance && <span className="capitalize text-muted-foreground">{r.stance}</span>}
                    {r.verified ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="size-3" aria-hidden />
                        Verified
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Unchecked</span>
                    )}
                  </div>
                </div>
                {(r.quote || r.reason) && (
                  <blockquote className="border-l-2 border-border pl-3 text-foreground/85 italic leading-relaxed">
                    {r.quote ? "“" + r.quote + "”" : r.reason}
                  </blockquote>
                )}
              </li>
            ))}

            {entries.map((e, idx) => (
              <li key={e.id ?? `ev-${idx}`} className="flex flex-col gap-1.5 py-4 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <span className="font-medium text-foreground">{e.title || e.source || "Evidence entry"}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {[e.type, e.verification, e.stale ? "Outdated" : null].filter(Boolean).join(" · ")}
                  </span>
                </div>
                {e.text && <p className="text-foreground/85 leading-relaxed">{e.text}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </article>
  );
}
