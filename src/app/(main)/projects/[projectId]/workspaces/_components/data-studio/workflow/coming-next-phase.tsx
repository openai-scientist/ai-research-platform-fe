"use client";

import { Clock, Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

import { PHASE_META_BY_NUMBER } from "./phase-status";
import type { WorkflowPhaseProps } from "./types";

/**
 * Placeholder component for phases 3–8 until their dedicated phase modules replace their entries in `phases.ts`.
 * Displays live summary counts from `GET /data/progress` alongside what the phase will show next.
 */
export function ComingNextPhase({ phaseState, phaseItem, onSelectPhase, onOpenSeal }: WorkflowPhaseProps) {
  const meta = PHASE_META_BY_NUMBER[phaseState.phase];
  const isBlockedBySeal = phaseState.status === "blocked_by_seal";
  const exits = phaseItem?.exit ?? [];

  return (
    <div className="flex flex-col gap-4">
      {isBlockedBySeal && (
        <Card className="border-amber-500/35 bg-amber-500/5">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-1">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Lock className="size-4 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                Blocked by seal decision
              </CardTitle>
              <CardDescription>
                Decide how confirmation rows are sealed in Phase 1 (Intake) before opening outcome relations here.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase(1)}>
                Go to Intake
              </Button>
              <Button type="button" size="xs" onClick={onOpenSeal}>
                Decide seal
              </Button>
            </div>
          </CardHeader>
        </Card>
      )}

      <Card className="border-dashed">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="gap-1">
              <Clock className="size-3" aria-hidden="true" />
              Coming next
            </Badge>
            <span className="font-mono text-muted-foreground text-xs">{phaseState.summary}</span>
          </div>
          <CardTitle className="text-base">{meta.title}</CardTitle>
          {meta.comingNextIntro && <CardDescription>{meta.comingNextIntro}</CardDescription>}
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {meta.comingNextItems && meta.comingNextItems.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="font-medium text-foreground text-xs">What this phase will show</span>
              <ul className="flex list-disc flex-col gap-1.5 pl-4 text-muted-foreground text-xs leading-relaxed">
                {meta.comingNextItems.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {exits.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/25 p-3 text-xs">
              <span className="font-medium text-foreground">Tracked exit conditions (live from progress)</span>
              <ul className="flex flex-col gap-1 text-muted-foreground">
                {exits.map((cond) => (
                  <li key={cond.key} className="flex items-center justify-between gap-2">
                    <span>{cond.text}</span>
                    <Badge variant={cond.met ? "secondary" : "outline"} className="shrink-0 text-[10px]">
                      {cond.met ? "Met" : "Pending"}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
