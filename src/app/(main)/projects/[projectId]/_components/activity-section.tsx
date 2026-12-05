"use client";

import { useEffect, useState } from "react";

import { WorkspaceActivity } from "./workspace-activity";
import type { WorkspaceProps } from "./workspace-ui";

/**
 * The project's activity log as a read-only page, for a Researcher who cannot open Settings.
 * The project's own timezone is a Settings field a Researcher cannot read, so days follow this browser.
 */
export function ActivitySection({ project }: WorkspaceProps) {
  const [timezone, setTimezone] = useState("UTC");
  useEffect(() => setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"), []);
  return <WorkspaceActivity key={`${project.id}:${timezone}`} projectId={project.id} timezone={timezone} hideTitle />;
}
