"use client";

import { useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  Clock,
  Columns3,
  Download,
  FileUp,
  GitBranch,
  History,
  Pencil,
  Plug,
  Rows3,
  Trash2,
  UserPlus,
} from "lucide-react";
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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { showConnectionError, useAllDataConnections, useDatasetsByConnection } from "@/hooks/use-data-connections";
import { useDatasetDetailQuery, useUpdateDatasetMutation } from "@/hooks/use-datasets-query";
import { adminKeys, connectionKeys, projectKeys } from "@/lib/api/query-keys";
import { fetchDataConnections, isGoogleConnection } from "@/lib/api/services/fetch-data-connections";
import {
  connectionOrigin,
  type DatasetItem,
  type DatasetVersionItem,
  fetchDatasets,
} from "@/lib/api/services/fetch-datasets";
import { ProjectRole } from "@/types/enums";

import { CONNECTION_PROVIDERS } from "./data-connections/connection-display";
import { DatasetConnectionActions, DatasetConnectionSource } from "./data-connections/dataset-connection-source";
import { DatasetDataUse } from "./dataset-data-use";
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

function HeaderIcon({
  label,
  destructive,
  onClick,
  children,
}: {
  label: string;
  destructive?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          onClick={onClick}
          className={cn("text-muted-foreground", destructive ? "hover:text-destructive" : "hover:text-foreground")}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** One fact about the dataset in the heading: a small icon, then the text. */
function Fact({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/70" />
      <span>{children}</span>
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
  const latest = dataset?.latest_version;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [viewing, setViewing] = useState<DatasetVersionItem | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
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
          <header className="flex min-w-0 flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex min-w-0 items-center gap-2.5">
                <DatasetSourceIcon dataset={dataset} large />
                <h1 className="min-w-0 break-words font-heading font-semibold text-xl">{dataset.name}</h1>
              </div>
              {latest ? (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-muted-foreground text-sm tabular-nums">
                  <Fact icon={GitBranch}>v{latest.version_number}</Fact>
                  <Fact icon={Rows3}>{latest.row_count.toLocaleString("en-US")} rows</Fact>
                  <Fact icon={Columns3}>{latest.column_names.length} columns</Fact>
                  {latest.source_type === "upload" && <Fact icon={FileUp}>CSV upload</Fact>}
                  {latest.source_type === "connection" && (
                    <Fact icon={Plug}>{CONNECTION_PROVIDERS[latest.source.connection_kind].label}</Fact>
                  )}
                  <Fact icon={Clock}>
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
                  </Fact>
                  <MemberByline projectId={project.id} userId={latest.created_by_user_id} />
                  {latest.created_by_user_id !== dataset.created_by_user_id && (
                    <Fact icon={UserPlus}>
                      Added by <MemberByline projectId={project.id} userId={dataset.created_by_user_id} />
                    </Fact>
                  )}
                </div>
              ) : (
                <p className="text-muted-foreground text-sm">No versions yet</p>
              )}
              {dataset.description?.trim() && (
                <p className="mt-1 max-w-prose whitespace-pre-wrap break-words text-sm">{dataset.description.trim()}</p>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {canWrite && (
                <>
                  <HeaderIcon label="Edit name and description" onClick={() => setEditing(true)}>
                    <Pencil />
                  </HeaderIcon>
                  <HeaderIcon
                    label="Delete dataset"
                    destructive
                    onClick={() => {
                      // A Google file is listed only while the project has data from it; a database
                      // keeps its sign-in unless asked.
                      setRemoveSource(Boolean(lastFromSource && isGoogleConnection(lastFromSource.kind)));
                      setRemoving(true);
                    }}
                  >
                    <Trash2 />
                  </HeaderIcon>
                </>
              )}
              <Button variant="outline" onClick={() => setHistoryOpen(true)}>
                <History data-icon="inline-start" />
                History
              </Button>
              <PersonalColumnsButton dataset={dataset} projectId={project.id} />
              {shown && (
                <Button asChild variant="outline">
                  <a href={fetchDatasets.getVersionDownloadUrl(project.id, dataset.id, shown.id)}>
                    <Download data-icon="inline-start" />
                    {shown.id === latest?.id ? "Download CSV" : `Download v${shown.version_number}`}
                  </a>
                </Button>
              )}
              <DatasetConnectionActions dataset={dataset} projectId={project.id} canWrite={canWrite} />
              {canWrite && <UploadVersionButton dataset={dataset} projectId={project.id} />}
            </div>
          </header>
          {latest?.source_type === "connection" && <DatasetConnectionSource dataset={dataset} />}
          <DatasetDataUse
            dataset={dataset}
            projectId={project.id}
            canSeeAll={project.my_role === ProjectRole.ProjectManager}
            canAsk={Boolean(project.my_role)}
          />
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
