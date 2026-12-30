import { type AgentSessionItem, dswAgentChat } from "@/lib/api/services/dsw";
import { ApiError } from "@/types/api";

interface TurnRequest {
  projectId: string;
  workspaceId: string;
  sessionId: string;
  runId: string | null;
  text: string;
  startOnly: boolean;
  running: boolean;
  signal: AbortSignal;
  sync: (status: AgentSessionItem["status"], turnId: string | null) => void;
}

/** Only switch endpoints after an explicit rejection. A network failure may follow a successful write. */
export async function submitWorkspaceTurn(request: TurnRequest) {
  const { projectId, workspaceId, sessionId, runId, text, startOnly, signal, sync } = request;
  const queue = () => dswAgentChat.sendMessage(projectId, workspaceId, sessionId, text, runId);
  const start = async () => {
    const { data } = await dswAgentChat.sendTurn(projectId, workspaceId, sessionId, text, runId);
    sync("running", data.turn_id);
  };
  const refresh = async () => {
    const sessions = await dswAgentChat.listSessions(projectId, workspaceId, signal, runId);
    const session = sessions?.find((item) => item.id === sessionId && item.workspace_id === workspaceId);
    if (session && !signal.aborted) sync(session.status, session.turn_id);
    return session;
  };

  if (signal.aborted) return;
  if (request.running) {
    if (startOnly) return;
    try {
      await queue();
      return;
    } catch (err) {
      if (!(err instanceof ApiError && err.code === "NOT_RUNNING")) throw err;
    }
  }

  if (signal.aborted) return;
  try {
    await start();
  } catch (err) {
    if (!(err instanceof ApiError && err.code === "SESSION_BUSY")) throw err;
    const session = await refresh();
    if (signal.aborted) return;
    if (!session) throw err;
    // A second Start must never enqueue the default prompt, even if the first turn has since finished.
    if (startOnly) return;
    if (session.status === "idle") return start();
    if (session.status !== "running") throw err;
    try {
      await queue();
    } catch (queueError) {
      if (!(queueError instanceof ApiError && queueError.code === "NOT_RUNNING")) throw queueError;
      const latest = await refresh();
      if (signal.aborted) return;
      if (latest?.status !== "idle") throw queueError;
      await start();
    }
  }
}
