import type { RunStart } from "@/lib/api/services/stage-runs";

import type { InitialResearchQuestion } from "../question-run-fields";
import type { QuestionRunSetup } from "./question-run-setup";

export interface QuestionRunDraft {
  version: 1;
  setup: QuestionRunSetup;
  form: {
    step: number;
    title: string;
    purpose: string;
    researchScope: string;
    decisionUse: string;
    answerA: string;
    answerB: string;
    initialQuestion: InitialResearchQuestion;
    questionSource: "dsw_link" | "literature_only";
    selectedLinkId: string;
    publicSources: "propose_first" | "search_allowed" | "selected_only";
    mode?: NonNullable<RunStart["mode"]> | null;
  };
}

export const questionRunDraftKey = (userId: string, projectId: string, workspaceId: string) =>
  `hsw-run-setup:v1:${userId}:${projectId}:${workspaceId}`;

export function readQuestionRunDraft(storage: Pick<Storage, "getItem">, key: string): QuestionRunDraft | null {
  const raw = storage.getItem(key);
  if (!raw) return null;
  const draft = JSON.parse(raw) as QuestionRunDraft;
  if (
    !draft ||
    draft.version !== 1 ||
    !draft.form ||
    !draft.setup ||
    !draft.setup.saved ||
    !draft.form.initialQuestion ||
    typeof draft.form.initialQuestion.text !== "string" ||
    !draft.form.initialQuestion.roles ||
    typeof draft.form.title !== "string" ||
    typeof draft.form.purpose !== "string" ||
    !Number.isInteger(draft.form.step) ||
    draft.form.step < 0 ||
    draft.form.step > 4
  ) {
    throw new Error("The saved run draft could not be read. Check Run history before creating another run.");
  }
  return draft;
}

export function writeQuestionRunDraft(storage: Pick<Storage, "setItem">, key: string, draft: QuestionRunDraft) {
  // Write before sending a mutation. If storage is unavailable, stop before the request.
  storage.setItem(key, JSON.stringify(draft));
}
