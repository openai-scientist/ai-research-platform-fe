import { useState } from "react";

import { Flag } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/field";
import type { DatasetState } from "@/lib/run-stream/dataset-model";

import { GateFrame } from "../gate-frame";
import { SCREENS } from "./screens";

/** The decision the run waits on, in one line under the step header; the answer panel holds the rest. */
export function WhyStopped({ state, onOpen }: { state: DatasetState; onOpen?: () => void }) {
  const gate = state.gate;
  if (!gate) return null;
  const title = gate.header ?? SCREENS.find((step) => step.key === gate.screen)?.label ?? "Decision";
  const ask =
    gate.prompt
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean)
      ?.replace(/^Decision:\s*/i, "")
      .replace(/\s*The data shows:.*$/i, "") ?? "";
  return (
    <div className="flex min-w-0 items-center gap-2 border-amber-500 border-l-2 py-0.5 pl-2.5 text-sm">
      <Flag className="size-3.5 shrink-0 text-amber-700" aria-hidden />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-medium">Waiting for you · {title}</span>
        {ask && <span className="text-muted-foreground"> — {ask}</span>}
      </p>
      {onOpen && (
        <Button size="xs" variant="outline" className="shrink-0" onClick={onOpen}>
          Answer
        </Button>
      )}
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
