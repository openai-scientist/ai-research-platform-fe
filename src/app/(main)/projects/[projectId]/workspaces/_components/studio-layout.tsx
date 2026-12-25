"use client";

import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { cn } from "cn";
import { ListTree, PanelRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";

type PanelState = {
  trigger: React.RefObject<HTMLButtonElement | null>;
  compact: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
};
const PanelContext = createContext<PanelState | null>(null);
export function useStudioPanel() {
  return useContext(PanelContext);
}

export function StudioLayout({
  label,
  style,
  header,
  trail,
  sidebar,
  aside,
  children,
  pending = false,
}: {
  label: string;
  style?: CSSProperties;
  header: ReactNode;
  /** The line under the header: the runs this one belongs with. */
  trail?: ReactNode;
  sidebar: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  pending?: boolean;
}) {
  const [stepsOpen, setStepsOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [navOpen, setNavOpen] = useState(true);
  const stepsTrigger = useRef<HTMLButtonElement>(null);
  const panelTrigger = useRef<HTMLButtonElement>(null);
  const open = compact ? sheet : desktopOpen;
  const setOpen = useCallback((value: boolean) => {
    if (window.matchMedia("(width < 80rem)").matches) setSheet(value);
    else setDesktopOpen(value);
  }, []);

  useEffect(() => {
    const narrow = window.matchMedia("(width < 80rem)");
    const desktopNav = window.matchMedia("(width >= 64rem)");
    const resize = () => {
      setCompact(narrow.matches);
      if (!narrow.matches) setSheet(false);
      if (desktopNav.matches) setStepsOpen(false);
    };
    resize();
    narrow.addEventListener("change", resize);
    desktopNav.addEventListener("change", resize);
    return () => {
      narrow.removeEventListener("change", resize);
      desktopNav.removeEventListener("change", resize);
    };
  }, []);
  const controls = (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="lg:hidden"
        ref={stepsTrigger}
        aria-expanded={stepsOpen}
        aria-label="Workspace steps"
        onClick={() => setStepsOpen(true)}
      >
        <ListTree />
      </Button>

      <Button
        variant="ghost"
        size="icon-sm"
        className="max-lg:hidden"
        aria-expanded={navOpen}
        aria-label="Toggle workspace navigation"
        onClick={() => setNavOpen((v) => !v)}
      >
        <ListTree />
      </Button>
      {aside && (
        <Button
          variant="ghost"
          size="icon-sm"
          ref={panelTrigger}
          className="relative"
          aria-expanded={open}
          aria-label={pending ? "Agents and activity, decision waiting" : "Agents and activity"}
          onClick={() => setOpen(!open)}
        >
          <PanelRight />
          {pending && <span className="absolute top-0 right-0 size-2 rounded-full bg-amber-500" />}
        </Button>
      )}
    </>
  );
  return (
    <PanelContext.Provider value={{ trigger: panelTrigger, compact, open, setOpen }}>
      <section
        aria-label={label}
        data-workspace-studio=""
        style={style}
        className="fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-background"
      >
        <header className="flex min-h-11 shrink-0 items-center gap-1 border-b px-2 sm:gap-2 md:px-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">{header}</div>
          <div className="flex shrink-0 items-center gap-1">{controls}</div>
        </header>
        {trail}
        <div
          className={cn(
            "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)]",
            navOpen && "lg:grid-cols-[15.5rem_minmax(0,1fr)]",
            aside &&
              desktopOpen &&
              (navOpen ? "xl:grid-cols-[15.5rem_minmax(0,1fr)_auto]" : "xl:grid-cols-[minmax(0,1fr)_auto]"),
          )}
        >
          {navOpen && (
            <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden border-r bg-sidebar max-lg:hidden [&>nav]:w-full">
              {sidebar}
            </aside>
          )}
          <div className="flex min-h-0 min-w-0 flex-col overflow-hidden">{children}</div>
          {aside}
        </div>
        <Sheet open={stepsOpen} onOpenChange={setStepsOpen}>
          <SheetContent
            side="left"
            aria-describedby={undefined}
            className="gap-0 overflow-hidden bg-sidebar p-0 pt-10 [&>nav]:w-full"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              stepsTrigger.current?.focus();
            }}
            onClick={(event) => {
              if (
                event.target instanceof Element &&
                event.target.closest(
                  "a,button:not([aria-haspopup]):not([data-slot=collapsible-trigger]):not([aria-expanded]):not(:disabled)",
                )
              )
                setStepsOpen(false);
            }}
          >
            <SheetTitle className="sr-only">Workspace steps</SheetTitle>
            {sidebar}
          </SheetContent>
        </Sheet>
      </section>
    </PanelContext.Provider>
  );
}

// Keep each studio's stream and assistant runtime above the responsive panel.
export function StudioAside({ children, onReturnFocus }: { children: ReactNode; onReturnFocus?: () => boolean }) {
  const panel = useStudioPanel();
  if (!panel) return children;
  if (panel.compact)
    return (
      <Sheet open={panel.open} onOpenChange={panel.setOpen}>
        <SheetContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!onReturnFocus?.()) panel.trigger.current?.focus();
          }}
          side="bottom"
          aria-describedby={undefined}
          // the same variant as the sheet's own `h-auto`, which would win over a plain height
          className="gap-0 overflow-hidden bg-sidebar p-0 data-[side=bottom]:h-[85dvh]"
        >
          <SheetTitle className="shrink-0 border-b px-4 py-3">Agents and activity</SheetTitle>
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    );
  return (
    <aside className={cn("relative flex min-h-0 flex-col border-l bg-sidebar max-xl:hidden", !panel.open && "hidden")}>
      {children}
    </aside>
  );
}

export function StudioAgentTabs({
  pendingNow,
  count,
  pendingChat,
}: {
  pendingNow: boolean;
  count: number;
  pendingChat: boolean;
}) {
  const indicator = <span role="img" aria-label="Decision waiting" className="size-1.5 rounded-full bg-amber-500" />;
  return (
    <TabsList
      variant="line"
      className="w-full justify-start border-b px-3 overflow-x-auto overflow-y-hidden"
      aria-label="Agent panel view"
    >
      <TabsTrigger value="now" className="flex-none">
        Now
        {pendingNow && indicator}
      </TabsTrigger>
      <TabsTrigger value="activity" className="flex-none">
        Activity <span className="font-mono text-[10.5px] text-muted-foreground">{count}</span>
      </TabsTrigger>
      <TabsTrigger value="chat" className="flex-none">
        Ask the assistant
        {pendingChat && indicator}
      </TabsTrigger>
    </TabsList>
  );
}

export function StudioStepHeader({
  number,
  stage,
  title,
  purpose,
  actions,
  segments,
  active,
}: {
  number: string;
  stage: ReactNode;
  title: string;
  purpose: string;
  actions: ReactNode;
  segments: { key: string; done: boolean; pending?: boolean }[];
  active: string;
}) {
  const still = useReducedMotion();
  const index = segments.findIndex((s) => s.key === active);
  return (
    <header className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        <span
          aria-hidden
          className="font-semibold text-3xl text-foreground/15 tabular-nums leading-none tracking-tighter sm:text-4xl"
        >
          {number.padStart(2, "0")}
        </span>
        <div className="min-w-0 flex-1 basis-56">
          <div className="truncate text-[11px] text-muted-foreground leading-tight">{stage}</div>
          <h2 className="font-semibold text-lg leading-snug tracking-tight">{title}</h2>
          <p className="mt-0.5 max-w-[78ch] text-muted-foreground text-xs leading-relaxed">{purpose}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>
      <div
        className="flex gap-1"
        role="img"
        aria-label={`Step ${index + 1} of ${segments.length}. ${segments.filter((s) => s.done).length} done`}
      >
        {segments.map((s) => (
          <span key={s.key} className="relative h-1 flex-1 overflow-hidden rounded-full bg-muted">
            {s.done && <span className="absolute inset-0 bg-foreground/35" />}
            {s.pending && <span className="absolute inset-0 bg-amber-500" />}
            {s.key === active && (
              <motion.span
                layoutId="studio-step-rail"
                className="absolute inset-0 bg-foreground"
                transition={still ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 34 }}
              />
            )}
          </span>
        ))}
      </div>
    </header>
  );
}
