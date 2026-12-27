"use client";

import type { ReactNode } from "react";

import Link from "next/link";

import { cn } from "cn";
import { ChevronDown } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ResearchReport, Study, StudyLine } from "@/lib/api/services/fetch-research";
import { stageRunUrl } from "@/lib/projects/project-url";
import { STAGE_NAME } from "@/lib/projects/stage-name";

import { answerShown, worthOf } from "../../_components/execution/evidence";
import { KEPT_DRAFT } from "../../_components/execution/execution-model";
import { RunStarter } from "../../_components/run-starter";
import { Chapter, focusRing, Heading, INK, Lines, Opening, Shortened, Tag } from "./paper-parts";
import {
  changes,
  draftLines,
  executionUse,
  isConfirmed,
  limitsByTheme,
  once,
  roleOf,
  say,
  stageUse,
  warnings,
} from "./report-model";
import { conclusionsOf, openStages, rootOf, runNumber, STAGES, stageRunsOf, titleOf } from "./study-model";
import { Tests } from "./study-tests";
import type { TestRead } from "./use-tests";

export interface PaperProps {
  project: ProjectItem;
  study: Study;
  line: StudyLine | null;
  report: ResearchReport;
  tests: Map<string, TestRead>;
}

type Chapters = ResearchReport["report"]["sections"];
type Tone = keyof typeof INK;
type Said = { member: string; tag: string; text: string };

function Summary({ report, line, tests }: Pick<PaperProps, "report" | "line" | "tests">) {
  const { answer, decides, not_usable_for } = report.first_screen;
  const confirmed = isConfirmed(report);
  const reasons = once(not_usable_for.map((text) => ({ text })))
    .map((r) => r.text.replace(/^A confirmed claim: (\w)/, (_, c: string) => c.toUpperCase()))
    // said before the confirmation ran: once it has, it is no caveat
    .filter((text) => !confirmed || !/rows kept aside are whole/.test(text));
  const state = line?.execution ? tests.get(line.execution.id)?.state : undefined;
  const conclusions = state ? conclusionsOf(state) : [];
  // hypotheses that got the same answer are read under it once
  const answers = new Map<string, { label: string; tone: Tone; text: string; worth?: string; said: Said[] }>();
  answer.forEach((a, i) => {
    const meta = answerShown(a, a.hypothesis);
    const worth = a.answer === "not_answerable" ? undefined : worthOf(a)?.label;
    const key = `${meta.label}|${worth}`;
    const group = answers.get(key) ?? { ...meta, worth, said: [] };
    group.said.push({ member: a.member, tag: `H${i + 1}`, text: a.hypothesis });
    answers.set(key, group);
  });
  return (
    <Chapter id="summary" title="Summary">
      {[...answers].map(([key, { label, tone, text, worth, said }]) => (
        <div key={key} className="flex flex-col gap-1.5">
          <p className="text-lg leading-snug">
            <strong className={cn("font-semibold", INK[tone])}>{label}.</strong>
            {worth && <span className="text-muted-foreground"> {worth}.</span>}
          </p>
          <p className="text-muted-foreground">{text}</p>
          {said.map((h) => (
            <p key={h.member} className="[overflow-wrap:anywhere]">
              {answer.length > 1 && <Tag>{h.tag}</Tag>}
              {h.text}
            </p>
          ))}
        </div>
      ))}
      {!answer.length && <p>This question has no answer yet. It comes once Execution has read its results.</p>}
      {conclusions.length > 0 && (
        <>
          <Heading>What the researcher concluded</Heading>
          {conclusions.map((c) => (
            <blockquote key={c.text} className="border-foreground/20 border-l-2 pl-4 [overflow-wrap:anywhere]">
              {c.tags.length > 0 && <strong className="font-semibold">{c.tags.join(", ")}: </strong>}
              <Opening text={c.text} />
              {c.draft && <p className="mt-1 text-muted-foreground text-sm">{KEPT_DRAFT}</p>}
            </blockquote>
          ))}
        </>
      )}
      {decides?.use && (
        <>
          <Heading>What it decides</Heading>
          <p>{say(decides.use)}</p>
          <ul className="flex flex-col gap-1">
            {decides.if_it_holds && (
              <li>
                <strong className="font-semibold">If it holds:</strong> {say(decides.if_it_holds)}
              </li>
            )}
            {decides.if_not && (
              <li>
                <strong className="font-semibold">If not:</strong> {say(decides.if_not)}
              </li>
            )}
          </ul>
        </>
      )}
      {answer.length > 0 && reasons.length > 0 && (
        <>
          <Heading>{confirmed ? "Keep in mind" : "Why this is not confirmed"}</Heading>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 marker:text-muted-foreground">
            {reasons.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </>
      )}
    </Chapter>
  );
}

const REWORDED = /changed its meaning from version/;
/** Said in the summary, with the two cases apart. */
const DECIDES = /^What the answer decides:/;

/** The facts of one chapter of the draft, under their own headings when it has several. */
function Facts({ sections, skip }: { sections: Chapters[keyof Chapters] | undefined; skip: ReadonlySet<string> }) {
  const lines = (sections ?? []).map((section) => ({
    title: section.title,
    lines: draftLines(section).filter((l) => !skip.has(l.text) && !DECIDES.test(l.text)),
  }));
  const parts = lines
    .map((part) => ({ ...part, lines: part.lines.filter((l) => !REWORDED.test(l.text)) }))
    .filter((part) => part.lines.length);
  // the history of the wording is a record, not what the chapter is about
  const reworded = lines.flatMap((part) => part.lines.filter((l) => REWORDED.test(l.text)));
  return (
    <>
      {parts.map((part) => (
        <div key={part.title} className="flex min-w-0 flex-col gap-3">
          {parts.length > 1 && <Heading>{part.title}</Heading>}
          <Lines items={part.lines} />
        </div>
      ))}
      {reworded.length > 0 && (
        <div className="border-border/70 border-t">
          <Fold title="How the wording changed" count={String(reworded.length)}>
            <Lines items={reworded} />
          </Fold>
        </div>
      )}
    </>
  );
}

function Columns({ report }: { report: ResearchReport }) {
  const rows = report.columns.rows;
  if (!rows.length) return null;
  const meanings = rows.some((c) => c.meaning);
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <figcaption className="font-semibold text-base">The columns, from the data to the model</figcaption>
      <Table className="font-sans">
        <TableHeader>
          <TableRow>
            <TableHead className="pl-0">Column</TableHead>
            {meanings && <TableHead className="max-sm:hidden">What it is</TableHead>}
            <TableHead>In the plan</TableHead>
            <TableHead>In the model</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((c) => (
            <TableRow key={c.column}>
              <TableCell className="whitespace-normal break-all pl-0 font-mono text-xs">{c.column}</TableCell>
              {meanings && (
                <TableCell className="min-w-44 whitespace-normal text-muted-foreground text-xs max-sm:hidden">
                  {c.meaning}
                </TableCell>
              )}
              <TableCell className="whitespace-normal text-xs">{roleOf(c.in_plan_as)}</TableCell>
              <TableCell className={cn("text-xs", !c.entered_the_model && "text-muted-foreground")}>
                {c.entered_the_model ? "Yes" : "No"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </figure>
  );
}

function Fold({ title, count, open, children }: { title: string; count: string; open?: boolean; children: ReactNode }) {
  return (
    <Collapsible defaultOpen={open} className="group border-border/70 border-b">
      <CollapsibleTrigger
        className={cn(
          "flex w-full cursor-pointer items-baseline justify-between gap-3 py-3 text-left hover:text-foreground",
          focusRing,
        )}
      >
        <span className="font-semibold">{title}</span>
        <span className="flex shrink-0 items-center gap-2 font-sans text-muted-foreground text-sm">
          {count}
          <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3 pb-4">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function Limits({ report }: { report: ResearchReport }) {
  const themes = limitsByTheme(report);
  if (!themes.length) return <p>No limits are recorded yet. They are gathered as each stage finishes.</p>;
  return (
    <div className="border-border/70 border-t">
      {themes.map((theme, i) => (
        <Fold key={theme.title} title={theme.title} count={String(theme.items.length)} open={i === 0}>
          <Lines items={theme.items.map((text) => ({ text, why: null, tags: [], stage: null, unsourced: false }))} />
        </Fold>
      ))}
    </div>
  );
}

function BetweenStages({ report }: { report: ResearchReport }) {
  const joined = report.handovers.filter((h) => h.joined);
  if (!joined.length) return <p>Nothing has been handed from one stage to the next yet.</p>;
  return (
    <div className="border-border/70 border-t">
      {joined.map((h) => {
        const { kept, changed } = changes(h.rows);
        return (
          <Fold
            key={`${h.from}-${h.to}`}
            title={`${STAGE_NAME[h.from]} to ${STAGE_NAME[h.to]}`}
            count={`${kept} kept, ${changed.length} not`}
          >
            <Shortened items={changed} first={5}>
              {(shown) => (
                <ul className="flex flex-col gap-3">
                  {shown.map((c) => (
                    <li key={`${c.label}-${c.what}`} className="[overflow-wrap:anywhere]">
                      <p>
                        <strong className={cn("font-semibold", INK[c.tone])}>{c.label}:</strong> {c.what}
                      </p>
                      {(c.given || c.received) && (
                        <p className="text-muted-foreground text-sm">
                          {c.given && `Given: ${c.given}`}
                          {c.given && c.received && " → "}
                          {c.received && `Became: ${c.received}`}
                        </p>
                      )}
                      {c.why && <p className="text-muted-foreground text-sm">{c.why}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Shortened>
            {!changed.length && <p className="text-muted-foreground">Everything was carried over.</p>}
          </Fold>
        );
      })}
    </div>
  );
}

const CONTENTS = [
  { id: "summary", title: "Summary" },
  { id: "introduction", title: "1 Introduction" },
  { id: "methods", title: "2 Methods" },
  { id: "results", title: "3 Results" },
  { id: "discussion", title: "4 Discussion" },
  { id: "limits", title: "5 Limits" },
  { id: "between", title: "Appendix: between the stages" },
  { id: "comments", title: "Comments" },
];

export function StudyPaper({ project, study, line, report, tests }: PaperProps) {
  const sections = report.report.sections;
  const checks = warnings(report);
  const said = new Set(checks.map((w) => w.text));
  const root = rootOf(study);
  return (
    <article className="font-(family-name:--font-lora) flex min-w-0 flex-col gap-12 rounded-lg bg-card px-5 py-8 text-[15px] leading-[1.7] shadow-sm ring-1 ring-foreground/8 sm:px-12 sm:py-14">
      <header className="flex flex-col gap-3">
        <h1 className="text-balance font-semibold text-2xl leading-tight [overflow-wrap:anywhere] sm:text-3xl">
          {report.first_screen.question ?? titleOf(study)}
        </h1>
        <p className="flex flex-wrap items-center gap-x-1.5 font-sans text-muted-foreground text-sm">
          {root?.title && <span className="[overflow-wrap:anywhere]">{root.title} ·</span>}
          {root && <RunStarter projectId={project.id} starterId={root.started_by} />}
        </p>
        {study.lines.length > 1 && line && (
          <p className="font-sans text-muted-foreground text-sm">
            This question was put to the data in more than one way. This report follows{" "}
            {line.execution ? `Execution ${runNumber(line.execution)}` : `Design ${runNumber(line.design)}`}; the others
            are in{" "}
            <a href="#results" className={cn("font-medium text-foreground underline underline-offset-4", focusRing)}>
              Results
            </a>
            .
          </p>
        )}
      </header>

      <Summary report={report} line={line} tests={tests} />
      <Chapter id="introduction" number={1} title="Introduction">
        <Facts sections={sections.introduction} skip={said} />
      </Chapter>
      <Chapter id="methods" number={2} title="Methods">
        <Facts sections={sections.methods} skip={said} />
        <Columns report={report} />
      </Chapter>
      <Chapter id="results" number={3} title="Results">
        {line ? (
          <Tests project={project} study={study} reading={line} tests={tests} />
        ) : (
          <p>The question has no design yet, so nothing was tested.</p>
        )}
        {sections.results?.length > 0 && line?.execution && (
          <div className="border-border/70 border-t">
            <Fold title={`Everything Execution ${runNumber(line.execution)} recorded`} count="">
              <Facts sections={sections.results} skip={said} />
            </Fold>
          </div>
        )}
      </Chapter>
      <Chapter id="discussion" number={4} title="Discussion">
        {checks.length > 0 && (
          <>
            <Heading>Check before you rely on it</Heading>
            <Shortened items={checks} first={4}>
              {(shown) => (
                <ol className="flex list-decimal flex-col gap-3 pl-5 marker:text-muted-foreground">
                  {shown.map((w) => (
                    <li key={w.text} className="[overflow-wrap:anywhere]">
                      {w.tags.length > 0 && <strong className="font-semibold">{w.tags.join(", ")}: </strong>}
                      {w.text}
                      {w.why && <span className="block text-muted-foreground text-sm">{w.why}</span>}
                    </li>
                  ))}
                </ol>
              )}
            </Shortened>
          </>
        )}
        <Facts sections={sections.discussion} skip={said} />
      </Chapter>
      <Chapter id="limits" number={5} title="Limits">
        <Limits report={report} />
      </Chapter>
      <Chapter id="between" title="Appendix: what changed between the stages">
        <BetweenStages report={report} />
      </Chapter>
    </article>
  );
}

/** Beside the paper: where to go in it, and the runs it was made from. */
export function StudyMargin({ project, study, line, report }: Omit<PaperProps, "tests">) {
  const runs = stageRunsOf(study, line);
  const open = openStages(runs);
  const uses = new Map(report.first_screen.stages.map((s) => [s.kind, s.made ? s.usable_for : null]));
  return (
    <aside className="@5xl:sticky @5xl:top-20 flex min-w-0 flex-col gap-8 @5xl:self-start text-sm">
      <nav aria-label="Contents" className="@max-5xl:hidden">
        <h2 className="mb-2 text-muted-foreground text-xs">Contents</h2>
        <ul className="flex flex-col">
          {CONTENTS.map((c) => (
            <li key={c.id}>
              <a
                href={`#${c.id}`}
                className={cn("block py-1 text-foreground/80 transition-colors hover:text-foreground", focusRing)}
              >
                {c.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <section aria-label="Made from">
        <h2 className="mb-2 text-muted-foreground text-xs">Made from</h2>
        <ol className="flex flex-col">
          {STAGES.map((kind, i) => {
            const run = runs[kind];
            const worth = kind === "execution" ? executionUse(report) : uses.get(kind);
            const use = run && stageUse(kind, worth ?? null, open.has(kind));
            const missing = kind === "data" ? "Not used" : "Not started";
            const name = `${STAGE_NAME[kind]}${run ? ` ${runNumber(run)}` : ""}`;
            return (
              <li key={kind} className="relative flex gap-2.5 pb-3 last:pb-0">
                {i < STAGES.length - 1 && (
                  <span className="absolute top-4 bottom-0 left-[3.5px] w-px bg-border" aria-hidden />
                )}
                <span
                  className={cn(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    !run && "bg-muted-foreground/30",
                    run && (open.has(kind) ? "bg-sky-500" : "bg-emerald-500"),
                  )}
                  aria-hidden
                />
                <span className="flex min-w-0 flex-col">
                  {run ? (
                    <Link href={stageRunUrl(project, run)} className={cn("hover:underline", focusRing)}>
                      {name}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">{name}</span>
                  )}
                  <span className="text-muted-foreground text-xs">{use ? use.label : missing}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </section>
    </aside>
  );
}
