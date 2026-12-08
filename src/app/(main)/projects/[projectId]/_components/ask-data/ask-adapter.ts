import type { ChatModelAdapter } from "@assistant-ui/react";
import { toast } from "sonner";

import { type DataAskAnswer, fetchDataAsk } from "@/lib/api/services/fetch-data-ask";
import { ApiError } from "@/types/api";

import type { AskMessageMeta } from "./ask-answer";

/** The backend's code for "no explorer/model is configured on this server". */
export const FORMULATOR_OFF = "FORMULATOR_OFF";

const FALLBACK_ERROR = "Could not get an answer from Data Formulator. Please try again.";

function answerText(answer: DataAskAnswer): string {
  if (answer.status === "error") return answer.message?.trim() ? answer.message : FALLBACK_ERROR;
  return answer.refined_goal?.trim() ? answer.refined_goal : "Here is what the data shows.";
}

function reply(text: string, answer?: DataAskAnswer) {
  const custom: AskMessageMeta = { answer: answer?.status === "ok" ? answer : undefined };
  return { content: [{ type: "text" as const, text }], metadata: { custom: { ...custom } } };
}

/**
 * Sends the latest question to the workspace's data endpoint and returns its answer. Nothing earlier in the thread is
 * sent: each question stands alone. A failure comes back as an assistant message, not a thrown error.
 */
export function createAskAdapter({
  projectId,
  workspaceId,
  onUnavailable,
}: {
  projectId: string;
  workspaceId: string;
  onUnavailable: () => void;
}): ChatModelAdapter {
  return {
    async run({ messages, abortSignal }) {
      const last = messages.findLast((message) => message.role === "user");
      const question = last?.content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n")
        .trim();
      if (!question) return reply("Ask a question about the data.");
      try {
        const result = await fetchDataAsk.ask(projectId, workspaceId, question, abortSignal);
        return reply(answerText(result.data), result.data);
      } catch (error) {
        if (abortSignal.aborted) throw error;
        const message = error instanceof ApiError && error.message ? error.message : FALLBACK_ERROR;
        if (error instanceof ApiError && error.code === FORMULATOR_OFF) onUnavailable();
        toast.error(message, { id: "ask-data-error" });
        return reply(message);
      }
    },
  };
}
