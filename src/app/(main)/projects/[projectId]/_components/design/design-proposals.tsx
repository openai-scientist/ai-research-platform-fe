"use client";

import { Check, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Design } from "@/lib/api/services/fetch-design";

import { proposalWhy } from "./design-decisions";
import { decisionLabel, words } from "./design-labels";

type Proposal = Design["suggestions"][number];

const text = (v: unknown): string | null => {
  if (typeof v === "string") return words(v);
  if (typeof v === "number") return String(v);
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  for (const key of ["label", "column", "event"]) if (typeof o[key] === "string") return o[key];
  return null;
};

/** A proposed value as a person reads it; null when the decision's name already says it, or no short words do. */
export function proposalValue(field: string, value: unknown): string | null {
  if (typeof value === "boolean") return value ? null : "No";
  if (field === "population" && typeof value === "string") return value;
  if (field === "groups" && value && typeof value === "object") {
    const g = value as { a_label?: string; b_label?: string };
    return g.a_label && g.b_label ? `${g.a_label} against ${g.b_label}` : null;
  }
  if (Array.isArray(value)) {
    const said = value.map(text);
    return said.length > 0 && said.every(Boolean) ? said.join(", ") : null;
  }
  return text(value);
}

/** The assistant's proposals the plan does not hold yet. The hypothesis's own are offered where each is decided. */
export function openProposals(design: Pick<Design, "suggestions" | "decisions">): Proposal[] {
  const now = (design.decisions ?? {}) as unknown as Record<string, unknown>;
  return design.suggestions.filter(
    (s) => !s.by?.startsWith("input:") && JSON.stringify(now[s.field] ?? null) !== JSON.stringify(s.value ?? null),
  );
}

/** Under the assistant's answer: what it proposed, each used with one press. */
export function AssistantProposals({
  proposals,
  saving,
  onUse,
}: {
  proposals: readonly Proposal[];
  saving: boolean;
  onUse(field: string, value: unknown): void;
}) {
  if (!proposals.length) return null;
  return (
    <section aria-label="Proposed changes" className="mx-3 mt-3 flex max-h-64 flex-col gap-2 overflow-y-auto">
      {proposals.map((p) => {
        const value = proposalValue(p.field, p.value);
        return (
          <article key={p.field} className="flex flex-col gap-1.5 rounded-xl bg-blue-500/8 p-3 text-sm">
            <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
              <Sparkles className="size-3.5 text-blue-600 dark:text-blue-400" aria-hidden />
              Proposed change, not in the plan yet
            </span>
            <span className="font-medium">
              {decisionLabel(p.field)}
              {value ? `: ${value}` : ""}
            </span>
            {p.why && <span className="line-clamp-3 text-muted-foreground text-xs">{proposalWhy(p.why)}</span>}
            <Button size="sm" className="w-fit self-end" disabled={saving} onClick={() => onUse(p.field, p.value)}>
              <Check data-icon="inline-start" />
              Use it and build the plan again
            </Button>
          </article>
        );
      })}
    </section>
  );
}
