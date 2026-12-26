"use client";

import type { ReactNode } from "react";

import Link from "next/link";

import { ChevronLeft } from "lucide-react";

import { useRunAnswerGate } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import type { RunDisplay } from "./workspace-model";

/** The bar over a run: back to workspaces gallery, title and status pill. */
export function RunBar({
  runLabel,
  title,
  status,
  statusLabel,
  galleryHref,
  backLabel = "Workspaces",
  starter,
  action,
}: {
  runLabel: string;
  title: string;
  status: RunDisplay;
  /** Instead of the status's own name. */
  statusLabel?: string;
  historyHref?: string;
  galleryHref: string;
  backLabel?: string;
  /** Who opened the run; shown only where the bar has room. */
  starter?: ReactNode;
  /** What can be done with the run itself; a phone finds it in the list of runs. */
  action?: ReactNode;
}) {
  const { waitingLabel } = useRunAnswerGate();
  // An agent that asked and one that stopped are the same news: the run waits for who started it.
  const waits = status === "waiting" || status === "paused";
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 py-0.5 sm:gap-2">
      <Button
        asChild
        variant="ghost"
        size="xs"
        className="h-7 shrink-0 px-1.5 text-muted-foreground text-xs hover:text-foreground"
      >
        <Link href={galleryHref}>
          <ChevronLeft data-icon="inline-start" className="size-3.5" />
          <span className="max-sm:sr-only">{backLabel}</span>
        </Link>
      </Button>
      <span aria-hidden className="text-muted-foreground/60 text-xs">
        /
      </span>
      <div className="flex min-w-16 flex-1 items-baseline gap-2 overflow-hidden">
        <h1 className="min-w-0 shrink truncate font-medium text-[13px]">
          {runLabel} · {title}
        </h1>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {starter && <div className="hidden max-w-40 text-muted-foreground text-xs xl:flex">{starter}</div>}
        <StatusPill
          status={waits ? "waiting" : status}
          label={statusLabel ?? (waits ? waitingLabel : undefined)}
          className="shrink-0"
        />
        {action && <div className="hidden sm:flex">{action}</div>}
      </div>
    </div>
  );
}
