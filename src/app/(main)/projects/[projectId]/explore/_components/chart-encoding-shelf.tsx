"use client";

import type { ReactNode } from "react";

import { CalendarDays, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { AskRow } from "@/lib/api/services/fetch-data-ask";

import {
  ALL_CHART_KINDS,
  CHART_AGGREGATE_LABEL,
  CHART_AGGREGATES,
  CHART_KIND_LABEL,
  CHART_SORT_LABEL,
  CHART_SORTS,
  type ChartAggregate,
  type ChartColumnInfo,
  type ChartEncoding,
  type ChartKind,
  type ChartSort,
  getAggregateDisabledReason,
  getChartKindDisabledReason,
  getColorColumnDisabledReason,
  getSortDisabledReason,
  getXColumnDisabledReason,
  getYColumnDisabledReason,
  hasRepeatedXValues,
} from "./ask-chart-spec";
import type { ColumnMark } from "./thread-tree";

const NONE_VALUE = "__none__";
const ROWS_HIDDEN_REASON = "Encoding controls are disabled because table rows are hidden.";

function ColumnMarkBadge({ mark }: { readonly mark: ColumnMark }) {
  if (mark === "date") {
    return <CalendarDays className="size-3 shrink-0 text-muted-foreground" aria-label="date" />;
  }
  return <span className="shrink-0 font-mono font-normal text-[10px] text-muted-foreground">{mark}</span>;
}

function MaybeTooltip({ reason, children }: { readonly reason: string | null; readonly children: ReactNode }) {
  if (!reason) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{children}</span>
      </TooltipTrigger>
      <TooltipContent side="top" align="center" className="max-w-60">
        {reason}
      </TooltipContent>
    </Tooltip>
  );
}

function ColumnSelectItem({
  column,
  disabledReason,
}: {
  readonly column: ChartColumnInfo;
  readonly disabledReason: string | null;
}) {
  const item = (
    <SelectItem value={column.name} disabled={Boolean(disabledReason)} className="text-xs">
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <ColumnMarkBadge mark={column.mark} />
        <span className="truncate">{column.name}</span>
      </span>
    </SelectItem>
  );

  if (!disabledReason) return item;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="block">{item}</span>
      </TooltipTrigger>
      <TooltipContent side="right" align="center" className="max-w-56">
        {disabledReason}
      </TooltipContent>
    </Tooltip>
  );
}

function ShelfControl({
  label,
  hidden = false,
  children,
}: {
  readonly label: string;
  /** The chosen chart has no use for this control. */
  readonly hidden?: boolean;
  readonly children: ReactNode;
}) {
  if (hidden) return null;
  return (
    <div className="flex items-center gap-1.5">
      <span className="select-none font-medium text-[11px] text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

/**
 * Compact Data Formulator-style encoding shelf shown above the chart in the result pane.
 * Operates strictly on the returned result columns and rows; disabled when rows are hidden.
 */
export function ChartEncodingShelf({
  encoding,
  columnInfos,
  rows,
  disabled = false,
  isModified,
  onChange,
  onReset,
}: {
  readonly encoding: ChartEncoding;
  readonly columnInfos: readonly ChartColumnInfo[];
  readonly rows: readonly AskRow[];
  readonly disabled?: boolean;
  readonly isModified: boolean;
  readonly onChange: (next: ChartEncoding) => void;
  readonly onReset: () => void;
}) {
  const aggregateReason = disabled ? ROWS_HIDDEN_REASON : getAggregateDisabledReason(encoding, rows);
  const aggregateFixed = encoding.kind === "scatter" || encoding.kind === "hist" || encoding.kind === "box";
  const sortReason = disabled ? ROWS_HIDDEN_REASON : getSortDisabledReason(encoding);

  const handleKindChange = (value: string) => {
    if (!value || disabled) return;
    const nextKind = value as ChartKind;
    if (getChartKindDisabledReason(nextKind, encoding, columnInfos, rows)) return;
    let stacked = false;
    if (nextKind === "area") stacked = true;
    else if (nextKind === "bar") stacked = Boolean(encoding.stacked);
    onChange({
      ...encoding,
      kind: nextKind,
      stacked,
      color: nextKind === "hist" || nextKind === "box" ? null : encoding.color,
      aggregate: nextKind === "scatter" || nextKind === "hist" || nextKind === "box" ? "none" : encoding.aggregate,
    });
  };

  const handleXChange = (x: string) => {
    const nextAggregate = hasRepeatedXValues(rows, x, encoding.color) ? encoding.aggregate : "none";
    onChange({ ...encoding, x, aggregate: nextAggregate });
  };

  const handleYChange = (y: string) => {
    onChange({ ...encoding, y });
  };

  const handleColorChange = (value: string) => {
    const color = value === NONE_VALUE ? null : value;
    const nextAggregate = hasRepeatedXValues(rows, encoding.x, color) ? encoding.aggregate : "none";
    onChange({ ...encoding, color, aggregate: nextAggregate });
  };

  const handleAggregateChange = (value: string) => {
    onChange({ ...encoding, aggregate: value as ChartAggregate });
  };

  const handleSortChange = (value: string) => {
    onChange({ ...encoding, sort: value as ChartSort });
  };

  const selectedX = columnInfos.find((col) => col.name === encoding.x);
  const selectedY = columnInfos.find((col) => col.name === encoding.y);
  const selectedColor = encoding.color ? columnInfos.find((col) => col.name === encoding.color) : null;

  return (
    <TooltipProvider>
      <fieldset
        aria-label="Chart encoding controls"
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-muted/35 px-2.5 py-2"
      >
        <MaybeTooltip reason={disabled ? ROWS_HIDDEN_REASON : null}>
          <ToggleGroup
            type="single"
            value={encoding.kind}
            onValueChange={handleKindChange}
            variant="outline"
            size="sm"
            spacing={0}
            aria-label="Chart type"
            className="h-7 bg-background"
          >
            {ALL_CHART_KINDS.map((kind) => {
              const reason = disabled ? null : getChartKindDisabledReason(kind, encoding, columnInfos, rows);
              const itemDisabled = disabled ? true : reason !== null;
              const item = (
                <ToggleGroupItem
                  key={kind}
                  value={kind}
                  disabled={itemDisabled}
                  className="h-7 whitespace-nowrap px-2 text-xs"
                >
                  {CHART_KIND_LABEL[kind]}
                </ToggleGroupItem>
              );
              return (
                <MaybeTooltip key={kind} reason={reason}>
                  {item}
                </MaybeTooltip>
              );
            })}
          </ToggleGroup>
        </MaybeTooltip>

        <ShelfControl label="X">
          <MaybeTooltip reason={disabled ? ROWS_HIDDEN_REASON : null}>
            <Select value={encoding.x} onValueChange={handleXChange} disabled={disabled}>
              <SelectTrigger size="sm" aria-label="X axis column" className="max-w-40 bg-background text-xs">
                <SelectValue>
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    {selectedX && <ColumnMarkBadge mark={selectedX.mark} />}
                    <span className="truncate">{encoding.x}</span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectGroup>
                  {columnInfos.map((column) => (
                    <ColumnSelectItem
                      key={column.name}
                      column={column}
                      disabledReason={getXColumnDisabledReason(column, encoding.kind)}
                    />
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </MaybeTooltip>
        </ShelfControl>

        <ShelfControl label="Y" hidden={encoding.kind === "hist"}>
          <MaybeTooltip reason={disabled ? ROWS_HIDDEN_REASON : null}>
            <Select value={encoding.y} onValueChange={handleYChange} disabled={disabled}>
              <SelectTrigger size="sm" aria-label="Y axis column" className="max-w-40 bg-background text-xs">
                <SelectValue>
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    {selectedY && <ColumnMarkBadge mark={selectedY.mark} />}
                    <span className="truncate">{encoding.y}</span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectGroup>
                  {columnInfos.map((column) => (
                    <ColumnSelectItem
                      key={column.name}
                      column={column}
                      disabledReason={getYColumnDisabledReason(column)}
                    />
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </MaybeTooltip>
        </ShelfControl>

        <ShelfControl label="Agg" hidden={aggregateFixed}>
          <MaybeTooltip reason={aggregateReason}>
            <Select
              value={encoding.aggregate}
              onValueChange={handleAggregateChange}
              disabled={disabled ? true : aggregateReason !== null}
            >
              <SelectTrigger size="sm" aria-label="Y aggregate" className="bg-background text-xs">
                <SelectValue>{CHART_AGGREGATE_LABEL[encoding.aggregate]}</SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectGroup>
                  {CHART_AGGREGATES.map((agg) => (
                    <SelectItem key={agg} value={agg} className="text-xs">
                      {CHART_AGGREGATE_LABEL[agg]}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </MaybeTooltip>
        </ShelfControl>

        <ShelfControl label="Color" hidden={encoding.kind === "hist" || encoding.kind === "box"}>
          <MaybeTooltip reason={disabled ? ROWS_HIDDEN_REASON : null}>
            <Select value={encoding.color ?? NONE_VALUE} onValueChange={handleColorChange} disabled={disabled}>
              <SelectTrigger size="sm" aria-label="Color column" className="max-w-36 bg-background text-xs">
                <SelectValue>
                  {selectedColor ? (
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <ColumnMarkBadge mark={selectedColor.mark} />
                      <span className="truncate">{selectedColor.name}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">None</span>
                  )}
                </SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectGroup>
                  <SelectItem value={NONE_VALUE} className="text-muted-foreground text-xs">
                    None
                  </SelectItem>
                  {columnInfos.map((column) => (
                    <ColumnSelectItem
                      key={column.name}
                      column={column}
                      disabledReason={getColorColumnDisabledReason(column)}
                    />
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </MaybeTooltip>
        </ShelfControl>

        <ShelfControl label="Sort" hidden={encoding.kind === "scatter" || encoding.kind === "hist"}>
          <MaybeTooltip reason={sortReason}>
            <Select
              value={encoding.sort}
              onValueChange={handleSortChange}
              disabled={disabled ? true : sortReason !== null}
            >
              <SelectTrigger size="sm" aria-label="Sort order" className="bg-background text-xs">
                <SelectValue>{CHART_SORT_LABEL[encoding.sort]}</SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectGroup>
                  {CHART_SORTS.map((sort) => (
                    <SelectItem key={sort} value={sort} className="text-xs">
                      {CHART_SORT_LABEL[sort]}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </MaybeTooltip>
        </ShelfControl>

        {isModified && !disabled && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onReset}
                className="ml-auto h-7 px-2 text-muted-foreground text-xs hover:text-foreground"
              >
                <RotateCcw data-icon="inline-start" />
                Reset
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" align="end">
              Reset to Data Formulator&apos;s chart
            </TooltipContent>
          </Tooltip>
        )}
      </fieldset>
    </TooltipProvider>
  );
}
