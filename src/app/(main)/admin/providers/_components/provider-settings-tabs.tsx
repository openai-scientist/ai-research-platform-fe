import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { AgentDefaults } from "./agent-defaults";
import { ProviderConnections } from "./provider-connections";
import { IntegrationSettings } from "./provider-integrations";
import { ProviderOverview } from "./provider-overview";
import { TokenLimitsSettings } from "./provider-token-limits";

export function ProviderSettingsTabs() {
  return (
    <Tabs defaultValue="overview" className="min-w-0 gap-4">
      <TabsList
        aria-label="Models and providers settings"
        className="max-w-full justify-start overflow-x-auto [scrollbar-width:none] *:h-full *:flex-none *:px-3 group-data-horizontal/tabs:h-9"
      >
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="connections">Connections</TabsTrigger>
        <TabsTrigger value="tokens">Token limits</TabsTrigger>
        <TabsTrigger value="agents">Agent defaults</TabsTrigger>
      </TabsList>

      <TabsContent value="overview" className="min-w-0">
        <ProviderOverview />
      </TabsContent>
      {/* Keep drafts mounted when switching tabs. */}
      <TabsContent value="connections" forceMount className="flex min-w-0 flex-col gap-8 data-[state=inactive]:hidden">
        <ProviderConnections />
        <IntegrationSettings />
      </TabsContent>
      <TabsContent value="tokens" forceMount className="flex min-w-0 flex-col gap-4 data-[state=inactive]:hidden">
        <TokenLimitsSettings />
      </TabsContent>
      <TabsContent value="agents" forceMount className="min-w-0 data-[state=inactive]:hidden">
        <AgentDefaults />
      </TabsContent>
    </Tabs>
  );
}
