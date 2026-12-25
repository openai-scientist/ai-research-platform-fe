"use client";

import { useEffect, useState } from "react";

import { useRouter } from "next/navigation";

import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Mail } from "lucide-react";
import { toast } from "sonner";

import { PageNav, useLoadAll, useLocalPages } from "@/components/page-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApiQuery } from "@/hooks/use-api";
import { useCurrentUserQuery } from "@/hooks/use-auth-query";
import { useInvitationsQuery } from "@/hooks/use-invitations-query";
import { useArchiveProjectMutation, useInfiniteProjects, useRestoreProjectMutation } from "@/hooks/use-projects-query";
import { inboxKeys, invitationKeys } from "@/lib/api/query-keys";
import { fetchInbox, waitingProjects } from "@/lib/api/services/fetch-inbox";
import type { ProjectItem } from "@/lib/api/services/fetch-project";

import { CreateProjectDialog } from "./create-project-dialog";
import { ProjectInvitations } from "./project-invitations";
import { ProjectsBrowser, type ProjectsViewMode, projectShowOptions, projectSortOptions } from "./projects-browser";
import { ProjectsSkeleton } from "./projects-skeleton";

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
  const [status, setStatus] = useState("all");
  const [show, setShow] = useState("all");
  const [sort, setSort] = useState("activity");
  const [tag, setTag] = useState("all");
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

  const filtersActive = debouncedSearch !== "" || status !== "all" || show !== "all" || tag !== "all";
  const tagOptions = [
    { label: "All tags", value: "all" },
    ...[...new Set(query.projects.flatMap((project) => project.tags))]
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ label: name, value: name })),
  ];

  const visible = query.projects
    .filter((project) => status === "all" || project.status === status)
    .filter((project) => show !== "shared" || (userId !== undefined && project.owner_user_id !== userId))
    .filter((project) => tag === "all" || project.tags.includes(tag))
    .sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name) : Date.parse(b.updated_at) - Date.parse(a.updated_at),
    );

  const paged = useLocalPages(visible, {
    pageSize: 24,
    resetKey: `${debouncedSearch}|${status}|${show}|${sort}|${tag}`,
  });

  const invitations = useInvitationsQuery({ limit: 1, offset: 0 });
  const inbox = useApiQuery(inboxKeys.all, (signal) => fetchInbox.getList(signal), { refetchInterval: 60_000 });
  const count = invitations.data?.meta.pagination?.total;
  const waiting = (count ?? 0) > 0;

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
    setStatus("all");
    setShow("all");
    setTag("all");
    setSort("activity");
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
    <div className="flex flex-col gap-4">
      {query.isPending ? (
        <ProjectsSkeleton />
      ) : (
        <ProjectsBrowser
          activeView={activeView}
          onActiveViewChange={setActiveView}
          allProjects={query.projects}
          projects={paged.rows}
          totalFilteredCount={visible.length}
          userId={userId}
          canCreateProject={canCreate}
          onCreateProject={() => setCreateOpen(true)}
          onArchiveProject={(project) => void handleArchive(project)}
          onRestoreProject={(project) => void handleRestore(project)}
          busyProjectId={busyProjectId}
          filtersActive={filtersActive}
          waiting={waitingProjects(inbox.data?.data ?? [])}
          pendingInvitationsCount={count ?? 0}
          onOpenInvitations={() => changeInvitationsOpen(true)}
          toolbarControls={{
            search: { value: search, onChange: setSearch },
            status: { value: status, onChange: setStatus },
            show: { value: show, onChange: setShow, options: projectShowOptions },
            tag: { value: tag, onChange: setTag, options: tagOptions },
            sort: { value: sort, onChange: setSort, options: projectSortOptions },
            onReset: resetFilters,
          }}
          secondaryAction={
            <Button
              type="button"
              variant="outline"
              className={cn(
                "relative h-9 whitespace-nowrap bg-card",
                waiting && "border-primary/50 bg-primary/5 font-medium text-foreground hover:bg-primary/10",
              )}
              onClick={() => changeInvitationsOpen(true)}
              aria-label={
                count === undefined ? "Open project invitations" : `Open project invitations, ${count} pending`
              }
            >
              <Mail data-icon="inline-start" aria-hidden="true" />
              Invitations
              <Badge variant={waiting ? "default" : "secondary"} className="tabular-nums">
                {count ?? (invitations.isPending ? "…" : "—")}
              </Badge>
              {waiting && (
                <span aria-hidden="true" className="absolute -top-1 -right-1 flex size-3">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/50 motion-reduce:animate-none" />
                  <span className="relative inline-flex size-3 rounded-full bg-primary" />
                </span>
              )}
            </Button>
          }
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
