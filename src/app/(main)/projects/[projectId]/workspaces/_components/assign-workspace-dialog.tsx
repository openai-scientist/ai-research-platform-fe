"use client";

import { useState } from "react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useCurrentUserQuery } from "@/hooks/use-auth-query";
import { useMembersQuery } from "@/hooks/use-members-query";
import { useAssignWorkspaceMutation } from "@/hooks/use-workspaces-query";
import type { ProjectMemberItem } from "@/lib/api/services/fetch-members";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

const NOBODY = "";

export const memberName = (member: Pick<ProjectMemberItem, "display_name" | "email">) =>
  member.display_name ?? member.email;

/** The project's members who can run a workspace, and how each is named to the reader. */
export function useRunners(projectId: string, enabled = true) {
  const members = useMembersQuery(projectId, { limit: 100 }, { enabled });
  const me = useCurrentUserQuery().data?.user.id;
  const runners = (members.data?.data ?? []).filter((m) => m.status === "active" && m.role !== "reviewer");
  const nameOf = (userId: string) => {
    if (userId === me) return "you";
    const member = runners.find((m) => m.user_id === userId);
    return member ? memberName(member) : "a member";
  };
  return { runners, nameOf };
}

/** Who runs a workspace and by when, in words; null when it was given to nobody. */
export function assignedWords(workspace: ProjectWorkspace, nameOf: (userId: string) => string) {
  if (!workspace.assignee_user_id) return null;
  const due = workspace.due
    ? new Date(`${workspace.due}T00:00:00`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;
  return `${nameOf(workspace.assignee_user_id)}${due ? `, due ${due}` : ""}`;
}

/** The Project Manager gives a workspace, and the dataset it studies, to the member who runs it. */
export function AssignWorkspaceDialog({
  projectId,
  workspace,
  onClose,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  onClose: () => void;
}) {
  const { runners } = useRunners(projectId);
  const [assignee, setAssignee] = useState(workspace.assignee_user_id ?? NOBODY);
  const [due, setDue] = useState(workspace.due ?? "");
  const assign = useAssignWorkspaceMutation(projectId);
  const unchanged = assignee === (workspace.assignee_user_id ?? NOBODY) && due === (workspace.due ?? "");

  const save = () =>
    assign.mutate(
      { workspaceId: workspace.id, assignee: assignee || null, due: (assignee && due) || null },
      {
        onSuccess: () => {
          const member = runners.find((m) => m.user_id === assignee);
          toast.success(member ? `${workspace.name} assigned` : `${workspace.name} is assigned to nobody`, {
            description: member && memberName(member),
          });
          onClose();
        },
      },
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign this dataset</DialogTitle>
          <DialogDescription className="line-clamp-2">{workspace.name}</DialogDescription>
        </DialogHeader>
        <FieldGroup className="gap-4">
          <Field className="gap-1.5">
            <FieldLabel htmlFor="workspace-assignee">Member who runs it</FieldLabel>
            <NativeSelect
              id="workspace-assignee"
              value={assignee}
              onChange={(event) => setAssignee(event.target.value)}
              className="w-full"
            >
              <NativeSelectOption value={NOBODY}>Nobody</NativeSelectOption>
              {runners.map((member) => (
                <NativeSelectOption key={member.user_id} value={member.user_id}>
                  {memberName(member)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription>They are told. Other members can still open and work in it.</FieldDescription>
          </Field>
          <Field className="gap-1.5">
            <FieldLabel htmlFor="workspace-due">Due (optional)</FieldLabel>
            <Input
              id="workspace-due"
              type="date"
              value={due}
              disabled={!assignee}
              onChange={(event) => setDue(event.target.value)}
              className="w-44"
            />
          </Field>
        </FieldGroup>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button disabled={assign.isPending || unchanged} onClick={save}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
