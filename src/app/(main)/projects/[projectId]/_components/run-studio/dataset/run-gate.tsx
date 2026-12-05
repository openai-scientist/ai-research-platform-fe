import { useId, useMemo, useState } from "react";

import { cn } from "cn";
import { ChevronDown } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import type { StageGateAnswer } from "@/lib/api/services/fetch-runs";
import type { DatasetGate } from "@/lib/run-stream/dataset-model";

import { GateFrame } from "../gate-frame";
import { type ParsedGatePrompt, parseGatePrompt, splitBulletLead } from "../gate-prompt";

const VISIBLE_BULLETS = 4;

function PromptBullet({ text }: { text: string }) {
  const { lead, body } = splitBulletLead(text);
  return (
    <li className="grid grid-cols-[6px_minmax(0,1fr)] items-start gap-2.5 text-muted-foreground text-xs leading-relaxed">
      <span aria-hidden className="mt-1.5 size-1.5 rounded-full bg-muted-foreground/50" />
      <span className="min-w-0 break-words">
        {lead ? (
          <>
            <span className="font-medium text-foreground">{lead}:</span> {body}
          </>
        ) : (
          body
        )}
      </span>
    </li>
  );
}

function GatePromptBody({
  parsed,
  raw,
  showSectionLabels,
}: {
  parsed: ParsedGatePrompt;
  raw: string;
  showSectionLabels: boolean;
}) {
  const [notesOpen, setNotesOpen] = useState(false);
  const visibleBullets = parsed.bullets.slice(0, VISIBLE_BULLETS);
  const extraBullets = parsed.bullets.slice(VISIBLE_BULLETS);

  if (!parsed.paragraphs.length && !parsed.bullets.length) {
    return raw ? <p className="whitespace-pre-wrap break-words leading-relaxed">{raw}</p> : null;
  }

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      {parsed.paragraphs.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          {showSectionLabels && (
            <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">Summary</h4>
          )}
          {parsed.paragraphs.map((paragraph, index) => (
            <p key={index} className="break-words text-sm leading-relaxed">
              {paragraph}
            </p>
          ))}
        </section>
      )}
      {parsed.bullets.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-2">
            <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">Notes & limits</h4>
            <Badge variant="secondary">{parsed.bullets.length}</Badge>
          </div>
          <ul className="flex flex-col gap-2">
            {visibleBullets.map((bullet, index) => (
              <PromptBullet key={`visible-${index}`} text={bullet} />
            ))}
          </ul>
          {extraBullets.length > 0 && (
            <Collapsible open={notesOpen} onOpenChange={setNotesOpen} className="flex flex-col gap-2">
              <CollapsibleContent>
                <ul className="flex flex-col gap-2">
                  {extraBullets.map((bullet, index) => (
                    <PromptBullet key={`extra-${index}`} text={bullet} />
                  ))}
                </ul>
              </CollapsibleContent>
              <CollapsibleTrigger asChild>
                <Button type="button" variant="ghost" size="sm" className="w-fit self-start px-2">
                  <ChevronDown
                    data-icon="inline-start"
                    className={cn("transition-transform", notesOpen && "rotate-180")}
                  />
                  {notesOpen
                    ? "Show fewer notes"
                    : `Show ${extraBullets.length} more ${extraBullets.length === 1 ? "note" : "notes"}`}
                </Button>
              </CollapsibleTrigger>
            </Collapsible>
          )}
        </section>
      )}
    </div>
  );
}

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
  const parsed = useMemo(() => parseGatePrompt(gate.prompt), [gate.prompt]);
  const hasControls = (question && gate.options.length > 0) || Boolean(gate.selection?.ids.length);
  const twoColumns = parsed.isLong && hasControls;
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

  const decisionControls = (
    <>
      {!!gate.blocks?.length && (
        <p className="text-muted-foreground text-xs">
          Waiting for your answer · {gate.blocks.join(", ").replaceAll("_", " ")}
        </p>
      )}
      {question && gate.options.length > 0 && (
        <RadioGroup aria-label={title} value={choice} onValueChange={setChoice} disabled={!canWrite || disabled}>
          {gate.options.map((option, index) => {
            const inputId = `${id}-option-${index}`;
            const isDefault = option.id === gate.recommended;
            const isNeutralDefault =
              option.id === "other" ||
              (gate.action === "dataset.confirm_codes" && ["one_by_one", "unknown"].includes(option.id));
            const label = isDefault ? option.label.replace(/\s*\(recommended\)\s*$/i, "") : option.label;
            return (
              <FieldLabel key={option.id} htmlFor={inputId} className="whitespace-normal">
                <Field orientation="horizontal">
                  <RadioGroupItem id={inputId} aria-labelledby={`${inputId}-label`} value={option.id} />
                  <FieldContent>
                    <FieldTitle id={`${inputId}-label`} className="flex-wrap gap-x-2 gap-y-1">
                      <span>{label}</span>
                      {isDefault && <Badge variant="secondary">{isNeutralDefault ? "Default" : "Recommended"}</Badge>}
                    </FieldTitle>
                    {option.description && <FieldDescription>{option.description}</FieldDescription>}
                  </FieldContent>
                </Field>
              </FieldLabel>
            );
          })}
        </RadioGroup>
      )}
      {gate.selection && gate.selection.ids.length > 0 && (
        <FieldSet className="rounded-lg border p-3" disabled={!canWrite || disabled}>
          <FieldLegend variant="label" className="px-1 text-xs">
            Choose what to carry forward
          </FieldLegend>
          <div className="flex flex-col gap-2">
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
        </FieldSet>
      )}
      {(choice === "other" ||
        choice === "reject" ||
        choice === "send_back" ||
        choice === "flag_note" ||
        choice === "add_note") && (
        <Field>
          <FieldLabel htmlFor={`${id}-answer`}>
            {choice === "other"
              ? "Your answer"
              : choice === "flag_note" || choice === "add_note"
                ? "Your note for the data card"
                : "What should the agent change?"}
          </FieldLabel>
          <Textarea
            id={`${id}-answer`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            disabled={!canWrite || disabled}
            maxLength={4000}
            placeholder={
              choice === "other"
                ? "Write your answer for the agent…"
                : choice === "flag_note" || choice === "add_note"
                  ? "Write a constraint or caveat to record before continuing…"
                  : "Describe what to change before the agent tries again…"
            }
          />
        </Field>
      )}
    </>
  );

  return (
    <GateFrame
      title={title}
      detail={`Dataset · ${gate.researcherDecision ? "Researcher decision" : "Your decision"}`}
      badge={canWrite ? "Your turn" : "Awaiting a decision"}
      minimizedLabel={canWrite ? "Waiting for you:" : "Awaiting a decision:"}
      reopenLabel={canWrite ? "Answer" : "View"}
      minimized={!open}
      onMinimize={onMinimize}
      wide={twoColumns}
    >
      {(header) => (
        <>
          <div className="flex shrink-0 flex-col gap-2 border-b px-5 pt-4 pb-3">{header}</div>
          {twoColumns ? (
            <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto text-sm md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
              <div className="flex min-h-0 flex-col gap-3.5 px-5 py-4 md:overflow-y-auto md:border-r">
                <GatePromptBody parsed={parsed} raw={gate.prompt} showSectionLabels />
              </div>
              <div className="flex min-h-0 flex-col gap-3.5 border-t bg-muted/20 px-5 py-4 md:overflow-y-auto md:border-t-0">
                <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">Your decision</h4>
                {decisionControls}
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-4 text-sm">
              <GatePromptBody parsed={parsed} raw={gate.prompt} showSectionLabels={false} />
              {decisionControls}
            </div>
          )}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t bg-background/60 px-5 py-3">
            <p className="text-muted-foreground text-xs">
              Later hides this panel. The Platform keeps the decision open.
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
