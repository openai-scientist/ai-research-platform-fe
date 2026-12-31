import { submitWorkspaceTurn } from "@/hooks/workspace-turn";
import { type ApprovalDecisionInput, dswAgentChat } from "@/lib/api/services/dsw/agent-chat";
import type { StudyRecordItem } from "@/lib/api/services/fetch-design";

/** Where the person's own words end in a question: what they had open follows. */
export const SCREEN = "\n\n<screen>";

/** The first words of a turn the platform starts by itself: their text is written for the model. */
export const PLATFORM = "[platform]";

/** The assistant of one Run: the Design and Execution studios ask it, and answer it, through the same calls. */
export function runConversation({
  projectId,
  workspaceId,
  runId,
  asked,
  confirm,
}: {
  projectId: string;
  workspaceId: string;
  runId: string;
  /** The session the platform's own turns run in, so that the answer knows what was found. */
  asked: string | null;
  confirm(what: string): Promise<boolean>;
}) {
  const sessions = async () => (await dswAgentChat.listSessions(projectId, workspaceId, undefined, runId)) ?? [];
  return {
    /** Sends a question with what the person has open; answers with the turn that takes it. */
    ask: async (text: string, view: string | null): Promise<string> => {
      const all = (await sessions()).filter((s) => s.role === "assistant");
      const session =
        all.find((s) => s.id === asked) ??
        all.at(0) ??
        (await dswAgentChat.openSession(projectId, workspaceId, { role: "assistant" }, runId)).data;
      // a new turn when the session is idle; a message only into a turn that is running
      let turn = session.turn_id;
      await submitWorkspaceTurn({
        projectId,
        workspaceId,
        runId,
        sessionId: session.id,
        text: view ? `${text}${SCREEN}\n${view}\n</screen>` : text,
        startOnly: false,
        running: session.status === "running",
        signal: new AbortController().signal,
        sync: (_, turnId) => {
          turn = turnId ?? turn;
        },
      });
      return turn ?? "";
    },
    /** Answers what the assistant waits for. False: the person cancelled and nothing was sent. */
    answer: async (
      record: StudyRecordItem,
      decision: ApprovalDecisionInput,
      /** The person agreed to send it: it is on its way. */
      sending?: () => void,
    ): Promise<boolean> => {
      let what = decision.approve ? "an approval of what the assistant asked for" : "a rejection";
      if (decision.response) what = "an answer to the assistant";
      if (!(await confirm(what))) return false;
      sending?.();
      const session =
        typeof record.payload.session_id === "string"
          ? record.payload.session_id
          : (await sessions()).find((s) => s.turn_id === String(record.payload.turn_id))?.id;
      if (!session) throw new Error("This question no longer waits for you.");
      await dswAgentChat.decideApprovals(projectId, workspaceId, session, [decision], runId);
      return true;
    },
  };
}

export type RunConversation = ReturnType<typeof runConversation>;
