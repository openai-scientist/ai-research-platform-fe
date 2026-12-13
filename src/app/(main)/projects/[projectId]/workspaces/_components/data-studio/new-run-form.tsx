"use client";

import { useState } from "react";

import { Check, Flag, Lock } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { AgentMode } from "@/lib/api/services/dsw";

import { MODES } from "../../../_components/run-studio/run-meta";
import { setupFor } from "./run-adapter";
import { useStartRun } from "./use-start-run";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { enqueueRun, planRun } from "./workspace-adapter";
import type { WorkspaceSummary } from "./workspace-model";

const MODE_OPTIONS: readonly { mode: AgentMode; key: keyof typeof MODES }[] = [
  { mode: "guided", key: "copilot" },
  { mode: "together", key: "light" },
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
  const locks = setup.locks;
  return (
    <div className="flex gap-3 rounded-lg border bg-muted/40 p-3">
      <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-col gap-1 text-xs">
        <b className="font-medium text-sm">Inherited configuration</b>
        <p className="text-muted-foreground">
          {[summary.sealed ? "Seal active" : null, setup.purpose ? `Purpose: ${setup.purpose}` : null, ...locks]
            .filter(Boolean)
            .join(" · ") || "Dataset, purpose, outcome and seal come from the workspace."}{" "}
          This run cannot change these.
        </p>
      </div>
    </div>
  );
}

/**
 * Goal, review mode and plan for a new run. Used by the New run sheet and the first-run page.
 * While another run is active the run joins the queue (adapter) instead of starting.
 */
export function NewRunForm({
  projectId,
  summary,
  dataset,
  canWrite,
  initialGoal = "",
  showVersion = true,
  onDone,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  canWrite: boolean;
  initialGoal?: string;
  showVersion?: boolean;
  onDone?: () => void;
}) {
  const [goal, setGoal] = useState(initialGoal);
  const [mode, setMode] = useState<AgentMode>("together");
  const [chosen, setChosen] = useState<string | null>(null);
  const [planned, setPlanned] = useState(false);
  const { start, busy } = useStartRun(projectId);

  const versions = dataset.versions;
  const latest = versions[0];
  const versionId = chosen ?? summary.versionId ?? latest?.id ?? null;
  const picked = versions.find((v) => v.id === versionId);
  const versionLabel = picked ? `v${picked.version_number} · ${picked.original_filename}` : "the workspace dataset";
  const active = summary.runs.find((run) => run.state === "active" || run.state === "waiting");
  const nextOutput = `published v${summary.runs.filter((run) => run.handedOff).length + 1}`;
  const plan = planned ? planRun(mode, nextOutput) : null;

  const generate = () => {
    if (!goal.trim()) return void toast.warning("Describe what this run should achieve.");
    setPlanned(true);
  };
  const begin = async () => {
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

  return (
    <div className="flex flex-col gap-5">
      <FieldGroup>
        {showVersion && (
          <Field>
            <FieldLabel htmlFor="run-version">Input version</FieldLabel>
            <Select value={versionId ?? undefined} onValueChange={setChosen} disabled={!canWrite || busy !== ""}>
              <SelectTrigger id="run-version" className="w-full">
                <SelectValue placeholder="No version available" />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  {versions.map((version, index) => (
                    <SelectItem key={version.id} value={version.id}>
                      v{version.version_number} · {version.original_filename}
                      {index === 0 ? " (latest)" : ""}
                    </SelectItem>
                  ))}
                  {versions.length === 0 && summary.versionId && (
                    <SelectItem value={summary.versionId}>Workspace dataset version</SelectItem>
                  )}
                </SelectGroup>
              </SelectContent>
            </Select>
            <FieldDescription>
              Only versions of {dataset.info?.datasetName ?? "this workspace's dataset"}. Another dataset needs a new
              workspace.
            </FieldDescription>
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="run-goal">What should this run achieve?</FieldLabel>
          <Textarea
            id="run-goal"
            value={goal}
            rows={3}
            disabled={!canWrite || busy !== ""}
            onChange={(event) => {
              setGoal(event.target.value);
              setPlanned(false);
            }}
            placeholder="For example: standardize the macro variables and check collinearity."
          />
        </Field>
        <Field>
          <FieldLabel id="run-mode-label">Review mode</FieldLabel>
          <RadioGroup
            aria-labelledby="run-mode-label"
            value={mode}
            onValueChange={(value) => {
              setMode(value as AgentMode);
              setPlanned(false);
            }}
            disabled={!canWrite || busy !== ""}
          >
            {MODE_OPTIONS.map((option) => (
              <Label
                key={option.mode}
                htmlFor={`run-mode-${option.mode}`}
                className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-foreground"
              >
                <RadioGroupItem id={`run-mode-${option.mode}`} value={option.mode} className="mt-0.5" />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium text-sm">{MODES[option.key].label}</span>
                  <span className="font-normal text-muted-foreground text-xs">{MODE_DETAIL[option.mode]}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </Field>
      </FieldGroup>

      <InheritedConfig summary={summary} />

      {active && (
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
          Run {active.tag} is still active. A new run waits in the queue and starts when it ends.
        </p>
      )}

      {plan && (
        <section aria-label="Run plan" className="flex flex-col gap-3 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="font-medium text-sm">Run plan</b>
            <span className="text-muted-foreground text-xs">{plan.estimate} (placeholder estimate)</span>
          </div>
          <ol className="flex flex-col gap-1.5">
            {plan.steps.map((step, index) => (
              <li key={step.key} className="flex items-center gap-2 text-sm">
                <span className="w-4 text-muted-foreground text-xs tabular-nums">{index + 1}</span>
                <span className="min-w-0 flex-1">{step.title}</span>
                {step.stop ? (
                  <Badge variant="secondary" className="bg-amber-500/15 text-amber-800 dark:text-amber-300">
                    <Flag data-icon="inline-start" />
                    Stops for you
                  </Badge>
                ) : (
                  <span className="text-muted-foreground text-xs">Runs on its own</span>
                )}
              </li>
            ))}
          </ol>
          {plan.risky.length > 0 && (
            <ul className="flex flex-col gap-1 border-t pt-2 text-muted-foreground text-xs">
              {plan.risky.map((line) => (
                <li key={line}>Risky step · {line}</li>
              ))}
            </ul>
          )}
          <p className="border-t pt-2 text-xs">
            Expected output: <b className="font-medium">{plan.output}</b>
          </p>
        </section>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {!plan ? (
          <Button onClick={generate} disabled={!canWrite || busy !== ""}>
            Generate run plan
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={() => setPlanned(false)} disabled={busy !== ""}>
              Edit
            </Button>
            <Button onClick={() => void begin()} disabled={!canWrite || busy !== ""}>
              {busy ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
              {busy || (active ? "Queue run" : "Start run")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
