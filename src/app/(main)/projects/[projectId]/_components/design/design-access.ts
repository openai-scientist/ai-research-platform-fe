import type { Assignment, StudyRecordItem } from "@/lib/api/services/fetch-design";

/**
 * Who may change a design, by the backend's own three rules (`_ensure_editor`): its creator, the member
 * its question is assigned to, or a Project Manager. Undefined while the assignments are still unknown,
 * so that nothing is offered and then taken away.
 */
export function mayChangeDesign({
  canManage,
  userId,
  createdBy,
  questionKey,
  assignments,
}: {
  canManage: boolean;
  userId: string | undefined;
  createdBy: string | null;
  questionKey: string;
  assignments: readonly Assignment[] | undefined;
}): boolean | undefined {
  if (canManage || (userId && createdBy === userId)) return true;
  if (!userId || !assignments) return undefined;
  return assignments.some((a) => a.question_key === questionKey && a.assignee_user_id === userId);
}

export const questionKeyOf = (question: { object_id: string; version: number }) =>
  `${question.object_id}:${question.version}`;

/** The line a person who may not change a design reads instead of the controls. */
export function waitsForLine(names: readonly string[]) {
  const people = [...new Set(names)];
  const list = people.length ? `${people.join(", ")} or a Project Manager` : "a Project Manager";
  return `Only ${list} can change this design.`;
}

/** The assistant's calls that nobody has approved or rejected yet. */
export function undecidedCalls(records: readonly StudyRecordItem[]) {
  const decided = new Set(records.filter((r) => r.kind === "approval.decided").map((r) => String(r.payload.call_id)));
  return records.filter((r) => r.kind === "approval.requested" && !decided.has(String(r.payload.call_id)));
}
