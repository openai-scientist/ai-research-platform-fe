import { hypothesisTag, itemText } from "../execution-model";
import { sameInputs, weakness } from "../plan-words";
import { Note } from "../step-parts";
import { Ask, forTag } from "./ask";
import type { StepProps } from "./step-props";

/** What the plan already says the test on the rows kept aside cannot show: told while they are still closed. */
export function BeforeOpening({ state, contents }: Pick<StepProps, "state" | "contents">) {
  const members = state.family?.members ?? [];
  const found = members
    .filter((m) => state.family?.confirms.includes(m.design_id))
    .flatMap((m) => {
      const design = contents?.designs.find((d) => d.design === m.design_id);
      if (!design) return [];
      const same = sameInputs(design);
      const weak = weakness(design);
      if (!same && !weak.length) return [];
      return [{ id: m.design_id, tag: hypothesisTag(m.design_id, members, contents), same, weak }];
    });
  const requests = state.seal ? [] : state.requests;
  const designs = contents?.designs ?? [];
  const asked = requests.length > 0 && (
    <Note key="requests" tone="warn">
      <strong className="font-semibold">The assistant asked for this before the rows are opened.</strong>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 [overflow-wrap:anywhere]">
        {requests.map((r) => (
          <li key={r.at}>
            Asked of {r.to === "design" ? "Design" : "Data"}: {itemText(r.what, designs)}
          </li>
        ))}
      </ul>
      <div className="mt-1 flex justify-end">
        <Ask
          about="What the assistant asked for"
          question="Why did you ask for this before the rows kept aside are opened, and what happens if I open them without it?"
        />
      </div>
    </Note>
  );
  const warnings = found.map(({ id, tag, same, weak }) => (
    <Note key={id} tone="warn">
      <strong className="font-semibold">{tag && `${tag}: `}What this test may miss.</strong>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-4">
        {same && <li>{same}</li>}
        {weak.length > 0 && (
          <li>The test is weak. {weak.join(" ")} An unclear result would not mean that there is no difference.</li>
        )}
      </ul>
      <div className="mt-1 flex justify-end">
        <Ask
          about="What this test may miss"
          question={`Explain what the last test${forTag(tag)} may miss: how much does that weaken its result, and is it still worth opening the rows kept aside?`}
        />
      </div>
    </Note>
  ));
  return (
    <>
      {asked}
      {warnings}
    </>
  );
}
