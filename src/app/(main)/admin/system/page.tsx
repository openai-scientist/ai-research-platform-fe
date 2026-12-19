import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";

import { SystemHealth } from "./_components/system-health";

export const metadata: Metadata = {
  title: `System Health · ${APP_CONFIG.name}`,
  description: `Monitor ${APP_CONFIG.name} services, runtime metrics, and incidents.`,
};

export default function Page() {
  return <SystemHealth />;
}
