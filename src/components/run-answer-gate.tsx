"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import { cn } from "cn";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useMembersQuery } from "@/hooks/use-members-query";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectAuth } from "@/lib/redux/slices/auth-slice";
import { createAnswerGate, isAnothersRun } from "@/lib/runs/answer-gate";
import { waitingLabel } from "@/lib/runs/waiting-label";

/** Runs this person already agreed to answer, until the page is reloaded. */
const confirmedRuns = new Set<string>();
// The API's largest page.
const MEMBERS = { limit: 100, status: "active" } as const;

interface Question {
  what: string;
  sealed: boolean;
}

interface RunAnswerGate {
  /** The viewer started this run. */
  own: boolean;
  /** Who started it; null when it is the viewer or not known. */
  starter: string | null;
  /** The run was ended early: a step it left open is not worked on any more. */
  ended?: boolean;
  /** What this run is called while nothing works in it. */
  waitingLabel: string;
  /** Says whose run this is; null on one's own run and for people who cannot answer. */
  notice: string | null;
  /** Ask before sending a gate answer. False means the person cancelled: send nothing, keep their input. */
  confirm(what: string, options?: { sealed?: boolean }): Promise<boolean>;
}

const OWN_RUN: RunAnswerGate = {
  own: true,
  starter: null,
  waitingLabel: waitingLabel(true),
  notice: null,
  confirm: () => Promise.resolve(true),
};
const RunAnswerGateContext = createContext<RunAnswerGate>(OWN_RUN);

export const useRunAnswerGate = () => useContext(RunAnswerGateContext);

/** The one line that goes next to an open gate. Renders nothing on one's own run. */
export function RunAnswerNotice({ className }: { className?: string }) {
  const { notice } = useRunAnswerGate();
  if (!notice) return null;
  return <p className={cn("break-words text-muted-foreground text-xs", className)}>{notice}</p>;
}

export function RunAnswerGateProvider({
  projectId,
  runId,
  starterId,
  canAct,
  ended = false,
  children,
}: {
  projectId: string;
  runId: string;
  starterId: string | null | undefined;
  /** The viewer may answer this run's gates. */
  canAct: boolean;
  /** The run was ended before its last step. */
  ended?: boolean;
  children: ReactNode;
}) {
  const viewerId = useAppSelector(selectAuth).user?.id;
  const foreign = isAnothersRun(starterId, viewerId);
  const members = useMembersQuery(projectId, MEMBERS, { enabled: foreign });
  const member = members.data?.data.find((item) => item.user_id === starterId);
  const known = member?.display_name?.trim() || member?.email;
  const name = known || "another member";
  const [question, setQuestion] = useState<Question | null>(null);
  // The words stay while the dialog fades out.
  const [shown, setShown] = useState<Question | null>(null);
  const [gate] = useState(() =>
    createAnswerGate<Question>(confirmedRuns, (next) => {
      setQuestion(next);
      if (next) setShown(next);
    }),
  );
  // Leaving the studio with the question open sends nothing.
  useEffect(() => () => gate.answer(false), [gate]);

  const value = useMemo<RunAnswerGate>(
    () =>
      foreign
        ? {
            own: false,
            ended,
            starter: known ?? null,
            waitingLabel: waitingLabel(false, known, canAct),
            notice: canAct ? `Started by ${name}. Your answer goes on their run.` : null,
            confirm: (what, options) =>
              gate.ask(
                { runId, starterId, viewerId, sealed: options?.sealed },
                { what, sealed: Boolean(options?.sealed) },
              ),
          }
        : { ...OWN_RUN, ended },
    [canAct, ended, foreign, gate, known, name, runId, starterId, viewerId],
  );

  return (
    <RunAnswerGateContext.Provider value={value}>
      {children}
      <AlertDialog open={question !== null} onOpenChange={(open) => !open && gate.answer(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{shown?.sealed ? "Open the sealed rows?" : "Answer on this run?"}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {name} started this run. You are about to send: {shown?.what}.
              {shown?.sealed && " The sealed rows open once and cannot be sealed again."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => gate.answer(true)}>
              {shown?.sealed ? "Open sealed rows" : "Send answer"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </RunAnswerGateContext.Provider>
  );
}
