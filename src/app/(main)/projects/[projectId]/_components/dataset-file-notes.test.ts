import { describe, expect, it } from "vitest";

import { fileReadingNotes } from "./dataset-file-notes";

describe("what the upload changed to read a file", () => {
  const column_names = ["a", "c1", "c2"];

  it("says nothing about a plain file", () => {
    expect(fileReadingNotes({ column_names, exceptions: {} })).toEqual([]);
    expect(fileReadingNotes({ column_names })).toEqual([]);
  });

  it("names renamed columns, short rows and the encoding", () => {
    const notes = fileReadingNotes({
      column_names,
      exceptions: { renamed_columns: { c1: "a", c2: "" }, short_rows: { rows: 1, first: [1] }, encoding: "cp1252" },
    });
    expect(notes).toHaveLength(4);
    expect(notes[0]).toContain("Column 2 is called “a”");
    expect(notes[1]).toContain("Column 3 has no name");
    expect(notes[2]).toContain("1 row has fewer cells");
    expect(notes[3]).toContain("cp1252");
  });
});
