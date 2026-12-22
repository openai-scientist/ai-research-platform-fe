"use client";

import { useState } from "react";

import Link from "next/link";

import { Check, ChevronRight, Database, Lock, Plug, Search, Table2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { type DatasetItem, datasetApproval } from "@/lib/api/services/fetch-datasets";
import { versionColumnCount } from "@/lib/dataset-version-size";

import type { AddDataTab, LoadWorkspaceSelection } from "./add-data-dialog";
import { datasetDetailHref } from "./data-studio-errors";
import { DatasetPreview } from "./setup-dataset-preview";
import type { SetupFlow } from "./setup-flow";
import { SetupFooter } from "./setup-footer";
import { dswTone } from "./studio-tone";
import { useSetupHeading } from "./use-setup-heading";
import { formatCount, type WorkspaceSummary } from "./workspace-model";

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
    columnNames: version.column_names,
    sourceType: version.source_type,
  };
}

type Filter = "all" | "open" | "sealed";

const normalize = (text: string) => text.toLowerCase().replace(/_/g, " ");

function FieldMatch({ name, query }: { name: string; query: string }) {
  const start = normalize(name).indexOf(query);
  if (!query || start < 0) return <>{name}</>;
  return (
    <>
      {name.slice(0, start)}
      <mark className={`rounded-sm underline ${dswTone.data}`}>{name.slice(start, start + query.length)}</mark>
      {name.slice(start + query.length)}
    </>
  );
}

function DatasetOption({
  projectId,
  item,
  sealedBy,
  usedBy,
  query,
  canWrite,
  active,
  onPick,
}: {
  projectId: string;
  active: boolean;
  onPick: () => void;
  item: DatasetItem;
  sealedBy: string | null;
  usedBy: number;
  query: string;
  canWrite: boolean;
}) {
  const version = item.latest_version;
  const blocked = whyUnavailable(item);
  const match = query && version?.column_names.find((name) => normalize(name).includes(query));
  return (
    <div className="flex min-w-0 flex-wrap items-center">
      <Button
        type="button"
        variant="ghost"
        aria-pressed={active}
        disabled={Boolean(blocked) || !canWrite}
        onClick={onPick}
        className="h-auto min-w-0 flex-1 justify-start gap-3 rounded-none px-2 py-3 text-left aria-pressed:bg-teal-500/10"
      >
        <Table2 aria-hidden className={dswTone.dataIcon} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate" title={item.name}>
              <FieldMatch name={item.name} query={query} />
            </span>
            {version && <span className={`text-xs ${dswTone.dataIcon}`}>v{version.version_number}</span>}
            {sealedBy && <Lock aria-label="Sealed" className={dswTone.completeIcon} />}
          </span>
          {version && (
            <span className="whitespace-normal font-normal text-muted-foreground text-xs tabular-nums">
              {formatCount(version.row_count)} rows · {versionColumnCount(version)} columns
              {usedBy > 0 && ` · Used in ${usedBy} workspace${usedBy === 1 ? "" : "s"}`}
            </span>
          )}
          {match && (
            <span className="truncate text-xs">
              Column: <FieldMatch name={match} query={query} />
            </span>
          )}
          {blocked && <span className={dswTone.attentionIcon}>{blocked}</span>}
        </span>
        {version && !match && (
          <span className="hidden w-2/5 truncate font-mono font-normal text-muted-foreground text-xs @2xl/list:block">
            {version.column_names.slice(0, 3).join(" · ")}
            {version.column_names.length > 3 && ` +${version.column_names.length - 3}`}
          </span>
        )}
        {active ? (
          <Check aria-hidden className={dswTone.dataIcon} />
        ) : (
          !blocked && <ChevronRight aria-hidden className="text-muted-foreground" />
        )}
      </Button>
      {blocked === "Local only" && canWrite && (
        <Button asChild variant="outline" size="sm">
          <Link href={datasetDetailHref(projectId, item.id)}>Upload again</Link>
        </Button>
      )}
    </div>
  );
}

const ACTIONS: readonly { key: AddDataTab; title: string; icon: typeof Upload }[] = [
  { key: "upload", title: "Upload a file", icon: Upload },
  { key: "connection", title: "Connect a source", icon: Plug },
];

/** Step 1: the project's datasets as choices. One is picked; it becomes the workspace's dataset. */
export function SetupDatasetStep({
  projectId,
  canWrite,
  flow,
  others,
  onOther,
  demoItems,
  slot,
}: {
  projectId: string;
  canWrite: boolean;
  flow: SetupFlow;
  others: readonly WorkspaceSummary[];
  onOther: (key: AddDataTab) => void;
  demoItems?: DatasetItem[];
  slot: HTMLDivElement | null;
}) {
  const heading = useSetupHeading();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const query = useDatasetsQuery(demoItems ? "" : projectId, { limit: 100 }, { silentErrorCodes: ["FORBIDDEN"] });
  const all = demoItems ?? query.data?.data ?? [];
  const sealedBy = (item: DatasetItem) =>
    others.find((o) => o.sealed && o.versionId !== null && o.versionId === item.latest_version?.id)?.name ?? null;
  const usedBy = (item: DatasetItem) =>
    others.filter((o) => o.versionId !== null && o.versionId === item.latest_version?.id).length;
  const needle = normalize(search.trim());
  const items = all.filter(
    (item) =>
      (normalize(item.name).includes(needle) ||
        (item.latest_version?.column_names ?? []).some((name) => normalize(name).includes(needle))) &&
      (filter === "all" || (filter === "sealed") === (sealedBy(item) !== null)),
  );
  const picked = flow.picked;
  const selected = picked && all.find((item) => item.latest_version?.id === picked.versionId);
  const preview = selected && whyUnavailable(selected) ? null : picked;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 ref={heading} tabIndex={-1} className="font-heading font-semibold text-xl tracking-tight outline-none">
          Choose a dataset
        </h2>
        {!demoItems && (
          <div className="flex flex-wrap gap-2">
            {ACTIONS.map((action) => (
              <Button
                key={action.key}
                size="sm"
                variant="outline"
                disabled={!canWrite}
                onClick={() => onOther(action.key)}
              >
                <action.icon data-icon="inline-start" className={dswTone.dataIcon} />
                {action.title}
              </Button>
            ))}
          </div>
        )}
      </div>
      <div className={preview ? "grid min-w-0 gap-5 @3xl:grid-cols-[minmax(16rem,32%)_minmax(0,1fr)]" : "min-w-0"}>
        <div className="@container/list flex min-w-0 flex-col gap-3">
          {!demoItems && query.isPending ? (
            [0, 1, 2].map((key) => <Skeleton key={key} className="h-14" />)
          ) : all.length === 0 ? (
            <Empty className="border-0">
              <EmptyHeader>
                <Database aria-hidden className={`size-8 ${dswTone.dataIcon}`} />
                <EmptyTitle>No datasets in this project yet</EmptyTitle>
                <EmptyDescription>Upload a file or connect a data source to get started.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative w-full @xl/list:w-80">
                  <Search aria-hidden className="absolute top-2 left-2.5 size-4 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    aria-label="Search datasets or columns"
                    placeholder="Search datasets or columns"
                    className="pl-8"
                  />
                </div>
                {(filter !== "all" || all.some((item) => sealedBy(item))) && (
                  <ToggleGroup
                    type="single"
                    size="sm"
                    aria-label="Filter datasets"
                    value={filter}
                    onValueChange={(value) => value && setFilter(value as Filter)}
                  >
                    <ToggleGroupItem value="all">All</ToggleGroupItem>
                    <ToggleGroupItem value="open">Not sealed</ToggleGroupItem>
                    <ToggleGroupItem value="sealed">Sealed</ToggleGroupItem>
                  </ToggleGroup>
                )}
              </div>
              {items.length ? (
                <div
                  className={
                    preview ? "max-h-52 divide-y overflow-y-auto border-y @3xl:max-h-[52dvh]" : "divide-y border-y"
                  }
                >
                  {items.map((item) => (
                    <DatasetOption
                      key={item.id}
                      projectId={projectId}
                      item={item}
                      active={selected?.id === item.id}
                      sealedBy={sealedBy(item)}
                      usedBy={usedBy(item)}
                      onPick={() => {
                        const selection = selectionOf(item);
                        if (!selection || !canWrite || whyUnavailable(item)) return;
                        if (selection.versionId !== picked?.versionId) flow.selectDataset(selection, item);
                      }}
                      query={needle}
                      canWrite={canWrite}
                    />
                  ))}
                </div>
              ) : (
                <Empty className="border-0">
                  <EmptyHeader>
                    <EmptyTitle>No matching datasets</EmptyTitle>
                  </EmptyHeader>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSearch("");
                      setFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                </Empty>
              )}
            </>
          )}
        </div>
        {preview && (
          <section className="flex min-w-0 flex-col gap-3 @3xl:border-l @3xl:pl-5">
            <div aria-live="polite">
              <h3 className="wrap-anywhere font-medium">{preview.datasetName}</h3>
              <p className="text-muted-foreground text-sm">
                v{preview.versionNumber} · {formatCount(preview.rowCount)} rows · {formatCount(preview.columnCount)}{" "}
                columns
              </p>
              {selected && sealedBy(selected) && (
                <p className="mt-1 wrap-anywhere text-muted-foreground text-xs">
                  Inherits the seal from {sealedBy(selected)}.
                </p>
              )}
            </div>
            <DatasetPreview projectId={projectId} selection={preview} sample={Boolean(demoItems)} />
          </section>
        )}
      </div>
      {preview && (
        <SetupFooter
          slot={slot}
          status={`Selected: ${preview.datasetName}`}
          primary={{ label: "Continue to goal", disabled: !canWrite, onClick: () => flow.setStep(1) }}
        />
      )}
    </div>
  );
}
