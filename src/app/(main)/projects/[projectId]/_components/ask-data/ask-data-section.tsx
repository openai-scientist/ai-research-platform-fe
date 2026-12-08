"use client";

import { useCallback, useMemo, useState } from "react";

import { AssistantRuntimeProvider, useLocalRuntime } from "@assistant-ui/react";
import { MessageSquarePlus } from "lucide-react";

import { Thread } from "@/components/assistant-ui/thread";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useDataWorkspacesQuery } from "@/hooks/use-data-workspaces-query";

import type { WorkspaceProps } from "../workspace-ui";
import { affectTheme } from "./affect-theme";
import { createAskAdapter } from "./ask-adapter";
import { AssistantAnswer } from "./ask-answer";

const SUGGESTIONS = [
  "How many rows are in each group?",
  "What is the distribution of the outcome column?",
  "Which columns have the most missing values?",
  "Show the average of each numeric column by group.",
];
const PENDING_PHASES = ["Reading the table", "Writing the query", "Running it", "Drawing the chart"];

function AskThread({
  projectId,
  workspaceId,
  disabledReason,
  onUnavailable,
}: {
  projectId: string;
  workspaceId: string;
  disabledReason: string | null;
  onUnavailable: () => void;
}) {
  const adapter = useMemo(
    () => createAskAdapter({ projectId, workspaceId, onUnavailable }),
    [projectId, workspaceId, onUnavailable],
  );
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread
        welcomeTitle="Ask your data"
        welcomeDescription="Ask a question in plain words. You get the table, a chart, and the code that produced them."
        suggestions={SUGGESTIONS}
        placeholder="Ask a question about this data…"
        pendingPhases={PENDING_PHASES}
        AssistantExtras={AssistantAnswer}
        disabledReason={disabledReason}
      />
    </AssistantRuntimeProvider>
  );
}

export function AskDataSection({ project, canWrite }: WorkspaceProps) {
  const query = useDataWorkspacesQuery(project.id);
  const [picked, setPicked] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  // A new key starts a fresh conversation.
  const [session, setSession] = useState(0);
  const markOffline = useCallback(() => setOffline(true), []);

  const workspaces = query.data ?? [];
  const workspace = workspaces.find((item) => item.id === picked) ?? workspaces[0];

  if (query.isPending) return <Skeleton className="h-96 w-full" aria-label="Loading data workspaces" />;
  if (query.isError)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Data workspaces could not be loaded</EmptyTitle>
          <EmptyDescription>Try again in a moment.</EmptyDescription>
        </EmptyHeader>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </Empty>
    );
  if (!workspace)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No data workspace yet</EmptyTitle>
          <EmptyDescription>
            A data workspace holds the tables a research run prepares from your datasets. Once one exists, you can ask
            questions about its data here.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );

  let disabledReason: string | null = null;
  if (offline) disabledReason = "Data Formulator is not enabled on this server";
  else if (!canWrite) disabledReason = "You have read-only access to this project, so you cannot ask questions.";

  return (
    <div className="flex flex-col gap-3" style={affectTheme}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {workspaces.length > 1 ? (
          <Select
            value={workspace.id}
            onValueChange={(value) => {
              setPicked(value);
              setSession((current) => current + 1);
            }}
          >
            <SelectTrigger className="w-64 max-w-full" aria-label="Data workspace">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {workspaces.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="truncate font-medium text-sm">{workspace.name}</p>
        )}
        <Button variant="outline" size="sm" onClick={() => setSession((current) => current + 1)}>
          <MessageSquarePlus data-icon="inline-start" />
          New conversation
        </Button>
      </div>
      <div className="h-[calc(100dvh-16rem)] min-h-[28rem] rounded-xl border bg-background p-3 sm:p-4">
        <AskThread
          key={`${workspace.id}:${session}`}
          projectId={project.id}
          workspaceId={workspace.id}
          disabledReason={disabledReason}
          onUnavailable={markOffline}
        />
      </div>
    </div>
  );
}
