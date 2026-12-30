import { useState } from "react";

import { ArrowRight, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { WorkspaceAskButton } from "../../workspace-ask";
import { dswTone } from "../studio-tone";
import { deriveSealHoverPreview } from "./sheet-model";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

export function IntakeSplit({ controller }: { controller: DataSheetWorkspaceController }) {
  const [choice, setChoice] = useState("30");
  const {
    columns,
    declaredOutcome,
    sealOutcomePick,
    setSealOutcomePick,
    sealingBusy,
    handleRunSeal,
    onOpenSeal,
    onSelectPhase,
    sealed,
    canWrite,
    agentWorking,
    schema,
    datasetInfo,
    handoff,
  } = controller;
  if (sealed) {
    return (
      <div className="flex items-center justify-end gap-2 border-t p-3">
        <WorkspaceAskButton
          label="Ask about the seal"
          focus={{
            kind: "split",
            label: "Sealed test set",
            detail: declaredOutcome ? `outcome ${declaredOutcome}` : undefined,
          }}
        />
        <Button size="sm" onClick={() => onSelectPhase("understand")}>
          Review column roles <ArrowRight data-icon="inline-end" />
        </Button>
      </div>
    );
  }
  if (!canWrite) return null;
  const busy = sealingBusy || agentWorking;
  const outcome = declaredOutcome || (columns.includes(sealOutcomePick) ? sealOutcomePick : "");
  const rows = schema?.rows ?? datasetInfo?.rows ?? handoff?.dataset_version.rows ?? null;
  const fraction = Number(choice) / 100;
  const method = fraction ? "random" : "none";
  const counts = deriveSealHoverPreview(rows, method, fraction);
  return (
    <section aria-label="Test set" className="flex flex-col gap-3 border-t p-4 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <strong>Outcome</strong>
        {declaredOutcome ? (
          <span className="truncate font-mono">{declaredOutcome}</span>
        ) : (
          <Select value={outcome} onValueChange={setSealOutcomePick} disabled={busy || !columns.length}>
            <SelectTrigger size="sm" aria-label="Outcome column" className="max-w-48">
              <SelectValue placeholder="Choose column" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {columns.map((column) => (
                  <SelectItem key={column} value={column}>
                    {column}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
        <WorkspaceAskButton
          label="Ask how to choose"
          focus={{
            kind: "split",
            label: "Outcome and test set",
            prompt: `Help me choose the outcome column and the test set size for this dataset${outcome ? ` (outcome ${outcome})` : ""}: what does sealing protect, and what do I lose with each option?`,
          }}
        />
        <Select value={choice} onValueChange={setChoice} disabled={busy}>
          <SelectTrigger size="sm" aria-label="Test set size" className="ml-auto">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="30">30% at random</SelectItem>
              <SelectItem value="20">20% at random</SelectItem>
              <SelectItem value="0">Explore only</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <div aria-live="polite" className="flex flex-col gap-2">
        <div aria-hidden="true" className="h-2 overflow-hidden rounded-sm bg-amber-500/45">
          <div
            className="h-full bg-teal-500 motion-safe:transition-[width]"
            style={{ width: 100 - Number(choice) + "%" }}
          />
        </div>
        {counts.explorationRows !== null && counts.confirmationRows !== null && (
          <div className="flex flex-wrap justify-between gap-1 tabular-nums">
            <span className={dswTone.dataIcon}>≈ {counts.explorationRows.toLocaleString()} to explore</span>
            <span className={dswTone.attentionIcon}>≈ {counts.confirmationRows.toLocaleString()} held back</span>
          </div>
        )}
        <p className="text-muted-foreground">
          {fraction
            ? "Held-back rows stay hidden until a locked test plan requests them."
            : "All rows will be readable. Results stay exploratory."}{" "}
          This choice is final for this dataset.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={onOpenSeal}>
          Time, group or custom split
        </Button>
        <Button size="sm" disabled={!outcome || busy} onClick={() => void handleRunSeal(method, fraction)}>
          {fraction > 0 && <Lock data-icon="inline-start" />}
          {sealingBusy ? "Saving…" : fraction ? "Seal " + choice + "%" : "Explore only"}
        </Button>
      </div>
    </section>
  );
}
