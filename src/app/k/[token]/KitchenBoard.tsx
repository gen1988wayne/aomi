"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import type { KitchenScreen } from "@/modules/kitchen/server";
import { playSound, unlockAudio } from "@/modules/kitchen/sounds";
import { COLUMNS, minutesSince, newTicketIds, NEXT_STATUS, type OrderStatus, type Ticket } from "@/modules/kitchen/tickets";
import { isNetworkError } from "@/modules/offline/outbox";
import { moveTicket } from "./actions";
import { readLocal, useLocalStore } from "@/lib/local-store";
import { AUTO_PRINT_OFF, enableAutoPrint, kitchenTicketLines, markPrinted, ticketsToPrint, type AutoPrintState } from "@/modules/kitchen/autoprint";
import { printerName, usePrinter } from "@/modules/printing/usePrinter";
import { PrinterLinkBanner } from "@/components/PrinterLinkBanner";
import { KitchenPrinter } from "./KitchenPrinter";

const POLL_MS = 3000;
const LATE_MIN = 15;

export function KitchenBoard({ token, screen, initial }: { token: string; screen: KitchenScreen; initial: Ticket[] }) {
  const t = useTranslations("kitchen");
  const tt = useTranslations("tables");
  const tc = useTranslations("cashier");
  const f = useFormatter();
  const [started, setStarted] = useState(false);
  // This screen's own printer and auto-print memory (kept on the tablet).
  const printer = usePrinter(`aomi:kprinter:${token}`);
  const autoKey = `aomi:kautoprint:${token}`;
  const [auto, setAuto] = useLocalStore<AutoPrintState>(autoKey, AUTO_PRINT_OFF);
  const [printerOpen, setPrinterOpen] = useState(false);
  const [printProblem, setPrintProblem] = useState<string | null>(null);
  const printing = useRef(false);
  const [tickets, setTickets] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [offline, setOffline] = useState(false);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const known = useRef<Set<string> | null>(new Set(initial.map((x) => x.id)));
  // Status taps not yet saved (offline). Kept on the tablet so a reload doesn't lose them.
  const queueKey = `aomi:kitchen-moves:${token}`;
  const pendingMoves = useRef<Map<string, OrderStatus> | null>(null);
  const moves = () => {
    if (!pendingMoves.current) {
      let saved: [string, OrderStatus][] = [];
      try {
        saved = JSON.parse(localStorage.getItem(queueKey) ?? "[]");
      } catch {}
      pendingMoves.current = new Map(saved);
    }
    return pendingMoves.current;
  };
  const persist = () => localStorage.setItem(queueKey, JSON.stringify([...moves()]));

  /** Replay saved taps in order; stop at the first network failure. */
  const replay = useCallback(async () => {
    for (const [id, status] of [...moves()]) {
      try {
        await moveTicket(token, id, status);
      } catch (e) {
        if (isNetworkError(e)) return false;
      }
    }
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const tableName = useCallback((label: string) => (/^\d+$/.test(label) ? tt("tableN", { n: label }) : label), [tt]);
  const ticketLines = useCallback(
    (x: Ticket, reprint = false) =>
      kitchenTicketLines(x, { tableName, screenName: screen.name, time: f.dateTime(new Date(x.createdAt), { timeStyle: "short" }), reprint: reprint ? t("printer.reprintMark") : undefined }),
    [tableName, screen.name, f, t],
  );

  /** Print orders not printed yet, one at a time; stop at the first failure and retry on the next refresh. */
  const autoPrint = useCallback(
    async (list: Ticket[]) => {
      if (printing.current || printer.settings.mode === "dialog") return;
      const todo = ticketsToPrint(list, readLocal(autoKey, AUTO_PRINT_OFF));
      if (!todo.length) return;
      printing.current = true;
      try {
        for (const x of todo) {
          const ok = await printer.printLines(ticketLines(x));
          if (!ok) {
            setPrintProblem(tc(`printerProblem.${printer.usbProblem()}`));
            return;
          }
          setPrintProblem(null);
          setAuto((st) => markPrinted(st, [x.id], Date.now()));
        }
      } finally {
        printing.current = false;
      }
    },
    [printer, ticketLines, autoKey, setAuto, tc],
  );

  const refresh = useCallback(async () => {
    try {
      if (moves().size) await replay();
      const r = await fetch(`/k/${encodeURIComponent(token)}/feed`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const body = (await r.json()) as { tickets: Ticket[]; serverTime: number };
      // Keep optimistic moves until the server agrees.
      const merged = body.tickets
        .map((x) => {
          const want = moves().get(x.id);
          if (!want) return x;
          if (want === x.status) {
            moves().delete(x.id);
            persist();
          }
          return { ...x, status: want };
        })
        .filter((x) => x.status !== "served");
      const fresh = newTicketIds(known.current, merged);
      known.current = new Set(merged.map((x) => x.id));
      if (fresh.length) {
        playSound(screen.sound);
        setFlash(new Set(fresh));
      }
      setTickets(merged);
      setNow(body.serverTime);
      setOffline(false);
      void autoPrint(merged);
    } catch {
      setOffline(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, screen.sound, replay, autoPrint]);

  useEffect(() => {
    if (!started) return;
    const poll = setInterval(refresh, POLL_MS);
    const tick = setInterval(() => setNow((n) => n + 30000), 30000);
    // Keep the tablet screen on while the kitchen screen is open.
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      void lock?.release().catch(() => {});
    };
  }, [started, refresh]);

  function move(id: string, status: OrderStatus) {
    moves().set(id, status);
    persist();
    setTickets((ts) => ts.map((x) => (x.id === id ? { ...x, status } : x)).filter((x) => x.status !== "served"));
    moveTicket(token, id, status)
      .then((ok) => {
        if (!ok) {
          // Rejected (e.g. order cancelled at the till): drop the tap and show the real state.
          moves().delete(id);
          persist();
          void refresh();
        }
      })
      .catch((e) => {
        // Offline: keep the tap; it is replayed with the next successful refresh.
        if (isNetworkError(e)) setOffline(true);
      });
  }

  if (!started) {
    return (
      <div className="grid min-h-screen grow place-items-center bg-[#16130f] p-4 text-center text-[#f3eee9]">
        <div className="flex max-w-[420px] flex-col items-center gap-3">
          <div className="text-[19px] font-extrabold">{screen.businessName}</div>
          <h1 className="text-[clamp(30px,5vw,48px)] font-extrabold text-white">{screen.name}</h1>
          <button
            className="btn min-h-14 rounded-[14px] text-lg"
            onClick={() => {
              unlockAudio();
              playSound(screen.sound);
              setStarted(true);
              setNow(Date.now());
              void refresh();
            }}
          >
            {t("tapToStart")}
          </button>
          <p className="text-[#cfc6bd]">{t("tapToStartHint")}</p>
        </div>
      </div>
    );
  }

  return (
    <div data-theme="dark" className="min-h-screen grow bg-[#16130f] p-3.5 text-[#f3eee9]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="text-[19px] font-extrabold">
          {screen.businessName} · <span className="text-[#cfc6bd]">{screen.name}</span>
        </div>
        <div className="flex items-center gap-2.5">
          {offline ? <span className="rounded-full bg-[#c2362b] px-2.5 py-0.5 text-xs font-bold text-white">{t("offline")}</span> : null}
          <button
            className={`rounded-full px-3 py-1.5 text-sm font-bold ${printProblem ? "bg-[#c2362b] text-white" : auto.enabledAt && printer.settings.mode !== "dialog" ? "bg-[#2f9e63] text-white" : "bg-[#2a2420] text-[#f3eee9]"}`}
            onClick={() => setPrinterOpen(true)}
          >
            🖨 {printProblem ? t("printer.problem") : auto.enabledAt && printer.settings.mode !== "dialog" ? t("printer.autoOn") : t("printer.button")}
          </button>
          <LanguageSwitcher />
        </div>
      </div>
      {printer.link.linked === false ? (
        <div className="mb-3">
          <PrinterLinkBanner link={printer.link} name={printerName(printer.settings)} dark />
        </div>
      ) : null}
      {printProblem ? (
        <p role="alert" className="mt-0 mb-3 rounded-xl bg-[#c2362b] p-3 font-semibold text-white">
          {printProblem}
        </p>
      ) : null}
      {printerOpen ? (
        <KitchenPrinter
          printer={printer}
          wizKey={`aomi:kprinter-wizard:${token}`}
          autoOn={!!auto.enabledAt}
          onAuto={(on) => setAuto(on ? enableAutoPrint(new Date()) : AUTO_PRINT_OFF)}
          onTest={() =>
            printer.printLines(
              ticketLines({
                id: "test",
                orderNo: "TEST",
                tableLabel: "1",
                customerName: null,
                status: "new",
                createdAt: new Date().toISOString(),
                lines: [{ qty: 1, name: "Nasi lemak", name_zh: "椰浆饭", options: [{ choice: "Extra sambal" }], note: "", categoryId: null }],
              }),
            )
          }
          onClose={() => setPrinterOpen(false)}
        />
      ) : null}
      <div className="grid gap-3 md:grid-cols-3">
        {COLUMNS.map((col) => {
          const list = tickets.filter((x) => x.status === col);
          return (
            <section key={col} aria-label={t(`col.${col}`)}>
              <h2 className="mx-1 mt-1 mb-2.5 text-[17px] font-bold text-[#cfc6bd]">
                {t(`col.${col}`)} · {list.length}
              </h2>
              {list.length === 0 ? <p className="p-1 text-[#8f857c]">{t("none")}</p> : null}
              {list.map((x) => {
                const mins = minutesSince(x.createdAt, now);
                const next = NEXT_STATUS[x.status];
                const border = { new: "border-t-[#e5483a]", preparing: "border-t-[#e0a12b]", ready: "border-t-[#2f9e63]", served: "" }[x.status];
                return (
                  <article
                    key={x.id}
                    className={`mb-2.5 rounded-xl border-t-[6px] bg-[#f8f4ee] px-3.5 py-3 text-[#1f1a17] ${border} ${
                      flash.has(x.id) && x.status === "new" ? "motion-safe:animate-pulse" : ""
                    }`}
                    onAnimationIteration={() => setFlash((f) => (f.size ? new Set() : f))}
                  >
                    <div className="flex items-center justify-between">
                      <b className="text-xl">{tableName(x.tableLabel)}</b>
                      <span className={`text-sm font-bold ${mins >= LATE_MIN ? "text-[#c2362b]" : "text-[#6f6760]"}`}>
                        {x.orderNo} · {t("minutes", { n: mins })}
                      </span>
                    </div>
                    {x.customerName ? <div className="text-sm font-semibold">{x.customerName}</div> : null}
                    <ul className="mt-2 mb-0 list-none p-0">
                      {x.lines.map((l, i) => (
                        <li key={i} className="border-t border-dashed border-[#d9d0c5] py-1 font-semibold">
                          {l.qty} × {l.name}
                          {l.name_zh ? ` ${l.name_zh}` : ""}
                          {l.options.length ? <div className="text-sm font-medium">{l.options.map((o) => o.choice).join(", ")}</div> : null}
                          {l.note ? <div className="text-sm text-[#c2362b]">“{l.note}”</div> : null}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-2.5 flex gap-2">
                      {x.status !== "new" ? (
                        <button
                          className="btn min-h-11 border border-[#d9d0c5] bg-transparent px-3 text-[#6f6760]"
                          aria-label={t("back")}
                          title={t("back")}
                          onClick={() => move(x.id, x.status === "ready" ? "preparing" : "new")}
                        >
                          ↩
                        </button>
                      ) : null}
                      {printer.settings.mode !== "dialog" ? (
                        <button
                          className="btn min-h-11 border border-[#d9d0c5] bg-transparent px-3 text-[#6f6760]"
                          aria-label={t("printer.reprint")}
                          title={t("printer.reprint")}
                          onClick={async () => {
                            const ok = await printer.printLines(ticketLines(x, true));
                            setPrintProblem(ok ? null : tc(`printerProblem.${printer.usbProblem()}`));
                          }}
                        >
                          🖨
                        </button>
                      ) : null}
                      {next ? (
                        <button className="btn grow" onClick={() => move(x.id, next)}>
                          {t(`action.${x.status}`)}
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}
