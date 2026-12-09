"use client";

import { AlertTriangle, ArrowRight, CheckCircle2, CircleDashed, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { DataProgressResponse } from "@/lib/api/services/dsw";

import type { WorkflowPhaseNumber } from "../types";
import type { CleanConditionItem, CleanConditionStatus } from "./diagnose-model";

const CONDITION_BADGE: Record<CleanConditionStatus, { label: string; className: string }> = {
  met: {
    label: "Met",
    className: "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
  },
  needs_action: {
    label: "Needs you",
    className: "border-amber-600/35 bg-amber-500/15 text-amber-900 dark:text-amber-200",
  },
  pending_verify: {
    label: "Phase 7",
    className: "text-muted-foreground",
  },
};

function ConditionIcon({ status }: { status: CleanConditionStatus }) {
  if (status === "met") {
    return (
      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
    );
  }
  if (status === "needs_action") {
    return <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />;
  }
  return <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

export function CleanConditionsCard({
  conditions,
  progress,
  onSelectPhase,
}: {
  conditions: CleanConditionItem[];
  progress: DataProgressResponse;
  onSelectPhase: (phase: WorkflowPhaseNumber) => void;
}) {
  const metCount = conditions.filter((c) => c.status === "met").length;
  const percent = Math.round((metCount / conditions.length) * 100);
  const readiness = progress.readiness;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
            <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Distance to “Clean” (5 verifiable conditions)</span>
            <Badge
              variant="outline"
              className={
                metCount === conditions.length
                  ? "border-emerald-600/30 bg-emerald-500/12 font-mono text-[11px] text-emerald-800 dark:text-emerald-300"
                  : "border-amber-600/35 bg-amber-500/15 font-mono text-[11px] text-amber-900 dark:text-amber-200"
              }
            >
              {metCount} / {conditions.length} met
            </Badge>
            {readiness && (
              <Badge variant="secondary" className="text-[11px] capitalize">
                Readiness: {readiness.level}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            “Clean” is always tied to a version, a check-suite run, and explicit limitations across five code-checked
            conditions.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" variant="outline" size="xs" onClick={() => onSelectPhase(5)}>
            Treat (Phase 5)
            <ArrowRight data-icon="inline-end" />
          </Button>
          <Button type="button" variant="outline" size="xs" onClick={() => onSelectPhase(7)}>
            Verify (Phase 7)
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        <Progress value={percent} aria-label={`${metCount} of ${conditions.length} clean-data conditions met`} />

        {progress.label && (
          <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs">
            <span className="font-medium text-muted-foreground">Latest quality label: </span>
            <span className="text-foreground">{progress.label}</span>
          </div>
        )}

        <ol className="grid grid-cols-1 gap-2 lg:grid-cols-5">
          {conditions.map((cond) => {
            const badge = CONDITION_BADGE[cond.status];
            return (
              <li
                key={cond.key}
                className="flex flex-col justify-between gap-2 rounded-lg border bg-background/60 p-2.5"
              >
                <div className="flex items-start gap-2">
                  <ConditionIcon status={cond.status} />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-medium text-foreground text-xs leading-snug">
                        {cond.number}. {cond.title}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">{cond.detail}</p>
                  </div>
                </div>
                <div>
                  <Badge variant="outline" className={`text-[10px] ${badge.className}`}>
                    {badge.label}
                  </Badge>
                </div>
              </li>
            );
          })}
        </ol>

        {readiness && readiness.levels.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t pt-2.5 text-xs">
            <span className="text-muted-foreground">Readiness gates:</span>
            {readiness.levels.map((lvl) => (
              <Badge
                key={lvl.level}
                variant="outline"
                className={
                  lvl.reached
                    ? "border-emerald-600/30 bg-emerald-500/12 capitalize text-emerald-800 dark:text-emerald-300"
                    : "capitalize text-muted-foreground"
                }
                title={lvl.conditions.map((c) => `${c.holds ? "✓" : "○"} ${c.name}: ${c.why}`).join("\n")}
              >
                {lvl.reached ? "✓ " : "○ "}
                {lvl.level}
              </Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
