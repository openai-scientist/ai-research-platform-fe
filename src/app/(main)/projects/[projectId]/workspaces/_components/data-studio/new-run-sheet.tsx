"use client";

import { useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { NewRunForm, RunWizardStepper } from "./new-run-form";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import type { WorkspaceSummary } from "./workspace-model";

/** 3-step New Run dialog aligned with CreateWorkspaceDialog & StartRunDialog. */
export function NewRunSheet({
  projectId,
  summary,
  dataset,
  canWrite,
  open,
  onOpenChange,
  initialGoal,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  canWrite: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialGoal?: string;
}) {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const next = String(summary.runs.length + 1).padStart(3, "0");

  const move = (to: number) => {
    setDir(to > step ? 1 : -1);
    setStep(to);
  };

  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      setStep(0);
      setDir(1);
    }
    onOpenChange(isOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="gap-1 px-5.5 pt-5">
          <DialogTitle className="text-base">New run</DialogTitle>
          <DialogDescription>
            {summary.name} · Run #{next}
          </DialogDescription>
          <div className="mt-4">
            <RunWizardStepper step={step} onMove={move} />
          </div>
        </DialogHeader>
        <NewRunForm
          projectId={projectId}
          summary={summary}
          dataset={dataset}
          canWrite={canWrite}
          initialGoal={initialGoal}
          inDialog
          step={step}
          dir={dir}
          onMove={move}
          onCancel={() => handleOpenChange(false)}
          onDone={() => handleOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
