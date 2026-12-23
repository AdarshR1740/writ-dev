import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { CleanTextarea } from "./ui";

/** A text box as tall as its text. */
export function GrowTextarea(props: ComponentProps<typeof CleanTextarea>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      el.style.height = "auto";
      // One pixel more than measured: the browser rounds these numbers, and a box short by a fraction shows a scrollbar.
      el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight + 1}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [props.value]);
  return <CleanTextarea rows={1} {...props} ref={ref} />;
}
