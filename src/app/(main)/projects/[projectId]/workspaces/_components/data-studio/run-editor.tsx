import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import type { DataSheetWorkspaceController } from "./sheet/use-data-sheet-workspace";
import type { TimelineItem } from "./timeline-reducer";
import type { WorkflowPhaseKey } from "./workflow/types";

export type View = "grid" | "report" | "card";
export function viewOf(phase?: WorkflowPhaseKey): View {
  return phase === "handoff" ? "card" : phase === "explore" || phase === "verify" ? "report" : "grid";
}

export function RunEditor({
  sheet,
  items,
  view,
  select,
  children,
  waiting,
  working,
  version,
}: {
  sheet: DataSheetWorkspaceController;
  items: TimelineItem[];
  view: View;
  select: (v: View) => void;
  children: React.ReactNode;
  waiting: boolean;
  working: boolean;
  version?: string;
}) {
  const reports = items.filter(
    (i) => i.kind === "critic_card" || i.kind === "agent_message" || i.kind === "decision_note",
  );
  const tabs: Record<View, string> = { grid: version ?? "Dataset", report: "Run report", card: "Data card" };
  const active = viewOf(
    items.findLast((i) => (i.kind === "ask_question" || i.kind === "approval_request") && i.state === "open")?.phase ??
      sheet.activePhase,
  );
  return (
    <>
      <Tabs value={view} onValueChange={(v) => select(v as View)} className="shrink-0 overflow-x-auto border-b bg-card">
        <TabsList aria-label="Run content" variant="line" className="w-max">
          {(Object.keys(tabs) as View[]).map((v) => (
            <TabsTrigger key={v} value={v} aria-controls="run-view">
              {waiting && v === active ? (
                <span role="img" className="text-amber-600" aria-label="Needs you">
                  ●
                </span>
              ) : (
                items.some((i) => i.actor !== "you" && viewOf(i.phase) === v) && (
                  <span role="img" className="text-sky-600" aria-label="Agent activity">
                    ●
                  </span>
                )
              )}
              <span className="max-w-44 truncate">{tabs[v]}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {view === active && (waiting || working) && (
        <div className="shrink-0 border-b bg-card px-3 py-1 text-xs">
          {waiting ? "Agent asked you about this" : "Agent is working here"}
        </div>
      )}
      <div id="run-view" role="tabpanel" aria-label={tabs[view]} className="flex min-h-0 flex-1 flex-col">
        {view === "grid" ? (
          children
        ) : (
          <article className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto wrap-anywhere bg-card p-5 text-sm">
            <h2 className="font-semibold text-lg">{tabs[view]}</h2>
            {view === "report" ? (
              reports.length ? (
                reports.map((i) => (
                  <section className="whitespace-pre-wrap border-b pb-3" key={i.id}>
                    <b className="block text-muted-foreground text-xs capitalize">{i.actor}</b>
                    {i.kind === "agent_message"
                      ? i.text
                      : i.title + " · " + (i.kind === "critic_card" ? i.subtitle : (i.detail ?? ""))}
                  </section>
                ))
              ) : (
                "No agent findings yet."
              )
            ) : (
              <>
                <strong>{version ?? "No dataset selected"}</strong>
                <p>Outcome · {sheet.declaredOutcome || "Not set"}</p>
                {sheet.constraints.map((c) => (
                  <p key={c.rule}>
                    {c.binding ? "Locked" : "Advisory"} · {c.rule}
                  </p>
                ))}
                {sheet.sortedSteps.map((s) => (
                  <p key={s.id} className="border-t pt-2">
                    <b>{s.proposed_by}</b> · {s.state} · {s.columns.join(", ")}
                    <br />
                    {s.reason || s.kind}
                  </p>
                ))}
              </>
            )}
          </article>
        )}
      </div>
    </>
  );
}
