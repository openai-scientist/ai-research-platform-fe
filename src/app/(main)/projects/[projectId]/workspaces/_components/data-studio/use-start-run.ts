"use client";

import { useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { useCreateWorkspaceMutation } from "@/hooks/use-workspaces-query";
import { type AgentMode, dswAgentChat } from "@/lib/api/services/dsw";
import { fetchDataAsk, formatJobErrorMessage } from "@/lib/api/services/fetch-data-ask";
import { projectRefOf } from "@/lib/projects/project-ref";
import { workspaceUrl } from "@/lib/projects/project-url";

import { runName } from "./data-runs";
import { recordStart } from "./run-adapter";
import { rememberSeal } from "./workspace-adapter";

export interface StartRunInput {
  workspaceId: string;
  goal: string;
  mode: AgentMode;
  /** Platform dataset version the run reads. */
  versionId: string;
  versionLabel: string;
}

/**
 * Creates a run record under the workspace, takes the workspace's dataset version in and gives Steward the goal.
 * Backend gap: the API has no run entity, so a run is a new workspace record that repeats intake on the version.
 */
export function useStartRun(projectId: string) {
  const router = useRouter();
  const client = useQueryClient();
  const create = useCreateWorkspaceMutation(projectId);
  const [busy, setBusy] = useState("");
  const pending = useRef<AbortController | null>(null);

  const start = async (input: StartRunInput) => {
    if (pending.current) return null;
    const request = new AbortController();
    pending.current = request;
    setBusy("Creating run…");
    let href: string | undefined;
    try {
      const run = await create.mutateAsync({
        kind: "data",
        name: runName(input.workspaceId, input.goal.split("\n")[0].slice(0, 120)),
      });
      recordStart(run.id);
      href = workspaceUrl(projectRefOf(projectId), run.id);
      setBusy("Reading " + input.versionLabel + "…");
      const { data: job } = await fetchDataAsk.runChecks(projectId, run.id, {
        dataset_version_id: input.versionId,
        outcome: null,
      });
      const finished = await fetchDataAsk.waitForJob(projectId, run.id, job.id, request.signal);
      if (finished.status === "failed") throw new Error(formatJobErrorMessage(finished));
      rememberSeal(projectId, run.id, input.versionId, finished.result);
      await invalidateDswWorkspace(client, projectId, run.id);
      setBusy("Starting Steward…");
      const { data: session } = await dswAgentChat.openSession(projectId, run.id, { mode: input.mode });
      await dswAgentChat.sendTurn(projectId, run.id, session.id, input.goal);
      router.push(href);
      return run.id;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not start the run.";
      const target = href;
      toast.error(
        message,
        target ? { action: { label: "Continue in the same run", onClick: () => router.push(target) } } : undefined,
      );
      return null;
    } finally {
      pending.current = null;
      setBusy("");
    }
  };
  return { start, busy };
}
