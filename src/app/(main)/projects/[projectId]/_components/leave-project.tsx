"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { LogOut } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useApiMutation } from "@/hooks/use-api";
import { useMembersQuery } from "@/hooks/use-members-query";
import { authKeys, projectKeys } from "@/lib/api/query-keys";
import { fetchMembers } from "@/lib/api/services/fetch-members";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { getLeaveProjectBlock } from "@/lib/auth/project-access";
import { ProjectRole } from "@/types/enums";

import { perform } from "./workspace-ui";

/**
 * Lets the signed-in member remove their own membership. The owner and the only Project Manager cannot,
 * and the reason is shown instead of hiding the action.
 */
export function useLeaveProject(project: ProjectItem, userId: string) {
  const router = useRouter();
  const members = useMembersQuery(project.id, { status: "active", limit: 100 });
  const leave = useApiMutation(
    (membershipId: string) => fetchMembers.remove(project.id, membershipId),
    [projectKeys.all, authKeys.me],
  );
  const list = members.data?.data ?? [];
  const me = list.find((member) => member.user_id === userId);
  const block = me
    ? getLeaveProjectBlock(project, me, list.filter((member) => member.role === ProjectRole.ProjectManager).length)
    : null;
  return {
    ready: Boolean(me),
    block,
    pending: leave.isPending,
    leave: async () => {
      if (!me) return;
      if (await perform(() => leave.mutateAsync(me.id), `Left "${project.name}".`)) {
        router.replace("/projects");
        router.refresh();
      }
    },
  };
}

export function LeaveProjectButton({
  project,
  userId,
  size = "default",
  showReason = true,
}: {
  project: ProjectItem;
  userId: string;
  size?: "default" | "sm";
  /** False where the page shows the reason itself, next to the description. */
  showReason?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const state = useLeaveProject(project, userId);
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      <Button
        type="button"
        variant="outline"
        size={size}
        disabled={!state.ready || Boolean(state.block) || state.pending}
        onClick={() => setOpen(true)}
      >
        <LogOut data-icon="inline-start" />
        Leave project
      </Button>
      {showReason && state.block && <p className="max-w-xs text-muted-foreground text-xs">{state.block}</p>}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Leave ${project.name}?`}
        description="You lose access to this project straight away. What you uploaded and ran stays. A Project Manager has to invite you again to come back."
        confirmLabel="Leave project"
        destructive
        onConfirm={() => void state.leave()}
      />
    </div>
  );
}
