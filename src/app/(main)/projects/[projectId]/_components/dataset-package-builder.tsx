"use client";

import { useEffect, useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { Archive, FileSpreadsheet, FileText, Package, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useCreatePackageVersionMutation, usePatchPackageMutation } from "@/hooks/use-dataset-packages";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { adminKeys, projectKeys } from "@/lib/api/query-keys";
import {
  buildLocalCombinePreview,
  type CombineReport,
  EMPTY_PACKAGE_METADATA,
  formatCombineRefusal,
  formatPackageError,
  isPackageRouteUnavailable,
  isTabularFormat,
  MAX_PACKAGE_RESOURCES,
  metadataFormFromDescriptor,
  metadataPayloadFromForm,
  PACKAGE_ERROR_MESSAGES,
  PACKAGE_RESOURCE_ROLES,
  type PackageMetadataFormState,
  type PackageResourceRole,
  type PackageVersionDetail,
  type PatchPackageResourceInput,
  sharedColumnsForLookup,
  validatePackageRoles,
} from "@/lib/api/services/dataset-package-schemas";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";

import { formatSize } from "./dataset-format";
import { RESOURCE_ROLE_META, ResourceRoleBadge } from "./dataset-package-badge";
import { DatasetPackageCombineReport } from "./dataset-package-combine-report";
import { inspectPackageFiles, isZipFile, packageNameFor } from "./dataset-package-inspect";
import { DatasetPackageRelations } from "./dataset-package-relations";

interface BuilderResourceRow {
  id: string;
  name: string;
  filename: string;
  format: string;
  bytes: number;
  row_count: number | null;
  column_names: string[];
  sample_rows?: string[][];
  isTabular: boolean;
  approximate: boolean;
  role: PackageResourceRole;
  key: string | null;
  file?: File;
}

const LICENSE_SUGGESTIONS = ["CC-BY-4.0", "CC0-1.0", "MIT", "ODbL-1.0", "Apache-2.0"] as const;

function LookupKeyControl({
  row,
  sharedCols,
  needsManualKey,
  busy,
  fullWidth = false,
  onChange,
}: {
  row: BuilderResourceRow;
  sharedCols: readonly string[];
  needsManualKey: boolean;
  busy: boolean;
  fullWidth?: boolean;
  onChange: (value: string) => void;
}) {
  if (row.role !== "lookup") {
    return fullWidth ? null : <span className="text-muted-foreground text-xs">—</span>;
  }
  if (sharedCols.length > 0) {
    return (
      <Select value={row.key ?? ""} disabled={busy} onValueChange={onChange}>
        <SelectTrigger size="sm" className={fullWidth ? "w-full" : "w-40"} aria-label={`Join key for ${row.name}`}>
          <SelectValue placeholder={fullWidth ? "Choose join key" : "Choose key"} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {sharedCols.map((col) => (
              <SelectItem key={col} value={col}>
                {col}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    );
  }
  if (needsManualKey) {
    return (
      <Input
        value={row.key ?? ""}
        disabled={busy}
        onChange={(event) => onChange(event.target.value)}
        placeholder={fullWidth ? "Join key column" : "Key column"}
        aria-label={`Join key for ${row.name}`}
        className={fullWidth ? "h-7 text-xs" : "h-7 w-40 text-xs"}
      />
    );
  }
  return (
    <span className={fullWidth ? "self-center text-muted-foreground text-xs" : "text-muted-foreground text-xs"}>
      {fullWidth ? "No shared columns with primary" : "No shared columns"}
    </span>
  );
}

function rowsFromVersionDetail(detail: PackageVersionDetail): BuilderResourceRow[] {
  return detail.resources.map((resource) => ({
    id: resource.id || resource.name,
    name: resource.name,
    filename: resource.original_filename ?? resource.path ?? resource.name,
    format: resource.format,
    bytes: resource.bytes,
    row_count: resource.row_count,
    column_names: resource.column_names,
    isTabular: isTabularFormat(resource.format),
    approximate: false,
    role: resource.role,
    key: resource.key,
  }));
}

function resolvePatchResources(
  draftRows: readonly BuilderResourceRow[],
  serverDetail: PackageVersionDetail | null,
): PatchPackageResourceInput[] {
  if (!serverDetail || serverDetail.resources.length === 0) {
    return draftRows.map((row) => ({
      name: row.name,
      role: row.role,
      key: row.role === "lookup" ? (row.key ?? null) : null,
    }));
  }
  return serverDetail.resources.map((serverRes) => {
    const match =
      draftRows.find((row) => row.name === serverRes.name) ??
      draftRows.find(
        (row) =>
          row.filename.toLowerCase() === (serverRes.original_filename ?? "").toLowerCase() ||
          serverRes.path.toLowerCase().endsWith(row.filename.toLowerCase()),
      );
    const role = match?.role ?? serverRes.role;
    const key = role === "lookup" ? (match?.key ?? serverRes.key ?? null) : null;
    return { name: serverRes.name, role, key };
  });
}

export interface DatasetPackageBuilderProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  /** Present when adding a new package version or editing an existing package version. */
  datasetId?: string;
  datasetName?: string;
  /** Initial files dropped/selected for a new package or new package version. */
  initialFiles?: File[];
  /** Present when editing roles/keys/metadata of an existing unused package version. */
  initialVersion?: PackageVersionDetail | null;
  onSuccess?: (result: { datasetId: string; versionId?: string }) => void;
}

export function DatasetPackageBuilderDialog({
  open,
  onOpenChange,
  projectId,
  datasetId,
  datasetName,
  initialFiles = [],
  initialVersion = null,
  onSuccess,
}: DatasetPackageBuilderProps) {
  const queryClient = useQueryClient();
  const isEditMode = Boolean(initialVersion);
  const needsDatasetTarget = !datasetId && !isEditMode;
  const singleZip = !isEditMode && initialFiles.length === 1 && isZipFile(initialFiles[0]);

  const existingDatasetsQuery = useDatasetsQuery(
    projectId,
    { limit: 100 },
    { enabled: open && needsDatasetTarget, silentErrorCodes: ["DATASET_ACCESS_DENIED"] },
  );
  const existingDatasets = existingDatasetsQuery.data?.data ?? [];

  const [targetMode, setTargetMode] = useState<"new" | "existing">("new");
  const [selectedDatasetId, setSelectedDatasetId] = useState("");
  const [name, setName] = useState("");
  const [rows, setRows] = useState<BuilderResourceRow[]>([]);
  const [inspecting, setInspecting] = useState(false);
  const [metadata, setMetadata] = useState<PackageMetadataFormState>({ ...EMPTY_PACKAGE_METADATA });
  const [activeTab, setActiveTab] = useState<"resources" | "metadata">("resources");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [creatingDataset, setCreatingDataset] = useState(false);
  const [rolesEdited, setRolesEdited] = useState(false);

  // After uploading a zip, the builder transitions to configuring the server-parsed package version.
  const [uploadedTarget, setUploadedTarget] = useState<{
    datasetId: string;
    datasetName?: string;
    version: PackageVersionDetail;
  } | null>(null);

  const createVersion = useCreatePackageVersionMutation(projectId, setUploadProgress);
  const patchPackage = usePatchPackageMutation(projectId);

  const busy = creatingDataset || createVersion.isPending || patchPackage.isPending;

  // Initialize state whenever the dialog opens with new files or a version to edit.
  useEffect(() => {
    if (!open) return;
    setActiveTab("resources");
    setUploadProgress(null);
    setUploadedTarget(null);
    setRolesEdited(false);
    setTargetMode(singleZip ? "existing" : "new");
    setSelectedDatasetId("");

    if (initialVersion) {
      setName(datasetName ?? initialVersion.descriptor?.title ?? "");
      setRows(rowsFromVersionDetail(initialVersion));
      setMetadata(metadataFormFromDescriptor(initialVersion.descriptor));
      setInspecting(false);
      return;
    }

    const defaultName = datasetName ?? packageNameFor(initialFiles);
    setName(defaultName);
    setMetadata({ ...EMPTY_PACKAGE_METADATA, title: defaultName });

    if (singleZip) {
      setRows([]);
      setInspecting(false);
      return;
    }

    let cancelled = false;
    setInspecting(true);
    void inspectPackageFiles(initialFiles).then((inspected) => {
      if (cancelled) return;
      setRows(inspected);
      setInspecting(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, initialFiles, initialVersion, datasetName, singleZip]);

  // Pre-select the first existing dataset when targeting an existing dataset.
  useEffect(() => {
    if (!open || !needsDatasetTarget || selectedDatasetId || existingDatasets.length === 0) return;
    setSelectedDatasetId(existingDatasets[0].id);
  }, [open, needsDatasetTarget, selectedDatasetId, existingDatasets]);

  const primaryRow = useMemo(() => rows.find((row) => row.role === "primary") ?? null, [rows]);

  const combineReport = useMemo<CombineReport | null>(() => {
    if (!rolesEdited && uploadedTarget?.version.combine) return uploadedTarget.version.combine;
    if (!rolesEdited && initialVersion?.combine) return initialVersion.combine;
    if (rows.length === 0) return null;
    return buildLocalCombinePreview(rows);
  }, [rows, rolesEdited, uploadedTarget, initialVersion]);

  const roleValidation = useMemo(() => validatePackageRoles(rows), [rows]);

  function updateRowRole(id: string, nextRole: PackageResourceRole) {
    setRolesEdited(true);
    setRows((current) => {
      const currentPrimary = current.find((item) => item.role === "primary");
      return current.map((item) => {
        if (item.id !== id) return item;
        if (nextRole !== "lookup") return { ...item, role: nextRole, key: null };
        const shared =
          currentPrimary && currentPrimary.id !== item.id
            ? sharedColumnsForLookup(currentPrimary.column_names, item.column_names)
            : [];
        return { ...item, role: nextRole, key: item.key && shared.includes(item.key) ? item.key : (shared[0] ?? null) };
      });
    });
  }

  function updateRowKey(id: string, nextKey: string) {
    setRolesEdited(true);
    setRows((current) => current.map((item) => (item.id === id ? { ...item, key: nextKey || null } : item)));
  }

  function removeDraftRow(id: string) {
    setRolesEdited(true);
    setRows((current) => current.filter((item) => item.id !== id));
  }

  async function addMoreFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    const incoming = Array.from(fileList).filter((file) => !isZipFile(file));
    if (!incoming.length) {
      toast.error("Drop individual files to add them to this package, or upload a single zip archive on its own.");
      return;
    }
    const existingFiles = rows.map((row) => row.file).filter((file): file is File => Boolean(file));
    if (existingFiles.length + incoming.length > MAX_PACKAGE_RESOURCES) {
      toast.error(PACKAGE_ERROR_MESSAGES.PACKAGE_TOO_MANY_RESOURCES);
      return;
    }
    const inspected = await inspectPackageFiles([...existingFiles, ...incoming]);
    const previousByFilename = new Map(rows.map((row) => [row.filename, row]));
    setRolesEdited(true);
    setRows(
      inspected.map((item) => {
        const prev = previousByFilename.get(item.filename);
        return prev ? { ...item, role: prev.role, key: prev.key } : item;
      }),
    );
  }

  async function fetchFullVersionDetail(
    targetDatasetId: string,
    version: PackageVersionDetail,
  ): Promise<PackageVersionDetail> {
    if (version.resources.length > 0 && version.combine) return version;
    try {
      return (await fetchDatasets.getVersionDetail(projectId, targetDatasetId, version.id)).data;
    } catch {
      return version;
    }
  }

  async function handleZipUpload() {
    const zipFile = initialFiles[0];
    if (!zipFile) return;
    const targetDatasetId = datasetId ?? selectedDatasetId;
    if (!targetDatasetId) {
      toast.error("Choose an existing dataset to add this zip package version to.");
      return;
    }
    const targetDatasetName =
      datasetName ?? existingDatasets.find((item) => item.id === targetDatasetId)?.name ?? undefined;
    try {
      const createdVersion = await createVersion.mutateAsync({ datasetId: targetDatasetId, files: [zipFile] });
      const fullDetail = await fetchFullVersionDetail(targetDatasetId, createdVersion.data);
      setUploadedTarget({ datasetId: targetDatasetId, datasetName: targetDatasetName, version: fullDetail });
      setRows(rowsFromVersionDetail(fullDetail));
      setMetadata(metadataFormFromDescriptor(fullDetail.descriptor));
      setRolesEdited(false);
      toast.success("Archive inspected", {
        description: "Review the resource roles, lookup keys, and metadata below.",
      });
    } catch (error) {
      if (isPackageRouteUnavailable(error)) {
        toast.info(formatPackageError(error));
        onOpenChange(false);
        return;
      }
      toast.error(formatPackageError(error, "Could not upload the archive. Please try again."));
    } finally {
      setUploadProgress(null);
    }
  }

  async function handleSubmit() {
    if (singleZip && !uploadedTarget) {
      await handleZipUpload();
      return;
    }

    if (!roleValidation.valid) {
      toast.error(roleValidation.issues[0]?.message ?? "Fix the resource roles before saving.");
      setActiveTab("resources");
      return;
    }

    const metadataPayload = metadataPayloadFromForm(metadata);

    // Editing an existing version or finishing a zip upload -> PATCH /versions/{id}/package.
    if (initialVersion || uploadedTarget) {
      const targetVersion = uploadedTarget?.version ?? initialVersion;
      if (!targetVersion) return;
      const targetDatasetId = uploadedTarget?.datasetId ?? targetVersion.dataset_id;
      const result = await patchPackage
        .mutateAsync({
          datasetId: targetDatasetId,
          versionId: targetVersion.id,
          body: {
            resources: resolvePatchResources(rows, targetVersion),
            metadata: metadataPayload,
          },
        })
        .catch(() => null);
      if (!result) return;
      const savedRefusal = result.data.combine?.refusals[0];
      if (result.data.combine?.status === "refused" && savedRefusal) {
        toast.warning("Package saved, but combination is refused", {
          description: formatCombineRefusal(savedRefusal),
        });
      } else {
        const label = uploadedTarget?.datasetName ?? datasetName ?? (name.trim() || `v${result.data.version_number}`);
        toast.success(uploadedTarget ? "Package version saved" : "Package updated", {
          description: label,
        });
      }
      onOpenChange(false);
      onSuccess?.({ datasetId: targetDatasetId, versionId: result.data.id });
      return;
    }

    // Creating a package version from multiple files -> POST /versions/package then PATCH /versions/{id}/package.
    const filesToUpload = rows.map((row) => row.file).filter((file): file is File => Boolean(file));
    if (filesToUpload.length === 0) {
      toast.error("Add at least one file to create a package.");
      return;
    }

    const creatingNew = needsDatasetTarget && targetMode === "new";
    const trimmedName = name.trim();
    if (creatingNew && trimmedName.length < 2) {
      toast.error("Dataset name must be at least 2 characters.");
      return;
    }

    let targetDatasetId = datasetId ?? selectedDatasetId;
    let resolvedLabel =
      datasetName ?? existingDatasets.find((item) => item.id === targetDatasetId)?.name ?? trimmedName;

    if (!creatingNew && !targetDatasetId) {
      toast.error("Choose a dataset to add this package version to.");
      return;
    }

    try {
      if (creatingNew) {
        const seedFile = primaryRow?.file ?? rows.find((row) => row.isTabular)?.file;
        if (!seedFile) {
          toast.error(PACKAGE_ERROR_MESSAGES.PACKAGE_NO_TABLE);
          return;
        }
        setCreatingDataset(true);
        const createdDataset = await fetchDatasets.create(projectId, {
          name: trimmedName,
          description: metadata.description.trim() || undefined,
          file: seedFile,
        });
        targetDatasetId = createdDataset.data.id;
        resolvedLabel = createdDataset.data.name;
        setCreatingDataset(false);
      }

      const createdVersion = await createVersion.mutateAsync({
        datasetId: targetDatasetId,
        files: filesToUpload,
      });
      const serverDetail = await fetchFullVersionDetail(targetDatasetId, createdVersion.data);
      const targetVersionId = serverDetail.id;

      let patchedDetail: PackageVersionDetail | null = null;
      try {
        const patched = await fetchDatasets.patchPackage(projectId, targetDatasetId, targetVersionId, {
          resources: resolvePatchResources(rows, serverDetail),
          metadata: metadataPayload,
        });
        patchedDetail = patched.data;
        await Promise.all(
          [
            projectKeys.detail(projectId),
            projectKeys.lists(),
            projectKeys.dataset(projectId, targetDatasetId),
            adminKeys.all,
          ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
        );
      } catch (patchError) {
        if (!isPackageRouteUnavailable(patchError)) {
          toast.warning("Package uploaded, but roles or metadata could not be saved", {
            description: formatPackageError(patchError, "Edit the package on its detail page."),
          });
        }
      }

      const refused = patchedDetail?.combine?.status === "refused" ? patchedDetail.combine.refusals[0] : null;
      if (refused) {
        toast.warning("Data package created with a combine refusal", {
          description: formatCombineRefusal(refused),
        });
      } else {
        toast.success(creatingNew ? "Data package created" : "New package version uploaded", {
          description: resolvedLabel,
        });
      }
      onOpenChange(false);
      onSuccess?.({ datasetId: targetDatasetId, versionId: targetVersionId });
    } catch (error) {
      if (isPackageRouteUnavailable(error)) {
        toast.info(formatPackageError(error));
        onOpenChange(false);
        return;
      }
      toast.error(formatPackageError(error, "Could not create the package. Please try again."));
    } finally {
      setCreatingDataset(false);
      setUploadProgress(null);
    }
  }

  const awaitingZipUpload = singleZip && !uploadedTarget;
  let dialogTitle = `Upload package version for ${datasetName ?? "dataset"}`;
  if (isEditMode) dialogTitle = "Edit data package";
  else if (awaitingZipUpload) dialogTitle = "Upload data package archive";
  else if (uploadedTarget) dialogTitle = "Configure uploaded package";
  else if (needsDatasetTarget) dialogTitle = "Create a data package";

  let submitLabel = "Upload package version";
  if (awaitingZipUpload) submitLabel = "Upload & inspect zip";
  else if (isEditMode || uploadedTarget) submitLabel = "Save package";
  else if (needsDatasetTarget && targetMode === "new") submitLabel = "Create package";

  const keywordTags = metadata.keywords
    .split(/[,\n]/)
    .map((tag) => tag.trim())
    .filter(Boolean);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (busy) return;
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="flex max-h-[min(90dvh,calc(100dvh-2rem))] min-w-0 flex-col gap-4 overflow-hidden sm:max-w-4xl">
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle className="flex min-w-0 items-center gap-2">
            <Package className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{dialogTitle}</span>
          </DialogTitle>
          <DialogDescription>
            {awaitingZipUpload
              ? "Upload the archive to inspect its files, schemas, and any included datapackage.json or dataset-metadata.json."
              : `Assign one primary table (up to ${MAX_PACKAGE_RESOURCES} files), optionally stack matching tables or join lookups by key, and describe the package.`}
          </DialogDescription>
        </DialogHeader>

        <div data-slot="package-builder-body" className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-0.5">
          <div className="flex min-w-0 flex-col gap-5">
            {needsDatasetTarget && !uploadedTarget && (
              <FieldGroup>
                {!singleZip && existingDatasets.length > 0 && (
                  <Field>
                    <FieldLabel>Destination</FieldLabel>
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      size="sm"
                      spacing={0}
                      value={targetMode}
                      onValueChange={(value) => {
                        if (value === "new" || value === "existing") setTargetMode(value);
                      }}
                    >
                      <ToggleGroupItem value="new" disabled={busy}>
                        New dataset
                      </ToggleGroupItem>
                      <ToggleGroupItem value="existing" disabled={busy}>
                        Existing dataset
                      </ToggleGroupItem>
                    </ToggleGroup>
                  </Field>
                )}

                {!singleZip && targetMode === "new" ? (
                  <Field>
                    <FieldLabel htmlFor="package-dataset-name">Dataset name</FieldLabel>
                    <Input
                      id="package-dataset-name"
                      value={name}
                      onChange={(event) => {
                        const next = event.target.value;
                        setName(next);
                        setMetadata((current) => (current.title === name ? { ...current, title: next } : current));
                      }}
                      placeholder="For example: Retail sales 2024–2025"
                      disabled={busy}
                    />
                  </Field>
                ) : (
                  <Field>
                    <FieldLabel htmlFor="package-target-dataset">Target dataset</FieldLabel>
                    {existingDatasets.length > 0 ? (
                      <Select value={selectedDatasetId} disabled={busy} onValueChange={setSelectedDatasetId}>
                        <SelectTrigger id="package-target-dataset" className="w-full sm:max-w-sm">
                          <SelectValue placeholder="Choose a dataset" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {existingDatasets.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                {item.name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    ) : (
                      <p className="text-muted-foreground text-xs">
                        {existingDatasetsQuery.isPending
                          ? "Loading project datasets…"
                          : "Upload a tabular file first (or drop unpacked files together) to create a dataset, then add a .zip archive as a package version."}
                      </p>
                    )}
                    <FieldDescription>
                      Uploads the archive as the next Data Package version of the selected dataset.
                    </FieldDescription>
                  </Field>
                )}
              </FieldGroup>
            )}

            {awaitingZipUpload ? (
              <div className="flex items-center gap-3 rounded-lg border bg-muted/30 p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                  <Archive className="size-5" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-medium text-sm" title={initialFiles[0]?.name}>
                    {initialFiles[0]?.name}
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    ZIP archive · {formatSize(initialFiles[0]?.size ?? 0)} · up to {MAX_PACKAGE_RESOURCES} resources
                  </span>
                </div>
              </div>
            ) : (
              <Tabs
                value={activeTab}
                onValueChange={(value) => {
                  if (value === "resources" || value === "metadata") setActiveTab(value);
                }}
              >
                <TabsList className="w-full justify-start sm:w-fit">
                  <TabsTrigger value="resources">
                    Resources &amp; combine
                    <Badge variant="secondary" className="ml-1 h-4 px-1.5 text-[10px] tabular-nums">
                      {rows.length}
                    </Badge>
                  </TabsTrigger>
                  <TabsTrigger value="metadata">Metadata</TabsTrigger>
                </TabsList>

                <TabsContent value="resources" className="mt-4 flex min-w-0 flex-col gap-5">
                  <div className="flex min-w-0 flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-medium text-sm">Resources</h3>
                        <p className="text-muted-foreground text-xs">
                          Choose exactly one Primary table. Lookups join on a column shared with Primary.
                        </p>
                      </div>
                      {!isEditMode && !uploadedTarget && (
                        <label className="inline-flex">
                          <input
                            type="file"
                            multiple
                            className="sr-only"
                            disabled={busy || rows.length >= MAX_PACKAGE_RESOURCES}
                            onChange={(event) => {
                              void addMoreFiles(event.target.files);
                              event.target.value = "";
                            }}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            asChild
                            disabled={busy || rows.length >= MAX_PACKAGE_RESOURCES}
                          >
                            <span className="cursor-pointer">
                              <Plus data-icon="inline-start" />
                              Add files
                            </span>
                          </Button>
                        </label>
                      )}
                    </div>

                    {inspecting ? (
                      <div className="flex flex-col gap-2">
                        <Skeleton className="h-12 w-full" />
                        <Skeleton className="h-12 w-full" />
                      </div>
                    ) : (
                      <>
                        {/* Desktop resource table */}
                        <div className="hidden overflow-hidden rounded-lg border md:block">
                          <Table>
                            <TableHeader>
                              <TableRow className="hover:bg-transparent">
                                <TableHead>Resource</TableHead>
                                <TableHead className="w-20">Format</TableHead>
                                <TableHead className="w-24">Rows</TableHead>
                                <TableHead className="w-20">Cols</TableHead>
                                <TableHead className="w-36">Role</TableHead>
                                <TableHead className="w-44">Join key</TableHead>
                                {!isEditMode && !uploadedTarget && <TableHead className="w-10" />}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {rows.map((row) => {
                                const sharedCols =
                                  primaryRow && primaryRow.id !== row.id
                                    ? sharedColumnsForLookup(primaryRow.column_names, row.column_names)
                                    : [];
                                const lookupNeedsManualKey =
                                  row.role === "lookup" &&
                                  sharedCols.length === 0 &&
                                  (row.column_names.length === 0 || (primaryRow?.column_names.length ?? 0) === 0);
                                return (
                                  <TableRow key={row.id}>
                                    <TableCell className="max-w-52">
                                      <div className="flex min-w-0 items-center gap-2">
                                        {row.isTabular ? (
                                          <FileSpreadsheet
                                            className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                                            aria-hidden="true"
                                          />
                                        ) : (
                                          <FileText
                                            className="size-4 shrink-0 text-muted-foreground"
                                            aria-hidden="true"
                                          />
                                        )}
                                        <div className="flex min-w-0 flex-col">
                                          <span className="truncate font-medium text-sm" title={row.filename}>
                                            {row.name}
                                          </span>
                                          <span className="truncate text-muted-foreground text-xs tabular-nums">
                                            {formatSize(row.bytes)}
                                          </span>
                                        </div>
                                      </div>
                                    </TableCell>
                                    <TableCell>
                                      <Badge variant="outline" className="font-mono text-[11px] uppercase">
                                        {row.format}
                                      </Badge>
                                    </TableCell>
                                    <TableCell className="text-muted-foreground text-xs tabular-nums">
                                      {row.row_count !== null
                                        ? `${row.approximate ? "~" : ""}${row.row_count.toLocaleString("en-US")}`
                                        : "—"}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground text-xs tabular-nums">
                                      {row.column_names.length > 0 ? row.column_names.length : "—"}
                                    </TableCell>
                                    <TableCell>
                                      <Select
                                        value={row.role}
                                        disabled={busy || !row.isTabular}
                                        onValueChange={(value) => updateRowRole(row.id, value as PackageResourceRole)}
                                      >
                                        <SelectTrigger size="sm" className="w-32" aria-label={`Role for ${row.name}`}>
                                          <SelectValue>{RESOURCE_ROLE_META[row.role].label}</SelectValue>
                                        </SelectTrigger>
                                        <SelectContent className="max-w-72">
                                          <SelectGroup>
                                            {PACKAGE_RESOURCE_ROLES.map((role) => (
                                              <SelectItem key={role} value={role} className="items-start py-1.5">
                                                <span className="flex flex-col gap-0.5">
                                                  <span>{RESOURCE_ROLE_META[role].label}</span>
                                                  <span className="whitespace-normal text-muted-foreground text-xs">
                                                    {RESOURCE_ROLE_META[role].description}
                                                  </span>
                                                </span>
                                              </SelectItem>
                                            ))}
                                          </SelectGroup>
                                        </SelectContent>
                                      </Select>
                                    </TableCell>
                                    <TableCell>
                                      <LookupKeyControl
                                        row={row}
                                        sharedCols={sharedCols}
                                        needsManualKey={lookupNeedsManualKey}
                                        busy={busy}
                                        onChange={(value) => updateRowKey(row.id, value)}
                                      />
                                    </TableCell>
                                    {!isEditMode && !uploadedTarget && (
                                      <TableCell>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon-sm"
                                          disabled={busy || rows.length <= 1}
                                          aria-label={`Remove ${row.name}`}
                                          onClick={() => removeDraftRow(row.id)}
                                        >
                                          <Trash2 />
                                        </Button>
                                      </TableCell>
                                    )}
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>

                        {/* Phone / narrow-screen resource cards */}
                        <div className="flex flex-col gap-2.5 md:hidden">
                          {rows.map((row) => {
                            const sharedCols =
                              primaryRow && primaryRow.id !== row.id
                                ? sharedColumnsForLookup(primaryRow.column_names, row.column_names)
                                : [];
                            const lookupNeedsManualKey =
                              row.role === "lookup" &&
                              sharedCols.length === 0 &&
                              (row.column_names.length === 0 || (primaryRow?.column_names.length ?? 0) === 0);
                            return (
                              <div key={row.id} className="flex flex-col gap-2.5 rounded-lg border p-3">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex min-w-0 flex-col gap-0.5">
                                    <span className="truncate font-medium text-sm" title={row.filename}>
                                      {row.name}
                                    </span>
                                    <span className="text-muted-foreground text-xs tabular-nums">
                                      {row.format.toUpperCase()} · {formatSize(row.bytes)}
                                      {row.row_count !== null &&
                                        ` · ${row.approximate ? "~" : ""}${row.row_count.toLocaleString("en-US")} rows`}
                                      {row.column_names.length > 0 && ` · ${row.column_names.length} cols`}
                                    </span>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <ResourceRoleBadge role={row.role} />
                                    {!isEditMode && !uploadedTarget && rows.length > 1 && (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-sm"
                                        disabled={busy}
                                        aria-label={`Remove ${row.name}`}
                                        onClick={() => removeDraftRow(row.id)}
                                      >
                                        <Trash2 />
                                      </Button>
                                    )}
                                  </div>
                                </div>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <Select
                                    value={row.role}
                                    disabled={busy || !row.isTabular}
                                    onValueChange={(value) => updateRowRole(row.id, value as PackageResourceRole)}
                                  >
                                    <SelectTrigger size="sm" className="w-full" aria-label={`Role for ${row.name}`}>
                                      <SelectValue>{RESOURCE_ROLE_META[row.role].label}</SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectGroup>
                                        {PACKAGE_RESOURCE_ROLES.map((role) => (
                                          <SelectItem key={role} value={role}>
                                            {RESOURCE_ROLE_META[role].label}
                                          </SelectItem>
                                        ))}
                                      </SelectGroup>
                                    </SelectContent>
                                  </Select>
                                  <LookupKeyControl
                                    row={row}
                                    sharedCols={sharedCols}
                                    needsManualKey={lookupNeedsManualKey}
                                    busy={busy}
                                    fullWidth
                                    onChange={(value) => updateRowKey(row.id, value)}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>

                  {!inspecting && rows.length > 0 && (
                    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
                      <div className="min-w-0 rounded-lg border bg-muted/20 p-3.5">
                        <DatasetPackageCombineReport report={combineReport} title="Combine preview" compact />
                      </div>
                      <div className="min-w-0 rounded-lg border bg-muted/20 p-3.5">
                        <p className="mb-2.5 font-medium text-sm">Relations preview</p>
                        <DatasetPackageRelations resources={rows} compact />
                      </div>
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="metadata" className="mt-4">
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="package-meta-title">Title</FieldLabel>
                      <Input
                        id="package-meta-title"
                        value={metadata.title}
                        onChange={(event) => setMetadata((current) => ({ ...current, title: event.target.value }))}
                        placeholder="Human-readable package title"
                        disabled={busy}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="package-meta-description">Description</FieldLabel>
                      <Textarea
                        id="package-meta-description"
                        value={metadata.description}
                        onChange={(event) =>
                          setMetadata((current) => ({ ...current, description: event.target.value }))
                        }
                        rows={3}
                        placeholder="What this package covers, collection period, and notes for collaborators."
                        disabled={busy}
                      />
                    </Field>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="package-meta-license">License</FieldLabel>
                        <Input
                          id="package-meta-license"
                          list="package-license-options"
                          value={metadata.license}
                          onChange={(event) => setMetadata((current) => ({ ...current, license: event.target.value }))}
                          placeholder="e.g. CC-BY-4.0, MIT, CC0-1.0"
                          disabled={busy}
                        />
                        <datalist id="package-license-options">
                          {LICENSE_SUGGESTIONS.map((item) => (
                            <option key={item} value={item} />
                          ))}
                        </datalist>
                        <FieldDescription>SPDX identifier or license name.</FieldDescription>
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="package-meta-doi">DOI</FieldLabel>
                        <Input
                          id="package-meta-doi"
                          value={metadata.doi}
                          onChange={(event) => setMetadata((current) => ({ ...current, doi: event.target.value }))}
                          placeholder="e.g. 10.5281/zenodo.1234567"
                          disabled={busy}
                        />
                        <FieldDescription>Optional Digital Object Identifier.</FieldDescription>
                      </Field>
                    </div>
                    <Field>
                      <FieldLabel htmlFor="package-meta-creators">Creators</FieldLabel>
                      <Input
                        id="package-meta-creators"
                        value={metadata.creators}
                        onChange={(event) => setMetadata((current) => ({ ...current, creators: event.target.value }))}
                        placeholder="e.g. Ada Lovelace, Grace Hopper"
                        disabled={busy}
                      />
                      <FieldDescription>Comma-separated author or contributor names.</FieldDescription>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="package-meta-keywords">Keywords</FieldLabel>
                      <Input
                        id="package-meta-keywords"
                        value={metadata.keywords}
                        onChange={(event) => setMetadata((current) => ({ ...current, keywords: event.target.value }))}
                        placeholder="e.g. retail, panel-data, longitudinal"
                        disabled={busy}
                      />
                      {keywordTags.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {keywordTags.map((tag) => (
                            <Badge key={tag} variant="secondary" className="font-normal">
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </Field>
                  </FieldGroup>
                </TabsContent>
              </Tabs>
            )}

            {uploadProgress !== null && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-muted-foreground text-xs tabular-nums">
                  <span>{uploadProgress < 100 ? "Uploading package files…" : "Inspecting tables on server…"}</span>
                  <span>{uploadProgress}%</span>
                </div>
                <Progress value={uploadProgress} className="h-1.5" aria-label="Package upload progress" />
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="shrink-0">
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || inspecting || (awaitingZipUpload && needsDatasetTarget && !selectedDatasetId)}
            onClick={() => void handleSubmit()}
          >
            {busy && <Spinner data-icon="inline-start" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
