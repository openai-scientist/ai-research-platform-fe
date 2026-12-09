"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Tracks window-level file drag-and-drop gestures without flicker across nested child nodes.
 * Shared by the Datasets upload dropzone and the Project Explore full-page drop overlay.
 */
export function useWindowFileDrop({
  enabled,
  onDropFiles,
}: {
  enabled: boolean;
  onDropFiles: (files: FileList | null) => void;
}) {
  const dragDepth = useRef<number>(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const isFileDrag = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const reset = () => {
      dragDepth.current = 0;
      setDragging(false);
    };
    if (!enabled) {
      reset();
      return;
    }
    const enter = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    };
    const over = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const leave = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      const files = event.dataTransfer?.files ?? null;
      reset();
      onDropFiles(files);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") reset();
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    window.addEventListener("dragend", reset);
    window.addEventListener("blur", reset);
    window.addEventListener("keydown", keydown);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragend", reset);
      window.removeEventListener("blur", reset);
      window.removeEventListener("keydown", keydown);
      dragDepth.current = 0;
    };
  }, [enabled, onDropFiles]);

  return dragging;
}
