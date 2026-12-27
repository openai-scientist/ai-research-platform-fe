import { describe, expect, it } from "vitest";

import { ApiError } from "@/types/api";

import { clientErrorReport, pageOf } from "./client-errors";

describe("client error reports", () => {
  it("names the page without the names and ids in its address", () => {
    expect(pageOf("/projects/secret-study/report/001")).toBe("/projects/[id]/report/[id]");
    expect(pageOf("/projects")).toBe("/projects");
    expect(pageOf("/admin/system")).toBe("/admin/system");
    // nobody may be signed in there, and a report would end their session
    expect(pageOf("/login")).toBeNull();
    expect(pageOf("/")).toBeNull();
  });

  it("says where it broke and never what the message was", () => {
    const error = new TypeError("Cannot read Pham Van A");
    error.stack = "TypeError: Cannot read Pham Van A\n    at x (https://app.example.com/_next/page-1a.js:1:234)";
    const report = clientErrorReport(error, "/projects/x/report");
    expect(report).toMatchObject({
      error_class: "TypeError",
      page: "/projects/[id]/report",
      frame: "page-1a.js:1:234",
    });
    expect(JSON.stringify(report)).not.toMatch(/Pham|:\/\//);
  });

  it("leaves out what is not an error of the app", () => {
    const aborted = new Error("x");
    aborted.name = "AbortError";
    const extension = new Error("x");
    extension.stack = "Error: x\n at chrome-extension://abc/inject.js:1:1";
    for (const error of [
      new ApiError(500, "INTERNAL", "x"),
      aborted,
      extension,
      new Error("ResizeObserver loop completed"),
      "text",
      undefined,
    ])
      expect(clientErrorReport(error, "/projects/x")).toBeNull();
  });
});
