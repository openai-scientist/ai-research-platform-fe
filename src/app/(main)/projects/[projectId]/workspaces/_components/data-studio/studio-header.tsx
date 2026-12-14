"use client";

import { Lock, LockOpen, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { AGENT_MODE_META, AGENT_MODES, type AgentMode } from "@/lib/api/services/dsw";

import { reviews } from "./run-adapter";
import type { SealControlState } from "./studio-model";

export function AgentControls({
  canWrite,
  turnRunning = false,
  stoppingTurn = false,
  onStopTurn,
  agentMode,
  onAgentModeChange,
  sealControl,
  onOpenSeal,
}: {
  canWrite: boolean;
  turnRunning?: boolean;
  stoppingTurn?: boolean;
  onStopTurn?: () => void;
  agentMode?: AgentMode;
  onAgentModeChange?: (mode: AgentMode) => void;
  sealControl?: SealControlState;
  onOpenSeal?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
      <TooltipProvider>
        {" "}
        {turnRunning && canWrite && onStopTurn && (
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
        {agentMode && onAgentModeChange && (
          <Select
            value={agentMode}
            disabled={!canWrite}
            onValueChange={(value) => {
              if (value === "guided" || value === "together" || value === "auto") {
                onAgentModeChange(value);
              }
            }}
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <SelectTrigger
                  size="sm"
                  aria-label={`Involvement mode: ${reviews[agentMode]}`}
                  className="h-7 shrink-0 whitespace-nowrap px-2 text-xs"
                >
                  <SelectValue>{reviews[agentMode]}</SelectValue>
                </SelectTrigger>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs">
                <span className="font-medium">{reviews[agentMode]}:</span> {AGENT_MODE_META[agentMode].description}
              </TooltipContent>
            </Tooltip>
            <SelectContent align="end" position="popper" className="min-w-60">
              <SelectGroup>
                {AGENT_MODES.map((modeKey) => (
                  <SelectItem key={modeKey} value={modeKey} className="py-1.5 text-xs">
                    <span className="flex flex-col">
                      <span className="font-medium text-foreground">{reviews[modeKey]}</span>
                      <span className="max-w-52 whitespace-normal text-[11px] text-muted-foreground">
                        {AGENT_MODE_META[modeKey].description}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
        {sealControl && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={!sealControl.clickable}
                  onClick={() => sealControl.clickable && onOpenSeal?.()}
                  aria-label={sealControl.label}
                  className="h-7 shrink-0 whitespace-nowrap px-2 font-normal text-muted-foreground text-xs hover:text-foreground disabled:opacity-100"
                >
                  {sealControl.tone === "idle" ? (
                    <LockOpen className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Lock className="size-3.5" aria-hidden="true" />
                  )}
                  <span className="hidden md:inline">{sealControl.label}</span>
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-xs">
              {sealControl.tooltip}
            </TooltipContent>
          </Tooltip>
        )}
      </TooltipProvider>
    </div>
  );
}
