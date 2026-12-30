import type { ReactNode } from "react";

import { Document, Font, Page, pdf, StyleSheet, Text, View } from "@react-pdf/renderer";

import { APP_CONFIG } from "@/config/app-config";
import type { ReportApproval } from "@/lib/api/services/fetch-report-feedback";
import type { ResearchReport, Study, StudyLine } from "@/lib/api/services/fetch-research";
import { STAGE_NAME } from "@/lib/projects/stage-name";

import { KEPT_DRAFT, metricOf, signed } from "../../_components/execution/execution-model";
import type { ChipTone } from "../../_components/execution/step-parts";
import { edgesOf, factsOf, figuresOf, shortened, summaryOf, verdictsOf } from "./paper-model";
import { chaptersOf } from "./report-chapters";
import { changes, limitsByStage, roleOf, type Said, say, warnings } from "./report-model";
import {
  type Finding,
  findingsOf,
  openStages,
  resultOf,
  rootOf,
  runNumber,
  STAGES,
  stageRunsOf,
  statementsOf,
  tagsOf,
  titleOf,
} from "./study-model";
import type { TestRead } from "./use-tests";

/* The study report as a PDF, said in the words of the page. A printed paper has nothing to open: its chapters hold
   what the page shows first, and what the page folds away stands in full in the appendices.
   Loaded only when someone asks for the file. */

export interface ReportPdfInput {
  project: string;
  study: Study;
  line: StudyLine | null;
  report: ResearchReport;
  tests: Map<string, TestRead>;
  /** Who started the study, when known. */
  author: string | null;
  approval: ReportApproval | undefined;
}

// Lora has the letters of Vietnamese but not every arrow and Greek letter: DejaVu gives those
const FONT = ["Lora", "DejaVu Serif"];
let ready = false;
export function loadFonts(folder = "/fonts/report") {
  if (ready) return;
  ready = true;
  const at = (file: string) => `${folder}/${file}`;
  Font.register({
    family: "Lora",
    fonts: [{ src: at("Lora-Regular.ttf") }, { src: at("Lora-SemiBold.ttf"), fontWeight: 600 }],
  });
  Font.register({
    family: "DejaVu Serif",
    fonts: [{ src: at("DejaVuSerif.ttf") }, { src: at("DejaVuSerif-Bold.ttf"), fontWeight: 600 }],
  });
  // words stay whole; only a name too long for a line, such as a column of the data, is broken
  Font.registerHyphenationCallback((word) => (word.length > 28 ? (word.match(/.{1,14}/g) ?? [word]) : [word]));
}

// A file has no theme to read its colours from: ink on white, and Tailwind's 800 steps for the answers.
const INK = "#171717";
const QUIET = "#525252";
const RULE = "#d4d4d4";
const AMBER = "#92400e";
const TONES: Record<ChipTone, string> = {
  emerald: "#115e59",
  sky: "#075985",
  amber: AMBER,
  rose: "#9f1239",
  muted: INK,
};

const css = StyleSheet.create({
  page: {
    fontFamily: FONT,
    fontSize: 10.5,
    lineHeight: 1.5,
    color: INK,
    paddingTop: 62,
    paddingBottom: 64,
    paddingHorizontal: 64,
  },
  foot: {
    position: "absolute",
    // from the top of an A4 page: placed from its bottom, the renderer fails on a long paper
    top: 800,
    left: 64,
    right: 64,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 8,
    color: QUIET,
  },
  title: { fontSize: 20, lineHeight: 1.25, fontWeight: 600, marginBottom: 10 },
  chapter: { fontSize: 14, lineHeight: 1.3, fontWeight: 600, marginTop: 22, marginBottom: 7 },
  heading: { fontSize: 11, fontWeight: 600, marginTop: 9, marginBottom: 4 },
  p: { marginBottom: 6 },
  quiet: { color: QUIET, fontSize: 9.5 },
  bold: { fontWeight: 600 },
  // not a flex row: one that breaks over two pages is laid out wrong
  item: { paddingLeft: 16, marginBottom: 4 },
  mark: { position: "absolute", left: 0, top: 0 },
  quote: { borderLeftWidth: 2, borderLeftColor: RULE, paddingLeft: 10, marginBottom: 6 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: RULE, paddingVertical: 4, fontSize: 9 },
});

/** A text longer than this may go on over the next page. */
const BREAKS = 1100;
/** How many facts of a part stand in its chapter, as on the page. */
const FIRST = 5;
const FIRST_CHECKS = 4;
const FIRST_LIMITS = 2;
/** A table of so many columns fits on one page, whatever is said of each. */
const ONE_PAGE = 12;

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** `apart`: begins on a new page. The renderer takes a bookmark on any part; its types name it for a page only. */
function Chapter({ title, apart, children }: { title: string; apart?: boolean; children: ReactNode }) {
  return (
    <>
      <View wrap={false} minPresenceAhead={130} break={apart} {...{ bookmark: title }}>
        <Text style={css.chapter}>{title}</Text>
      </View>
      {children}
    </>
  );
}

const Heading = ({ children }: { children: ReactNode }) => (
  <Text style={css.heading} wrap={false} minPresenceAhead={70}>
    {children}
  </Text>
);

const Tags = ({ tags }: { tags: readonly string[] }) =>
  tags.length > 0 ? <Text style={css.bold}>{tags.join(", ")}: </Text> : null;

/** `whole`: short enough to stand on one page. */
const Item = ({ mark = "•", whole = true, children }: { mark?: string; whole?: boolean; children: ReactNode }) => (
  <View style={css.item} wrap={!whole}>
    <Text style={css.mark}>{mark}</Text>
    {children}
  </View>
);

/** `title` never stands at the foot of a page without its first line. */
function Lines({ title, items }: { title?: string | false; items: readonly Said[] }) {
  const line = (s: Said) => (
    <Item key={s.text} whole={s.text.length < BREAKS}>
      <Text>
        <Tags tags={s.tags} />
        {s.text}
        {s.unsourced && <Text style={{ color: AMBER }}>*</Text>}
      </Text>
    </Item>
  );
  return (
    <>
      {title && (
        <View wrap={items[0].text.length >= BREAKS}>
          <Heading>{title}</Heading>
          {line(items[0])}
        </View>
      )}
      {items.slice(title ? 1 : 0).map(line)}
      {items.some((s) => s.unsourced) && (
        <Text style={{ ...css.quiet, color: AMBER, marginBottom: 6 }}>
          * The study did not record where this comes from.
        </Text>
      )}
    </>
  );
}

type Part = { title: string; lines: readonly Said[] };

const Facts = ({ parts, named = parts.length > 1 }: { parts: readonly Part[]; named?: boolean }) =>
  parts.map((part) => (
    <View key={part.title}>
      <Lines title={named && part.title} items={part.lines} />
    </View>
  ));

/** The first facts of each part, and how many more the appendix holds. */
const Brief = ({ parts, first = FIRST }: { parts: readonly Part[]; first?: number }) =>
  parts.map((part) => {
    const { shown, rest } = shortened(part.lines, first);
    return (
      <View key={part.title}>
        <Lines title={parts.length > 1 && part.title} items={shown} />
        {rest.length > 0 && (
          <Text style={{ ...css.quiet, marginBottom: 6 }}>{rest.length} more or longer in Appendix A.</Text>
        )}
      </View>
    );
  });

function Title({ project, study, line, author, approval }: ReportPdfInput) {
  const runs = stageRunsOf(study, line);
  const root = rootOf(study);
  const made = STAGES.flatMap((kind) => {
    const run = runs[kind];
    return run ? [`${STAGE_NAME[kind]} ${runNumber(run)}`] : [];
  });
  const approved = approval && `${approval.approved_by_name} on ${day.format(new Date(approval.approved_at))}`;
  let standing = "Draft: not approved as final yet.";
  if (approval?.current) standing = `Approved as final by ${approved}.`;
  else if (approval) standing = `Changed since it was approved by ${approved}.`;
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: INK, paddingBottom: 12 }}>
      <Text style={{ ...css.quiet, marginBottom: 6 }}>{project}</Text>
      <Text style={css.title}>{titleOf(study)}</Text>
      <Text style={css.quiet}>
        {[root?.title && root.title !== titleOf(study) ? root.title : null, author && `Started by ${author}`]
          .filter(Boolean)
          .join(" · ")}
      </Text>
      <Text style={css.quiet}>Made from {made.join(", ")}</Text>
      {openStages(runs).size > 0 && (
        <Text style={css.quiet}>A stage is not finished: its results may still change.</Text>
      )}
      <Text style={{ ...css.quiet, ...css.bold, color: approval?.current ? TONES.emerald : AMBER }}>{standing}</Text>
    </View>
  );
}

function Summary({ report, line, tests }: ReportPdfInput) {
  const state = line?.execution ? tests.get(line.execution.id)?.state : undefined;
  const { answers, tagged, conclusions, decides, caveats } = summaryOf(report, state);
  return (
    <Chapter title="Summary">
      {answers.map((group) => (
        <View key={`${group.label}|${group.worth}`} style={{ marginBottom: 6 }}>
          <Text style={{ fontSize: 12.5 }}>
            <Text style={{ ...css.bold, color: TONES[group.tone] }}>{group.label}.</Text>
            {group.worth && <Text style={{ color: QUIET }}> {group.worth}.</Text>}
          </Text>
          <Text style={{ ...css.p, color: QUIET }}>{group.text}</Text>
          {group.said.map((h) => (
            <Text key={h.member} style={css.p}>
              {tagged && <Tags tags={[h.tag]} />}
              {h.text}
            </Text>
          ))}
        </View>
      ))}
      {!answers.length && <Text>This question has no answer yet. It comes once Execution has read its results.</Text>}
      {conclusions.length > 0 && <Heading>What the researcher concluded</Heading>}
      {conclusions.map((c) => (
        <View key={c.text} style={css.quote}>
          <Text>
            <Tags tags={c.tags} />
            {c.text}
          </Text>
          {c.draft && <Text style={css.quiet}>{KEPT_DRAFT}</Text>}
        </View>
      ))}
      {decides?.use && (
        <>
          <Heading>What it decides</Heading>
          <Text style={css.p}>{say(decides.use)}</Text>
          {decides.if_it_holds && (
            <Text style={css.p}>
              <Text style={css.bold}>If it holds: </Text>
              {say(decides.if_it_holds)}
            </Text>
          )}
          {decides.if_not && (
            <Text style={css.p}>
              <Text style={css.bold}>If not: </Text>
              {say(decides.if_not)}
            </Text>
          )}
        </>
      )}
      {caveats && caveats.items.length > 0 && (
        <>
          <Heading>{caveats.title}</Heading>
          {caveats.items.map((text) => (
            <Item key={text}>
              <Text>{text}</Text>
            </Item>
          ))}
        </>
      )}
    </Chapter>
  );
}

function Columns({ report }: { report: ResearchReport }) {
  const rows = report.columns.rows;
  if (!rows.length) return null;
  const cell = (width: string) => ({ width, paddingRight: 8 });
  // an estimate has no list of inputs to tick off
  const inputs = rows.some((c) => c.entered_the_model);
  return (
    <View wrap={rows.length > ONE_PAGE}>
      <Heading>{`The columns, from the data to the ${inputs ? "model" : "plan"}`}</Heading>
      <View style={{ ...css.row, ...css.bold, borderBottomColor: INK }}>
        <Text style={cell("26%")}>Column</Text>
        <Text style={cell("40%")}>What it is</Text>
        <Text style={cell("20%")}>In the plan</Text>
        {inputs && <Text style={cell("14%")}>In the model</Text>}
      </View>
      {rows.map((c) => (
        <View key={c.column} style={css.row} wrap={false}>
          <Text style={cell("26%")}>{c.column}</Text>
          <Text style={{ ...cell("40%"), color: QUIET }}>{c.meaning ?? ""}</Text>
          <Text style={cell("20%")}>{roleOf(c.in_plan_as)}</Text>
          {inputs && <Text style={cell("14%")}>{c.entered_the_model ? "Yes" : "No"}</Text>}
        </View>
      ))}
    </View>
  );
}

/** The figure of the page: differences with their intervals on one axis, the zero line, the margin that matters. */
function Figure({
  figure: { of, rows },
  edge: shared,
}: {
  figure: ReturnType<typeof figuresOf>[number];
  edge: number | undefined;
}) {
  const edge = shared && shared > 0 ? shared : 1;
  const at = (v: number) => `${((v + edge) / (2 * edge)) * 100}%`;
  const wide = (v: number) => `${(v / (2 * edge)) * 100}%`;
  const end = edge.toFixed(edge < 1 ? 2 : 1);
  const measure = metricOf(of.metric, of.compared).short;
  const better = of.higherIsBetter;
  const side = (lower: boolean) => {
    if (better === undefined || better === null) return "";
    return `${lower ? "Lower" : "Higher"}${better === !lower ? " (better)" : ""}`;
  };
  return (
    <View
      wrap={false}
      style={{ borderWidth: 0.5, borderColor: RULE, borderRadius: 4, padding: 10, marginTop: 4, marginBottom: 8 }}
    >
      {rows.map((r) => (
        <View key={`${r.label}|${r.estimate}`} style={{ marginBottom: 8 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", fontSize: 9, marginBottom: 2 }}>
            <Text style={{ flex: 1, paddingRight: 10 }}>{r.label}</Text>
            <Text style={css.bold}>
              {signed(r.estimate)}
              {r.low !== null && r.high !== null && ` [${signed(r.low)}, ${signed(r.high)}]`}
            </Text>
          </View>
          <View style={{ height: 16, position: "relative", backgroundColor: "#fafafa" }}>
            {of.margin ? (
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: at(-of.margin),
                  width: wide(2 * of.margin),
                  backgroundColor: "#fef3c7",
                }}
              />
            ) : null}
            <View
              style={{ position: "absolute", top: 0, bottom: 0, left: "50%", width: 0.75, backgroundColor: QUIET }}
            />
            {r.low !== null && r.high !== null && (
              <View
                style={{
                  position: "absolute",
                  top: 7,
                  height: 2,
                  left: at(r.low),
                  width: wide(r.high - r.low),
                  backgroundColor: INK,
                }}
              />
            )}
            <View
              style={{
                position: "absolute",
                top: 4.5,
                left: at(r.estimate),
                marginLeft: -3.5,
                width: 7,
                height: 7,
                borderRadius: 3.5,
                backgroundColor: INK,
              }}
            />
          </View>
        </View>
      ))}
      <View style={{ flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: QUIET }}>
        <Text style={{ width: "45%" }}>
          −{end} {side(true)}
        </Text>
        <Text>0</Text>
        <Text style={{ width: "45%", textAlign: "right" }}>
          {side(false)} +{end}
        </Text>
      </View>
      <Text style={{ fontSize: 8, color: QUIET, marginTop: 3 }}>
        {/difference|change/i.test(measure) ? measure : `Difference in ${measure}`}, with its interval. The center line
        marks zero difference.
        {of.margin ? ` The shaded zone (±${of.margin}) is too small to matter.` : ""}
      </Text>
    </View>
  );
}

function Tests({ study, line: reading, tests }: ReportPdfInput) {
  if (!reading) return <Text>The question has no design yet, so nothing was tested.</Text>;
  const found = new Map<string, Finding[]>(
    [...tests].map(([id, test]) => [id, test.state ? findingsOf(test.state, test.contents) : []]),
  );
  const edges = edgesOf([...found.values()].flat());
  return study.lines.map((line) => {
    const run = line.execution;
    if (!run) {
      return (
        <Text key={line.id} style={css.p}>
          Design {runNumber(line.design)} has not been run yet.
        </Text>
      );
    }
    const state = tests.get(run.id)?.state;
    const findings = found.get(run.id) ?? [];
    const { answers, worth } = resultOf(state?.answers ?? [], state && tagsOf(state), state && statementsOf(state));
    return (
      <View key={line.id} style={{ marginBottom: 8 }}>
        <View wrap={false}>
          <Text style={css.heading}>
            {answers.length === 0 && "No result yet"}
            {answers.map((a, i) => (
              <Text key={a.label} style={{ color: TONES[a.tone] }}>
                {i > 0 && " · "}
                {a.tags.length > 0 && `${a.tags.join(", ")}: `}
                {a.label}
              </Text>
            ))}
          </Text>
          <Text style={{ ...css.quiet, marginBottom: 4 }}>
            Execution {runNumber(run)}, from Design {runNumber(line.design)}
            {worth && ` · ${worth.label}`}
            {run.status === "running" && " · not finished yet"}
          </Text>
        </View>
        {!state && <Text style={css.p}>Its numbers could not be loaded when this file was made.</Text>}
        {verdictsOf(findings).map(({ text, tags }) => (
          <Text key={text} style={css.p}>
            <Tags tags={tags} />
            {text}
          </Text>
        ))}
        {figuresOf(findings).map((figure) => (
          <Figure key={figure.key} figure={figure} edge={edges.get(figure.of.metric)} />
        ))}
      </View>
    );
  });
}

/** The checks before relying on the answer: numbered, each with why. */
const Checks = ({ items }: { items: readonly Said[] }) =>
  items.map((w, i) => (
    <Item key={w.text} mark={`${i + 1}.`}>
      <Text>
        <Tags tags={w.tags} />
        {w.text}
      </Text>
      {w.why && <Text style={css.quiet}>{w.why}</Text>}
    </Item>
  ));

function BetweenStages({ report }: { report: ResearchReport }) {
  const joined = report.handovers.filter((h) => h.joined);
  if (!joined.length) return <Text>Nothing has been handed from one stage to the next yet.</Text>;
  return joined.map((h) => {
    const { kept, changed } = changes(h.rows);
    return (
      <View key={`${h.from}-${h.to}`}>
        <Heading>
          {STAGE_NAME[h.from]} to {STAGE_NAME[h.to]} ({kept} kept, {changed.length} not)
        </Heading>
        {!changed.length && <Text>Everything was carried over.</Text>}
        {changed.map((c) => (
          <Item key={`${c.label}-${c.what}`}>
            <Text>
              <Text style={{ ...css.bold, color: TONES[c.tone] }}>{c.label}: </Text>
              {c.what}
            </Text>
            {(c.given || c.received) && (
              <Text style={css.quiet}>
                {[c.given && `Given: ${c.given}`, c.received && `Became: ${c.received}`].filter(Boolean).join(" → ")}
              </Text>
            )}
            {c.why && <Text style={css.quiet}>{c.why}</Text>}
          </Item>
        ))}
      </View>
    );
  });
}

export function ReportPdf(input: ReportPdfInput) {
  const { study, line, report, project, author } = input;
  const checks = warnings(report);
  const elsewhere = new Set(checks.map((w) => w.text));
  const { introduction, methods, results } = chaptersOf(report);
  const intro = factsOf(introduction, elsewhere);
  const method = factsOf(methods, elsewhere);
  const recorded = line?.execution ? factsOf(results, elsewhere) : { parts: [], reworded: [] };
  const limits: Part[] = limitsByStage(report).map(({ title, items }) => ({
    title,
    lines: items.map((text) => ({ text, why: null, tags: [], stage: null, unsourced: false })),
  }));
  // what the chapters leave out, in their order
  const left = (chapter: string, parts: readonly Part[], first = FIRST): Part[] =>
    parts.flatMap((part) => {
      const { rest } = shortened(part.lines, first);
      return rest.length ? [{ title: parts.length > 1 ? `${chapter}: ${part.title}` : chapter, lines: rest }] : [];
    });
  const notes = [
    ...left("Introduction", intro.parts),
    ...left("Methods", method.parts),
    ...left("Limits", limits, FIRST_LIMITS),
  ];
  const reworded = new Map(
    [intro, method, recorded].flatMap((facts) => facts.reworded).map((said) => [said.text, said]),
  );
  if (reworded.size > 0) notes.push({ title: "How the wording changed", lines: [...reworded.values()] });
  const made = day.format(new Date());
  return (
    <Document
      title={titleOf(study)}
      author={author ?? undefined}
      subject={project}
      creator={APP_CONFIG.name}
      language="en"
    >
      <Page size="A4" style={css.page}>
        <View style={css.foot} fixed>
          <Text>
            {APP_CONFIG.name} · {made}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
        <Title {...input} />
        <Summary {...input} />
        <Chapter title="1  Introduction">
          <Brief parts={intro.parts} />
        </Chapter>
        <Chapter title="2  Methods">
          <Brief parts={method.parts} />
          <Columns report={report} />
        </Chapter>
        <Chapter title="3  Results">
          <Tests {...input} />
        </Chapter>
        <Chapter title="4  Discussion">
          {checks.length > 0 && <Heading>Check before you rely on it</Heading>}
          <Checks items={checks.slice(0, FIRST_CHECKS)} />
          {checks.length > FIRST_CHECKS && (
            <Text style={{ ...css.quiet, marginBottom: 6 }}>{checks.length - FIRST_CHECKS} more in Appendix A.</Text>
          )}
          {checks.length === 0 && (
            <Text>
              {line?.execution
                ? "Nothing stands out to check."
                : "There is nothing to discuss before the test has run."}
            </Text>
          )}
        </Chapter>
        <Chapter title="5  Limits">
          {limits.length > 0 ? (
            <Brief parts={limits} first={FIRST_LIMITS} />
          ) : (
            <Text>No limits are recorded yet. They are gathered as each stage finishes.</Text>
          )}
        </Chapter>
        {(notes.length > 0 || checks.length > FIRST_CHECKS) && (
          <Chapter title="Appendix A  The notes in full" apart>
            {checks.length > FIRST_CHECKS && (
              <>
                <Heading>Check before you rely on it: all {checks.length}</Heading>
                <Checks items={checks} />
              </>
            )}
            <Facts parts={notes} named />
          </Chapter>
        )}
        <Chapter title="Appendix B  What changed between the stages">
          <BetweenStages report={report} />
        </Chapter>
        {line?.execution && recorded.parts.length > 0 && (
          <Chapter title={`Appendix C  Everything Execution ${runNumber(line.execution)} recorded`}>
            <Facts parts={recorded.parts} />
          </Chapter>
        )}
      </Page>
    </Document>
  );
}

export async function reportPdf(input: ReportPdfInput): Promise<Blob> {
  loadFonts();
  return pdf(<ReportPdf {...input} />).toBlob();
}
