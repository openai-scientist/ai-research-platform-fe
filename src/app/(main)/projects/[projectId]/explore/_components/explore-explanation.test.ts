import { type ComponentType, createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createReportStepPoller,
  patchExploreStepExplanationStatusInDetail,
  upsertExploreStepInDetail,
} from "@/hooks/use-explore";
import {
  type ExploreExplanationDetail,
  type ExploreSessionDetail,
  type ExploreStep,
  exploreExplanationDetailSchema,
  exploreStepSchema,
} from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

import { ExploreChat } from "./explore-chat";
import { DetailedExplanationBlock } from "./explore-detailed-explanation";
import {
  classifyExplainTriggerError,
  countCodeLines,
  createInitialExplanationOpenState,
  DEFAULT_EXPLANATION_LOCALE,
  DEFAULT_EXPLANATION_OPEN_SECTIONS,
  EXPLANATION_COPY,
  EXPLANATION_SECTION_ORDER,
  expandCodeLinesToHighlight,
  formatCodeLinesLabel,
  getExplanationCopy,
  getVisibleExplanationSections,
  isExplanationRunningError,
  isStepExplanationPending,
  normalizeCodeLineRange,
  parseFormulaDisplay,
  resolveDetailedExplanationState,
} from "./explore-explanation";
import { StepResult } from "./step-result";

function withQueryClient<P extends object>(type: ComponentType<P>, props: P) {
  return createElement(QueryClientProvider, { client: new QueryClient() }, createElement(type, props));
}

const SAMPLE_CODE = [
  "filtered = df[df['balance'] > 0]",
  "grouped = filtered.groupby('job')['y'].agg(['count', 'mean'])",
  "grouped['rate_pct'] = grouped['mean'] * 100",
  "result = grouped.sort_values('rate_pct', ascending=False)",
].join("\n");

const SAMPLE_DETAIL: ExploreExplanationDetail = {
  language: "vi",
  result: "Nhóm **student** có tỷ lệ đăng ký cao nhất (**28.6789%**), tiếp theo là **retired** (**22.8%**).",
  method: [
    {
      title: "Lọc tài khoản có số dư dương",
      detail: "Giữ các bản ghi có `balance > 0` trước khi gom nhóm.",
      formula: "balance > 0",
      code_lines: [1, 1],
    },
    {
      title: "Gom nhóm và tính tỷ lệ phần trăm",
      detail: "Tính trung bình cột `y` theo từng `job` rồi nhân **100**.",
      formula: "\\text{rate} = \\frac{\\text{count}(y = \\text{yes})}{n} \\times 100\\%",
      code_lines: [2, 3],
    },
    {
      title: "Sắp xếp giảm dần theo tỷ lệ",
      detail: "Sắp xếp để nhóm cao nhất đứng đầu bảng.",
      formula: null,
      code_lines: null,
    },
  ],
  why: "Nhóm `student` và `retired` có tỷ lệ phản hồi cao gấp hơn **3x** nhóm `blue-collar` (**7.3%**).",
  meaning:
    "Các nhóm có tỷ lệ cao đáng được ưu tiên trong chiến dịch tiếp theo, đồng thời cần xem cỡ mẫu của từng nhóm.",
  caveats: [
    "Dữ liệu chỉ đọc trên phần exploration (**36,168** dòng).",
    "Tương quan giữa nghề nghiệp và đăng ký không đồng nghĩa quan hệ nhân quả.",
  ],
};

function makeAnswerStep(overrides: Partial<ExploreStep> = {}): ExploreStep {
  return {
    id: "step-1",
    session_id: "sess-1",
    parent_step_id: null,
    kind: "answer",
    question: "Tỷ lệ đăng ký theo nghề nghiệp?",
    status: "ok",
    message: null,
    code: SAMPLE_CODE,
    rows: [
      { job: "student", rate_pct: 28.7 },
      { job: "retired", rate_pct: 22.8 },
    ],
    row_count: 2,
    columns: ["job", "rate_pct"],
    chart: { chart_type: "Bar Chart", encodings: { x: "job", y: "rate_pct" }, config: {} },
    explanation: "Sinh viên dẫn đầu với 28.7% tỷ lệ đăng ký.",
    explanation_status: null,
    explanation_detail: null,
    refined_goal: null,
    df_version: "0.7.0",
    created_at: "2026-12-09T10:00:00Z",
    created_by: "u-1",
    ...overrides,
  };
}

describe("detailed explanation schema parsing", () => {
  it("parses valid explanation_detail and defaults absent optional fields cleanly", () => {
    const full = exploreExplanationDetailSchema.parse(SAMPLE_DETAIL);
    expect(full.language).toBe("vi");
    expect(full.method).toHaveLength(3);
    expect(full.method[1].code_lines).toEqual([2, 3]);
    expect(full.caveats).toHaveLength(2);

    const partial = exploreExplanationDetailSchema.parse({
      result: "Only result text.",
      method: [{ title: "Step 1" }],
    });
    expect(partial.language).toBe("vi");
    expect(partial.method[0]).toEqual({ title: "Step 1", detail: "", formula: null, code_lines: null });
    expect(partial.why).toBe("");
    expect(partial.meaning).toBe("");
    expect(partial.caveats).toEqual([]);

    // Step without explanation fields parses cleanly with null defaults (legacy/defensive)
    const legacy = exploreStepSchema.parse({
      id: "legacy-1",
      session_id: "sess-1",
      question: "Count rows",
      status: "ok",
      created_at: "2026-12-09T10:00:00Z",
      created_by: "u-1",
    });
    expect(legacy.explanation_status).toBeNull();
    expect(legacy.explanation_detail).toBeNull();
  });
});

describe("section defaults and centralized labels", () => {
  it("opens Kết quả and Ý nghĩa by default while keeping Cách tính, Vì sao ra như vậy, and Lưu ý collapsed", () => {
    expect(EXPLANATION_SECTION_ORDER).toEqual(["result", "method", "why", "meaning", "caveats"]);
    expect(DEFAULT_EXPLANATION_OPEN_SECTIONS).toEqual({
      result: true,
      method: false,
      why: false,
      meaning: true,
      caveats: false,
    });

    const initial = createInitialExplanationOpenState();
    expect(initial.result).toBe(true);
    expect(initial.meaning).toBe(true);
    expect(initial.method).toBe(false);
    expect(initial.why).toBe(false);
    expect(initial.caveats).toBe(false);
  });

  it("defaults to English UI labels while keeping Vietnamese fallbacks available when explicitly requested", () => {
    expect(DEFAULT_EXPLANATION_LOCALE).toBe("en");
    expect(getExplanationCopy()).toBe(EXPLANATION_COPY.en);
    expect(getExplanationCopy("en").blockTitle).toBe("Detailed explanation");
    expect(getExplanationCopy("en").sections).toEqual({
      result: "Result",
      method: "How it was calculated",
      why: "Why this happens",
      meaning: "What it means",
      caveats: "Caveats",
    });
    expect(getExplanationCopy("en").pendingLabel).toBe("Writing detailed explanation…");
    expect(getExplanationCopy("en").retryAction).toBe("Retry");
    expect(getExplanationCopy("en").rewriteAction).toBe("Rewrite explanation");

    expect(getExplanationCopy("vi")).toBe(EXPLANATION_COPY.vi);
    expect(getExplanationCopy("en-US").blockTitle).toBe("Detailed explanation");
    expect(getExplanationCopy("unknown")).toBe(EXPLANATION_COPY.en);
  });

  it("returns only non-empty visible sections in canonical order", () => {
    expect(getVisibleExplanationSections(SAMPLE_DETAIL)).toEqual(["result", "method", "why", "meaning", "caveats"]);
    expect(
      getVisibleExplanationSections({
        language: "vi",
        result: "10 dòng.",
        method: [],
        why: "   ",
        meaning: "Cỡ mẫu nhỏ.",
        caveats: [""],
      }),
    ).toEqual(["result", "meaning"]);
  });
});

describe("pending / failed / ready state machine and polling lifecycle", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves hidden, pending, failed, and ready states accurately", () => {
    // Absent fields -> hidden
    expect(resolveDetailedExplanationState(makeAnswerStep())).toEqual({ kind: "hidden" });

    // Non-ok or report steps -> hidden
    expect(resolveDetailedExplanationState(makeAnswerStep({ status: "error", explanation_status: "failed" }))).toEqual({
      kind: "hidden",
    });
    expect(
      resolveDetailedExplanationState(
        makeAnswerStep({ kind: "report", explanation_status: "pending", explanation_detail: SAMPLE_DETAIL }),
      ),
    ).toEqual({ kind: "hidden" });

    // Pending
    const pendingStep = makeAnswerStep({ explanation_status: "pending" });
    expect(isStepExplanationPending(pendingStep)).toBe(true);
    expect(resolveDetailedExplanationState(pendingStep)).toEqual({ kind: "pending" });

    // Local forcePending overrides ready/failed while rewrite/retry is active
    expect(
      resolveDetailedExplanationState(makeAnswerStep({ explanation_status: "failed" }), { forcePending: true }),
    ).toEqual({ kind: "pending" });

    // Failed
    const failedStep = makeAnswerStep({ explanation_status: "failed" });
    expect(isStepExplanationPending(failedStep)).toBe(false);
    expect(resolveDetailedExplanationState(failedStep)).toEqual({ kind: "failed" });

    // Ready
    const readyStep = makeAnswerStep({ explanation_status: "ready", explanation_detail: SAMPLE_DETAIL });
    expect(isStepExplanationPending(readyStep)).toBe(false);
    const resolved = resolveDetailedExplanationState(readyStep);
    expect(resolved.kind).toBe("ready");
    if (resolved.kind === "ready") {
      expect(resolved.sections).toEqual(["result", "method", "why", "meaning", "caveats"]);
    }
  });

  it("classifies 409 EXPLANATION_RUNNING as keep-pending, 404 as route_unavailable, and other errors cleanly", () => {
    const runningErr = new ApiError(409, "EXPLANATION_RUNNING", "Already running");
    expect(isExplanationRunningError(runningErr)).toBe(true);
    expect(classifyExplainTriggerError(runningErr)).toEqual({ outcome: "pending" });

    const notFoundErr = new ApiError(404, "NOT_FOUND", "Not found");
    expect(classifyExplainTriggerError(notFoundErr)).toEqual({ outcome: "route_unavailable" });

    const serverErr = new ApiError(500, "INTERNAL_ERROR", "Backend boom");
    expect(classifyExplainTriggerError(serverErr)).toEqual({ outcome: "error", message: "Backend boom" });
  });

  it("reuses createReportStepPoller with isStepExplanationPending (~1.5 s, pause on hidden tab, stop on ready/failed/unmount)", async () => {
    vi.useFakeTimers();
    let hidden = false;
    const seen: string[] = [];
    const settled: ExploreStep[] = [];

    const pendingStep = makeAnswerStep({ explanation_status: "pending", explanation_detail: null });
    const readyStep = makeAnswerStep({ explanation_status: "ready", explanation_detail: SAMPLE_DETAIL });
    const queue = [pendingStep, readyStep];
    const fetchStep = vi.fn(async () => queue.shift() ?? readyStep);

    const poller = createReportStepPoller({
      fetchStep,
      intervalMs: 1500,
      isPending: isStepExplanationPending,
      isHidden: () => hidden,
      onStep: (step) => seen.push(step.explanation_status ?? "null"),
      onSettled: (step) => settled.push(step),
    });

    poller.start();
    await vi.advanceTimersByTimeAsync(1500);
    expect(fetchStep).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(["pending"]);
    expect(poller.isActive()).toBe(true);

    // Hidden tab pauses polling
    hidden = true;
    poller.pause();
    await vi.advanceTimersByTimeAsync(6000);
    expect(fetchStep).toHaveBeenCalledTimes(1);

    // Tab visible again -> polls immediately and settles on ready
    hidden = false;
    poller.resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchStep).toHaveBeenCalledTimes(2);
    expect(seen).toEqual(["pending", "ready"]);
    expect(settled).toHaveLength(1);
    expect(settled[0].explanation_status).toBe("ready");
    expect(poller.isActive()).toBe(false);

    // Also settles on "failed"
    const failedSettled: ExploreStep[] = [];
    const failedPoller = createReportStepPoller({
      fetchStep: vi.fn(async () => makeAnswerStep({ explanation_status: "failed" })),
      intervalMs: 1500,
      isPending: isStepExplanationPending,
      onStep: () => undefined,
      onSettled: (step) => failedSettled.push(step),
    });
    failedPoller.start();
    await vi.advanceTimersByTimeAsync(1500);
    expect(failedSettled).toHaveLength(1);
    expect(failedSettled[0].explanation_status).toBe("failed");
    expect(failedPoller.isActive()).toBe(false);
  });

  it("patches cached session detail for pending explanation status and upserts settled details", () => {
    const detail: ExploreSessionDetail = {
      session: {
        id: "sess-1",
        title: "Session 1",
        created_at: "2026-12-09T10:00:00Z",
        created_by: "u-1",
        last_activity_at: null,
        dataset_version_ids: ["v-1"],
        step_count: 1,
      },
      steps: [makeAnswerStep({ explanation_status: "failed" })],
    };

    const pendingDetail = patchExploreStepExplanationStatusInDetail(detail, "step-1", "pending");
    expect(pendingDetail?.steps[0].explanation_status).toBe("pending");

    const settledDetail = upsertExploreStepInDetail(
      pendingDetail,
      makeAnswerStep({ explanation_status: "ready", explanation_detail: SAMPLE_DETAIL }),
    );
    expect(settledDetail?.steps[0].explanation_status).toBe("ready");
    expect(settledDetail?.steps[0].explanation_detail?.result).toContain("student");
  });
});

describe("code-line highlight mapping and formula classification", () => {
  it("normalizes and expands 1-based inclusive code_lines ranges against code length", () => {
    expect(countCodeLines(SAMPLE_CODE)).toBe(4);
    expect(countCodeLines(`${SAMPLE_CODE}\r\n`)).toBe(4);
    expect(countCodeLines("")).toBe(0);

    expect(normalizeCodeLineRange([2, 3], 4)).toEqual([2, 3]);
    expect(normalizeCodeLineRange([3, 2], 4)).toEqual([2, 3]);
    expect(normalizeCodeLineRange([1, 1], 4)).toEqual([1, 1]);
    expect(normalizeCodeLineRange([2, 99], 4)).toEqual([2, 4]);
    expect(normalizeCodeLineRange([10, 12], 4)).toBeNull();
    expect(normalizeCodeLineRange([0, 0], 4)).toBeNull();
    expect(normalizeCodeLineRange(null, 4)).toBeNull();

    expect(expandCodeLinesToHighlight([2, 4], SAMPLE_CODE)).toEqual([2, 3, 4]);
    expect(expandCodeLinesToHighlight([1, 1], SAMPLE_CODE)).toEqual([1]);
    expect(expandCodeLinesToHighlight([3, 1], SAMPLE_CODE)).toEqual([1, 2, 3]);
    expect(expandCodeLinesToHighlight([2, 10], SAMPLE_CODE)).toEqual([2, 3, 4]);
    expect(expandCodeLinesToHighlight([8, 9], SAMPLE_CODE)).toEqual([]);
    expect(expandCodeLinesToHighlight([1, 2], null)).toEqual([]);

    expect(formatCodeLinesLabel([4, 4], "vi")).toBe("Dòng 4");
    expect(formatCodeLinesLabel([4, 8], "vi")).toBe("Dòng 4–8");
    expect(formatCodeLinesLabel([4, 4], "en")).toBe("Line 4");
    expect(formatCodeLinesLabel([4, 8], "en")).toBe("Lines 4–8");
  });

  it("classifies LaTeX formulas for KaTeX and plain expressions for monospace", () => {
    expect(parseFormulaDisplay("\\frac{a}{b}")).toEqual({ mode: "katex", source: "\\frac{a}{b}" });
    expect(parseFormulaDisplay("$x^2 + y^2$")).toEqual({ mode: "katex", source: "x^2 + y^2" });
    expect(parseFormulaDisplay("$$\\sum_{i=1}^n x_i$$")).toEqual({ mode: "katex", source: "\\sum_{i=1}^n x_i" });
    expect(parseFormulaDisplay("rate_pct = yes_count / total * 100")).toEqual({
      mode: "mono",
      source: "rate_pct = yes_count / total * 100",
    });
    expect(parseFormulaDisplay("   ")).toBeNull();
  });
});

describe("detailed explanation UI rendering", () => {
  it("hides the detailed explanation block when fields are absent and keeps the short explanation visible", () => {
    const legacyStep = makeAnswerStep({ explanation_status: null, explanation_detail: null });
    const html = renderToStaticMarkup(
      withQueryClient(ExploreChat, {
        projectId: "proj-1",
        steps: [legacyStep],
        stepsLoading: false,
        openedStepId: null,
        panelOpen: false,
        pending: null,
        canAsk: true,
        askDisabled: false,
        hasBrokenSource: false,
        onOpenStep: () => undefined,
        onAskAboutStep: () => undefined,
        onRetryStep: () => undefined,
        onEditStep: () => undefined,
        composer: createElement("div"),
      }),
    );

    expect(html).toContain("Sinh viên dẫn đầu");
    expect(html).not.toContain("Detailed explanation");
  });

  it("renders pending WorkingNode loader, failed quiet note with retry, and hides actions on 404", () => {
    const pendingHtml = renderToStaticMarkup(
      createElement(DetailedExplanationBlock, {
        step: makeAnswerStep({ explanation_status: "pending" }),
        canExplain: true,
        onExplain: () => undefined,
      }),
    );
    expect(pendingHtml).toContain("Detailed explanation");
    expect(pendingHtml).toContain("Writing detailed explanation…");
    expect(pendingHtml).toContain("ds-working");
    expect(pendingHtml).toContain('data-explanation-variant="flat"');

    const failedHtml = renderToStaticMarkup(
      createElement(DetailedExplanationBlock, {
        step: makeAnswerStep({ explanation_status: "failed" }),
        canExplain: true,
        explainAvailable: true,
        onExplain: () => undefined,
      }),
    );
    expect(failedHtml).toContain("Could not write a detailed explanation for this answer.");
    expect(failedHtml).toContain("Retry");
    expect(failedHtml).not.toContain('role="alert"');

    // Defensive 404 hides Retry / Rewrite explanation
    const unavailableFailedHtml = renderToStaticMarkup(
      createElement(DetailedExplanationBlock, {
        step: makeAnswerStep({ explanation_status: "failed" }),
        canExplain: true,
        explainAvailable: false,
        onExplain: () => undefined,
      }),
    );
    expect(unavailableFailedHtml).not.toContain("Retry");

    const unavailableReadyHtml = renderToStaticMarkup(
      createElement(DetailedExplanationBlock, {
        step: makeAnswerStep({ explanation_status: "ready", explanation_detail: SAMPLE_DETAIL }),
        canExplain: true,
        explainAvailable: false,
        onExplain: () => undefined,
      }),
    );
    expect(unavailableReadyHtml).not.toContain("Rewrite explanation");
  });

  it("renders all 5 sections with English UI labels while preserving model content verbatim", () => {
    const readyStep = makeAnswerStep({ explanation_status: "ready", explanation_detail: SAMPLE_DETAIL });

    const defaultHtml = renderToStaticMarkup(
      createElement(DetailedExplanationBlock, {
        step: readyStep,
        canExplain: true,
        explainAvailable: true,
        onExplain: () => undefined,
        onOpenCodeLines: () => undefined,
      }),
    );
    expect(defaultHtml).toContain("Detailed explanation");
    expect(defaultHtml).toContain("Rewrite explanation");
    expect(defaultHtml).toContain("Result");
    expect(defaultHtml).toContain("How it was calculated");
    expect(defaultHtml).toContain("Why this happens");
    expect(defaultHtml).toContain("What it means");
    expect(defaultHtml).toContain("Caveats");
    expect(defaultHtml).not.toContain("Giải thích chi tiết");

    // Result and What it means are open by default; How it was calculated, Why, and Caveats are collapsed
    expect(defaultHtml).toMatch(/data-explanation-section="result"[^>]*aria-expanded="true"/);
    expect(defaultHtml).toMatch(/data-explanation-section="meaning"[^>]*aria-expanded="true"/);
    expect(defaultHtml).toMatch(/data-explanation-section="method"[^>]*aria-expanded="false"/);
    expect(defaultHtml).toMatch(/data-explanation-section="why"[^>]*aria-expanded="false"/);
    expect(defaultHtml).toMatch(/data-explanation-section="caveats"[^>]*aria-expanded="false"/);
    // Smart number rounding via explore-rich-text inside Result (preserves model text verbatim)
    expect(defaultHtml).toContain("28.7%");

    // When expanded, renders numbered list, KaTeX + mono formulas, English Line chips, and model text verbatim
    const expandedHtml = renderToStaticMarkup(
      createElement(DetailedExplanationBlock, {
        step: readyStep,
        canExplain: true,
        initialOpenSections: { method: true, why: true, caveats: true },
        onExplain: () => undefined,
        onOpenCodeLines: () => undefined,
      }),
    );
    expect(expandedHtml).toContain("Lọc tài khoản có số dư dương");
    expect(expandedHtml).toContain("balance &gt; 0");
    expect(expandedHtml).toContain("katex");
    expect(expandedHtml).toContain("Line 1");
    expect(expandedHtml).toContain("Lines 2–3");
    expect(expandedHtml).toContain("Tương quan giữa nghề nghiệp và đăng ký không đồng nghĩa quan hệ nhân quả.");
  });

  it("opens StepResult code block with line numbers and marks highlighted code lines", () => {
    const readyStep = makeAnswerStep({ explanation_status: "ready", explanation_detail: SAMPLE_DETAIL });
    const html = renderToStaticMarkup(
      createElement(StepResult, {
        step: readyStep,
        stepNumber: "Q1",
        parentNumber: null,
        canWrite: true,
        highlightedCodeLines: expandCodeLinesToHighlight([2, 3], readyStep.code),
        codeHighlightToken: 1,
      }),
    );

    expect(html).toContain('data-numbers="true"');
    expect(html).toContain('data-marked="true"');
    expect(html).toContain("Detailed explanation");
    expect(html).toContain("Sinh viên dẫn đầu");
  });
});
