"use client";
import { useCallback, useSyncExternalStore } from "react";

/**
 * JSON value in localStorage as React state (shared across components and
 * tabs). Renders `fallback` on the server and before hydration.
 */
const cache = new Map<string, { raw: string | null; value: unknown }>();
const EVENT = "aomi:local-store";

function read<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  let value: T = fallback;
  try {
    if (raw !== null) value = JSON.parse(raw) as T;
  } catch {}
  cache.set(key, { raw, value });
  return value;
}

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

/** Current value without subscribing (e.g. inside an async loop). */
export function readLocal<T>(key: string, fallback: T): T {
  return read(key, fallback);
}

export function writeLocal(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new Event(EVENT));
}

export function useLocalStore<T>(key: string, fallback: T): [T, (next: T | ((cur: T) => T)) => void] {
  const value = useSyncExternalStore(subscribe, () => read(key, fallback), () => fallback);
  const set = useCallback(
    (next: T | ((cur: T) => T)) => {
      const cur = read(key, fallback);
      writeLocal(key, typeof next === "function" ? (next as (c: T) => T)(cur) : next);
    },
    [key, fallback],
  );
  return [value, set];
}

/** A random id for this browser, created on first use. */
export function browserSessionId(key = "aomi:session"): string {
  let v = localStorage.getItem(key);
  if (!v || !/^[0-9a-f-]{36}$/i.test(v)) {
    v = crypto.randomUUID();
    localStorage.setItem(key, v);
  }
  return v;
}
