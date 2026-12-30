import type { ApprovalStep } from "./timeline-reducer";
import { stepKindLabel } from "./workflow/phase-5-treat/treat-model";

const number = new Intl.NumberFormat("en-US");
const counted = (count: number, one: string) => `${number.format(count)} ${count === 1 ? one : `${one}s`}`;

function stepName(kind: string | null): string {
  const name = kind ? stepKindLabel(kind) : "Cleaning step";
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** What one cleaning step does to the data the researcher can see, in a few words. */
export function stepEffect(step: ApprovalStep): string {
  if (step.rowsDropped) return `Removes ${counted(step.rowsDropped, "row")}`;
  if (step.cellsChanged) {
    const rows = step.rowsChanged ? ` in ${counted(step.rowsChanged, "row")}` : "";
    return `Changes ${counted(step.cellsChanged, "value")}${rows}`;
  }
  if (step.rowsChanged) return `Changes ${counted(step.rowsChanged, "row")}`;
  return "Changes nothing you can see";
}

/** The steps one approval covers: each with its columns and its measured effect. */
export function ApprovalSteps({ steps }: { steps: readonly ApprovalStep[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <ol className="divide-y rounded-lg border bg-background text-xs">
        {steps.map((step, index) => (
          <li key={step.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2">
            <div className="min-w-0">
              <p className="font-medium text-foreground">
                {index + 1}. {stepName(step.kind)}
              </p>
              {step.columns && <p className="break-words text-muted-foreground">{step.columns}</p>}
            </div>
            <span className="font-medium text-foreground tabular-nums">{stepEffect(step)}</span>
          </li>
        ))}
      </ol>
      <p className="text-[11px] text-muted-foreground">
        Counted on the rows you can see. Any rows kept aside go through the same steps.
      </p>
    </div>
  );
}
