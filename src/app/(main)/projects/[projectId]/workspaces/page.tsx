import { redirect } from "next/navigation";

import { stageUrl } from "./_components/workspace-links";

function forwardedSearch(search: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (key === "module" || value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else {
      params.set(key, value);
    }
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId } = await params;
  const search = await searchParams;
  const rawModule = Array.isArray(search.module) ? search.module[0] : search.module;
  const targetKind =
    rawModule === "question" || rawModule === "design" || rawModule === "execution" ? rawModule : "data";

  redirect(`${stageUrl(projectId, targetKind)}${forwardedSearch(search)}`);
}
