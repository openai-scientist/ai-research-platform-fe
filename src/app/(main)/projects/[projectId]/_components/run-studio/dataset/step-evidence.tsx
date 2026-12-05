import { type DatasetActivity, type DatasetState, type ScreenKey, words } from "@/lib/run-stream/dataset-model";

import { ActorAvatar, DataTable, Signal } from "./scene-ui";
import { EvidenceDialog } from "./scenes";
import { datasetActor } from "./screens";

const CHECK_STATE = {
  green: "Passed",
  red: "Open",
  not_applicable: "Not applicable",
  needs_you: "Needs you",
} as const;

const actorKey = (event: DatasetActivity) => {
  const actor = datasetActor(event);
  return actor.role ? `role:${actor.role}` : `actor:${actor.name}`;
};

export function StepEvidence({ screen, state, result }: { screen: ScreenKey; state: DatasetState; result?: string }) {
  const events = state.activity.filter((event) => event.screen === screen);
  const outputs = [...new Set(events.flatMap((event) => event.outputs ?? []))];
  const actors = [...new Map(events.map((event) => [actorKey(event), event])).values()];
  const progress = state.progress[screen];
  if (!outputs.length && !actors.length && !progress?.running && !result) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-xs">
      {actors.length > 0 && (
        <ul className="flex items-center pl-1" aria-label="Participants in this step">
          {actors.map((event) => {
            const actor = datasetActor(event);
            return (
              <li key={actorKey(event)} className="-ml-1 first:ml-0" aria-label={actor.name}>
                <span className="inline-flex rounded-full bg-background p-0.5">
                  <ActorAvatar event={event} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {result && <p className="font-medium text-foreground">{result}</p>}
      {outputs.length > 0 && (
        <EvidenceDialog
          title="Recorded outputs"
          description="Artifacts and affected columns recorded for this Dataset step."
          actionLabel={`Open ${outputs.length} recorded outputs`}
        >
          <ul className="flex flex-wrap gap-2">
            {outputs.map((name) => (
              <li key={name}>
                <Signal tone="good">{words(name)}</Signal>
              </li>
            ))}
          </ul>
        </EvidenceDialog>
      )}
      {progress?.running && <p className="break-words text-sky-700 dark:text-sky-300">{progress.title}</p>}
    </div>
  );
}

export function StepChecks({ screen, state }: { screen: ScreenKey; state: DatasetState }) {
  const checks = Object.values(state.items).filter((item) => item.screen === screen);
  if (!checks.length) return null;
  return (
    <DataTable
      title="Step checks"
      meta={`${checks.length} ${checks.length === 1 ? "check" : "checks"}`}
      rowHeaderMono={false}
      columnWidths={["24%", "60%", "16%"]}
      labels={["Check", "Evidence and reason", "Outcome"]}
      rows={checks.map((item) => [
        <span key="check" className="capitalize">
          {words(item.key)}
        </span>,
        <span key="reason" className="text-muted-foreground">
          {item.reason?.replaceAll("_", " ") ?? "—"}
        </span>,
        <Signal
          key="outcome"
          tone={
            item.state === "green"
              ? "good"
              : item.state === "red"
                ? "bad"
                : item.state === "needs_you"
                  ? "warn"
                  : "normal"
          }
        >
          {CHECK_STATE[item.state]}
        </Signal>,
      ])}
    />
  );
}
