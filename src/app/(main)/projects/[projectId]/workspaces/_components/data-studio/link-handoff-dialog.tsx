"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";

import { HandedDesigns } from "../../../_components/design/handed-designs";
import { HandedHypotheses } from "../../../_components/design/handed-hypotheses";
import { HandoffPanel } from "./handoff-panel";
import { HANDOFF_TARGETS, type HandoffSourceKind } from "./use-handoffs";

/** One handoff request and what the person may decide about it, for the stages with no review screen of their own. */
export function LinkHandoffDialog({
  projectId,
  link,
  sourceKind,
  label,
  canWrite,
  items,
  onClose,
}: {
  projectId: string;
  link: WorkspaceLinkRecord;
  sourceKind: HandoffSourceKind;
  /** The source run, as the person knows it. */
  label: string;
  canWrite: boolean;
  /** What a new request names, when the last one was turned down. */
  items?: Array<{ object_id: string; version: number }>;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {label} to {HANDOFF_TARGETS[sourceKind].name}
          </DialogTitle>
          <DialogDescription className="wrap-break-word">
            {link.message?.trim() ? link.message : "No message was written."}
          </DialogDescription>
        </DialogHeader>
        {sourceKind === "design" && <HandedDesigns projectId={projectId} link={link} />}
        {sourceKind === "question" && <HandedHypotheses projectId={projectId} link={link} />}
        {/* a request can only be made from a finished run */}
        <HandoffPanel
          key={link.id}
          projectId={projectId}
          sourceWorkspaceId={link.source?.workspace_id ?? ""}
          sourceKind={sourceKind}
          runId={link.source?.run_id ?? ""}
          runCompleted
          label={label}
          canWrite={canWrite}
          linkId={link.id}
          // a design run may hand on several groups: a new request names the one this was about
          items={items ?? (sourceKind === "design" ? link.items : undefined)}
          messageShown
          onClose={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}
