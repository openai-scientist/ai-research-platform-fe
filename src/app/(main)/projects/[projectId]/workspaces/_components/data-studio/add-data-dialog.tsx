"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowLeft, ChevronRight, Plug, Plus, Upload } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  useAllDataConnections,
  useConnectionAccess,
  useGoogleConnectionsAvailable,
} from "@/hooks/use-data-connections";
import { useDatasetFileTypes } from "@/hooks/use-dataset-file-types";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { adminKeys, projectKeys } from "@/lib/api/query-keys";
import { requestContentName } from "@/lib/api/services/content-name-suggestion";
import { fetchDataAsk, type SchemaPreviewData, type SealMethod } from "@/lib/api/services/fetch-data-ask";
import { type ConnectionItem, connectionProvider, isGoogleConnection } from "@/lib/api/services/fetch-data-connections";
import { type DatasetItem, type DatasetVersionItem, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { datasetFileAccept, datasetFileRejection, describeDatasetFileTypes } from "@/lib/dataset-file";
import { versionColumnCount } from "@/lib/dataset-version-size";
import { projectUrl } from "@/lib/projects/project-url";

import {
  CONNECTION_PROVIDERS,
  ConnectionLogo,
  connectionTarget,
} from "../../../_components/data-connections/connection-display";
import { ConnectionFlow } from "../../../_components/data-connections/connection-flow";
import type {
  GoogleFileKind,
  GoogleSelectionResult,
} from "../../../_components/data-connections/google-connection-selection";
import { PickedImportFlow } from "../../../_components/data-connections/picked-import-flow";
import { useGoogleConnectionCallback } from "../../../_components/data-connections/use-google-connection-callback";
import { datasetNameFor } from "../../../_components/dataset-upload";
import { describeStudioError, type StudioErrorAction, type StudioInlineError } from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";
import { formatColumnTypeMark } from "./studio-model";
import { dswTone } from "./studio-tone";

export type AddDataTab = "library" | "upload" | "connection";

export interface LoadWorkspaceSelection {
  datasetId: string;
  datasetName: string;
  versionId: string;
  versionNumber: number;
  outcome: string | null;
  rowCount: number | null;
  columnCount: number | null;
  columnNames?: string[];
  sourceType: DatasetVersionItem["source_type"];
  purpose?: string;
  sealConfig?: {
    method: SealMethod;
    fraction: number;
    splitColumn?: string | null;
  } | null;
}

const NO_OUTCOME = "__none__";
const count = new Intl.NumberFormat("en-US");

function fileTag(filename: string | undefined): string {
  if (!filename) return "CSV";
  const ext = filename.split(".").pop()?.toUpperCase();
  if (ext === "XLSX" || ext === "XLS") return "XLS";
  if (ext === "PARQUET") return "PRQ";
  return ext && ext.length <= 4 ? ext : "CSV";
}

function versionMeta(version: DatasetVersionItem | null | undefined): string {
  if (!version) return "No versions yet";
  const parts = [`v${version.version_number}`];
  if (typeof version.row_count === "number") {
    parts.push(`${count.format(version.row_count)} ${version.row_count === 1 ? "row" : "rows"}`);
  }
  const columns = versionColumnCount(version);
  if (columns > 0) parts.push(`${count.format(columns)} ${columns === 1 ? "column" : "columns"}`);
  return parts.join(" · ");
}

const GOOGLE_PICKS: { kind: GoogleFileKind; note: string }[] = [
  { kind: "google_sheets", note: "A sheet tab" },
  { kind: "google_drive", note: "A file in Drive" },
];

/**
 * Add data dialog matching `Main.dc.html`:
 * Left nav (`Project datasets` | `Upload a file` | `From a connection`), right picker, then
 * schema-only preview (version select, optional outcome select, column grid — never raw rows).
 */
export function AddDataDialog({
  project,
  workspaceId,
  userId,
  canWrite,
  initialTab = "library",
  open,
  onOpenChange,
  onLoad,
  deferChecks = false,
}: {
  project: ProjectItem;
  workspaceId: string;
  userId: string;
  canWrite: boolean;
  initialTab?: AddDataTab;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLoad: (selection: LoadWorkspaceSelection) => void;
  deferChecks?: boolean;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<AddDataTab>(initialTab);
  const [pickedDataset, setPickedDataset] = useState<DatasetItem | null>(null);
  const [versions, setVersions] = useState<DatasetVersionItem[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionId, setVersionId] = useState<string>("");
  const [schema, setSchema] = useState<SchemaPreviewData | null>(null);
  const [schemaError, setSchemaError] = useState<StudioInlineError | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [outcome, setOutcome] = useState<string>("");

  // Upload state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileTypes = useDatasetFileTypes(project.id);
  const accept = datasetFileAccept(fileTypes.types);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadName, setUploadName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  // Connection flow state (temporarily suspends this dialog so Radix focus traps never overlap)
  const [chosenConnection, setChosenConnection] = useState<ConnectionItem | null>(null);
  const [pickedGoogle, setPickedGoogle] = useState<GoogleSelectionResult | null>(null);
  const [googleKind, setGoogleKind] = useState<GoogleFileKind | null>(null);

  const datasetsQuery = useDatasetsQuery(project.id, { limit: 100 }, { enabled: open });
  const datasets = datasetsQuery.data?.data ?? [];

  const connectionsQuery = useAllDataConnections(project.id);
  const connectionAccess = useConnectionAccess(project.id);
  const googleAvailable = useGoogleConnectionsAvailable(canWrite);
  const connections = useMemo(
    () => (connectionsQuery.data ?? []).filter((item) => item.kind !== "google"),
    [connectionsQuery.data],
  );
  const googleAccount = connectionsQuery.data?.find(
    (item) => item.kind === "google" && item.created_by_user_id === userId,
  );
  const google = useGoogleConnectionCallback(project.id, userId, canWrite, googleAccount, setPickedGoogle, "datasets");

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setPickedDataset(null);
      setVersions([]);
      setVersionId("");
      setSchema(null);
      setSchemaError(null);
      setOutcome("");
      setUploadError(null);
    }
  }, [open, initialTab]);

  // Load versions list whenever a dataset is picked.
  useEffect(() => {
    if (!pickedDataset) return;
    const controller = new AbortController();
    setVersionsLoading(true);
    const initial = pickedDataset.latest_version ? [pickedDataset.latest_version] : [];
    setVersions(initial);
    setVersionId(pickedDataset.latest_version?.id ?? "");
    setOutcome("");

    void (async () => {
      try {
        const response = await fetchDatasets.getVersions(
          project.id,
          pickedDataset.id,
          { limit: 100 },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const list = response.data.length > 0 ? response.data : initial;
        setVersions(list);
        setVersionId((current) => (current && list.some((v) => v.id === current) ? current : (list[0]?.id ?? "")));
      } catch {
        // Keep latest_version fallback if versions call fails.
      } finally {
        if (!controller.signal.aborted) setVersionsLoading(false);
      }
    })();

    return () => controller.abort();
  }, [project.id, pickedDataset]);

  const selectedVersion = useMemo(
    () => versions.find((item) => item.id === versionId) ?? pickedDataset?.latest_version ?? null,
    [versions, versionId, pickedDataset],
  );

  // Load schema-only preview from GET .../data/schema?dataset_version_id=... (never raw rows).
  useEffect(() => {
    if (!pickedDataset || !versionId) {
      setSchema(null);
      setSchemaError(null);
      return;
    }
    const controller = new AbortController();
    setSchemaLoading(true);
    setSchemaError(null);
    void (async () => {
      try {
        const response = await fetchDataAsk.getSchema(project.id, workspaceId, versionId, controller.signal);
        if (!controller.signal.aborted) {
          setSchema(response.data);
          setSchemaError(null);
          setOutcome((current) =>
            current && response.data.columns.some((col) => col.name === current) ? current : "",
          );
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setSchema(null);
        setSchemaError(
          describeStudioError(err, {
            phase: "schema",
            projectId: project.id,
            datasetId: pickedDataset.id,
          }),
        );
      } finally {
        if (!controller.signal.aborted) setSchemaLoading(false);
      }
    })();

    return () => controller.abort();
  }, [project.id, workspaceId, pickedDataset, versionId]);

  const handleUploadFile = async (file: File | null | undefined) => {
    if (!file || !fileTypes.ready) return;
    const rejection = datasetFileRejection(file, fileTypes.types);
    if (rejection) {
      setUploadError(rejection);
      return;
    }
    setUploading(true);
    setUploadProgress(0);
    setUploadName(file.name);
    setUploadError(null);
    try {
      const { data: dataset, meta } = await fetchDatasets.create(
        project.id,
        { name: datasetNameFor(file.name), file },
        (progress) => setUploadProgress(progress),
      );
      await Promise.all(
        [projectKeys.detail(project.id), projectKeys.lists(), adminKeys.all].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      if (!dataset.latest_version?.name_suggestion)
        void requestContentName(project.id, "dataset", meta.upload.version_id, dataset.id).then((ok) => {
          if (ok) void queryClient.invalidateQueries({ queryKey: projectKeys.detail(project.id) });
        });
      toast.success(`Dataset "${dataset.name}" uploaded.`);
      setPickedDataset(dataset);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Unable to upload the file. Please try again.");
    } finally {
      setUploading(false);
      setUploadName(null);
    }
  };

  const handleConnectionImported = async (dataset: DatasetItem) => {
    setChosenConnection(null);
    setPickedGoogle(null);
    await Promise.all(
      [projectKeys.detail(project.id), projectKeys.lists()].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
    setPickedDataset(dataset);
  };

  const showGoogle = googleAvailable && connectionAccess.configured;
  const connectionCount = connections.length + (showGoogle ? GOOGLE_PICKS.length : 0);

  const navItems: { key: AddDataTab; label: string; count?: string }[] = [
    { key: "library", label: "Project datasets", count: datasets.length ? String(datasets.length) : undefined },
    { key: "upload", label: "Upload a file" },
    { key: "connection", label: "From a connection", count: connectionCount ? String(connectionCount) : undefined },
  ];

  const loadDisabled = !pickedDataset || !selectedVersion || schemaLoading || schemaError !== null || !schema;
  const suspendedForConnectionFlow = chosenConnection !== null || pickedGoogle !== null;
  const dialogOpen = open && !suspendedForConnectionFlow;
  const latestVersionNumber = versions[0]?.version_number ?? pickedDataset?.latest_version?.version_number ?? null;

  const handleSchemaErrorAction = (action: StudioErrorAction) => {
    if (action.kind === "choose_data") {
      setPickedDataset(null);
      setSchema(null);
      setSchemaError(null);
      setOutcome("");
    }
  };

  return (
    <>
      <Dialog open={dialogOpen} onOpenChange={(next) => (uploading ? undefined : onOpenChange(next))}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="shrink-0 border-b px-5 py-3.5">
            <DialogTitle>Add data</DialogTitle>
            <DialogDescription className="sr-only">
              Pick a project dataset, upload a file, or import from a connection, then load it into this workspace.
            </DialogDescription>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col sm:min-h-[26rem] sm:flex-row">
            {/* Left source nav */}
            <nav
              aria-label="Data sources"
              className="flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/35 p-2.5 sm:w-48 sm:flex-col sm:border-r sm:border-b-0"
            >
              {navItems.map((item) => {
                const active = tab === item.key;
                return (
                  <Button
                    variant="ghost"
                    size="sm"
                    key={item.key}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      setTab(item.key);
                      setPickedDataset(null);
                      setUploadError(null);
                    }}
                    className={cn(
                      "flex h-8.5 shrink-0 items-center justify-start gap-2 whitespace-nowrap rounded-md px-2.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:w-full",
                      active
                        ? "bg-teal-500/12 font-medium text-teal-800 hover:bg-teal-500/15 dark:text-teal-200"
                        : "font-normal text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    <span className="flex-1">{item.label}</span>
                    {item.count && <span className="text-[11px] text-muted-foreground tabular-nums">{item.count}</span>}
                  </Button>
                );
              })}
            </nav>

            {/* Right panel */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4.5 py-4">
                {!pickedDataset ? (
                  <>
                    {/* Step 1: Project datasets */}
                    {tab === "library" && (
                      <>
                        <p className="text-muted-foreground text-xs">
                          Datasets already in this project. Pick one to load into the workspace.
                        </p>
                        {datasetsQuery.isPending && (
                          <div className="flex flex-col gap-2" role="status" aria-label="Loading datasets">
                            <Skeleton className="h-14 w-full rounded-lg" />
                            <Skeleton className="h-14 w-full rounded-lg" />
                          </div>
                        )}
                        {!datasetsQuery.isPending && datasets.length === 0 && (
                          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-6 text-center">
                            <p className="font-medium text-sm">No datasets in this project yet</p>
                            <p className="max-w-xs text-muted-foreground text-xs">
                              Upload a CSV or Excel file, or import a table from a data connection.
                            </p>
                            <Button type="button" size="sm" variant="outline" onClick={() => setTab("upload")}>
                              Upload a file
                            </Button>
                          </div>
                        )}
                        {!datasetsQuery.isPending && datasets.length > 0 && (
                          <div className="divide-y border-y">
                            {datasets.map((dataset) => {
                              const missing = !dataset.latest_version || dataset.latest_version.storage === "local";
                              return (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  key={dataset.id}
                                  type="button"
                                  onClick={() => setPickedDataset(dataset)}
                                  className="flex h-auto w-full items-center justify-start gap-3 whitespace-normal rounded-none px-2 py-2.5 text-left transition-colors hover:bg-teal-500/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                                >
                                  <span
                                    className={`grid size-8 shrink-0 place-items-center rounded-lg border font-mono text-[10px] ${dswTone.data}`}
                                  >
                                    {fileTag(dataset.latest_version?.original_filename)}
                                  </span>
                                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <span className="truncate font-medium text-foreground text-xs">{dataset.name}</span>
                                    <span className="truncate text-muted-foreground text-xs">
                                      {versionMeta(dataset.latest_version)}
                                    </span>
                                  </span>
                                  {missing && (
                                    <Badge
                                      variant="secondary"
                                      className="shrink-0 rounded-full bg-destructive/12 px-2 py-0.5 font-medium text-[11px] text-destructive"
                                    >
                                      {dataset.latest_version?.storage === "local" ? "Local only" : "File missing"}
                                    </Badge>
                                  )}
                                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                </Button>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}

                    {/* Step 1: Upload a file */}
                    {tab === "upload" && (
                      <div className="flex flex-1 flex-col gap-3">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept={accept}
                          disabled={uploading || !fileTypes.ready || fileTypes.types.length === 0}
                          className="hidden"
                          tabIndex={-1}
                          aria-hidden="true"
                          onChange={(event) => {
                            void handleUploadFile(event.target.files?.[0]);
                            event.target.value = "";
                          }}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          disabled={uploading || !fileTypes.ready || fileTypes.types.length === 0}
                          onClick={() => fileInputRef.current?.click()}
                          onDragOver={(event) => {
                            event.preventDefault();
                            setDragging(true);
                          }}
                          onDragLeave={() => setDragging(false)}
                          onDrop={(event) => {
                            event.preventDefault();
                            setDragging(false);
                            void handleUploadFile(event.dataTransfer.files?.[0]);
                          }}
                          className={cn(
                            "h-auto justify-start whitespace-normal flex min-h-60 flex-1 cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed p-6 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed",
                            dragging ? "border-sky-500 bg-sky-500/5" : "border-border bg-muted/20 hover:bg-muted/35",
                          )}
                        >
                          <Upload className="size-7 text-muted-foreground" aria-hidden="true" />
                          <b className="font-semibold text-foreground text-sm">
                            Drop a {describeDatasetFileTypes(fileTypes.types) || "CSV or Excel"} file
                          </b>
                          <p className="max-w-xs text-muted-foreground text-xs leading-relaxed">
                            It is saved to the project&apos;s datasets as a new version, then loaded here.
                          </p>
                          {uploading ? (
                            <div className="flex w-full max-w-xs flex-col gap-1.5 pt-2">
                              <div className="flex items-center justify-between text-muted-foreground text-xs">
                                <span className="truncate">{uploadName ?? "Uploading…"}</span>
                                <span className="tabular-nums">{uploadProgress}%</span>
                              </div>
                              <Progress value={uploadProgress} className="h-1.5" />
                            </div>
                          ) : (
                            <span className="inline-flex h-8 items-center rounded-lg border bg-background px-3 font-medium text-foreground text-xs shadow-2xs">
                              Choose file
                            </span>
                          )}
                        </Button>
                        {uploadError && (
                          <div
                            role="alert"
                            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive text-xs"
                          >
                            {uploadError}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Step 1: From a connection */}
                    {tab === "connection" && (
                      <>
                        <p className="text-muted-foreground text-xs">
                          Import a table from a connection. A snapshot is saved to the project&apos;s datasets.
                        </p>
                        {!connectionAccess.configured && (
                          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-6 text-center">
                            <Plug className={`size-6 ${dswTone.dataIcon}`} />
                            <b className="font-medium text-sm">Data connections are turned off</b>
                            <p className="max-w-xs text-muted-foreground text-xs">
                              This server is not set up to connect external data sources.
                            </p>
                          </div>
                        )}
                        {connectionAccess.configured && connectionsQuery.isPending && (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <Skeleton className="h-14 w-full rounded-lg" />
                            <Skeleton className="h-14 w-full rounded-lg" />
                          </div>
                        )}
                        {connectionAccess.configured &&
                          !connectionsQuery.isPending &&
                          connections.length === 0 &&
                          !showGoogle && (
                            <div className="flex flex-1 flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed p-6 text-center">
                              <Plug className={`size-6 ${dswTone.dataIcon}`} />
                              <b className="font-medium text-sm">No data connections yet</b>
                              <p className="max-w-xs text-muted-foreground text-xs">
                                Connect Google Sheets, BigQuery, PostgreSQL, or MySQL first, then import here.
                              </p>
                              <Button asChild size="sm" variant="outline">
                                <Link href={projectUrl(project, "/connections")}>
                                  <Plus data-icon="inline-start" />
                                  Connect a data source
                                </Link>
                              </Button>
                            </div>
                          )}
                        {connectionAccess.configured &&
                          !connectionsQuery.isPending &&
                          (connections.length > 0 || showGoogle) && (
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              {showGoogle &&
                                GOOGLE_PICKS.map((pick) => (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    key={pick.kind}
                                    type="button"
                                    disabled={google.pending || connectionAccess.rateLimited}
                                    onClick={() => {
                                      setGoogleKind(pick.kind);
                                      google.startCreate(pick.kind, () => undefined);
                                    }}
                                    className="h-auto justify-start whitespace-normal flex items-center gap-2.5 rounded-xl border bg-card p-3 text-left transition-colors hover:border-teal-500/40 hover:bg-teal-500/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60"
                                  >
                                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted [&_img]:size-5 [&_svg]:size-5">
                                      {google.pending && googleKind === pick.kind ? (
                                        <Spinner className="size-4" />
                                      ) : (
                                        <ConnectionLogo kind={pick.kind} />
                                      )}
                                    </span>
                                    <span className="flex min-w-0 flex-col gap-0.5">
                                      <span className="truncate font-medium text-foreground text-xs">
                                        {CONNECTION_PROVIDERS[pick.kind].label}
                                      </span>
                                      <span className="truncate text-[11px] text-muted-foreground">{pick.note}</span>
                                    </span>
                                  </Button>
                                ))}

                              {connections.map((conn) => {
                                const revoked =
                                  isGoogleConnection(conn.kind) &&
                                  (conn.last_error_code === "access_revoked" ||
                                    connectionAccess.revokedConnectionIds.has(conn.id));
                                const provider = CONNECTION_PROVIDERS[connectionProvider(conn)];
                                const target = connectionTarget(conn);
                                return (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    key={conn.id}
                                    type="button"
                                    disabled={revoked}
                                    onClick={() => setChosenConnection(conn)}
                                    className="h-auto justify-start whitespace-normal flex items-center gap-2.5 rounded-xl border bg-card p-3 text-left transition-colors hover:border-teal-500/40 hover:bg-teal-500/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted [&_img]:size-5 [&_svg]:size-5">
                                      <ConnectionLogo kind={conn.kind} />
                                    </span>
                                    <span className="flex min-w-0 flex-col gap-0.5">
                                      <span className="truncate font-medium text-foreground text-xs">{conn.name}</span>
                                      <span className="truncate text-[11px] text-muted-foreground">
                                        {revoked ? "Reconnect required" : target || provider.label}
                                      </span>
                                    </span>
                                  </Button>
                                );
                              })}
                            </div>
                          )}
                      </>
                    )}
                  </>
                ) : (
                  /* Step 2: Schema-only preview (never raw rows) */
                  <div className="flex flex-col gap-3.5">
                    <div className="flex items-center gap-2.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label="Back"
                        onClick={() => {
                          setPickedDataset(null);
                          setSchema(null);
                          setSchemaError(null);
                          setOutcome("");
                        }}
                        className="size-7 shrink-0"
                      >
                        <ArrowLeft className="size-3.5" />
                      </Button>
                      <div className="flex min-w-0 flex-col">
                        <b className="truncate font-semibold text-foreground text-sm">{pickedDataset.name}</b>
                        <span className="truncate text-muted-foreground text-xs tabular-nums">
                          {schema && selectedVersion
                            ? `v${selectedVersion.version_number} · ${count.format(schema.rows)} ${schema.rows === 1 ? "row" : "rows"} · ${count.format(schema.column_count)} ${schema.column_count === 1 ? "column" : "columns"}`
                            : versionMeta(selectedVersion)}
                        </span>
                      </div>
                    </div>

                    {schemaError && <StudioErrorAlert error={schemaError} onAction={handleSchemaErrorAction} />}

                    {!schemaError && (
                      <>
                        <FieldGroup className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-2">
                          <Field>
                            <FieldLabel htmlFor="add-data-version">Version</FieldLabel>
                            <Select
                              value={versionId}
                              onValueChange={setVersionId}
                              disabled={versionsLoading || versions.length === 0}
                            >
                              <SelectTrigger id="add-data-version" className="w-full">
                                <SelectValue placeholder="Choose a version" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  {versions.map((ver) => (
                                    <SelectItem key={ver.id} value={ver.id}>
                                      {`v${ver.version_number}${ver.version_number === latestVersionNumber ? " · latest" : ""}`}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                          </Field>

                          <Field>
                            <FieldLabel htmlFor="add-data-outcome" className="whitespace-nowrap">
                              Outcome column <span className="font-normal text-muted-foreground">(optional)</span>
                            </FieldLabel>
                            <Select
                              value={outcome || NO_OUTCOME}
                              onValueChange={(value) => setOutcome(value === NO_OUTCOME ? "" : value)}
                              disabled={schemaLoading}
                            >
                              <SelectTrigger id="add-data-outcome" className="w-full">
                                <SelectValue placeholder="None for now" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  <SelectItem value={NO_OUTCOME}>None for now</SelectItem>
                                  {(schema?.columns ?? []).map((col) => (
                                    <SelectItem key={col.name} value={col.name}>
                                      {col.name}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                            <FieldDescription className="text-[11px]">
                              Needed only to predict and seal.
                            </FieldDescription>
                          </Field>
                        </FieldGroup>

                        <div className="flex flex-col gap-1.5">
                          <p className="flex items-center justify-between text-xs">
                            <span className="font-medium text-foreground">Columns</span>
                            <span className="text-muted-foreground">Schema only, no rows</span>
                          </p>
                          {schemaLoading && (
                            <div className="grid grid-cols-2 gap-2 border-y py-2.5">
                              <Skeleton className="h-4 w-full" />
                              <Skeleton className="h-4 w-full" />
                            </div>
                          )}
                          {!schemaLoading && (schema?.columns.length ?? 0) === 0 && (
                            <p className="border-y py-3 text-muted-foreground text-xs">
                              Column metadata will be profiled when checks run.
                            </p>
                          )}
                          {!schemaLoading && (schema?.columns.length ?? 0) > 0 && (
                            <div
                              className={cn(
                                "grid max-h-48 gap-x-4 gap-y-1.5 overflow-y-auto border-y py-2.5",
                                (schema?.columns.length ?? 0) === 1 ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2",
                              )}
                            >
                              {(schema?.columns ?? []).map((col) => (
                                <span
                                  key={col.name}
                                  className="flex min-w-0 items-center gap-2 text-xs"
                                  title={col.name}
                                >
                                  <span className="w-6 shrink-0 font-mono text-[10px] text-muted-foreground">
                                    {formatColumnTypeMark(col.type)}
                                  </span>
                                  <span className="min-w-0 truncate font-mono text-foreground">{col.name}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4.5 py-3">
                <span className="text-muted-foreground text-xs">
                  {deferChecks ? "Set your goal before checks run." : "Checks run on their own after loading."}
                </span>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={loadDisabled}
                    onClick={() => {
                      if (!pickedDataset || !selectedVersion || loadDisabled) return;
                      const colsLength =
                        schema?.column_count ?? schema?.columns.length ?? selectedVersion.column_names.length;
                      onLoad({
                        datasetId: pickedDataset.id,
                        datasetName: pickedDataset.name,
                        versionId: selectedVersion.id,
                        versionNumber: selectedVersion.version_number,
                        outcome: outcome || null,
                        rowCount: schema?.rows ?? selectedVersion.row_count ?? null,
                        columnCount: colsLength > 0 ? colsLength : null,
                        columnNames: schema?.columns.length
                          ? schema.columns.map((column) => column.name)
                          : selectedVersion.column_names,
                        sourceType: selectedVersion.source_type,
                      });
                      onOpenChange(false);
                    }}
                  >
                    Load into workspace
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {chosenConnection && canWrite && (
        <ConnectionFlow
          key={chosenConnection.id}
          project={project}
          initialConnection={chosenConnection}
          canWrite={canWrite}
          backLabel="Data studio"
          onClose={() => setChosenConnection(null)}
          onComplete={(dataset) => void handleConnectionImported(dataset)}
        />
      )}

      {pickedGoogle && canWrite && (
        <PickedImportFlow
          project={project}
          canWrite={canWrite}
          picked={pickedGoogle}
          backLabel="Data studio"
          onClose={() => setPickedGoogle(null)}
          onComplete={(dataset) => void handleConnectionImported(dataset)}
        />
      )}
    </>
  );
}
