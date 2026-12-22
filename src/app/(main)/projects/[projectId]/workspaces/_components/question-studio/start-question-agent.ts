import { dswAgentChat } from "@/lib/api/services/dsw";
import { stageRuns } from "@/lib/api/services/stage-runs";

import { type QuestionRunSetup, RunSetupUncertainError, saveQuestionRunStep } from "./question-run-setup";

export const QUESTION_START_PROMPT =
  "Work through the question stage using the saved problem, scope, decisions and questions. " +
  "Use the accepted Data Card if linked, otherwise follow the literature-only search policy. " +
  "Propose questions if needed and pause for required decisions.";

/** The families a question may have before a person confirms what the data is about (core
 * `WITHOUT_DOMAIN`): any other is refused until the Context step settles the domain. */
export const FAMILIES_WITHOUT_DOMAIN: ReadonlySet<string> = new Set(["describe", "explore", "structure"]);

/** The start prompt, carrying the researcher's starting question when it could not be saved yet:
 * the agent proposes it once the stage accepts it. */
export function questionStartPrompt(
  held?: { text: string; family: string; targets: Record<string, string[]>; reason: string } | null,
): string {
  if (!held) return QUESTION_START_PROMPT;
  const roles = Object.entries(held.targets)
    .filter(([, columns]) => columns.length > 0)
    .map(([role, columns]) => `${role}: ${columns.join(", ")}`)
    .join("; ");
  return (
    `${QUESTION_START_PROMPT} The researcher's starting question could not be saved yet (${held.reason}): ` +
    `"${held.text}" (${held.family}${roles ? `; ${roles}` : ""}). Propose it as their question as soon as ` +
    "the stage accepts it, keeping its words and columns, and say so when you do."
  );
}

export async function startQuestionAgent(
  projectId: string,
  workspaceId: string,
  runId: string,
  setup: QuestionRunSetup,
  checkpoint: () => void,
  prompt: string = QUESTION_START_PROMPT,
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
    setup.saved.agent = JSON.stringify(prompt);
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
    prompt,
    () => dswAgentChat.sendTurn(projectId, workspaceId, session.id, prompt, runId),
    async () => false,
    checkpoint,
  );
}
