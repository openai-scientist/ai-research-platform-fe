"use client";

import Link from "next/link";

import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AgentMode } from "@/lib/api/services/dsw";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import type { View } from "./run-editor";
import type { RunDisplay } from "./workspace-model";

const HSW_REVIEW_MODE_OPTIONS: readonly { value: AgentMode; label: string }[] = [
  { value: "guided", label: "Copilot" },
  { value: "together", label: "Light" },
  { value: "auto", label: "Auto" },
];

const DSW_MODE_OPTIONS: readonly { value: AgentMode; label: string; description: string }[] = [
  {
    value: "guided",
    label: "Guided",
    description: "Review the evidence and approve each change to your data.",
  },
  {
    value: "together",
    label: "Together",
    description: "The agent can fix formats and values with evidence. You review higher-risk changes when required.",
  },
  {
    value: "auto",
    label: "Auto",
    description: "The agent applies permitted changes and asks for confirmation when policy requires it.",
  },
];

/** The bar over a run: back to workspaces gallery, title, status pill, and Review mode. */
export function RunBar({
  view,
  onViewChange,
  runLabel,
  title,
  status,
  galleryHref,
  backLabel = "Workspaces",
  agentMode,
  onAgentModeChange,
  canWrite = false,
}: {
  view?: View;
  onViewChange?: (view: View) => void;
  runLabel: string;
  title: string;
  status: RunDisplay;
  historyHref?: string;
  galleryHref: string;
  backLabel?: string;
  agentMode?: AgentMode;
  onAgentModeChange?: (mode: AgentMode) => void;
  canWrite?: boolean;
}) {
  const isDsw = view !== undefined;
  const activeDswMode = agentMode
    ? (DSW_MODE_OPTIONS.find((opt) => opt.value === agentMode) ?? DSW_MODE_OPTIONS[0])
    : null;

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
      <h1 className="min-w-16 flex-1 truncate font-medium text-[13px]">
        {runLabel} · {title}
      </h1>

      {view && onViewChange && (
        <Select
          value={view}
          onValueChange={(value) => {
            if (value === "grid" || value === "report" || value === "card") onViewChange(value);
          }}
        >
          <SelectTrigger size="sm" aria-label="Workspace view" className="h-7 w-auto text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectGroup>
              <SelectItem value="grid">Workflow</SelectItem>
              <SelectItem value="report">Report</SelectItem>
              <SelectItem value="card">Data Card</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={status} className="shrink-0" />

        {agentMode && onAgentModeChange && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="hidden text-muted-foreground lg:inline">{isDsw ? "Mode" : "Review mode"}</span>
            <Select
              value={agentMode}
              disabled={!canWrite}
              onValueChange={(value) => {
                if (value === "guided" || value === "together" || value === "auto") {
                  onAgentModeChange(value);
                }
              }}
            >
              {isDsw && activeDswMode ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <SelectTrigger
                        size="sm"
                        aria-label={`Agent mode: ${activeDswMode.label}`}
                        className="h-7 w-auto min-w-0 gap-1 border-transparent bg-transparent px-1.5 font-semibold text-foreground text-xs shadow-none hover:bg-muted/60"
                      >
                        <SelectValue>{activeDswMode.label}</SelectValue>
                      </SelectTrigger>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent align="end" className="max-w-xs">
                    <span className="font-medium">{activeDswMode.label}:</span> {activeDswMode.description}
                  </TooltipContent>
                </Tooltip>
              ) : (
                <SelectTrigger
                  size="sm"
                  aria-label="Review mode"
                  className="h-7 w-auto min-w-0 gap-1 border-transparent bg-transparent px-1.5 font-semibold text-foreground text-xs shadow-none hover:bg-muted/60"
                >
                  <SelectValue />
                </SelectTrigger>
              )}
              <SelectContent
                position="popper"
                align="end"
                className={isDsw ? "w-72 max-w-[calc(100vw-2rem)]" : undefined}
              >
                <SelectGroup>
                  {isDsw
                    ? DSW_MODE_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value} className="items-start py-2 text-xs">
                          <span className="flex flex-col gap-0.5">
                            <span className="font-medium text-foreground">{opt.label}</span>
                            <span className="whitespace-normal text-[11px] text-muted-foreground leading-snug">
                              {opt.description}
                            </span>
                          </span>
                        </SelectItem>
                      ))
                    : HSW_REVIEW_MODE_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value} className="text-xs">
                          {opt.label}
                        </SelectItem>
                      ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
    </div>
  );
}
