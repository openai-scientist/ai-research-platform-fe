import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";

import { AdminUsers } from "./_components/admin-users";

export const metadata: Metadata = {
  title: `Users · ${APP_CONFIG.name}`,
  description: `Manage the fixed ${APP_CONFIG.name} system accounts and their activity.`,
};

export default function Page() {
  return <AdminUsers />;
}
