"use client";

import { useCallback, useMemo, useState } from "react";

import { AssistantRuntimeProvider, useLocalRuntime } from "@assistant-ui/react";
import { MessageSquarePlus, Settings2 } from "lucide-react";

import { Thread } from "@/components/assistant-ui/thread";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useDataProgressQuery, useDataWorkspacesQuery } from "@/hooks/use-data-workspaces-query";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-data-ask";

import type { WorkspaceProps } from "../workspace-ui";
import { affectTheme } from "./affect-theme";
import { createAskAdapter } from "./ask-adapter";
import { AssistantAnswer } from "./ask-answer";
import { DataWorkspaceDialog, type PrepareStep } from "./data-workspace-dialog";
import { DataWorkspaceStatus } from "./data-workspace-status";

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
  // `workspace: null` creates a new one; the key starts the dialog fresh each time it opens.
  const [dialog, setDialog] = useState<{ workspace: ProjectWorkspace | null; step: PrepareStep; key: number } | null>(
    null,
  );

  const workspaces = query.data ?? [];
  const workspace = workspaces.find((item) => item.id === picked) ?? workspaces[0];
  const progress = useDataProgressQuery(project.id, workspace?.id);
  const openDialog = (target: ProjectWorkspace | null, step: PrepareStep) =>
    setDialog((current) => ({ workspace: target, step, key: (current?.key ?? 0) + 1 }));
  const dialogElement = (
    <DataWorkspaceDialog
      key={dialog?.key ?? 0}
      projectId={project.id}
      workspace={dialog?.workspace ?? null}
      initialStep={dialog?.step ?? "name"}
      open={dialog !== null}
      onOpenChange={(open) => !open && setDialog(null)}
      onCreated={(created) => {
        setPicked(created.id);
        setSession((current) => current + 1);
      }}
    />
  );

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
      <>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No data workspace yet</EmptyTitle>
            <EmptyDescription>
              A data workspace holds one checked dataset version. Once one exists, you can ask questions about its data
              here.
            </EmptyDescription>
          </EmptyHeader>
          {canWrite && <Button onClick={() => openDialog(null, "name")}>Create data workspace</Button>}
        </Empty>
        {dialogElement}
      </>
    );

  let disabledReason: string | null = null;
  if (offline) disabledReason = "Data Formulator is not enabled on this server";
  else if (!canWrite) disabledReason = "You have read-only access to this project, so you cannot ask questions.";
  else if (progress.isPending) disabledReason = "Loading the workspace status…";
  else if (progress.data && !progress.data.checked) disabledReason = "Run checks on a dataset before asking questions.";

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
        <div className="flex gap-2">
          {canWrite && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Settings2 data-icon="inline-start" />
                  Manage
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-56">
                <DropdownMenuItem onSelect={() => openDialog(workspace, progress.data?.checked ? "seal" : "data")}>
                  Prepare this workspace
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openDialog(null, "name")}>New data workspace</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button variant="outline" size="sm" onClick={() => setSession((current) => current + 1)}>
            <MessageSquarePlus data-icon="inline-start" />
            New conversation
          </Button>
        </div>
      </div>
      <DataWorkspaceStatus
        state={progress.data}
        loading={progress.isPending}
        canWrite={canWrite}
        onRunChecks={() => openDialog(workspace, "data")}
        onSeal={() => openDialog(workspace, "seal")}
      />
      <div className="h-[calc(100dvh-16rem)] min-h-[28rem] rounded-xl border bg-background p-3 sm:p-4">
        <AskThread
          key={`${workspace.id}:${session}`}
          projectId={project.id}
          workspaceId={workspace.id}
          disabledReason={disabledReason}
          onUnavailable={markOffline}
        />
      </div>
      {dialogElement}
    </div>
  );
}
