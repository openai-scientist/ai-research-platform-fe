"use client";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useApiMutation } from "@/hooks/use-api";
import { authKeys, inboxKeys, projectKeys } from "@/lib/api/query-keys";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";
import type { InboxItem } from "@/lib/api/services/fetch-inbox";
import { fetchInvitations } from "@/lib/api/services/fetch-invitations";

function InvitationActions({ item }: { item: InboxItem }) {
  const answer = useApiMutation(
    (action: "accept" | "decline") => fetchInvitations.answer(item.id, action),
    [inboxKeys.all, projectKeys.all, authKeys.me],
  );
  const expired = item.data.expired === true;
  const respond = async (action: "accept" | "decline") => {
    try {
      await answer.mutateAsync(action);
      toast.success(action === "accept" ? "Invitation accepted" : "Invitation declined", {
        description: item.project_name ?? undefined,
      });
    } catch {
      // The failure is already shown as a toast.
    }
  };
  return (
    <div className="flex shrink-0 gap-2">
      <Button variant="outline" size="sm" disabled={answer.isPending} onClick={() => void respond("decline")}>
        Decline
      </Button>
      <Button size="sm" disabled={answer.isPending || expired} onClick={() => void respond("accept")}>
        Accept
      </Button>
    </div>
  );
}

function DataUseActions({ item }: { item: InboxItem }) {
  const projectId = item.project_id ?? "";
  const datasetId = typeof item.data.dataset_id === "string" ? item.data.dataset_id : "";
  const answer = useApiMutation(
    (verdict: "approve" | "reject") => fetchDatasets.answerUseRequest(projectId, datasetId, item.id, verdict),
    [inboxKeys.all, projectKeys.all],
  );
  const respond = async (verdict: "approve" | "reject") => {
    try {
      await answer.mutateAsync(verdict);
      toast.success(verdict === "approve" ? "Request approved" : "Request rejected", {
        description: typeof item.data.requester === "string" ? item.data.requester : undefined,
      });
    } catch {
      // The failure is already shown as a toast.
    }
  };
  return (
    <div className="flex shrink-0 gap-2">
      <Button variant="outline" size="sm" disabled={answer.isPending} onClick={() => void respond("reject")}>
        Reject
      </Button>
      <Button size="sm" disabled={answer.isPending} onClick={() => void respond("approve")}>
        Approve
      </Button>
    </div>
  );
}

/** What can be done to an item without leaving the list; nothing for a kind that is only opened. */
export function InboxActions({ item }: { item: InboxItem }) {
  if (item.kind === "project_invitation") return <InvitationActions item={item} />;
  if (item.kind === "data_use_request") return <DataUseActions item={item} />;
  return null;
}
