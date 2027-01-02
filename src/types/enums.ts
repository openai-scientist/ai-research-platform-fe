export enum ProjectStatus {
  Draft = "draft",
  DataReady = "data_ready",
  Researching = "researching",
  NeedsReview = "needs_review",
  Completed = "completed",
  Archived = "archived",
}

export enum RunStatus {
  Queued = "queued",
  Running = "running",
  AwaitingReview = "awaiting_review",
  Paused = "paused",
  Completed = "completed",
  BudgetExceeded = "budget_exceeded",
  Failed = "failed",
  Stopped = "stopped",
}

export enum UserStatus {
  Active = "active",
  Suspended = "suspended",
}

export enum ProjectRole {
  ProjectManager = "project_manager",
  Researcher = "researcher",
}

export enum PlatformRole {
  User = "user",
  PlatformAdmin = "platform_admin",
}

export enum ArtifactKind {
  PaperPdf = "paper_pdf",
  PaperTex = "paper_tex",
  Figure = "figure",
  Results = "results",
  Other = "other",
}

export enum NotificationKind {
  ProjectInvited = "project_invited",
  InviteAccepted = "invite_accepted",
  InviteDeclined = "invite_declined",
  MemberRoleChanged = "member_role_changed",
  RemovedFromProject = "removed_from_project",
  RunAwaitingReview = "run_awaiting_review",
  RunFinished = "run_finished",
  AddedToProject = "added_to_project",
  RunCommented = "run_commented",
  IntegrationFailed = "integration_failed",
  BudgetWarning = "budget_warning",
  BudgetExceeded = "budget_exceeded",
  DatasetPendingApproval = "dataset_pending_approval",
  DatasetApproved = "dataset_approved",
  DatasetRejected = "dataset_rejected",
  ApprovalRequested = "approval_requested",
  ReleaseShared = "release_shared",
  LinkRequested = "link_requested",
  LinkDecided = "link_decided",
  LinkAnswered = "link_answered",
  DesignSubmitted = "design_submitted",
  DesignDecided = "design_decided",
  DesignAssigned = "design_assigned",
  WorkspaceAssigned = "workspace_assigned",
  StudyFinished = "study_finished",
  TokensRequested = "tokens_requested",
  TokensDecided = "tokens_decided",
  DocumentsRead = "documents_read",
}
