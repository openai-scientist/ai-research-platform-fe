"use client";

import { History, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExploreSession } from "@/lib/api/services/fetch-explore";

import { formatSessionHeaderLabel, sessionLabel } from "./explore-model";

export interface ExploreSessionControlsProps {
  currentSession: ExploreSession | null;
  currentFirstQuestion?: string | null;
  currentDatasetNames?: readonly string[] | null;
  draftCreatedAt: string;
  historyOpen: boolean;
  canAsk: boolean;
  busy: boolean;
  /** Whether to render the truncated title inline beside the History/+ buttons. Defaults to true. */
  showTitle?: boolean;
  onToggleHistory: () => void;
  onNewSession: () => void;
}

/**
 * Quiet corner session controls: optional truncated current session title,
 * History toggle button (opens the right-hand History panel), and 'New session' (+) button.
 */
export function ExploreSessionControls({
  currentSession,
  currentFirstQuestion,
  currentDatasetNames,
  draftCreatedAt,
  historyOpen,
  canAsk,
  busy,
  showTitle = true,
  onToggleHistory,
  onNewSession,
}: ExploreSessionControlsProps) {
  const displayTitle = sessionLabel(currentSession, currentFirstQuestion, currentDatasetNames);
  const titleTooltip = formatSessionHeaderLabel(
    currentSession,
    draftCreatedAt,
    undefined,
    currentFirstQuestion,
    currentDatasetNames,
  );

  return (
    <TooltipProvider>
      <div className="flex min-w-0 items-center gap-1">
        {showTitle && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="min-w-0 max-w-[11rem] cursor-default truncate px-1 text-muted-foreground text-xs sm:max-w-[14rem]">
                {displayTitle}
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">{titleTooltip}</TooltipContent>
          </Tooltip>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant={historyOpen ? "secondary" : "ghost"}
              size="icon-sm"
              aria-label="Session history"
              aria-pressed={historyOpen}
              onClick={onToggleHistory}
              className="size-7 shrink-0 text-foreground/75 hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
            >
              <History />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Session history</TooltipContent>
        </Tooltip>

        {canAsk && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="New session"
                disabled={busy}
                onClick={onNewSession}
                className="size-7 shrink-0 text-foreground/75 hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
              >
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">New session</TooltipContent>
          </Tooltip>
        )}
      </div>
    </TooltipProvider>
  );
}
