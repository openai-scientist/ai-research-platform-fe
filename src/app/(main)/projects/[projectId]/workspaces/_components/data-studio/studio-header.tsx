"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { cn } from "cn";
import { ArrowLeft, Check, ChevronDown, PanelRight, Plus } from "lucide-react";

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
import { Separator } from "@/components/ui/separator";
import { type ProjectWorkspace, WORKSPACE_KIND_INFO, WORKSPACE_KINDS } from "@/lib/api/services/fetch-workspaces";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { workspacesUrl, workspaceUrl } from "../workspace-links";
import { type StudioStatus, type StudioStatusKind, workspaceLabel } from "./studio-model";

const STATUS_STYLE: Record<StudioStatusKind, { pill: string; dot: string }> = {
  no_data: {
    pill: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground",
  },
  checking: {
    pill: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  working: {
    pill: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  ready: {
    pill: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  needs_you: {
    pill: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    dot: "bg-amber-500",
  },
};

export function StudioStatusPill({ status, className }: { status: StudioStatus; className?: string }) {
  const tone = STATUS_STYLE[status.kind];
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-2.5 font-medium text-xs",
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
 * Full-screen studio header modeled on the Research run workspace:
 * `← Workspaces` | `DATA-1 ▾` switcher | workspace name | StatusPill | side-panel toggle.
 */
export function StudioHeader({
  projectId,
  workspace,
  workspaces,
  status,
  canWrite,
  showAsideToggle = true,
  asideOpen = true,
  onToggleAside,
  onOpenMobileAside,
  onNewDataWorkspace,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  workspaces: readonly ProjectWorkspace[];
  status?: StudioStatus;
  canWrite: boolean;
  showAsideToggle?: boolean;
  asideOpen?: boolean;
  onToggleAside?: () => void;
  onOpenMobileAside?: () => void;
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
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b bg-background px-3 py-2 md:flex-nowrap md:pr-4">
      <Button variant="ghost" size="sm" asChild className="shrink-0 whitespace-nowrap">
        <Link href={workspacesUrl(projectId)}>
          <ArrowLeft data-icon="inline-start" />
          Workspaces
        </Link>
      </Button>

      <Separator orientation="vertical" className="h-5 max-sm:hidden" />

      <div className="flex min-w-0 flex-1 items-center gap-2">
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

        <span className="min-w-0 truncate text-muted-foreground text-sm" title={workspace.name}>
          {workspace.name}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {status && <StudioStatusPill status={status} />}

        {showAsideToggle && onToggleAside && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="max-lg:hidden"
            onClick={onToggleAside}
            aria-pressed={asideOpen}
            aria-label="Show or hide the side panel"
            title="Show or hide the side panel"
          >
            <PanelRight />
          </Button>
        )}

        {showAsideToggle && onOpenMobileAside && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="lg:hidden"
            onClick={onOpenMobileAside}
            aria-label="Open side panel"
            title="Data and activity"
          >
            <PanelRight />
          </Button>
        )}
      </div>
    </header>
  );
}
