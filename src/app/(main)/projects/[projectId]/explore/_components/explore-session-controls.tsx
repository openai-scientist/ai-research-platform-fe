"use client";

import type { ReactNode } from "react";

import { History, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
  onHistoryOpenChange: (open: boolean) => void;
  historyContent: ReactNode;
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
  onHistoryOpenChange,
  historyContent,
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

        <Popover open={historyOpen} onOpenChange={onHistoryOpenChange}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant={historyOpen ? "secondary" : "ghost"}
              size="sm"
              aria-label="Session history"
              className="shrink-0 gap-1.5"
            >
              <History data-icon="inline-start" />
              <span className="hidden sm:inline">History</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="h-[min(30rem,70dvh)] w-[min(22rem,calc(100vw-1rem))] gap-0 overflow-hidden p-0"
          >
            <h2 className="shrink-0 px-3.5 pt-3 font-semibold text-sm">Recent analyses</h2>
            {historyContent}
          </PopoverContent>
        </Popover>

        {canAsk && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="New analysis"
                disabled={busy}
                onClick={onNewSession}
                className="size-7 shrink-0 text-foreground/75 hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
              >
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">New analysis</TooltipContent>
          </Tooltip>
        )}
      </div>
    </TooltipProvider>
  );
}
