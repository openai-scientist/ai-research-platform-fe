"use client";

import { useState } from "react";

import { cn } from "cn";
import { ChevronRight, FileText } from "lucide-react";

import { EmptyState } from "@/components/affectui/empty-state-clean";
import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

import { DraftAnswerText } from "../../../explore/_components/explore-live-activity";
import { DatasetResearchPackagePreview } from "./dataset-research-package-preview";
import type { DataSheetWorkspaceController } from "./sheet/use-data-sheet-workspace";
import { dswTone } from "./studio-tone";
import type { TimelineItem } from "./timeline-reducer";
import { PHASE_META_BY_KEY } from "./workflow/phase-status";
import type { WorkflowPhaseKey } from "./workflow/types";

export type View = "grid" | "report" | "card";
export function viewOf(phase?: WorkflowPhaseKey): View {
  return phase === "handoff" ? "card" : phase === "explore" || phase === "verify" ? "report" : "grid";
}

type ReportMode = "summary" | "log";

const INTERNAL_ID_TAG =
  /\s*\[(?:(?:finding|step|ver|version|datasetversion|check|artifact|doc|run|job)-[a-z0-9_-]+|column:[^\]]+)(?:\s*[;,]\s*(?:(?:finding|step|ver|version|datasetversion|check|artifact|doc|run|job)-[a-z0-9_-]+|column:[^\]]+))*\](?!\()/gi;

function cleanReportText(text: string): string {
  return text
    .replace(INTERNAL_ID_TAG, "")
    .replace(/[ \t]+([.,;:])/g, "$1")
    .trim();
}

function phaseChip(phase?: WorkflowPhaseKey | null): string | null {
  if (!phase) return null;
  const meta = PHASE_META_BY_KEY[phase];
  if (!meta) return null;
  const title = meta.key === "verify" ? "Validate" : meta.title;
  return `${String(meta.number).padStart(2, "0")} · ${title}`;
}

const numFmt = new Intl.NumberFormat("en-US");

function RunReportPanel({ items, sheet }: { items: TimelineItem[]; sheet: DataSheetWorkspaceController }) {
  const [mode, setMode] = useState<ReportMode>("summary");
  const reports = items.filter(
    (i) => i.kind === "critic_card" || i.kind === "agent_message" || i.kind === "decision_note",
  );

  // Group all entries by phase in chronological order for editorial document reading
  const sections: { key: string; label: string; entries: typeof reports }[] = [];
  for (const item of reports) {
    const label = phaseChip(item.phase) ?? "General";
    const last = sections.at(-1);
    if (last && last.label === label) {
      last.entries.push(item);
    } else {
      sections.push({ key: `${label}-${item.id}`, label, entries: [item] });
    }
  }

  const agentCount = reports.filter((i) => i.kind === "agent_message" && i.actor !== "critic").length;
  const criticCount = reports.filter((i) => i.kind === "critic_card" || i.actor === "critic").length;
  const milestoneCount = reports.filter((i) => i.kind === "decision_note").length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background px-5 py-6 sm:px-10 sm:py-8">
      <article className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        {/* Research-Run style dark editorial report hero banner (matches Image #11) */}
        <header className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 rounded-2xl bg-foreground px-6 py-5 text-background">
            <span className="font-mono text-[10.5px] uppercase tracking-widest opacity-65">
              Data preparation · Report
            </span>
            <h2 className="font-semibold text-xl leading-snug tracking-tight sm:text-2xl">
              {sheet.datasetInfo?.datasetName ?? "Workspace run report"}
            </h2>
            <dl className="grid grid-cols-2 gap-4 border-t border-background/15 pt-4 text-xs sm:grid-cols-5">
              <div>
                <dt className="text-[11px] opacity-65">Rows</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums">{numFmt.format(sheet.totalRows)}</dd>
              </div>
              <div>
                <dt className="text-[11px] opacity-65">Columns</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                  {sheet.columns.length || sheet.schema?.columns.length || 0}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] opacity-65">Holdout seal</dt>
                <dd className="mt-0.5 font-semibold">
                  {sheet.sealed ? (sheet.exploratoryOnly ? "Explore only" : "Sealed") : "Not sealed"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] opacity-65">Analyses</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                  {agentCount} · {criticCount} critic
                </dd>
              </div>
              <div>
                <dt className="text-[11px] opacity-65">Cleaning steps</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                  {sheet.sortedSteps.filter((s) => s.state === "approved").length} / {sheet.sortedSteps.length}
                </dd>
              </div>
            </dl>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-muted-foreground text-xs tabular-nums">
              {milestoneCount} recorded milestones across this run
            </p>
            {reports.length > 0 && (
              <SegmentedControl<ReportMode>
                aria-label="Report view"
                size="sm"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "summary", label: "Report" },
                  { value: "log", label: `Event log (${reports.length})` },
                ]}
              />
            )}
          </div>
        </header>

        {reports.length === 0 ? (
          <EmptyState
            icon={<FileText className={`size-5 ${dswTone.analysisIcon}`} />}
            title="No report entries yet"
            text="Analyses, phase summaries, and Skeptic reviews will assemble into a structured report here as the run progresses."
          />
        ) : mode === "log" ? (
          /* Dense, cardless chronological audit log */
          <ol className="divide-y border-y text-xs">
            {reports.map((item) => {
              const isCritic = item.actor === "critic" || item.kind === "critic_card";
              const isAgent = item.kind === "agent_message" && !isCritic;
              const phaseLabel = phaseChip(item.phase);
              const text =
                item.kind === "agent_message"
                  ? (cleanReportText(item.text).split("\n")[0] ?? "")
                  : cleanReportText(
                      [item.title, item.kind === "critic_card" ? item.subtitle : item.detail]
                        .filter(Boolean)
                        .join(" — "),
                    );
              return (
                <li key={item.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-3 py-2.5">
                  <span
                    className={cn(
                      "truncate font-mono text-[11px] font-medium",
                      isCritic ? dswTone.attentionIcon : isAgent ? dswTone.analysisIcon : "text-muted-foreground",
                    )}
                  >
                    {isCritic ? "Skeptic" : isAgent ? "Data agent" : "Steward"}
                  </span>
                  <div className="min-w-0">
                    <span className="text-foreground/90 leading-relaxed">{text}</span>
                    {phaseLabel && (
                      <span className="ml-2 font-mono text-[10.5px] text-muted-foreground">{phaseLabel}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          /* Editorial Research Report grouped by Phase — clean typography, margin quotes, collapsible events */
          <div className="flex flex-col gap-9">
            {sections.map((section) => {
              const analyses = section.entries.filter((e) => e.kind === "agent_message" && e.actor !== "critic");
              const summaries = section.entries.filter(
                (e) => e.kind === "decision_note" && /^summary of/i.test(e.title),
              );
              const criticVerdicts = section.entries.filter(
                (e) =>
                  (e.kind === "critic_card" || e.actor === "critic") &&
                  !(e.kind === "critic_card" && /^the critic is checking/i.test(e.title)),
              );
              const otherEvents = section.entries.filter(
                (e) => !analyses.includes(e) && !summaries.includes(e) && !criticVerdicts.includes(e),
              );

              if (
                analyses.length === 0 &&
                summaries.length === 0 &&
                criticVerdicts.length === 0 &&
                otherEvents.length === 0
              ) {
                return null;
              }

              return (
                <section key={section.key} className="flex flex-col gap-4">
                  <div className="flex items-baseline justify-between gap-2 border-b pb-1.5">
                    <h3 className="font-mono font-semibold text-xs text-foreground uppercase tracking-wider">
                      {section.label}
                    </h3>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {section.entries.length} {section.entries.length === 1 ? "entry" : "entries"}
                    </span>
                  </div>

                  {/* Phase summary lead */}
                  {summaries.map((s) => {
                    const detail = s.kind === "decision_note" ? cleanReportText(s.detail ?? "") : "";
                    if (!detail) return null;
                    return (
                      <p key={s.id} className="text-muted-foreground text-sm leading-relaxed">
                        {detail}
                      </p>
                    );
                  })}

                  {/* Main Data agent prose / tables */}
                  {analyses.map((a) =>
                    a.kind === "agent_message" ? (
                      <div key={a.id} className="min-w-0 text-sm">
                        <DraftAnswerText text={cleanReportText(a.text)} writing={false} animate={false} />
                      </div>
                    ) : null,
                  )}

                  {/* Skeptic review notes as quiet editorial margin callouts */}
                  {criticVerdicts.length > 0 && (
                    <div className="flex flex-col gap-2">
                      {criticVerdicts.map((c) => {
                        const body =
                          c.kind === "agent_message"
                            ? cleanReportText(c.text)
                            : cleanReportText(
                                [c.title, c.kind === "critic_card" ? c.subtitle : c.detail].filter(Boolean).join(" — "),
                              );
                        return (
                          <blockquote
                            key={c.id}
                            className="border-l-2 border-amber-500/60 pl-3.5 text-muted-foreground text-xs leading-relaxed"
                          >
                            <span className={`mr-1.5 font-semibold ${dswTone.attentionIcon}`}>Skeptic review:</span>
                            <span className="text-foreground/85">{body}</span>
                          </blockquote>
                        );
                      })}
                    </div>
                  )}

                  {/* Quiet collapsible trail for minor milestones */}
                  {otherEvents.length > 0 && (
                    <Collapsible className="group">
                      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground text-xs transition-colors hover:text-foreground">
                        <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
                        <span>
                          {otherEvents.length} recorded {otherEvents.length === 1 ? "event" : "events"}
                        </span>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <ul className="mt-2 flex flex-col gap-1 border-l pl-3 text-muted-foreground text-xs">
                          {otherEvents.map((ev) => (
                            <li key={ev.id} className="leading-relaxed">
                              <span className="font-medium text-foreground/80">
                                {ev.kind === "agent_message" ? "Note" : cleanReportText(ev.title)}
                              </span>
                              {ev.kind === "decision_note" && ev.detail ? (
                                <span> — {cleanReportText(ev.detail)}</span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </article>
    </div>
  );
}

function DataCardPanel({
  sheet,
  items,
  version,
}: {
  sheet: DataSheetWorkspaceController;
  items: TimelineItem[];
  version?: string;
}) {
  return <DatasetResearchPackagePreview sheet={sheet} items={items} version={version} />;
}

export function RunEditor({
  sheet,
  items,
  view,
  version,
  children,
}: {
  sheet: DataSheetWorkspaceController;
  items: TimelineItem[];
  view: View;
  version?: string;
  children: React.ReactNode;
}) {
  if (view === "report") return <RunReportPanel items={items} sheet={sheet} />;
  if (view === "card") return <DataCardPanel sheet={sheet} items={items} version={version} />;
  return children;
}
