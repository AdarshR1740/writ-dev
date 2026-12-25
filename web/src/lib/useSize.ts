import { useLayoutEffect, useState, type RefObject } from "react";

/** How much room the page's content has: what fits side by side depends on this, not on the window. */
export type Size = "wide" | "medium" | "narrow";
export const sizeOf = (width: number): Size => (width < 640 ? "narrow" : width < 820 ? "medium" : "wide");

/** The size of an element, kept up to date. A browser that can't watch it gets the wide layout. */
export function useSize(ref: RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>("wide");
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setSize(sizeOf(el.getBoundingClientRect().width));
    measure();
    // In the next frame: a new layout changes this element's height, which must not happen while the browser is measuring it.
    let frame = 0;
    const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); });
    observer.observe(el);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [ref]);
  return size;
}
