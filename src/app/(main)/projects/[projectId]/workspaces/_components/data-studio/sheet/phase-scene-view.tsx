"use client";

import { FileQuestion, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";

import type { LiveAgentChoreography } from "./live-agent-choreography";
import { DiagnoseScene } from "./scenes/diagnose-scene";
import { ExploreScene } from "./scenes/explore-scene";
import { HandoffScene } from "./scenes/handoff-scene";
import { SurveyScene } from "./scenes/survey-scene";
import { TreatScene } from "./scenes/treat-scene";
import { VerifyScene } from "./scenes/verify-scene";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

/**
 * Data Studio V2 visual scenes for Phases 4–9 (Survey, Diagnose, Treat, Explore, Validate, Handoff).
 * Backed by the consolidated `GET .../data/studio-summary?run_id=...` read model while keeping
 * full interactive approval, comparison, inspection, and live-agent capabilities.
 */
export function PhaseSceneView({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable: (column: string) => void;
}) {
  const { activePhase } = controller;

  // The reason is already in a toast. Counts and charts would read as zeros here, which is not what the run found.
  if (controller.resultsUnavailable) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileQuestion />
          </EmptyMedia>
          <EmptyTitle>The results of this step are not available right now</EmptyTitle>
          <EmptyDescription>
            What this run found is still saved. It could not be opened, so no numbers are shown.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" variant="outline" disabled={controller.retryingResults} onClick={controller.retryResults}>
            {controller.retryingResults ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
            Try again
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  if (activePhase === "survey") {
    return (
      <SurveyScene controller={controller} liveAgent={liveAgent} onInspectColumnInTable={onInspectColumnInTable} />
    );
  }
  if (activePhase === "diagnose") {
    return (
      <DiagnoseScene controller={controller} liveAgent={liveAgent} onInspectColumnInTable={onInspectColumnInTable} />
    );
  }
  if (activePhase === "treat") {
    return <TreatScene controller={controller} liveAgent={liveAgent} onInspectColumnInTable={onInspectColumnInTable} />;
  }
  if (activePhase === "explore") {
    return <ExploreScene controller={controller} liveAgent={liveAgent} />;
  }
  if (activePhase === "verify") {
    return <VerifyScene controller={controller} liveAgent={liveAgent} />;
  }
  if (activePhase === "handoff") {
    return (
      <HandoffScene controller={controller} liveAgent={liveAgent} onInspectColumnInTable={onInspectColumnInTable} />
    );
  }
  return null;
}
