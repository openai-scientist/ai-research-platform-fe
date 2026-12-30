import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";

import { AdminProjectsScreen } from "./_components/admin-projects-screen";

export const metadata: Metadata = {
  title: `Projects · ${APP_CONFIG.name}`,
  description: `Usage metadata of every ${APP_CONFIG.name} project.`,
};

export default function Page() {
  return <AdminProjectsScreen />;
}
