import { causeText, changeText, type DraftedAnswer, rowsText } from "./round-two";

function Points({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <h4 className="font-medium text-muted-foreground text-xs">{title}</h4>
      <ul className="flex flex-col gap-1.5 text-foreground/90 text-sm leading-relaxed">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground" />
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Why a hypothesis stayed open, and what a second round would do differently. */
export function RoundTwoReasons({ answer }: { answer: DraftedAnswer }) {
  const draft = answer.round_two;
  return (
    <>
      <div className="grid @xl:grid-cols-2 grid-cols-1 gap-4">
        <Points title="Why there is no clear answer" items={answer.causes.map(causeText)} />
        <Points title="What to change next time" items={draft.changes.map((code) => changeText(code, draft))} />
      </div>
      <p className="text-muted-foreground text-xs leading-relaxed">
        {rowsText(draft)} The question, the outcome and how it is measured stay the same.
      </p>
    </>
  );
}
