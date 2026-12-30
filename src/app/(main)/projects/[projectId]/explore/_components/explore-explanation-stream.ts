"use client";

import { useEffect, useState } from "react";

import apiService from "@/lib/api/core";
import { projectPath } from "@/lib/api/request";
import { SseFrameParser } from "@/lib/api/services/explore-ask-stream";

import { type ExplanationSectionKey, getExplanationCopy } from "./explore-explanation";

/**
 * JSON cut off mid-way, read as far as it goes: an open string is closed, an unfinished key or
 * value is dropped, and open objects and arrays are closed. Null before anything can be read.
 */
export function parsePartialJson(text: string): unknown {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let source = text.slice(start);
  for (let attempt = 0; attempt < 64 && source; attempt++) {
    const closed = closeJson(source);
    if (closed !== null) {
      try {
        return JSON.parse(closed);
      } catch {
        // fall through and drop the last token
      }
    }
    const cut = Math.max(source.lastIndexOf(","), source.lastIndexOf("{"), source.lastIndexOf("["));
    if (cut <= 0) return null;
    source = source.slice(0, source[cut] === "," ? cut : cut + 1);
  }
  return null;
}

function closeJson(source: string): string | null {
  const open: string[] = [];
  let inString = false;
  let escaped = false;
  for (const char of source) {
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{") open.push("}");
    else if (char === "[") open.push("]");
    else if (char === "}" || char === "]") open.pop();
  }
  let out = source;
  if (inString) out += escaped ? '\\"' : '"';
  out = out.trimEnd();
  if (out.endsWith(",") || out.endsWith(":")) return null;
  return out + open.reverse().join("");
}

interface DraftMethod {
  title?: unknown;
  detail?: unknown;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * A detailed explanation (saved, or as far as it has been written) as Markdown: each section that
 * has text under its title, in the explanation's own language; "" before any section has text.
 */
export function explanationMarkdown(detail: unknown, sectionTitles?: Record<ExplanationSectionKey, string>): string {
  if (!detail || typeof detail !== "object") return "";
  const value = detail as Record<string, unknown>;
  const titles =
    sectionTitles ?? getExplanationCopy(typeof value.language === "string" ? value.language : undefined).sections;
  const parts: string[] = [];
  if (text(value.result)) parts.push(`**${titles.result}**\n\n${text(value.result)}`);
  const method = Array.isArray(value.method)
    ? (value.method as DraftMethod[])
        .map((step, index) => {
          const title = text(step?.title);
          const detailText = text(step?.detail);
          if (!title && !detailText) return "";
          return `${index + 1}. ${title ? `**${title}**` : ""}${title && detailText ? " — " : ""}${detailText}`;
        })
        .filter(Boolean)
    : [];
  if (method.length) parts.push(`**${titles.method}**\n\n${method.join("\n")}`);
  if (text(value.why)) parts.push(`**${titles.why}**\n\n${text(value.why)}`);
  if (text(value.meaning)) parts.push(`**${titles.meaning}**\n\n${text(value.meaning)}`);
  const caveats = Array.isArray(value.caveats) ? value.caveats.map(text).filter(Boolean) : [];
  if (caveats.length) parts.push(`**${titles.caveats}**\n\n${caveats.map((item) => `- ${item}`).join("\n")}`);
  return parts.join("\n\n");
}

/** The detailed explanation without its result when a short answer already gives the result above it. */
export function detailAfter(takeaway: string | null, detail: unknown): string {
  if (!takeaway?.trim() || !detail || typeof detail !== "object") return explanationMarkdown(detail);
  return explanationMarkdown({ ...detail, result: "" });
}

/** The detailed explanation's JSON as far as it has been written, as Markdown. */
export function explanationDraftMarkdown(json: string, titles?: Record<ExplanationSectionKey, string>): string {
  return explanationMarkdown(parsePartialJson(json), titles);
}

/**
 * The detailed explanation's JSON as the model writes it, read from the step's explanation stream
 * while `active`; "" when nothing has been written yet or no explanation is being written.
 */
export function useExplanationDraft(
  projectId: string | undefined,
  sessionId: string | undefined,
  stepId: string,
  active: boolean,
): string {
  const [draft, setDraft] = useState("");
  useEffect(() => {
    if (!active || !projectId || !sessionId) return;
    const controller = new AbortController();
    const url = `${projectPath(projectId)}/explore/sessions/${encodeURIComponent(sessionId)}/steps/${encodeURIComponent(stepId)}/explanation/stream`;
    setDraft("");
    void (async () => {
      try {
        const response = await apiService.fetchStream(url, { method: "GET", signal: controller.signal });
        const reader = response.body?.getReader();
        if (!reader) return;
        const decoder = new TextDecoder();
        const parser = new SseFrameParser();
        for (;;) {
          const { done, value } = await reader.read();
          const frames = done ? parser.flush() : parser.push(decoder.decode(value, { stream: true }));
          for (const frame of frames) {
            if (frame.event === "done") return;
            if (frame.event !== "draft") continue;
            const data = JSON.parse(frame.data) as { text?: string; reset?: boolean };
            if (data.reset) setDraft("");
            else if (data.text) setDraft((current) => current + data.text);
          }
          if (done) return;
        }
      } catch {
        // The saved explanation still arrives when the step is read again.
      }
    })();
    return () => controller.abort();
  }, [active, projectId, sessionId, stepId]);
  return active ? draft : "";
}
