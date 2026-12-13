"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { cn } from "cn";
import { ArrowLeft, Check, ChevronDown, Lock, LockOpen, Maximize2, Minimize2, Plus, Square } from "lucide-react";

import { Badge } from "@/components/ui/badge";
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
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { AGENT_MODE_META, AGENT_MODES, type AgentMode } from "@/lib/api/services/dsw";
import { type ProjectWorkspace, WORKSPACE_KIND_INFO, WORKSPACE_KINDS } from "@/lib/api/services/fetch-workspaces";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import { workspacesUrl, workspaceUrl } from "../workspace-links";
import { reviews } from "./run-adapter";
import { type SealControlState, workspaceLabel } from "./studio-model";
import type { UnifiedStudioStatus } from "./timeline-reducer";

const runStatus = {
  done: "completed",
  needs_you: "waiting",
  working: "running",
  checking: "running",
  starting: "running",
  paused: "paused",
  ready: "paused",
  no_data: "waiting",
} as const;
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
export function StudioHeader({
  projectId,
  workspace,
  phaseLabel,
  runLabel,
  workspaces,
  subtitle,
  status,
  fullScreen = false,
  onToggleFullScreen,
  canWrite,
  onNewDataWorkspace,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  phaseLabel?: string;
  runLabel?: string;
  workspaces: readonly ProjectWorkspace[];
  /** What the run works on, e.g. "bank-full · v2". */
  subtitle?: string | null;
  status?: UnifiedStudioStatus;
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
    <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-1.5 border-b bg-background px-3 py-2">
      <TooltipProvider>
        <div className="flex min-w-0 flex-1 basis-full items-center gap-1.5 sm:basis-0 sm:gap-2">
          {runLabel ? (
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="shrink-0"
              title="Back to the workspace. The run keeps its place."
            >
              <Link href={workspaceUrl(projectId, workspace.id)} aria-label="Workspace home">
                <ArrowLeft data-icon="inline-start" />
                <span className="hidden max-w-32 truncate lg:inline">{workspace.name}</span>
              </Link>
            </Button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" asChild className="shrink-0">
                  <Link href={workspacesUrl(projectId)} aria-label="Workspaces">
                    <ArrowLeft />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">Workspaces</TooltipContent>
            </Tooltip>
          )}
          {runLabel && <Separator orientation="vertical" className="h-5 max-md:hidden" />}

          {!runLabel && (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 font-mono font-semibold text-sm"
                      aria-label={`Switch workspace, current ${currentLabel} (${workspace.name})`}
                    >
                      <span>{currentLabel}</span>
                      <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="top">{workspace.name}</TooltipContent>
              </Tooltip>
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
                              if (!active || runLabel) router.push(workspaceUrl(projectId, item.id));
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
          )}

          {runLabel && <b className="shrink-0 whitespace-nowrap font-semibold text-sm">{runLabel}</b>}
          {runLabel && subtitle && (
            <span className="min-w-0 flex-1 truncate text-sm" title={subtitle}>
              · {subtitle}
            </span>
          )}
          {!runLabel && (
            <span
              className="hidden min-w-0 max-w-48 truncate text-muted-foreground text-sm md:inline-block"
              title={workspace.name}
            >
              {workspace.name}
            </span>
          )}

          {status && <StatusPill status={runStatus[status.kind]} className="shrink-0 whitespace-nowrap" />}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {phaseLabel && !fullScreen && (
            <Badge variant="outline" asChild>
              <Button variant="ghost" size="sm" onClick={onToggleFullScreen}>
                {phaseLabel}
              </Button>
            </Badge>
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
                  className="shrink-0"
                >
                  {fullScreen ? <Minimize2 /> : <Maximize2 />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">{fullScreen ? "Exit full screen (Esc)" : "Full screen"}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </TooltipProvider>
    </header>
  );
}
