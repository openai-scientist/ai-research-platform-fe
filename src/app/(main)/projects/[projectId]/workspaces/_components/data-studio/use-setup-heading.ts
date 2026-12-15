"use client";

import { useEffect, useRef } from "react";

export function useSetupHeading() {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}
