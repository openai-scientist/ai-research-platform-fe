/** Apply a completed selection only if the draft has not changed since it began. */
export async function resolveSourceMention({
  draft,
  start,
  end,
  title,
  revision,
  currentRevision,
  select,
}: {
  draft: string;
  start: number;
  end: number;
  title: string;
  revision: number;
  currentRevision: () => number;
  select: () => Promise<boolean | undefined>;
}): Promise<{ draft: string; caret: number } | null> {
  let selected: boolean | undefined;
  try {
    selected = await select();
  } catch {
    return null;
  }
  if (!selected || currentRevision() !== revision) return null;
  return {
    draft: `${draft.slice(0, start)}${title} ${draft.slice(end)}`,
    caret: start + title.length + 1,
  };
}
