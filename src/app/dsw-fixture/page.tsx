"use client";

// TEMPORARY screenshot fixture. Removed before handoff.
import { Suspense } from "react";

import { useSearchParams } from "next/navigation";

import { TooltipProvider } from "@/components/ui/tooltip";

import { SetupContract } from "../(main)/projects/[projectId]/workspaces/_components/data-studio/setup-contract";
import { SetupWizard } from "../(main)/projects/[projectId]/workspaces/_components/data-studio/setup-wizard";
import { DataToolsFixture, ExploreFixture, QueueFixture, RealSetupFixture, TimelineFixture } from "./real-scenes";
import { SetupDemo } from "./setup-demo";

const cols = [
  ["age", "integer"],
  ["job", "text"],
  ["marital", "text"],
  ["y", "boolean"],
  ["customer_id", "text"],
  ["call_date", "datetime"],
  ["duration", "integer"],
  ["pdays", "integer"],
  ["balance", "number"],
  ["housing", "text"],
  ["loan", "text"],
].map(([name, type], i) => ({ name, type, missing: i % 3 === 0 ? 0.02 * i : 0.01 }));
const noop = () => undefined;
const base = {
  step: 1,
  setStep: noop,
  choice: {
    id: "d",
    name: "bank-full",
    latest_version: {
      version_number: 1,
      row_count: 45211,
      size_bytes: 4_600_000,
      column_names: cols.map((c) => c.name),
      original_filename: "bank-full.csv",
    },
  },
  setChoice: noop,
  picked: null,
  setPicked: noop,
  checking: false,
  progress: 100,
  readErrors: 0,
  purpose: "Predict term-deposit sign-up",
  setPurpose: noop,
  outcome: "y",
  setOutcome: noop,
  method: "by_group",
  strategy: "group",
  setStrategy: noop,
  confirmations: {} as Record<string, string>,
  setConfirmations: noop,
  holdout: "20",
  setHoldout: noop,
  splitColumn: "customer_id",
  setSplitColumn: noop,
  locks: ["duration: not a predictor"] as string[],
  setLocks: noop,
  sealing: false,
  sealed: null,
  versionId: "v1",
  columns: cols,
  rows: 45211,
  datasetName: "bank-full",
  sealedElsewhere: undefined,
  usedBy: [],
  methodMeta: { value: "by_group", label: "Group", hint: "", needsColumn: true },
  fraction: 0.2,
  validFraction: true,
  split: { explorationRows: 36169, confirmationRows: 9042 },
  canSeal: true,
  runChecks: noop,
  confirmSeal: noop,
  confirmInherited: noop,
  selectionOf: () => null,
} as never;

function Scene() {
  const scene = useSearchParams().get("scene") ?? "intake";
  if (scene === "demo") return <SetupDemo />;
  if (scene.startsWith("review-"))
    return (
      <TooltipProvider>
        <DataToolsFixture scene={scene} />
      </TooltipProvider>
    );
  if (scene === "queue")
    return (
      <TooltipProvider>
        <QueueFixture />
      </TooltipProvider>
    );
  if (scene === "explore")
    return (
      <TooltipProvider>
        <ExploreFixture />
      </TooltipProvider>
    );
  if (scene === "real-setup" || scene === "real-setup-checked")
    return (
      <TooltipProvider>
        <RealSetupFixture checked={scene === "real-setup-checked"} />
      </TooltipProvider>
    );
  if (["jobs", "conversation", "working", "decision", "mixed", "warning", "streaming"].includes(scene))
    return (
      <TooltipProvider>
        <TimelineFixture scene={scene} />
      </TooltipProvider>
    );
  const flow = (patch: object) => ({ ...(base as object), ...patch }) as never;
  const sceneSteps: Record<string, number> = { dataset: 0, goal: 1, columns: 2, locks: 3, seal: 4 };
  const f = flow({
    step: sceneSteps[scene] ?? 2,
    checksComplete: true,
    locksInitialized: true,
    setLocksInitialized: noop,
    confirmations: { pdays: "na" },
  });
  return (
    <TooltipProvider>
      <div className="fixed inset-0 flex bg-background">
        <nav className="hidden w-60 shrink-0 border-r bg-sidebar p-2 lg:block">
          <SetupContract flow={f} done={false} />
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto p-8">
          <div className="mx-auto max-w-[720px]">
            <SetupWizard
              project={{ id: "p" } as never}
              userId="u"
              workspaceId="w"
              flow={f}
              others={[]}
              canWrite
              checked
            />
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
export default function Page() {
  return (
    <Suspense>
      <Scene />
    </Suspense>
  );
}
