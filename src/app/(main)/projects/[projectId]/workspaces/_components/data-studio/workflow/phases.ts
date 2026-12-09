import type { ComponentType } from "react";

import { IntakePhase } from "./phase-1-intake/intake-phase";
import { UnderstandPhase } from "./phase-2-understand/understand-phase";
import { SurveyPhase } from "./phase-3-survey";
import { DiagnosePhase } from "./phase-4-diagnose";
import { TreatPhase } from "./phase-5-treat";
import { EdaPhase } from "./phase-6-eda";
import { VerifyPhase } from "./phase-7-verify";
import { HandoffPhase } from "./phase-8-handoff";
import type { WorkflowPhaseNumber, WorkflowPhaseProps } from "./types";

/**
 * Central phase registry mapping workflow phase numbers (1–8) to their scene component.
 *
 * For workers building phases 3–8:
 * 1. Create your folder under `data-studio/workflow/phase-<n>-<slug>/`.
 * 2. Export a component accepting `WorkflowPhaseProps` (see `workflow/types.ts`).
 * 3. Register it below (every phase 1-8 is now implemented).
 */
export const PHASE_COMPONENTS: Record<WorkflowPhaseNumber, ComponentType<WorkflowPhaseProps>> = {
  1: IntakePhase,
  2: UnderstandPhase,
  3: SurveyPhase,
  4: DiagnosePhase,
  5: TreatPhase,
  6: EdaPhase,
  7: VerifyPhase,
  8: HandoffPhase,
};
