import { ArrowRight, Check, Circle, Flag } from "lucide-react";

import { Button } from "@/components/ui/button";
import { canAcceptDataset, type DatasetState, words } from "@/lib/run-stream/dataset-model";

import { Pane, Signal } from "./scene-ui";
import { SCREENS } from "./screens";

export function WhyStopped({ state }: { state: DatasetState }) {
  const gate = state.gate;
  if (!gate && state.status !== "COMPLETED") return null;
  const decision = state.decisions.find((item) => item.id === gate?.id);
  const title = gate?.header ?? SCREENS.find((step) => step.key === (gate?.screen ?? "review"))?.label;
  return (
    <div className="flex min-w-0 items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
      <Flag className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
      <div className="min-w-0 break-words">
        <b>Why we stopped</b> · {title}
        {!gate && <p>The reviewed card needs a stage acceptance before handoff.</p>}
        {gate?.action && <p className="text-muted-foreground">{words(gate.action)}</p>}
        {gate && decision?.reason && decision.reason !== gate.prompt && (
          <p className="text-muted-foreground">{decision.reason}</p>
        )}
        {gate && decision?.blocked && (
          <p className="flex items-start gap-1">
            <ArrowRight className="mt-0.5 size-3.5 shrink-0" /> Waiting for this answer · {decision.blocked}
          </p>
        )}
      </div>
    </div>
  );
}

export function Acceptance({
  state,
  canWrite,
  disabled,
  onAccept,
  onGate,
}: {
  state: DatasetState;
  canWrite: boolean;
  disabled: boolean;
  onAccept: () => void;
  onGate: () => void;
}) {
  const accepted = state.status === "ACCEPTED";
  const reviewReady = state.status === "COMPLETED" || accepted;
  const checklist = [
    ["Resolve any open Dataset decisions", reviewReady && !state.gate],
    ["Finish the Dataset stage", reviewReady],
    ["Accept the Dataset stage", accepted],
  ] as const;
  return (
    <Pane
      title="Stage handoff"
      description={accepted ? undefined : "Accept the stage to pass its published data card forward."}
    >
      <div className="flex flex-col items-start gap-3">
        <ul className="flex flex-col gap-2" aria-label="Handoff checklist">
          {checklist.map(([label, met]) => (
            <li key={label} className="flex items-start gap-2 text-sm">
              {met ? (
                <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
              ) : (
                <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <span>
                {label}
                <span className="sr-only">{met ? " · Done" : " · Pending"}</span>
              </span>
            </li>
          ))}
        </ul>
        {state.gate && (
          <Button variant="outline" size="sm" onClick={onGate}>
            Review open decision
          </Button>
        )}
        {accepted ? (
          <Signal tone="good">Accepted</Signal>
        ) : (
          canWrite && (
            <Button disabled={disabled || !canAcceptDataset(state)} onClick={onAccept}>
              Accept stage
            </Button>
          )
        )}
      </div>
    </Pane>
  );
}
