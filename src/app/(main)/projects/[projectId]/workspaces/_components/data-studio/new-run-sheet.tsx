"use client";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

import { NewRunForm } from "./new-run-form";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import type { WorkspaceSummary } from "./workspace-model";

/** New run, from the right: input version, goal, review mode, inherited configuration and the plan. */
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
  const next = String(summary.runs.length + 1).padStart(3, "0");
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 data-[side=right]:sm:max-w-xl">
        <SheetHeader className="border-b">
          <SheetTitle>New run</SheetTitle>
          <SheetDescription>
            {summary.name} / Run #{next}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <NewRunForm
            projectId={projectId}
            summary={summary}
            dataset={dataset}
            canWrite={canWrite}
            initialGoal={initialGoal}
            onDone={() => onOpenChange(false)}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
