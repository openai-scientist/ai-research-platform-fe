"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";

import { WorkspaceConfigSettings } from "../../../projects/[projectId]/workspaces/_components/workspace-config-settings";
import { useAdminAccess } from "../../_components/use-admin-access";
import { PlatformConfig } from "./platform-config";
import { AdminSettingSection } from "./platform-config-card";

/**
 * The Platform's configuration: how the agents of every project work unless a project or a Workspace sets
 * its own value. Full-width stacked sections matching the Connections tab heading rhythm, with section
 * descriptions tucked into info tooltips.
 */
export function AgentDefaults() {
  const access = useAdminAccess();

  if (!access.enabled) {
    return (
      <div role="status" aria-label="Loading agent defaults" className="flex w-full min-w-0 flex-col gap-8">
        {["a", "b", "c"].map((key) => (
          <div key={key} className="flex flex-col gap-3">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-36 w-full rounded-xl" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={150}>
      <div className="flex w-full min-w-0 flex-col gap-8">
        <AdminSettingSection
          title="Default agent mode"
          description="The mode every new agent session starts in, unless a project or a workspace sets its own. Explanations, models and effort are chosen in each project or workspace."
        >
          <WorkspaceConfigSettings projectId={null} workspaceId={null} section="agent" canWrite compactHeader />
        </AdminSettingSection>

        <AdminSettingSection
          title="Literature & depth"
          description="How broadly the Hypothesis stage searches and reads the literature, for every project that does not set its own."
        >
          <WorkspaceConfigSettings projectId={null} workspaceId={null} section="research" canWrite compactHeader />
        </AdminSettingSection>

        <PlatformConfig />
      </div>
    </TooltipProvider>
  );
}
