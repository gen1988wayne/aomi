"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Registers the offline service worker (production only) and clears cached pages on the sign-in screen. */
export function ServiceWorker() {
  const path = usePathname();
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => reg.active?.postMessage({ type: "cache-page", url: location.href }))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (path === "/login" || path === "/") navigator.serviceWorker?.controller?.postMessage("clear");
  }, [path]);
  return null;
}
