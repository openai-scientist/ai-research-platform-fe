"use client";

import { type ComponentProps, type MouseEvent, useEffect, useState } from "react";

import { cn } from "cn";

import { focusRing } from "./paper-parts";

const CONTENTS = [
  { id: "summary", title: "Summary" },
  { id: "introduction", title: "1 Introduction" },
  { id: "methods", title: "2 Methods" },
  { id: "results", title: "3 Results" },
  { id: "discussion", title: "4 Discussion" },
  { id: "limits", title: "5 Limits" },
  { id: "between", title: "Appendix: between the stages" },
];

/** A link to a chapter of the paper: the page glides there, or jumps for those who asked for less motion. */
export function ChapterLink({ to, ...props }: { to: string } & Omit<ComponentProps<"a">, "href" | "onClick">) {
  const go = (event: MouseEvent) => {
    const chapter = document.getElementById(to);
    // a new tab or window is the browser's to open
    if (!chapter || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    chapter.scrollIntoView({ behavior: still ? "instant" : "smooth" });
    window.history.replaceState(window.history.state, "", `#${to}`);
    // Tab goes on from the chapter, as after a plain link
    chapter.tabIndex = -1;
    chapter.focus({ preventScroll: true });
  };
  return <a {...props} href={`#${to}`} onClick={go} />;
}

/** The chapter being read: the last one whose heading has passed the upper part of the screen. */
function useChapterInView() {
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = window.innerHeight * 0.3;
      const { scrollHeight, scrollTop, clientHeight } = document.documentElement;
      // the last chapter can be too short to ever reach the line
      const end = scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 2;
      const passed = CONTENTS.findLastIndex(({ id }) => {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        return top !== undefined && top <= line;
      });
      setCurrent(end ? CONTENTS.length - 1 : Math.max(0, passed));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);
  return current;
}

/** The chapters of the paper, with a mark that slides to the one being read. */
export function PaperContents() {
  const current = useChapterInView();
  return (
    <nav aria-label="Contents" className="@max-5xl:hidden">
      <h2 className="mb-1.5 text-muted-foreground text-xs">Contents</h2>
      <ul className="relative flex flex-col border-l">
        <li
          aria-hidden="true"
          className="absolute top-0 -left-px h-6 w-0.5 rounded-full bg-foreground transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `translateY(${current * 1.5}rem)` }}
        />
        {CONTENTS.map(({ id, title }, i) => (
          <li key={id} className="h-6">
            <ChapterLink
              to={id}
              aria-current={i === current ? "location" : undefined}
              className={cn(
                "block truncate pl-3 leading-6 transition-colors hover:text-foreground",
                i === current ? "font-medium text-foreground" : "text-muted-foreground",
                focusRing,
              )}
            >
              {title}
            </ChapterLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
