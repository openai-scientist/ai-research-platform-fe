"use client";

import { useState } from "react";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fetchWorkspaces } from "@/lib/api/services/fetch-workspaces";
import { workspaceLinksApi } from "@/lib/api/services/hsw";

export function HandoffApiApproval({
  projectId,
  workspaceId,
  runId,
  onApproved,
}: {
  projectId: string;
  workspaceId: string;
  runId: string;
  onApproved: () => void;
}) {
  const client = useQueryClient();
  const [targetId, setTargetId] = useState("");
  const [saving, setSaving] = useState(false);
  const workspaces = useQuery({
    queryKey: ["handoff-target-workspaces", projectId],
    queryFn: ({ signal }) => fetchWorkspaces.getList(projectId, signal),
  });
  const targets = (workspaces.data?.data ?? []).filter(
    (item) => item.kind === "question" && !item.archived_at && !item.stage_workspace_id,
  );
  // Each project has one default Hypothesis workspace in the stage architecture.
  // Only show a picker if legacy projects happen to have more than one Hypothesis workspace.
  const showPicker = targets.length > 1;
  const destination = targetId || (targets.length >= 1 ? targets[0].id : workspaces.isSuccess ? "new" : "");

  const approve = async () => {
    if (saving || !destination) return;
    setSaving(true);
    try {
      const target =
        destination === "new"
          ? (await fetchWorkspaces.create(projectId, "question", "Hypothesis")).data.id
          : destination;
      if (destination === "new") setTargetId(target);
      const links = (await workspaceLinksApi.listLinks(projectId)).data ?? [];
      let link = links.find(
        (item) =>
          item.source?.workspace_id === workspaceId &&
          item.source?.run_id === runId &&
          item.target?.workspace_id === target &&
          ["submitted", "approved", "accepted"].includes(item.status),
      );
      if (!link) {
        link = (
          await workspaceLinksApi.requestLink(projectId, {
            source_workspace_id: workspaceId,
            target_workspace_id: target,
            run_id: runId,
            items: [],
            message: "Approve this published Data handoff for hypothesis formulation.",
            question_intake: { mode: "dsw", documents: [], public_sources: "propose_first" },
          })
        ).data;
      }
      if (link.status === "submitted") {
        link = (
          await workspaceLinksApi.decideLink(projectId, link.id, {
            version: link.version,
            decision: "approve",
            approved: [],
          })
        ).data;
      }
      if (link.status === "approved") {
        link = (await workspaceLinksApi.respondLink(projectId, link.id, { accept: true })).data;
      }
      if (link.status !== "accepted") throw new Error("The handoff has not been accepted yet.");
      await client.invalidateQueries({ queryKey: ["project-links", projectId] });
      await client.invalidateQueries({ queryKey: ["handoff-target-workspaces", projectId] });
      onApproved();
      toast.success("Handoff approved", {
        description: "Available in Hypothesis when creating a new run.",
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not approve the handoff.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="contents">
      {showPicker && (
        <Field className="order-first mb-2 w-full min-w-0 basis-full">
          <FieldLabel>Hypothesis workspace</FieldLabel>
          <Select value={destination} onValueChange={setTargetId} disabled={saving || workspaces.isPending}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Choose a destination" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {targets.map((target) => (
                  <SelectItem key={target.id} value={target.id}>
                    {target.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      )}
      <Button
        className="order-last"
        size="sm"
        type="button"
        disabled={saving || workspaces.isPending || !destination}
        onClick={() => void approve()}
      >
        {saving ? "Approving…" : "Approve handoff"}
      </Button>
    </div>
  );
}
