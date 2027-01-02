import { describe, expect, it } from "vitest";

import type { NotificationItem } from "@/lib/api/services/fetch-notifications";
import { getNotificationContent } from "@/lib/notification-content";
import { getNotificationQueryFilters } from "@/lib/realtime/notification-queries";
import { NotificationKind } from "@/types/enums";

const notice = (kind: NotificationKind, note: string | null = null): NotificationItem => ({
  id: "n",
  kind,
  project_id: "p",
  project_name: "Study",
  note,
  actor_user_id: "u",
  actor_display_name: "Ada",
  created_at: "2026-01-01T00:00:00Z",
  read_at: null,
});

describe("notification content", () => {
  it.each(Object.values(NotificationKind))("words and routes %s", (kind) => {
    const content = getNotificationContent(notice(kind));
    expect(content.text).toBeTruthy();
    expect(content.href.startsWith("/projects")).toBe(true);
    expect(getNotificationQueryFilters(notice(kind))).toBeDefined();
  });

  it.each([
    ["approved", "Your handoff request in Study was approved."],
    [
      "approved. Accept it so Hypothesis can use it",
      "Your handoff request in Study was approved. Accept it so Hypothesis can use it.",
    ],
    [
      "approved: Looks fine. Accept it so Design can use it",
      "Your handoff request in Study was approved: Looks fine. Accept it so Design can use it.",
    ],
    ["approved. Design has it now", "Your handoff request in Study was approved. Design has it now."],
    [
      "approved: Looks fine. Design has it now",
      "Your handoff request in Study was approved: Looks fine. Design has it now.",
    ],
    ["changes requested: Add limits", "Your handoff request in Study was sent back for changes: Add limits"],
    ["rejected: Wrong data: again", "Your handoff request in Study was rejected: Wrong data: again"],
    [null, "Your handoff request in Study has a decision."],
  ])("says how a handoff was decided: %s", (note, text) => {
    expect(getNotificationContent(notice(NotificationKind.LinkDecided, note)).text).toBe(text);
  });

  it.each([
    ["accepted to run", "Ada accepted an approved handoff in Study."],
    ["not run", "Ada declined an approved handoff in Study."],
  ])("says how a handoff was answered: %s", (note, text) => {
    expect(getNotificationContent(notice(NotificationKind.LinkAnswered, note)).text).toBe(text);
  });

  it.each([
    ["approved", "Your design in Study was approved and locked.", "/projects/p/design"],
    [
      "returned: State the check: again",
      "Your design in Study was returned: State the check: again",
      "/projects/p/needs-you",
    ],
  ])("says how a design was decided: %s", (note, text, href) => {
    expect(getNotificationContent(notice(NotificationKind.DesignDecided, note))).toMatchObject({ text, href });
  });

  it("names the finished study and opens its run", () => {
    expect(getNotificationContent(notice(NotificationKind.StudyFinished, "Hours help"))).toMatchObject({
      text: "Ada finished a study in Study: Hours help",
      href: "/projects/p/report",
    });
    const placed = { ...notice(NotificationKind.StudyFinished), workspace_id: "w", subject_id: "r" };
    expect(getNotificationContent(placed).href).toBe("/projects/p/workspaces/w?runId=r");
  });

  it.each([
    ["asks: Hours: help", "Your run “Hours: help” in Study asks you a question.", "&decision=1"],
    ["paused: Hours", "Your run “Hours” in Study stopped and waits for you.", ""],
    ["failed: Hours", "Your run “Hours” in Study broke off before it was done and waits for you.", ""],
  ])("says why a run waits and opens it: %s", (note, text, query) => {
    const placed = { ...notice(NotificationKind.RunAwaitingReview, note), workspace_id: "w", subject_id: "r" };
    expect(getNotificationContent(placed)).toMatchObject({ text, href: `/projects/p/workspaces/w?runId=r${query}` });
  });

  it("says who ended a run and how", () => {
    const text = (note: string) => getNotificationContent(notice(NotificationKind.RunFinished, note)).text;
    expect(text("stopped: Hours")).toBe("Ada stopped your run “Hours” in Study.");
    expect(text("failed: Hours")).toBe("Ada closed your run “Hours” in Study as failed.");
  });

  it("names the question a member was given", () => {
    expect(getNotificationContent(notice(NotificationKind.DesignAssigned, "Does sleep help?"))).toMatchObject({
      text: "Ada gave you a question to design in Study: Does sleep help?",
      href: "/projects/p/needs-you",
    });
  });

  it.each([
    ["Sleep data, due 2027-01-10", "Ada gave you the workspace “Sleep data” in Study, due Jan 10, 2027."],
    ["Sleep data", "Ada gave you the workspace “Sleep data” in Study."],
    [null, "Ada gave you a workspace in Study."],
  ])("says which workspace was given and by when: %s", (note, text) => {
    const given = { ...notice(NotificationKind.WorkspaceAssigned, note), workspace_id: "w" };
    expect(getNotificationContent(given)).toMatchObject({ text, href: "/projects/p/workspaces/w" });
  });

  it("still words and routes a kind this app does not know yet", () => {
    const later = notice("something_new" as NotificationKind);
    expect(getNotificationContent(later)).toMatchObject({ text: "There is news in Study.", href: "/projects/p" });
    expect(getNotificationQueryFilters(later).length).toBeGreaterThan(0);
  });

  it("says who asks for more tokens and why", () => {
    expect(getNotificationContent(notice(NotificationKind.TokensRequested, "Two designs left"))).toMatchObject({
      text: "Ada asks for more tokens in Study: Two designs left",
      href: "/projects/p/needs-you",
    });
  });

  it("says how a request for more tokens was answered", () => {
    const text = (note: string) => getNotificationContent(notice(NotificationKind.TokensDecided, note)).text;
    expect(text("approved: the limit is now 150,000,000 tokens a month")).toBe(
      "Ada gave Study more tokens: the limit is now 150,000,000 tokens a month.",
    );
    expect(text("rejected: Wait for January")).toBe(
      "Ada turned down your request for more tokens in Study: Wait for January",
    );
  });

  it("names the conditions of an approved handoff", () => {
    const { text } = getNotificationContent(
      notice(
        NotificationKind.LinkDecided,
        "approved with conditions: Only rows from 2020 on. Accept it so Hypothesis can use it",
      ),
    );
    expect(text).toContain("was approved with conditions: Only rows from 2020 on. Accept it so Hypothesis can use it.");
  });

  it("opens the Needs you page for handoffs", () => {
    expect(getNotificationContent(notice(NotificationKind.LinkRequested)).href).toBe("/projects/p/needs-you");
  });

  it.each([
    ["ready: 1: notes: v2.pdf", "“notes: v2.pdf” in Study is read and ready to search."],
    ["ready: 4: notes.pdf", "4 documents in Study are read and ready to search."],
    ["failed: 1: scan.pdf", "“scan.pdf” in Study could not be read. Open Documents to see why."],
  ])("says what became of the documents: %s", (note, text) => {
    expect(getNotificationContent(notice(NotificationKind.DocumentsRead, note)).text).toBe(text);
  });
});
