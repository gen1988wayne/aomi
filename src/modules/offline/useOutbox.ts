"use client";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useLocalStore } from "@/lib/local-store";
import { isNetworkError, type Op } from "./outbox";

export type RunResult<T> = { ok: true; data?: T } | { ok: false; error: string };
/** Sends one queued action to the server. Throws on network failure. */
export type Runner = (op: Op) => Promise<RunResult<unknown>>;

export type Outcome<T> = { status: "done"; data?: T } | { status: "queued" } | { status: "failed"; error: string };

const EMPTY: Op[] = [];

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};
/** Browser online flag (true during server render). */
export function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

/**
 * Queue of actions for one outlet, kept on this device, replayed in order.
 * Stops at the first network failure (tries again later); a real error marks
 * that action failed so staff can see and dismiss it.
 */
export function useOutbox(key: string, run: Runner) {
  const [ops, setOps] = useLocalStore<Op[]>(`aomi:outbox:${key}`, EMPTY);
  const running = useRef<Promise<void> | null>(null);
  const results = useRef(new Map<string, Outcome<unknown>>());
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  }, [run]);
  const opsRef = useRef(ops);
  useEffect(() => {
    opsRef.current = ops;
  }, [ops]);

  const flush = useCallback(async () => {
    if (running.current) return running.current;
    const run = async () => {
      for (;;) {
        const next = opsRef.current.find((o) => !o.error);
        if (!next) return;
        let r: RunResult<unknown>;
        try {
          r = await runRef.current(next);
        } catch (e) {
          console.warn("[aomi outbox]", next.kind, e);
          if (isNetworkError(e)) return;
          r = { ok: false, error: "failed" };
        }
        results.current.set(next.ref, r.ok ? { status: "done", data: r.data } : { status: "failed", error: r.error });
        const update = (list: Op[]) => (r.ok ? list.filter((o) => o.ref !== next.ref) : list.map((o) => (o.ref === next.ref ? { ...o, error: r.ok ? undefined : r.error } : o)));
        opsRef.current = update(opsRef.current);
        setOps(update);
      }
    };
    // Set `running` before clearing it: a run with nothing to send finishes
    // immediately, and clearing first would leave it marked busy forever.
    const p: Promise<void> = run().finally(() => {
      if (running.current === p) running.current = null;
    });
    running.current = p;
    return p;
  }, [setOps]);

  /** Queue an action and try to send it now. */
  const submit = useCallback(
    async <T,>(op: Op): Promise<Outcome<T>> => {
      opsRef.current = [...opsRef.current, op];
      setOps((l) => [...l, op]);
      await flush();
      // A flush already running may have handled it; wait for that one too.
      if (running.current) await running.current;
      return (results.current.get(op.ref) as Outcome<T> | undefined) ?? { status: "queued" };
    },
    [flush, setOps],
  );

  const dismiss = useCallback((ref: string) => setOps((l) => l.filter((o) => o.ref !== ref)), [setOps]);

  // Retry when the connection comes back, and every 15 s while anything waits.
  useEffect(() => {
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    const id = setInterval(() => {
      if (opsRef.current.some((o) => !o.error)) void flush();
    }, 15000);
    const first = setTimeout(() => void flush(), 0);
    return () => {
      window.removeEventListener("online", onOnline);
      clearInterval(id);
      clearTimeout(first);
    };
  }, [flush]);

  return { ops, submit, flush, dismiss, pending: ops.filter((o) => !o.error).length, failed: ops.filter((o) => o.error) };
}
