"use client";

import { useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import { DataWorkspacePrepareFlow } from "./data-workspace-setup";

/** Where the dialog opens from inside a checked studio: change data or decide the seal. */
export type DialogPrepareStep = "data" | "seal";

export function DataWorkspaceDialog({
  projectId,
  workspace,
  initialStep,
  knownColumns = [],
  initialDatasetId = null,
  open,
  onOpenChange,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  initialStep: DialogPrepareStep;
  knownColumns?: readonly string[];
  initialDatasetId?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{initialStep === "seal" ? "Keep confirmation rows aside" : "Update workspace data"}</DialogTitle>
          <DialogDescription>
            {initialStep === "seal"
              ? "Decide how this workspace partitions confirmation rows before outcome exploration."
              : "Pick a dataset version, run checks, and review the seal decision."}
          </DialogDescription>
        </DialogHeader>
        <DataWorkspacePrepareFlow
          projectId={projectId}
          workspace={workspace}
          initialStep={initialStep}
          knownColumns={knownColumns}
          initialDatasetId={initialDatasetId}
          onBusyChange={setBusy}
          onComplete={() => onOpenChange(false)}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
