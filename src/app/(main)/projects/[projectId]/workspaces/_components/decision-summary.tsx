import type { ReactNode } from "react";

import { cn } from "cn";
import { Check, TriangleAlert } from "lucide-react";

/** A line of an answer; `warn` has to be weighed before the yes, `good` is settled. */
export type BriefLine = string | { text: string; tone: "good" | "warn" };

export interface BriefAnswer {
  ask: string;
  /** The answer, a line for each thing it says. */
  says: BriefLine[];
  /** What the answer is read on, in a quieter line. */
  note?: string;
}

export interface DecisionBrief {
  answers: BriefAnswer[];
  /** What happens after the yes, and whether it can be taken back. */
  after: string;
}

/** What a Project Manager reads before saying yes, as the questions they would ask and a short answer to each. */
export function DecisionSummary({
  brief,
  decided = false,
  yes = "approved",
  className,
  children,
}: {
  brief: DecisionBrief;
  /** The yes was given: what follows it is no longer news. */
  decided?: boolean;
  /** The yes still missing: an approved request waits to be accepted. */
  yes?: "approved" | "accepted";
  className?: string;
  /** Shown under the answers, over what follows. */
  children?: ReactNode;
}) {
  return (
    <section
      aria-label="Before you decide"
      className={cn("flex flex-col gap-3.5 rounded-xl border border-border/80 bg-card p-4 text-[13.5px]", className)}
    >
      <dl className="flex flex-col gap-3.5">
        {brief.answers.map(({ ask, says, note }) => (
          <div key={ask} className="flex flex-col gap-1">
            <dt className="text-muted-foreground text-xs">{ask}</dt>
            {says.map((line) =>
              typeof line === "string" ? (
                <dd key={line} className="font-medium text-foreground leading-snug [overflow-wrap:anywhere]">
                  {line}
                </dd>
              ) : (
                <dd key={line.text}>
                  <Marked tone={line.tone}>{line.text}</Marked>
                </dd>
              ),
            )}
            {note && <dd className="text-muted-foreground text-xs leading-snug [overflow-wrap:anywhere]">{note}</dd>}
          </div>
        ))}
      </dl>
      {children}
      {!decided && (
        <p className="border-t pt-2.5 text-muted-foreground text-xs leading-relaxed">
          <span className="font-medium text-foreground/85">Once {yes}: </span>
          {brief.after}
        </p>
      )}
    </section>
  );
}

/** Words marked for the eye: amber has to be weighed, teal is settled. The icon says it without the colour. */
export function Marked({ tone, children }: { tone: "good" | "warn"; children: ReactNode }) {
  const Icon = tone === "warn" ? TriangleAlert : Check;
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-start gap-1.5 rounded-md px-2 py-1 font-medium leading-snug",
        tone === "warn"
          ? "bg-amber-500/15 text-amber-950 dark:text-amber-100"
          : "bg-teal-500/10 text-teal-900 dark:text-teal-100",
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 size-3.5 shrink-0",
          tone === "warn" ? "text-amber-700 dark:text-amber-300" : "text-teal-700 dark:text-teal-400",
        )}
        aria-hidden
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </span>
  );
}

/** What could make the result wrong or weak, the same for whoever signs and whoever approves. */
export function WeakPoints({ lines }: { lines: readonly string[] }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg bg-amber-500/10 p-2.5 text-[13px]">
      <h3 className="font-medium text-amber-900 text-xs dark:text-amber-200">Weak points to weigh</h3>
      <Lines
        lines={lines}
        icon={<TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />}
      />
    </div>
  );
}

function Lines({ lines, icon }: { lines: readonly string[]; icon: ReactNode }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {lines.map((line) => (
        <li key={line} className="flex items-start gap-2 text-foreground/90 leading-snug">
          {icon}
          <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
        </li>
      ))}
    </ul>
  );
}
