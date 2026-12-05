import { useState } from "react";

import { ArrowRight, Flag } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/field";
import { type DatasetState, words } from "@/lib/run-stream/dataset-model";

import { GateFrame } from "../gate-frame";
import { SCREENS } from "./screens";

export function WhyStopped({ state }: { state: DatasetState }) {
  const gate = state.gate;
  if (!gate) return null;
  const decision = state.decisions.find((item) => item.id === gate?.id);
  const title = gate?.header ?? SCREENS.find((step) => step.key === (gate?.screen ?? "review"))?.label;
  return (
    <div className="flex min-w-0 items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
      <Flag className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
      <div className="min-w-0 break-words">
        <b>Why we stopped</b> · {title}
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

export function DatasetHandoff({
  selection,
  disabled,
  onAccept,
}: {
  selection: DatasetState["selection"];
  disabled: boolean;
  onAccept: (ids: string[]) => void;
}) {
  const [minimized, setMinimized] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const choices = selection?.ids ?? [];
  const chosen = choices.filter((id) => selected.includes(id));
  return (
    <GateFrame
      title="Accept the Dataset stage"
      detail="Dataset · Stage handoff"
      reopenLabel="Review"
      minimized={minimized}
      onMinimize={setMinimized}
    >
      {(header) => (
        <>
          <div className="flex flex-col gap-3.5 overflow-y-auto px-5 pt-4.5 pb-4 text-sm">
            {header}
            <p>The Dataset stage is complete. Accept it to pass the reviewed Data Card to Hypothesis.</p>
            {choices.length > 0 && (
              <fieldset className="flex flex-col gap-2 rounded-lg border p-3" disabled={disabled}>
                <legend className="px-1 font-medium text-xs">Choose what to carry forward</legend>
                {choices.map((id) => (
                  <FieldLabel key={id} className="flex items-center gap-2">
                    <Checkbox
                      checked={chosen.includes(id)}
                      onCheckedChange={(checked) =>
                        setSelected((previous) =>
                          checked ? [...previous, id] : previous.filter((item) => item !== id),
                        )
                      }
                    />
                    <span className="break-all">{id}</span>
                  </FieldLabel>
                ))}
              </fieldset>
            )}
          </div>
          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Button variant="ghost" onClick={() => setMinimized(true)}>
              Later
            </Button>
            <Button disabled={disabled || Boolean(choices.length && !chosen.length)} onClick={() => onAccept(chosen)}>
              Accept stage
            </Button>
          </div>
        </>
      )}
    </GateFrame>
  );
}
