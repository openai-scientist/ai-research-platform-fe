"use client";

import { cn } from "cn";
import { Lock, LockOpen, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import type { SealControlState } from "./studio-model";
import { dswTone } from "./studio-tone";

export function AgentControls({
  canWrite,
  inline = false,
  turnRunning = false,
  stoppingTurn = false,
  onStopTurn,
  sealControl,
  onOpenSeal,
}: {
  canWrite: boolean;
  /** When true, renders compact pill controls inline inside the composer toolbar. */
  inline?: boolean;
  turnRunning?: boolean;
  stoppingTurn?: boolean;
  onStopTurn?: () => void;
  sealControl?: SealControlState;
  onOpenSeal?: () => void;
}) {
  const content = (
    <TooltipProvider>
      {!inline && turnRunning && canWrite && onStopTurn && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={stoppingTurn}
              onClick={onStopTurn}
              aria-label="Stop running turn"
              className="h-7 shrink-0 whitespace-nowrap px-2 text-xs"
            >
              <Square className="size-3 fill-current" aria-hidden="true" />
              <span className="hidden xl:inline">Stop</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">Stop running turn</TooltipContent>
        </Tooltip>
      )}
      {sealControl && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0">
              <Button
                type="button"
                variant={inline ? "ghost" : "outline"}
                size="xs"
                disabled={!sealControl.clickable}
                onClick={() => sealControl.clickable && onOpenSeal?.()}
                aria-label={sealControl.label}
                className={cn(
                  "h-7 shrink-0 whitespace-nowrap text-xs disabled:opacity-100",
                  inline
                    ? cn(
                        "gap-1 rounded-full px-2.5 font-medium",
                        sealControl.tone === "sealed"
                          ? dswTone.complete
                          : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground",
                      )
                    : "px-2 font-normal text-muted-foreground hover:text-foreground",
                )}
              >
                {sealControl.tone === "idle" ? (
                  <LockOpen className="size-3" aria-hidden="true" />
                ) : (
                  <Lock className="size-3" aria-hidden="true" />
                )}
                <span className={inline ? "truncate" : "hidden md:inline"}>{sealControl.label}</span>
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs">
            {sealControl.tooltip}
          </TooltipContent>
        </Tooltip>
      )}
    </TooltipProvider>
  );

  if (inline) return content;

  return <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">{content}</div>;
}
