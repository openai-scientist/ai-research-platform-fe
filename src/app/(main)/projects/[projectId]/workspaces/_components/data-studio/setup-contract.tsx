"use client";

import { Check, Circle, GitBranch, Lock, Send, Table2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { STATUS_TONE } from "../../../_components/run-studio/run-meta";
import type { SetupFlow } from "./setup-flow";
import { SETUP_STEPS } from "./setup-wizard";
import { formatCount } from "./workspace-model";

const LOCKED = [
  { label: "Runs", icon: Table2 },
  { label: "Versions", icon: GitBranch },
  { label: "Handoffs", icon: Send },
] as const;

function Row({ label, value }: { label: string; value: React.ReactNode | null }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className={value ? "break-words text-[13px]" : "text-muted-foreground text-[13px]"}>
        {value ?? "Not decided yet"}
      </dd>
    </div>
  );
}

/** The workspace contract as a draft: the three steps with their real state, and what has been decided so far. */
export function SetupContract({ flow, done }: { flow: SetupFlow; done: boolean }) {
  const readDone = flow.step > 1 || done || (flow.step === 1 && !flow.checking && flow.columns.length > 0);
  const stepDone = [flow.step > 0 || done, readDone, done];
  const stepNow = done ? -1 : flow.step;
  const version = flow.picked?.versionNumber ?? flow.choice?.latest_version?.version_number;
  const decided = flow.step > 0 || done;
  const schemaKnown = readDone && flow.columns.length > 0;
  const sealValue =
    flow.sealedElsewhere && flow.step === 2
      ? `Inherited from ${flow.sealedElsewhere.name}`
      : done
        ? flow.sealed?.inheritedFrom
          ? `Inherited from ${flow.sealed.inheritedFrom}`
          : `${flow.method === "none" ? "No holdout" : `${flow.holdout}% holdout, ${flow.method.replace("_", " ")}`}`
        : null;
  return (
    <section aria-label="Workspace contract" className="flex flex-col gap-3">
      <h2 className="flex items-center justify-between px-2 pt-2 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
        Workspace contract
        <Badge variant="outline" className="font-normal normal-case tracking-normal">
          {done ? "Locked" : "Draft"}
        </Badge>
      </h2>
      <ol aria-label="Setup checklist" className="flex flex-col gap-0.5 px-1">
        {SETUP_STEPS.map((item, index) => {
          const finished = stepDone[index];
          const current = stepNow === index;
          return (
            <li
              key={item.label}
              aria-current={current ? "step" : undefined}
              className="flex items-center gap-2.5 rounded-md px-2 py-1.5 aria-[current=step]:bg-accent"
            >
              <span aria-hidden className="grid size-4 place-items-center">
                {finished ? (
                  <Check className="size-4 text-emerald-600 dark:text-emerald-400" />
                ) : current ? (
                  <PulseDot className={STATUS_TONE.running.dot} />
                ) : (
                  <Circle className="size-3.5 text-muted-foreground" />
                )}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-[13px]">{item.label}</span>
                <span className="text-[11px] text-muted-foreground">
                  {finished ? "Done" : current ? "In progress" : "Not started"}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <dl className="flex flex-col gap-2.5 border-t px-2 pt-3">
        <Row
          label="Dataset"
          value={decided && flow.datasetName ? `${flow.datasetName}${version ? ` · v${version}` : ""}` : null}
        />
        <Row
          label="Schema"
          value={
            schemaKnown
              ? `${flow.columns.length} columns · ${formatCount(flow.rows)} rows · ${flow.readErrors === null ? "read errors not reported" : `${flow.readErrors} read errors`}`
              : null
          }
        />
        <Row label="Outcome" value={flow.outcome || null} />
        <Row label="Seal" value={sealValue} />
        <Row
          label="Locks"
          value={
            flow.locks.length ? (
              <ul className="flex flex-col gap-0.5">
                {flow.locks.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            ) : null
          }
        />
      </dl>
      <div className="flex flex-col gap-0.5 border-t pt-2">
        <h2 className="px-2 pt-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">Workspace</h2>
        {LOCKED.map((item) => (
          <Tooltip key={item.label}>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-disabled="true"
                className="justify-start text-muted-foreground opacity-70 hover:bg-transparent hover:text-muted-foreground"
                onClick={(event) => event.preventDefault()}
              >
                <item.icon data-icon="inline-start" />
                {item.label}
                <Lock aria-hidden className="ml-auto size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Available after the seal</TooltipContent>
          </Tooltip>
        ))}
      </div>
    </section>
  );
}
