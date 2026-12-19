import { dswAgentChat } from "@/lib/api/services/dsw";
import { stageRuns } from "@/lib/api/services/stage-runs";

import { type QuestionRunSetup, RunSetupUncertainError, saveQuestionRunStep } from "./question-run-setup";

export const QUESTION_START_PROMPT =
  "Work through the question stage using the saved problem, scope, decisions and questions. " +
  "Use the accepted Data Card if linked, otherwise follow the literature-only search policy. " +
  "Propose questions if needed and pause for required decisions.";

export async function startQuestionAgent(
  projectId: string,
  workspaceId: string,
  runId: string,
  setup: QuestionRunSetup,
  checkpoint: () => void,
) {
  const sessions = await dswAgentChat.listSessions(projectId, workspaceId, undefined, runId);
  if (!sessions) throw new Error("Session history is unavailable. Agent start was not retried.");
  const assistants = sessions.filter((session) => session.role === "assistant" && session.workspace_id === workspaceId);
  // Session allocation happens before runtime creation. Only a recorded turn proves execution began.
  const turnIds = new Set(assistants.flatMap((session) => (session.turn_id ? [session.turn_id] : [])));
  let after = 0;
  let recordedStart = false;
  if (turnIds.size > 0) {
    for (;;) {
      const detail = (await stageRuns.detail(projectId, workspaceId, runId, after)).data;
      recordedStart = detail.records.some((record) => {
        if (record.kind !== "turn.started" || !record.payload || typeof record.payload !== "object") return false;
        const payload = record.payload as Record<string, unknown>;
        return (
          typeof payload.turn_id === "string" &&
          turnIds.has(payload.turn_id) &&
          payload.role !== "tutor" &&
          payload.role !== "critic"
        );
      });
      if (recordedStart || detail.next_after === null) break;
      if (detail.next_after <= after)
        throw new RunSetupUncertainError("Could not read the agent start record. Check Activity before retrying.");
      after = detail.next_after;
    }
  }
  if (recordedStart) {
    setup.saved.agent = JSON.stringify(QUESTION_START_PROMPT);
    delete setup.pending?.agent;
    checkpoint();
    return;
  }
  if (turnIds.size > 0 || assistants.some((session) => session.status !== "idle")) {
    throw new RunSetupUncertainError(
      "The session has a turn ID but no confirmed start record. Agent start is not confirmed; inspect Activity before retrying.",
    );
  }
  if (setup.pending?.agent)
    throw new RunSetupUncertainError(
      "Agent start has an unknown outcome. Check Activity before continuing; the start prompt was not sent again.",
    );
  const existing = assistants.at(-1);
  const session =
    existing ?? (await dswAgentChat.openSession(projectId, workspaceId, { mode: null, role: "assistant" }, runId)).data;
  await saveQuestionRunStep(
    setup,
    "agent",
    QUESTION_START_PROMPT,
    () => dswAgentChat.sendTurn(projectId, workspaceId, session.id, QUESTION_START_PROMPT, runId),
    async () => false,
    checkpoint,
  );
}
