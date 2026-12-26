"use client";

import { useEffect, useState } from "react";

import { useSearchParams } from "next/navigation";

import { Eye, FlaskConical, GitCompare, Play, Plus, Send } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApiErrorToast } from "@/hooks/use-api";
import {
  useAssignmentsQuery,
  useOpenDesignWorkspace,
  useProjectDesignsQuery,
  useProjectWorkspacesQuery,
} from "@/hooks/use-design-query";
import { useMembersQuery } from "@/hooks/use-members-query";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { comparable, isOpenRun, runLabel } from "@/lib/design-runs";

import { CompletedProjectNote } from "../../workspaces/_components/completed-project-note";
import { useProjectLinks } from "../../workspaces/_components/data-studio/use-handoffs";
import { useRunRights } from "../../workspaces/_components/use-can-write";
import { WORKSPACE_SECTIONS } from "../workspace-sections";
import { ListState, type WorkspaceProps } from "../workspace-ui";
import { AssignDialog, CompareDialog } from "./design-history";
import { type DesignFilter, DesignsTab, designFilters } from "./design-hub-designs";
import { DesignHandoffs } from "./design-hub-handoffs";
import { HubToolbar } from "./design-hub-shared";
import { DesignRuns, type RunFilter, runFilters } from "./design-runs";
import { NewRunDialog } from "./new-run-dialog";

const TABS = ["designs", "runs", "handoffs"] as const;
type Tab = (typeof TABS)[number];

const TRIGGER =
  "flex-none gap-1.5 rounded-none px-2.5 text-[13px] after:bottom-[-9px] focus-visible:ring-0 max-sm:px-2 max-sm:[&_svg]:hidden";

function Count({ value }: { value: number }) {
  if (value === 0) return null;
  return (
    <span className="rounded-full bg-muted px-1.5 py-px font-mono text-[10.5px] text-muted-foreground tabular-nums">
      {value}
    </span>
  );
}

/** The Design stage page, laid out as the Data and Hypothesis stage hubs: its designs, runs and handoffs. */
export function DesignSection({ project, canWrite, canManage }: WorkspaceProps) {
  const { canStart, completed } = useRunRights(project);
  const params = useSearchParams();
  const workspaces = useProjectWorkspacesQuery(project.id);
  const designWorkspace = workspaces.data?.find((w) => w.kind === "design");
  const list = useProjectDesignsQuery(project.id, designWorkspace?.id);
  const open = useOpenDesignWorkspace(project.id);
  const links = useProjectLinks(project.id);
  useApiErrorToast(["project-links", project.id], links.error);
  const [creating, setCreating] = useState(false);
  const [fromLink, setFromLink] = useState<string>();
  // `?new=1&from=` opens a new run on what that hypothesis run handed on
  const [askedFrom, setAskedFrom] = useState(() => (params.get("new") === "1" ? params.get("from") : null));
  const [boundRun, setBoundRun] = useState<StageRun>();
  const newRun = (linkId?: string, run?: StageRun) => {
    setFromLink(linkId);
    setBoundRun(run);
    setCreating(true);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: opened once, when the handoffs are known
  useEffect(() => {
    if (!askedFrom || !links.data || !designWorkspace) return;
    setAskedFrom(null);
    window.history.replaceState(null, "", window.location.pathname);
    const link = links.data.data.find((l) => l.status === "accepted" && l.source?.run_id === askedFrom);
    if (canStart) newRun(link?.id);
  }, [askedFrom, links.data, designWorkspace]);
  const [comparing, setComparing] = useState(false);
  const [assigning, setAssigning] = useState<{ key: string; text: string } | null>(null);
  const [designFilter, setDesignFilter] = useState<DesignFilter>("all");
  const [designSearch, setDesignSearch] = useState("");
  const [runFilter, setRunFilter] = useState<RunFilter>("all");
  const [runSearch, setRunSearch] = useState(() => params.get("find") ?? "");
  const assignments = useAssignmentsQuery(project.id, designWorkspace?.id);
  const members = useMembersQuery(project.id, undefined, { enabled: canManage || Boolean(assignments.data?.length) });
  const memberName = (userId: string) => {
    const m = members.data?.data.find((x) => x.user_id === userId);
    return m?.display_name ?? m?.email ?? "a member";
  };

  const requested = params.get("tab");
  const tab: Tab = TABS.find((t) => t === requested) ?? "designs";
  // Next keeps useSearchParams in step with the native history, without loading the page again
  const changeTab = (next: string) => {
    // one click reports the tab twice (mousedown, focus) before the hook catches up: ask the address itself
    const query = new URLSearchParams(window.location.search);
    if (next === (TABS.find((t) => t === query.get("tab")) ?? "designs")) return;
    if (next === "designs") query.delete("tab");
    else query.set("tab", next);
    window.history.pushState(null, "", query.size > 0 ? `?${query}` : window.location.pathname);
  };

  const { designs, runs } = list;
  const toCompare = comparable(designs);
  const incoming = (links.data?.data ?? []).filter((l) => l.target?.workspace_id === designWorkspace?.id);
  const config = WORKSPACE_SECTIONS.design;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-heading font-semibold text-2xl tracking-tight sm:text-3xl">{config.title}</h1>
            {!canWrite && (
              <Badge variant="outline" className="gap-1">
                <Eye data-icon="inline-start" />
                Read-only
              </Badge>
            )}
          </div>
          <p className="max-w-2xl text-muted-foreground text-sm">
            {canWrite ? config.description : (config.readOnlyDescription ?? config.description)}
          </p>
        </div>
        {designWorkspace && (
          <div className="flex flex-wrap gap-2">
            {toCompare.length >= 2 && (
              <Button variant="outline" onClick={() => setComparing(true)}>
                <GitCompare data-icon="inline-start" />
                Compare
              </Button>
            )}
            {canStart && (
              <Button
                className="whitespace-nowrap"
                disabled={list.isPending || list.runsFailed}
                onClick={() => newRun()}
              >
                <Plus data-icon="inline-start" />
                New run
              </Button>
            )}
          </div>
        )}
      </header>

      {completed && <CompletedProjectNote project={project} />}

      {!designWorkspace && (
        <>
          <ListState
            pending={workspaces.isPending}
            failed={workspaces.isError}
            empty={false}
            title="Design"
            retry={workspaces.refetch}
          />
          {workspaces.isSuccess && (
            <Empty className="border bg-card">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FlaskConical />
                </EmptyMedia>
                <EmptyTitle>No design workspace yet</EmptyTitle>
                <EmptyDescription>
                  Plan each experiment before it runs: what is compared, how it is measured, how the test stays fair,
                  and when you will call the result.
                </EmptyDescription>
              </EmptyHeader>
              {canWrite && (
                <EmptyContent>
                  <Button
                    disabled={open.isPending}
                    onClick={() =>
                      open.mutate("Design", { onSuccess: () => toast.success("Design workspace opened.") })
                    }
                  >
                    Open the design workspace
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          )}
        </>
      )}

      {designWorkspace && (
        <Tabs value={tab} onValueChange={changeTab} className="min-w-0 gap-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-border/80 border-b pb-2">
            <TabsList variant="line" className="h-8 justify-start gap-1 rounded-none bg-transparent p-0">
              <TabsTrigger value="designs" className={TRIGGER}>
                <FlaskConical className="size-3.5" aria-hidden />
                <span>Designs</span>
                <Count value={designs.length} />
              </TabsTrigger>
              <TabsTrigger value="runs" className={TRIGGER}>
                <Play className="size-3.5" aria-hidden />
                <span>Runs</span>
                {runs.some(isOpenRun) && (
                  <span role="img" className="relative flex size-1.5" aria-label="Active run">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-sky-500 opacity-75" />
                    <span className="relative inline-flex size-1.5 rounded-full bg-sky-500" />
                  </span>
                )}
                <Count value={runs.length} />
              </TabsTrigger>
              <TabsTrigger value="handoffs" className={TRIGGER}>
                <Send className="size-3.5" aria-hidden />
                <span>Handoffs</span>
                <Count value={incoming.length} />
              </TabsTrigger>
            </TabsList>

            {tab === "designs" && (
              <HubToolbar
                noun="designs"
                filters={designFilters(designs)}
                filter={designFilter}
                onFilter={setDesignFilter}
                search={designSearch}
                onSearch={setDesignSearch}
                placeholder="Search designs or questions…"
              />
            )}
            {tab === "runs" && (
              <HubToolbar
                noun="runs"
                filters={runFilters(runs)}
                filter={runFilter}
                onFilter={setRunFilter}
                search={runSearch}
                onSearch={setRunSearch}
                placeholder="Search runs…"
              />
            )}
          </div>

          <TabsContent value="designs" className="flex flex-col gap-4">
            <DesignsTab
              projectId={project.id}
              designs={designs}
              filter={designFilter}
              search={designSearch}
              pending={list.isPending}
              failed={list.isError || list.runsFailed || list.failedRuns.size > 0}
              retry={list.refetch}
              assignments={assignments.data}
              memberName={memberName}
              canWrite={canWrite}
              canManage={canManage}
              runs={runs}
              onAssign={canManage ? setAssigning : undefined}
              onNewRun={canStart ? () => newRun() : undefined}
            />
          </TabsContent>
          <TabsContent value="runs" className="flex flex-col gap-4">
            <DesignRuns
              projectId={project.id}
              workspaceId={designWorkspace.id}
              runs={runs}
              designs={designs}
              failedRuns={list.failedRuns}
              filter={runFilter}
              search={runSearch}
              pending={list.isPending}
              failed={list.runsFailed}
              retry={list.refetch}
              designsPending={list.isFetching}
              canWrite={canWrite}
              onStart={canStart ? () => newRun() : undefined}
              onChoose={(run) => newRun(undefined, run)}
              onShowDesigns={(run) => {
                setDesignFilter("all");
                setDesignSearch(runLabel(run));
                changeTab("designs");
              }}
            />
          </TabsContent>
          <TabsContent value="handoffs" className="flex flex-col gap-4">
            <DesignHandoffs
              projectId={project.id}
              workspaceId={designWorkspace.id}
              links={links}
              canWrite={canWrite}
              onNewRun={canStart ? newRun : undefined}
              openRunId={params.get("approve")}
            />
          </TabsContent>
        </Tabs>
      )}

      {designWorkspace && comparing && toCompare.length >= 2 && (
        <CompareDialog
          open={comparing}
          onOpenChange={setComparing}
          projectId={project.id}
          workspaceId={designWorkspace.id}
          designs={toCompare}
        />
      )}
      {designWorkspace && assigning && (
        <AssignDialog
          open
          onOpenChange={(o) => !o && setAssigning(null)}
          projectId={project.id}
          workspaceId={designWorkspace.id}
          questionKey={assigning.key}
          questionText={assigning.text}
          members={members.data?.data ?? []}
        />
      )}
      {designWorkspace && canWrite && (
        <NewRunDialog
          open={creating}
          onOpenChange={setCreating}
          projectId={project.id}
          workspaceId={designWorkspace.id}
          runs={runs}
          designs={designs}
          boundRun={boundRun}
          initialLinkId={fromLink}
          onShowHandoffs={() => changeTab("handoffs")}
        />
      )}
    </div>
  );
}
