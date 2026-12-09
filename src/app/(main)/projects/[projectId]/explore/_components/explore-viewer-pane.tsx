"use client";

import type { ReactNode } from "react";

import Link from "next/link";

import { cn } from "cn";
import { AlertTriangle, ArrowUpRight, BarChart3, CalendarDays, Lock, Sparkles, Table2, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import type { ExploreSource, ExploreStep } from "@/lib/api/services/fetch-explore";

import { MAX_PREVIEW_ROWS, useDatasetVersionPreview } from "../../_components/dataset-sheet-utils";
import {
  datasetDetailHref,
  type StudioErrorAction,
  type StudioInlineError,
} from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import {
  formatSourceUnreadableReason,
  formatTableDimensionsLine,
  getSourceSealInfo,
  inferPreviewColumnMark,
  type ThreadChainItem,
} from "./explore-model";
import { StepResult } from "./step-result";
import type { ColumnMark } from "./thread-tree";

export type ViewerTabItem = { kind: "step"; id: string; threadId: string } | { kind: "table"; id: string };

const CARD = "rounded-xl bg-card shadow-2xs ring-1 ring-foreground/10";
const REDACTED = "[REDACTED]";
const MASKED_LABEL = "Hidden to protect personal data";
const numberFormat = new Intl.NumberFormat("en-US");

function PreviewMark({ mark }: { mark: ColumnMark }) {
  if (mark === "date") {
    return <CalendarDays className="size-3 shrink-0 text-muted-foreground" aria-label="date" />;
  }
  return <span className="shrink-0 font-mono font-normal text-[10px] text-muted-foreground">{mark}</span>;
}

function MaskedCell() {
  return (
    <span
      title={MASKED_LABEL}
      className="inline-flex select-none items-center rounded bg-muted px-2 py-0.5 text-[10px] text-muted-foreground tracking-[0.2em]"
    >
      <span aria-hidden="true">••••••</span>
      <span className="sr-only">{MASKED_LABEL}</span>
    </span>
  );
}

/**
 * Full-height source table viewer shown in the right pane when the user clicks
 * a loaded table in the left WORKSPACE tree:
 * - Unsealed versions: columns with inferred type marks + up to 40 masked preview rows (`reveal = false`)
 * - Sealed versions: columns only + seal explanation (never reads rows)
 */
function SourceTableViewer({
  projectId,
  source,
  columns,
  tabs,
}: {
  projectId: string;
  source: ExploreSource;
  columns: readonly string[];
  tabs: ReactNode;
}) {
  const isSealed = source.sealed_in.length > 0;
  const sealInfo = getSourceSealInfo(source);
  const dimsLine = formatTableDimensionsLine(source);
  const showUploadLink =
    !source.readable && (source.reason === "DATASET_FILE_MISSING" || source.reason === "PARENT_UNREADABLE");

  const preview = useDatasetVersionPreview(
    projectId,
    source.dataset_id,
    source.version_id,
    source.readable && !isSealed,
  );

  const previewColumns = preview.data?.columns ?? [];
  const previewRows = (preview.data?.rows ?? []).slice(0, MAX_PREVIEW_ROWS);
  const marks = previewColumns.map((_col, index) => inferPreviewColumnMark(previewRows, index));

  let body: ReactNode;
  if (!source.readable) {
    body = (
      <div className={`flex flex-col gap-2 p-4 text-xs ${CARD}`}>
        <div className="flex items-center gap-2 font-medium text-destructive">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>This version cannot be read</span>
        </div>
        <p className="text-muted-foreground">{formatSourceUnreadableReason(source.reason)}</p>
        {showUploadLink && (
          <Button asChild size="xs" variant="outline" className="w-fit">
            <Link href={datasetDetailHref(projectId, source.dataset_id)}>
              Upload again
              <ArrowUpRight data-icon="inline-end" />
            </Link>
          </Button>
        )}
      </div>
    );
  } else if (isSealed) {
    body = (
      <div className={`flex flex-col gap-3 p-4 ${CARD}`}>
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
            <Lock className="size-3.5" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-foreground text-xs">
              {sealInfo.kind === "sealed_one" ? sealInfo.badge : "Sealed dataset"}
            </span>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {sealInfo.kind !== "unsealed" ? sealInfo.explanation : "Raw rows are hidden for sealed datasets."}
            </p>
          </div>
        </div>
        {columns.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <span className="font-medium text-[11px] text-muted-foreground">Columns ({columns.length})</span>
            <div className="flex flex-wrap gap-1.5">
              {columns.map((col) => (
                <span
                  key={col}
                  className="rounded-md bg-muted/60 px-2 py-0.5 font-mono text-foreground text-xs ring-1 ring-border"
                >
                  {col}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">
            {source.columns > 0
              ? `${numberFormat.format(source.columns)} columns (names unavailable)`
              : "No column metadata available."}
          </p>
        )}
      </div>
    );
  } else if (preview.loading) {
    body = (
      <div role="status" aria-label="Loading table preview" className={`flex flex-col gap-2 p-4 ${CARD}`}>
        <Skeleton className="h-6 w-full rounded" />
        <Skeleton className="h-6 w-full rounded" />
        <Skeleton className="h-6 w-5/6 rounded" />
        <Skeleton className="h-6 w-2/3 rounded" />
      </div>
    );
  } else if (previewColumns.length > 0) {
    body = (
      <div className={`flex w-fit max-w-full flex-col overflow-hidden ${CARD}`}>
        <div className="max-h-[30rem] min-w-0 overflow-auto">
          <table className="w-auto min-w-full border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10 bg-card">
              <tr>
                <th className="h-9 w-10 border-b px-3 text-center font-normal text-muted-foreground text-xs">#</th>
                {previewColumns.map((col, idx) => {
                  const mark = marks[idx];
                  const right = mark === "#" || mark === "1.2";
                  return (
                    <th
                      key={col}
                      scope="col"
                      className={cn(
                        "h-9 whitespace-nowrap border-b px-3 font-medium text-foreground text-xs",
                        right ? "text-right" : "text-left",
                      )}
                    >
                      <span className={cn("inline-flex items-center gap-1.5", right && "flex-row-reverse")}>
                        <PreviewMark mark={mark} />
                        {col}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rowIndex) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: masked preview rows have no stable key
                <tr key={rowIndex} className="hover:bg-muted/50">
                  <td className="h-8 border-b px-3 text-center text-muted-foreground text-xs tabular-nums">
                    {rowIndex + 1}
                  </td>
                  {previewColumns.map((col, colIndex) => {
                    const cell = row[colIndex] ?? "";
                    const right = marks[colIndex] === "#" || marks[colIndex] === "1.2";
                    return (
                      <td
                        key={col}
                        className={cn(
                          "h-8 max-w-60 truncate whitespace-nowrap border-b px-3 text-xs",
                          right ? "text-right font-mono tabular-nums" : "text-left",
                        )}
                        title={cell === REDACTED ? MASKED_LABEL : cell}
                      >
                        {cell === REDACTED ? <MaskedCell /> : cell}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
          Showing {numberFormat.format(previewRows.length)}
          {typeof source.rows === "number" ? ` of ${numberFormat.format(source.rows)}` : ""} rows
          {preview.data?.masking_applied ? " · personal values masked" : ""}
        </div>
      </div>
    );
  } else {
    body = (
      <div className={`flex flex-col gap-2 p-4 text-xs ${CARD}`}>
        <span className="font-medium text-foreground">Columns</span>
        {columns.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {columns.map((col) => (
              <span key={col} className="rounded bg-muted px-2 py-0.5 font-mono text-foreground text-xs">
                {col}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground">Preview is unavailable for this dataset version.</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b bg-background px-2">
        <div className="min-w-0 flex-1">{tabs}</div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto" role="tabpanel">
        <div className="mx-auto flex w-full min-w-0 max-w-[960px] flex-col gap-4 px-4 py-6 sm:px-6">
          <div className={`flex flex-col gap-1 px-4 py-3 ${CARD}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Table2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <b className="font-semibold text-foreground text-sm">{source.dataset_name}</b>
              <span className="rounded bg-muted px-1.5 py-px font-mono text-[11px] text-muted-foreground">
                {source.version_label}
              </span>
              {source.readable && sealInfo.kind === "sealed_one" && (
                <Badge variant="secondary" className="h-5 gap-1 px-1.5 font-normal text-[10.5px]">
                  <Lock className="size-3" aria-hidden="true" />
                  {sealInfo.badge}
                </Badge>
              )}
            </div>
            {dimsLine && <span className="text-muted-foreground text-xs tabular-nums">{dimsLine}</span>}
          </div>

          {body}
        </div>
      </div>
    </div>
  );
}

/**
 * Data Formulator-style RIGHT viewer pane (~half width on desktop, Sheet on mobile):
 * - Closable tabs across opened result steps (chart + encoding shelf + Code/PNG/CSV + table + explanation)
 *   and opened workspace source tables (masked preview / sealed columns-only).
 * - Calm empty viewer with column-aware starter questions when no tab is open yet.
 */
export function ExploreViewerPane({
  projectId,
  tabs,
  activeTab,
  stepsById,
  chainById,
  sourcesByVersion,
  columnsByVersion,
  schemaColumns,
  starterQuestions,
  sourcesError,
  canAsk,
  askDisabled,
  onSelectTab,
  onCloseTab,
  onErrorAction,
  onAskQuestion,
}: {
  projectId: string;
  tabs: readonly ViewerTabItem[];
  activeTab: ViewerTabItem | null;
  stepsById: ReadonlyMap<string, ExploreStep>;
  chainById: ReadonlyMap<string, ThreadChainItem>;
  sourcesByVersion: ReadonlyMap<string, ExploreSource>;
  columnsByVersion: ReadonlyMap<string, readonly string[]>;
  schemaColumns: readonly SchemaColumn[];
  starterQuestions: readonly string[];
  sourcesError: StudioInlineError | null;
  canAsk: boolean;
  askDisabled: boolean;
  onSelectTab: (tab: ViewerTabItem) => void;
  onCloseTab: (tab: ViewerTabItem) => void;
  onErrorAction: (action: StudioErrorAction) => void;
  onAskQuestion: (question: string, parentStepId: string | null) => void;
}) {
  const tabBar = (
    <div role="tablist" aria-label="Open viewer tabs" className="flex min-w-0 items-center gap-1 overflow-x-auto">
      {tabs.map((tab) => {
        const isActive = activeTab?.kind === tab.kind && activeTab.id === tab.id;
        let label = "Tab";
        if (tab.kind === "step") {
          label = chainById.get(tab.id)?.title ?? "Result";
        } else {
          label = sourcesByVersion.get(tab.id)?.dataset_name ?? "Table";
        }

        return (
          <div
            key={`${tab.kind}:${tab.id}`}
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-1 rounded-md pr-1 pl-2 text-xs transition-colors",
              isActive
                ? "bg-muted font-medium text-foreground"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelectTab(tab)}
              className="inline-flex max-w-44 cursor-pointer items-center gap-1.5 truncate whitespace-nowrap text-left outline-none focus-visible:underline"
            >
              {tab.kind === "table" ? (
                <Table2 className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              ) : (
                <BarChart3 className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span className="truncate">{label}</span>
            </button>
            <button
              type="button"
              aria-label={`Close ${label}`}
              onClick={() => onCloseTab(tab)}
              className="inline-flex size-4.5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );

  if (activeTab?.kind === "step") {
    const step = stepsById.get(activeTab.id);
    const chainItem = chainById.get(activeTab.id);
    if (step && chainItem) {
      return (
        <StepResult
          key={step.id}
          step={step}
          stepNumber={chainItem.number}
          parentNumber={chainItem.parentNumber}
          tabs={tabBar}
          schemaColumns={schemaColumns}
          canWrite={canAsk}
          askDisabled={askDisabled}
          onAskSuggestion={(suggestion) => onAskQuestion(suggestion, step.id)}
        />
      );
    }
  }

  if (activeTab?.kind === "table") {
    const source = sourcesByVersion.get(activeTab.id);
    if (source) {
      return (
        <SourceTableViewer
          key={source.version_id}
          projectId={projectId}
          source={source}
          columns={columnsByVersion.get(source.version_id) ?? []}
          tabs={tabBar}
        />
      );
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/20">
      {tabs.length > 0 && <div className="flex h-10 shrink-0 items-center border-b bg-background px-2">{tabBar}</div>}

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10">
        <div className="mx-auto flex w-full max-w-md flex-col gap-5">
          {sourcesError && <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />}

          <div className="flex flex-col gap-1.5">
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 font-medium text-[11px] text-muted-foreground">
              <Sparkles className="size-3" aria-hidden="true" />
              Ready to explore
            </span>
            <h2 className="font-semibold text-base text-foreground tracking-tight">
              Select a table or chart to inspect
            </h2>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Click any dataset in Workspace or any chart thumbnail on the left to open it here. Answers stay outside
              every workflow; sealed versions read only their exploration rows.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <span className="font-medium text-muted-foreground text-xs">Starter questions</span>
            <div className="flex flex-col gap-1.5">
              {starterQuestions.map((question) => (
                <Button
                  key={question}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canAsk || askDisabled}
                  onClick={() => onAskQuestion(question, null)}
                  className="h-auto justify-start whitespace-normal rounded-xl bg-card px-3.5 py-2 text-left font-normal text-xs leading-snug"
                >
                  {question}
                </Button>
              ))}
            </div>
            {!canAsk && (
              <p className="text-muted-foreground text-xs">
                You have read-only access. Click any thread result on the left to inspect saved answers.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
