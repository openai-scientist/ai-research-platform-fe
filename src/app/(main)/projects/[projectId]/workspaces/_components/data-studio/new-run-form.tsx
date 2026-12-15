"use client";

import { useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check, ChevronsUpDown, Flag, Lock, Play } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { AgentMode } from "@/lib/api/services/dsw";

import { MODES } from "../../../_components/run-studio/run-meta";
import { setupFor } from "./run-adapter";
import { dswTone } from "./studio-tone";
import { useStartRun } from "./use-start-run";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { enqueueRun, planRun } from "./workspace-adapter";
import type { WorkspaceSummary } from "./workspace-model";

export const RUN_WIZARD_STEPS = ["Input & goal", "Review mode", "Plan & start"] as const;

const MODE_OPTIONS: readonly { mode: AgentMode; key: keyof typeof MODES; recommended?: boolean }[] = [
  { mode: "guided", key: "copilot" },
  { mode: "together", key: "light", recommended: true },
  { mode: "auto", key: "auto" },
];
const MODE_DETAIL: Record<AgentMode, string> = {
  guided: "Stops at every agent decision.",
  together: "Stops for row drops, joins, segment counts and outcome changes.",
  auto: "Never stops. Every call is logged so you can branch from it.",
};

/** What a run inherits from its workspace and cannot change. */
export function InheritedConfig({ summary }: { summary: WorkspaceSummary }) {
  const setup = setupFor(summary.runs);
  const items = Array.from(
    new Set(
      [
        summary.sealed ? "Seal active" : null,
        setup.purpose ? `Purpose: ${setup.purpose}` : null,
        ...setup.locks,
      ].filter((v): v is string => Boolean(v && v.trim())),
    ),
  );
  return (
    <div className="flex gap-3 rounded-xl border border-teal-500/25 bg-teal-500/5 p-3.5">
      <Lock aria-hidden className={`mt-0.5 size-4 shrink-0 ${dswTone.dataIcon}`} />
      <div className="flex min-w-0 flex-col gap-0.5 text-xs">
        <b className="font-medium text-sm">Inherited configuration</b>
        <p className="text-muted-foreground leading-relaxed">
          {items.join(" · ") || "Dataset, purpose, outcome and seal come from the workspace."} This run cannot change
          these.
        </p>
      </div>
    </div>
  );
}

/** Horizontal 3-step stepper matching StartRunDialog & CreateWorkspaceDialog. */
export function RunWizardStepper({
  step,
  disabled,
  onMove,
}: {
  step: number;
  disabled?: boolean;
  onMove: (to: number) => void;
}) {
  return (
    <ol className="flex gap-3 border-b">
      {RUN_WIZARD_STEPS.map((stepLabel, i) => {
        const clickable = i < step && !disabled;
        const inner = (
          <>
            <span
              className={cn(
                "grid size-5 shrink-0 place-items-center rounded-full border font-mono font-semibold text-[11px] transition-colors",
                i < step && "border-foreground bg-foreground text-background",
                i === step && "border-foreground",
              )}
            >
              {i < step ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className="step-label truncate">{stepLabel}</span>
            <motion.span
              className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-foreground"
              initial={false}
              animate={{ scaleX: i <= step ? 1 : 0 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            />
          </>
        );
        return (
          <li
            key={stepLabel}
            className={cn(
              "relative min-w-0 flex-1 pb-3 text-[13px]",
              i === step ? "font-medium text-foreground" : "text-muted-foreground",
              i > step && "max-sm:[&_.step-label]:hidden",
            )}
          >
            {clickable ? (
              <button
                type="button"
                onClick={() => onMove(i)}
                className="flex w-full cursor-pointer items-center gap-2 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {inner}
              </button>
            ) : (
              <div className="flex items-center gap-2">{inner}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * 3-step run wizard (Input & goal → Review mode → Plan & start) aligned with CreateWorkspaceDialog & StartRunDialog.
 * Works both inside NewRunSheet (dialog mode) and standalone on FirstRunView.
 */
export function NewRunForm({
  projectId,
  summary,
  dataset,
  canWrite,
  initialGoal = "",
  showVersion = true,
  inDialog = false,
  step: controlledStep,
  dir: controlledDir,
  onMove: controlledMove,
  onCancel,
  onDone,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  canWrite: boolean;
  initialGoal?: string;
  showVersion?: boolean;
  inDialog?: boolean;
  step?: number;
  dir?: number;
  onMove?: (to: number) => void;
  onCancel?: () => void;
  onDone?: () => void;
}) {
  const [internalStep, setInternalStep] = useState(0);
  const [internalDir, setInternalDir] = useState(1);
  const [goal, setGoal] = useState(initialGoal);
  const [mode, setMode] = useState<AgentMode>("together");
  const [chosen, setChosen] = useState<string | null>(null);
  const [versionOpen, setVersionOpen] = useState(false);
  const { start, busy } = useStartRun(projectId);

  const step = controlledStep ?? internalStep;
  const dir = controlledDir ?? internalDir;
  const move = (to: number) => {
    if (controlledMove) {
      controlledMove(to);
      return;
    }
    setInternalDir(to > internalStep ? 1 : -1);
    setInternalStep(to);
  };

  const versions = dataset.versions;
  const latest = versions[0];
  const versionId = chosen ?? summary.versionId ?? latest?.id ?? null;
  const picked = versions.find((v) => v.id === versionId);
  const versionLabel = picked ? `v${picked.version_number} · ${picked.original_filename}` : "Workspace dataset";
  const active = summary.runs.find((run) => run.state === "active" || run.state === "waiting");
  const nextOutput = `published v${summary.runs.filter((run) => run.handedOff).length + 1}`;
  const plan = planRun(mode, nextOutput);
  const modeLabel = MODES[MODE_OPTIONS.find((o) => o.mode === mode)?.key ?? "light"].label;
  const stopCount = plan.steps.filter((s) => s.stop).length;
  const isBusy = busy !== "";

  const handleNext = () => {
    if (step === 0 && !goal.trim()) {
      toast.warning("Describe what this run should achieve.");
      return;
    }
    move(step + 1);
  };

  const begin = async () => {
    if (!goal.trim()) return void toast.warning("Describe what this run should achieve.");
    if (!versionId) return void toast.warning("This workspace has no dataset version to read yet.");
    if (active) {
      enqueueRun(projectId, { workspaceId: summary.home.id, goal: goal.trim(), mode, versionId, versionLabel });
      toast.info("Run queued", { description: `It starts when Run ${active.tag} ends.` });
      onDone?.();
      return;
    }
    const id = await start({ workspaceId: summary.home.id, goal: goal.trim(), mode, versionId, versionLabel });
    if (id) onDone?.();
  };

  const body = (
    <AnimatePresence mode="wait" initial={false} custom={dir}>
      <motion.div
        key={step}
        custom={dir}
        initial={{ opacity: 0, x: dir * 18 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: dir * -18 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col gap-4.5"
      >
        {step === 0 && (
          <>
            <FieldGroup>
              {showVersion && (
                <Field>
                  <FieldLabel htmlFor="run-version">Input version</FieldLabel>
                  <Popover modal open={versionOpen} onOpenChange={setVersionOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        id="run-version"
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={versionOpen}
                        disabled={!canWrite || isBusy || (versions.length === 0 && !summary.versionId)}
                        className="w-full justify-between font-normal"
                      >
                        <span className="truncate">{versionLabel}</span>
                        <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" aria-hidden />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
                      <Command>
                        <CommandInput placeholder="Search versions…" />
                        <CommandList className="max-h-56">
                          <CommandEmpty>No matching version.</CommandEmpty>
                          <CommandGroup>
                            {versions.map((version, index) => {
                              const label = `v${version.version_number} · ${version.original_filename}${
                                index === 0 ? " (latest)" : ""
                              }`;
                              return (
                                <CommandItem
                                  key={version.id}
                                  value={label}
                                  data-checked={versionId === version.id}
                                  onSelect={() => {
                                    setChosen(version.id);
                                    setVersionOpen(false);
                                  }}
                                >
                                  <span className="truncate">{label}</span>
                                </CommandItem>
                              );
                            })}
                            {versions.length === 0 && summary.versionId && (
                              <CommandItem
                                value="Workspace dataset version"
                                data-checked={versionId === summary.versionId}
                                onSelect={() => {
                                  setChosen(summary.versionId);
                                  setVersionOpen(false);
                                }}
                              >
                                <span className="truncate">Workspace dataset version</span>
                              </CommandItem>
                            )}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                  <FieldDescription>
                    Only versions of {dataset.info?.datasetName ?? "this workspace's dataset"}. Another dataset needs a
                    new workspace.
                  </FieldDescription>
                </Field>
              )}

              <Field>
                <FieldLabel htmlFor="run-goal">What should this run achieve?</FieldLabel>
                <Textarea
                  id="run-goal"
                  value={goal}
                  rows={3}
                  autoFocus
                  disabled={!canWrite || isBusy}
                  onChange={(event) => setGoal(event.target.value)}
                  placeholder="For example: profile columns, diagnose missingness and outliers, clean anomalies, and assemble the data card."
                />
              </Field>
            </FieldGroup>

            <InheritedConfig summary={summary} />

            {active && (
              <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
                Run {active.tag} is still active. A new run waits in the queue and starts automatically when it ends.
              </p>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <Field>
              <FieldLabel id="run-mode-label">How often should the agent stop and ask you?</FieldLabel>
              <RadioGroup
                aria-labelledby="run-mode-label"
                value={mode}
                onValueChange={(value) => setMode(value as AgentMode)}
                disabled={!canWrite || isBusy}
                className="grid gap-2"
              >
                {MODE_OPTIONS.map((option) => {
                  const optionStops = planRun(option.mode, nextOutput).steps.filter((s) => s.stop).length;
                  return (
                    <label
                      key={option.mode}
                      htmlFor={`run-mode-${option.mode}`}
                      className={cn(
                        "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                        mode === option.mode && "border-foreground ring-1 ring-foreground",
                      )}
                    >
                      <RadioGroupItem
                        id={`run-mode-${option.mode}`}
                        value={option.mode}
                        className="row-span-2 mt-0.5"
                      />
                      <span className="flex items-center gap-2 font-semibold text-sm">
                        {MODES[option.key].label}
                        {option.recommended && (
                          <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[11px] text-muted-foreground">
                            Recommended
                          </span>
                        )}
                        <span className="ml-auto font-mono font-normal text-[11px] text-muted-foreground">
                          {optionStops ? `${optionStops} stop${optionStops > 1 ? "s" : ""}` : "0 stops"}
                        </span>
                      </span>
                      <span className="text-muted-foreground text-xs leading-snug">{MODE_DETAIL[option.mode]}</span>
                    </label>
                  );
                })}
              </RadioGroup>
            </Field>

            <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
              <span>
                In <strong className="font-medium text-foreground">{modeLabel}</strong> mode, the agent stops at{" "}
                <strong className="font-medium text-foreground">{stopCount} of 7 phases</strong>.
              </span>
              <span>You can switch modes mid-run.</span>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border/70 bg-muted/25 px-3.5 py-2.5 text-xs">
              <span className="text-muted-foreground">
                Input: <strong className="font-mono font-medium text-foreground">{versionLabel}</strong>
              </span>
              <span className="text-muted-foreground">
                Mode: <strong className="font-medium text-foreground">{modeLabel}</strong>
              </span>
              <span className="text-muted-foreground">
                Output: <strong className="font-medium text-foreground">{plan.output}</strong>
              </span>
              <p className="w-full pt-0.5 font-medium text-foreground text-sm leading-snug">{goal.trim()}</p>
            </div>

            {active && (
              <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
                Run {active.tag} is still active. This run will wait in the queue and start automatically when it ends.
              </p>
            )}

            <section aria-label="Run plan" className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-foreground">7-phase execution plan</span>
                <span className="text-muted-foreground">
                  {stopCount ? `${stopCount} checkpoint${stopCount > 1 ? "s" : ""}` : "Runs straight through"}
                </span>
              </div>

              <ol className="divide-y rounded-xl border bg-card px-3.5">
                {plan.steps.map((s, index) => {
                  const displayTitle = s.title === "Verify" ? "Validate" : s.title;
                  return (
                    <li key={s.key} className="flex items-center gap-3 py-2 text-xs">
                      <span className="w-5 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {String(index + 3).padStart(2, "0")}
                      </span>
                      <span className="min-w-0 flex-1 font-medium text-foreground">{displayTitle}</span>
                      {s.stop ? (
                        <Badge
                          variant="secondary"
                          className="h-5 bg-amber-500/15 text-[10.5px] text-amber-800 dark:text-amber-300"
                        >
                          <Flag data-icon="inline-start" className="size-3" />
                          Stops for you
                        </Badge>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Runs on its own</span>
                      )}
                    </li>
                  );
                })}
              </ol>

              {plan.risky.length > 0 && (
                <ul className="flex flex-col gap-1 pt-1 text-[11.5px] text-muted-foreground">
                  {plan.risky.map((line) => (
                    <li key={line}>· {line}</li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </motion.div>
    </AnimatePresence>
  );

  const footer = (
    <div
      className={cn(
        "flex flex-row items-center gap-2.5 border-t bg-muted/40 py-3.5 sm:justify-between",
        inDialog ? "px-5.5" : "rounded-b-xl px-5",
      )}
    >
      {step === 0 ? (
        onCancel ? (
          <Button type="button" variant="outline" disabled={isBusy} onClick={onCancel}>
            Cancel
          </Button>
        ) : (
          <span />
        )
      ) : (
        <Button type="button" variant="outline" disabled={isBusy} onClick={() => move(step - 1)}>
          Back
        </Button>
      )}
      <span className="ml-auto text-muted-foreground text-xs max-sm:hidden">
        Step {step + 1} of {RUN_WIZARD_STEPS.length}
      </span>
      {step < RUN_WIZARD_STEPS.length - 1 ? (
        <Button type="button" disabled={!canWrite || isBusy} onClick={handleNext}>
          Next: {RUN_WIZARD_STEPS[step + 1]}
          <ArrowRight />
        </Button>
      ) : (
        <Button type="button" disabled={!canWrite || isBusy} onClick={() => void begin()}>
          {isBusy ? <Spinner data-icon="inline-start" /> : <Play data-icon="inline-start" />}
          {busy || (active ? "Queue run" : "Start run")}
        </Button>
      )}
    </div>
  );

  if (inDialog) {
    return (
      <>
        <div className="min-h-[300px] flex-1 overflow-y-auto overflow-x-hidden px-5.5 py-5">{body}</div>
        {footer}
      </>
    );
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border bg-card">
      <div className="px-5 pt-4">
        <RunWizardStepper step={step} disabled={isBusy} onMove={move} />
      </div>
      <div className="px-5 py-5">{body}</div>
      {footer}
    </div>
  );
}
