"use client";
import { useState } from "react";

import { ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import type { SetupFlow } from "./setup-flow";
import { dswTone } from "./studio-tone";

const friendly = (name: string, mooc: boolean) =>
  mooc && name === "completed"
    ? "Course completion"
    : mooc && name === "final_quiz_score_zero_coded"
      ? "Final quiz score"
      : name.replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase());
export function SetupOutcomeSelector({
  flow,
  sample,
  canWrite,
}: {
  flow: SetupFlow;
  sample?: boolean;
  canWrite: boolean;
  onAsk?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const names =
    flow.picked?.columnNames ?? flow.choice?.latest_version?.column_names ?? flow.columns.map((column) => column.name);
  const mooc = Boolean(sample && flow.choice?.id === "demo-0");
  const preferred = [
    "completed",
    "final_quiz_score_zero_coded",
    "assignment_score",
    "satisfaction_score",
    "would_recommend",
    "quiz_average_score",
  ];
  const matches = names.filter((name) =>
    name.toLowerCase().replace(/_/g, " ").includes(search.toLowerCase().replace(/_/g, " ")),
  );
  const choices = [
    ...preferred.filter((name) => names.includes(name)),
    ...names.filter(
      (name) => !preferred.includes(name) && /(^|_)(score|outcome|result|completed|rating)(_|$)/i.test(name),
    ),
  ].slice(0, 4);
  const select = (name: string) => {
    if (flow.outcome !== name) {
      flow.setLocks([]);
      flow.invalidateChecks();
      if (flow.step === 4) flow.setStep(1);
    }
    flow.setOutcome(name);
    setOpen(false);
  };
  return (
    <section className="flex flex-col gap-3" aria-label="Choose a result">
      <div>
        <h3 className="font-semibold text-base">What do you want to predict?</h3>
        <p className="mt-1 text-muted-foreground text-sm">
          We compare predictions with the recorded result to see how accurate they are.
        </p>
      </div>
      {flow.outcome ? (
        <div className="flex items-center justify-between gap-3 border-y bg-sky-500/10 px-2 py-2.5">
          <p className="min-w-0 text-sm">
            Predict <strong>{friendly(flow.outcome, mooc).toLowerCase()}</strong>.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              flow.setOutcome("");
              if (flow.step === 4) flow.setStep(1);
            }}
          >
            Change
          </Button>
        </div>
      ) : (
        choices.length > 0 && (
          <div className="divide-y border-y">
            {choices.map((name) => (
              <Button
                key={name}
                type="button"
                variant="ghost"
                disabled={!canWrite}
                onClick={() => select(name)}
                className="h-auto w-full justify-between rounded-none px-2 py-3 text-left hover:bg-sky-500/10 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>{friendly(name, mooc)}</span>
                <ChevronRight aria-hidden className={`size-4 shrink-0 ${dswTone.analysisIcon}`} />
              </Button>
            ))}
          </div>
        )
      )}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          if (!value) setSearch("");
        }}
      >
        <DialogTrigger asChild>
          <Button
            variant={choices.length === 0 && !flow.outcome ? "outline" : "ghost"}
            size="sm"
            className="w-fit"
            disabled={!canWrite}
          >
            {choices.length === 0 && !flow.outcome
              ? `Choose a column (${names.length})`
              : `Browse all columns (${names.length})`}
          </Button>
        </DialogTrigger>
        <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Choose a result</DialogTitle>
            <DialogDescription>Search the columns in your selected data.</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            aria-label="Search outcome columns"
            placeholder="Search columns"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="min-h-0 divide-y overflow-y-auto">
            {matches.map((name) => (
              <Button
                key={name}
                type="button"
                variant="ghost"
                disabled={!canWrite}
                onClick={() => select(name)}
                className="flex h-auto w-full min-w-0 flex-col items-start rounded-none px-2 py-3 text-left"
              >
                <span className="wrap-anywhere">{friendly(name, mooc)}</span>
                <span className="wrap-anywhere font-normal text-muted-foreground text-xs">
                  {name}
                  {flow.columns.find((column) => column.name === name)?.type
                    ? ` · ${flow.columns.find((column) => column.name === name)?.type}`
                    : ""}
                </span>
              </Button>
            ))}
            {!matches.length && <p className="py-4 text-muted-foreground text-sm">No columns match.</p>}
          </div>
        </DialogContent>
      </Dialog>
      {sample && flow.outcome === "completed" && (
        <p className="text-muted-foreground text-xs">Sample: 62% completed, 38% did not complete.</p>
      )}
    </section>
  );
}
