"use client";

import { useLayoutEffect, useRef, useState } from "react";

const ease = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const selector = "[data-dsw-reveal], [data-dsw-change]";
const numbers = new Intl.NumberFormat("en-US");

// Only the decorative copy counts up. The accessible value is always the recorded total.
function countUp(node: HTMLElement, delay: number) {
  const digits = node.querySelector<HTMLElement>("[data-dsw-number]");
  const text = digits?.textContent;
  if (!digits || !text || !/^[\d,]+$/.test(text)) return;
  const total = Number(text.replaceAll(",", ""));
  if (!Number.isSafeInteger(total) || total <= 1) return;
  const start = performance.now() + delay;
  function frame(now: number) {
    if (!digits?.isConnected) return;
    const t = Math.max(0, Math.min(1, (now - start) / 440));
    digits.textContent = numbers.format(Math.round(total * (1 - (1 - t) ** 3)));
    if (t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function revealGroup(node: HTMLElement, delay: number) {
  const play = (el: Element, frames: Keyframe[], offset: number, duration: number) =>
    el.animate(frames, { delay: delay + offset, duration, easing: ease, fill: "backwards" });

  play(
    node,
    [
      { opacity: 0, transform: "translateY(12px) scale(.985)" },
      { opacity: 1, transform: "none" },
    ],
    0,
    350,
  );
  countUp(node, delay);
  node.querySelectorAll("[data-dsw-bar]").forEach((bar, i) => {
    const transformOrigin = bar.getAttribute("data-dsw-bar") || "left";
    play(
      bar,
      [
        { transform: "scaleX(0)", transformOrigin },
        { transform: "scaleX(1)", transformOrigin },
      ],
      90 + Math.min(i, 6) * 30,
      380,
    );
  });
  node.querySelectorAll("[data-dsw-ring]").forEach((ring) => {
    play(
      ring,
      [{ strokeDasharray: "0 300" }, { strokeDasharray: ring.getAttribute("stroke-dasharray") ?? "none" }],
      80,
      540,
    );
  });
  node.querySelectorAll("tbody tr, [data-dsw-part], [data-dsw-point]").forEach((row, i) => {
    if (row.closest("[data-story-table]")) return;
    if (i < 40) play(row, [{ opacity: 0 }, { opacity: 1 }], 90 + Math.min(i, 15) * 22, 240);
  });
  node.querySelectorAll("[data-dsw-line]").forEach((line) => {
    play(line, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], 160, 440);
  });
}

/** Remember what was presented across refetches, manual navigation and scene remounts. */
export function useResultReveal(run: string, phase: string, following: boolean, working: boolean, reduced: boolean) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const history = useRef({ run, liveUntil: 0, values: new Map<string, string>() });
  const [presenting, setPresenting] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset the reveal when the run, phase or presentation mode changes.
  useLayoutEffect(() => {
    setPresenting(false);
    return () => window.clearTimeout(timer.current);
  }, [run, phase, following, reduced]);

  useLayoutEffect(() => {
    if (!root) return;
    const state = history.current;
    if (state.run !== run) {
      state.values.clear();
      state.run = run;
      state.liveUntil = 0;
    }
    // A tool can finish just before the refreshed summary reaches the canvas.
    if (!following) state.liveUntil = 0;
    else if (working) state.liveUntil = Infinity;
    else if (state.liveUntil === Infinity) state.liveUntil = performance.now() + 2000;

    function present(canvas: HTMLElement) {
      const live =
        following &&
        !reduced &&
        performance.now() < state.liveUntil &&
        typeof canvas.animate === "function" &&
        !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const offset = canvas.querySelector("[data-dsw-blueprint]") ? 120 : 0;
      let count = 0;
      canvas.querySelectorAll<HTMLElement>(selector).forEach((node) => {
        if (node.closest('[data-dsw-waiting="true"]')) return;
        const key = phase + "/" + (node.dataset.dswReveal ?? node.dataset.dswChange);
        const value = node.dataset.dswValue ?? "";
        const previous = state.values.get(key);
        if (previous === value) return;
        state.values.set(key, value);
        if (!live || node.closest('[data-dsw-manual="true"]')) return;
        if (previous !== undefined || (count === 0 && node.hasAttribute("data-dsw-change"))) {
          node.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 400, easing: ease });
        } else if (node.hasAttribute("data-dsw-reveal")) {
          revealGroup(node, offset + Math.min(count++, 5) * 100);
        }
      });
      if (count) {
        window.clearTimeout(timer.current);
        setPresenting(true);
        const duration = offset + Math.min(count - 1, 5) * 100 + 700;
        timer.current = window.setTimeout(() => setPresenting(false), duration);
      }
    }

    present(root);
    // Some scenes switch from the table to results locally, after the controller has rendered.
    const observer = new MutationObserver((changes) => {
      const hasResults = changes.some(
        (change) =>
          change.type === "attributes" ||
          Array.from(change.addedNodes).some(
            (node) => node instanceof Element && (node.matches(selector) || node.querySelector(selector)),
          ),
      );
      if (hasResults) present(root);
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributeFilter: ["data-dsw-waiting", "data-dsw-value", "data-dsw-reveal"],
    });
    return () => observer.disconnect();
  }, [root, run, phase, following, working, reduced]);

  return { canvas: setRoot, presenting };
}
