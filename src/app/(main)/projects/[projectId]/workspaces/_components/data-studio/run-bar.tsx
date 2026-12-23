"use client";

import type { ReactNode } from "react";

import Link from "next/link";

import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AgentMode } from "@/lib/api/services/dsw";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import type { RunDisplay } from "./workspace-model";

type ModeOption = { value: AgentMode; label: string; description: string };

const HSW_MODE_OPTIONS: readonly ModeOption[] = [
  { value: "guided", label: "Guided", description: "Stops at every stage for your sign-off." },
  {
    value: "together",
    label: "Together",
    description: "Stops for the primary question, the hypotheses and the handoff.",
  },
  { value: "auto", label: "Auto", description: "Works through the stages and logs every decision for you to review." },
];

const DSW_MODE_OPTIONS: readonly ModeOption[] = [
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
  variant = "hsw",
  runLabel,
  title,
  status,
  galleryHref,
  backLabel = "Workspaces",
  agentMode,
  onAgentModeChange,
  canWrite = false,
  starter,
}: {
  variant?: "dsw" | "hsw";
  runLabel: string;
  title: string;
  status: RunDisplay;
  historyHref?: string;
  galleryHref: string;
  backLabel?: string;
  agentMode?: AgentMode;
  onAgentModeChange?: (mode: AgentMode) => void;
  canWrite?: boolean;
  /** Who opened the run; shown only where the bar has room. */
  starter?: ReactNode;
}) {
  const modeOptions = variant === "dsw" ? DSW_MODE_OPTIONS : HSW_MODE_OPTIONS;
  const activeMode = modeOptions.find((opt) => opt.value === agentMode) ?? modeOptions[0];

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
        <StatusPill status={status} className="shrink-0" />

        {agentMode && onAgentModeChange && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="hidden text-muted-foreground lg:inline">Mode</span>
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
                  <span className="inline-flex">
                    <SelectTrigger
                      size="sm"
                      aria-label={`Agent mode: ${activeMode.label}`}
                      className="h-7 w-auto min-w-0 gap-1 border-transparent bg-transparent px-1.5 font-semibold text-foreground text-xs shadow-none hover:bg-muted/60"
                    >
                      <SelectValue>{activeMode.label}</SelectValue>
                    </SelectTrigger>
                  </span>
                </TooltipTrigger>
                <TooltipContent align="end" className="max-w-xs">
                  <span className="font-medium">{activeMode.label}:</span> {activeMode.description}
                </TooltipContent>
              </Tooltip>
              <SelectContent position="popper" align="end" className="w-72 max-w-[calc(100vw-2rem)]">
                <SelectGroup>
                  {modeOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} className="items-start py-2 text-xs">
                      <span className="flex flex-col gap-0.5">
                        <span className="font-medium text-foreground">{opt.label}</span>
                        <span className="whitespace-normal text-[11px] text-muted-foreground leading-snug">
                          {opt.description}
                        </span>
                      </span>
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
