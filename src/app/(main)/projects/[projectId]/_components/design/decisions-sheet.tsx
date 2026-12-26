"use client";

import { type Dispatch, type ReactNode, type SetStateAction, useState } from "react";

import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Decisions, Design, Deviation, Protocol } from "@/lib/api/services/fetch-design";

import { changedSections, type SectionKey, savedWithPlan } from "./decision-sections";
import { DecisionsStep, type Draft, draftOf, InputsStep } from "./design-decisions";
import { ValidationStep } from "./design-plan";
import { RobustnessScene } from "./design-scenes";
import { MechanismForm, SubgroupForm } from "./design-stream";

const COPY: Record<SectionKey, { title: string; note: string }> = {
  compared: { title: "What is estimated, in whom", note: "The aim, the population, the outcome and the metric." },
  matters: {
    title: "When the answer is yes",
    note: "The smallest difference that matters, where it comes from, and your forecast.",
  },
  columns: { title: "Which columns, and why", note: "What the models read or take into account." },
  known: { title: "What you knew before", note: "What you had seen of these data before this plan." },
  checks: { title: "Is it robust", note: "Leave a check out only with a reason." },
  standard: {
    title: "Which rows, and how they are split",
    note: "Each change needs a reason and is recorded at once.",
  },
  missing: { title: "Missing data", note: "Why values are missing, in your words." },
  subgroups: { title: "Subgroups", note: "Declared before any result, at most three." },
};

interface DecisionsSheetProps {
  /** The part being changed; null when the panel is closed. */
  section: SectionKey | null;
  /** Closed without saving: what was typed is dropped. */
  onClose(): void;
  design: Design;
  protocol: Protocol;
  standard: Parameters<typeof DecisionsStep>[0]["standard"];
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft>>;
  saving: boolean;
  savingDeviations: boolean;
  onSave(): void;
  onDeviate(deviations: Deviation[]): void;
}

/** Changes what one part of the plan already holds. A decision still missing is asked by the gate instead. */
export function DecisionsSheet({
  section,
  onClose,
  design,
  protocol,
  standard,
  draft,
  setDraft,
  saving,
  savingDeviations,
  onSave,
  onDeviate,
}: DecisionsSheetProps) {
  // the part stays while the panel slides out
  const [shown, setShown] = useState<SectionKey>("compared");
  if (section && section !== shown) setShown(section);
  const changed = changedSections(draftOf(design).decisions, draft.decisions).length > 0;
  const set = (patch: Partial<Decisions>) => setDraft((x) => ({ ...x, decisions: { ...x.decisions, ...patch } }));
  const step = (part: "S1" | "S2" | "S3" | "S4" | "S5") => (
    <DecisionsStep design={design} standard={standard} draft={draft} setDraft={setDraft} editable part={part} />
  );
  const body: Record<SectionKey, () => ReactNode> = {
    compared: () => (
      <>
        <InputsStep design={design} draft={draft} setDraft={setDraft} editable facts={false} />
        {step("S1")}
      </>
    ),
    matters: () => step("S5"),
    columns: () => (
      <>
        {step("S2")}
        {["compare_methods", "ablation"].includes(design.question.question_type) && step("S4")}
      </>
    ),
    known: () => step("S3"),
    missing: () => <MechanismForm draft={draft} set={set} />,
    subgroups: () => <SubgroupForm design={design} draft={draft} set={set} />,
    checks: () => (
      <RobustnessScene
        protocol={protocol}
        decisions={draft.decisions}
        editable
        onChange={(forksOff) => set({ forks_off: forksOff })}
      />
    ),
    standard: () => <ValidationStep protocol={protocol} editable saving={savingDeviations} onDeviate={onDeviate} />,
  };
  // a slip outside the panel must not drop what was typed: Cancel and the cross say so on purpose
  const hold = (event: Event) => {
    if (changed) event.preventDefault();
  };

  return (
    <Sheet open={section !== null} onOpenChange={(open) => !open && onClose()}>
      {/* the sheet's own side rules set the width, so they are the ones to replace */}
      <SheetContent
        side="right"
        className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:w-[90vw] data-[side=right]:sm:max-w-2xl"
        onInteractOutside={hold}
        onEscapeKeyDown={hold}
      >
        <SheetHeader className="border-b px-5 py-4 pr-12">
          <SheetTitle>{COPY[shown].title}</SheetTitle>
          <SheetDescription>{COPY[shown].note}</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain p-5">{body[shown]()}</div>
        {savedWithPlan(shown) && (
          <SheetFooter className="flex-row flex-wrap items-center justify-end gap-2 border-t px-5 py-3">
            <Button variant="ghost" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={saving || !changed} onClick={onSave}>
              {saving ? "Building again…" : "Save and build again"}
              {!saving && <ArrowRight data-icon="inline-end" />}
            </Button>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
