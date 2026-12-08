"use client";

/* ===== The writing stage of a research run, shown in the research flow as the writing studio itself =====
   The studio follows the stage live (its events and files only) and shows its stops, the journal to write for first. */

import { useEffect, useState } from "react";

import { BookOpen } from "lucide-react";
import { toast } from "sonner";

import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { fetchRuns } from "@/lib/api/services/fetch-runs";

import { WritingStudio } from "../shell";
import { hideWritingStage, showWritingStage } from "./open";

export function WritingStage({
  projectId,
  runId,
  status,
  asideOpen,
}: {
  projectId: string;
  runId: string;
  status?: string;
  asideOpen: boolean;
}) {
  const [shown, setShown] = useState(false);
  // The studio's player ends where the stage stopped or failed; a rerun follows the stage again from the start.
  let phase: "waiting" | "live" | "ended" = "live";
  if (!status) phase = "waiting";
  else if (status === "STOPPED" || status === "FAILED") phase = "ended";
  useEffect(() => {
    if (phase === "waiting") return;
    const controller = new AbortController();
    fetchRuns
      .getById(projectId, runId, controller.signal)
      .then(({ data }) => {
        showWritingStage(projectId, data);
        setShown(true);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        toast.error(
          error instanceof Error ? error.message : "The writing stage could not be opened. Please try again.",
        );
      });
    return () => {
      controller.abort();
      setShown(false);
      hideWritingStage(runId);
    };
  }, [projectId, runId, phase]);

  if (phase === "waiting")
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BookOpen />
          </EmptyMedia>
          <EmptyTitle>Writing has not started</EmptyTitle>
          <EmptyDescription>It starts when you accept the Execution stage.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  if (!shown)
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  return <WritingStudio asideOpen={asideOpen} />;
}
