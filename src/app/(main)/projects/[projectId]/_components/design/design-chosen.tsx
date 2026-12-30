import { Disclosure } from "@/components/disclosure";
import type { Design } from "@/lib/api/services/fetch-design";

/** One thing the assistant settled in the plan with nobody asked. */
export type ChosenPart = { what: string; choice: string; why: string };

/** What the assistant chose with nobody asked, as the plan's one-page summary lists it: the person may change each. */
export function chosenAlone(design: Pick<Design, "brief">): ChosenPart[] {
  const section = design.brief?.sections.find((s) => s.id === "chosen");
  const rows = section?.blocks.flatMap((b) => (Array.isArray(b.rows) ? b.rows : [])) ?? [];
  return rows.flatMap(([what, choice, asked, why]) => (asked === "no" ? [{ what, choice, why: why ?? "" }] : []));
}

function Parts({ parts }: { parts: readonly ChosenPart[] }) {
  return (
    <dl className="flex flex-col gap-2.5 text-[13px] leading-snug">
      {parts.map((part) => (
        <div key={`${part.what}:${part.choice}`} className="flex flex-col gap-0.5">
          <dt>
            <span className="font-medium">{part.what}: </span>
            {part.choice}
          </dt>
          {part.why && <dd className="text-muted-foreground">{part.why}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** How many are read at once; the others open under them. */
const SHOWN = 4;

/** The list a person reads before they sign or lock the plan. */
export function ChosenByAssistant({ design }: { design: Pick<Design, "brief"> }) {
  const chosen = chosenAlone(design);
  if (!chosen.length) return null;
  const more = chosen.slice(SHOWN);
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-muted-foreground text-xs">
        {chosen.length === 1 ? "1 part" : `${chosen.length} parts`} the assistant chose without asking
      </h4>
      <Parts parts={chosen.slice(0, SHOWN)} />
      {more.length > 0 && (
        <Disclosure
          className="text-[13px]"
          triggerClassName="font-medium"
          title={`${more.length} more ${more.length === 1 ? "part" : "parts"}`}
        >
          <div className="mt-2">
            <Parts parts={more} />
          </div>
        </Disclosure>
      )}
    </section>
  );
}
