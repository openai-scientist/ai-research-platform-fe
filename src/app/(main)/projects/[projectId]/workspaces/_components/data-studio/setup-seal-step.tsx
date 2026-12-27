"use client";

import { useMemo, useState } from "react";

import { Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { planSplit, type StrategyOption } from "./setup-adapter";
import type { SetupFlow } from "./setup-flow";
import { SetupFooter } from "./setup-footer";
import { SetupLocksStep } from "./setup-locks-step";
import { SampleSplitMap } from "./setup-sample-visuals";
import { dswTone } from "./studio-tone";
import { useSetupHeading } from "./use-setup-heading";
import { formatCount } from "./workspace-model";

function ExplorationPreview({
  flow,
  open,
  onOpenChange,
}: {
  flow: SetupFlow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [search, setSearch] = useState("");
  const columns = flow.columns.filter((column) => column.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="data-[side=right]:w-full gap-0 data-[side=right]:sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Explore column profiles</SheetTitle>
          <SheetDescription>Review checked column details without sealing or starting a run.</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <Input
            aria-label="Search preview columns"
            placeholder="Search columns"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <ul className="flex flex-col divide-y">
            {columns.map((column) => (
              <li key={column.name} className="flex min-w-0 justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 wrap-anywhere">{column.name}</span>
                <span className="shrink-0 text-muted-foreground text-xs">{column.type ?? "Type unavailable"}</span>
              </li>
            ))}
          </ul>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function SetupSealStep({
  flow,
  canWrite,
  slot,
  sample,
}: {
  flow: SetupFlow;
  canWrite: boolean;
  slot: HTMLElement | null;
  sample?: boolean;
}) {
  const heading = useSetupHeading();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [exclusionsOpen, setExclusionsOpen] = useState(false);
  const plan = useMemo(() => planSplit(flow.columns, flow.outcome, flow.rows), [flow.columns, flow.outcome, flow.rows]);
  const options = plan.options.filter((option) => option.strategy !== "stratified");
  const choose = (option: StrategyOption) => {
    flow.setStrategy(option.strategy);
    flow.setSplitColumn("");
  };
  const noOutcome = !flow.outcome && !flow.sealedElsewhere;
  const displayedHoldout =
    sample && flow.rows && flow.split.confirmationRows !== null
      ? Math.round((flow.split.confirmationRows / flow.rows) * 1000) / 10
      : Number(flow.holdout);
  if (flow.sealedElsewhere)
    return (
      <div className="flex flex-col gap-4">
        <h2 ref={heading} tabIndex={-1} className="font-heading text-2xl font-semibold outline-none">
          Use the existing seal
        </h2>
        <p className="flex gap-2 text-muted-foreground text-sm">
          <Lock className={`size-4 shrink-0 ${dswTone.completeIcon}`} />
          {flow.sealedElsewhere.name} already sealed this dataset. This workspace inherits the same protected rows.
        </p>
        <SetupFooter
          slot={slot}
          back={{ onClick: () => flow.setStep(1) }}
          status={`Inherited from ${flow.sealedElsewhere.name}`}
          primary={{ label: "Use inherited seal", disabled: !canWrite, onClick: () => void flow.confirmInherited() }}
        />
      </div>
    );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <section className="flex flex-col gap-1">
        <h2 ref={heading} tabIndex={-1} className="font-heading text-2xl font-semibold tracking-tight outline-none">
          {noOutcome ? "Ready to explore" : "Reserve your test data"}
        </h2>
        <p className="text-muted-foreground text-sm">
          {noOutcome
            ? "All rows remain available. No test set is reserved."
            : "Holdout rows stay apart for a final evaluation."}
        </p>
      </section>
      {flow.checksComplete && (
        <p className="text-muted-foreground text-xs">
          Checks finished{flow.readErrors === null ? " · details unavailable" : ` · ${flow.readErrors} read errors`}
        </p>
      )}
      <Dialog open={exclusionsOpen} onOpenChange={setExclusionsOpen}>
        <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Optional column exclusions</DialogTitle>
            <DialogDescription>
              Choose fields to exclude. These choices are stored locally and are not enforced by runs yet.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto">
            <SetupLocksStep flow={flow} slot={null} sample={sample} />
          </div>
        </DialogContent>
      </Dialog>
      {noOutcome ? (
        <>
          <div className="flex flex-col gap-3">
            <ExplorationPreview flow={flow} open={previewOpen} onOpenChange={setPreviewOpen} />
            <dl className="divide-y border-y text-sm">
              <div className="flex justify-between gap-3 py-3">
                <dt className="text-muted-foreground">Dataset</dt>
                <dd className="min-w-0 wrap-anywhere text-right">
                  {flow.datasetName ?? "Dataset"}
                  {flow.picked?.versionNumber ? ` · v${flow.picked.versionNumber}` : ""}{" "}
                  <Button variant="link" size="sm" onClick={() => flow.setStep(0)}>
                    Edit
                  </Button>
                </dd>
              </div>
              <div className="flex justify-between gap-3 py-3">
                <dt className="text-muted-foreground">Goal</dt>
                <dd className="min-w-0 wrap-anywhere text-right">
                  {flow.purpose || "Not specified"}{" "}
                  <Button variant="link" size="sm" onClick={() => flow.setStep(1)}>
                    Edit
                  </Button>
                </dd>
              </div>
              <div className="flex justify-between gap-3 py-3">
                <dt className="text-muted-foreground">Exclusions</dt>
                <dd>
                  {flow.locks.length} selected{" "}
                  <Button variant="link" size="sm" onClick={() => setExclusionsOpen(true)}>
                    Edit
                  </Button>
                </dd>
              </div>
            </dl>
            <details className="border-b pb-3 text-sm">
              <summary className="cursor-pointer font-medium">Advanced settings</summary>
              <p className="mt-2 text-muted-foreground text-xs">Column exclusions are optional and stored locally.</p>
              <Button variant="outline" size="sm" className="mt-2" onClick={() => setExclusionsOpen(true)}>
                Review exclusions
              </Button>
            </details>
            <div className="flex flex-col gap-2">
              <Label htmlFor="seal-outcome">Outcome for prediction</Label>
              <Select
                value={flow.outcome}
                onValueChange={(value) => {
                  flow.setOutcome(value);
                  flow.setIntent("predict");
                  flow.setLocks((current) => current.filter((name) => name !== value));
                }}
                disabled={!canWrite}
              >
                <SelectTrigger id="seal-outcome" className="w-full">
                  <SelectValue placeholder="Choose an outcome" />
                </SelectTrigger>
                <SelectContent className="max-w-[calc(100vw-2rem)]">
                  <SelectGroup>
                    {flow.columns.map((column) => (
                      <SelectItem key={column.name} value={column.name}>
                        {column.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
          <SetupFooter
            slot={slot}
            back={{ onClick: () => flow.setStep(1) }}
            status="Preview is read-only"
            primary={{ label: "Open exploration preview", onClick: () => setPreviewOpen(true) }}
          />
        </>
      ) : (
        <>
          {!sample && (
            <div className="flex min-w-0 flex-col gap-2">
              <div
                role="img"
                aria-label={`Working ${100 - displayedHoldout} percent, holdout ${displayedHoldout} percent`}
                className="flex h-4 overflow-hidden rounded-full bg-muted"
              >
                <div className="bg-teal-500/80" style={{ width: `${100 - displayedHoldout}%` }} />
                <div className="flex-1 bg-amber-500/65" />
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums">
                <span>
                  Working · {100 - displayedHoldout}%
                  {flow.split.explorationRows !== null && ` · ${formatCount(flow.split.explorationRows)} rows`}
                </span>
                <span>
                  Holdout · {displayedHoldout}%
                  {flow.split.confirmationRows !== null && ` · ${formatCount(flow.split.confirmationRows)} rows`}
                </span>
              </div>
              <p className="text-muted-foreground text-xs">
                {flow.strategy === "random"
                  ? "Row counts are a preview of the selected share."
                  : "Row counts are estimates; the final split depends on the data."}
              </p>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <span id="holdout-label" className="font-medium text-xs">
              Holdout
            </span>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              aria-labelledby="holdout-label"
              value={flow.holdout}
              onValueChange={(value) => value && flow.setHoldout(value)}
              disabled={flow.sealing}
            >
              {["10", "20", "30"].map((value) => (
                <ToggleGroupItem key={value} value={value}>
                  {value}%
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          {sample && <SampleSplitMap flow={flow} />}
          <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setExclusionsOpen(true)}>
            Review exclusions ({flow.locks.length})
          </Button>
          <RadioGroup
            aria-label="Split strategy"
            value={flow.strategy}
            disabled={flow.sealing}
            onValueChange={(value) => {
              const option = options.find((entry) => entry.strategy === value);
              if (option) choose(option);
            }}
            className="gap-0 divide-y border-y"
          >
            {options.map((option) => (
              <div key={option.strategy} className="flex min-w-0 flex-col gap-3 py-3">
                <Label htmlFor={`strategy-${option.strategy}`} className="flex items-start gap-3">
                  <RadioGroupItem
                    id={`strategy-${option.strategy}`}
                    value={option.strategy}
                    disabled={Boolean(option.disabled)}
                  />
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="font-medium text-sm">{option.label}</span>
                    <span className="font-normal text-muted-foreground text-xs">
                      {option.disabled ?? option.meaning}
                    </span>
                  </span>
                </Label>
                {flow.strategy === option.strategy && (
                  <div className="ml-7 flex min-w-0 flex-col gap-4">
                    <div className="flex min-w-0 flex-wrap items-end gap-4">
                      {option.needs && (
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <Label htmlFor="seal-column" className="text-xs">
                            {option.needs === "key" ? "Key column" : "Date column"}
                          </Label>
                          <Select value={flow.splitColumn} onValueChange={flow.setSplitColumn} disabled={flow.sealing}>
                            <SelectTrigger id="seal-column" size="sm" className="w-full min-w-0">
                              <SelectValue placeholder="Choose a column" />
                            </SelectTrigger>
                            <SelectContent className="max-w-[calc(100vw-2rem)]">
                              <SelectGroup>
                                {option.columns.map((name) => (
                                  <SelectItem key={name} value={name}>
                                    {name}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </RadioGroup>
          <SetupFooter
            slot={slot}
            back={{ onClick: () => flow.setStep(1), disabled: flow.sealing }}
            status={sample ? "Sample only · no data changes" : "Sealing cannot be undone."}
            primary={{
              label: sample ? "Finish sample" : "Confirm and seal",
              onClick: () => void flow.confirmSeal(),
              disabled: !canWrite || !flow.canSeal,
              busy: flow.sealing,
            }}
          />
        </>
      )}
    </div>
  );
}
