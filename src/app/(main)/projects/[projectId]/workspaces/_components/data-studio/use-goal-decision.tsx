"use client";

import { useId, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useRunAnswerGate } from "@/components/run-answer-gate";
import { Textarea } from "@/components/ui/textarea";
import { type RunDetail, stageRuns } from "@/lib/api/services/stage-runs";

import type { DockedDecisionSpec } from "./sheet/sheet-decision-panel";

interface GoalInput {
  projectId: string;
  workspaceId: string;
  runId?: string | null;
  review: RunDetail["goal_review"];
  purpose?: string | null;
  dataset: string;
  target: string | null;
  historyHref: string;
  send: (prompt: string, displayText: string) => Promise<void>;
  busy: boolean;
}

export function useGoalDecision(input: GoalInput): DockedDecisionSpec | null {
  const goalInputId = useId();
  const gate = useRunAnswerGate();
  const { projectId, workspaceId, runId, purpose, review, dataset, target, historyHref, send, busy } = input;
  const router = useRouter();
  const client = useQueryClient();
  const [draft, setDraft] = useState<{ id: string; text: string }>();
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  if (!review || !runId) return null;

  const id = `goal-review-${runId}-${review.seq}`;
  const suggestion =
    review.suggestion ||
    (target ? `Predict ${target} using ${dataset} and only information available at prediction time.` : "");
  const text = draft?.id === id ? draft.text : suggestion;
  const goal = text.trim();
  const resolve = async (action: "update" | "stop") => {
    if (busy || sending.current) return;
    if (action === "update" && (!goal || goal === purpose?.trim())) {
      toast.error("Enter a revised research goal that matches this dataset.");
      return;
    }
    const what = action === "stop" ? "stop this run" : `the research goal "${goal}"`;
    if (!(await gate.confirm(what))) return;
    sending.current = true;
    setSaving(true);
    try {
      await stageRuns.resolveGoal(
        projectId,
        workspaceId,
        runId,
        action === "update" ? { action, seq: review.seq, purpose: goal } : { action, seq: review.seq },
      );
      void client.invalidateQueries({ queryKey: ["stage-history", projectId] });
      if (action === "stop") {
        toast.success("Run stopped. Its history is still available.");
        router.replace(historyHref);
      } else {
        toast.success("Research goal updated.");
        await send(
          `Use the revised research goal: ${goal}\nContinue from the current phase on the pinned dataset. Keep the recorded target and split.`,
          `Updated research goal: ${goal}`,
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save this decision.");
    } finally {
      void client.invalidateQueries({ queryKey: ["stage-run-detail", projectId, workspaceId, runId] });
      sending.current = false;
      setSaving(false);
    }
  };

  return {
    id,
    kicker: "Research goal",
    question: "Update the research goal to match this dataset?",
    context: review.reason,
    submitting: saving || busy,
    extraControls: (
      <div className="flex min-w-0 flex-col gap-3 text-sm">
        <p className="break-words font-medium">
          {dataset}
          {target && <span className="text-muted-foreground"> / Target: {target}</span>}
        </p>
        {purpose && <p className="whitespace-pre-wrap break-words text-muted-foreground">Current goal: {purpose}</p>}
        <label htmlFor={goalInputId} className="flex flex-col gap-1.5">
          <span className="font-medium">Revised research goal</span>
          <Textarea
            id={goalInputId}
            value={text}
            maxLength={2000}
            disabled={saving || busy}
            onChange={(event) => setDraft({ id, text: event.target.value })}
            placeholder="What should the agent investigate using this dataset?"
          />
        </label>
      </div>
    ),
    options: [
      {
        id: "update",
        label: "Update goal and continue",
        consequence: "Resume this step with the existing dataset, target and split.",
        onPick: () => void resolve("update"),
      },
      {
        id: "stop",
        label: "Stop this run",
        consequence: "End the run without publishing. Its history will remain available.",
        tone: "destructive",
        onPick: () => void resolve("stop"),
      },
    ],
  };
}
