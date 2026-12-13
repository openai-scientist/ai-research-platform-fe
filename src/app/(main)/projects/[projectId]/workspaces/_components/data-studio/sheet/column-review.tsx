import { useState } from "react";

import { cn } from "cn";
import { Check, ChevronRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

export function ColumnReview({ controller }: { controller: DataSheetWorkspaceController }) {
  const [pendingOnly, setPendingOnly] = useState(false);
  const {
    dictionary,
    dictionaryLoading,
    dictionaryError,
    retryDictionary,
    columns,
    declaredOutcome,
    handleHeaderClick,
    focusedColumn,
  } = controller;
  if (dictionaryError) {
    return (
      <Button variant="outline" className="m-4" onClick={() => void retryDictionary()}>
        Retry loading dictionary
      </Button>
    );
  }
  if (dictionaryLoading) return <Skeleton className="m-4 h-32" />;
  const entries = new Map(dictionary?.columns.map((entry) => [entry.column, entry]));
  const names = columns.length ? columns : Array.from(entries.keys());
  const pending = names.filter((name) => !entries.get(name)?.confirmed_by);
  const needsDefinitions = names.some((name) => !entries.has(name));
  return (
    <section aria-label="Column dictionary" className="divide-y">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/25 px-4 py-2 text-xs">
        <span>
          {names.length - pending.length} of {names.length} confirmed
        </span>
        {needsDefinitions && controller.canWrite && (
          <Button size="xs" disabled={!controller.onRequestDefinitions} onClick={controller.onRequestDefinitions}>
            Ask Steward to fill gaps
          </Button>
        )}
        <Button variant="outline" size="xs" aria-pressed={pendingOnly} onClick={() => setPendingOnly(!pendingOnly)}>
          {pendingOnly ? "Show all fields" : "Review unconfirmed (" + pending.length + ")"}
        </Button>
      </div>
      {(pendingOnly ? pending : names).map((name) => {
        const entry = entries.get(name);
        return (
          <Button
            variant="ghost"
            size="sm"
            type="button"
            key={name}
            onClick={() => handleHeaderClick(name)}
            aria-pressed={focusedColumn === name}
            className={cn(
              "h-auto justify-start whitespace-normal flex w-full items-center gap-3 px-4 py-3 text-left text-xs hover:bg-muted/50",
              focusedColumn === name && "bg-muted",
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="break-all font-mono font-medium">{name}</span>
              <span className="break-words text-muted-foreground">
                {entry?.meaning || "No definition yet"} {entry?.unit && " · " + entry.unit}
              </span>
            </span>
            {entry?.confirmed_by && <Check className="size-4" aria-label="Confirmed" />}
            <Badge variant="secondary">{name === declaredOutcome ? "Outcome" : (entry?.role ?? "Unassigned")}</Badge>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </Button>
        );
      })}
      {!names.length && <p className="p-4 text-muted-foreground text-sm">No column metadata available.</p>}
      {pendingOnly && !pending.length && names.length > 0 && <p className="p-4 text-sm">All roles confirmed.</p>}
    </section>
  );
}
