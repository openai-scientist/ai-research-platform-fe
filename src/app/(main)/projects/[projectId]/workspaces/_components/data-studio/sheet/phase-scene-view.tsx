"use client";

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
