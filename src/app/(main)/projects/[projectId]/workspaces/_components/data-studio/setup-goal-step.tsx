"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import {
  ChartNoAxesColumn,
  ChartNoAxesCombined,
  CheckCircle2,
  ChevronRight,
  Clock3,
  EyeOff,
  ScanSearch,
  Sparkles,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { SetupColumnsStep } from "./setup-columns-step";
import type { SetupFlow } from "./setup-flow";
import { SetupFooter } from "./setup-footer";
import { SetupLocksStep } from "./setup-locks-step";
import { SetupOutcomeSelector } from "./setup-outcome-selector";
import { dswTone } from "./studio-tone";

export function SetupGoalStep({
  flow,
  canWrite,
  slot,
  sample,
  onAskSteward,
}: {
  flow: SetupFlow;
  canWrite: boolean;
  slot: HTMLElement | null;
  sample?: boolean;
  onAskSteward?: () => void;
}) {
  const selection = flow.picked ?? (flow.choice ? flow.selectionOf(flow.choice) : null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [searchPreview, setSearchPreview] = useState("");
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const mooc = sample && flow.choice?.id === "demo-0";
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <section className="flex min-w-0 flex-col gap-1">
        <h2
          id="goal-title"
          ref={heading}
          tabIndex={-1}
          className="font-heading font-semibold text-xl tracking-tight outline-none"
        >
          What do you want to learn?
        </h2>
        {flow.datasetName && (
          <p className="truncate text-muted-foreground text-sm" title={flow.datasetName}>
            {flow.datasetName}
            {selection && ` · v${selection.versionNumber}`}
          </p>
        )}
      </section>
      <div className="grid min-w-0 gap-6 @3xl:grid-cols-[minmax(0,1fr)_minmax(16rem,32%)]">
        <div className="flex min-w-0 flex-col gap-5">
          <FieldGroup>
            <fieldset aria-labelledby="goal-title" className="m-0 min-w-0 divide-y border-x-0 border-y p-0">
              {(["explore", "predict"] as const).map((intent) => {
                const chosen = flow.intentChosen && flow.intent === intent;
                return (
                  <Button
                    key={intent}
                    type="button"
                    variant="ghost"
                    aria-pressed={chosen}
                    disabled={!canWrite}
                    onClick={() => {
                      if (flow.intent !== intent) {
                        flow.setOutcome("");
                        flow.setLocks([]);
                        flow.invalidateChecks();
                        if (flow.step === 4) flow.setStep(1);
                      }
                      flow.setIntent(intent);
                      flow.setIntentChosen(true);
                    }}
                    className={cn(
                      "h-auto w-full justify-start gap-3 whitespace-normal rounded-none px-2 py-3 text-left",
                      intent === "explore" ? "aria-pressed:bg-teal-500/10" : "aria-pressed:bg-sky-500/10",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-8 shrink-0 place-items-center rounded-md border",
                        intent === "explore" ? dswTone.data : dswTone.analysis,
                      )}
                    >
                      {intent === "explore" ? <ScanSearch aria-hidden /> : <ChartNoAxesCombined aria-hidden />}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="font-medium">
                        {intent === "explore" ? "Explore what happened" : "Predict a result"}
                      </span>
                      <span className="font-normal text-muted-foreground text-sm">
                        {mooc
                          ? intent === "explore"
                            ? "Compare study habits of learners who finished and those who stopped."
                            : "Estimate which learners will finish the course."
                          : intent === "explore"
                            ? "Compare patterns across your data."
                            : "Estimate a result for each observation."}
                      </span>
                    </span>
                    {chosen && (
                      <CheckCircle2
                        aria-hidden
                        className={intent === "explore" ? dswTone.dataIcon : dswTone.analysisIcon}
                      />
                    )}
                  </Button>
                );
              })}
            </fieldset>
            {flow.intentChosen && flow.intent === "predict" && (
              <SetupOutcomeSelector flow={flow} sample={sample} canWrite={canWrite} />
            )}
          </FieldGroup>
          <Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FieldLabel htmlFor="setup-purpose">Research question (optional)</FieldLabel>
              {onAskSteward && (
                <Button variant="ghost" size="sm" disabled={!canWrite} onClick={onAskSteward}>
                  <Sparkles data-icon="inline-start" className={dswTone.analysisIcon} /> Help me decide
                </Button>
              )}
            </div>
            <Textarea
              id="setup-purpose"
              rows={3}
              className="min-h-20 resize-none"
              value={flow.purpose}
              onChange={(event) => flow.setPurpose(event.target.value)}
              disabled={!canWrite}
              placeholder="What would you like to learn?"
            />
          </Field>
        </div>
        <aside aria-label="Column options" className="flex min-w-0 flex-col gap-2 @3xl:border-l @3xl:pl-5">
          <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">Columns</h3>
          <div className="divide-y border-y">
            <Dialog>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={!flow.checksComplete}
                  className="h-auto w-full min-w-0 justify-start gap-3 whitespace-normal rounded-none px-2 py-3 text-left hover:bg-sky-500/10"
                >
                  <ChartNoAxesColumn aria-hidden className={dswTone.analysisIcon} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span>Column profile</span>
                    <span className="font-normal text-muted-foreground text-xs">
                      {flow.checksComplete ? "Field types and missing values." : "Available after data checks."}
                    </span>
                  </span>
                  {flow.checksComplete ? (
                    <ChevronRight aria-hidden className="text-muted-foreground" />
                  ) : (
                    <Clock3 aria-hidden className="text-muted-foreground" />
                  )}
                </Button>
              </DialogTrigger>
              <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-2xl">
                <DialogHeader>
                  <DialogTitle>Column profile</DialogTitle>
                  <DialogDescription>Available fields and measurements from the checks.</DialogDescription>
                </DialogHeader>
                <div className="min-h-0 overflow-y-auto">
                  <SetupColumnsStep flow={flow} checked slot={null} />
                </div>
              </DialogContent>
            </Dialog>
            <Dialog>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto w-full min-w-0 justify-start gap-3 whitespace-normal rounded-none px-2 py-3 text-left hover:bg-amber-500/10"
                >
                  <EyeOff aria-hidden className={dswTone.attentionIcon} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      Column exclusions
                      {flow.locks.length > 0 && (
                        <Badge variant="secondary" className={dswTone.attention}>
                          {flow.locks.length}
                        </Badge>
                      )}
                    </span>
                    <span className="font-normal text-muted-foreground text-xs">
                      Local only. Runs ignore these exclusions.
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="text-muted-foreground" />
                </Button>
              </DialogTrigger>
              <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-xl">
                <DialogHeader>
                  <DialogTitle>Optional column exclusions</DialogTitle>
                  <DialogDescription>These choices are stored locally and not enforced by runs yet.</DialogDescription>
                </DialogHeader>
                <div className="min-h-0 overflow-y-auto">
                  <SetupLocksStep flow={flow} slot={null} sample={sample} />
                </div>
              </DialogContent>
            </Dialog>
          </div>
          {flow.checksComplete && (
            <p
              className={cn(
                "text-xs",
                flow.readErrors === null
                  ? "text-muted-foreground"
                  : flow.readErrors
                    ? dswTone.attentionIcon
                    : dswTone.completeIcon,
              )}
            >
              Checks finished{flow.readErrors === null ? " · details unavailable" : ` · ${flow.readErrors} read errors`}
            </p>
          )}
        </aside>
      </div>
      <Dialog
        open={flow.step === 4 && !flow.outcome}
        onOpenChange={(open) => {
          if (!open) flow.setStep(1);
        }}
      >
        <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{sample ? "Sample workspace preview" : "Read-only workspace preview"}</DialogTitle>
            <DialogDescription>
              All rows remain available. Review the checked fields without reserving test data.
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Search preview columns"
            placeholder="Search columns"
            value={searchPreview}
            onChange={(event) => setSearchPreview(event.target.value)}
          />
          <ul className="min-h-0 overflow-y-auto divide-y">
            {flow.columns
              .filter((column) => column.name.toLowerCase().includes(searchPreview.toLowerCase()))
              .map((column) => (
                <li key={column.name} className="flex justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 wrap-anywhere">{column.name}</span>
                  <span className="shrink-0 text-muted-foreground text-xs">{column.type ?? "—"}</span>
                </li>
              ))}
          </ul>
        </DialogContent>
      </Dialog>
      <SetupFooter
        slot={slot}
        back={{ onClick: () => flow.setStep(0) }}
        status={
          flow.intentChosen
            ? flow.outcome
              ? `Outcome: ${flow.outcome}`
              : flow.intent === "predict"
                ? "Choose a result to continue"
                : "Explore patterns"
            : "Choose what you would like to do"
        }
        primary={{
          label:
            flow.intentChosen && flow.intent === "explore"
              ? "Open workspace preview"
              : flow.intentChosen
                ? "Review test data"
                : "Continue",
          disabled:
            !canWrite ||
            !flow.intentChosen ||
            flow.checking ||
            (!selection && !flow.checksComplete) ||
            (flow.intent === "predict" && !flow.outcome),
          onClick: () => {
            if (selection) void flow.runChecks(selection);
            else if (flow.checksComplete) flow.setStep(4);
          },
        }}
      />
    </div>
  );
}
