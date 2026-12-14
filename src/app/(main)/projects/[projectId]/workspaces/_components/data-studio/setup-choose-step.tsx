"use client";

import { useState } from "react";

import { Database, Plug, Search, Sparkles, Upload } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { type DatasetItem, datasetApproval } from "@/lib/api/services/fetch-datasets";

import type { AddDataTab, LoadWorkspaceSelection } from "./add-data-dialog";
import { formatCount } from "./workspace-model";

/** Why a dataset cannot be studied, or null when it can. */
export function whyUnavailable(item: DatasetItem): string | null {
  const version = item.latest_version;
  if (!version) return "No version yet";
  if (version.storage === "local") return "Local only";
  if (version.layout === "package") return "Data package";
  const approval = datasetApproval(item).status;
  if (approval === "pending") return "Pending approval";
  if (approval === "rejected") return "Rejected";
  return null;
}

export function selectionOf(item: DatasetItem): LoadWorkspaceSelection | null {
  const version = item.latest_version;
  if (!version) return null;
  return {
    datasetId: item.id,
    datasetName: item.name,
    versionId: version.id,
    versionNumber: version.version_number,
    outcome: null,
    rowCount: version.row_count,
    columnCount: version.column_names.length,
    sourceType: version.source_type,
  };
}

const OTHER: readonly { key: AddDataTab | "steward"; title: string; hint: string; icon: typeof Upload }[] = [
  { key: "upload", title: "Upload a file", hint: "CSV, Excel or Parquet", icon: Upload },
  { key: "connection", title: "Connect a source", hint: "Sheets, PostgreSQL, BigQuery", icon: Plug },
  { key: "steward", title: "Ask Steward", hint: "Find a public dataset for you", icon: Sparkles },
];

/** Step 1: pick the dataset from the project library right here, or bring new data in another way. */
export function SetupChooseStep({
  projectId,
  canWrite,
  selectedId,
  onSelect,
  onOther,
}: {
  projectId: string;
  canWrite: boolean;
  selectedId: string | null;
  onSelect: (item: DatasetItem) => void;
  onOther: (key: AddDataTab | "steward") => void;
}) {
  const [search, setSearch] = useState("");
  const query = useDatasetsQuery(projectId, { limit: 100 }, { silentErrorCodes: ["FORBIDDEN"] });
  const needle = search.trim().toLowerCase();
  const items = (query.data?.data ?? []).filter((item) => item.name.toLowerCase().includes(needle));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <section aria-label="Project datasets" className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 font-medium">
            <Database aria-hidden className="size-4 text-muted-foreground" />
            Project datasets
          </h3>
          <div className="relative w-full max-w-60">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search datasets"
              placeholder="Search datasets"
              className="pl-8"
            />
          </div>
        </div>
        {query.isPending ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-16 rounded-lg" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>{needle ? "No dataset matches" : "No datasets in this project yet"}</EmptyTitle>
              <EmptyDescription>Upload a file or connect a source to add your first dataset.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <RadioGroup
            aria-label="Dataset"
            value={selectedId ?? ""}
            onValueChange={(id) => {
              const item = items.find((entry) => entry.id === id);
              if (item) onSelect(item);
            }}
            disabled={!canWrite}
            className="max-h-[26rem] gap-2 overflow-y-auto pr-1"
          >
            {items.map((item) => {
              const blocked = whyUnavailable(item);
              const version = item.latest_version;
              return (
                <Label
                  key={item.id}
                  htmlFor={`setup-ds-${item.id}`}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-foreground has-[[data-state=checked]]:bg-accent/40 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60"
                >
                  <RadioGroupItem
                    id={`setup-ds-${item.id}`}
                    value={item.id}
                    disabled={blocked !== null}
                    className="mt-0.5"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium text-sm">{item.name}</span>
                      {version && <Badge variant="outline">v{version.version_number}</Badge>}
                      {blocked && <Badge variant="secondary">{blocked}</Badge>}
                    </span>
                    <span className="font-normal text-muted-foreground text-xs tabular-nums">
                      {version
                        ? `${formatCount(version.row_count)} rows · ${version.column_names.length} columns · ${version.original_filename}`
                        : "Upload a version first"}
                    </span>
                  </span>
                </Label>
              );
            })}
          </RadioGroup>
        )}
      </section>
      <aside aria-label="Other ways to add data" className="flex flex-col gap-2">
        <h3 className="font-medium text-sm">Other ways to add data</h3>
        {OTHER.map((source) => (
          <Button
            key={source.key}
            type="button"
            variant="outline"
            disabled={!canWrite}
            onClick={() => onOther(source.key)}
            className="h-auto justify-start gap-3 whitespace-normal p-3 text-left"
          >
            <source.icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="flex flex-col">
              <span className="font-medium">{source.title}</span>
              <span className="font-normal text-muted-foreground text-xs">{source.hint}</span>
            </span>
          </Button>
        ))}
      </aside>
    </div>
  );
}
