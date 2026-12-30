/** Asks before the tab closes while a file is on its way: the browser would drop the rest of it. */
const holds = new Set<symbol>();

const warn = (event: BeforeUnloadEvent) => event.preventDefault();

/** Holds the page until the returned function is called. */
export function holdPage(): () => void {
  if (typeof window === "undefined") return () => undefined;
  const hold = Symbol("upload");
  if (holds.size === 0) window.addEventListener("beforeunload", warn);
  holds.add(hold);
  return () => {
    if (holds.delete(hold) && holds.size === 0) window.removeEventListener("beforeunload", warn);
  };
}

/** Lets the page go at once, for example when the reader signs out. */
export function releasePage() {
  if (holds.size === 0) return;
  holds.clear();
  window.removeEventListener("beforeunload", warn);
}
