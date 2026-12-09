"use client";

import { useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { ChartColumnBig, ChevronDown, Download, History, Pencil, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { showConnectionError, useAllDataConnections, useDatasetsByConnection } from "@/hooks/use-data-connections";
import { useDatasetDetailQuery, useUpdateDatasetMutation } from "@/hooks/use-datasets-query";
import { useExploreSourcesQuery } from "@/hooks/use-explore";
import { useProjectAccess } from "@/hooks/use-project-access";
import { adminKeys, connectionKeys, projectKeys } from "@/lib/api/query-keys";
import { fetchDataConnections, isGoogleConnection } from "@/lib/api/services/fetch-data-connections";
import {
  connectionOrigin,
  type DatasetItem,
  type DatasetVersionItem,
  fetchDatasets,
} from "@/lib/api/services/fetch-datasets";
import { ProjectRole } from "@/types/enums";

import { resolveDatasetExploreAction } from "../explore/_components/explore-url";
import { CONNECTION_PROVIDERS } from "./data-connections/connection-display";
import { DatasetConnectionActions, DatasetConnectionSource } from "./data-connections/dataset-connection-source";
import { useDatasetApproval } from "./dataset-approval";
import { timeAgo } from "./dataset-format";
import { DatasetHistory } from "./dataset-history";
import { PersonalColumnsButton } from "./dataset-personal-columns";
import { DatasetSourceIcon } from "./dataset-source-icon";
import { DatasetPreview, UploadVersionButton } from "./dataset-versions";
import { MemberByline } from "./member-byline";
import { WorkspaceFormDialog } from "./workspace-form-dialog";
import { DatasetBodySkeleton } from "./workspace-skeletons";
import { ListState, perform, type WorkspaceProps } from "./workspace-ui";

function DatasetEditDialog({
  dataset,
  projectId,
  open,
  onOpenChange,
}: {
  dataset: DatasetItem;
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const update = useUpdateDatasetMutation(projectId, dataset.id);
  const [name, setName] = useState(dataset.name);
  const [description, setDescription] = useState(dataset.description ?? "");

  return (
    <WorkspaceFormDialog
      title="Edit dataset"
      description="Update the dataset name and description."
      submitLabel="Save dataset"
      open={open}
      onOpenChange={onOpenChange}
      showTrigger={false}
      pending={update.isPending}
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim()) {
          toast.error("Dataset name is required.");
          return;
        }
        return Boolean(
          await perform(() => update.mutateAsync({ name: name.trim(), description: description.trim() }), {
            title: "Dataset saved",
            description: name.trim(),
          }),
        );
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="dataset-edit-name">Name</FieldLabel>
          <Input id="dataset-edit-name" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="dataset-edit-description">Description</FieldLabel>
          <Textarea
            id="dataset-edit-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
      </FieldGroup>
    </WorkspaceFormDialog>
  );
}

/** Where a version came from, in a word or two. */
function sourceLabel(version: DatasetVersionItem) {
  if (version.source_type === "connection") return CONNECTION_PROVIDERS[version.source.connection_kind].label;
  return version.source_type === "upload" ? "CSV upload" : "Public data";
}

/** The separator between facts in the heading. */
function Dot() {
  return (
    <span aria-hidden="true" className="text-muted-foreground/50">
      ·
    </span>
  );
}

export function DatasetDetails({
  project,
  canWrite,
  canManage,
  userId,
  datasetId,
}: WorkspaceProps & { datasetId: string }) {
  const query = useDatasetDetailQuery(project.id, datasetId);
  const dataset = query.data?.data;
  const approval = useDatasetApproval({
    dataset,
    projectId: project.id,
    isManager: project.my_role === ProjectRole.ProjectManager,
    canWrite,
  });
  const latest = dataset?.latest_version;
  const access = useProjectAccess(project.id);
  const canReadDatasets = access.context?.permissions.can_read_raw_datasets !== false;
  const exploreSourcesQuery = useExploreSourcesQuery(project.id, canReadDatasets);
  const exploreAction = dataset
    ? resolveDatasetExploreAction({
        projectId: project.id,
        dataset,
        sources: exploreSourcesQuery.data,
        canReadDatasets,
      })
    : null;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [viewing, setViewing] = useState<DatasetVersionItem | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [personalOpen, setPersonalOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  // An older version picked in the history, or else the latest.
  const shown = viewing ?? latest ?? null;
  // The source of the last dataset imported from it can go with it, for whoever may delete the source.
  const connections = useAllDataConnections(canWrite ? project.id : "");
  const byConnection = useDatasetsByConnection(canWrite ? project.id : "");
  const sourceId = connectionOrigin(latest)?.connection_id;
  const source = connections.data?.find((connection) => connection.id === sourceId);
  const lastFromSource =
    source &&
    (canManage || source.created_by_user_id === userId) &&
    byConnection.data?.get(source.id)?.every((item) => item.id === datasetId)
      ? source
      : undefined;
  const [removeSource, setRemoveSource] = useState(false);

  async function remove(item: DatasetItem) {
    try {
      await fetchDatasets.remove(project.id, item.id);
    } catch (error) {
      toast.error(`Couldn't delete ${item.name}`, {
        description: error instanceof Error ? error.message : "Please try again.",
      });
      return;
    }
    let sourceRemoved = false;
    if (lastFromSource && removeSource) {
      try {
        await fetchDataConnections.remove(project.id, lastFromSource.id);
        sourceRemoved = true;
      } catch (error) {
        showConnectionError(error, project.id);
      }
    }
    toast.success(sourceRemoved ? "Dataset and its source deleted" : "Dataset deleted", { description: item.name });
    router.push(`/projects/${project.id}/datasets`);
    await Promise.all(
      [projectKeys.detail(project.id), projectKeys.lists(), adminKeys.all, connectionKeys.project(project.id)].map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbLink asChild>
              <Link
                prefetch={false}
                href={`/projects/${project.id}`}
                className="max-w-48 truncate"
                title={project.name}
              >
                {project.name}
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link prefetch={false} href={`/projects/${project.id}/datasets`}>
                Datasets
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbPage className="max-w-48 truncate" title={dataset?.name}>
              {dataset?.name ?? "Dataset"}
            </BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <ListState
        pending={query.isPending}
        failed={query.isError}
        empty={false}
        title="Dataset details"
        retry={query.refetch}
        loading={<DatasetBodySkeleton label="Loading dataset" />}
      />
      {dataset && (
        <>
          <header className="flex min-w-0 flex-col gap-3">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <DatasetSourceIcon dataset={dataset} large />
                <h1 className="min-w-0 break-words font-heading font-semibold text-xl">{dataset.name}</h1>
              </div>
              <div className="flex max-w-full flex-wrap items-center gap-2">
                {exploreAction &&
                  (exploreAction.href ? (
                    <Button asChild variant="secondary">
                      <Link prefetch={false} href={exploreAction.href}>
                        <ChartColumnBig data-icon="inline-start" />
                        Open in Explore
                      </Link>
                    </Button>
                  ) : (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex">
                          <Button type="button" variant="secondary" disabled>
                            <ChartColumnBig data-icon="inline-start" />
                            Open in Explore
                          </Button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">{exploreAction.disabledReason}</TooltipContent>
                    </Tooltip>
                  ))}
                <DatasetConnectionActions dataset={dataset} projectId={project.id} canWrite={canWrite} />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline">
                      Actions
                      <ChevronDown data-icon="inline-end" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-56">
                    <DropdownMenuGroup>
                      {shown && (
                        <DropdownMenuItem asChild>
                          <a href={fetchDatasets.getVersionDownloadUrl(project.id, dataset.id, shown.id)}>
                            <Download />
                            {shown.id === latest?.id ? "Download CSV" : `Download v${shown.version_number}`}
                          </a>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => setHistoryOpen(true)}>
                        <History />
                        Version history
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setPersonalOpen(true)}>
                        <ShieldAlert />
                        Personal data
                      </DropdownMenuItem>
                      {canWrite && (
                        <DropdownMenuItem onSelect={() => setEditing(true)}>
                          <Pencil />
                          Edit name and description
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                    {canWrite && (canManage || dataset.created_by_user_id === userId) && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => {
                            // A Google file is listed only while the project has data from it; a database
                            // keeps its sign-in unless asked.
                            setRemoveSource(Boolean(lastFromSource && isGoogleConnection(lastFromSource.kind)));
                            setRemoving(true);
                          }}
                        >
                          <Trash2 />
                          Delete dataset
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                {canWrite && <UploadVersionButton dataset={dataset} projectId={project.id} />}
              </div>
            </div>
            {latest ? (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-sm tabular-nums">
                <span>v{latest.version_number}</span>
                <Dot />
                <span>{latest.row_count.toLocaleString("en-US")} rows</span>
                <Dot />
                <span>{latest.column_names.length} columns</span>
                <Dot />
                <span>{sourceLabel(latest)}</span>
                <Dot />
                <span className="inline-flex flex-wrap items-center gap-x-1.5">
                  <time
                    dateTime={dataset.updated_at}
                    title={
                      latest.source_type === "connection"
                        ? `Fetched ${new Date(latest.source.fetched_at).toLocaleString("en-US")} from ${latest.source.connection_name}`
                        : new Date(dataset.updated_at).toLocaleString("en-US")
                    }
                  >
                    Updated {timeAgo(dataset.updated_at)}
                  </time>
                  <span>by</span>
                  <MemberByline projectId={project.id} userId={latest.created_by_user_id} quiet />
                </span>
                {latest.created_by_user_id !== dataset.created_by_user_id && (
                  <>
                    <Dot />
                    <span className="inline-flex flex-wrap items-center gap-x-1.5">
                      <span>added by</span>
                      <MemberByline projectId={project.id} userId={dataset.created_by_user_id} quiet />
                    </span>
                  </>
                )}
              </p>
            ) : (
              <p className="text-muted-foreground text-sm">No versions yet</p>
            )}
            {dataset.description?.trim() && (
              <p className="max-w-prose whitespace-pre-wrap break-words text-sm">{dataset.description.trim()}</p>
            )}
          </header>
          <PersonalColumnsButton
            dataset={dataset}
            projectId={project.id}
            open={personalOpen}
            onOpenChange={setPersonalOpen}
          />
          {latest?.source_type === "connection" && <DatasetConnectionSource dataset={dataset} />}
          {approval.banner}
          {approval.dialogs}
          <DatasetPreview
            dataset={dataset}
            projectId={project.id}
            version={shown}
            onShowLatest={() => setViewing(null)}
          />
          <DatasetHistory
            dataset={dataset}
            projectId={project.id}
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            viewingId={shown?.id}
            exploreSources={exploreSourcesQuery.data}
            canReadDatasets={canReadDatasets}
            onView={(version) => {
              setViewing(version.id === latest?.id ? null : version);
              setHistoryOpen(false);
            }}
          />
          {canWrite && (
            <DatasetEditDialog
              key={dataset.id}
              dataset={dataset}
              projectId={project.id}
              open={editing}
              onOpenChange={setEditing}
            />
          )}
          <ConfirmDialog
            open={removing}
            onOpenChange={setRemoving}
            title={`Delete ${dataset.name}?`}
            description="Every version and its file will be removed, and this can't be undone. If a research run has used this dataset, it is kept."
            confirmLabel="Delete"
            destructive
            onConfirm={() => void remove(dataset)}
          >
            {lastFromSource && (
              <label htmlFor="remove-dataset-source" className="flex items-start gap-2 text-sm">
                <Checkbox
                  id="remove-dataset-source"
                  className="mt-0.5"
                  checked={removeSource}
                  onCheckedChange={(on) => setRemoveSource(on === true)}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span>Also remove “{lastFromSource.name}” from Data connections</span>
                  <span className="text-muted-foreground text-xs">It is the last dataset from this source.</span>
                </span>
              </label>
            )}
          </ConfirmDialog>
        </>
      )}
    </div>
  );
}
