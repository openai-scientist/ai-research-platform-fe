"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { EyeOff, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { postOutcomeColumns } from "./setup-adapter";
import type { SetupFlow } from "./setup-flow";
import { SetupFooter } from "./setup-footer";
import { SampleLockMap } from "./setup-sample-visuals";
import { dswTone } from "./studio-tone";
import { useSetupHeading } from "./use-setup-heading";

export function SetupLocksStep({
  flow,
  slot,
  sample,
  columnNames,
  hideHeader = false,
}: {
  flow: SetupFlow;
  slot: HTMLElement | null;
  sample?: boolean;
  columnNames?: readonly string[];
  hideHeader?: boolean;
}) {
  const heading = useSetupHeading();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");

  const allColumns = useMemo(() => {
    if (flow.checksComplete && flow.columns.length > 0) return flow.columns;
    if (columnNames?.length) {
      const types = new Map(flow.columns.map((c) => [c.name, c.type]));
      return columnNames.map((name) => ({ name, type: types.get(name) ?? null, missing: null }));
    }
    return flow.columns;
  }, [flow.checksComplete, flow.columns, columnNames]);

  const suggested = useMemo(
    () => new Set(flow.outcome ? postOutcomeColumns(allColumns, flow.outcome) : []),
    [allColumns, flow.outcome],
  );

  const columns = allColumns.filter(
    (column) =>
      column.name !== flow.outcome &&
      column.name.toLowerCase().includes(search.trim().toLowerCase()) &&
      (filter !== "selected" || flow.locks.includes(column.name)),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {!hideHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {!slot && <EyeOff aria-hidden className={`size-4 shrink-0 ${dswTone.attentionIcon}`} />}
            <h2
              ref={heading}
              tabIndex={-1}
              className={
                slot
                  ? "font-heading font-semibold text-2xl tracking-tight outline-none"
                  : "font-semibold text-sm tracking-tight outline-none"
              }
            >
              {slot ? "Which inputs should stay out?" : "Column exclusions"}
            </h2>
          </div>
          {flow.locks.length > 0 && (
            <Badge variant="secondary" className={`h-5 px-2 text-[11px] tabular-nums ${dswTone.attention}`}>
              {flow.locks.length} excluded
            </Badge>
          )}
        </div>
      )}

      {sample && <SampleLockMap flow={flow} />}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-40 flex-1">
          <Search aria-hidden className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground" />
          <Input
            aria-label="Search lock columns"
            placeholder="Search columns…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-8 pl-8 text-xs"
          />
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          spacing={0}
          value={filter}
          onValueChange={(value) => value && setFilter(value)}
          aria-label="Filter columns"
        >
          <ToggleGroupItem value="all" className="h-8 px-2.5 text-xs">
            All
          </ToggleGroupItem>
          <ToggleGroupItem value="selected" className="h-8 px-2.5 text-xs">
            Selected ({flow.locks.length})
          </ToggleGroupItem>
        </ToggleGroup>
        {flow.locks.length > 0 && (
          <Button variant="ghost" size="xs" onClick={() => flow.setLocks([])}>
            Clear
          </Button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <fieldset className="divide-y border-0 p-0" aria-label="Columns to exclude">
            {columns.map((column, index) => {
              const checked = flow.locks.includes(column.name);
              return (
                <Label
                  htmlFor={`lock-column-${index}`}
                  key={column.name}
                  className={cn(
                    "flex min-w-0 cursor-pointer items-start gap-2.5 px-3 py-2.5 transition-colors hover:bg-muted/35",
                    checked && "bg-amber-500/8",
                  )}
                >
                  <Checkbox
                    id={`lock-column-${index}`}
                    checked={checked}
                    className="mt-0.5"
                    onCheckedChange={(next) =>
                      flow.setLocks((current) =>
                        next === true ? [...current, column.name] : current.filter((name) => name !== column.name),
                      )
                    }
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 truncate font-mono text-xs" title={column.name}>
                        {column.name}
                      </span>
                      {column.type && (
                        <Badge variant="secondary" className={`h-4.5 px-1.5 font-mono text-[10px] ${dswTone.data}`}>
                          {column.type}
                        </Badge>
                      )}
                    </div>
                    {suggested.has(column.name) && (
                      <span className={`font-normal text-[11px] ${dswTone.attentionIcon}`}>
                        Possible post-outcome field — verify timing.
                      </span>
                    )}
                  </div>
                </Label>
              );
            })}
            {columns.length === 0 && (
              <p className="py-6 text-center text-muted-foreground text-xs">No matching columns.</p>
            )}
          </fieldset>
        </div>
        <div className="shrink-0 border-t bg-muted/25 px-3 py-2 text-[11px] text-muted-foreground">
          {flow.outcome
            ? "Exclude fields unavailable at prediction time. Saved locally after sealing."
            : "Optional. Saved locally after sealing; runs ignore exclusions for now."}
        </div>
      </div>

      <SetupFooter
        slot={slot}
        back={{ onClick: () => flow.setStep(2) }}
        status={`${flow.locks.length} selected`}
        primary={{
          label: flow.locks.length ? "Review split" : "Continue without locks",
          onClick: () => flow.setStep(4),
        }}
      />
    </div>
  );
}
