"use client";
import { useEffect, useRef } from "react";

const WIDE = "(min-width: 1024px)";

/**
 * On wide screens (tablet landscape, desktop), keep an element's bottom edge
 * on screen: its height becomes the space from its top to the bottom of the
 * window, updated while scrolling and resizing. Pair with `sticky top-…` so
 * it stays in view. On narrow screens nothing changes.
 */
export function useFitToScreen<T extends HTMLElement>(active = true, gap = 12) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const wide = window.matchMedia(WIDE);
    let frame = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!wide.matches) {
          el.style.height = "";
          return;
        }
        const top = Math.max(el.getBoundingClientRect().top, 0);
        el.style.height = `${Math.max(320, window.innerHeight - top - gap)}px`;
      });
    };
    fit();
    // Messages or banners above it change where it starts.
    const watch = new ResizeObserver(fit);
    watch.observe(document.body);
    window.addEventListener("scroll", fit, { passive: true });
    window.addEventListener("resize", fit);
    wide.addEventListener("change", fit);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      window.removeEventListener("scroll", fit);
      window.removeEventListener("resize", fit);
      wide.removeEventListener("change", fit);
      el.style.height = "";
    };
  }, [active, gap]);
  return ref;
}
