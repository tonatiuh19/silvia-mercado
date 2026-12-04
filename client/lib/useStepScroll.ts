import { useEffect, useRef, type RefObject } from "react";

/** Nearest scrolling ancestor (the portal's main panel), or null for the window. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

const GAP = 16;

/**
 * Wizards: when `key` changes (next / back / jump to a step), bring the wizard's top back into view,
 * gently, below the sticky header, and move focus to the new step's title (screen readers hear it).
 *  - never on first render, nor while `key` is null (data still loading): landing keeps its normal scroll;
 *  - does nothing if the wizard's top is already comfortably visible;
 *  - works in the window (public site) and inside a scrolling panel (account / admin portal);
 *  - prefers-reduced-motion: jumps instead of animating.
 */
export function useStepScroll<T extends HTMLElement>(key: string | number | null): RefObject<T> {
  const ref = useRef<T>(null);
  const first = useRef(true);

  useEffect(() => {
    if (key === null) return;
    if (first.current) {
      first.current = false;
      return;
    }
    const el = ref.current;
    if (!el) return;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
    const parent = scrollParent(el);
    const header = parent ? 0 : (document.querySelector<HTMLElement>(".site-header")?.offsetHeight ?? 0);
    const viewTop = parent ? parent.getBoundingClientRect().top : 0;
    const offset = el.getBoundingClientRect().top - viewTop - header - GAP;

    // Already in a good spot (top visible, not far down the screen): leave the page alone.
    const viewHeight = parent ? parent.clientHeight : window.innerHeight;
    if (offset >= 0 && offset < viewHeight * 0.25) {
      focusTitle(el);
      return;
    }
    if (parent) parent.scrollTo({ top: parent.scrollTop + offset, behavior });
    else window.scrollTo({ top: window.scrollY + offset, behavior });
    focusTitle(el);
  }, [key]);

  return ref;
}

/** Focus the step's heading without a second scroll jump. */
function focusTitle(root: HTMLElement) {
  const h = root.querySelector<HTMLElement>("[data-step-title]") ?? root.querySelector<HTMLElement>("h2, h1");
  if (!h) return;
  if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  h.focus({ preventScroll: true });
}
