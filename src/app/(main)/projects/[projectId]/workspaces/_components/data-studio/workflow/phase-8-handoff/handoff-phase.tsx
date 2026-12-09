"use client";

import { useMemo } from "react";

import type { WorkflowPhaseProps } from "../types";
import { partitionConstraints } from "./handoff-helpers";
import { HandoffSchemaAndQuestions } from "./handoff-schema-card";
import { PublishReadinessCard } from "./publish-readiness-card";
import { PurposeViewsCard } from "./purpose-views-card";
import { TimingQuestionsCard } from "./timing-questions-card";

export function HandoffPhase({
  project,
  workspace,
  canWrite,
  progress,
  phaseItem,
  handoff,
  handoffLoading,
  datasetInfo,
  schema,
  onSelectPhase,
}: WorkflowPhaseProps) {
  const projectId = project.id;
  const checked = Boolean(progress.clean_version);
  const published = phaseItem?.published === true;

  const constraints = handoff?.constraints ?? progress.constraints;
  const { forbiddenColumns } = useMemo(() => partitionConstraints(constraints), [constraints]);

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Readiness, Verification, Constraints & Publish / Export State */}
      <PublishReadinessCard
        projectId={projectId}
        workspaceId={workspace.id}
        datasetId={datasetInfo?.datasetId}
        versionId={datasetInfo?.versionId}
        canWrite={canWrite}
        checked={checked}
        published={published}
        progress={progress}
        handoff={handoff}
        handoffLoading={handoffLoading}
        onSelectPhase={onSelectPhase}
      />

      {/* 2. Per-Column Timing / Leakage Questions (GET /handoff/questions, POST /handoff/answers) */}
      <TimingQuestionsCard
        projectId={projectId}
        workspaceId={workspace.id}
        datasetId={datasetInfo?.datasetId}
        canWrite={canWrite}
        checked={checked}
        onSelectPhase={onSelectPhase}
      />

      {/* 3. Layer 3 Purpose Views (handoff.views, POST /handoff/views) */}
      <PurposeViewsCard
        projectId={projectId}
        workspaceId={workspace.id}
        datasetId={datasetInfo?.datasetId}
        canWrite={canWrite}
        checked={checked}
        handoff={handoff}
        schemaColumns={schema?.columns ?? []}
        forbiddenColumns={forbiddenColumns}
      />

      {/* 4. Candidate Questions with Provenance & Handoff JSON Schema (GET /handoff/schema) */}
      <HandoffSchemaAndQuestions
        projectId={projectId}
        workspaceId={workspace.id}
        datasetId={datasetInfo?.datasetId}
        checked={checked}
        handoff={handoff}
      />
    </div>
  );
}
