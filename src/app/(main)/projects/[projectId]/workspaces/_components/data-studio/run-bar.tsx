"use client";

import Link from "next/link";

import { ChevronLeft, Minimize2, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AgentMode } from "@/lib/api/services/dsw";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import type { RunDisplay } from "./workspace-model";

const REVIEW_MODE_OPTIONS: { value: AgentMode; label: string }[] = [
  { value: "guided", label: "Copilot" },
  { value: "together", label: "Light" },
  { value: "auto", label: "Auto" },
];

/** The bar over a run: back to run history, title, status pill, Review mode, Stop run, and exit to gallery. */
export function RunBar({
  runLabel,
  title,
  status,
  historyHref,
  galleryHref,
  agentMode,
  onAgentModeChange,
  canWrite = false,
  running = false,
  stopping = false,
  onStop,
}: {
  runLabel: string;
  title: string;
  status: RunDisplay;
  historyHref?: string;
  galleryHref: string;
  agentMode?: AgentMode;
  onAgentModeChange?: (mode: AgentMode) => void;
  canWrite?: boolean;
  running?: boolean;
  stopping?: boolean;
  onStop?: () => void;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-card px-3">
      {historyHref && (
        <>
          <Button asChild variant="ghost" size="sm" className="shrink-0 text-muted-foreground">
            <Link href={historyHref}>
              <ChevronLeft data-icon="inline-start" />
              <span className="max-sm:sr-only">Run history</span>
            </Link>
          </Button>
          <span aria-hidden className="text-muted-foreground">
            /
          </span>
        </>
      )}
      <h1 className="min-w-0 flex-1 truncate font-medium text-sm">
        {runLabel} · {title}
      </h1>

      <div className="flex shrink-0 items-center gap-2">
        <StatusPill status={status} className="shrink-0" />

        {agentMode && onAgentModeChange && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="hidden text-muted-foreground lg:inline">Review mode</span>
            <Select
              value={agentMode}
              disabled={!canWrite}
              onValueChange={(value) => onAgentModeChange(value as AgentMode)}
            >
              <SelectTrigger
                size="sm"
                aria-label="Review mode"
                className="h-7 w-auto min-w-0 gap-1 border-transparent bg-transparent px-1.5 font-semibold text-foreground text-xs shadow-none hover:bg-muted/60"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                {REVIEW_MODE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {canWrite && running && onStop && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={stopping}
            onClick={onStop}
            className="h-7 whitespace-nowrap px-2.5 text-xs"
          >
            {stopping ? <Spinner className="size-3" /> : <Square className="size-3" />}
            Stop
          </Button>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button asChild variant="outline" size="icon-sm" className="shrink-0">
              <Link href={galleryHref} aria-label="Back to Data workspaces">
                <Minimize2 />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Back to Data workspaces</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}
