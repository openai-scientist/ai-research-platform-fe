import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { canAccessProjects, getRoleHomePath } from "@/lib/auth/auth-config";
import { getAuthenticatedUser } from "@/server/auth";

import { TopBarShell } from "../_components/top-bar-shell";
import { InboxList } from "./_components/inbox-list";

export const metadata: Metadata = {
  title: "Inbox · OpenAI Scientist",
  description: "Invitations and requests waiting for you.",
};

export default async function Page() {
  const user = await getAuthenticatedUser();

  if (!user) {
    redirect("/auth/login");
  }

  if (!canAccessProjects(user.platform_role)) {
    redirect(getRoleHomePath(user.platform_role));
  }

  return (
    <TopBarShell homeUrl="/projects" user={user}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-3xl tracking-tight">Inbox</h1>
          <p className="text-muted-foreground text-sm">
            What is waiting for you outside your research runs: invitations to accept and requests to use datasets you
            steward.
          </p>
        </div>
        <InboxList />
      </div>
    </TopBarShell>
  );
}
