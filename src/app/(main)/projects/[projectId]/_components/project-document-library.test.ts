import { describe, expect, it } from "vitest";

import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { documentDisplayName, duplicateFileIds, matchesDocumentStatus } from "./project-document-library";

const file = (id: string, sha256: string) => ({ id, sha256, filename: `${id}.pdf` }) as ProjectFileItem;

describe("document library", () => {
  it("uses a saved name, then an available profile title", () => {
    const paper = {
      display_name: "Saved name",
      title: "Paper title",
      profile_preview: { title: "Profile title" },
    } as PaperIndexItem;
    expect(documentDisplayName(file("a", ""), paper)).toBe("Saved name");
    expect(documentDisplayName(file("a", ""), { ...paper, display_name: null })).toBe("Profile title");
    expect(documentDisplayName(file("a", ""), { ...paper, display_name: "a.pdf" })).toBe("Profile title");
  });

  it("marks matching nonempty hashes and explicit duplicate flags", () => {
    const files = [file("a", "ABC"), file("b", "abc"), file("c", ""), { ...file("d", ""), duplicate: true }];
    expect([...duplicateFileIds(files)].sort()).toEqual(["a", "b", "d"]);
  });

  it("filters known paper states and keeps unconfirmed files in review", () => {
    const unconfirmed = { ...file("a", ""), kind: "pdf" } as ProjectFileItem;
    const confirmed = { ...unconfirmed, classification: { confirmed_type: "paper" } } as ProjectFileItem;
    expect(matchesDocumentStatus(unconfirmed, undefined, "review")).toBe(true);
    expect(matchesDocumentStatus(confirmed, { status: "ready" } as PaperIndexItem, "ready")).toBe(true);
    expect(
      matchesDocumentStatus(confirmed, { status: "ready", profile_error: "failed" } as PaperIndexItem, "failed"),
    ).toBe(true);
    expect(
      matchesDocumentStatus(confirmed, { status: "ready", profile_error: "failed" } as PaperIndexItem, "ready"),
    ).toBe(false);
  });
});
