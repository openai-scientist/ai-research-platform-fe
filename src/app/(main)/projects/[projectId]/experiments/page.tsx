import { redirect } from "next/navigation";

/** The research flow is gone; an old link to it, or to one of its runs, opens the project overview. */
export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  redirect(`/projects/${projectId}`);
}
