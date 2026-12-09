import type { ComponentType } from "react";

import { ComingNextPhase } from "./coming-next-phase";
import { IntakePhase } from "./phase-1-intake/intake-phase";
import { UnderstandPhase } from "./phase-2-understand/understand-phase";
import { SurveyPhase } from "./phase-3-survey";
import { DiagnosePhase } from "./phase-4-diagnose";
import { TreatPhase } from "./phase-5-treat";
import { VerifyPhase } from "./phase-7-verify";
import type { WorkflowPhaseNumber, WorkflowPhaseProps } from "./types";

/**
 * Central phase registry mapping workflow phase numbers (1–8) to their scene component.
 *
 * For workers building phases 3–8:
 * 1. Create your folder under `data-studio/workflow/phase-<n>-<slug>/`.
 * 2. Export a component accepting `WorkflowPhaseProps` (see `workflow/types.ts`).
 * 3. Replace the corresponding `ComingNextPhase` entry below with your component.
 */
export const PHASE_COMPONENTS: Record<WorkflowPhaseNumber, ComponentType<WorkflowPhaseProps>> = {
  1: IntakePhase,
  2: UnderstandPhase,
  3: SurveyPhase,
  4: DiagnosePhase,
  5: TreatPhase,
  6: ComingNextPhase,
  7: VerifyPhase,
  8: ComingNextPhase,
};
