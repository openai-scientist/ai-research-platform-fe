"use client";

import { useCallback, useEffect, useRef } from "react";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useWorkspaceStream } from "@/hooks/use-workspace-stream";
import { dswAgentChat } from "@/lib/api/services/dsw/agent-chat";
import { fetchExecution } from "@/lib/api/services/fetch-execution";

import { anyRunning } from "./execution-model";

/** Records after which the state or the steps may read differently. */
const CHANGES = [
  "execution.",
  "turn.",
  "workspace.ready",
  "workspace.continued",
  "object.committed",
  "approval.",
  "run.finished",
];
const POLL = 5000;

/** One Execution Run as the server tells it, kept current by the study record with a poll to fall back on. */
export function useExecution({
  projectId,
  workspaceId,
  runId,
  open,
}: {
  projectId: string;
  workspaceId: string;
  runId: string;
  /** The run is not finished: things may still change. */
  open: boolean;
}) {
  const client = useQueryClient();
  const key = ["execution", projectId, workspaceId, runId];

  const sessions = useQuery({
    queryKey: [...key, "sessions"],
    queryFn: ({ signal }) => dswAgentChat.listSessions(projectId, workspaceId, signal, runId),
    refetchInterval: (query) => (open && query.state.data?.some((s) => s.status !== "idle") ? POLL : false),
  });
  const busy = sessions.data?.some((s) => s.status === "running") ?? false;
  const state = useQuery({
    queryKey: [...key, "state"],
    queryFn: ({ signal }) => fetchExecution.state(projectId, workspaceId, runId, signal),
    refetchInterval: (query) => (open && (busy || anyRunning(query.state.data)) ? POLL : false),
  });
  const running = busy || anyRunning(state.data);
  const phases = useQuery({
    queryKey: [...key, "phases"],
    queryFn: ({ signal }) => fetchExecution.phases(projectId, workspaceId, runId, signal),
    refetchInterval: open && running ? POLL : false,
  });
  const family = state.data?.family;
  const contents = useQuery({
    queryKey: [...key, "contents"],
    queryFn: ({ signal }) => fetchExecution.contents(projectId, workspaceId, runId, signal),
    enabled: Boolean(family),
  });
  const held = useQuery({
    queryKey: [...key, "ready"],
    queryFn: ({ signal }) => fetchExecution.ready(projectId, workspaceId, runId, signal),
    enabled: open && Boolean(family),
  });

  const refresh = useCallback(
    () => client.invalidateQueries({ queryKey: ["execution", projectId, workspaceId, runId] }),
    [client, projectId, workspaceId, runId],
  );
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // the studio is read only by the run itself, which is held apart from what Execution says of it
  const refreshRun = useCallback(
    () =>
      Promise.all(
        [
          ["stage-run-detail", projectId, workspaceId, runId],
          ["stage-history", projectId],
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      ),
    [client, projectId, workspaceId, runId],
  );
  const stream = useWorkspaceStream(fetchExecution.streamUrl(projectId, workspaceId, runId), (record) => {
    if (record.kind === "run.finished" && open) void refreshRun();
    if (!CHANGES.some((kind) => record.kind.startsWith(kind))) return;
    // the history arrives record by record: one refetch once it has gone quiet
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void refresh(), 600);
  });

  return { state, phases, contents, sessions, held, stream, refresh, refreshRun };
}
