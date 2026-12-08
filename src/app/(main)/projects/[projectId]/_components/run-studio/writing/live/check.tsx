"use client";
"use no memo";

/* ===== The screens after the draft, which only the writing stage of a research run has (S18–S23) =====
   Read back against the frozen graph, fitted to the journal, screened by an editor and read by three reviewers,
   revised for them, checked once more for your signature, and exported as a package. Each screen is a stage of the
   engine; every sentence any of them names opens in the paper. */

import {
  EXPORT_SID,
  ExportLive,
  exportSummary,
  playExport,
  playSignoff,
  SIGNOFF_SID,
  SignoffLive,
  signoffSummary,
} from "./check-final";
import { FIT_SID, FitLive, fitSummary, playFit } from "./check-fit";
import { playReadback, READBACK_SID, ReadbackLive, readbackSummary } from "./check-readback";
import {
  playReview,
  playRevision,
  REVIEW_SID,
  REVISION_SID,
  ReviewLive,
  RevisionLive,
  reviewSummary,
  revisionSummary,
} from "./check-review";
import type { LiveScreen } from "./stages";

/** The block of the track the screens after the draft sit in. */
export const CHECK_BLOCK = 5;

export const CHECK: LiveScreen[] = [
  {
    key: "readback",
    title: "Read the draft back against the locked claims",
    short: "Read back",
    block: CHECK_BLOCK,
    Scene: ReadbackLive,
    stages: [
      {
        id: READBACK_SID,
        ph: 3,
        progressive: true,
        short: "Read back",
        name: "Readback against the frozen graph",
        a: "rv",
        title: "Read the draft back against the locked claims",
        lead: "The Reverse Verifier reads every sentence of the draft back and matches its claim to the claims you locked. A claim that is new, wider than its claim allows, or drops a caveat is marked; the Copy editor rewrites its paragraph and the rewrite is checked again.",
        outs: ["GraphDelta.json", "VerifiedDraft.md"],
        steps: [
          { id: "k1", a: "rv", t: "Read every sentence back against the frozen graph" },
          { id: "k2", a: "code", t: "Mark what is new, widened or missing a caveat" },
          { id: "k3", a: "re", t: "Rewrite the paragraphs that say too much" },
          { id: "k4", a: "code", t: "Lay out the verified draft" },
        ],
        needs: [],
        play: playReadback,
        summary: readbackSummary,
      },
    ],
  },
  {
    key: "fit",
    title: "Fit the paper to the journal",
    short: "Journal fit",
    block: CHECK_BLOCK,
    Scene: FitLive,
    stages: [
      {
        id: FIT_SID,
        ph: 3,
        progressive: true,
        short: "Journal fit",
        name: "Journal fit & language alignment",
        a: "js",
        title: "Fit the paper to the journal",
        lead: "Four revision passes from the whole paper to the word: the reverse outline, flow and terms, concision, and consistency across sections. A rewrite is kept only when the sentence keeps its numbers, citations and strength. A stranger then reads the paper cold and says what it argues.",
        outs: ["JournalFitReport.json", "AdaptedDraft.md"],
        steps: [
          { id: "j1", a: "code", t: "Measure the draft against the journal profile" },
          { id: "j2", a: "ai", t: "Revise in four passes, keeping only safe rewrites" },
          { id: "j3", a: "ai", t: "Read the paper cold, as a stranger" },
          { id: "j4", a: "code", t: "Measure it again and list what does not fit" },
        ],
        needs: [],
        play: playFit,
        summary: fitSummary,
      },
    ],
  },
  {
    key: "review",
    title: "The editor and the reviewers",
    short: "Review",
    block: CHECK_BLOCK,
    Scene: ReviewLive,
    stages: [
      {
        id: REVIEW_SID,
        ph: 3,
        progressive: true,
        short: "Review",
        name: "Editor's screen & peer review",
        a: "ed",
        title: "The editor screens the paper, the reviewers read it",
        lead: "A handling editor screens the paper first: it sends it to the reviewers, back to the step that made a fault, or holds it for you. Method, evidence and writing reviewers read each part twice, independently; an adjudicator settles where they disagree. Every issue goes into one backlog with its place in the paper.",
        outs: ["DeskLetter.json", "ReviewerReports.json", "Scorecard.json", "IssueBacklog.json"],
        steps: [
          { id: "e1", a: "ed", t: "The editor screens the paper" },
          { id: "e2", a: "rb", t: "Each part read twice, independently" },
          { id: "e3", a: "rb", t: "Settle where the readings disagree" },
          { id: "e4", a: "code", t: "Build the issue backlog and the scorecard" },
        ],
        needs: [],
        play: playReview,
        summary: reviewSummary,
      },
    ],
  },
  {
    key: "revision",
    title: "Revise for the reviewers",
    short: "Revision",
    block: CHECK_BLOCK,
    Scene: RevisionLive,
    stages: [
      {
        id: REVISION_SID,
        ph: 3,
        progressive: true,
        short: "Revision",
        name: "Revision & response to reviewers",
        a: "re",
        title: "Revise the paper for the reviewers",
        lead: "The Copy editor patches the sentences each issue names; a judge checks that every patch still says only what the record allows, and a patch that does not is refused. The paper goes back to the reviewers while a round is left and something moved.",
        outs: ["ChangeLog.json", "ResponseLetter.md", "Draft_2.md"],
        steps: [
          { id: "v1", a: "re", t: "Patch the sentences each issue names" },
          { id: "v2", a: "av", t: "Check every patch says only what it may" },
          { id: "v3", a: "code", t: "Log the changes and answer the reviewers" },
        ],
        needs: [],
        play: playRevision,
        summary: revisionSummary,
      },
    ],
  },
  {
    key: "signoff",
    title: "The final check and your signature",
    short: "Sign-off",
    block: CHECK_BLOCK,
    Scene: SignoffLive,
    stages: [
      {
        id: SIGNOFF_SID,
        ph: 3,
        progressive: true,
        short: "Sign-off",
        name: "Final verification & sign-off",
        a: "av",
        title: "Check the paper once more, then sign it",
        lead: "Every printed value is traced to the package, every citation to a verified source, every sentence against its premises, every verdict as code reached it. The paper is ready only when every check passed and you sign; you decide each open major issue first.",
        outs: ["verification.json", "VerificationSheet.json", "OpenIssues.md", "paper.pdf"],
        steps: [
          { id: "g1", a: "code", t: "Trace every value and citation" },
          { id: "g2", a: "av", t: "Check every sentence against its premises" },
          { id: "g3", a: "code", t: "Run the gates and list what is open" },
        ],
        needs: [],
        play: playSignoff,
        summary: signoffSummary,
      },
    ],
  },
  {
    key: "export",
    title: "The final package",
    short: "Export",
    block: CHECK_BLOCK,
    Scene: ExportLive,
    stages: [
      {
        id: EXPORT_SID,
        ph: 3,
        progressive: true,
        short: "Export",
        name: "Export",
        a: "code",
        title: "Write the final package",
        lead: "The gates run once more with your signature, and the package is written: the paper and its PDF, the open issues, the AI-use statement and the record of who decided what. It is ready only when every gate passed; it is never submitted for you.",
        outs: ["SubmissionPackage.zip", "ApprovalLedger.json", "paper.md", "paper.pdf"],
        steps: [
          { id: "x1", a: "code", t: "Run the gates with your signature" },
          { id: "x2", a: "code", t: "Write the package and the approvals" },
        ],
        needs: [],
        play: playExport,
        summary: exportSummary,
      },
    ],
  },
];
