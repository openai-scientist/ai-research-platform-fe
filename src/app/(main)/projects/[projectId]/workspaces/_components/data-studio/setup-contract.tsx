"use client";

import { Check, Circle, ClipboardList, Lock } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Badge } from "@/components/ui/badge";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { STATUS_TONE } from "../../../_components/run-studio/run-meta";
import type { SetupFlow } from "./setup-flow";
import { dswTone } from "./studio-tone";
import { formatCount } from "./workspace-model";

const STRATEGY_TEXT = {
  random: "Random",
  stratified: "Stratified",
  group: "Grouped",
  time: "By time",
} as const;

function Row({ label, value }: { label: string; value: React.ReactNode | null }) {
  const reduced = useReducedMotion();
  if (value == null) return null;
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-3 px-3.5 py-2.5 text-xs">
      <dt className="text-muted-foreground">{label}</dt>
      <dd
        title={typeof value === "string" ? value : undefined}
        className="min-w-0 wrap-anywhere font-medium text-foreground"
      >
        <motion.span
          key={typeof value === "string" ? value : "empty"}
          initial={reduced ? false : { opacity: 0.55 }}
          animate={{ opacity: 1 }}
          transition={{ duration: reduced ? 0 : 0.2 }}
        >
          {value}
        </motion.span>
      </dd>
    </div>
  );
}

/** The workspace contract as a draft: real setup readiness and live decisions. */
export function SetupContract({
  flow,
  done,
  embedded = false,
}: {
  flow: SetupFlow;
  done: boolean;
  embedded?: boolean;
}) {
  const readDone = flow.checksComplete || done;
  const datasetReady = done || Boolean(flow.picked || flow.datasetName);
  const goalReady = done || (datasetReady && flow.intentChosen && (flow.intent === "explore" || Boolean(flow.outcome)));
  const checklist = [
    { label: "Dataset", finished: datasetReady, current: !datasetReady },
    { label: "Goal", finished: goalReady, current: datasetReady && !goalReady },
    {
      label: flow.intent === "predict" ? "Checks & seal" : "Checks",
      finished: readDone,
      current: datasetReady && goalReady && !readDone,
    },
  ];
  const version = flow.picked?.versionNumber ?? flow.choice?.latest_version?.version_number;
  const schemaKnown = readDone && flow.columns.length > 0;
  let seal: string | null = null;
  if (flow.sealedElsewhere && flow.step === 4) seal = `Inherited from ${flow.sealedElsewhere.name}`;
  else if (flow.sealed?.inheritedFrom) seal = `Inherited from ${flow.sealed.inheritedFrom}`;
  else if (done || flow.step === 4) {
    seal = flow.outcome
      ? `${STRATEGY_TEXT[flow.strategy]}${flow.splitColumn ? ` on ${flow.splitColumn}` : ""}, ${flow.holdout}%${done ? "" : " (draft)"}`
      : "No test set reserved";
  }

  return (
    <section
      aria-label="Workspace contract"
      className={embedded ? "flex flex-col gap-3.5" : "flex flex-col gap-3.5 px-4 pb-4"}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {done ? (
            <Lock aria-hidden className={`size-4 shrink-0 ${dswTone.completeIcon}`} />
          ) : (
            <ClipboardList aria-hidden className={`size-4 shrink-0 ${dswTone.dataIcon}`} />
          )}
          <h3 className="font-semibold text-sm">{done ? "Locked contract" : "Workspace contract"}</h3>
        </div>
        <Badge variant="secondary" className={`h-5 px-2 text-[11px] ${done ? dswTone.complete : ""}`}>
          {done ? "Sealed" : "Draft"}
        </Badge>
      </div>

      <div className="overflow-hidden rounded-xl bg-card ring-1 ring-border">
        <ol aria-label="Setup checklist" className="divide-y">
          {checklist.map((item) => (
            <li
              key={item.label}
              aria-current={item.current ? "step" : undefined}
              className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs"
            >
              <span aria-hidden className="grid size-4 place-items-center">
                {item.finished ? (
                  <Check className={`size-3.5 ${dswTone.completeIcon}`} />
                ) : item.current ? (
                  <PulseDot className={STATUS_TONE.running.dot} />
                ) : (
                  <Circle className="size-3 text-muted-foreground" />
                )}
              </span>
              <span
                className={
                  item.current
                    ? "font-medium text-foreground"
                    : item.finished
                      ? "text-foreground"
                      : "text-muted-foreground"
                }
              >
                {item.label}
              </span>
              <span
                className={`ml-auto font-medium ${item.finished ? dswTone.completeIcon : item.current ? dswTone.analysisIcon : "text-muted-foreground"}`}
              >
                {item.finished ? "Ready" : item.current ? "Next" : "Pending"}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="overflow-hidden rounded-xl bg-card ring-1 ring-border">
        <dl className="divide-y empty:hidden">
          <Row
            label="Dataset"
            value={flow.datasetName ? `${flow.datasetName}${version ? ` · v${version}` : ""}` : "Not selected yet"}
          />
          <Row
            label="Goal"
            value={
              datasetReady
                ? flow.intent === "predict"
                  ? flow.outcome
                    ? `Predict ${flow.outcome}`
                    : "Predict (target needed)"
                  : "Explore patterns"
                : null
            }
          />
          <Row label="Question" value={flow.purpose.trim() || null} />
          <Row
            label="Schema"
            value={
              schemaKnown
                ? `${flow.columns.length} cols · ${formatCount(flow.rows)} rows${flow.readErrors === null ? "" : ` · ${flow.readErrors} read errors`}`
                : null
            }
          />
          <Row label="Seal" value={seal} />
          <Row
            label="Exclusions"
            value={flow.locks.length ? `${flow.locks.length} selected` : readDone ? "None" : null}
          />
        </dl>
        <div className="border-t bg-muted/25 px-3.5 py-2 text-[11px] text-muted-foreground">
          {done
            ? "Every run in this workspace inherits this contract."
            : "Locked automatically once checks and seal finish."}
        </div>
      </div>
    </section>
  );
}
