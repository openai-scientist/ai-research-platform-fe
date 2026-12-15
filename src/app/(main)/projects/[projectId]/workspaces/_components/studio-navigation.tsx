"use client";

import { type ReactNode, useEffect, useState } from "react";

import { PanelLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

export function StudioNavigation({ children }: { children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 80rem)");
    const close = () => setDrawer(false);
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);

  return (
    <>
      <div className="flex shrink-0 border-b xl:hidden">
        <Sheet open={drawer} onOpenChange={setDrawer}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="sm">
              <PanelLeft data-icon="inline-start" />
              Workspace menu
            </Button>
          </SheetTrigger>
          <SheetContent
            side="left"
            onClick={(event) => {
              const target = event.target;
              if (target instanceof Element && target.closest("a, button:not([aria-haspopup])")) setDrawer(false);
            }}
            aria-describedby={undefined}
            className="gap-0"
          >
            <SheetTitle className="p-3">Workspace menu</SheetTitle>
            <div className="flex min-h-0 flex-1 [&>nav]:w-full">{children}</div>
          </SheetContent>
        </Sheet>
      </div>
      <div className="hidden shrink-0 flex-col border-r xl:flex">
        <Button
          variant="ghost"
          size="sm"
          aria-label="Toggle workspace navigation"
          aria-expanded={!collapsed}
          className="justify-start"
          onClick={() => setCollapsed((value) => !value)}
        >
          <PanelLeft />
          {!collapsed && "Workspace"}
        </Button>
        {!collapsed && children}
      </div>
    </>
  );
}
