import { useId, useState } from "react";

import { Flag } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import type { StageGateAnswer } from "@/lib/api/services/fetch-runs";
import type { DatasetGate } from "@/lib/run-stream/dataset-model";

import { GateFrame } from "../gate-frame";

export function RunGate({
  gate,
  open,
  canWrite,
  disabled,
  onOpen,
  onLater,
  onAnswer,
}: {
  gate: DatasetGate;
  open: boolean;
  canWrite: boolean;
  disabled: boolean;
  onOpen: () => void;
  onLater: () => void;
  onAnswer: (answer: StageGateAnswer) => void;
}) {
  const id = useId();
  const [choice, setChoice] = useState(
    gate.options.some((option) => option.id === gate.recommended) ? (gate.recommended ?? "") : "",
  );
  const [note, setNote] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const question = gate.kind === "question";
  const text = note.trim();
  const title = gate.header ?? (question ? "Dataset decision" : "Review Dataset output");
  const onMinimize = (minimized: boolean) => (minimized ? onLater() : onOpen());
  function submit() {
    const params = gate.selection ? { [gate.selection.key]: selected } : undefined;
    onAnswer({
      ...(question ? { action: "answer" as const, option_id: choice } : { action: "approve" as const }),
      ...(text ? { text } : {}),
      ...(params ? { params } : {}),
      ...(gate.digest ? { gate_digest: gate.digest } : {}),
    });
  }
  return (
    <GateFrame
      title={title}
      detail={`Dataset · ${gate.researcherDecision ? "Researcher decision" : "Your decision"}`}
      badge={canWrite ? "Your turn" : "Awaiting a decision"}
      minimizedLabel={canWrite ? "Waiting for you:" : "Awaiting a decision:"}
      reopenLabel={canWrite ? "Answer" : "View"}
      minimized={!open}
      onMinimize={onMinimize}
    >
      {(header) => (
        <>
          <div className="flex flex-col gap-3.5 overflow-y-auto px-5 pt-4.5 pb-4 text-sm">
            {header}
            <p className="whitespace-pre-wrap break-words leading-relaxed">{gate.prompt}</p>
            {!!gate.blocks?.length && (
              <p className="text-muted-foreground text-xs">
                Waiting for your answer · {gate.blocks.join(", ").replaceAll("_", " ")}
              </p>
            )}
            {question && gate.options.length > 0 && (
              <RadioGroup aria-label={title} value={choice} onValueChange={setChoice} disabled={!canWrite || disabled}>
                {gate.options.map((option, index) => {
                  const inputId = `${id}-option-${index}`;
                  return (
                    <FieldLabel key={option.id} htmlFor={inputId} className="whitespace-normal">
                      <Field orientation="horizontal">
                        <RadioGroupItem id={inputId} aria-labelledby={`${inputId}-label`} value={option.id} />
                        <FieldContent>
                          <FieldTitle id={`${inputId}-label`}>{option.label}</FieldTitle>
                          {option.description && <FieldDescription>{option.description}</FieldDescription>}
                        </FieldContent>
                      </Field>
                    </FieldLabel>
                  );
                })}
              </RadioGroup>
            )}
            {gate.selection && gate.selection.ids.length > 0 && (
              <fieldset className="rounded-lg border p-3" disabled={!canWrite || disabled}>
                <legend className="px-1 font-medium text-xs">Choose what to carry forward</legend>
                <div className="grid gap-2">
                  {gate.selection.ids.map((item) => (
                    <FieldLabel className="flex items-center" key={item}>
                      <Checkbox
                        checked={selected.includes(item)}
                        onCheckedChange={(checked) =>
                          setSelected((previous) =>
                            checked ? [...previous, item] : previous.filter((entry) => entry !== item),
                          )
                        }
                      />
                      <span className="break-all">{item}</span>
                    </FieldLabel>
                  ))}
                </div>
              </fieldset>
            )}
            {choice === "other" && (
              <Field>
                <FieldLabel htmlFor={`${id}-answer`}>Your answer</FieldLabel>
                <Textarea
                  id={`${id}-answer`}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={!canWrite || disabled}
                  maxLength={4000}
                />
              </Field>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-background/60 px-5 py-3">
            <p className="text-muted-foreground text-xs">
              Later closes this sheet. The Platform keeps the decision open.
            </p>
            <div className="flex w-full shrink-0 justify-end gap-2 sm:w-auto">
              <Button variant="ghost" onClick={onLater}>
                Later
              </Button>
              {canWrite && (
                <Button
                  disabled={
                    disabled ||
                    (question && (!choice || (choice === "other" && !text))) ||
                    Boolean(gate.selection?.ids.length && !selected.length)
                  }
                  onClick={submit}
                >
                  {question ? "Submit answer" : "Approve"}
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </GateFrame>
  );
}
