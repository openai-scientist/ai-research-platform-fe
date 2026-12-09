import type { ComponentType } from "react";

import { ChoosePhase } from "./phase-0-choose";
import { IntakePhase } from "./phase-1-intake/intake-phase";
import { UnderstandPhase } from "./phase-2-understand/understand-phase";
import { SurveyPhase } from "./phase-3-survey";
import { DiagnosePhase } from "./phase-4-diagnose";
import { TreatPhase } from "./phase-5-treat";
import { EdaPhase } from "./phase-6-eda";
import { VerifyPhase } from "./phase-7-verify";
import { HandoffPhase } from "./phase-8-handoff";
import type { WorkflowPhaseKey, WorkflowPhaseProps } from "./types";

/**
 * Central phase registry mapping the 9 backend data-stage phase keys (`logos_data.handoff.PHASES`)
 * to their canvas view components:
 * - `choose`: direct Add data flow + schema preview + agent catalogue search/choice path
 * - `intake`: Tier 1 table hashes, parameters, study purpose & seal decision
 * - `understand`: column dictionary, roles, unit of observation, context & source documents
 * - `survey`: whole-table check suite run, column profiles & findings list
 * - `diagnose`: findings classification (error / signal / unknown), coverage card & critique
 * - `treat`: cleaning step proposals, impact previews, approvals & clean versions
 * - `explore`: EDA visual story + prediction-gated outcome relation view
 * - `verify`: clean-process verification, version comparison & independent critique
 * - `handoff`: timing questions, purpose views, readiness & publishing
 */
export const PHASE_COMPONENTS: Record<WorkflowPhaseKey, ComponentType<WorkflowPhaseProps>> = {
  choose: ChoosePhase,
  intake: IntakePhase,
  understand: UnderstandPhase,
  survey: SurveyPhase,
  diagnose: DiagnosePhase,
  treat: TreatPhase,
  explore: EdaPhase,
  verify: VerifyPhase,
  handoff: HandoffPhase,
};
