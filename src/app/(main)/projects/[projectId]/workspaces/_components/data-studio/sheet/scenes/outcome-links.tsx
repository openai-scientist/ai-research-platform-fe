import { cn } from "cn";

import { WorkspaceAskButton } from "../../../workspace-ask";
import type { OutcomeEvidence, OutcomeLink } from "../finding-summary";
import { formatMaybeInt, SceneSectionBox } from "./scene-shared";

const SCALES: Record<OutcomeLink["measure"], string | null> = {
  rho: "ρ (Spearman correlation) runs from -1 to 1, and 0 is no link",
  epsilon: "ε² (difference between groups) runs from 0 to 1, and 0 is no link",
  v: "V (Cramér's V, link between categories) runs from 0 to 1, and 0 is no link",
  other: null,
};
const SYMBOLS: Record<OutcomeLink["measure"], string> = { rho: "ρ", epsilon: "ε²", v: "V", other: "" };

function linkWords({ linked, measure, strength, value }: OutcomeLink): string {
  if (!linked) return "No clear link";
  const how =
    measure === "rho"
      ? value > 0
        ? "both rise together"
        : "one rises as the other falls"
      : measure === "other"
        ? "more than chance alone gives"
        : "it differs between the groups";
  return strength ? `${strength} · ${how}` : how.replace(/^\w/, (c) => c.toUpperCase());
}

/** What the run itself recorded about every column and the outcome, on all exploration rows. */
export function OutcomeLinks({ evidence, confirmLater }: { evidence: OutcomeEvidence; confirmLater: boolean }) {
  const { outcome, rows, links, notCompared } = evidence;
  const scales = [...new Set(links.map((link) => SCALES[link.measure]))].filter(
    (text): text is string => text !== null,
  );
  return (
    <SceneSectionBox
      ariaLabel={`Relation of each column to ${outcome}`}
      title={`How each column relates to ${outcome}`}
      subtitle={[
        rows ? `Read on ${formatMaybeInt(rows)} exploration rows.` : null,
        confirmLater
          ? "A link is not a cause, and it only counts as tested once it holds on the rows kept aside."
          : "A link is not a cause, and none of these has been tested on new data.",
      ]
        .filter(Boolean)
        .join(" ")}
      action={
        <WorkspaceAskButton
          label="Ask about these links"
          focus={{ kind: "phase", label: "Explore", detail: `How each column relates to ${outcome}` }}
        />
      }
    >
      <ul className="flex flex-col divide-y divide-border/60">
        {links.map((link) => {
          const size = Math.min(1, Math.abs(link.value));
          const shown = link.measure === "rho" ? link.value : Math.max(0, link.value);
          return (
            <li
              key={link.column}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 py-2.5 text-xs @2xl:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_16rem_3.5rem]"
            >
              <span className="truncate font-medium text-foreground" title={link.column}>
                {link.column}
              </span>
              <span className="text-right font-mono text-[11px] text-muted-foreground tabular-nums @2xl:order-last">
                {SYMBOLS[link.measure]} {shown.toFixed(2)}
              </span>
              <span className="col-span-2 h-2 overflow-hidden rounded-full bg-muted @2xl:col-span-1" aria-hidden="true">
                <span
                  data-dsw-bar="left"
                  className={cn(
                    "block h-full rounded-full",
                    link.linked ? "bg-teal-600/80 dark:bg-teal-400/80" : "bg-muted-foreground/40",
                  )}
                  style={{ width: `${size * 100}%` }}
                />
              </span>
              <span className={cn("col-span-2 @2xl:col-span-1", !link.linked && "text-muted-foreground")}>
                {linkWords(link)}
              </span>
            </li>
          );
        })}
      </ul>
      {(scales.length > 0 || notCompared.length > 0) && (
        <div className="flex flex-col gap-1 border-border/60 border-t pt-2.5 text-[11px] text-muted-foreground leading-relaxed [overflow-wrap:anywhere]">
          {scales.length > 0 && <p>How to read the numbers: {scales.join(". ")}.</p>}
          {notCompared.length > 0 && (
            <p>
              Not compared:{" "}
              {notCompared.map(({ column, reason }) => (reason ? `${column} (${reason})` : column)).join(", ")}
            </p>
          )}
        </div>
      )}
    </SceneSectionBox>
  );
}
