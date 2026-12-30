import type { ReactNode } from "react";

import { SidebarProvider } from "@/components/ui/sidebar";
import { hideInProduction } from "@/lib/template-demo";

import { MailSidebar } from "./_components/mail-sidebar";

export default async function Layout({ children }: Readonly<{ children: ReactNode }>) {
  hideInProduction();
  return (
    <div className="relative h-full">
      <SidebarProvider className="h-full min-h-0">
        <MailSidebar />
        <div className="size-full">{children}</div>
      </SidebarProvider>
    </div>
  );
}
