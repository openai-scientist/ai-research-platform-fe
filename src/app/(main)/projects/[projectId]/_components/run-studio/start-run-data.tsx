"use client";

import { useEffect, useId, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, ChevronDown, Database, FileCode2, FileText, Paperclip, Search, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useDatasetFileTypes } from "@/hooks/use-dataset-file-types";
import { useInfiniteDatasets, useInfiniteDatasetVersions } from "@/hooks/use-datasets-query";
import { useInfiniteProjectFiles, useUploadProjectFileMutation } from "@/hooks/use-project-files-query";
import { projectKeys } from "@/lib/api/query-keys";
import {
  type DatasetItem,
  type DatasetVersionItem,
  datasetApproval,
  fetchDatasets,
} from "@/lib/api/services/fetch-datasets";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";
import { datasetFileAccept, datasetFileRejection } from "@/lib/dataset-file";
import type { IntentKind, RunInput } from "@/lib/run-stream/contract";

import { datasetNameFor } from "../dataset-upload";

const DOCUMENTATION_FILE_ACCEPT = ".pdf,.docx,.txt,.md,.markdown,.rst,.tex,.json,.yaml,.yml";
const DOCUMENTATION_FILE_REGEX = /\.(pdf|docx|txt|md|markdown|rst|tex|json|yaml|yml)$/i;

export type SelectedDocSummary = {
  id: string;
  filename: string;
  kind?: ProjectFileItem["kind"];
};

export type RunDataSelection = {
  primary?: DatasetVersionItem;
  primaryName?: string;
  validation?: DatasetVersionItem;
  validationName?: string;
  documents?: string[];
  documentMeta?: Record<string, SelectedDocSummary>;
};

const MAX_DOCUMENTS = 10;
const MAX_DOC_BYTES = 50 * 1024 * 1024;
const PAGE_SIZE = 20;

function useDebouncedValue(value: string, delayMs = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs, value]);
  return debounced;
}

function docKindTag(file: { filename: string; kind?: ProjectFileItem["kind"] }) {
  if (file.kind === "pdf") return "PDF";
  if (file.kind === "docx") return "Word";
  const ext = file.filename.split(".").pop()?.toUpperCase();
  return ext && ext.length <= 5 ? ext : "Text";
}

export function useStartRunData() {
  const [selection, setSelection] = useState<RunDataSelection>({});
  return {
    selection,
    setSelection,
    reset() {
      setSelection({});
    },
    check(kind: IntentKind | null) {
      if (kind !== "explore_dataset" || selection.primary) return true;
      toast.error("Choose a dataset to explore.");
      return false;
    },
    attach(input: RunInput): RunInput {
      const primary = selection.primary;
      if (!primary) return input;
      return {
        ...input,
        datasetVersionId: primary.id,
        validationDatasetVersionId: selection.validation?.id,
        documentationFileIds: selection.documents?.length ? selection.documents : undefined,
      };
    },
  };
}

function DatasetPickerDropdown({
  id,
  projectId,
  selectedVersion,
  selectedName,
  placeholder,
  emptyOptionLabel,
  excludeDatasetId,
  platformOnly = false,
  disabled = false,
  required = false,
  onSelect,
}: {
  id: string;
  projectId: string;
  selectedVersion?: DatasetVersionItem;
  selectedName?: string;
  placeholder: string;
  emptyOptionLabel?: string;
  excludeDatasetId?: string;
  platformOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
  onSelect: (dataset: DatasetItem | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const debouncedQuery = useDebouncedValue(search.trim(), 250);
  const query = useInfiniteDatasets(projectId, {
    enabled: open,
    pageSize: PAGE_SIZE,
    filters: {
      approval_status: "approved",
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
    },
  });

  const items = query.datasets.filter((dataset) => {
    const version = dataset.latest_version;
    if (!version || datasetApproval(dataset).status !== "approved") return false;
    if (excludeDatasetId && dataset.id === excludeDatasetId) return false;
    if (platformOnly && version.storage !== "platform") return false;
    return true;
  });

  const displayName = selectedName ?? selectedVersion?.original_filename ?? null;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
    >
      <div className="relative flex w-full min-w-0 items-center">
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-required={required}
            disabled={disabled}
            className={cn(
              "flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-transparent py-1.5 pl-3 text-left text-sm shadow-xs outline-none transition-colors",
              selectedVersion && !required ? "pr-14" : "pr-3",
              "hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30",
            )}
          >
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <Database className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className={cn("truncate", !displayName && "text-muted-foreground")}>
                {displayName ?? placeholder}
              </span>
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </PopoverTrigger>
        {selectedVersion && !required && !disabled && (
          <button
            type="button"
            aria-label="Clear dataset selection"
            onClick={() => onSelect(null)}
            className="absolute right-8 grid size-5 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3" aria-hidden />
          </button>
        )}
      </div>
      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] min-w-[280px] gap-0 overflow-hidden p-0"
      >
        <div className="flex items-center gap-2 border-b px-2.5 py-2">
          <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search approved datasets…"
            aria-label="Search approved datasets"
            autoFocus
            className="h-7 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          {query.isFetching && !query.isFetchingNextPage ? (
            <Spinner className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          ) : search ? (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3" aria-hidden />
            </button>
          ) : null}
        </div>

        <div
          role="listbox"
          aria-label="Datasets"
          onScroll={query.onScrollToLoadMore}
          onWheel={(event) => event.stopPropagation()}
          onTouchMove={(event) => event.stopPropagation()}
          className="max-h-60 overflow-y-auto overscroll-contain p-1"
        >
          {emptyOptionLabel && !debouncedQuery && (
            <button
              type="button"
              role="option"
              aria-selected={!selectedVersion}
              onClick={() => {
                onSelect(null);
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-muted",
                !selectedVersion && "bg-muted/70 font-medium",
              )}
            >
              <Check className={cn("size-3.5 shrink-0", selectedVersion ? "opacity-0" : "opacity-100")} aria-hidden />
              <span className="truncate text-muted-foreground">{emptyOptionLabel}</span>
            </button>
          )}

          {query.isPending ? (
            <div className="flex items-center justify-center gap-2 py-6 text-muted-foreground text-xs">
              <Spinner className="size-3.5" aria-hidden />
              <span>Loading datasets…</span>
            </div>
          ) : query.isError && items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-5 text-center text-xs">
              <p className="text-muted-foreground">Could not load datasets.</p>
              <Button type="button" variant="outline" size="xs" onClick={() => void query.refetch()}>
                Retry
              </Button>
            </div>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground text-xs">
              {debouncedQuery ? `No approved datasets matching “${debouncedQuery}”.` : "No approved datasets found."}
            </p>
          ) : (
            items.map((dataset) => {
              const version = dataset.latest_version;
              const isSelected = selectedVersion?.dataset_id === dataset.id;
              return (
                <button
                  key={dataset.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onSelect(dataset);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-muted",
                    isSelected && "bg-muted/70 font-medium",
                  )}
                >
                  <Check className={cn("size-3.5 shrink-0", isSelected ? "opacity-100" : "opacity-0")} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-foreground">{dataset.name}</p>
                    {version && (
                      <p className="truncate font-mono text-[10.5px] text-muted-foreground">
                        v{version.version_number} · {version.original_filename}
                      </p>
                    )}
                  </div>
                  {version?.storage === "local" && (
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      Local
                    </span>
                  )}
                </button>
              );
            })
          )}

          {query.isFetchingNextPage && (
            <div className="flex items-center justify-center gap-2 py-2 text-muted-foreground text-xs">
              <Spinner className="size-3" aria-hidden />
              <span>Loading more…</span>
            </div>
          )}
          {query.hasNextPage && !query.isFetchingNextPage && (
            <button
              type="button"
              onClick={() => void query.loadMore()}
              className="w-full py-1.5 text-center text-muted-foreground text-xs hover:text-foreground"
            >
              Load more datasets
            </button>
          )}
        </div>

        {query.totalItems !== null && items.length > 0 && (
          <div className="flex items-center justify-between border-t bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <span>
              Showing {items.length}
              {query.totalItems > items.length ? ` of ${query.totalItems}` : ""}
            </span>
            {query.hasNextPage && <span>Scroll for more</span>}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function DocumentPickerDropdown({
  projectId,
  selection,
  canUpload,
  onChange,
}: {
  projectId: string;
  selection: RunDataSelection;
  canUpload: boolean;
  onChange: (value: RunDataSelection) => void;
}) {
  const triggerId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [uploading, setUploading] = useState(false);
  const debouncedQuery = useDebouncedValue(search.trim(), 250);
  const uploadMutation = useUploadProjectFileMutation(projectId);

  const filesQuery = useInfiniteProjectFiles(
    projectId,
    {
      documentation_only: true,
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
    },
    { enabled: open, pageSize: PAGE_SIZE },
  );

  const docs = filesQuery.files.filter(
    (file) =>
      file.kind === "pdf" ||
      file.kind === "docx" ||
      file.kind === "text" ||
      DOCUMENTATION_FILE_REGEX.test(file.filename),
  );

  const selectedIds = selection.documents ?? [];
  const metaMap = selection.documentMeta ?? {};

  const toggleDoc = (file: { id: string; filename: string; kind?: ProjectFileItem["kind"] }, checked: boolean) => {
    const nextIds = checked
      ? selectedIds.includes(file.id)
        ? selectedIds
        : [...selectedIds, file.id].slice(0, MAX_DOCUMENTS)
      : selectedIds.filter((id) => id !== file.id);
    const nextMeta: Record<string, SelectedDocSummary> = { ...metaMap };
    if (checked) {
      nextMeta[file.id] = { id: file.id, filename: file.filename, kind: file.kind };
    }
    onChange({ ...selection, documents: nextIds, documentMeta: nextMeta });
  };

  const clearAll = () => {
    onChange({ ...selection, documents: [] });
  };

  const handleUpload = async (chosen: File[]) => {
    if (!chosen.length || !canUpload || uploading) return;
    const remaining = MAX_DOCUMENTS - selectedIds.length;
    const valid: File[] = [];
    for (const file of chosen) {
      const error = !DOCUMENTATION_FILE_REGEX.test(file.name)
        ? "Supporting documents must be PDF, Word (.docx), or UTF-8 text (.txt, .md, .rst, .tex, .json, .yaml)."
        : file.size === 0
          ? "The file is empty."
          : file.size > MAX_DOC_BYTES
            ? "The file must be no larger than 50 MiB."
            : null;
      if (error) toast.error(error, { description: file.name });
      else valid.push(file);
    }
    if (!valid.length) return;

    setUploading(true);
    const uploadedItems: SelectedDocSummary[] = [];
    try {
      for (const file of valid) {
        try {
          const res = await uploadMutation.mutateAsync(file);
          if (res.data?.id) {
            uploadedItems.push({
              id: res.data.id,
              filename: res.data.filename,
              kind: res.data.kind,
            });
          }
        } catch {
          // useApiMutation displays the backend error toast.
        }
      }
      if (uploadedItems.length > 0) {
        const autoAttach = uploadedItems.slice(0, Math.max(0, remaining));
        if (autoAttach.length > 0) {
          const nextMeta: Record<string, SelectedDocSummary> = { ...metaMap };
          const nextIds = [...selectedIds];
          for (const item of autoAttach) {
            nextMeta[item.id] = item;
            if (!nextIds.includes(item.id)) nextIds.push(item.id);
          }
          onChange({ ...selection, documents: nextIds, documentMeta: nextMeta });
        }
        toast.success(
          uploadedItems.length === 1
            ? "Document uploaded & attached"
            : `${uploadedItems.length} documents uploaded & attached.`,
        );
      }
    } finally {
      setUploading(false);
    }
  };

  return (
    <Field>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FieldLabel htmlFor={triggerId}>Supporting documents (optional)</FieldLabel>
          {selectedIds.length > 0 && (
            <span className="rounded-full bg-foreground px-1.5 py-0.5 font-mono text-[10.5px] text-background tabular-nums">
              {selectedIds.length}/{MAX_DOCUMENTS}
            </span>
          )}
        </div>
        {canUpload && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={DOCUMENTATION_FILE_ACCEPT}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
              disabled={uploading}
              onChange={(event) => {
                const picked = Array.from(event.target.files ?? []);
                event.target.value = "";
                void handleUpload(picked);
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={uploading || selectedIds.length >= MAX_DOCUMENTS}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? <Spinner aria-hidden /> : <Upload className="size-3" aria-hidden />}
              {uploading ? "Uploading…" : "Upload document"}
            </Button>
          </>
        )}
      </div>

      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
      >
        <PopoverTrigger asChild>
          <button
            id={triggerId}
            type="button"
            role="combobox"
            aria-expanded={open}
            className={cn(
              "flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-transparent px-3 py-1.5 text-left text-sm shadow-xs outline-none transition-colors",
              "hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30",
            )}
          >
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className={cn("truncate", selectedIds.length === 0 && "text-muted-foreground")}>
                {selectedIds.length === 0
                  ? "Search & select supporting documents…"
                  : selectedIds.length === 1
                    ? (metaMap[selectedIds[0]]?.filename ?? "1 document selected")
                    : `${selectedIds.length} documents selected`}
              </span>
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[var(--radix-popover-trigger-width)] min-w-[280px] gap-0 overflow-hidden p-0"
        >
          <div className="flex items-center gap-2 border-b px-2.5 py-2">
            <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search PDF, Word, text or markdown files…"
              aria-label="Search project documents"
              autoFocus
              className="h-7 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            {filesQuery.isFetching && !filesQuery.isFetchingNextPage ? (
              <Spinner className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            ) : search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3" aria-hidden />
              </button>
            ) : null}
          </div>

          <div
            role="listbox"
            aria-multiselectable="true"
            aria-label="Supporting documents"
            onScroll={filesQuery.onScrollToLoadMore}
            onWheel={(event) => event.stopPropagation()}
            onTouchMove={(event) => event.stopPropagation()}
            className="max-h-60 overflow-y-auto overscroll-contain p-1"
          >
            {filesQuery.isPending ? (
              <div className="flex items-center justify-center gap-2 py-6 text-muted-foreground text-xs">
                <Spinner className="size-3.5" aria-hidden />
                <span>Loading documents…</span>
              </div>
            ) : filesQuery.isError && docs.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-5 text-center text-xs">
                <p className="text-muted-foreground">Could not load project documents.</p>
                <Button type="button" variant="outline" size="xs" onClick={() => void filesQuery.refetch()}>
                  Retry
                </Button>
              </div>
            ) : docs.length === 0 ? (
              <p className="py-6 text-center text-muted-foreground text-xs">
                {debouncedQuery
                  ? `No supporting documents matching “${debouncedQuery}”.`
                  : "No supporting documents in this project yet."}
              </p>
            ) : (
              docs.map((file) => {
                const checked = selectedIds.includes(file.id);
                const limitReached = !checked && selectedIds.length >= MAX_DOCUMENTS;
                const checkboxId = `doc-picker-${file.id}`;
                return (
                  <label
                    key={file.id}
                    htmlFor={checkboxId}
                    className={cn(
                      "flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs transition-colors hover:bg-muted",
                      checked && "bg-muted/60",
                      limitReached && "cursor-not-allowed opacity-50",
                    )}
                  >
                    <Checkbox
                      id={checkboxId}
                      checked={checked}
                      disabled={limitReached}
                      onCheckedChange={(next) => toggleDoc(file, Boolean(next))}
                    />
                    <span className="min-w-0 flex-1 truncate text-foreground">{file.filename}</span>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {docKindTag(file)}
                    </span>
                  </label>
                );
              })
            )}

            {filesQuery.isFetchingNextPage && (
              <div className="flex items-center justify-center gap-2 py-2 text-muted-foreground text-xs">
                <Spinner className="size-3" aria-hidden />
                <span>Loading more…</span>
              </div>
            )}
            {filesQuery.hasNextPage && !filesQuery.isFetchingNextPage && (
              <button
                type="button"
                onClick={() => void filesQuery.loadMore()}
                className="w-full py-1.5 text-center text-muted-foreground text-xs hover:text-foreground"
              >
                Load more documents
              </button>
            )}
          </div>

          <div className="flex items-center justify-between border-t bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <span>
              {selectedIds.length} of {MAX_DOCUMENTS} selected
              {filesQuery.totalItems !== null && filesQuery.totalItems > docs.length
                ? ` · ${docs.length}/${filesQuery.totalItems} shown`
                : ""}
            </span>
            {selectedIds.length > 0 && (
              <button type="button" onClick={clearAll} className="font-medium text-foreground/80 hover:text-foreground">
                Clear
              </button>
            )}
          </div>
        </PopoverContent>
      </Popover>

      <FieldDescription>
        Codebooks, protocols, or notes (PDF, Word .docx, .txt, .md, .json, .yaml) read by the Dataset stage.
      </FieldDescription>

      {selectedIds.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 pt-0.5" aria-label="Attached documents">
          {selectedIds.map((docId) => {
            const summary = metaMap[docId] ?? docs.find((d) => d.id === docId) ?? { id: docId, filename: docId };
            return (
              <li
                key={docId}
                className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 py-1 pr-1 pl-2 text-xs"
              >
                {summary.kind === "text" ? (
                  <FileCode2 className="size-3 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                ) : (
                  <FileText className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <span className="truncate font-medium">{summary.filename}</span>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{docKindTag(summary)}</span>
                <button
                  type="button"
                  onClick={() => toggleDoc(summary, false)}
                  aria-label={`Detach ${summary.filename}`}
                  className="grid size-4 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Field>
  );
}

export function StartRunData({
  projectId,
  selection,
  required,
  canUpload = true,
  onChange,
}: {
  projectId: string;
  selection: RunDataSelection;
  required: boolean;
  canUpload?: boolean;
  onChange: (value: RunDataSelection) => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const datasetInputRef = useRef<HTMLInputElement>(null);
  const [uploadingDataset, setUploadingDataset] = useState(false);
  const datasetTypes = useDatasetFileTypes(projectId);
  const primary = selection.primary;
  const versions = useInfiniteDatasetVersions(projectId, primary?.dataset_id ?? "");
  const versionItems = primary ? [primary, ...versions.versions.filter((version) => version.id !== primary.id)] : [];

  const handleDatasetUpload = async (file: File | undefined) => {
    if (!file || !canUpload || uploadingDataset || !datasetTypes.ready) return;
    const reason = datasetFileRejection(file, datasetTypes.types);
    if (reason) {
      toast.error(reason, { description: file.name });
      return;
    }
    setUploadingDataset(true);
    try {
      const { data: created } = await fetchDatasets.create(projectId, {
        name: datasetNameFor(file.name),
        file,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.datasets(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
      ]);
      const approved = datasetApproval(created).status === "approved";
      if (approved && created.latest_version) {
        onChange({
          ...selection,
          primary: created.latest_version,
          primaryName: created.name,
          validation: undefined,
          validationName: undefined,
        });
        toast.success("Dataset uploaded & selected", { description: created.name });
      } else {
        toast.info("Dataset uploaded — awaiting approval", {
          description: `${created.name} must be approved in the project Datasets tab before it can be used in a run.`,
        });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to upload the dataset. Please try again.", {
        description: file.name,
      });
    } finally {
      setUploadingDataset(false);
    }
  };

  return (
    <FieldGroup className="gap-4">
      <Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FieldLabel htmlFor={`${id}-dataset`}>Dataset{required ? "" : " (optional)"}</FieldLabel>
          {canUpload && (
            <>
              <input
                ref={datasetInputRef}
                type="file"
                accept={datasetFileAccept(datasetTypes.types)}
                className="hidden"
                tabIndex={-1}
                aria-hidden="true"
                disabled={uploadingDataset || !datasetTypes.ready}
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = "";
                  void handleDatasetUpload(picked);
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={uploadingDataset || !datasetTypes.ready}
                onClick={() => datasetInputRef.current?.click()}
              >
                {uploadingDataset ? <Spinner aria-hidden /> : <Upload className="size-3" aria-hidden />}
                {uploadingDataset ? "Uploading…" : "Upload dataset"}
              </Button>
            </>
          )}
        </div>

        <DatasetPickerDropdown
          id={`${id}-dataset`}
          projectId={projectId}
          selectedVersion={primary}
          selectedName={selection.primaryName}
          placeholder="No dataset attached"
          emptyOptionLabel={required ? undefined : "No dataset attached"}
          disabled={uploadingDataset}
          required={required}
          onSelect={(dataset) =>
            onChange(
              dataset?.latest_version
                ? {
                    ...selection,
                    primary: dataset.latest_version,
                    primaryName: dataset.name,
                    validation: undefined,
                    validationName: undefined,
                  }
                : {},
            )
          }
        />

        <FieldDescription>
          {required
            ? "Choose an approved dataset to explore."
            : "Attach an approved dataset from this project to unlock supporting documents and empirical testing."}
        </FieldDescription>
      </Field>

      {primary && (
        <>
          <Field>
            <FieldLabel htmlFor={`${id}-version`}>Dataset version</FieldLabel>
            <Select
              value={primary.id}
              onValueChange={(nextId) => {
                const version = versionItems.find((item) => item.id === nextId);
                if (version) {
                  onChange({ ...selection, primary: version, validation: undefined, validationName: undefined });
                }
              }}
            >
              <SelectTrigger id={`${id}-version`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  {versionItems.map((version) => (
                    <SelectItem key={version.id} value={version.id}>
                      v{version.version_number} · {version.original_filename}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            {versions.hasNextPage && (
              <Button
                type="button"
                className="self-start"
                variant="link"
                size="sm"
                disabled={versions.isFetching}
                onClick={() => void versions.loadMore()}
              >
                Load more versions
              </Button>
            )}
          </Field>

          <DocumentPickerDropdown
            projectId={projectId}
            selection={selection}
            canUpload={canUpload}
            onChange={onChange}
          />
        </>
      )}
    </FieldGroup>
  );
}

export function StartRunDataDetails({
  projectId,
  selection,
  onChange,
}: {
  projectId: string;
  selection: RunDataSelection;
  onChange: (value: RunDataSelection) => void;
}) {
  const id = useId();
  const primary = selection.primary;
  if (primary?.storage !== "platform") return null;

  return (
    <FieldGroup className="gap-3">
      <Field>
        <FieldLabel htmlFor={`${id}-validation`}>Validation dataset (optional)</FieldLabel>
        <DatasetPickerDropdown
          id={`${id}-validation`}
          projectId={projectId}
          selectedVersion={selection.validation}
          selectedName={selection.validationName}
          placeholder="No validation dataset"
          emptyOptionLabel="No validation dataset"
          excludeDatasetId={primary.dataset_id}
          platformOnly
          onSelect={(dataset) =>
            onChange({
              ...selection,
              validation: dataset?.latest_version ?? undefined,
              validationName: dataset?.name ?? undefined,
            })
          }
        />
        <FieldDescription>
          Use the latest version of a different uploaded dataset to check replication.
        </FieldDescription>
      </Field>
    </FieldGroup>
  );
}
