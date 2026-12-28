"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { cn } from "cn";
import { formatDistanceToNowStrict } from "date-fns";
import {
  Archive,
  Bell,
  ChevronRight,
  Copy,
  Database,
  ExternalLink,
  FlaskConical,
  FolderOpen,
  FolderPlus,
  Grid2X2,
  Lightbulb,
  List,
  Mail,
  MoreVertical,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Target,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { WaitingProject } from "@/lib/api/services/fetch-inbox";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { getProjectAccess, PROJECT_ROLE_LABELS } from "@/lib/auth/project-access";
import { PROJECT_STATUS_LABELS } from "@/lib/projects/project-status";
import { projectUrl } from "@/lib/projects/project-url";
import { ProjectRole, ProjectStatus } from "@/types/enums";

import { ProjectAvatar } from "./project-avatar";
import { PROJECT_STATUS_DOT_CLASSES, ProjectStatusRing } from "./project-status-ring";

export type ProjectsViewMode = "grid" | "list";

export interface ProjectsFilterOption {
  readonly label: string;
  readonly value: string;
}

export interface ProjectsToolbarControls {
  readonly search: { readonly value: string; readonly onChange: (value: string) => void };
  readonly status: { readonly value: string; readonly onChange: (value: string) => void };
  readonly show: {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly options: ProjectsFilterOption[];
  };
  readonly tag: {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly options: ProjectsFilterOption[];
  };
  readonly sort: {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly options: ProjectsFilterOption[];
  };
  readonly onReset: () => void;
}

export const projectShowOptions: ProjectsFilterOption[] = [
  { label: "All projects", value: "all" },
  { label: "Shared with me", value: "shared" },
];

export const projectSortOptions: ProjectsFilterOption[] = [
  { label: "Last activity", value: "activity" },
  { label: "Name", value: "name" },
];

const CORE_OVERVIEW_STATUSES: ProjectStatus[] = [
  ProjectStatus.NeedsReview,
  ProjectStatus.Researching,
  ProjectStatus.DataReady,
  ProjectStatus.Completed,
];

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

function getRoleSummary(project: ProjectItem, currentUserId: string | undefined): { label: string; isShared: boolean } {
  const isShared = currentUserId !== undefined && project.owner_user_id !== currentUserId;
  if (!isShared) return { label: "You own this", isShared: false };
  const roleLabel = project.my_role ? PROJECT_ROLE_LABELS[project.my_role] : "Member";
  return { label: `Shared · ${roleLabel}`, isShared: true };
}

function getProjectSummaryText(project: ProjectItem): string | null {
  const objective = project.objective?.trim();
  if (objective) return objective;
  const description = project.description?.trim();
  if (description) return description;
  return null;
}

function ProjectActionsMenu({
  project,
  busy,
  onArchive,
  onRestore,
}: {
  readonly project: ProjectItem;
  readonly busy: boolean;
  readonly onArchive?: (project: ProjectItem) => void;
  readonly onRestore?: (project: ProjectItem) => void;
}) {
  const router = useRouter();
  const access = getProjectAccess(project.my_role, project.status);
  const canArchive = access.canManage && project.status !== ProjectStatus.Archived && Boolean(onArchive);
  const canRestore =
    project.status === ProjectStatus.Archived && project.my_role === ProjectRole.ProjectManager && Boolean(onRestore);

  async function copyLink() {
    const url = `${window.location.origin}${projectUrl(project)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Project link copied", { description: project.name });
    } catch {
      toast.error("Could not copy project link.");
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={busy}
          aria-label={`Actions for ${project.name}`}
          onClick={(event) => event.stopPropagation()}
          className="text-muted-foreground hover:text-foreground"
        >
          <MoreVertical className="size-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48" onClick={(event) => event.stopPropagation()}>
        <DropdownMenuItem onSelect={() => router.push(projectUrl(project))}>
          <ExternalLink aria-hidden="true" />
          Open workspace
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push(projectUrl(project, "/dataset"))}>
          <Database aria-hidden="true" />
          Data
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push(projectUrl(project, "/hypothesis"))}>
          <Lightbulb aria-hidden="true" />
          Hypothesis
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push(projectUrl(project, "/design"))}>
          <FlaskConical aria-hidden="true" />
          Design
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void copyLink()}>
          <Copy aria-hidden="true" />
          Copy project link
        </DropdownMenuItem>
        {canArchive && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => onArchive?.(project)}>
              <Archive aria-hidden="true" />
              Archive project
            </DropdownMenuItem>
          </>
        )}
        {canRestore && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onRestore?.(project)}>
              <RotateCcw aria-hidden="true" />
              Restore project
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ProjectsBrowser({
  activeView: controlledView,
  onActiveViewChange,
  allProjects,
  projects,
  totalFilteredCount,
  userId,
  canCreateProject = true,
  filtersActive = false,
  waiting,
  pendingInvitationsCount = 0,
  onOpenInvitations,
  toolbarControls,
  onCreateProject,
  onArchiveProject,
  onRestoreProject,
  busyProjectId = null,
  secondaryAction,
  footer,
}: {
  readonly activeView?: ProjectsViewMode;
  readonly onActiveViewChange?: (view: ProjectsViewMode) => void;
  readonly allProjects: ProjectItem[];
  readonly projects: ProjectItem[];
  readonly totalFilteredCount: number;
  readonly userId: string | undefined;
  readonly canCreateProject?: boolean;
  readonly filtersActive?: boolean;
  /** What waits for the person, by project. */
  readonly waiting: readonly WaitingProject[];
  readonly pendingInvitationsCount?: number;
  readonly onOpenInvitations?: () => void;
  readonly toolbarControls: ProjectsToolbarControls;
  readonly onCreateProject?: () => void;
  readonly onArchiveProject?: (project: ProjectItem) => void;
  readonly onRestoreProject?: (project: ProjectItem) => void;
  readonly busyProjectId?: string | null;
  readonly secondaryAction?: ReactNode;
  readonly footer?: ReactNode;
}) {
  const [internalView, setInternalView] = useState<ProjectsViewMode>(controlledView ?? "grid");
  const activeView = controlledView ?? internalView;
  const searchInputRef = useRef<HTMLInputElement>(null);

  function setActiveView(next: ProjectsViewMode) {
    setInternalView(next);
    onActiveViewChange?.(next);
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const statusCounts = allProjects.reduce<Record<ProjectStatus, number>>(
    (acc, project) => {
      acc[project.status] = (acc[project.status] ?? 0) + 1;
      return acc;
    },
    {
      [ProjectStatus.Draft]: 0,
      [ProjectStatus.DataReady]: 0,
      [ProjectStatus.Researching]: 0,
      [ProjectStatus.NeedsReview]: 0,
      [ProjectStatus.Completed]: 0,
      [ProjectStatus.Archived]: 0,
    },
  );

  const overviewStatuses: ProjectStatus[] = [
    ...CORE_OVERVIEW_STATUSES,
    ...(statusCounts[ProjectStatus.Draft] > 0 || toolbarControls.status.value === ProjectStatus.Draft
      ? [ProjectStatus.Draft]
      : []),
    ...(statusCounts[ProjectStatus.Archived] > 0 || toolbarControls.status.value === ProjectStatus.Archived
      ? [ProjectStatus.Archived]
      : []),
  ];

  const [allWaiting, setAllWaiting] = useState(false);
  const waitingCount = waiting.reduce((sum, project) => sum + project.count, 0) + pendingInvitationsCount;
  const popoverFilterActive =
    toolbarControls.show.value !== "all" ||
    toolbarControls.tag.value !== "all" ||
    toolbarControls.sort.value !== "activity";
  const selectedStatus =
    toolbarControls.status.value !== "all" ? (toolbarControls.status.value as ProjectStatus) : null;

  return (
    <div className="flex flex-col gap-5">
      {/* Top Single-Row Search & Controls Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            ref={searchInputRef}
            type="search"
            value={toolbarControls.search.value}
            onChange={(event) => toolbarControls.search.onChange(event.target.value)}
            placeholder="Search Projects..."
            aria-label="Search projects"
            className="h-9 bg-card pr-10 pl-9 text-sm"
          />
          {toolbarControls.search.value ? (
            <button
              type="button"
              onClick={() => toolbarControls.search.onChange("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-block">
              /
            </kbd>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Filter and sort projects"
                className="relative size-9 bg-card"
              >
                <SlidersHorizontal className="size-4" aria-hidden="true" />
                {popoverFilterActive && (
                  <span aria-hidden="true" className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary" />
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 space-y-3 p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-foreground text-xs">Filter &amp; sort</span>
                {(popoverFilterActive || selectedStatus !== null) && (
                  <button
                    type="button"
                    onClick={toolbarControls.onReset}
                    className="cursor-pointer text-muted-foreground text-xs hover:text-foreground hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="projects-filter-show" className="block text-muted-foreground text-xs">
                  Show
                </label>
                <Select value={toolbarControls.show.value} onValueChange={toolbarControls.show.onChange}>
                  <SelectTrigger id="projects-filter-show" className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {toolbarControls.show.options.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="text-xs">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {toolbarControls.tag.options.length > 1 && (
                <div className="space-y-1.5">
                  <label htmlFor="projects-filter-tag" className="block text-muted-foreground text-xs">
                    Tag
                  </label>
                  <Select value={toolbarControls.tag.value} onValueChange={toolbarControls.tag.onChange}>
                    <SelectTrigger id="projects-filter-tag" className="h-8 w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {toolbarControls.tag.options.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value} className="text-xs">
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="projects-filter-sort" className="block text-muted-foreground text-xs">
                  Sort by
                </label>
                <Select value={toolbarControls.sort.value} onValueChange={toolbarControls.sort.onChange}>
                  <SelectTrigger id="projects-filter-sort" className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {toolbarControls.sort.options.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="text-xs">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </PopoverContent>
          </Popover>

          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            value={activeView}
            onValueChange={(value) => {
              if (value === "grid" || value === "list") setActiveView(value);
            }}
            aria-label="Project view"
            className="h-9 bg-card"
          >
            <ToggleGroupItem value="grid" aria-label="Grid view" className="h-9 w-9 px-0">
              <Grid2X2 className="size-4" aria-hidden="true" />
            </ToggleGroupItem>
            <ToggleGroupItem value="list" aria-label="List view" className="h-9 w-9 px-0">
              <List className="size-4" aria-hidden="true" />
            </ToggleGroupItem>
          </ToggleGroup>

          {secondaryAction}

          {canCreateProject && (
            <Button type="button" onClick={onCreateProject} className="h-9 whitespace-nowrap">
              <FolderPlus data-icon="inline-start" aria-hidden="true" />
              New Project
            </Button>
          )}
        </div>
      </div>

      {/* 2-Column Vercel Shell: Left Rail + Right Main Projects */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[268px_minmax(0,1fr)]">
        {/* Left Rail. On a phone its two cards stand around the projects: what waits on the user comes first. */}
        <aside
          className="contents lg:sticky lg:top-6 lg:order-1 lg:flex lg:flex-col lg:gap-4"
          aria-label="Workspace overview"
        >
          {/* 1. Overview: how the projects split by status, each row a filter. */}
          <section
            aria-labelledby="projects-overview-heading"
            className="order-3 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:order-none"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="projects-overview-heading" className="font-medium text-muted-foreground text-xs">
                Overview
              </h2>
              <p className="text-muted-foreground text-xs">
                <span className="font-semibold text-2xl text-foreground tabular-nums tracking-tight">
                  {allProjects.length}
                </span>{" "}
                {allProjects.length === 1 ? "project" : "projects"}
              </p>
            </div>
            {allProjects.length > 0 && (
              <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
                {overviewStatuses
                  .filter((status) => statusCounts[status] > 0)
                  .map((status) => (
                    <span
                      key={status}
                      className={cn(
                        "h-full first:rounded-l-full last:rounded-r-full",
                        PROJECT_STATUS_DOT_CLASSES[status],
                      )}
                      style={{ flexGrow: statusCounts[status] }}
                    />
                  ))}
              </div>
            )}
            <div className="-mx-1.5 flex flex-col gap-0.5">
              {[null, ...overviewStatuses].map((status) => {
                const value = status ?? "all";
                const count = status ? statusCounts[status] : allProjects.length;
                const isActive = toolbarControls.status.value === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => toolbarControls.status.onChange(isActive || !status ? "all" : status)}
                    aria-pressed={isActive}
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors",
                      isActive ? "bg-muted font-medium text-foreground" : "text-foreground/80 hover:bg-muted/60",
                      count === 0 && !isActive && "text-muted-foreground",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          status ? PROJECT_STATUS_DOT_CLASSES[status] : "bg-foreground/70",
                          count === 0 && "opacity-40",
                        )}
                        aria-hidden="true"
                      />
                      <span className="truncate">{status ? PROJECT_STATUS_LABELS[status] : "All projects"}</span>
                    </span>
                    <span className="shrink-0 text-muted-foreground text-xs tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. What waits on the user: reviews and invitations. */}
          <section
            aria-labelledby="projects-alerts-heading"
            className={cn(
              "flex flex-col gap-2.5 rounded-xl border border-border bg-card p-4 lg:order-none",
              waitingCount > 0 ? "order-first" : "order-2",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="projects-alerts-heading" className="font-medium text-muted-foreground text-xs">
                Needs you
              </h2>
              {waitingCount > 0 && (
                <span className="rounded-full bg-amber-500/15 px-1.5 py-px font-medium text-[11px] text-amber-800 tabular-nums dark:text-amber-300">
                  {waitingCount}
                </span>
              )}
            </div>
            {waitingCount > 0 ? (
              <ul className="-mx-1.5 flex flex-col gap-0.5">
                {pendingInvitationsCount > 0 && onOpenInvitations && (
                  <li>
                    <button
                      type="button"
                      onClick={onOpenInvitations}
                      className="group flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted/60"
                    >
                      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Mail className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-[13px] text-foreground">
                          {pendingInvitationsCount}{" "}
                          {pendingInvitationsCount === 1 ? "pending invitation" : "pending invitations"}
                        </span>
                        <span className="block text-muted-foreground text-xs">Waiting for your answer</span>
                      </span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                )}
                {(allWaiting ? waiting : waiting.slice(0, 3)).map((project) => (
                  <li key={project.id}>
                    <Link
                      href={projectUrl(project, "/needs-you")}
                      prefetch={false}
                      className="group flex items-center gap-2.5 rounded-md px-2 py-2 transition-colors hover:bg-muted/60"
                    >
                      <ProjectAvatar projectId={project.id} name={project.name} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 break-words font-medium text-[13px] text-foreground leading-snug">
                          {project.name}
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-amber-700 text-xs dark:text-amber-300">
                          <span className="size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                          <span className="line-clamp-2 min-w-0 break-words">{project.note}</span>
                        </span>
                        {project.since && (
                          <span className="mt-0.5 block text-muted-foreground text-xs">
                            Waiting for {formatDistanceToNowStrict(new Date(project.since))}
                          </span>
                        )}
                      </span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
                {waiting.length > 3 && (
                  <li>
                    <button
                      type="button"
                      onClick={() => setAllWaiting((shown) => !shown)}
                      className="cursor-pointer px-2 pt-1 text-left text-muted-foreground text-xs hover:text-foreground hover:underline"
                    >
                      {allWaiting ? "Show fewer" : `Show all ${waiting.length} projects`}
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-muted-foreground text-xs">
                <Bell className="size-3.5 shrink-0" aria-hidden="true" />
                Nothing waits on you right now.
              </p>
            )}
          </section>
        </aside>

        {/* Right Main Column: Projects */}
        <section className="order-1 flex min-w-0 flex-col gap-3 lg:order-2" aria-labelledby="projects-list-heading">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <h1 id="projects-list-heading" className="font-semibold text-foreground text-xs tracking-tight">
                Projects
              </h1>
              {selectedStatus && (
                <button
                  type="button"
                  onClick={() => toolbarControls.status.onChange("all")}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-foreground transition-colors hover:bg-muted"
                >
                  <span
                    className={cn("size-1.5 rounded-full", PROJECT_STATUS_DOT_CLASSES[selectedStatus])}
                    aria-hidden="true"
                  />
                  <span>{PROJECT_STATUS_LABELS[selectedStatus]}</span>
                  <X className="size-3 text-muted-foreground" aria-hidden="true" />
                </button>
              )}
            </div>
            <span className="shrink-0 font-mono text-[11.5px] text-muted-foreground tabular-nums">
              {totalFilteredCount} {totalFilteredCount === 1 ? "project" : "projects"}
            </span>
          </div>

          {projects.length === 0 ? (
            <Empty className="min-h-64 rounded-lg border border-border bg-card" role="status">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FolderOpen aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>{filtersActive ? "No matching projects" : "No projects yet"}</EmptyTitle>
                <EmptyDescription>
                  {filtersActive
                    ? "No project matches the current search and filters. Clear filters to see all workspaces."
                    : canCreateProject
                      ? "Create a research project to get started, or accept an invitation to join a workspace."
                      : "You haven't joined any projects yet. Check your invitations or ask a project manager to invite you."}
                </EmptyDescription>
              </EmptyHeader>
              {filtersActive && (
                <Button type="button" variant="outline" size="sm" onClick={toolbarControls.onReset}>
                  Clear filters
                </Button>
              )}
            </Empty>
          ) : activeView === "list" ? (
            <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {projects.map((project) => {
                const role = getRoleSummary(project, userId);
                const summary = getProjectSummaryText(project);
                const subtitle = project.domain?.trim()
                  ? `${project.domain.trim()} · ${PROJECT_STATUS_LABELS[project.status]}`
                  : PROJECT_STATUS_LABELS[project.status];
                const dateLabel = formatShortDate(project.updated_at);

                return (
                  <div
                    key={project.id}
                    className="group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45 md:grid-cols-[minmax(180px,0.95fr)_minmax(200px,1.45fr)_auto] md:gap-4"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ProjectAvatar projectId={project.id} name={project.name} />
                      <div className="min-w-0">
                        <Link
                          href={projectUrl(project)}
                          prefetch={false}
                          className="line-clamp-2 break-words font-semibold text-foreground text-sm outline-none after:absolute after:inset-0 focus-visible:underline group-hover:underline"
                          title={project.name}
                        >
                          {project.name}
                        </Link>
                        <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
                          <span
                            className={cn("size-1.5 shrink-0 rounded-full", PROJECT_STATUS_DOT_CLASSES[project.status])}
                            aria-hidden="true"
                          />
                          <span className="truncate">{subtitle}</span>
                        </p>
                      </div>
                    </div>

                    <div className="hidden min-w-0 flex-col gap-0.5 md:flex">
                      <p className="flex min-w-0 items-center gap-1.5 text-foreground/90 text-xs">
                        <Target className="size-3.5 shrink-0 text-muted-foreground" aria-label="Objective" />
                        <span className={cn("truncate", !summary && "text-muted-foreground italic")}>
                          {summary ?? "No objective added yet"}
                        </span>
                      </p>
                      <p className="flex min-w-0 items-center gap-1.5 truncate text-muted-foreground text-xs">
                        <span className="truncate">{role.label}</span>
                        {project.tags.length > 0 && (
                          <span className="truncate font-mono text-[11px]">
                            ·{" "}
                            {project.tags
                              .slice(0, 2)
                              .map((t) => `#${t}`)
                              .join(" ")}
                          </span>
                        )}
                        {dateLabel && <span className="shrink-0">· Updated {dateLabel}</span>}
                      </p>
                    </div>

                    <div className="relative z-10 flex shrink-0 items-center gap-1.5">
                      {/* Kept in place on every row so the columns line up; shown only when a review waits. */}
                      <span className={cn(project.status !== ProjectStatus.NeedsReview && "invisible")}>
                        <ProjectStatusRing status={project.status} />
                      </span>
                      <ProjectActionsMenu
                        project={project}
                        busy={busyProjectId === project.id}
                        onArchive={onArchiveProject}
                        onRestore={onRestoreProject}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
              {projects.map((project) => {
                const role = getRoleSummary(project, userId);
                const summary = getProjectSummaryText(project);
                const subtitle = project.domain?.trim()
                  ? `${project.domain.trim()} · ${PROJECT_STATUS_LABELS[project.status]}`
                  : PROJECT_STATUS_LABELS[project.status];
                const dateLabel = formatShortDate(project.updated_at);

                return (
                  <article
                    key={project.id}
                    className="group relative flex flex-col gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-foreground/25 hover:bg-muted/20"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <ProjectAvatar projectId={project.id} name={project.name} />
                        <div className="min-w-0">
                          <Link
                            href={projectUrl(project)}
                            prefetch={false}
                            className="line-clamp-2 break-words font-semibold text-foreground text-sm leading-snug outline-none after:absolute after:inset-0 focus-visible:underline group-hover:underline"
                            title={project.name}
                          >
                            {project.name}
                          </Link>
                          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
                            <span
                              className={cn(
                                "size-1.5 shrink-0 rounded-full",
                                PROJECT_STATUS_DOT_CLASSES[project.status],
                              )}
                              aria-hidden="true"
                            />
                            <span className="truncate">{subtitle}</span>
                          </p>
                        </div>
                      </div>

                      <div className="relative z-10 flex shrink-0 items-center gap-1">
                        {project.status === ProjectStatus.NeedsReview && <ProjectStatusRing status={project.status} />}
                        <ProjectActionsMenu
                          project={project}
                          busy={busyProjectId === project.id}
                          onArchive={onArchiveProject}
                          onRestore={onRestoreProject}
                        />
                      </div>
                    </div>

                    <div className="mt-auto flex flex-col gap-1">
                      <p className="flex min-w-0 items-center gap-1.5 text-foreground/90 text-xs">
                        <Target className="size-3.5 shrink-0 text-muted-foreground" aria-label="Objective" />
                        <span className={cn("truncate", !summary && "text-muted-foreground italic")}>
                          {summary ?? "No objective added yet"}
                        </span>
                      </p>
                      <p className="flex min-w-0 items-center gap-1.5 truncate text-muted-foreground text-xs">
                        <span className="truncate">{role.label}</span>
                        {project.tags.length > 0 && (
                          <span className="truncate font-mono text-[11px]">· #{project.tags[0]}</span>
                        )}
                        {dateLabel && <span className="shrink-0">· Updated {dateLabel}</span>}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {footer}
        </section>
      </div>
    </div>
  );
}
