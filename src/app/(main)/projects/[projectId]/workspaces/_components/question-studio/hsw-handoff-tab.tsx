"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, Circle, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { invalidateHswWorkspace } from "@/hooks/use-hsw-workflow";
import {
  hswApi,
  type QuestionEvidenceResponse,
  type QuestionHandoffResponse,
  type QuestionPhaseKey,
  type QuestionPhasesResponse,
  type QuestionProgressResponse,
} from "@/lib/api/services/hsw";

import { ReadinessRingSvg } from "./hsw-visuals";

export function HswHandoffTab({
  evidence,
  onNavigate,
  projectId,
  workspaceId,
  canWrite,
  phases,
  progress,
  handoff,
}: {
  evidence: QuestionEvidenceResponse | undefined;
  onNavigate: (phase: QuestionPhaseKey) => void;
  projectId: string;
  workspaceId: string;
  canWrite: boolean;
  phases: QuestionPhasesResponse | undefined;
  progress: QuestionProgressResponse | undefined;
  handoff: QuestionHandoffResponse | undefined;
}) {
  const queryClient = useQueryClient();

  const phaseList = phases?.phases ?? [];
  const [selectedPhase, setSelectedPhase] = useState<string | null>(phaseList[0]?.key ?? "context");
  const [expanded, setExpanded] = useState(false);
  const [runningCritique, setRunningCritique] = useState(false);

  const questions = progress?.questions ?? [];
  const primaryQuestion = questions.find((q) => Boolean(q.chosen || q.chosen_by));
  const hypotheses = progress?.hypotheses ?? [];
  const entries = evidence?.entries ?? [];

  const allExits = useMemo(
    () =>
      phaseList.flatMap((p) =>
        (p.exit ?? []).map((e) => ({
          phaseKey: p.key,
          phase: p.name.split(":")[0] ?? p.key,
          key: e.key,
          description: e.description,
          met: e.met,
          guidance: e.guidance,
          why: e.why,
        })),
      ),
    [phaseList],
  );
  const metExits = allExits.filter((e) => e.met).length;

  const activePhaseKey = selectedPhase ?? phaseList[0]?.key ?? null;
  const filteredExits = useMemo(
    () => (activePhaseKey ? allExits.filter((e) => e.phaseKey === activePhaseKey) : allExits),
    [allExits, activePhaseKey],
  );

  const limitations = phases?.limitations ?? handoff?.limitations ?? [];
  const blockers = progress?.open_blockers ?? progress?.blockers;
  const handed = Boolean(handoff?.handed);
  const unseenRows = progress?.data?.held_out?.rows ?? null;

  const handleRunCritique = async () => {
    if (!canWrite || runningCritique) return;
    setRunningCritique(true);
    try {
      await hswApi.runCritique(projectId, workspaceId);
      toast.success("Independent critique completed.");
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not run independent critique.");
    } finally {
      setRunningCritique(false);
    }
  };

  return (
    <article className="@container flex w-full flex-col gap-6 bg-background px-5 py-5 sm:px-6">
      {/* 1. Soft Elevated Masthead + Interactive 7-Arc Readiness Ring SVG */}
      <header className="flex flex-col gap-5 rounded-2xl border border-border/70 bg-muted/20 p-5 @xl:flex-row @xl:items-center @xl:gap-6">
        <ReadinessRingSvg
          phases={phaseList}
          selectedPhase={activePhaseKey}
          onSelectPhase={(key) => {
            setSelectedPhase(key);
            setExpanded(true);
          }}
          metExits={metExits}
          totalExits={allExits.length}
        />

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
              Question Brief · {handed ? "Handed to Design" : "Draft Handoff Package"}
            </span>
            {canWrite && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-7 shrink-0 whitespace-nowrap bg-background"
                disabled={runningCritique}
                onClick={() => void handleRunCritique()}
              >
                {runningCritique ? <Spinner data-icon="inline-start" /> : <ShieldCheck data-icon="inline-start" />}
                {runningCritique ? "Running critique…" : "Run independent critique"}
              </Button>
            )}
          </div>

          <h2 className="font-heading text-lg font-semibold text-foreground tracking-tight leading-snug">
            {primaryQuestion
              ? primaryQuestion.text
              : "Select a primary research question to assemble the Experiment Design handoff brief."}
          </h2>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
            <span>
              Package:{" "}
              <strong className="font-medium text-foreground">
                {questions.length}Q · {hypotheses.length}H
              </strong>
            </span>
            <span>
              Holdout:{" "}
              <strong className="font-medium text-foreground">
                {unseenRows != null ? `${unseenRows} sealed rows` : "—"}
              </strong>
            </span>
            <span>
              Ceiling:{" "}
              <strong className="font-medium text-foreground capitalize">{progress?.data?.readiness ?? "—"}</strong>
            </span>
            <span>
              Reported blockers: <strong className="font-medium text-foreground">{blockers?.length ?? "—"}</strong>
            </span>
          </div>
        </div>
      </header>

      {metExits < allExits.length && (
        <section className="flex flex-col gap-3">
          <h3 className="font-semibold">What needs your attention</h3>
          <p className="text-muted-foreground text-sm">
            {allExits.length - metExits} requirements remain. Readiness tracks all requirements, including non-blocking
            ones.
          </p>
          {phaseList.map((phase) => {
            const open = phase.exit.filter((exit) => !exit.met);
            const next = open[0];
            if (!next) return null;
            return (
              <div key={phase.key} className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                <div className="min-w-48 flex-1 text-sm">
                  <p className="font-medium">
                    {phase.name.split(":")[0]} · {open.length} open
                  </p>
                  <p className="text-muted-foreground">{next.guidance || next.description || next.why}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (phase.key !== "handoff" && phase.key !== "critique") return onNavigate(phase.key);
                    setSelectedPhase(phase.key);
                    setExpanded(true);
                    requestAnimationFrame(() => document.getElementById("brief-requirements")?.scrollIntoView());
                  }}
                >
                  Review {phase.name.split(":")[0]}
                </Button>
              </div>
            );
          })}
        </section>
      )}
      {hypotheses.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">Hypotheses</h3>
          {hypotheses.map((h) => (
            <p key={h.id} className="text-sm">
              {h.rival && "Rival · "}
              {h.statement}
            </p>
          ))}
        </section>
      )}
      {entries.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">Evidence summary</h3>
          <p className="text-sm">
            {entries.filter((entry) => entry.verification === "verified" && !entry.stale).length} verified and current
            out of {entries.length} entries
          </p>
          <Button variant="outline" size="sm" className="self-start" onClick={() => onNavigate("literature")}>
            Review evidence
          </Button>
        </section>
      )}
      {phaseList.length > 0 && (
        <details id="brief-requirements" open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
          <summary className="mb-3 cursor-pointer font-medium">
            All requirements · {metExits}/{allExits.length} met
          </summary>
          <div className="flex flex-wrap items-center gap-1.5">
            {phaseList.map((p) => {
              const shortName = p.name.split(":")[0] ?? p.key;
              const phaseMet = p.exit.filter((e) => e.met).length;
              const isSelected = activePhaseKey === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedPhase(p.key)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors",
                    isSelected
                      ? "bg-foreground text-background font-medium"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span>
                    0{p.phase + 1} {shortName}
                  </span>
                  <span
                    className={cn("font-mono text-[10.5px] tabular-nums", isSelected ? "opacity-80" : "opacity-70")}
                  >
                    {phaseMet}/{p.exit.length}
                  </span>
                </button>
              );
            })}
          </div>

          <ol className="divide-y divide-border/60 border-y border-border/60">
            {filteredExits.map((c, idx) => (
              <motion.li
                key={`${c.phaseKey}:${c.key}:${idx}`}
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.22, delay: idx * 0.035, ease: [0.16, 1, 0.3, 1] }}
                className="flex items-start justify-between gap-4 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  {c.met ? (
                    <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                  ) : (
                    <Circle className="mt-1 size-3 shrink-0 text-muted-foreground/45" aria-hidden />
                  )}
                  <div className="min-w-0">
                    <span className="font-medium text-foreground">{c.description || c.why}</span>
                    {!c.met && c.guidance && <p className="text-muted-foreground">{c.guidance}</p>}
                  </div>
                </div>
                <span
                  className={cn(
                    "shrink-0 font-mono text-[11px]",
                    c.met ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground",
                  )}
                >
                  {c.met ? "Met" : "Open"}
                </span>
              </motion.li>
            ))}
          </ol>
        </details>
      )}

      {/* 3. Amber Left-Bordered Limitations Rail */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-heading font-semibold text-base text-foreground tracking-tight">
            Limits carried to Experiment Design
          </h3>
          <span className="rounded-full bg-amber-500/12 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-800 tabular-nums dark:text-amber-300">
            {limitations.length}
          </span>
        </div>

        {limitations.length === 0 && (phases?.summaries?.length ?? 0) === 0 ? (
          <p className="border-l-2 border-amber-500/45 pl-3.5 text-muted-foreground text-xs leading-relaxed">
            No limitations or phase handoff summaries recorded yet. Any unresolved check or scope caveat will appear
            here so Experiment Design inherits every constraint transparently.
          </p>
        ) : (
          <ul className="flex flex-col gap-2.5 text-xs">
            {limitations.map((raw, idx) => {
              const rec = raw as Record<string, unknown>;
              const text = String(rec.text ?? rec.reason ?? rec.summary ?? rec.message ?? "Recorded limitation");
              const source = String(rec.from ?? rec.phase ?? rec.kind ?? "study");
              return (
                <li key={`lim-${idx}`} className="border-l-2 border-amber-500/75 pl-3.5 leading-relaxed">
                  <span className="text-foreground/90">{text}</span>
                  <span className="ml-2 font-mono text-[10.5px] text-muted-foreground">({source})</span>
                </li>
              );
            })}
            {(phases?.summaries ?? []).map((s, idx) => (
              <li key={`sum-${s.phase}-${idx}`} className="border-l-2 border-border pl-3.5 leading-relaxed">
                <span className="mr-2 font-mono text-[10.5px] text-muted-foreground uppercase">{s.phase}:</span>
                <span className="text-foreground/90">{s.summary}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
