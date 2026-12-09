"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { cn } from "cn";
import { ArrowLeft, Check, ChevronDown, Lock, LockOpen, Maximize2, Minimize2, Plus } from "lucide-react";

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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { type ProjectWorkspace, WORKSPACE_KIND_INFO, WORKSPACE_KINDS } from "@/lib/api/services/fetch-workspaces";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { workspacesUrl, workspaceUrl } from "../workspace-links";
import { type SealControlState, type StudioStatus, type StudioStatusKind, workspaceLabel } from "./studio-model";
import type { StudioMode } from "./workflow/types";

const STATUS_DOT: Record<StudioStatusKind, string> = {
  no_data: "bg-muted-foreground/60",
  checking: "bg-sky-500",
  working: "bg-sky-500",
  ready: "bg-emerald-500",
  needs_you: "bg-amber-500",
};

const STATUS_TEXT: Record<StudioStatusKind, string> = {
  no_data: "text-muted-foreground",
  checking: "text-sky-700 dark:text-sky-300",
  working: "text-sky-700 dark:text-sky-300",
  ready: "text-muted-foreground",
  needs_you: "text-amber-800 dark:text-amber-300",
};

/** Quiet status: a small dot and text, no filled pill. */
export function StudioStatusDot({ status, className }: { status: StudioStatus; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs",
        STATUS_TEXT[status.kind],
        className,
      )}
    >
      <PulseDot className={STATUS_DOT[status.kind]} pulse={status.pulse} />
      {status.label}
    </span>
  );
}

/**
 * Studio header (44px): icon back button, `DATA-1 ▾` switcher, muted workspace name, status dot,
 * quiet Seal button with tooltip, and Full-screen toggle (`Maximize2` / `Minimize2`).
 */
export function StudioHeader({
  projectId,
  workspace,
  workspaces,
  mode,
  onModeChange,
  status,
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
  mode?: StudioMode;
  onModeChange?: (mode: StudioMode) => void;
  status?: StudioStatus;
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
    <header className="flex h-11 shrink-0 items-center gap-1.5 border-b bg-background px-2 sm:px-3">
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

        <div className="flex min-w-0 flex-1 items-center gap-1.5">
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

          <span className="hidden min-w-0 truncate text-muted-foreground text-sm sm:inline" title={workspace.name}>
            {workspace.name}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {mode && onModeChange && (
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={mode}
              onValueChange={(value) => {
                if (value === "workflow" || value === "explore") {
                  onModeChange(value);
                }
              }}
              aria-label="Data studio mode"
              className="shrink-0"
            >
              <ToggleGroupItem value="workflow" className="h-7 whitespace-nowrap px-2.5 text-xs">
                Workflow
              </ToggleGroupItem>
              <ToggleGroupItem value="explore" className="h-7 whitespace-nowrap px-2.5 text-xs">
                Explore
              </ToggleGroupItem>
            </ToggleGroup>
          )}

          {status && <StudioStatusDot status={status} className="hidden md:inline-flex" />}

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
                    className="whitespace-nowrap font-normal text-muted-foreground hover:text-foreground disabled:opacity-100"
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
