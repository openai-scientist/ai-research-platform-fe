"use client";

import { useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import {
  ChartColumnBig,
  ChevronDown,
  Download,
  FlaskConical,
  History,
  Package,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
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
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { showConnectionError, useAllDataConnections, useDatasetsByConnection } from "@/hooks/use-data-connections";
import {
  useExportPackageMutation,
  usePackageFeatureAvailable,
  usePackageVersionDetailQuery,
} from "@/hooks/use-dataset-packages";
import { useDatasetDetailQuery, useUpdateDatasetMutation } from "@/hooks/use-datasets-query";
import { useExploreSourcesQuery } from "@/hooks/use-explore";
import { useProjectAccess } from "@/hooks/use-project-access";
import { adminKeys, connectionKeys, projectKeys } from "@/lib/api/query-keys";
import {
  formatPackageError,
  formatVersionSourceLabel,
  isPackageVersion,
  mergeVersionDetail,
  needsVersionLayoutFallback,
  resolveVersionPreviewFlow,
} from "@/lib/api/services/dataset-package-schemas";
import { fetchDataConnections, isGoogleConnection } from "@/lib/api/services/fetch-data-connections";
import {
  connectionOrigin,
  type DatasetItem,
  type DatasetVersionItem,
  fetchDatasets,
} from "@/lib/api/services/fetch-datasets";
import { versionColumnCount } from "@/lib/dataset-version-size";
import { displayDatasetName } from "@/lib/display-filename";
import { projectUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";
import { ProjectRole, ProjectStatus } from "@/types/enums";

import { resolveDatasetExploreAction, resolveVersionExploreAction } from "../explore/_components/explore-url";
import { CONNECTION_PROVIDERS } from "./data-connections/connection-display";
import { DatasetConnectionActions, DatasetConnectionSource } from "./data-connections/dataset-connection-source";
import { useDatasetApproval } from "./dataset-approval";
import { timeAgo } from "./dataset-format";
import { DatasetHistory } from "./dataset-history";
import { DatasetPackageView } from "./dataset-package-view";
import { PersonalColumnsButton } from "./dataset-personal-columns";
import { DatasetSourceIcon } from "./dataset-source-icon";
import { DatasetUsage } from "./dataset-usage";
import { DatasetPreview, UploadVersionButton } from "./dataset-versions";
import { MemberByline } from "./member-byline";
import { saveProjectFile } from "./project-file-download";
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
  return formatVersionSourceLabel(version, (kind) =>
    kind in CONNECTION_PROVIDERS ? CONNECTION_PROVIDERS[kind as keyof typeof CONNECTION_PROVIDERS].label : undefined,
  );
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
  const latest = dataset?.latest_version ?? null;
  const packageAvailable = usePackageFeatureAvailable();
  const access = useProjectAccess(project.id);
  const canReadDatasets = access.context?.permissions.can_read_raw_datasets !== false;
  const exploreSourcesQuery = useExploreSourcesQuery(project.id, canReadDatasets);
  const router = useRouter();
  const queryClient = useQueryClient();
  const [viewing, setViewing] = useState<DatasetVersionItem | null>(null);

  // Fetch GET /versions/{id} for known packages (shared cache with DatasetPackageView) and as a
  // fallback when a version item omits `layout` so package versions never call ordinary CSV preview.
  const latestNeedsDetail = Boolean(
    latest && (isPackageVersion(latest) || (needsVersionLayoutFallback(latest) && packageAvailable)),
  );
  const latestDetailQuery = usePackageVersionDetailQuery(project.id, datasetId, latest?.id, latestNeedsDetail);
  const resolvedLatest = mergeVersionDetail(latest, latestDetailQuery.data?.data);

  const viewingIsDistinct = Boolean(viewing && viewing.id !== latest?.id);
  const viewingNeedsDetail = Boolean(
    viewingIsDistinct &&
      viewing &&
      (isPackageVersion(viewing) || (needsVersionLayoutFallback(viewing) && packageAvailable)),
  );
  const viewingDetailQuery = usePackageVersionDetailQuery(project.id, datasetId, viewing?.id, viewingNeedsDetail);
  const resolvedViewing = viewingIsDistinct ? mergeVersionDetail(viewing, viewingDetailQuery.data?.data) : null;

  let exploreAction = null;
  if (dataset) {
    exploreAction = viewing
      ? resolveVersionExploreAction({
          projectId: project.id,
          version: resolvedViewing ?? viewing,
          sources: exploreSourcesQuery.data,
          canReadDatasets,
        })
      : resolveDatasetExploreAction({
          projectId: project.id,
          dataset: resolvedLatest ? { ...dataset, latest_version: resolvedLatest } : dataset,
          sources: exploreSourcesQuery.data,
          canReadDatasets,
        });
  }
  const [historyOpen, setHistoryOpen] = useState(false);
  const [personalOpen, setPersonalOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [packageEditOpen, setPackageEditOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const exportPackage = useExportPackageMutation(project.id, datasetId);
  // An older version picked in the history, or else the latest.
  const shown = resolvedViewing ?? resolvedLatest;
  const shownDetailQuery = viewingIsDistinct ? viewingDetailQuery : latestDetailQuery;
  const shownFlow = resolveVersionPreviewFlow({
    version: viewingIsDistinct ? viewing : latest,
    detail: shownDetailQuery.data?.data,
    detailPending: shownDetailQuery.isPending,
    detailFailed: shownDetailQuery.isError,
    packageFeatureAvailable: packageAvailable,
  });
  const latestFlow = resolveVersionPreviewFlow({
    version: latest,
    detail: latestDetailQuery.data?.data,
    detailPending: latestDetailQuery.isPending,
    detailFailed: latestDetailQuery.isError,
    packageFeatureAvailable: packageAvailable,
  });
  const shownIsPackage = shownFlow === "package";

  async function handleExportDataPackage() {
    if (!dataset || !shown) return;
    try {
      const download = await exportPackage.mutateAsync({ versionId: shown.id, format: "datapackage" });
      saveProjectFile(download, `${dataset.name}-v${shown.version_number}-datapackage.zip`);
      toast.success("Data Package exported", { description: `${dataset.name} (v${shown.version_number})` });
    } catch (error) {
      toast.error("Couldn't export Data Package", {
        description: formatPackageError(error),
      });
    }
  }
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
    router.push(projectUrl(project, "/datasets"));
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
              <Link prefetch={false} href={projectUrl(project)} className="max-w-48 truncate" title={project.name}>
                {project.name}
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link prefetch={false} href={projectUrl(project, "/datasets")}>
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
              <div className="flex min-w-0 flex-1 basis-80 items-start gap-2.5">
                <DatasetSourceIcon dataset={dataset} version={shown} large />
                <h1 className="min-w-0 break-words pt-0.5 font-heading font-semibold text-xl" title={dataset.name}>
                  {dataset.display_name?.trim() ||
                    displayDatasetName(dataset.name, dataset.latest_version?.original_filename)}
                  {!dataset.name_edited && dataset.display_name && dataset.display_name !== dataset.name && (
                    <span
                      className="ml-2 whitespace-nowrap font-normal text-muted-foreground text-xs"
                      title={`Suggested name for ${dataset.name}`}
                    >
                      Suggested
                    </span>
                  )}
                </h1>
              </div>
              <div className="flex max-w-full flex-wrap items-center gap-2">
                {resolvedLatest && canWrite && project.status !== ProjectStatus.Completed && (
                  <Button asChild>
                    <Link
                      prefetch={false}
                      href={withStageQuery(stageUrl(project, "data"), { new: "1", dataset: dataset.id })}
                    >
                      <FlaskConical data-icon="inline-start" />
                      Prepare this data
                    </Link>
                  </Button>
                )}
                {exploreAction &&
                  (exploreAction.href ? (
                    <Button asChild variant="outline">
                      <Link prefetch={false} href={exploreAction.href}>
                        <ChartColumnBig data-icon="inline-start" />
                        Open in Explore
                      </Link>
                    </Button>
                  ) : (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex">
                          <Button type="button" variant="outline" disabled>
                            <ChartColumnBig data-icon="inline-start" />
                            Open in Explore
                          </Button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">{exploreAction.disabledReason}</TooltipContent>
                    </Tooltip>
                  ))}
                <DatasetConnectionActions dataset={dataset} projectId={project.id} canWrite={canWrite} />
                {canWrite && <UploadVersionButton dataset={dataset} projectId={project.id} />}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline">
                      Actions
                      <ChevronDown data-icon="inline-end" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-56">
                    <DropdownMenuGroup>
                      {shown && shownFlow === "file" && (
                        <DropdownMenuItem asChild>
                          <a href={fetchDatasets.getVersionDownloadUrl(project.id, dataset.id, shown.id)}>
                            <Download />
                            {shown.id === latest?.id ? "Download CSV" : `Download v${shown.version_number}`}
                          </a>
                        </DropdownMenuItem>
                      )}
                      {shownIsPackage && shown && (
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger disabled={exportPackage.isPending}>
                            {exportPackage.isPending ? <Spinner /> : <Download />}
                            Export
                          </DropdownMenuSubTrigger>
                          <DropdownMenuSubContent className="min-w-64">
                            <DropdownMenuItem onSelect={() => void handleExportDataPackage()}>
                              <Package />
                              <span>Data Package (.zip)</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem disabled className="justify-between gap-3">
                              <span>Croissant (JSON-LD)</span>
                              <Badge variant="outline" className="h-4 px-1.5 font-normal text-[10px]">
                                Coming soon
                              </Badge>
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled className="justify-between gap-3">
                              <span>DataCite (JSON)</span>
                              <Badge variant="outline" className="h-4 px-1.5 font-normal text-[10px]">
                                Coming soon
                              </Badge>
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled className="justify-between gap-3">
                              <span>DCAT-US 3.0 (JSON)</span>
                              <Badge variant="outline" className="h-4 px-1.5 font-normal text-[10px]">
                                Coming soon
                              </Badge>
                            </DropdownMenuItem>
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                      )}
                      {shownIsPackage && canWrite && (
                        <DropdownMenuItem onSelect={() => setPackageEditOpen(true)}>
                          <Package />
                          Change how files combine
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
              </div>
            </div>
            {resolvedLatest ? (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-sm tabular-nums">
                <span>v{resolvedLatest.version_number}</span>
                <Dot />
                <span>{resolvedLatest.row_count.toLocaleString("en-US")} rows</span>
                <Dot />
                {/* A multi-file dataset is analysed as its combined table: its width, not the main file's. */}
                <span>
                  {versionColumnCount(resolvedLatest)} columns
                  {resolvedLatest.layout === "package" &&
                    versionColumnCount(resolvedLatest) !== resolvedLatest.column_names.length &&
                    " after joining"}
                </span>
                <Dot />
                {latestFlow === "resolving" ? (
                  <Skeleton className="inline-block h-3.5 w-24 align-middle" />
                ) : (
                  <span>{sourceLabel(resolvedLatest)}</span>
                )}
                <Dot />
                <span className="inline-flex flex-wrap items-center gap-x-1.5">
                  <time
                    dateTime={dataset.updated_at}
                    title={
                      resolvedLatest.source_type === "connection"
                        ? `Fetched ${new Date(resolvedLatest.source.fetched_at).toLocaleString("en-US")} from ${resolvedLatest.source.connection_name}`
                        : new Date(dataset.updated_at).toLocaleString("en-US")
                    }
                  >
                    Updated {timeAgo(dataset.updated_at)}
                  </time>
                  <span>by</span>
                  <MemberByline projectId={project.id} userId={resolvedLatest.created_by_user_id} quiet />
                </span>
                {resolvedLatest.created_by_user_id !== dataset.created_by_user_id && (
                  <>
                    <Dot />
                    <span className="inline-flex flex-wrap items-center gap-x-1.5">
                      <span>added by</span>
                      <MemberByline projectId={project.id} userId={dataset.created_by_user_id} quiet />
                    </span>
                  </>
                )}
                {shownFlow === "file" && (
                  <>
                    <Dot />
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          // biome-ignore lint/a11y/noNoninteractiveTabindex: the explanation must be reachable by keyboard.
                          tabIndex={0}
                          className="inline-flex cursor-help items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          Original kept
                        </span>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">
                        The uploaded values are never changed here. Cleaning happens on a copy in Data preparation.
                      </TooltipContent>
                    </Tooltip>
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
          <DatasetUsage project={project} datasetId={dataset.id} />
          {approval.dialogs}
          {shownFlow === "package" && shown && (
            <DatasetPackageView
              key={shown.id}
              dataset={dataset}
              projectId={project.id}
              version={shown}
              canWrite={canWrite}
              onShowLatest={() => setViewing(null)}
              editOpen={packageEditOpen}
              onEditOpenChange={setPackageEditOpen}
            />
          )}
          {shownFlow === "resolving" && (
            <div role="status" className="flex flex-col gap-4" aria-label="Loading version details">
              <Skeleton className="h-6 w-56" />
              <Skeleton className="h-72 w-full rounded-xl" />
            </div>
          )}
          {(shownFlow === "file" || shownFlow === "empty") && (
            <DatasetPreview
              dataset={dataset}
              projectId={project.id}
              version={shown}
              onShowLatest={() => setViewing(null)}
            />
          )}
          <DatasetHistory
            dataset={dataset}
            projectId={project.id}
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            viewingId={shown?.id}
            resolvedLatest={resolvedLatest}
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
