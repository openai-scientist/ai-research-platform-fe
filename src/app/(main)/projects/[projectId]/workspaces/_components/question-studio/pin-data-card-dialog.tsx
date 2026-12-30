"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, CheckCircle2, Database, Lock } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { invalidateHswWorkspace } from "@/hooks/use-hsw-workflow";
import { linkAndPinDataWorkspace } from "@/lib/api/services/hsw";

import { useDataWorkspaces } from "../data-studio/use-data-workspaces";
import { useHandoffViewer } from "../data-studio/use-handoffs";
import { formatCount, mostUrgent, type WorkspaceSummary } from "../data-studio/workspace-model";

function summarizeForPin(summary: WorkspaceSummary) {
  const urgent = mostUrgent([summary]);
  const latestRun = urgent?.run ?? summary.runs[0] ?? null;
  const states = latestRun?.states ?? [];
  const totalSteps = states.length || 9;
  const doneCount = states.filter((s) => s.status === "done").length;
  const isPublished = Boolean(latestRun?.handedOff);
  const metrics = [
    summary.versionChip,
    summary.rows !== null ? `${formatCount(summary.rows)} rows` : null,
    summary.columns !== null ? `${formatCount(summary.columns)} cols` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    summary,
    states,
    totalSteps,
    doneCount,
    isPublished,
    metrics: metrics || (summary.setupDone ? "Ready" : "Draft"),
    rank: isPublished ? 300 : summary.setupDone ? 100 + doneCount : doneCount,
  };
}

export function PinDataCardDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
  objective,
  onPinned,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string;
  objective?: string | null;
  onPinned?: (sourceName: string) => void;
}) {
  const [pinning, setPinning] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pinning) return;
        onOpenChange(next);
      }}
    >
      {open && (
        <PinDataCardDialogBody
          projectId={projectId}
          workspaceId={workspaceId}
          objective={objective}
          pinning={pinning}
          setPinning={setPinning}
          onClose={() => onOpenChange(false)}
          onPinned={onPinned}
        />
      )}
    </Dialog>
  );
}

function PinDataCardDialogBody({
  projectId,
  workspaceId,
  objective,
  pinning,
  setPinning,
  onClose,
  onPinned,
}: {
  projectId: string;
  workspaceId: string;
  objective?: string | null;
  pinning: boolean;
  setPinning: (value: boolean) => void;
  onClose: () => void;
  onPinned?: (sourceName: string) => void;
}) {
  const queryClient = useQueryClient();
  const { summaries, isPending } = useDataWorkspaces(projectId);
  const viewer = useHandoffViewer(projectId);

  const options = useMemo(
    () =>
      summaries
        .map((s, idx) => ({ item: summarizeForPin(s), idx }))
        .sort((a, b) => b.item.rank - a.item.rank || a.idx - b.idx)
        .map((e) => e.item),
    [summaries],
  );

  const defaultSelected = options.find((o) => o.isPublished)?.summary.home.id ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(defaultSelected);
  const effectiveSelectedId = selectedId ?? defaultSelected;
  const selected = options.find((o) => o.summary.home.id === effectiveSelectedId) ?? null;

  const handlePin = async () => {
    if (!selected || pinning || viewer.isPending) return;
    setPinning(true);
    try {
      const result = await linkAndPinDataWorkspace({
        projectId,
        sourceWorkspaceId: selected.summary.home.id,
        targetWorkspaceId: workspaceId,
        objective,
        userId: viewer.userId,
        canManage: viewer.canManage,
      });
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);

      if (result.pinned) {
        toast.success("Data Card pinned", {
          description: `Linked published Data Card from ${selected.summary.name}.`,
        });
        onClose();
        onPinned?.(selected.summary.name);
      } else if (result.pendingApproval) {
        toast.info("Data Card not pinned yet", {
          description: result.reason ?? "Waiting for Project Manager approval.",
        });
        onClose();
      } else {
        toast.error(result.reason ?? "Could not pin the selected Data workspace.");
      }
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not pin Data Card.");
    } finally {
      setPinning(false);
    }
  };

  return (
    <DialogContent className="gap-0 p-0 sm:max-w-lg">
      <DialogHeader className="border-b px-5 py-4">
        <DialogTitle className="flex items-center gap-2 text-base">
          <Database className="size-4 text-teal-600 dark:text-teal-400" aria-hidden />
          Pin a published Data Card
        </DialogTitle>
        <DialogDescription className="text-xs">
          Link a published Data workspace so the Hypothesis agent can inspect its holdout split, schema roles, and
          readiness constraints.
        </DialogDescription>
      </DialogHeader>

      <div className="max-h-[55vh] overflow-y-auto px-5 py-4">
        {isPending && options.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground text-xs">Loading Data workspaces…</p>
        ) : options.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground text-xs">
            No Data workspaces in this project yet. Prepare and publish a dataset in Data Studio first.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {options.map((opt) => {
              const id = opt.summary.home.id;
              const isSelected = effectiveSelectedId === id;
              return (
                <li key={id}>
                  <button
                    type="button"
                    disabled={pinning || !opt.isPublished}
                    onClick={() => setSelectedId(id)}
                    className={cn(
                      "flex w-full flex-col gap-2 rounded-xl border p-3.5 text-left transition-all",
                      opt.isPublished ? "cursor-pointer hover:bg-muted/40" : "cursor-not-allowed opacity-60",
                      isSelected && opt.isPublished
                        ? "border-foreground bg-muted/35 ring-1 ring-foreground"
                        : "border-border bg-card",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium text-foreground text-sm">{opt.summary.name}</span>
                        {opt.summary.sealed && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                            <Lock className="size-3" aria-hidden />
                            Sealed
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {opt.isPublished ? (
                          <Badge
                            variant="outline"
                            className="border-emerald-600/30 bg-emerald-500/12 text-[10.5px] text-emerald-800 dark:text-emerald-300"
                          >
                            <CheckCircle2 className="mr-1 size-3" aria-hidden />
                            Published
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-[10.5px]">
                            Not published
                          </Badge>
                        )}
                        {isSelected && opt.isPublished && (
                          <span className="grid size-4 place-items-center rounded-full bg-foreground text-background">
                            <Check className="size-2.5 stroke-[3]" aria-hidden />
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1" aria-hidden>
                      {Array.from({ length: 9 }, (_, idx) => (
                        <span
                          // biome-ignore lint/suspicious/noArrayIndexKey: fixed 9-step bar
                          key={idx}
                          className={cn(
                            "h-1 flex-1 rounded-full",
                            opt.isPublished || idx < opt.doneCount ? "bg-emerald-500/85" : "bg-muted-foreground/20",
                          )}
                        />
                      ))}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="truncate">{opt.metrics}</span>
                      <span className="shrink-0 font-mono tabular-nums">
                        {opt.isPublished
                          ? `${opt.totalSteps}/${opt.totalSteps} done`
                          : `${opt.doneCount}/${opt.totalSteps}`}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <DialogFooter className="m-0 flex-row items-center justify-between border-t bg-muted/40 px-5 py-3 sm:justify-between">
        <Button type="button" variant="outline" size="sm" disabled={pinning} onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={pinning || !selected?.isPublished} onClick={() => void handlePin()}>
          {pinning && <Spinner data-icon="inline-start" />}
          {pinning ? "Pinning Data Card…" : "Pin Data Card & continue"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
