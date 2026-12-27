import { describe, expect, it } from "vitest";

import {
  namedFiles,
  type PackageFile,
  parseCsv,
  promisedNames,
  readableReport,
  readableTable,
  readZip,
  reportSections,
  shownCell,
  textOf,
} from "./package-files";

const DESIGN = "16884a8f-cb02-4e78-b164-ab4bd6ebf0b4";

/** A zip of stored files, as the server writes it. */
function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const encode = (text: string) => new TextEncoder().encode(text);
  const out: number[] = [];
  const directory: number[] = [];
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
  for (const [name, text] of Object.entries(files)) {
    const [path, body] = [encode(name), encode(text)];
    const header = out.length;
    const shared = [...u16(0), ...u16(0), ...u32(0), ...u32(0), ...u32(body.length), ...u32(body.length)];
    out.push(...u32(0x04034b50), ...u16(20), ...shared, ...u16(path.length), ...u16(0), ...path, ...body);
    directory.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...shared, ...u16(path.length));
    directory.push(...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(header), ...path);
  }
  const count = Object.keys(files).length;
  const start = out.length;
  out.push(...directory, ...u32(0x06054b50), ...u32(0), ...u16(count), ...u16(count));
  out.push(...u32(directory.length), ...u32(start), ...u16(0));
  return new Uint8Array(out);
}

const file = (path: string): PackageFile => ({ path, size: 1, bytes: async () => new Uint8Array() });

describe("the files of a package", () => {
  it("reads each file of the zip, without the folder they share", async () => {
    const files = readZip(zip({ "research-package/report.md": "# Báo cáo", "research-package/tables/a.csv": "x,y" }));
    expect(files.map((f) => f.path)).toEqual(["report.md", "tables/a.csv"]);
    expect(await textOf(files[0])).toBe("# Báo cáo");
    expect(await textOf(files[1])).toBe("x,y");
  });

  it("says when it is not a zip", () => {
    expect(() => readZip(new Uint8Array(30))).toThrow("could not be read");
  });

  it("reads quoted cells and shortens long numbers", () => {
    expect(parseCsv('a,b\r\n"x, ""y""",1\n\n,\n')).toEqual([
      ["a", "b"],
      ['x, "y"', "1"],
      ["", ""],
    ]);
    expect(shownCell("-8.648186356804212")).toBe("-8.648");
    expect(shownCell("484")).toBe("484");
    expect(shownCell(`${DESIGN}/development/C2-C1`)).toBe("C2-C1");
  });

  it("names the files a person reads and leaves the rest in the zip", () => {
    const promised = promisedNames(`kind,design,id,name,where\nfigure,${DESIGN},F1,The rows,figures/${DESIGN}/F1\n`);
    const named = namedFiles(
      [
        "report.md",
        "SHA256SUMS",
        "new.bin",
        `results/${DESIGN}-development.json`,
        `figures/${DESIGN}/F1.csv`,
        `tables/${DESIGN}/T1.csv`,
        "analyses/53-1.csv",
        "analyses/53.py",
        `code/${DESIGN}.py`,
      ].map(file),
      promised,
      () => "H1",
    );
    expect(named.map((n) => [n.group, n.tag, n.label])).toEqual([
      ["figures", "H1", "Figure 1. The rows"],
      ["tables", "H1", "Table 1"],
      ["tables", null, "Extra analysis 53, table 1"],
    ]);
  });
});

describe("a table of the package", () => {
  it("says models by name and leaves out ids and empty columns", () => {
    const design = {
      configs: [
        { id: "C1", model: "constant", role: "baseline", arm_label: null },
        { id: "C2", model: "random_forest", role: "compared", arm_label: null },
      ],
    } as never;
    const table = readableTable(
      parseCsv(
        `part,result,order,estimate,conclusion,holds,note\ndevelopment,${DESIGN}/development/C2-C1,1,-8.648186,worse,True,\n`,
      ),
      design,
    );
    expect(table.head).toEqual(["Comparison", "estimate", "conclusion", "Same conclusion"]);
    expect(table.rows).toEqual([["Random forest against a constant guess", "-8.648", "Worse", "Yes"]]);
  });
});

describe("the report", () => {
  const markdown =
    "# Research package\n\n## 1. Handed off\n\nText\n\n## 2. Plan\n\n### hypothesis-aa11: Sleep helps\n\n- hypothesis-aa11: a limit\n\n| hypothesis-aa11 | x |\n";

  it("is split in its numbered sections", () => {
    expect(reportSections(markdown).map((s) => [s.id, s.title])).toEqual([
      ["report-1", "Handed off"],
      ["report-2", "Plan"],
    ]);
  });

  it("leaves out hashes, the platform's field names and the checksum instructions", () => {
    const text =
      "## 1. Handed off\n\n| Stage | Kind | sha256 |\n|---|---|---|\n| data | data.version | `872a` |\n\n## 8. How to check it\n\nx";
    expect(reportSections(readableReport(text, [], []))).toEqual([
      { id: "report-1", title: "Handed off", body: "| Stage |\n|---|\n| Data |" },
    ]);
  });

  it("calls a hypothesis by its tag", () => {
    const text = readableReport(markdown, [{ id: "hypothesis-aa11", design: DESIGN, tag: "H1" }], []);
    expect(text).toContain("### H1: Sleep helps");
    expect(text).toContain("| H1 | x |");
    expect(text).not.toContain("aa11");
  });

  it("shows no id, no model name, and the hypothesis in front of its answer", () => {
    const answer = `**Sleep helps**\n\n**Yes.** Level: confirmation.\n\nEvidence (${DESIGN}/sealed/C3-C2): 1.2.\n\n_hypothesis-aa11_\n`;
    const note =
      "- An independent reviewer (cx/some-model) noted, on hypothesis-aa11 / development / C3-C2: Too strong.";
    const text = readableReport(`${answer}\n${note}`, [{ id: "hypothesis-aa11", design: DESIGN, tag: "H1" }], []);
    expect(text).toBe(
      "**H1: Sleep helps**\n\n**Yes.** Level: confirmation.\n\nEvidence: 1.2.\n\n\n- An independent reviewer noted, on H1, development rows, C3-C2: Too strong.",
    );
  });

  it("names a lone hypothesis nowhere, and every point of the review by what it is about", () => {
    const id = "hypothesis-aa11";
    const lines = [
      "| Hypothesis | Rows |\n|---|---|",
      `| ${id} | 384 |`,
      "",
      `| execution | ${id} on the development rows |`,
      "",
      `_${id}_`,
      "",
      `- An independent reviewer (cx/m) noted, on ${id}: One.`,
      `- An independent reviewer (cx/m) noted, on ${DESIGN}/development/C3-C2: Two.`,
      `- An independent reviewer (cx/m) noted, on ${DESIGN}: Three.`,
      "- An independent reviewer (cx/m) noted, on 47: Four.",
      "",
      `**${id}** (the assistant's draft, accepted by the researcher unchanged): Yes.`,
    ];
    const text = readableReport(lines.join("\n"), [{ id, design: DESIGN, tag: null }], []);
    expect(text.split("\n").filter(Boolean)).toEqual([
      "| Rows |",
      "|---|",
      "| 384 |",
      "| Execution | The test on the development rows |",
      "- An independent reviewer noted, on the hypothesis: One.",
      "- An independent reviewer noted, on development rows, C3-C2: Two.",
      "- An independent reviewer noted, on the plan: Three.",
      "- An independent reviewer noted, on the assistant's analysis #47: Four.",
      "_The assistant's draft, accepted by the researcher unchanged:_ Yes.",
    ]);
  });
});
