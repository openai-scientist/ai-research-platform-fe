"use client";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { planSplit } from "./setup-adapter";
import type { SetupFlow } from "./setup-flow";
import type { DockedDecisionSpec } from "./sheet/sheet-decision-panel";
import { formatCount } from "./workspace-model";

export function useSetupTestDecision(flow: SetupFlow, sample: boolean): DockedDecisionSpec | null {
  const [adjust, setAdjust] = useState(false);
  if (flow.step !== 4 || !flow.outcome) return null;
  const options = planSplit(flow.columns, flow.outcome, flow.rows).options.filter(
    (option) => option.strategy !== "stratified",
  );
  const active = options.find((option) => option.strategy === flow.strategy);
  const inherited = flow.sealedElsewhere;
  return {
    id: "setup-test-data",
    kicker: "Review test data",
    question: `Predict ${flow.outcome === "completed" ? "course completion" : flow.outcome.replace(/_/g, " ")}`,
    context: inherited
      ? `This dataset already has a test set from ${inherited.name}. This workspace uses the same rows.`
      : "Keep some data unseen until the final check. This helps you judge how well predictions work on new data.",
    metrics: inherited
      ? undefined
      : [
          { label: "Use now (estimate)", value: formatCount(flow.split.explorationRows) },
          { label: "Save for final check (estimate)", value: formatCount(flow.split.confirmationRows) },
        ],
    hint: sample
      ? "Sample only; no project data will change."
      : inherited
        ? "The existing test set will be reused."
        : "Confirming reserves test data and cannot be undone.",
    extraControls: !inherited ? (
      <div className="space-y-3">
        <Button type="button" variant="ghost" size="sm" onClick={() => setAdjust(!adjust)} aria-expanded={adjust}>
          Adjust split
        </Button>
        {adjust && (
          <div className="space-y-3">
            <div>
              <Label htmlFor="setup-split-method">How to split</Label>
              <Select
                value={flow.strategy}
                onValueChange={(value) => {
                  const next = options.find((option) => option.strategy === value);
                  if (next) {
                    flow.setStrategy(next.strategy);
                    flow.setSplitColumn("");
                  }
                }}
              >
                <SelectTrigger id="setup-split-method" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {options.map((option) => (
                    <SelectItem key={option.strategy} value={option.strategy} disabled={Boolean(option.disabled)}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <p className="mb-1 text-xs">Save for final check</p>
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                value={flow.holdout}
                onValueChange={(value) => value && flow.setHoldout(value)}
              >
                {["10", "20", "30"].map((value) => (
                  <ToggleGroupItem key={value} value={value}>
                    {value}%
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            {active?.needs && (
              <div>
                <Label htmlFor="setup-split-column">{active.needs === "key" ? "Group column" : "Date column"}</Label>
                <Select value={flow.splitColumn} onValueChange={flow.setSplitColumn}>
                  <SelectTrigger id="setup-split-column" className="w-full">
                    <SelectValue placeholder="Choose a column" />
                  </SelectTrigger>
                  <SelectContent>
                    {active.columns.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        )}
      </div>
    ) : undefined,
    options: [
      {
        id: "confirm",
        label: sample ? "Confirm sample preview" : "Confirm and open workspace",
        disabled: inherited ? false : !flow.canSeal,
        onPick: () => void (inherited ? flow.confirmInherited() : flow.confirmSeal()),
      },
    ],
    submitting: flow.sealing,
  };
}
