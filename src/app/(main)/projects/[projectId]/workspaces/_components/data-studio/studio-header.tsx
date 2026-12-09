"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { cn } from "cn";
import { ArrowLeft, Check, ChevronDown, Lock, LockOpen, Maximize2, Minimize2, Plus, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { AGENT_MODE_META, AGENT_MODES, type AgentMode } from "@/lib/api/services/dsw";
import { type ProjectWorkspace, WORKSPACE_KIND_INFO, WORKSPACE_KINDS } from "@/lib/api/services/fetch-workspaces";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { workspacesUrl, workspaceUrl } from "../workspace-links";
import { PhaseChipPopover } from "./phase-chip-popover";
import { type SealControlState, workspaceLabel } from "./studio-model";
import type { UnifiedStudioStatus } from "./timeline-reducer";
import type { DerivedPhaseState, WorkflowPhaseNumber } from "./workflow/types";

const STATUS_STYLE: Record<UnifiedStudioStatus["kind"], { pill: string; dot: string }> = {
  no_data: {
    pill: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
  checking: {
    pill: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  starting: {
    pill: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  working: {
    pill: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  needs_you: {
    pill: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  paused: {
    pill: "bg-muted text-foreground/80",
    dot: "bg-muted-foreground",
  },
  done: {
    pill: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  ready: {
    pill: "bg-muted text-muted-foreground",
    dot: "bg-emerald-500",
  },
};

export function StudioStatusBadge({ status, className }: { status: UnifiedStudioStatus; className?: string }) {
  const tone = STATUS_STYLE[status.kind];
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-medium text-xs",
        tone.pill,
        className,
      )}
    >
      <PulseDot className={tone.dot} pulse={status.pulse} />
      {status.label}
    </span>
  );
}

/**
 * Unified single-row Studio header:
 * back, `DATA-n ▾` switcher, workspace name, phase chip popover (`02 Understand ●●●●●●●● n/8 ▾`),
 * live status badge, Pause/Stop (cancel running turn), involvement mode Select, seal chip,
 * and full-screen toggle.
 */
export function StudioHeader({
  projectId,
  workspace,
  workspaces,
  activePhase,
  phaseStates,
  onSelectPhase,
  status,
  turnRunning = false,
  stoppingTurn = false,
  onStopTurn,
  agentMode,
  onAgentModeChange,
  sealControl,
  onOpenSeal,
  fullScreen = false,
  onToggleFullScreen,
  canWrite,
  onNewDataWorkspace,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  workspaces: readonly ProjectWorkspace[];
  activePhase?: WorkflowPhaseNumber;
  phaseStates?: readonly DerivedPhaseState[];
  onSelectPhase?: (phase: WorkflowPhaseNumber) => void;
  status?: UnifiedStudioStatus;
  turnRunning?: boolean;
  stoppingTurn?: boolean;
  onStopTurn?: () => void;
  agentMode?: AgentMode;
  onAgentModeChange?: (mode: AgentMode) => void;
  sealControl?: SealControlState;
  onOpenSeal?: () => void;
  fullScreen?: boolean;
  onToggleFullScreen?: () => void;
  canWrite: boolean;
  onNewDataWorkspace: () => void;
}) {
  const router = useRouter();
  const currentLabel = workspaceLabel(workspaces, workspace);

  const grouped = WORKSPACE_KINDS.map((kind) => ({
    kind,
    label: WORKSPACE_KIND_INFO[kind].label,
    items: workspaces.filter((item) => item.kind === kind),
  })).filter((group) => group.items.length > 0);

  return (
    <header className="flex h-12 shrink-0 items-center gap-1.5 overflow-x-auto border-b bg-background px-2 sm:gap-2 sm:px-3">
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" asChild className="shrink-0">
              <Link href={workspacesUrl(projectId)} aria-label="Workspaces">
                <ArrowLeft />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Workspaces</TooltipContent>
        </Tooltip>

        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 font-mono font-semibold text-sm"
                aria-label={`Switch workspace, current ${currentLabel}`}
              >
                <span>{currentLabel}</span>
                <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-64">
              {grouped.map((group, groupIndex) => (
                <div key={group.kind}>
                  {groupIndex > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
                  <DropdownMenuGroup>
                    {group.items.map((item) => {
                      const itemLabel = workspaceLabel(workspaces, item);
                      const active = item.id === workspace.id;
                      return (
                        <DropdownMenuItem
                          key={item.id}
                          onSelect={() => {
                            if (!active) router.push(workspaceUrl(projectId, item.id));
                          }}
                        >
                          <Check className={cn("shrink-0", active ? "opacity-100" : "opacity-0")} />
                          <span className="shrink-0 font-mono text-muted-foreground text-xs">{itemLabel}</span>
                          <span className="min-w-0 flex-1 truncate">{item.name}</span>
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuGroup>
                </div>
              ))}
              {canWrite && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuItem onSelect={onNewDataWorkspace}>
                      <Plus />
                      <span>New Data workspace</span>
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <span
            className="hidden min-w-0 max-w-36 truncate text-muted-foreground text-sm xl:inline"
            title={workspace.name}
          >
            {workspace.name}
          </span>

          {activePhase && phaseStates && onSelectPhase && (
            <>
              <span aria-hidden="true" className="hidden h-4 w-px shrink-0 bg-border sm:inline-block" />
              <PhaseChipPopover activePhase={activePhase} states={phaseStates} onSelectPhase={onSelectPhase} />
            </>
          )}

          {status && <StudioStatusBadge status={status} className="hidden md:inline-flex" />}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {turnRunning && canWrite && onStopTurn && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={stoppingTurn}
              onClick={onStopTurn}
              className="h-7 whitespace-nowrap text-xs"
            >
              <Square data-icon="inline-start" className="size-3 fill-current" />
              Stop
            </Button>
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
              <SelectTrigger
                size="sm"
                aria-label="Involvement mode"
                className="h-7 shrink-0 whitespace-nowrap px-2 text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end" position="popper" className="min-w-56">
                {AGENT_MODES.map((modeKey) => (
                  <SelectItem key={modeKey} value={modeKey} className="py-1.5 text-xs">
                    <span className="flex flex-col">
                      <span className="font-medium text-foreground">{AGENT_MODE_META[modeKey].label}</span>
                      <span className="max-w-52 whitespace-normal text-[11px] text-muted-foreground">
                        {AGENT_MODE_META[modeKey].description}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {sealControl && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={!sealControl.clickable}
                    onClick={() => sealControl.clickable && onOpenSeal?.()}
                    className="h-7 whitespace-nowrap font-normal text-muted-foreground text-xs hover:text-foreground disabled:opacity-100"
                  >
                    {sealControl.tone === "idle" ? (
                      <LockOpen data-icon="inline-start" aria-hidden="true" />
                    ) : (
                      <Lock data-icon="inline-start" aria-hidden="true" />
                    )}
                    {sealControl.label}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                {sealControl.tooltip}
              </TooltipContent>
            </Tooltip>
          )}

          {onToggleFullScreen && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={onToggleFullScreen}
                  aria-pressed={fullScreen}
                  aria-label={fullScreen ? "Exit full screen" : "Full screen"}
                >
                  {fullScreen ? <Minimize2 /> : <Maximize2 />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{fullScreen ? "Exit full screen (Esc)" : "Full screen"}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </TooltipProvider>
    </header>
  );
}
