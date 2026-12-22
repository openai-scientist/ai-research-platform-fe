"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  FileText,
  GitBranch,
  LayoutList,
  Package,
  Plus,
  RefreshCw,
  Sheet,
  Table2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { SuggestionInput } from "@/components/suggestion-input";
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
import {
  useCreateDatasetPackageMutation,
  useCreatePackageVersionMutation,
  usePackageRelationSuggestionsQuery,
  usePatchPackageMutation,
} from "@/hooks/use-dataset-packages";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { adminKeys, projectKeys } from "@/lib/api/query-keys";
import {
  AMBIGUOUS_UPLOAD_WARNING_DESCRIPTION,
  AMBIGUOUS_UPLOAD_WARNING_TITLE,
  applySinglePrimaryRole,
  availableJoinKeysForResource,
  buildLocalCombinePreview,
  buildRelationDiagramModel,
  type CombineReport,
  EMPTY_PACKAGE_METADATA,
  formatCombineRefusal,
  formatPackageError,
  getPackageSubmitBlockReason,
  hasRelationSuggestionResources,
  isAmbiguousUploadResponseError,
  isPackageRouteUnavailable,
  isTabularFormat,
  type JoinKeyOption,
  MAX_PACKAGE_RESOURCES,
  metadataFormFromDescriptor,
  metadataPayloadFromForm,
  PACKAGE_ERROR_MESSAGES,
  PACKAGE_RESOURCE_ROLES,
  type PackageMetadataFormState,
  type PackageRelationSuggestion,
  type PackageResourceRole,
  type PackageVersionDetail,
  type PatchPackageResourceInput,
  slugifyResourceName,
  suggestLocalRelations,
  validatePackageRoles,
} from "@/lib/api/services/dataset-package-schemas";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";

import { formatSize } from "./dataset-format";
import { RESOURCE_ROLE_META, ResourceRoleBadge } from "./dataset-package-badge";
import { DatasetPackageCombineReport } from "./dataset-package-combine-report";
import { DatasetPackageFileCards } from "./dataset-package-file-cards";
import { inspectPackageFiles, isZipFile, packageNameFor, resourceSlugFor } from "./dataset-package-inspect";
import { DatasetPackageRelations } from "./dataset-package-relations";

export interface BuilderResourceRow {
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

const COMMON_LICENSES = [
  { value: "CC-BY-4.0", hint: "Creative Commons Attribution" },
  { value: "CC0-1.0", hint: "Public domain" },
  { value: "ODbL-1.0", hint: "Open Database License" },
  { value: "MIT", hint: "MIT License" },
  { value: "Apache-2.0", hint: "Apache License" },
];
const EMPTY_INITIAL_FILES: File[] = [];

export type PackageBuilderViewMode = "auto" | "diagram" | "customize";

export interface UsePackageBuilderDraftOptions {
  open: boolean;
  initialFiles?: File[];
  initialVersion?: PackageVersionDetail | null;
  datasetName?: string;
  singleZip: boolean;
  initialViewMode?: PackageBuilderViewMode;
  initialTab?: "resources" | "metadata";
}

export interface UploadedPackageTarget {
  datasetId: string;
  datasetName?: string;
  version: PackageVersionDetail;
}

/**
 * Manages draft rows, role edits, metadata, combine preview, and view mode
 * for `DatasetPackageBuilderDialog`. Guards initialization by open session key so parent
 * re-renders or background query refetches never loop or wipe in-progress edits.
 */
export function usePackageBuilderDraft({
  open,
  initialFiles = EMPTY_INITIAL_FILES,
  initialVersion = null,
  datasetName,
  singleZip,
  initialViewMode = "auto",
  initialTab = "resources",
}: UsePackageBuilderDraftOptions) {
  const [targetMode, setTargetMode] = useState<"new" | "existing">("new");
  const [selectedDatasetId, setSelectedDatasetId] = useState("");
  const [name, setName] = useState(() =>
    initialVersion
      ? (datasetName ?? initialVersion.descriptor?.title ?? "")
      : (datasetName ?? packageNameFor(initialFiles)),
  );
  const [rows, setRows] = useState<BuilderResourceRow[]>(() =>
    initialVersion ? rowsFromVersionDetail(initialVersion) : [],
  );
  const [inspecting, setInspecting] = useState(() =>
    Boolean(open && !initialVersion && !singleZip && initialFiles.length > 0),
  );
  const [localSuggestion, setLocalSuggestion] = useState<PackageRelationSuggestion | null>(null);
  const [viewMode, setViewMode] = useState<PackageBuilderViewMode>(initialViewMode);
  const [metadata, setMetadata] = useState<PackageMetadataFormState>(() =>
    initialVersion
      ? metadataFormFromDescriptor(initialVersion.descriptor)
      : { ...EMPTY_PACKAGE_METADATA, title: datasetName ?? packageNameFor(initialFiles) },
  );
  const [activeTab, setActiveTab] = useState<"resources" | "metadata">(initialTab);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [rolesEdited, setRolesEdited] = useState(false);
  // After uploading a zip, the builder transitions to configuring the server-parsed package version.
  const [uploadedTarget, setUploadedTarget] = useState<UploadedPackageTarget | null>(null);

  const initializedSessionRef = useRef<string | null>(null);

  const initialVersionId = initialVersion?.id ?? null;
  const initialVersionHasResources = Boolean(initialVersion && initialVersion.resources.length > 0);
  const initialFilesKey = useMemo(
    () => initialFiles.map((file) => `${file.name}:${file.size}:${file.lastModified}`).join("|"),
    [initialFiles],
  );
  const sessionKey = initialVersionId
    ? `version:${initialVersionId}:${initialVersionHasResources ? "loaded" : "empty"}`
    : `files:${initialFilesKey}`;

  // Initialize state once per dialog open/session so re-renders or refetches never loop or reset draft edits/viewMode.
  useEffect(() => {
    if (!open) {
      initializedSessionRef.current = null;
      return;
    }
    if (initializedSessionRef.current === sessionKey) return;
    initializedSessionRef.current = sessionKey;

    setActiveTab(initialTab);
    setUploadProgress(null);
    setUploadedTarget(null);
    setRolesEdited(false);
    setViewMode(initialViewMode);
    setLocalSuggestion(null);
    setTargetMode("new");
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
    let completed = false;
    setInspecting(true);
    void inspectPackageFiles(initialFiles).then((inspected) => {
      if (cancelled) return;
      completed = true;
      const detected = suggestLocalRelations(inspected);
      setLocalSuggestion(detected);
      setRows(inspected);
      setInspecting(false);
    });
    return () => {
      cancelled = true;
      if (!completed) {
        initializedSessionRef.current = null;
      }
    };
  }, [open, sessionKey, initialFiles, initialVersion, datasetName, singleZip, initialViewMode, initialTab]);

  const primaryRow = useMemo(() => rows.find((row) => row.role === "primary") ?? null, [rows]);

  const combineReport = useMemo<CombineReport | null>(() => {
    if (!rolesEdited && uploadedTarget?.version.combine) return uploadedTarget.version.combine;
    if (!rolesEdited && initialVersion?.combine) return initialVersion.combine;
    if (rows.length === 0) return null;
    return buildLocalCombinePreview(rows);
  }, [rows, rolesEdited, uploadedTarget, initialVersion]);

  const roleValidation = useMemo(() => validatePackageRoles(rows), [rows]);

  function toggleViewMode() {
    setViewMode((current) => (current === "auto" ? "customize" : "auto"));
  }

  function updateRowRole(id: string, nextRole: PackageResourceRole, preferredKey?: string | null) {
    setRolesEdited(true);
    setRows((current) => applySinglePrimaryRole(current, id, nextRole, preferredKey));
  }

  function updateRowKey(id: string, nextKey: string) {
    setRolesEdited(true);
    setRows((current) => current.map((item) => (item.id === id ? { ...item, key: nextKey || null } : item)));
  }

  function updateResourceRoleByName(resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) {
    const match = rows.find((item) => item.name === resourceName);
    if (match) updateRowRole(match.id, nextRole, preferredKey);
  }

  function updateResourceKeyByName(resourceName: string, nextKey: string) {
    const match = rows.find((item) => item.name === resourceName);
    if (match) updateRowKey(match.id, nextKey);
  }

  function applySuggestionByName(resourceName: string, role: PackageResourceRole, key?: string | null) {
    updateResourceRoleByName(resourceName, role, key);
  }

  function removeDraftRow(id: string) {
    setRolesEdited(true);
    setRows((current) => {
      const remaining = current.filter((item) => item.id !== id);
      if (remaining.length > 0 && !remaining.some((item) => item.role === "primary")) {
        const firstTabular = remaining.find((item) => item.isTabular);
        if (firstTabular) {
          return applySinglePrimaryRole(remaining, firstTabular.id, "primary");
        }
      }
      return remaining;
    });
  }

  return {
    targetMode,
    setTargetMode,
    selectedDatasetId,
    setSelectedDatasetId,
    name,
    setName,
    rows,
    setRows,
    inspecting,
    localSuggestion,
    setLocalSuggestion,
    viewMode,
    setViewMode,
    toggleViewMode,
    metadata,
    setMetadata,
    activeTab,
    setActiveTab,
    uploadProgress,
    setUploadProgress,
    uploadedTarget,
    setUploadedTarget,
    rolesEdited,
    setRolesEdited,
    primaryRow,
    combineReport,
    roleValidation,
    updateRowRole,
    updateRowKey,
    updateResourceRoleByName,
    updateResourceKeyByName,
    applySuggestionByName,
    removeDraftRow,
  };
}

export function PackageDetailLoadRetry({
  message,
  retrying = false,
  onRetry,
}: {
  message: string;
  retrying?: boolean;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      data-slot="package-detail-retry"
      className="flex flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-medium text-foreground">Could not load package resources</p>
          <p className="break-words text-muted-foreground text-xs">{message}</p>
        </div>
      </div>
      <Button type="button" variant="outline" size="sm" disabled={retrying} onClick={onRetry}>
        {retrying ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
        Retry
      </Button>
    </div>
  );
}

export function PackageUploadProgress({
  progress,
  uploading = false,
}: {
  progress: number | null;
  uploading?: boolean;
}) {
  if (progress === null && !uploading) return null;
  const isProcessing = progress !== null && progress >= 100;
  const showDeterminate = progress !== null && progress < 100;

  return (
    <div className="flex flex-col gap-1.5" data-slot="package-upload-progress">
      <div className="flex items-center justify-between text-muted-foreground text-xs tabular-nums">
        {isProcessing ? (
          <span className="inline-flex items-center gap-1.5">
            <Spinner className="size-3" />
            <span>Processing…</span>
          </span>
        ) : (
          <span>Uploading package files…</span>
        )}
        {showDeterminate && <span>{progress}%</span>}
      </div>
      {showDeterminate ? (
        <Progress value={progress} className="h-1.5" aria-label="Package upload progress" />
      ) : (
        <div
          role="progressbar"
          aria-label={isProcessing ? "Processing package" : "Uploading package files"}
          className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full w-2/5 animate-pulse rounded-full bg-primary" />
        </div>
      )}
    </div>
  );
}

function LookupKeyControl({
  row,
  keyOptions,
  needsManualKey,
  busy,
  fullWidth = false,
  onChange,
}: {
  row: BuilderResourceRow;
  keyOptions: readonly JoinKeyOption[];
  needsManualKey: boolean;
  busy: boolean;
  fullWidth?: boolean;
  onChange: (value: string) => void;
}) {
  if (row.role !== "lookup") {
    return fullWidth ? null : <span className="text-muted-foreground text-xs">—</span>;
  }
  if (keyOptions.length > 0) {
    return (
      <Select value={row.key ?? ""} disabled={busy} onValueChange={onChange}>
        <SelectTrigger size="sm" className={fullWidth ? "w-full" : "w-44"} aria-label={`Join key for ${row.name}`}>
          <SelectValue placeholder={fullWidth ? "Choose join key" : "Choose key"} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {keyOptions.map((opt) => (
              <SelectItem key={opt.key} value={opt.key}>
                <span>{opt.key}</span>
                {opt.chained && <span className="ml-1 text-muted-foreground text-xs">via {opt.via}</span>}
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
        className={fullWidth ? "h-7 text-xs" : "h-7 w-44 text-xs"}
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

/**
 * Builds the `PATCH /versions/{id}/package` `resources` array including topological lookup order (`position`),
 * so chained lookups always run after the lookup card that provides their join key.
 */
export function resolvePatchResources(
  draftRows: readonly BuilderResourceRow[],
  serverDetail: PackageVersionDetail | null,
  suggestion?: PackageRelationSuggestion | null,
): PatchPackageResourceInput[] {
  const diagramModel = buildRelationDiagramModel(draftRows, suggestion);
  const lookupPositionByName = new Map(diagramModel.lookupOrder.map((name, idx) => [name, idx]));

  const takenDraftSlugs = new Set<string>();
  const draftSlugById = new Map<string, string>();
  for (const row of draftRows) {
    draftSlugById.set(row.id, resourceSlugFor(row.filename || row.name, takenDraftSlugs));
  }

  const matchedDraftIds = new Set<string>();
  const findDraftMatch = (serverRes: PackageVersionDetail["resources"][number]): BuilderResourceRow | undefined => {
    const unmatched = draftRows.filter((row) => !matchedDraftIds.has(row.id));
    const serverName = serverRes.name;
    const serverSlug = slugifyResourceName(serverRes.name);
    const serverPathSlug = slugifyResourceName(serverRes.path);
    const serverOrigLower = (serverRes.original_filename ?? "").toLowerCase();
    const serverPathLower = serverRes.path.toLowerCase();

    const matched =
      unmatched.find((row) => row.name === serverName) ??
      unmatched.find(
        (row) =>
          (serverOrigLower && row.filename.toLowerCase() === serverOrigLower) ||
          serverPathLower === row.filename.toLowerCase() ||
          serverPathLower.endsWith(`/${row.filename.toLowerCase()}`),
      ) ??
      unmatched.find((row) => draftSlugById.get(row.id) === serverName) ??
      unmatched.find(
        (row) =>
          slugifyResourceName(row.name) === serverSlug ||
          slugifyResourceName(row.filename) === serverSlug ||
          slugifyResourceName(row.filename) === serverPathSlug,
      );
    if (matched) matchedDraftIds.add(matched.id);
    return matched;
  };

  const resolvedBase =
    !serverDetail || serverDetail.resources.length === 0
      ? draftRows.map((row) => ({
          name: draftSlugById.get(row.id) ?? row.name,
          draftName: row.name,
          role: row.role,
          key: row.role === "lookup" ? (row.key ?? null) : null,
        }))
      : serverDetail.resources.map((serverRes) => {
          const match = findDraftMatch(serverRes);
          const role = match?.role ?? serverRes.role;
          const key = role === "lookup" ? (match?.key ?? serverRes.key ?? null) : null;
          return { name: serverRes.name, draftName: match?.name ?? serverRes.name, role, key };
        });

  const roleWeight = { primary: 0, stack: 1, lookup: 2, aside: 3 } as const;
  const indexed = resolvedBase.map((item, idx) => ({ item, idx }));
  indexed.sort((a, b) => {
    const roleDiff = roleWeight[a.item.role] - roleWeight[b.item.role];
    if (roleDiff !== 0) return roleDiff;
    if (a.item.role === "lookup" && b.item.role === "lookup") {
      const posA =
        lookupPositionByName.get(a.item.draftName) ?? lookupPositionByName.get(a.item.name) ?? 10_000 + a.idx;
      const posB =
        lookupPositionByName.get(b.item.draftName) ?? lookupPositionByName.get(b.item.name) ?? 10_000 + b.idx;
      if (posA !== posB) return posA - posB;
    }
    return a.idx - b.idx;
  });

  return indexed.map(({ item }, position) => ({
    name: item.name,
    role: item.role,
    key: item.key,
    position,
  }));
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
  /** Optional pre-fetched relation suggestions (e.g. from DatasetPackageView). */
  initialSuggestion?: PackageRelationSuggestion | null;
  /** Optional initial editor mode (defaults to `"auto"` guided file cards). */
  initialViewMode?: PackageBuilderViewMode;
  /** Optional initial tab (defaults to `"resources"`). */
  initialTab?: "resources" | "metadata";
  onSuccess?: (result: { datasetId: string; versionId?: string }) => void;
}

export function DatasetPackageBuilderDialog({
  open,
  onOpenChange,
  projectId,
  datasetId,
  datasetName,
  initialFiles = EMPTY_INITIAL_FILES,
  initialVersion = null,
  initialSuggestion = null,
  initialViewMode = "auto",
  initialTab = "resources",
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
  const firstExistingDatasetId = existingDatasets[0]?.id ?? "";

  const [fileProgress, setFileProgress] = useState<
    import("@/lib/api/services/fetch-datasets").CollectionProgress | null
  >(null);
  const [creatingDataset, setCreatingDataset] = useState(false);
  const [nameEdited, setNameEdited] = useState(false);
  const [detailLoadError, setDetailLoadError] = useState<string | null>(null);
  const [retryingDetail, setRetryingDetail] = useState(false);

  useEffect(() => {
    if (!open) setNameEdited(false);
  }, [open]);

  const {
    targetMode,
    setTargetMode,
    selectedDatasetId,
    setSelectedDatasetId,
    name,
    setName,
    rows,
    setRows,
    inspecting,
    localSuggestion,
    setLocalSuggestion,
    viewMode,
    setViewMode,
    metadata,
    setMetadata,
    activeTab,
    setActiveTab,
    uploadProgress,
    setUploadProgress,
    uploadedTarget,
    setUploadedTarget,
    rolesEdited,
    setRolesEdited,
    primaryRow,
    combineReport,
    roleValidation,
    updateRowRole,
    updateRowKey,
    updateResourceRoleByName,
    updateResourceKeyByName,
    applySuggestionByName,
    removeDraftRow,
  } = usePackageBuilderDraft({
    open,
    initialFiles,
    initialVersion,
    datasetName,
    singleZip,
    initialViewMode,
    initialTab,
  });

  const createDatasetPackage = useCreateDatasetPackageMutation(projectId, setUploadProgress, setFileProgress);
  const createVersion = useCreatePackageVersionMutation(projectId, setUploadProgress, setFileProgress);
  const patchPackage = usePatchPackageMutation(projectId);

  const serverTargetDatasetId = uploadedTarget?.datasetId ?? initialVersion?.dataset_id ?? datasetId ?? "";
  const serverTargetVersionId = uploadedTarget?.version.id ?? initialVersion?.id;
  const embeddedServerSuggestion: PackageRelationSuggestion | null =
    (hasRelationSuggestionResources(uploadedTarget?.version.relations) ? uploadedTarget.version.relations : null) ??
    (hasRelationSuggestionResources(initialVersion?.relations) ? initialVersion.relations : null) ??
    (hasRelationSuggestionResources(initialSuggestion) ? initialSuggestion : null);

  // Use `POST /versions/package` `data.relations` right away when present; fall back to `GET .../relations/suggest`.
  const suggestQuery = usePackageRelationSuggestionsQuery(
    projectId,
    serverTargetDatasetId,
    serverTargetVersionId,
    open && Boolean(serverTargetDatasetId && serverTargetVersionId && !embeddedServerSuggestion),
  );

  // Defensive: if `/relations/suggest` 404/405s on an older backend (and upload returned no relations), keep manual flow.
  const suggestRouteUnavailable = Boolean(
    serverTargetVersionId &&
      !embeddedServerSuggestion &&
      suggestQuery.isError &&
      isPackageRouteUnavailable(suggestQuery.error),
  );

  const activeSuggestion: PackageRelationSuggestion | null = serverTargetVersionId
    ? (embeddedServerSuggestion ?? suggestQuery.data?.data ?? null)
    : localSuggestion;

  const detectingRelations =
    inspecting ||
    Boolean(
      serverTargetVersionId &&
        !embeddedServerSuggestion &&
        suggestQuery.isFetching &&
        !suggestQuery.data &&
        !suggestQuery.isError,
    );

  const busy =
    creatingDataset ||
    retryingDetail ||
    createDatasetPackage.isPending ||
    createVersion.isPending ||
    patchPackage.isPending;

  useEffect(() => {
    if (!open) {
      setDetailLoadError(null);
      setRetryingDetail(false);
    }
  }, [open]);

  // Pre-select the first existing dataset when targeting an existing dataset.
  useEffect(() => {
    if (!open || !needsDatasetTarget || selectedDatasetId || !firstExistingDatasetId) return;
    setSelectedDatasetId(firstExistingDatasetId);
  }, [open, needsDatasetTarget, selectedDatasetId, firstExistingDatasetId, setSelectedDatasetId]);

  const diagramModel = useMemo(
    () => buildRelationDiagramModel(rows, activeSuggestion, combineReport),
    [rows, activeSuggestion, combineReport],
  );
  // Only offer the graph map / compact table switcher when a package is large or multi-linked enough to benefit.
  const showAdvancedViews = rows.length >= 4 || diagramModel.relationshipCount + diagramModel.checkSuggestionCount >= 2;

  let effectiveViewMode: PackageBuilderViewMode = viewMode;
  if (suggestRouteUnavailable && effectiveViewMode === "diagram") {
    effectiveViewMode = "auto";
  }
  if (!showAdvancedViews && effectiveViewMode === "diagram") {
    effectiveViewMode = "auto";
  }

  const awaitingZipUpload = singleZip && !uploadedTarget;
  const submitBlockReason =
    !awaitingZipUpload && !detectingRelations && !detailLoadError
      ? getPackageSubmitBlockReason(combineReport, roleValidation)
      : null;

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
    const detected = suggestLocalRelations(inspected);
    setLocalSuggestion(detected);
    const previousByFilename = new Map(rows.map((row) => [row.filename, row]));
    const detectedByName = new Map((detected?.resources ?? []).map((item) => [item.name, item]));
    setRolesEdited(true);
    const merged = inspected.map((item) => {
      const prev = previousByFilename.get(item.filename);
      if (prev) return { ...item, role: prev.role, key: prev.key };
      const sug = detectedByName.get(item.name);
      if (sug?.confidence === "high" && (sug.role === "lookup" || sug.role === "stack")) {
        return { ...item, role: sug.role, key: sug.role === "lookup" ? (sug.key ?? null) : null };
      }
      return { ...item, role: "aside" as const, key: null };
    });
    // Guarantee single-primary invariant after merging new files.
    const primaryCount = merged.filter((item) => item.role === "primary").length;
    if (primaryCount === 0) {
      const firstTabular = merged.find((item) => item.isTabular);
      setRows(firstTabular ? applySinglePrimaryRole(merged, firstTabular.id, "primary") : merged);
    } else if (primaryCount > 1) {
      const firstPrimary = merged.find((item) => item.role === "primary");
      setRows(firstPrimary ? applySinglePrimaryRole(merged, firstPrimary.id, "primary") : merged);
    } else {
      setRows(merged);
    }
  }

  async function fetchFullVersionDetail(
    targetDatasetId: string,
    version: PackageVersionDetail,
  ): Promise<PackageVersionDetail> {
    if (version.resources.length > 0 && version.combine) return version;
    try {
      const fetched = (await fetchDatasets.getVersionDetail(projectId, targetDatasetId, version.id)).data;
      const mergedRelations =
        (hasRelationSuggestionResources(fetched.relations) ? fetched.relations : null) ??
        (hasRelationSuggestionResources(version.relations) ? version.relations : null);
      return {
        ...fetched,
        resources: fetched.resources.length > 0 ? fetched.resources : version.resources,
        combine: fetched.combine ?? version.combine ?? null,
        relations: mergedRelations,
      };
    } catch (error) {
      if (version.resources.length > 0) return version;
      throw error;
    }
  }

  async function retryUploadedDetail() {
    if (!uploadedTarget) return;
    setRetryingDetail(true);
    try {
      const fullDetail = await fetchFullVersionDetail(uploadedTarget.datasetId, uploadedTarget.version);
      setDetailLoadError(null);
      setUploadedTarget({ ...uploadedTarget, version: fullDetail });
      setRows(rowsFromVersionDetail(fullDetail));
      setMetadata(metadataFormFromDescriptor(fullDetail.descriptor));
      setRolesEdited(false);
      toast.success("Archive inspected", {
        description: "Review detected relationships and metadata below.",
      });
    } catch (error) {
      const message = formatPackageError(error, "Could not load the uploaded package's resources. Please try again.");
      setDetailLoadError(message);
      toast.error(message);
    } finally {
      setRetryingDetail(false);
    }
  }

  async function handleZipUpload() {
    const zipFile = initialFiles[0];
    if (!zipFile) return;
    const creatingNew = needsDatasetTarget && targetMode === "new";
    const trimmedName = name.trim();
    if (creatingNew && trimmedName.length < 2) {
      toast.error("Dataset name must be at least 2 characters.");
      return;
    }
    let targetDatasetId = datasetId ?? selectedDatasetId;
    if (!creatingNew && !targetDatasetId) {
      toast.error("Choose an existing dataset to add this zip package version to.");
      return;
    }
    let targetDatasetName =
      datasetName ?? existingDatasets.find((item) => item.id === targetDatasetId)?.name ?? trimmedName;
    setDetailLoadError(null);
    try {
      let baseVersion: PackageVersionDetail;
      if (creatingNew) {
        const created = await createDatasetPackage.mutateAsync({
          name: trimmedName,
          name_edited: nameEdited,
          description: metadata.description.trim() || undefined,
          files: [zipFile],
        });
        targetDatasetId = created.data.id || created.meta.upload.dataset_id;
        targetDatasetName = created.data.name || trimmedName;
        const versionId = created.data.latest_version?.id || created.meta.upload.version_id;
        if (!versionId) {
          throw new Error("Server did not return the new package version identifier.");
        }
        baseVersion = {
          id: versionId,
          dataset_id: targetDatasetId,
          version_number: created.data.latest_version?.version_number ?? 1,
          original_filename: created.data.latest_version?.original_filename ?? zipFile.name,
          size_bytes: created.data.latest_version?.size_bytes ?? zipFile.size,
          sha256: created.data.latest_version?.sha256 ?? "",
          package_sha256: null,
          descriptor_key: null,
          row_count: created.data.latest_version?.row_count ?? 0,
          column_names: created.data.latest_version?.column_names ?? [],
          created_by_user_id: created.data.latest_version?.created_by_user_id ?? "",
          created_at: created.data.latest_version?.created_at ?? "",
          layout: "package",
          resource_count: created.data.latest_version?.resource_count ?? 0,
          descriptor: null,
          resources: [],
          combine: null,
          relations: null,
        };
      } else {
        const createdVersion = await createVersion.mutateAsync({ datasetId: targetDatasetId, files: [zipFile] });
        baseVersion = createdVersion.data;
      }

      const pendingTarget = {
        datasetId: targetDatasetId,
        datasetName: targetDatasetName,
        version: baseVersion,
      };
      try {
        const fullDetail = await fetchFullVersionDetail(targetDatasetId, baseVersion);
        setDetailLoadError(null);
        setUploadedTarget({ ...pendingTarget, version: fullDetail });
        setRows(rowsFromVersionDetail(fullDetail));
        setMetadata(metadataFormFromDescriptor(fullDetail.descriptor));
        setRolesEdited(false);
        toast.success("Archive inspected", {
          description: "Review detected relationships and metadata below.",
        });
      } catch (detailError) {
        const message = formatPackageError(
          detailError,
          "Archive uploaded, but its resources could not be loaded yet. Retry to load the files.",
        );
        setUploadedTarget(pendingTarget);
        setRows([]);
        setMetadata(metadataFormFromDescriptor(baseVersion.descriptor));
        setRolesEdited(false);
        setDetailLoadError(message);
        toast.error(message);
      }
    } catch (error) {
      if (isAmbiguousUploadResponseError(error)) {
        void Promise.all(
          [projectKeys.detail(projectId), projectKeys.lists(), adminKeys.all].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.warning(AMBIGUOUS_UPLOAD_WARNING_TITLE, {
          description: AMBIGUOUS_UPLOAD_WARNING_DESCRIPTION,
        });
        return;
      }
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

    if (submitBlockReason) {
      toast.error(submitBlockReason);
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
            resources: resolvePatchResources(rows, targetVersion, activeSuggestion),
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
      let serverDetail: PackageVersionDetail;
      if (creatingNew) {
        setCreatingDataset(true);
        const created = await createDatasetPackage.mutateAsync({
          name: trimmedName,
          name_edited: nameEdited,
          description: metadata.description.trim() || undefined,
          files: filesToUpload,
        });
        targetDatasetId = created.data.id || created.meta.upload.dataset_id;
        resolvedLabel = created.data.name || trimmedName;
        const versionId = created.data.latest_version?.id || created.meta.upload.version_id;
        setCreatingDataset(false);
        if (!versionId) {
          throw new Error("Server did not return the new package version identifier.");
        }
        serverDetail = (await fetchDatasets.getVersionDetail(projectId, targetDatasetId, versionId)).data;
      } else {
        const createdVersion = await createVersion.mutateAsync({
          datasetId: targetDatasetId,
          files: filesToUpload,
        });
        serverDetail = await fetchFullVersionDetail(targetDatasetId, createdVersion.data).catch(
          () => createdVersion.data,
        );
      }
      const targetVersionId = serverDetail.id;

      let patchedDetail: PackageVersionDetail | null = null;
      try {
        const patched = await fetchDatasets.patchPackage(projectId, targetDatasetId, targetVersionId, {
          resources: resolvePatchResources(rows, serverDetail, activeSuggestion),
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
      if (isAmbiguousUploadResponseError(error)) {
        void Promise.all(
          [projectKeys.detail(projectId), projectKeys.lists(), adminKeys.all].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.warning(AMBIGUOUS_UPLOAD_WARNING_TITLE, {
          description: AMBIGUOUS_UPLOAD_WARNING_DESCRIPTION,
        });
        return;
      }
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

  const canAddMoreLocalFiles = !isEditMode && !uploadedTarget;
  const submitDisabled =
    busy ||
    detectingRelations ||
    Boolean(detailLoadError) ||
    Boolean(submitBlockReason) ||
    (awaitingZipUpload && needsDatasetTarget && (targetMode === "new" ? name.trim().length < 2 : !selectedDatasetId));

  const addFilesButton = canAddMoreLocalFiles ? (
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
      <Button type="button" variant="outline" size="sm" asChild disabled={busy || rows.length >= MAX_PACKAGE_RESOURCES}>
        <span className="cursor-pointer whitespace-nowrap">
          <Plus data-icon="inline-start" />
          Add files
        </span>
      </Button>
    </label>
  ) : null;

  const viewModeSwitcher = showAdvancedViews ? (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      spacing={0}
      value={effectiveViewMode}
      aria-label="Package layout view"
      onValueChange={(value) => {
        if (value === "auto" || value === "diagram" || value === "customize") {
          setViewMode(value);
        }
      }}
    >
      <ToggleGroupItem value="auto" disabled={busy || detectingRelations} className="whitespace-nowrap">
        <LayoutList data-icon="inline-start" />
        Cards
      </ToggleGroupItem>
      {!suggestRouteUnavailable && (
        <ToggleGroupItem value="diagram" disabled={busy || detectingRelations} className="whitespace-nowrap">
          <GitBranch data-icon="inline-start" />
          Map
        </ToggleGroupItem>
      )}
      <ToggleGroupItem value="customize" disabled={busy || detectingRelations} className="whitespace-nowrap">
        <Table2 data-icon="inline-start" />
        Table
      </ToggleGroupItem>
    </ToggleGroup>
  ) : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (busy) return;
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="flex max-h-[min(90dvh,calc(100dvh-2rem))] min-w-0 flex-col gap-4 overflow-hidden sm:max-w-5xl">
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle className="flex min-w-0 items-center gap-2">
            <Package className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{dialogTitle}</span>
          </DialogTitle>
          <DialogDescription>
            {awaitingZipUpload
              ? "Upload the archive to inspect its files and columns before choosing how they combine."
              : "Choose which file is your main table, then tell us whether each other file adds rows, adds extra columns, or stays as reference."}
          </DialogDescription>
        </DialogHeader>

        <div data-slot="package-builder-body" className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-0.5">
          <div className="flex min-w-0 flex-col gap-5">
            {needsDatasetTarget && !uploadedTarget && (
              <FieldGroup>
                {existingDatasets.length > 0 && (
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

                {targetMode === "new" ? (
                  <Field>
                    <FieldLabel htmlFor="package-dataset-name">Dataset name</FieldLabel>
                    <Input
                      id="package-dataset-name"
                      value={name}
                      onChange={(event) => {
                        const next = event.target.value;
                        setName(next);
                        setNameEdited(true);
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

            {awaitingZipUpload && (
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
            )}

            {!awaitingZipUpload && detailLoadError && (
              <PackageDetailLoadRetry
                message={detailLoadError}
                retrying={retryingDetail}
                onRetry={() => void retryUploadedDetail()}
              />
            )}

            {!awaitingZipUpload && !detailLoadError && (
              <Tabs
                value={activeTab}
                onValueChange={(value) => {
                  if (value === "resources" || value === "metadata") setActiveTab(value);
                }}
              >
                <TabsList className="w-full justify-start sm:w-fit">
                  <TabsTrigger value="resources" className="whitespace-nowrap">
                    Files &amp; table setup
                    <Badge variant="secondary" className="ml-1 h-4 px-1.5 text-[10px] tabular-nums">
                      {rows.length}
                    </Badge>
                  </TabsTrigger>
                  <TabsTrigger value="metadata" className="whitespace-nowrap">
                    Details
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="resources" className="mt-4 flex min-w-0 flex-col gap-5">
                  {effectiveViewMode === "auto" && (
                    <div className="flex min-w-0 flex-col gap-4">
                      <DatasetPackageFileCards
                        resources={rows}
                        suggestion={activeSuggestion}
                        combineReport={combineReport}
                        detecting={detectingRelations}
                        disabled={busy}
                        canRemoveFiles={canAddMoreLocalFiles}
                        onChangeRole={updateResourceRoleByName}
                        onChangeKey={updateResourceKeyByName}
                        onApplySuggestion={applySuggestionByName}
                        onRemoveFile={removeDraftRow}
                        headerAction={
                          addFilesButton || viewModeSwitcher ? (
                            <div className="flex flex-wrap items-center gap-2">
                              {addFilesButton}
                              {viewModeSwitcher}
                            </div>
                          ) : undefined
                        }
                      />

                      {!detectingRelations && combineReport && combineReport.status === "refused" && (
                        <div className="min-w-0 rounded-lg border bg-muted/20 p-3.5">
                          <DatasetPackageCombineReport report={combineReport} title="What needs adjusting" compact />
                        </div>
                      )}
                    </div>
                  )}

                  {effectiveViewMode === "diagram" && (
                    <div className="flex min-w-0 flex-col gap-4">
                      <DatasetPackageRelations
                        resources={rows}
                        suggestion={activeSuggestion}
                        combineReport={combineReport}
                        detecting={detectingRelations}
                        customized={rolesEdited}
                        editable
                        disabled={busy}
                        onChangeRole={updateResourceRoleByName}
                        onChangeKey={updateResourceKeyByName}
                        onApplySuggestion={applySuggestionByName}
                        compact
                        headerAction={
                          <div className="flex flex-wrap items-center gap-2">
                            {addFilesButton}
                            {viewModeSwitcher}
                          </div>
                        }
                      />

                      {!detectingRelations && combineReport && combineReport.status === "refused" && (
                        <div className="min-w-0 rounded-lg border bg-muted/20 p-3.5">
                          <DatasetPackageCombineReport report={combineReport} title="What needs adjusting" compact />
                        </div>
                      )}
                    </div>
                  )}

                  {effectiveViewMode === "customize" && (
                    <>
                      <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-medium text-sm">All files</h3>
                            <p className="text-muted-foreground text-xs">
                              Choose one Main table. Selecting Main table on another file moves the previous one to
                              Reference only.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {addFilesButton}
                            {viewModeSwitcher}
                          </div>
                        </div>

                        {inspecting ? (
                          <div className="flex flex-col gap-2">
                            <Skeleton className="h-12 w-full" />
                            <Skeleton className="h-12 w-full" />
                          </div>
                        ) : (
                          <>
                            {/* Desktop resource table with sticky header row */}
                            <div
                              data-slot="customize-role-table"
                              className="hidden overflow-hidden rounded-lg border md:block [&_[data-slot=table-container]]:max-h-80 [&_[data-slot=table-container]]:overflow-y-auto"
                            >
                              <Table>
                                <TableHeader className="sticky top-0 z-10 bg-muted">
                                  <TableRow className="hover:bg-transparent">
                                    <TableHead>Resource</TableHead>
                                    <TableHead className="w-20">Format</TableHead>
                                    <TableHead className="w-24">Rows</TableHead>
                                    <TableHead className="w-20">Cols</TableHead>
                                    <TableHead className="w-36">Role</TableHead>
                                    <TableHead className="w-48">Join key</TableHead>
                                    {canAddMoreLocalFiles && <TableHead className="w-10" />}
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {rows.map((row) => {
                                    const keyOptions =
                                      primaryRow && primaryRow.id !== row.id
                                        ? availableJoinKeysForResource(rows, row.name)
                                        : [];
                                    const lookupNeedsManualKey =
                                      row.role === "lookup" &&
                                      keyOptions.length === 0 &&
                                      (row.column_names.length === 0 || (primaryRow?.column_names.length ?? 0) === 0);
                                    return (
                                      <TableRow key={row.id}>
                                        <TableCell className="max-w-60">
                                          <div className="flex min-w-0 items-center gap-2">
                                            {row.isTabular ? (
                                              <Sheet
                                                className="size-4 shrink-0 text-foreground/80"
                                                strokeWidth={1.75}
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
                                            onValueChange={(value) =>
                                              updateRowRole(row.id, value as PackageResourceRole)
                                            }
                                          >
                                            <SelectTrigger
                                              size="sm"
                                              className="w-32"
                                              aria-label={`Role for ${row.name}`}
                                            >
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
                                            keyOptions={keyOptions}
                                            needsManualKey={lookupNeedsManualKey}
                                            busy={busy}
                                            onChange={(value) => updateRowKey(row.id, value)}
                                          />
                                        </TableCell>
                                        {canAddMoreLocalFiles && (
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
                                const keyOptions =
                                  primaryRow && primaryRow.id !== row.id
                                    ? availableJoinKeysForResource(rows, row.name)
                                    : [];
                                const lookupNeedsManualKey =
                                  row.role === "lookup" &&
                                  keyOptions.length === 0 &&
                                  (row.column_names.length === 0 || (primaryRow?.column_names.length ?? 0) === 0);
                                return (
                                  <div key={row.id} className="flex flex-col gap-2.5 rounded-lg border p-3">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex min-w-0 flex-col gap-0.5">
                                        <span className="break-words font-medium text-sm" title={row.filename}>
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
                                        {canAddMoreLocalFiles && rows.length > 1 && (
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
                                        keyOptions={keyOptions}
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
                        <div className="flex min-w-0 flex-col gap-4">
                          <div className="min-w-0 rounded-lg border bg-muted/20 p-3.5">
                            <DatasetPackageCombineReport report={combineReport} title="How files combine" compact />
                          </div>
                        </div>
                      )}
                    </>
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
                        <SuggestionInput
                          id="package-meta-license"
                          placeholder="e.g. CC-BY-4.0"
                          suggestions={COMMON_LICENSES}
                          menuLabel="Choose a common license"
                          value={metadata.license}
                          onChange={(license) => setMetadata((current) => ({ ...current, license }))}
                          disabled={busy}
                        />
                        <FieldDescription>Choose a common license or type another.</FieldDescription>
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

            <PackageUploadProgress
              progress={uploadProgress}
              uploading={createVersion.isPending || createDatasetPackage.isPending}
            />
            {(createVersion.isPending || createDatasetPackage.isPending) && fileProgress && (
              <ul aria-label="File processing status" className="flex flex-col gap-1 text-xs text-muted-foreground">
                {fileProgress.files.map((file, index) => (
                  <li key={`${index}:${file.name}`} className="flex justify-between gap-3">
                    <span className="truncate">{file.name}</span>
                    <span className="shrink-0">{file.status.replaceAll("_", " ")}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <DialogFooter className="shrink-0 sm:items-center">
          {submitBlockReason && (
            <p
              role="status"
              data-slot="package-submit-refusal"
              className="flex min-w-0 flex-1 items-start gap-1.5 text-amber-800 text-xs sm:mr-auto dark:text-amber-300"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span className="break-words">{submitBlockReason}</span>
            </p>
          )}
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={submitDisabled} onClick={() => void handleSubmit()}>
            {busy && <Spinner data-icon="inline-start" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
