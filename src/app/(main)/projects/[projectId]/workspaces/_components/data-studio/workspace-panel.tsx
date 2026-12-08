"use client";

import { cn } from "cn";
import { Check, Minus, Table2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { DataWorkspaceState } from "@/lib/api/services/fetch-data-ask";

function Fact({ label, yes, value }: { label: string; yes?: boolean; value?: string }) {
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {value === undefined ? (
        <Badge variant={yes ? "secondary" : "outline"} className="gap-1">
          {yes ? <Check data-icon="inline-start" /> : <Minus data-icon="inline-start" />}
          {yes ? "Yes" : "No"}
        </Badge>
      ) : (
        <span className="font-medium">{value}</span>
      )}
    </div>
  );
}

/** The WORKSPACE section: the table every question starts from, what it has been through, and how to prepare it. */
export function WorkspacePanel({
  state,
  loading,
  canWrite,
  selected,
  onSelect,
  onPrepare,
}: {
  state: DataWorkspaceState | undefined;
  loading: boolean;
  canWrite: boolean;
  /** The workspace table is the selected node: the next question is asked of it. */
  selected: boolean;
  onSelect: () => void;
  onPrepare: () => void;
}) {
  return (
    <section className="flex flex-col gap-2" aria-label="Workspace">
      <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">Workspace</h3>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={cn(
          "flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-start text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          selected && "border-primary ring-1 ring-primary",
        )}
      >
        <Table2 className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-medium">Workspace table</span>
      </button>
      {loading || !state ? (
        <Skeleton className="h-16 w-full" aria-label="Loading workspace status" />
      ) : (
        <div className="flex flex-col gap-1.5 px-1">
          <Fact label="Outcome" value={state.outcome ?? "None"} />
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            <Fact label="Checked" yes={state.checked} />
            <Fact label="Sealed" yes={state.sealed} />
          </div>
        </div>
      )}
      {canWrite && state && (
        <Button size="sm" variant={state.checked ? "outline" : "default"} className="self-start" onClick={onPrepare}>
          {state.checked ? "Prepare" : "Add data"}
        </Button>
      )}
    </section>
  );
}
