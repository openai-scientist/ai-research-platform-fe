import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";

import { AdminUsageScreen } from "./_components/admin-usage-screen";

export const metadata: Metadata = {
  title: `Usage & Cost · ${APP_CONFIG.name}`,
  description: "Review token usage and budgets by project.",
};

export default function Page() {
  return <AdminUsageScreen />;
}
