"use client";

import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import { Hourglass } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useApiMutation } from "@/hooks/use-api";
import { useMembersQuery } from "@/hooks/use-members-query";
import { fetchDesign, type StudyRecordItem } from "@/lib/api/services/fetch-design";

import { undecidedCalls } from "./design-access";

const KEY = "design-waiting-others";

/**
 * What the assistant waits on another member for, which keeps the run open. Nobody answers for them, but who may
 * change the design can take it back, so that a member who is away does not hold the run.
 */
export function WaitingOnMember({
  projectId,
  workspaceId,
  designId,
  records,
}: {
  projectId: string;
  workspaceId: string;
  designId: string;
  records: StudyRecordItem[];
}) {
  const pending = undecidedCalls(records);
  const waiting = useQuery({
    queryKey: [KEY, projectId, workspaceId, designId, pending.map((r) => String(r.payload.call_id))],
    queryFn: () => fetchDesign.waitingForOthers(projectId, workspaceId, designId),
    enabled: pending.length > 0,
  });
  const found = pending.length > 0 ? (waiting.data ?? []) : [];
  const members = useMembersQuery(projectId, { limit: 100, status: "active" }, { enabled: found.length > 0 });
  const dismiss = useApiMutation(
    (sessionId: string) => fetchDesign.dismissWaiting(projectId, workspaceId, designId, sessionId),
    [[KEY, projectId, workspaceId, designId]],
  );
  if (found.length === 0 || members.isPending) return null;

  return found.map((session) => {
    const member = members.data?.data.find((m) => m.user_id === session.asked_user_id);
    const name = member ? member.display_name?.trim() || member.email : "someone who left the project";
    const asked = pending.find((r) => String(r.payload.turn_id) === session.turn_id);
    return (
      <div
        key={session.id}
        className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-sm"
      >
        <Hourglass className="size-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
        <span className="min-w-0 flex-1 basis-56">
          The assistant waits for an answer from {name}
          {asked && `, asked ${formatDistanceToNowStrict(new Date(asked.created_at), { addSuffix: true })}`}.
          <span className="mt-0.5 block text-muted-foreground">
            This run cannot be handed off until they answer or you dismiss it.
          </span>
        </span>
        <ConfirmDialog
          title="Dismiss what the assistant asked?"
          description="Nothing it proposed is applied. The conversation is kept, and the assistant can be asked again."
          confirmLabel="Dismiss"
          onConfirm={() =>
            dismiss.mutate(session.id, {
              onSuccess: () => toast.success("Proposal dismissed", { description: `It waited for ${name}.` }),
            })
          }
          trigger={
            <Button size="sm" variant="outline" className="ml-auto" disabled={dismiss.isPending}>
              Dismiss
            </Button>
          }
        />
      </div>
    );
  });
}
