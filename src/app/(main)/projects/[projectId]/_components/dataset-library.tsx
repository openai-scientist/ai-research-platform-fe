"use client";

import { useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ChartColumnBig,
  CircleSlash,
  CloudDownload,
  Eye,
  MoreHorizontal,
  RefreshCw,
  Search,
  SearchX,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { type PagedList, PageNav } from "@/components/page-nav";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { markPackageFeatureUnavailable } from "@/hooks/use-dataset-packages";
import { useExploreSourcesQuery } from "@/hooks/use-explore";
import { useMembersQuery } from "@/hooks/use-members-query";
import { isNamePending, usePendingNameRefresh } from "@/hooks/use-pending-name-refresh";
import { useProjectAccess } from "@/hooks/use-project-access";
import { adminKeys, projectKeys } from "@/lib/api/query-keys";
import { requestContentName } from "@/lib/api/services/content-name-suggestion";
import {
  formatPackageError,
  getPackageFileCount,
  isPackageRouteUnavailable,
  isPackageVersion,
  partitionBulkDownloadItems,
} from "@/lib/api/services/dataset-package-schemas";
import { type DatasetItem, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { hasSeparateTables, tablesText, versionDataBytes } from "@/lib/dataset-version-size";
import { displayDatasetName } from "@/lib/display-filename";
import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl } from "@/lib/projects/project-url";
import { getInitials } from "@/lib/utils";
import { ApiError } from "@/types/api";

import { resolveDatasetExploreAction } from "../explore/_components/explore-url";
import { ApprovalBadge } from "./dataset-approval";
import { formatSize, timeAgo } from "./dataset-format";
import { PackageBadge } from "./dataset-package-badge";
import { DatasetSourceIcon } from "./dataset-source-icon";
import { RoleBadge } from "./member-badges";
import { saveProjectFile } from "./project-file-download";

function RowAction({
  label,
  tooltip,
  onClick,
  href,
  disabled,
  destructive,
  children,
}: {
  label: string;
  tooltip?: string;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  destructive?: boolean;
  children: React.ReactNode;
}) {
  const className = cn("text-muted-foreground", destructive ? "hover:text-destructive" : "hover:text-foreground");
  const tooltipText = tooltip ?? label;
  let trigger: React.ReactNode;
  if (href && !disabled) {
    trigger = (
      <Button asChild variant="ghost" size="icon-sm" className={className} aria-label={label}>
        <Link prefetch={false} href={href}>
          {children}
        </Link>
      </Button>
    );
  } else if (disabled) {
    trigger = (
      <span className="inline-flex">
        <Button variant="ghost" size="icon-sm" className={className} aria-label={label} disabled>
          {children}
        </Button>
      </span>
    );
  } else {
    trigger = (
      <Button variant="ghost" size="icon-sm" className={className} aria-label={label} onClick={onClick}>
        {children}
      </Button>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent className="max-w-xs">{tooltipText}</TooltipContent>
    </Tooltip>
  );
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// Past this many, one summary toast says how many more were refused.
const MAX_FAILURE_TOASTS = 3;

/** 405: the backend predates the bulk routes. */
const isBulkUnsupported = (error: unknown) => error instanceof ApiError && error.status === 405;

export function DatasetLibrary({
  fitRef,
  projectId,
  datasets,
  paged,
  search,
  onSearchChange,
  onlyPending,
  onOnlyPendingChange,
  waitingCount,
  canWrite,
  canManage,
  userId,
  pending,
}: {
  /** Marks where the table starts, so a page holds as many rows as the window fits. */
  fitRef: (node: HTMLElement | null) => void;
  projectId: string;
  /** The rows of the current page. */
  datasets: readonly DatasetItem[];
  paged: PagedList<DatasetItem>;
  search: string;
  onSearchChange: (value: string) => void;
  onlyPending: boolean;
  onOnlyPendingChange: (value: boolean) => void;
  /** Datasets waiting for a manager, across every page. */
  waitingCount: number;
  canWrite: boolean;
  /** A project manager deletes any dataset; a researcher only their own. */
  canManage: boolean;
  userId: string;
  pending: boolean;
}) {
  const queryClient = useQueryClient();
  usePendingNameRefresh(
    projectId,
    datasets.flatMap((item) =>
      item.latest_version && isNamePending(item.latest_version.name_suggestion) ? [item.latest_version.id] : [],
    ),
    projectKeys.datasetLists(projectId),
  );
  const members = useMembersQuery(projectId);
  const access = useProjectAccess(projectId);
  const canReadDatasets = access.context?.permissions.can_read_raw_datasets !== false;
  const exploreSourcesQuery = useExploreSourcesQuery(projectId, canReadDatasets);
  const exploreSources = exploreSourcesQuery.data;
  const uploaderOf = (dataset: DatasetItem) =>
    members.data?.data.find((item) => item.user_id === dataset.created_by_user_id);
  const uploader = (dataset: DatasetItem) => {
    const member = uploaderOf(dataset);
    return member ? (member.display_name ?? member.email) : null;
  };
  const canDelete = (dataset: DatasetItem) => canManage || dataset.created_by_user_id === userId;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<DatasetItem[] | null>(null);

  const term = search.trim();
  const rows = datasets;
  const picked = datasets.filter((dataset) => selected.has(dataset.id));
  const allShownPicked = rows.length > 0 && rows.every((dataset) => selected.has(dataset.id));
  const somePicked = rows.some((dataset) => selected.has(dataset.id));
  const busy = deleting || downloading.size > 0;
  // Nothing to search, sort or pick yet: only the way to the first dataset is shown.
  const empty = !pending && !rows.length && !term && !onlyPending && waitingCount === 0;

  const toggle = (id: string, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  async function download(items: DatasetItem[]) {
    const withVersion = items.filter((dataset) => dataset.latest_version);
    const { files: fileItems, packages: packageItems } = partitionBulkDownloadItems(withVersion);

    // Bulk download skips Data Packages on the backend: notify the user and only bulk-download single-file datasets.
    if (withVersion.length > 1 && packageItems.length > 0) {
      if (fileItems.length === 0) {
        toast.info("Bulk download skips Data Packages", {
          description: "Export each Data Package (.zip) from its row action or dataset page.",
        });
        return;
      }
      const skippedLabel =
        packageItems.length === 1
          ? `"${packageItems[0].name}" is a Data Package and was skipped.`
          : `${packageItems.length} Data Packages were skipped.`;
      toast.info("Bulk download skips Data Packages", {
        description: `${skippedLabel} Export packages (.zip) individually.`,
      });
    }

    const targets = withVersion.length > 1 ? fileItems : withVersion;
    setDownloading(new Set(targets.map((dataset) => dataset.id)));
    if (targets.length > 1) {
      // One request and one file: browsers drop downloads started back to back.
      try {
        saveProjectFile(
          await fetchDatasets.bulkDownload(
            projectId,
            targets.map((dataset) => dataset.id),
          ),
          `datasets-${targets.length}.zip`,
        );
        setDownloading(new Set());
        return;
      } catch (error) {
        // A backend without the zip route answers 405: fall through to one file at a time.
        if (!isBulkUnsupported(error)) {
          toast.error("Couldn't download the datasets", {
            description: formatPackageError(error, "Please try again."),
          });
          setDownloading(new Set());
          return;
        }
      }
    }
    for (const [index, dataset] of targets.entries()) {
      const version = dataset.latest_version;
      if (!version) continue;
      try {
        if (isPackageVersion(version)) {
          saveProjectFile(
            await fetchDatasets.exportVersion(projectId, dataset.id, version.id, "datapackage"),
            `${dataset.name}-datapackage.zip`,
          );
        } else {
          saveProjectFile(
            await fetchDatasets.downloadVersion(projectId, dataset.id, version.id),
            `${dataset.name}.csv`,
          );
        }
      } catch (error) {
        if (isPackageVersion(version) && isPackageRouteUnavailable(error)) {
          markPackageFeatureUnavailable();
        }
        let description = "Please try again.";
        if (isPackageVersion(version) || (error instanceof ApiError && error.code === "USE_PACKAGE_EXPORT")) {
          description = formatPackageError(error);
        } else if (error instanceof Error) {
          description = error.message;
        }
        toast.error(`Couldn't download ${dataset.name}`, { description });
      }
      setDownloading((current) => {
        const next = new Set(current);
        next.delete(dataset.id);
        return next;
      });
      // Browsers drop downloads started back to back.
      if (index < targets.length - 1) await pause(400);
    }
  }

  /** Deletes in one request; false when the backend has no such route, so the caller goes one by one. */
  async function removeMany(items: DatasetItem[]): Promise<boolean> {
    let removed = 0;
    let lastName = "";
    try {
      const { data } = await fetchDatasets.bulkRemove(
        projectId,
        items.map((dataset) => dataset.id),
      );
      removed = data.deleted.length;
      lastName = data.deleted.at(-1)?.name ?? "";
      for (const item of data.deleted) toggle(item.id, false);
      for (const item of data.failed.slice(0, MAX_FAILURE_TOASTS)) {
        toast.error(`Couldn't delete ${item.name ?? "a dataset"}`, { description: item.message });
      }
      if (data.failed.length > MAX_FAILURE_TOASTS) {
        toast.error(`${data.failed.length - MAX_FAILURE_TOASTS} more datasets couldn't be deleted.`);
      }
    } catch (error) {
      if (isBulkUnsupported(error)) return false;
      toast.error("Couldn't delete the datasets", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    }
    await Promise.all(
      [projectKeys.detail(projectId), projectKeys.lists(), adminKeys.all].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
    setDeleting(false);
    if (removed === 1) toast.success("Dataset deleted", { description: lastName });
    else if (removed) toast.success(`${removed} datasets deleted.`);
    return true;
  }

  async function remove(items: DatasetItem[]) {
    setDeleting(true);
    if (items.length > 1 && (await removeMany(items))) return;
    let removed = 0;
    let lastName = "";
    for (const dataset of items) {
      try {
        await fetchDatasets.remove(projectId, dataset.id);
        removed += 1;
        lastName = dataset.name;
        toggle(dataset.id, false);
      } catch (error) {
        toast.error(`Couldn't delete ${dataset.name}`, {
          description: error instanceof Error ? error.message : "Please try again.",
        });
      }
    }
    await Promise.all(
      [projectKeys.detail(projectId), projectKeys.lists(), adminKeys.all].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
    setDeleting(false);
    if (removed === 1) toast.success("Dataset deleted", { description: lastName });
    else if (removed) toast.success(`${removed} datasets deleted.`);
  }

  const columns = canWrite ? 8 : 7;

  return (
    <section ref={fitRef} aria-label="Dataset library" className="flex min-w-0 flex-col rounded-xl border bg-card">
      <div className={cn("flex flex-wrap items-center gap-2 p-4", empty && "hidden")}>
        <InputGroup className="min-w-48 flex-1">
          <InputGroupAddon align="inline-start">
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={search}
            placeholder="Search datasets"
            aria-label="Search datasets"
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </InputGroup>
        {canManage && (waitingCount > 0 || onlyPending) && (
          <Button
            variant={onlyPending ? "default" : "outline"}
            aria-pressed={onlyPending}
            onClick={() => onOnlyPendingChange(!onlyPending)}
          >
            Needs approval ({waitingCount})
          </Button>
        )}
        {picked.length > 0 && (
          <Button variant="outline" disabled={busy} onClick={() => void download(picked)}>
            {downloading.size > 0 ? <Spinner data-icon="inline-start" /> : <CloudDownload data-icon="inline-start" />}
            Download ({picked.length})
          </Button>
        )}
        {picked.length > 0 && canWrite && datasets.some(canDelete) && (
          <Button
            variant="outline"
            disabled={busy || picked.some((dataset) => !canDelete(dataset))}
            title={
              picked.some((dataset) => !canDelete(dataset))
                ? "You can delete only the datasets you uploaded."
                : undefined
            }
            onClick={() => setConfirm(picked)}
          >
            {deleting ? <Spinner data-icon="inline-start" /> : <Trash2 data-icon="inline-start" />}
            Delete ({picked.length})
          </Button>
        )}
      </div>
      <Table className="[&_td]:px-3 [&_th]:px-3">
        <TableHeader className={cn(empty && "hidden")}>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-12">
              <Checkbox
                aria-label="Select all datasets"
                disabled={!rows.length || busy}
                checked={allShownPicked || (somePicked && "indeterminate")}
                onCheckedChange={(checked) => {
                  for (const dataset of rows) toggle(dataset.id, checked === true);
                }}
              />
            </TableHead>
            <TableHead>Name</TableHead>
            <TableHead className="hidden w-56 xl:table-cell">Uploaded by</TableHead>
            <TableHead className="hidden w-16 md:table-cell">Rows</TableHead>
            <TableHead className="hidden w-20 xl:table-cell">Size</TableHead>
            <TableHead className="hidden w-16 xl:table-cell">Version</TableHead>
            <TableHead className="hidden w-28 sm:table-cell">Updated</TableHead>
            <TableHead className={cn("w-12 text-right", canWrite ? "sm:w-36" : "sm:w-32")}>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pending &&
            !datasets.length &&
            [0, 1, 2].map((i) => (
              <TableRow key={i} className="hover:bg-transparent">
                <TableCell colSpan={columns}>
                  <Skeleton className="h-8 w-full" />
                </TableCell>
              </TableRow>
            ))}
          {!pending && !rows.length && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={columns} className="py-14">
                <div className="flex flex-col items-center gap-3 text-center text-muted-foreground text-sm">
                  {term ? (
                    <SearchX className="size-8 text-muted-foreground/70" aria-hidden="true" />
                  ) : (
                    <CircleSlash className="size-8 text-muted-foreground/70" aria-hidden="true" />
                  )}
                  {term ? (
                    <>
                      <p>No datasets match “{term}”.</p>
                      <Button variant="outline" size="sm" onClick={() => onSearchChange("")}>
                        Clear search
                      </Button>
                    </>
                  ) : (
                    <p className="max-w-sm text-pretty">
                      No datasets yet.
                      {canWrite && " Drop a file above or import one from a data connection to get started."}
                    </p>
                  )}
                </div>
              </TableCell>
            </TableRow>
          )}
          {rows.map((dataset) => {
            const version = dataset.latest_version;
            const on = selected.has(dataset.id);
            const details = projectUrl(projectRefOf(projectId), `/datasets/${dataset.id}`);
            const exploreAction = resolveDatasetExploreAction({
              projectId,
              dataset,
              sources: exploreSources,
              canReadDatasets,
            });
            const suggestName =
              canWrite && canDelete(dataset) && version && !isPackageVersion(version)
                ? () => {
                    setNaming(dataset.id);
                    void requestContentName(projectId, "dataset", version.id, dataset.id, { refresh: true }).then(
                      (ok) => {
                        setNaming(null);
                        if (!ok) {
                          toast.error("Could not request a name suggestion.");
                          return;
                        }
                        toast.success("Name suggestion requested");
                        void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
                        setTimeout(
                          () => void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
                          10000,
                        );
                      },
                    );
                  }
                : null;
            const downloadLabel = version && isPackageVersion(version) ? "Export Data Package (.zip)" : "Download CSV";
            return (
              <TableRow key={dataset.id} data-state={on ? "selected" : undefined}>
                <TableCell>
                  <Checkbox
                    aria-label={`Select ${dataset.name}`}
                    checked={on}
                    disabled={busy}
                    onCheckedChange={(checked) => toggle(dataset.id, checked === true)}
                  />
                </TableCell>
                <TableCell className="max-w-0">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-8 shrink-0 place-items-center">
                      <DatasetSourceIcon dataset={dataset} />
                    </span>
                    <div className="flex min-w-0 flex-col">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <Link
                          prefetch={false}
                          href={details}
                          className="line-clamp-2 whitespace-normal break-words font-medium underline-offset-4 hover:underline"
                          title={dataset.name}
                        >
                          {dataset.display_name?.trim() ||
                            displayDatasetName(dataset.name, dataset.latest_version?.original_filename)}
                        </Link>
                        {!dataset.name_edited && dataset.display_name && dataset.display_name !== dataset.name && (
                          <span className="max-w-full truncate text-muted-foreground text-xs">
                            {dataset.name} in runs
                          </span>
                        )}
                        {version && isPackageVersion(version) && <PackageBadge count={getPackageFileCount(version)} />}
                      </div>
                      <ApprovalBadge dataset={dataset} className="mt-0.5 self-start" />
                      {(uploader(dataset) || dataset.description?.trim()) && (
                        <span
                          className={cn(
                            "truncate text-muted-foreground text-xs",
                            // From xl the uploader has a column of its own.
                            !dataset.description?.trim() && "xl:hidden",
                          )}
                          title={[uploader(dataset) && `Uploaded by ${uploader(dataset)}`, dataset.description?.trim()]
                            .filter(Boolean)
                            .join(" · ")}
                        >
                          <span className="xl:hidden">
                            {[uploader(dataset) && `by ${uploader(dataset)}`, dataset.description?.trim()]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          <span className="max-xl:hidden">{dataset.description?.trim()}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden xl:table-cell">
                  {(() => {
                    const member = uploaderOf(dataset);
                    if (!member) return <span className="text-muted-foreground">—</span>;
                    const name = member.display_name ?? member.email;
                    return (
                      <div className="flex min-w-0 items-center gap-2.5" title={`${name} · ${member.email}`}>
                        <Avatar className="size-8 shrink-0">
                          <AvatarImage src={resolveAvatarUrl(member.avatar_url)} alt="" crossOrigin="use-credentials" />
                          <AvatarFallback className="text-[10px]">{getInitials(name)}</AvatarFallback>
                        </Avatar>
                        <div className="flex min-w-0 flex-col items-start gap-0.5">
                          <span className="max-w-full truncate text-sm">{name}</span>
                          <RoleBadge role={member.role} className="h-4 px-1.5 text-[10px]" />
                        </div>
                      </div>
                    );
                  })()}
                </TableCell>
                <TableCell className="hidden text-muted-foreground tabular-nums md:table-cell">
                  {version && hasSeparateTables(version) && tablesText(version)}
                  {version && !hasSeparateTables(version) && version.row_count.toLocaleString("en-US")}
                  {!version && "—"}
                </TableCell>
                <TableCell className="hidden text-muted-foreground tabular-nums xl:table-cell">
                  {version ? formatSize(versionDataBytes(version)) : "—"}
                </TableCell>
                <TableCell className="hidden text-muted-foreground tabular-nums xl:table-cell">
                  {version ? `v${version.version_number}` : "—"}
                </TableCell>
                <TableCell
                  className="hidden text-muted-foreground sm:table-cell"
                  title={new Date(dataset.updated_at).toLocaleString("en-US")}
                >
                  {timeAgo(dataset.updated_at)}
                </TableCell>
                <TableCell>
                  {/* on a phone one menu leaves the room to the name */}
                  <div className="flex justify-end sm:hidden">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${dataset.name}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-60">
                        <DropdownMenuItem asChild>
                          <Link prefetch={false} href={details}>
                            <Eye />
                            View details and versions
                          </Link>
                        </DropdownMenuItem>
                        {exploreAction.href && (
                          <DropdownMenuItem asChild>
                            <Link prefetch={false} href={exploreAction.href}>
                              <ChartColumnBig />
                              Open in Explore
                            </Link>
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem disabled={!version || busy} onSelect={() => void download([dataset])}>
                          <CloudDownload />
                          {downloadLabel}
                        </DropdownMenuItem>
                        {suggestName && (
                          <DropdownMenuItem disabled={naming !== null} onSelect={suggestName}>
                            <RefreshCw />
                            Retry name suggestion
                          </DropdownMenuItem>
                        )}
                        {canWrite && canDelete(dataset) && (
                          <DropdownMenuItem
                            variant="destructive"
                            disabled={busy}
                            onSelect={() => setConfirm([dataset])}
                          >
                            <Trash2 />
                            Delete
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <div className="flex items-center justify-end gap-0.5 max-sm:hidden">
                    {suggestName && (
                      <RowAction label="Retry name suggestion" disabled={naming !== null} onClick={suggestName}>
                        {naming === dataset.id ? <Spinner /> : <RefreshCw />}
                      </RowAction>
                    )}
                    <RowAction
                      label="Open in Explore"
                      tooltip={exploreAction.disabledReason ?? "Open in Explore"}
                      href={exploreAction.href ?? undefined}
                      disabled={!exploreAction.href}
                    >
                      <ChartColumnBig />
                    </RowAction>
                    <RowAction
                      label={downloadLabel}
                      disabled={!version || busy}
                      onClick={() => void download([dataset])}
                    >
                      {downloading.has(dataset.id) ? <Spinner /> : <CloudDownload />}
                    </RowAction>
                    <RowAction label="View details and versions" href={details}>
                      <Eye />
                    </RowAction>
                    {canWrite && canDelete(dataset) && (
                      <RowAction label="Delete" destructive disabled={busy} onClick={() => setConfirm([dataset])}>
                        <Trash2 />
                      </RowAction>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {paged.pageCount > 1 && <PageNav paged={paged} noun="datasets" className="border-t p-4" />}
      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={confirm?.length === 1 ? `Delete ${confirm[0].name}?` : `Delete ${confirm?.length ?? 0} datasets?`}
        description={
          confirm && confirm.length > 1
            ? `${confirm.map((dataset) => dataset.name).join(", ")}. Every version and its file will be removed, and this can't be undone. Datasets a research run has used are kept.`
            : "Every version and its file will be removed, and this can't be undone. If a research run has used this dataset, it is kept."
        }
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (confirm) void remove(confirm);
          setConfirm(null);
        }}
      />
    </section>
  );
}
