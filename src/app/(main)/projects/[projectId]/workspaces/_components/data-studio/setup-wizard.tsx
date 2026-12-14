"use client";

import { useState } from "react";

import { Check, Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { SealMethod } from "@/lib/api/services/fetch-data-ask";
import type { ProjectItem } from "@/lib/api/services/fetch-project";

import { AddDataDialog, type AddDataTab } from "./add-data-dialog";
import { SEAL_METHOD_OPTIONS } from "./seal-dialog";
import { SetupChooseStep } from "./setup-choose-step";
import type { SetupFlow } from "./setup-flow";
import { formatCount } from "./workspace-model";

export const SETUP_STEPS = [
  { label: "Choose", hint: "Pick the dataset" },
  { label: "Intake", hint: "Read and check it" },
  { label: "Seal", hint: "Set the holdout aside" },
] as const;

const INTAKE_STAGES = [
  { label: "Reading the file", at: 30 },
  { label: "Inferring column types", at: 60 },
  { label: "Scanning rows for read errors", at: 90 },
] as const;

function Stepper({ step }: { step: number }) {
  return (
    <ol aria-label="Setup steps" className="grid gap-2 sm:grid-cols-3">
      {SETUP_STEPS.map((item, index) => (
        <li
          key={item.label}
          aria-current={index === step ? "step" : undefined}
          className="flex items-center gap-2.5 rounded-lg border p-2.5 aria-[current=step]:border-foreground aria-[current=step]:bg-accent/40"
        >
          <Badge
            variant={index === step ? "default" : index < step ? "secondary" : "outline"}
            className="size-6 shrink-0 justify-center p-0"
          >
            {index < step ? <Check /> : index + 1}
          </Badge>
          <span className="flex min-w-0 flex-col">
            <span className={index > step ? "font-medium text-muted-foreground text-sm" : "font-medium text-sm"}>
              {item.label}
            </span>
            <span className="truncate text-muted-foreground text-xs">{item.hint}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The step the person is on, left half of the setup centre. The preview on the right follows the same flow. */
export function SetupWizard({
  project,
  userId,
  workspaceId,
  flow,
  canWrite,
  checked,
  onAskSteward,
}: {
  project: ProjectItem;
  userId: string;
  workspaceId: string;
  flow: SetupFlow;
  canWrite: boolean;
  /** The workspace's checks have already run (resuming setup). */
  checked: boolean;
  onAskSteward: () => void;
}) {
  const [tab, setTab] = useState<AddDataTab | null>(null);
  const { step } = flow;
  const columnCount = flow.columns.length;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Stepper step={step} />

      {step === 0 && (
        <>
          <SetupChooseStep
            projectId={project.id}
            canWrite={canWrite}
            selectedId={flow.choice?.id ?? null}
            onSelect={flow.setChoice}
            onOther={(key) => (key === "steward" ? onAskSteward() : setTab(key))}
          />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <p className="text-muted-foreground text-sm">
              {flow.choice ? (
                <>
                  Selected <b className="font-medium text-foreground">{flow.choice.name}</b>
                  {flow.choice.latest_version
                    ? ` · v${flow.choice.latest_version.version_number}, the latest version`
                    : ""}
                </>
              ) : (
                "Choose a dataset to continue."
              )}
            </p>
            <Button
              disabled={!flow.choice || !canWrite || flow.selectionOf(flow.choice) === null}
              onClick={() => {
                const selection = flow.choice ? flow.selectionOf(flow.choice) : null;
                if (selection) void flow.runChecks(selection);
              }}
            >
              Read this dataset
            </Button>
          </div>
        </>
      )}

      {step === 1 && (
        <div className="flex flex-col gap-4">
          {flow.checking || !checked ? (
            <div role="status" className="flex flex-col gap-3 rounded-lg border p-4">
              <p className="flex items-center gap-2 font-medium text-sm">
                <Spinner />
                Reading {flow.datasetName ?? "the dataset"}
              </p>
              <Progress value={flow.progress} aria-label="Intake progress" />
              <ul className="flex flex-col gap-1.5 text-sm">
                {INTAKE_STAGES.map((stage, index) => {
                  const done = flow.progress >= stage.at;
                  const current = !done && (index === 0 || flow.progress >= INTAKE_STAGES[index - 1].at);
                  return (
                    <li
                      key={stage.label}
                      className={
                        done
                          ? "flex items-center gap-2"
                          : current
                            ? "flex items-center gap-2 font-medium"
                            : "flex items-center gap-2 text-muted-foreground"
                      }
                    >
                      {done ? (
                        <Check aria-hidden className="size-4 text-emerald-600 dark:text-emerald-400" />
                      ) : current ? (
                        <Spinner className="size-4" />
                      ) : (
                        <span aria-hidden className="size-4" />
                      )}
                      {stage.label}
                      <span className="sr-only">{done ? " done" : current ? " in progress" : " not started"}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-2">
                {[
                  ["Rows", formatCount(flow.rows)],
                  ["Columns", columnCount ? String(columnCount) : "—"],
                  ["Read errors", flow.readErrors === null ? "Not reported" : String(flow.readErrors)],
                  ["Exceptions", "Not reported"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border p-3">
                    <dt className="text-muted-foreground text-xs">{label}</dt>
                    <dd className="font-medium tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap justify-between gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    flow.setStep(0);
                    flow.setPicked(null);
                  }}
                >
                  Choose another dataset
                </Button>
                <Button onClick={() => flow.setStep(2)}>Continue to seal</Button>
              </div>
            </>
          )}
        </div>
      )}

      {step === 2 && (
        <section aria-label="Seal" className="flex min-w-0 flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="setup-purpose">Purpose</FieldLabel>
              <Textarea
                id="setup-purpose"
                rows={2}
                value={flow.purpose}
                onChange={(event) => flow.setPurpose(event.target.value)}
                placeholder="What will this data be used for?"
              />
            </Field>
            {flow.sealedElsewhere ? (
              <div className="flex gap-3 rounded-lg border bg-muted/40 p-3">
                <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
                <div className="flex flex-col gap-1 text-sm">
                  <b className="font-medium">Inherited seal</b>
                  <p className="text-muted-foreground text-xs">
                    This dataset is already sealed by {flow.sealedElsewhere.name}. This workspace uses the same
                    protected rows, so no new partition is made.
                  </p>
                </div>
              </div>
            ) : (
              <>
                <Field>
                  <FieldLabel htmlFor="setup-outcome">Outcome</FieldLabel>
                  <Select value={flow.outcome} onValueChange={flow.setOutcome} disabled={flow.sealing}>
                    <SelectTrigger id="setup-outcome" className="w-full">
                      <SelectValue placeholder="Choose a column" />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectGroup>
                        {flow.columns.map((column) => (
                          <SelectItem key={column.name} value={column.name}>
                            {column.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="setup-method">Split strategy</FieldLabel>
                  <Select
                    value={flow.method}
                    onValueChange={(value) => {
                      flow.setMethod(value as SealMethod);
                      flow.setSplitColumn("");
                    }}
                    disabled={flow.sealing}
                  >
                    <SelectTrigger id="setup-method" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectGroup>
                        {SEAL_METHOD_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FieldDescription>{flow.methodMeta.hint}</FieldDescription>
                </Field>
                {flow.methodMeta.needsColumn && (
                  <Field>
                    <FieldLabel htmlFor="setup-split-column">Split column</FieldLabel>
                    <Select value={flow.splitColumn} onValueChange={flow.setSplitColumn} disabled={flow.sealing}>
                      <SelectTrigger id="setup-split-column" className="w-full">
                        <SelectValue placeholder="Choose a column" />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        <SelectGroup>
                          {flow.columns
                            .filter((column) => column.name !== flow.outcome)
                            .map((column) => (
                              <SelectItem key={column.name} value={column.name}>
                                {column.name}
                              </SelectItem>
                            ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                )}
                {flow.method !== "none" && (
                  <Field data-invalid={!flow.validFraction || undefined}>
                    <FieldLabel htmlFor="setup-holdout">Holdout %</FieldLabel>
                    <Input
                      id="setup-holdout"
                      type="number"
                      min={5}
                      max={50}
                      step={5}
                      value={flow.holdout}
                      aria-invalid={!flow.validFraction}
                      onChange={(event) => flow.setHoldout(event.target.value)}
                      disabled={flow.sealing}
                    />
                  </Field>
                )}
                <div className="flex flex-col gap-1.5">
                  <Progress
                    value={
                      flow.split.explorationRows !== null && flow.rows
                        ? (flow.split.explorationRows / flow.rows) * 100
                        : 100
                    }
                    aria-label="Working rows"
                  />
                  <p className="flex justify-between gap-2 text-muted-foreground text-xs tabular-nums">
                    <span>
                      Working {flow.split.explorationRows === null ? "—" : formatCount(flow.split.explorationRows)}
                    </span>
                    <span>
                      Sealed {flow.split.confirmationRows === null ? "—" : formatCount(flow.split.confirmationRows)}
                    </span>
                  </p>
                </div>
              </>
            )}
          </FieldGroup>
          {flow.locks.length > 0 && (
            <ul aria-label="Locks to apply" className="flex flex-wrap gap-1.5">
              {flow.locks.map((rule) => (
                <li key={rule}>
                  <Badge variant="secondary">
                    <Lock data-icon="inline-start" />
                    {rule}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
            Sealing cannot be undone. Sealed rows stay hidden from every run and every workspace that uses this dataset.
          </p>
          <div className="flex justify-between gap-2">
            <Button variant="outline" onClick={() => flow.setStep(1)} disabled={flow.sealing}>
              Back
            </Button>
            {flow.sealedElsewhere ? (
              <Button onClick={() => void flow.confirmInherited()} disabled={!canWrite}>
                Use inherited seal
              </Button>
            ) : (
              <Button onClick={() => void flow.confirmSeal()} disabled={!canWrite || !flow.canSeal}>
                {flow.sealing && <Spinner data-icon="inline-start" />}
                Confirm and seal
              </Button>
            )}
          </div>
        </section>
      )}

      <AddDataDialog
        project={project}
        userId={userId}
        workspaceId={workspaceId}
        canWrite={canWrite}
        open={tab !== null}
        initialTab={tab ?? "library"}
        onOpenChange={(open) => {
          if (!open) setTab(null);
        }}
        onLoad={(selection) => void flow.runChecks(selection)}
      />
    </div>
  );
}
