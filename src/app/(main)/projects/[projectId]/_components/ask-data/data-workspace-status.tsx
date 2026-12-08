"use client";

import { Check, Minus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { DataWorkspaceState } from "@/lib/api/services/fetch-data-ask";

function Fact({ label, yes, value }: { label: string; yes?: boolean; value?: string }) {
  return (
    <div className="flex items-center gap-1.5 text-sm">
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

/** What the selected data workspace has been through, with the step that is still missing as a button for writers. */
export function DataWorkspaceStatus({
  state,
  loading,
  canWrite,
  onRunChecks,
  onSeal,
}: {
  state: DataWorkspaceState | undefined;
  loading: boolean;
  canWrite: boolean;
  onRunChecks: () => void;
  onSeal: () => void;
}) {
  if (loading || !state) return <Skeleton className="h-9 w-full" aria-label="Loading workspace status" />;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border bg-card px-3 py-2">
      <Fact label="Outcome" value={state.outcome ?? "None"} />
      <Fact label="Checked" yes={state.checked} />
      <Fact label="Sealed" yes={state.sealed} />
      {canWrite && (!state.checked || !state.sealed) && (
        <div className="ml-auto flex gap-2">
          {!state.checked ? (
            <Button size="sm" onClick={onRunChecks}>
              Run checks
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={onSeal}>
              Seal
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
