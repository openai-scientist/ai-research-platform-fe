"use client";

import { type ReactNode, useState } from "react";

import Link from "next/link";

import { ArrowRight, Columns3 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useWorkspaceSchemaQuery } from "@/hooks/use-data-studio";
import { useDatasetVersionsQuery } from "@/hooks/use-datasets-query";
import { type DatasetItem, type DatasetVersionItem, datasetApproval } from "@/lib/api/services/fetch-datasets";

import { useDatasetVersionPreview } from "../../../_components/dataset-sheet-utils";
import type { LoadWorkspaceSelection } from "./add-data-dialog";
import { datasetDetailHref } from "./data-studio-errors";

export interface DatasetSheetProps {
  projectId: string;
  workspaceId: string;
  canWrite: boolean;
  busy: boolean;
  onStart: (selection: LoadWorkspaceSelection) => void;
  /** Runs of this workspace that used a version. */
  renderRuns?: (versionId: string) => ReactNode;
}

/** Why a dataset version cannot start a run, or null when it can. */
export function unavailable(item: DatasetItem, version?: DatasetVersionItem | null) {
  if (!version) return "No version";
  if (version.storage === "local") return "Local only";
  if (version.layout === "package") return "Package";
  const approval = datasetApproval(item).status;
  if (approval === "pending") return "Pending approval";
  if (approval === "rejected") return "Rejected";
  return null;
}

export function selectionOf(
  item: DatasetItem,
  version: DatasetVersionItem,
  columnCount: number,
): LoadWorkspaceSelection {
  return {
    datasetId: item.id,
    datasetName: item.name,
    versionId: version.id,
    versionNumber: version.version_number,
    rowCount: version.row_count,
    columnCount,
    sourceType: version.source_type,
    outcome: null,
  };
}

function DatasetDetails({
  item,
  props,
  close,
  initialVersionId,
}: {
  item: DatasetItem;
  props: DatasetSheetProps;
  close: () => void;
  initialVersionId?: string | null;
}) {
  const { projectId, workspaceId, canWrite, busy, onStart, renderRuns } = props;
  const [offset, setOffset] = useState(0);
  const versions = useDatasetVersionsQuery(projectId, item.id, { limit: 50, offset });
  const [picked, setPicked] = useState<DatasetVersionItem | null>(null);
  const choices = new Map<string, DatasetVersionItem>();
  if (item.latest_version) choices.set(item.latest_version.id, item.latest_version);
  if (picked) choices.set(picked.id, picked);
  for (const v of versions.data?.data ?? []) choices.set(v.id, v);
  const version = picked ?? (initialVersionId ? choices.get(initialVersionId) : undefined) ?? item.latest_version;
  const reason = unavailable(item, version);
  const enabled = Boolean(version && !reason);
  const schema = useWorkspaceSchemaQuery(projectId, workspaceId, version?.id ?? null, enabled);
  const preview = useDatasetVersionPreview(projectId, item.id, version?.id, enabled);
  const fields = preview.data?.columns ?? version?.column_names ?? [];
  const types = new Map(schema.data?.columns.map((column) => [column.name, column.type]));
  return (
    <SheetContent side="right" className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
      <SheetHeader className="border-b p-5 pr-12">
        <SheetTitle className="break-all">{item.name}</SheetTitle>
        <SheetDescription>
          {item.description ? item.description : "Review the input version before starting a run."}
        </SheetDescription>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={version?.id ?? ""}
            onValueChange={(id) => setPicked(choices.get(id) ?? null)}
            disabled={!choices.size}
          >
            <SelectTrigger aria-label="Dataset version">
              <SelectValue placeholder="No version" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {Array.from(choices.values()).map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    v{v.version_number} · {new Date(v.created_at).toLocaleDateString()}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          {version && (
            <span className="text-muted-foreground text-xs">
              {version.row_count.toLocaleString()} rows · {fields.length} columns
            </span>
          )}
          {versions.isError && (
            <Button variant="outline" size="xs" onClick={() => void versions.refetch()}>
              Retry versions
            </Button>
          )}
          {offset > 0 && (
            <Button variant="ghost" size="xs" onClick={() => setOffset(offset - 50)}>
              Newer versions
            </Button>
          )}
          {(versions.data?.meta.pagination?.total ?? 0) > offset + 50 && (
            <Button variant="ghost" size="xs" onClick={() => setOffset(offset + 50)}>
              Older versions
            </Button>
          )}
        </div>
        {reason ? (
          <p className="text-muted-foreground">{reason} · Open dataset details to manage this source.</p>
        ) : (
          <section className="flex min-w-0 flex-col gap-3">
            <h3 className="font-medium">
              Preview{" "}
              <span className="font-normal text-muted-foreground text-xs">
                {preview.data?.masking_applied && "· Personal values masked"}
              </span>
            </h3>
            {preview.loading ? (
              <Skeleton className="h-32" />
            ) : preview.error || !preview.data?.rows.length ? (
              <p className="text-muted-foreground text-xs">No preview available for this version.</p>
            ) : (
              <div className="min-w-0 rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {fields.map((field) => (
                        <TableHead key={field}>{field}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.data.rows.slice(0, 5).map((row, i) => (
                      <TableRow key={i}>
                        {fields.map((field, j) => (
                          <TableCell className="max-w-48 truncate" key={field}>
                            {row[j] ?? "—"}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        )}
        {fields.length > 0 && (
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-medium">
              <Columns3 className="size-4" />
              Schema
            </h3>
            {enabled && schema.isError && (
              <Button size="xs" variant="outline" onClick={() => void schema.refetch()}>
                Retry column types
              </Button>
            )}
            <ul className="max-h-56 divide-y overflow-y-auto">
              {fields.map((field) => (
                <li key={field} className="flex justify-between gap-3 py-2 text-xs">
                  <span className="break-all font-mono">{field}</span>
                  <span className="text-muted-foreground">
                    {types.get(field) ?? (schema.isFetching ? "Loading…" : "—")}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {version && renderRuns && (
          <section>
            <h3 className="mb-2 font-medium">Workspace runs using v{version.version_number}</h3>
            {renderRuns(version.id)}
          </section>
        )}
      </div>
      <SheetFooter className="flex-row flex-wrap justify-between border-t">
        <Button asChild variant="outline">
          <Link href={datasetDetailHref(projectId, item.id)}>Dataset details</Link>
        </Button>
        {canWrite && (
          <Button
            disabled={!enabled || busy}
            onClick={() => {
              if (!version || reason || busy) return;
              close();
              onStart(selectionOf(item, version, fields.length));
            }}
          >
            Start new run <ArrowRight data-icon="inline-end" />
          </Button>
        )}
      </SheetFooter>
    </SheetContent>
  );
}

/** Preview rows, schema and versions of one dataset, with the option to start a run from the chosen version. */
export function DatasetSheet({
  item,
  props,
  onClose,
  initialVersionId,
}: {
  item: DatasetItem | null;
  props: DatasetSheetProps;
  onClose: () => void;
  initialVersionId?: string | null;
}) {
  return (
    <Sheet
      open={!!item}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {item && (
        <DatasetDetails key={item.id} item={item} props={props} close={onClose} initialVersionId={initialVersionId} />
      )}
    </Sheet>
  );
}
