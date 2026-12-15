"use client";
import { useEffect, useState } from "react";

import type { DatasetItem } from "@/lib/api/services/fetch-datasets";

import type { SetupFlow } from "./setup-flow";
import { sampleHeldOut } from "./setup-sample-visuals";
import { SetupStewardWelcome } from "./setup-steward-welcome";
import { StudioComposer } from "./studio-composer";
import type { TimelineItem } from "./timeline-reducer";
import { useSetupTestDecision } from "./use-setup-test-decision";
import { WorkspaceTimeline } from "./workspace-timeline";

const mooc = [
  "learner_id",
  "course_id",
  "enrollment_date",
  "age",
  "country",
  "video_minutes",
  "forum_posts",
  "assignment_score",
  "final_quiz_score_zero_coded",
  "completed",
  "course_title",
  "course_subject",
  "course_level",
  "enrollment_source",
  "days_since_enrollment",
  "first_activity_date",
  "last_activity_date",
  "active_days",
  "weeks_active",
  "videos_started",
  "videos_completed",
  "video_completion_rate",
  "quiz_attempts",
  "quiz_average_score",
  "assignments_submitted",
  "assignments_late",
  "peer_reviews_given",
  "peer_reviews_received",
  "discussion_threads",
  "discussion_replies",
  "resources_opened",
  "reading_minutes",
  "practice_exercises",
  "practice_accuracy",
  "mobile_sessions",
  "desktop_sessions",
  "accessibility_enabled",
  "language",
  "timezone",
  "prior_courses",
  "prior_completions",
  "education_level",
  "employment_status",
  "study_hours_per_week",
  "certificate_requested",
  "certificate_issued",
  "course_rating",
  "completion_date",
];
const schemas = [
  mooc,
  [
    "respondent_id",
    "course_id",
    "survey_date",
    "satisfaction_score",
    "instructor_rating",
    "workload_rating",
    "would_recommend",
    "feedback",
  ],
  ["resource_id", "course_id", "resource_type", "title", "published_at", "duration_minutes", "language", "license"],
];
const datasets = ["MOOC learner engagement", "Course participation survey", "Learning resources catalog"].map(
  (name, i) => ({
    id: `demo-${i}`,
    name,
    latest_version: {
      id: `demo-v${i}`,
      version_number: 1,
      row_count: [525, 210, 96][i],
      column_names: schemas[i],
      source_type: "upload",
      storage: "remote",
      layout: "table",
    },
  }),
) as unknown as DatasetItem[];
const noop = () => undefined;

export function useSampleSetup(workspaceId: string) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const [step, setStep] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [choice, setChoice] = useState<DatasetItem | null>(null);
  const [picked, setPicked] = useState<ReturnType<SetupFlow["selectionOf"]>>(null);
  const [purpose, setPurpose] = useState("");
  const [intent, setIntent] = useState<"explore" | "predict">("explore");
  const [intentChosen, setIntentChosen] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [locks, setLocks] = useState<string[]>([]);
  const [strategy, setStrategy] = useState<"random" | "group" | "time">("random");
  const [splitColumn, setSplitColumn] = useState("");
  const [holdout, setHoldout] = useState("20");
  const [checked, setChecked] = useState(false);
  const [complete, setComplete] = useState(false);
  const [mode, setMode] = useState("ask");
  const [draftRequest, setDraftRequest] = useState<{ text: string; id: number }>();
  const [resetVersion, setResetVersion] = useState(0);
  const [reviewChoice, setReviewChoice] = useState("");
  const [conversation, setConversation] = useState<TimelineItem[]>([]);
  const names = picked?.columnNames ?? [];
  const columns = names.map((name) => ({
    name,
    type:
      name.includes("date") || name.endsWith("_at")
        ? "datetime"
        : ["completed", "would_recommend"].includes(name)
          ? "boolean"
          : /id|country|title|subject|level|language|feedback|source|status|timezone|type|license/.test(name)
            ? "text"
            : "number",
    missing: name === "age" ? 0.08 : name === "forum_posts" ? 0.04 : 0,
  }));
  const rows = picked?.rowCount ?? 525;
  const selectionOf = (item: DatasetItem) =>
    item.latest_version
      ? {
          datasetId: item.id,
          datasetName: item.name,
          versionId: item.latest_version.id,
          versionNumber: 1,
          outcome: null,
          rowCount: item.latest_version.row_count,
          columnCount: item.latest_version.column_names.length,
          columnNames: item.latest_version.column_names,
          sourceType: "upload",
        }
      : null;
  const splitReady = strategy === "random" || Boolean(splitColumn);
  const held = splitReady ? sampleHeldOut(rows, Number(holdout) / 100, strategy, splitColumn) : null;
  const flow = {
    step,
    setStep,
    choice,
    picked,
    purpose,
    setPurpose,
    intent,
    setIntent,
    intentChosen,
    setIntentChosen,
    outcome,
    setOutcome,
    locks,
    setLocks,
    setLocksInitialized: noop,
    strategy,
    setStrategy,
    splitColumn,
    setSplitColumn,
    holdout,
    setHoldout,
    columns,
    rows,
    datasetName: picked?.datasetName ?? null,
    checking: false,
    checksComplete: checked,
    invalidateChecks: () => setChecked(false),
    profileLoading: false,
    readErrors: 0,
    sealing: false,
    sealed: null,
    sealedElsewhere: null,
    canSeal: Boolean(outcome) && (strategy === "random" || Boolean(splitColumn)),
    split: {
      explorationRows: held ? rows - held.size : null,
      confirmationRows: held?.size ?? null,
    },
    selectionOf,
    selectDataset: (selection: typeof picked, item: DatasetItem) => {
      setPicked(selection);
      setChoice(item);
      setChecked(false);
      setOutcome("");
      setIntent("explore");
      setIntentChosen(false);
      setLocks([]);
      setReviewChoice("");
    },
    runChecks: () => {
      setChecked(true);
      setStep(4);
    },
    confirmSeal: () => setComplete(true),
    confirmInherited: () => setComplete(true),
  } as unknown as SetupFlow;
  const decision = useSetupTestDecision(flow, true);
  const onSubmit = (text: string) =>
    setConversation((current) => [
      ...current,
      {
        id: `user-${current.length}`,
        seq: current.length + 2,
        createdAt: new Date().toISOString(),
        actor: "you",
        kind: "user_message",
        tag: "to the agent",
        text,
      },
      {
        id: `reply-${current.length}`,
        seq: current.length + 3,
        createdAt: new Date().toISOString(),
        actor: "steward",
        kind: "agent_message",
        turnId: `reply-${current.length}`,
        text: [
          "The sample catalog contains three datasets. You can preview their fields before choosing one.",
          "A target identifies what you want to predict. Exploration does not reserve a test set.",
          "The sample profile includes measured missing shares; select a field to inspect its details.",
          "Exclude fields that would not be available when the prediction is made.",
          "A grouped split keeps rows with the same key together. A time split holds out later rows.",
        ][step],
      },
    ]);
  const steward = hydrated ? (
    <WorkspaceTimeline
      storageKey="dsw-demo-steward-width"
      openRequest={draftRequest?.id}
      setupChat
      defaultCollapsed
      projectId="demo"
      userId="demo"
      studioPhase="ready"
      items={conversation}
      activeDecision={decision}
      focusDecision={Boolean(decision)}
      streaming={null}
      turnStatus="idle"
      activeActor="steward"
      streamStatus="closed"
      selection={null}
      canWrite
      busyAgentAction={false}
      submittingCallId={null}
      allPhasesDone={false}
      hasAgentActivity
      onStartAgent={noop}
      onSelectPhaseCard={noop}
      onAnswerAsk={noop}
      onDecideApproval={noop}
      emptyWelcome={
        <SetupStewardWelcome
          step={step}
          selection={picked}
          canCompare
          disabled={false}
          onPick={(text) => {
            setMode("ask");
            setDraftRequest({ text, id: Date.now() });
          }}
        />
      }
      composer={
        <StudioComposer
          setupChat
          key={resetVersion}
          draftRequest={draftRequest}
          context={`Setup · ${step === 0 ? "Dataset" : "Goal"}${picked ? ` · ${picked.datasetName}` : ""}`}
          mode={mode}
          setMode={setMode}
          canWrite
          running={false}
          reason={null}
          error={null}
          onErrorAction={noop}
          onSubmit={onSubmit}
          onStop={noop}
        />
      }
    />
  ) : null;
  const issues =
    choice?.id === "demo-0"
      ? [
          {
            name: "age",
            reason: "Demo data: 42 of 525 ages are missing. Choose how to handle missing ages in this preview.",
            choices: ["Keep missing", "Exclude age"],
            choice: reviewChoice || undefined,
          },
        ]
      : [];
  const reset = () => {
    setStep(0);
    setChoice(null);
    setPicked(null);
    setPurpose("");
    setIntent("explore");
    setIntentChosen(false);
    setOutcome("");
    setLocks([]);
    setStrategy("random");
    setSplitColumn("");
    setHoldout("20");
    setMode("ask");
    setDraftRequest(undefined);
    setResetVersion((value) => value + 1);
    setChecked(false);
    setComplete(false);
    setReviewChoice("");
    setConversation([]);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset only when the owning workspace changes.
  useEffect(() => {
    reset();
  }, [workspaceId]);
  const onReview = (_: string, value: string) => {
    setReviewChoice(value);
    setLocks((current) =>
      value === "Exclude age"
        ? [...current.filter((name) => name !== "age"), "age"]
        : current.filter((name) => name !== "age"),
    );
  };
  return {
    flow,
    steward,
    items: datasets,
    issues,
    onReview,
    checked,
    complete,
    setComplete,
    hydrated,
    reset,
    requestDraft: (text: string) => {
      setMode("ask");
      setDraftRequest({ text, id: Date.now() });
    },
  };
}
