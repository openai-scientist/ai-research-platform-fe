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

/** How a member takes over a design they may not change: a Project Manager gives them its question. */
export function takeOverLine(managers: readonly string[]) {
  const who = managers.length ? managers.join(" or ") : "a Project Manager";
  return `To take it over, ask ${who} to assign its question to you, with the Assign button on the Design page.`;
}

/**
 * The waiting calls that still matter to a plan as it stands. One asked before the plan was sent for approval is
 * settled by that signature: the Project Manager decides on the plan, not on a question of its author.
 */
export function askedOfThePlan(
  pending: readonly StudyRecordItem[],
  records: readonly StudyRecordItem[],
  status: string,
) {
  if (status !== "proposed" && status !== "committed") return [...pending];
  const sent = records.findLast((r) => r.kind === "object.proposed");
  return sent ? pending.filter((r) => r.seq > sent.seq) : [...pending];
}

/** The assistant's calls that nobody has approved or rejected yet; a turn that ended otherwise waits no more. */
export function undecidedCalls(records: readonly StudyRecordItem[]) {
  const decided = new Set(records.filter((r) => r.kind === "approval.decided").map((r) => String(r.payload.call_id)));
  const ended = new Set(
    records
      .filter((r) => r.kind === "turn.finished" && r.payload.status !== "waiting_approval")
      .map((r) => String(r.payload.turn_id)),
  );
  return records.filter(
    (r) =>
      r.kind === "approval.requested" &&
      !decided.has(String(r.payload.call_id)) &&
      !ended.has(String(r.payload.turn_id)),
  );
}
