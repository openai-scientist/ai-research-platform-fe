"use client";

import { useEffect, useState } from "react";

import { useRouter } from "next/navigation";

import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { FolderPlus, Mail } from "lucide-react";
import { toast } from "sonner";

import { PageNav, useLoadAll, useLocalPages } from "@/components/page-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApiQuery } from "@/hooks/use-api";
import { useCurrentUserQuery } from "@/hooks/use-auth-query";
import { useInvitationsQuery } from "@/hooks/use-invitations-query";
import { useArchiveProjectMutation, useInfiniteProjects, useRestoreProjectMutation } from "@/hooks/use-projects-query";
import { inboxKeys, invitationKeys, projectKeys } from "@/lib/api/query-keys";
import { fetchInbox, waitingProjects } from "@/lib/api/services/fetch-inbox";
import { fetchProject, type ProjectItem } from "@/lib/api/services/fetch-project";

import { CreateProjectDialog } from "./create-project-dialog";
import { filterProjects, NO_FILTERS, type ProjectFilters } from "./project-filters";
import { ProjectInvitations } from "./project-invitations";
import { ProjectsBrowser } from "./projects-browser";
import { ProjectFoldersSkeleton } from "./projects-skeleton";
import { ProjectsToolbar, type ProjectsViewMode } from "./projects-toolbar";

export function WorkspaceProjects({
  canCreate,
  initialInvitationsOpen = false,
}: {
  readonly canCreate: boolean;
  readonly initialInvitationsOpen?: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [invitationsOpen, setInvitationsOpen] = useState(initialInvitationsOpen);
  const [invitationsBusy, setInvitationsBusy] = useState(false);
  useEffect(() => {
    if (initialInvitationsOpen) setInvitationsOpen(true);
  }, [initialInvitationsOpen]);

  const [createOpen, setCreateOpen] = useState(false);
  const [activeView, setActiveView] = useState<ProjectsViewMode>("grid");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const user = useCurrentUserQuery();
  const userId = user.data?.user.id;
  const archiveProject = useArchiveProjectMutation();
  const restoreProject = useRestoreProjectMutation();

  const query = useInfiniteProjects(
    {
      include_archived: true,
      ...(debouncedSearch ? { q: debouncedSearch } : {}),
    },
    { placeholderData: keepPreviousData },
  );

  useLoadAll(query);

  const invitations = useInvitationsQuery({ limit: 1, offset: 0 });
  const inbox = useApiQuery(inboxKeys.all, (signal) => fetchInbox.getList(signal), { refetchInterval: 60_000 });
  const progress = useApiQuery(projectKeys.progress(), (signal) => fetchProject.progress(signal), {
    refetchInterval: 60_000,
  });
  const invited = invitations.data?.meta.pagination?.total ?? 0;
  const waiting = new Map(waitingProjects(inbox.data?.data ?? []).map((item) => [item.id, item.count]));
  const progressOf = progress.data && new Map(progress.data.map((item) => [item.project_id, item]));
  const visible = filterProjects(query.projects, filters, { waiting, progress: progressOf, userId });
  const filtered = Object.entries(NO_FILTERS).some(([key, value]) => filters[key as keyof ProjectFilters] !== value);
  const tags = [...new Set(query.projects.flatMap((project) => project.tags))].sort((a, b) => a.localeCompare(b));

  const paged = useLocalPages(visible, {
    pageSize: 24,
    resetKey: [debouncedSearch, ...Object.values(filters)].join("|"),
  });

  function changeInvitationsOpen(open: boolean) {
    if (!open && invitationsBusy) return;
    setInvitationsOpen(open);
    if (open) void queryClient.invalidateQueries({ queryKey: invitationKeys.all });
    else {
      const url = new URL(window.location.href);
      if (url.searchParams.get("tab") === "invitations") {
        url.searchParams.delete("tab");
        router.replace(url.pathname + url.search, { scroll: false });
      }
    }
  }

  function resetFilters() {
    setSearch("");
    setDebouncedSearch("");
    setFilters(NO_FILTERS);
  }

  async function handleArchive(project: ProjectItem) {
    setBusyProjectId(project.id);
    try {
      await archiveProject.mutateAsync(project.id);
      toast.success("Project archived", { description: project.name });
    } catch {
      // Shared mutation hook displays the API error toast.
    } finally {
      setBusyProjectId(null);
    }
  }

  async function handleRestore(project: ProjectItem) {
    setBusyProjectId(project.id);
    try {
      await restoreProject.mutateAsync(project.id);
      toast.success("Project restored", { description: project.name });
    } catch {
      // Shared mutation hook displays the API error toast.
    } finally {
      setBusyProjectId(null);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-4">
        <h1 className="font-(family-name:--font-lora) mr-auto text-3xl tracking-tight">Projects</h1>
        <div className="max-sm:order-last max-sm:w-full">
          <ProjectsToolbar
            search={search}
            onSearchChange={setSearch}
            filters={filters}
            onFiltersChange={setFilters}
            tags={tags}
            filtered={filtered}
            onReset={resetFilters}
            activeView={activeView}
            onActiveViewChange={setActiveView}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-9 bg-card"
          onClick={() => changeInvitationsOpen(true)}
          aria-label={`Open project invitations, ${invited} pending`}
        >
          <Mail data-icon="inline-start" aria-hidden="true" />
          <span className="max-sm:hidden">Invitations</span>
          {invited > 0 && <Badge className="bg-amber-400 text-black tabular-nums">{invited}</Badge>}
        </Button>
        {canCreate && (
          <Button type="button" className="h-9" onClick={() => setCreateOpen(true)}>
            <FolderPlus data-icon="inline-start" aria-hidden="true" />
            New project
          </Button>
        )}
      </div>
      {query.isPending ? (
        <ProjectFoldersSkeleton />
      ) : (
        <ProjectsBrowser
          activeView={activeView}
          projects={paged.rows}
          progress={progress.isError ? null : progressOf}
          waiting={waiting}
          canCreateProject={canCreate}
          filtersActive={debouncedSearch !== "" || filtered}
          onReset={resetFilters}
          onArchiveProject={(project) => void handleArchive(project)}
          onRestoreProject={(project) => void handleRestore(project)}
          busyProjectId={busyProjectId}
          footer={<PageNav paged={paged} noun="projects" />}
        />
      )}
      {query.isError && (
        <Button
          type="button"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void (!query.data ? query.refetch() : query.loadMore())}
          className="self-start"
        >
          Retry
        </Button>
      )}
      {canCreate && <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />}
      <Dialog open={invitationsOpen} onOpenChange={changeInvitationsOpen}>
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
          showCloseButton={!invitationsBusy}
          onEscapeKeyDown={(event) => {
            if (invitationsBusy) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (invitationsBusy) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>Project invitations</DialogTitle>
            <DialogDescription>Accept an invitation to join a project, or decline it.</DialogDescription>
          </DialogHeader>
          <ProjectInvitations embedded onBusyChange={setInvitationsBusy} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
