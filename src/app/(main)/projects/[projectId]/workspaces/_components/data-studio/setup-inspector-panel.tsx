"use client";

import { useState } from "react";

import { cn } from "cn";
import { ChartNoAxesColumn, Check, Search, Table2, Target, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsLg } from "@/hooks/use-lg";

import { useDatasetVersionPreview } from "../../../_components/dataset-sheet-utils";
import type { LoadWorkspaceSelection } from "./add-data-dialog";
import { SetupColumnsStep } from "./setup-columns-step";
import { SetupContract } from "./setup-contract";
import { DatasetPreview } from "./setup-dataset-preview";
import type { SetupFlow } from "./setup-flow";
import { SetupLocksStep } from "./setup-locks-step";
import { dswTone } from "./studio-tone";
import { formatCount } from "./workspace-model";

export type SetupInspectorTab = "data" | "columns" | "exclusions" | "contract";

function ColumnQuickList({
  flow,
  names,
  canWrite,
  onPickOutcome,
}: {
  flow: SetupFlow;
  names: readonly string[];
  canWrite: boolean;
  onPickOutcome: (name: string) => void;
}) {
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const filtered = names.filter((name) => name.toLowerCase().includes(needle));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ChartNoAxesColumn aria-hidden className={`size-4 shrink-0 ${dswTone.analysisIcon}`} />
          <h3 className="font-semibold text-sm">Columns</h3>
        </div>
        <span className="text-muted-foreground text-xs tabular-nums">
          {names.length} {names.length === 1 ? "col" : "cols"}
        </span>
      </div>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground" />
        <Input
          aria-label="Search dataset columns"
          placeholder="Search columns…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="h-8 pl-8 text-xs"
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-card ring-1 ring-border">
        <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
          {filtered.map((name, index) => {
            const isOutcome = flow.intent === "predict" && flow.outcome === name;
            const isExcluded = flow.locks.includes(name);
            return (
              <li
                key={name}
                className={cn(
                  "flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-muted/35",
                  isOutcome && "bg-sky-500/8",
                )}
              >
                <span className="w-5 shrink-0 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-foreground" title={name}>
                  {name}
                </span>
                {isExcluded && (
                  <Badge variant="secondary" className={`h-5 px-1.5 text-[10px] ${dswTone.attention}`}>
                    Excluded
                  </Badge>
                )}
                {canWrite && (
                  <Button
                    type="button"
                    size="xs"
                    variant={isOutcome ? "secondary" : "ghost"}
                    onClick={() => onPickOutcome(name)}
                    className={cn("h-6 shrink-0 px-2 text-[11px]", isOutcome && dswTone.analysis)}
                  >
                    {isOutcome ? (
                      <>
                        <Check data-icon="inline-start" />
                        Target
                      </>
                    ) : (
                      <>
                        <Target data-icon="inline-start" className={dswTone.analysisIcon} />
                        Set target
                      </>
                    )}
                  </Button>
                )}
              </li>
            );
          })}
          {filtered.length === 0 && (
            <li className="py-6 text-center text-muted-foreground text-xs">No matching columns.</li>
          )}
        </ul>
        <div className="shrink-0 border-t bg-muted/25 px-3 py-2 text-[11px] text-muted-foreground">
          Field types and missingness appear after data checks run.
        </div>
      </div>
    </div>
  );
}

function InspectorBody({
  projectId,
  tab,
  onTabChange,
  onClose,
  flow,
  selection,
  sealedBy,
  canWrite,
  onPickOutcome,
}: {
  projectId: string;
  tab: SetupInspectorTab;
  onTabChange: (tab: SetupInspectorTab) => void;
  onClose: () => void;
  flow: SetupFlow;
  selection: LoadWorkspaceSelection | null;
  sealedBy: string | null;
  canWrite: boolean;
  onPickOutcome: (name: string) => void;
}) {
  const preview = useDatasetVersionPreview(
    projectId,
    selection?.datasetId ?? "",
    selection?.versionId ?? "",
    Boolean(selection),
  );
  const previewColumns =
    preview.data?.version_id === selection?.versionId && preview.data?.columns.length ? preview.data.columns : null;
  const columnNames =
    previewColumns ??
    selection?.columnNames ??
    flow.choice?.latest_version?.column_names ??
    flow.columns.map((column) => column.name);
  const columnCount = previewColumns?.length ?? selection?.columnCount ?? columnNames.length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-4">
        <Tabs value={tab} onValueChange={(value) => onTabChange(value as SetupInspectorTab)} className="min-w-0">
          <TabsList variant="line" aria-label="Workspace details" className="h-11 gap-2 p-0">
            <TabsTrigger value="data" disabled={!selection}>
              Data
            </TabsTrigger>
            <TabsTrigger value="columns" disabled={!selection}>
              Columns
            </TabsTrigger>
            <TabsTrigger value="exclusions" disabled={!selection}>
              Exclusions
              {flow.locks.length > 0 && (
                <Badge variant="secondary" className={`ml-1 h-4 px-1 text-[10px] ${dswTone.attention}`}>
                  {flow.locks.length}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="contract">Contract</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Close panel" onClick={onClose}>
          <X />
        </Button>
      </div>
      {tab === "data" && selection ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <div className="flex min-w-0 items-center gap-2">
              <Table2 aria-hidden className={`size-4 shrink-0 ${dswTone.dataIcon}`} />
              <h3 className="truncate font-semibold text-sm" title={selection.datasetName}>
                {selection.datasetName}
              </h3>
              <Badge variant="secondary" className={`h-5 px-1.5 font-mono text-[10.5px] ${dswTone.data}`}>
                v{selection.versionNumber}
              </Badge>
            </div>
            <p className="text-muted-foreground text-xs tabular-nums">
              {formatCount(selection.rowCount)} {selection.rowCount === 1 ? "row" : "rows"} · {formatCount(columnCount)}{" "}
              {columnCount === 1 ? "col" : "cols"}
            </p>
            {sealedBy && (
              <p className="w-full wrap-anywhere text-muted-foreground text-xs">Inherits the seal from {sealedBy}.</p>
            )}
          </div>
          {columnNames.length > 0 && (
            <fieldset className="flex max-h-16 flex-wrap gap-1.5 overflow-y-auto py-0.5" aria-label="Columns">
              {columnNames.map((name) => {
                const isTarget = flow.intent === "predict" && flow.outcome === name;
                return (
                  <button
                    key={name}
                    type="button"
                    disabled={!canWrite}
                    title={isTarget ? `${name} (selected target)` : `Click to set ${name} as prediction target`}
                    onClick={() => onPickOutcome(name)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] ring-1 transition-colors disabled:cursor-default",
                      isTarget
                        ? "bg-sky-500/12 text-sky-800 ring-sky-500/35 dark:text-sky-200"
                        : "bg-card text-foreground/85 ring-border hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    {isTarget && <Target className={`size-2.5 shrink-0 ${dswTone.analysisIcon}`} aria-hidden />}
                    <span>{name}</span>
                  </button>
                );
              })}
            </fieldset>
          )}
          <DatasetPreview
            projectId={projectId}
            selection={selection}
            sample={false}
            highlightColumn={flow.intent === "predict" ? flow.outcome : null}
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-4">
          {tab === "columns" &&
            selection &&
            (flow.checksComplete ? (
              <SetupColumnsStep flow={flow} checked slot={null} />
            ) : (
              <ColumnQuickList flow={flow} names={columnNames} canWrite={canWrite} onPickOutcome={onPickOutcome} />
            ))}
          {tab === "exclusions" && selection && <SetupLocksStep flow={flow} slot={null} columnNames={columnNames} />}
          {tab === "contract" && <SetupContract flow={flow} done={Boolean(flow.sealed)} embedded />}
        </div>
      )}
    </div>
  );
}

/** Progressive right-side detail panel modeled after Explore's detail panel. */
export function SetupInspectorPanel({
  projectId,
  tab,
  onTabChange,
  onClose,
  flow,
  selection,
  sealedBy,
  canWrite,
  onPickOutcome,
}: {
  projectId: string;
  tab: SetupInspectorTab | null;
  onTabChange: (tab: SetupInspectorTab) => void;
  onClose: () => void;
  flow: SetupFlow;
  selection: LoadWorkspaceSelection | null;
  sealedBy: string | null;
  canWrite: boolean;
  onPickOutcome: (name: string) => void;
}) {
  const isLg = useIsLg();
  if (!tab) return null;

  if (isLg) {
    return (
      <aside
        aria-label="Dataset and workspace details"
        className="flex min-h-0 w-[min(48%,620px)] shrink-0 flex-col border-l bg-background"
      >
        <InspectorBody
          projectId={projectId}
          tab={tab}
          onTabChange={onTabChange}
          onClose={onClose}
          flow={flow}
          selection={selection}
          sealedBy={sealedBy}
          canWrite={canWrite}
          onPickOutcome={onPickOutcome}
        />
      </aside>
    );
  }

  return (
    <Dialog open={Boolean(tab)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
        aria-describedby={undefined}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Setup details</DialogTitle>
        </DialogHeader>
        <InspectorBody
          projectId={projectId}
          tab={tab}
          onTabChange={onTabChange}
          onClose={onClose}
          flow={flow}
          selection={selection}
          sealedBy={sealedBy}
          canWrite={canWrite}
          onPickOutcome={onPickOutcome}
        />
      </DialogContent>
    </Dialog>
  );
}
