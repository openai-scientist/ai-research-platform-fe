"use client";

import { useState } from "react";

import { ArrowLeftRight, ChevronDown } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useDswJob } from "@/hooks/use-dsw-job";
import { type CleanVersionItem, type CompareVersionsResult, dswVerifyCompare } from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import { dswTone } from "../../studio-tone";
import { ImpactView } from "../phase-5-treat/impact-view";
import { describeTreatError } from "../phase-5-treat/treat-errors";
import { versionLabel } from "../phase-5-treat/treat-model";
import { type CompareView, viewCompare } from "./verify-model";

function Question({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-xl border p-3.5" aria-label={title}>
      <h4 className="flex items-center gap-2 font-medium text-sm">
        <Badge
          variant="secondary"
          className={`inline-flex size-5 items-center justify-center rounded-full font-mono text-[11px] ${dswTone.analysis}`}
        >
          {n}
        </Badge>
        {title}
      </h4>
      {children}
    </section>
  );
}

function StepList({ title, steps }: { title: string; steps: string[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-muted-foreground text-xs">{title}</span>
      {steps.length === 0 ? (
        <span className="text-xs">No step only here</span>
      ) : (
        <ul className="flex flex-col gap-1">
          {steps.map((s) => (
            <li key={s} className="break-words rounded-md bg-muted/40 px-2 py-1 font-mono text-[11px]">
              {s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CompareResult({ view, aName, bName }: { view: CompareView; aName: string; bName: string }) {
  const side = (s: string) => (s === "a" ? aName : bName);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Question n={1} title="What differs?">
        <div className="grid gap-3 sm:grid-cols-2">
          <StepList title={`Only in ${aName}`} steps={view.onlyInA} />
          <StepList title={`Only in ${bName}`} steps={view.onlyInB} />
        </div>
      </Question>

      <Question n={2} title="How much does it change?">
        <ImpactView impact={view.impact} />
        <p className="text-[11px] text-muted-foreground">
          Measured on the exploration rows. A relation with the outcome is never compared here.
        </p>
      </Question>

      <Question n={3} title="Why was each step added?">
        {view.why.length === 0 ? (
          <p className="text-muted-foreground text-xs">No differing step has a recorded reason.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {view.why.map((w) => (
              <li key={`${w.side}:${w.step}`} className="flex min-w-0 flex-col gap-1 text-xs">
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {side(w.side)}
                  </Badge>
                  <span className="font-mono text-muted-foreground">{w.step}</span>
                </span>
                <span className="leading-relaxed">{w.reason || "No reason recorded."}</span>
                {w.findings.length > 0 && (
                  <span className="text-muted-foreground">
                    Answers{" "}
                    {w.findings
                      .map((f) => `${f.kind}${f.columns.length ? ` (${f.columns.join(", ")})` : ""}`)
                      .join(", ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Question>

      <Question n={4} title="Who approved it?">
        {view.who.length === 0 ? (
          <p className="text-muted-foreground text-xs">No differing step to attribute.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {view.who.map((w) => (
              <li key={`${w.side}:${w.step}`} className="flex min-w-0 flex-col gap-0.5 text-xs">
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {side(w.side)}
                  </Badge>
                  <span className="font-mono text-muted-foreground">{w.step}</span>
                </span>
                <span>
                  Proposed by {w.proposedBy ?? "unknown"} · {w.reviewer ? `approved by ${w.reviewer}` : "not reviewed"}
                  {w.reviewReason && <span className="text-muted-foreground"> · “{w.reviewReason}”</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Question>

      {view.text.length > 0 && (
        <Collapsible className="rounded-lg border px-3 py-2 text-xs">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="group w-full justify-between">
              Backend summary
              <ChevronDown className="group-data-[state=open]:rotate-180" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-3">
            <ul className="mt-2 flex flex-col gap-1 text-muted-foreground">
              {view.text.map((t) => (
                <li key={t} className="break-words">
                  {t}
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

export function ComparePanel({
  projectId,
  workspaceId,
  datasetId,
  versions,
  canWrite,
}: {
  projectId: string;
  workspaceId: string;
  datasetId?: string | null;
  versions: CleanVersionItem[];
  canWrite: boolean;
}) {
  const job = useDswJob<CompareVersionsResult>(projectId, workspaceId, { label: "Compare" });
  const [a, setA] = useState<string>("");
  const [b, setB] = useState<string>("");
  const [view, setView] = useState<{ view: CompareView; aName: string; bName: string } | null>(null);
  const [error, setError] = useState<StudioInlineError | null>(null);

  const sorted = [...versions].sort((x, y) => x.number - y.number);
  const name = (id: string) => {
    const found = versions.find((v) => v.id === id);
    return found ? versionLabel(found) : id;
  };

  const run = async () => {
    if (!canWrite || !a || !b || a === b || job.isRunning) return;
    setError(null);
    try {
      const result = await job.start(() => dswVerifyCompare.compareVersions(projectId, workspaceId, { a, b }));
      setView({ view: viewCompare(result), aName: name(a), bName: name(b) });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setError(describeTreatError(e, { area: "compare", projectId, datasetId }));
    }
  };

  const picker = (value: string, onChange: (v: string) => void, label: string, other: string) => (
    <Select value={value} onValueChange={onChange} disabled={job.isRunning}>
      <SelectTrigger size="sm" aria-label={label} className="w-full min-w-0 sm:w-44">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {sorted.map((v) => (
            <SelectItem key={v.id} value={v.id} disabled={v.id === other}>
              {versionLabel(v)} · {v.rows.toLocaleString("en-US")} rows
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );

  if (versions.length < 2) {
    return (
      <p className="text-muted-foreground text-sm">
        Comparing needs two clean versions. Approve a step in Treat to build the next one.
      </p>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {picker(a, setA, "Version A", b)}
        <ArrowLeftRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        {picker(b, setB, "Version B", a)}
        <Button
          type="button"
          size="sm"
          disabled={!canWrite || !a || !b || a === b || job.isRunning}
          onClick={() => void run()}
        >
          {job.isRunning && <Spinner data-icon="inline-start" />}
          Compare
        </Button>
        {!canWrite && <span className="text-muted-foreground text-xs">Only a writer can start a comparison.</span>}
      </div>
      {error && <StudioErrorAlert error={error} />}
      {job.isRunning && (
        <div className="flex flex-col gap-2" role="status" aria-label="Comparing versions">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      )}
      {!job.isRunning && view && <CompareResult {...view} />}
    </div>
  );
}
