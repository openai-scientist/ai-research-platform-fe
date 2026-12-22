import { describe, expect, it } from "vitest";

import type { StudyRecordItem } from "@/lib/api/services/dsw";

import { parseProposedPapers } from "./proposed-papers";
import { INITIAL_TIMELINE_STATE, reduceStudyRecord } from "./timeline-reducer";

const record = (seq: number, kind: string, payload: Record<string, unknown>) =>
  ({
    id: `r${seq}`,
    seq,
    kind,
    payload,
    created_at: "2026-12-22T10:00:00Z",
    refs: [],
    actor: {},
  }) as unknown as StudyRecordItem;

describe("papers proposed for the review", () => {
  it("are named without the markers around outside text, with a safe DOI", () => {
    const [paper, other] = parseProposedPapers([
      {
        id: "p1",
        title: "<<outside:9a>> Delivery and   ratings <<end:9a>>",
        year: 2022,
        doi: "10.1057/s41270-022",
        open: true,
      },
      { id: "p2", title: "Second", year: null, doi: "javascript:alert(1)", retracted: true },
      { id: "p3", title: "" },
    ]);
    expect(paper).toMatchObject({ title: "Delivery and ratings", year: 2022, doi: "10.1057/s41270-022", open: true });
    expect(other).toMatchObject({ doi: null, retracted: true });
    expect(parseProposedPapers([{ title: "" }])).toEqual([]);
    expect(parseProposedPapers(4)).toEqual([]);
  });

  it("reach the approval the researcher decides", () => {
    const state = reduceStudyRecord(
      INITIAL_TIMELINE_STATE,
      record(1, "approval.requested", {
        call_id: "c",
        tool: "question_approve_sources",
        role: "assistant",
        preview: { papers: [{ id: "p1", title: "Delivery" }] },
      }),
    );
    const request = state.items.find((item) => item.kind === "approval_request");
    expect(request?.kind === "approval_request" && request.preview?.papers?.[0].title).toBe("Delivery");
  });
});

describe("a Critic check that fails", () => {
  const ask = record(1, "approval.requested", {
    call_id: "c",
    tool: "ask_researcher",
    question: "Which?",
    role: "assistant",
  });

  it("leaves the run waiting for the researcher and does not ask for Continue", () => {
    const waiting = reduceStudyRecord(INITIAL_TIMELINE_STATE, ask);
    const after = reduceStudyRecord(
      waiting,
      record(2, "turn.finished", { role: "critic", status: "failed", error: "BadRequestError" }),
    );
    expect(after.turnStatus).toBe("waiting_approval");
    const note = after.items.at(-1);
    expect(note).toMatchObject({ kind: "decision_note", title: "Critic check did not finish", tone: "warning" });
    expect(JSON.stringify(note)).not.toMatch(/continue|BadRequest/i);
  });

  it("is still a failed run when the agent itself fails", () => {
    const after = reduceStudyRecord(
      INITIAL_TIMELINE_STATE,
      record(1, "turn.finished", { role: "assistant", status: "failed" }),
    );
    expect(after.turnStatus).toBe("failed");
  });
});
