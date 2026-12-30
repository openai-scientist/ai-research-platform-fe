import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";

import { AdminAuditScreen } from "./_components/admin-audit-screen";

export const metadata: Metadata = {
  title: `Audit log · ${APP_CONFIG.name}`,
  description: "Review recorded platform actions.",
};
export default function Page() {
  return <AdminAuditScreen />;
}
