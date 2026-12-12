"use client";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { ItemPicker, Qty } from "@/components/ItemPicker";
import type { BillRow, CashierData, PaymentMethod, TableCall } from "@/modules/cashier/data";
import { playSound, unlockAudio } from "@/modules/kitchen/sounds";
import { readFeatures } from "@/modules/features/features";
import { billsByTable, tableGrid, type TableBill } from "@/modules/cashier/view";
import { TableBoard } from "./TableBoard";
import { pickLocalized, type Locale } from "@/modules/i18n/config";
import { mediaUrl } from "@/modules/media/media";
import type { Category, MenuItem } from "@/modules/menu/data";
import { priceSelection } from "@/modules/menu/menu";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import { mergeCartLine, type CartLine } from "@/modules/ordering/ordering";
import { useLocalStore } from "@/lib/local-store";
import { applyOutbox, offlineRef, type OrderOp, type PayOp } from "@/modules/offline/outbox";
import { useOnline, useOutbox, type Outcome, type Runner } from "@/modules/offline/useOutbox";
import { priceCart } from "@/modules/ordering/ordering";
import { printerName, usePrinter } from "@/modules/printing/usePrinter";
import { PrinterLinkBanner } from "@/components/PrinterLinkBanner";
import { PrintTableQr } from "@/components/PrintTableQr";
import type { Line } from "@/modules/printing/layout";
import { acceptQrOrder, finishCall, pay, rejectQrOrder, sendToKitchen } from "./actions";
import { BillPanel } from "./BillPanel";
import { CounterSheet, MoveSheet, ReasonSheet, ReceiptSheet, SplitSheet, type ReasonTarget } from "./CashierSheets";
import type { ReceiptDoc } from "./Receipt";
import type { ShiftSummary } from "@/modules/cashier/shift";
import { ShiftReportSheet } from "./ShiftSheets";
import { CounterSheet as TillSheet, type CounterAction } from "./CounterSheet";
import { CloseCounterSheet } from "./CloseCounter";
import { PickupSheet } from "./PickupSheet";
import { useFitToScreen } from "@/lib/use-fit-to-screen";
import { SetupChecklist } from "@/components/SetupChecklist";
import type { SetupFacts } from "@/modules/setup/checklist";

export type Selected = { label: string; tableId: string | null };

export type Sheet =
  | { kind: "reason"; target: ReasonTarget }
  | { kind: "split" }
  | { kind: "move" }
  | { kind: "counter" }
  | { kind: "receipt"; doc: ReceiptDoc; more?: ReceiptDoc[]; autoPrint: boolean }
  | { kind: "till"; start?: CounterAction }
  | { kind: "closeCounter" }
  | { kind: "shiftReport"; shift: ShiftSummary }
  | { kind: "pickup"; id: string };

/** Shared display helpers for the cashier. */
export function useCashierText(methods: PaymentMethod[]) {
  const t = useTranslations("cashier");
  const tt = useTranslations("tables");
  return {
    tableName: (label: string) => (/^\d+$/.test(label) ? tt("tableN", { n: label }) : label),
    methodName: (id: string, stored?: string) => {
      const m = methods.find((x) => x.id === id);
      if (m?.custom || (!m && stored)) return m?.name || stored || id;
      return ["cash", "card", "tng", "grab", "duitnow"].includes(id) ? t(`methods.${id}` as "methods.cash") : id;
    },
    reasonText: (code: string) =>
      ["changedMind", "outOfStock", "wrongOrder", "duplicate", "wrongMethod", "other"].includes(code) ? t(`reasons.${code}` as "reasons.other") : code,
  };
}

export function billToDoc(b: BillRow, tableName: string, methodName: string): ReceiptDoc {
  return {
    kind: "receipt",
    receiptNo: b.receiptNo,
    tableName,
    at: b.paidAt,
    orderNos: b.orderNos,
    lines: b.items,
    subtotal: b.subtotal,
    serviceCharge: b.serviceCharge,
    serviceBp: b.serviceBp,
    sst: b.sst,
    sstBp: b.sstBp,
    rounding: b.rounding,
    total: b.total,
    methodName,
    cashReceived: b.cashReceived,
    split: b.split,
    share: b.shareNo && b.shareCount ? { no: b.shareNo, count: b.shareCount } : null,
    discount: b.discount,
    voucherName: b.voucherName,
    discountReason: b.discountReason,
    pointsEarned: b.pointsEarned,
    voided: !!b.voidedAt,
  };
}

const EMPTY: CartLine[] = [];

type Snapshot = { data: CashierData; menu: { categories: Category[]; items: MenuItem[] } } | null;

export function Cashier({
  outletId,
  data: freshData,
  menu: freshMenu,
  needsPin,
  head,
  help,
  setup,
}: {
  /** Set-up checklist facts (owners and managers only). */
  setup?: SetupFacts | null;
  /** Page heading (shown on the table grid; the table view uses the space for the bill). */
  head?: ReactNode;
  /** The "?" help button, shown next to the table name in the table view. */
  help?: ReactNode;
  outletId: string;
  needsPin: boolean;
  data: CashierData;
  menu: { categories: Category[]; items: MenuItem[] };
}) {
  const t = useTranslations("cashier");
  const f = useFormatter();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [sel, setSel] = useState<Selected | null>(null);
  const [cart, setCart] = useState<CartLine[]>(EMPTY);
  const [picking, setPicking] = useState<MenuItem | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [q, setQ] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [cat, setCat] = useState("all");
  const [leaveWarned, setLeaveWarned] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const online = useOnline();
  const printer = usePrinter();
  const billColumn = useFitToScreen<HTMLElement>(!!sel);

  // Keep the latest server data on the tablet so the till still opens offline.
  const [snap, setSnap] = useLocalStore<Snapshot>(`aomi:cashier:${outletId}`, null);
  useEffect(() => {
    if (!snap || snap.data.loadedAt < freshData.loadedAt) setSnap({ data: freshData, menu: freshMenu });
  }, [freshData, freshMenu, snap, setSnap]);
  const { data, menu } = snap && snap.data.loadedAt > freshData.loadedAt ? snap : { data: freshData, menu: freshMenu };
  const cur = data.currency;
  const text = useCashierText(data.methods);
  // A copy saved on the tablet by an older version has no features: treat as all on.
  const feat = readFeatures(data.features);

  // Queued actions (sent now when online, later when not).
  const runner = useCallback<Runner>(
    async (op) => {
      const r =
        op.kind === "order"
          ? await sendToKitchen(outletId, op.target, op.cart, op.ref)
          : op.kind === "pay"
            ? await pay(outletId, op.tableLabel, op.picks, op.methodId, op.cashReceived, op.ref, op.split)
            : ({ ok: false, error: "failed" } as const);
      if (r.ok) router.refresh();
      return r;
    },
    [outletId, router],
  );
  const outbox = useOutbox(outletId, runner);

  // Live updates: re-read orders every 5 s while no sheet is open.
  useEffect(() => {
    const id = setInterval(() => {
      if (!sheet && !picking && document.visibilityState === "visible") router.refresh();
    }, 5000);
    return () => clearInterval(id);
  }, [router, sheet, picking]);

  // Customer calls ("Call waiter" / "Request bill"): ring once for each new one.
  const calls = useMemo(() => data.calls ?? [], [data.calls]);
  const [doneCalls, setDoneCalls] = useState<string[]>([]);
  const waitingCalls = calls.filter((c) => !doneCalls.includes(c.id));
  const heardCalls = useRef<Set<string> | null>(null);
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);
  useEffect(() => {
    if (heardCalls.current === null) {
      heardCalls.current = new Set(calls.map((c) => c.id));
      return;
    }
    const fresh = calls.filter((c) => !heardCalls.current!.has(c.id));
    fresh.forEach((c) => heardCalls.current!.add(c.id));
    if (fresh.length) {
      try {
        playSound("chime");
      } catch {}
    }
  }, [calls]);
  function markCallDone(c: TableCall) {
    setDoneCalls((d) => [...d, c.id]);
    void finishCall(outletId, c.id).then((r) => {
      if (!r.ok) {
        setDoneCalls((d) => d.filter((x) => x !== c.id));
        setMsg({ text: t(`errors.${r.error}` as "errors.failed"), bad: true });
      }
    });
  }
  // A fully paid table no longer needs its "Request bill" alert.
  function clearBillCalls(label: string) {
    waitingCalls.filter((c) => c.tableLabel === label && c.kind === "bill").forEach(markCallDone);
  }
  const callList = (list: TableCall[]) =>
    list.length ? (
      <div role="alert" className="flex flex-col gap-1.5 rounded-xl border-2 border-warn bg-[color-mix(in_srgb,var(--warn)_14%,transparent)] p-3">
        {list.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold">
              {c.kind === "waiter" ? "🔔" : "🧾"} {text.tableName(c.tableLabel)} · {t(c.kind === "waiter" ? "calls.waiter" : "calls.bill")}
              <span className="ml-1.5 text-[13px] font-normal text-muted">{f.relativeTime(new Date(c.createdAt), new Date(data.loadedAt))}</span>
            </span>
            <button className="btn min-h-9 px-3 py-1.5 text-sm" disabled={!online} onClick={() => markCallDone(c)}>
              {t("calls.done")}
            </button>
          </div>
        ))}
      </div>
    ) : null;

  // QR orders waiting for staff (Staff confirm new QR orders): ring once for each new one.
  const qrWaiting = useMemo(() => data.qrWaiting ?? [], [data.qrWaiting]);
  const [doneQr, setDoneQr] = useState<string[]>([]);
  const [qrBusy, setQrBusy] = useState<string | null>(null);
  const waitingQr = qrWaiting.filter((q) => !doneQr.includes(q.id));
  const heardQr = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (heardQr.current === null) {
      heardQr.current = new Set(qrWaiting.map((q) => q.id));
      return;
    }
    const fresh = qrWaiting.filter((q) => !heardQr.current!.has(q.id));
    fresh.forEach((q) => heardQr.current!.add(q.id));
    if (fresh.length) {
      try {
        playSound("chime");
      } catch {}
    }
  }, [qrWaiting]);
  async function decideQr(id: string, accept: boolean) {
    setQrBusy(id);
    const r = accept ? await acceptQrOrder(outletId, id) : await rejectQrOrder(outletId, id);
    setQrBusy(null);
    if (r.ok || r.error === "state") setDoneQr((d) => [...d, id]);
    if (r.ok) setMsg({ text: accept ? t("qrConfirm.accepted", { no: (r.data as { orderNo: string } | undefined)?.orderNo ?? "" }) : t("qrConfirm.rejected") });
    else setMsg({ text: t(`errors.${r.error}` as "errors.failed"), bad: true });
    router.refresh();
  }
  const qrList = waitingQr.length ? (
    <div role="alert" className="flex flex-col gap-2 rounded-xl border-2 border-brand bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] p-3" data-testid="qr-waiting">
      <b className="text-sm">📱 {t("qrConfirm.title")}</b>
      {waitingQr.map((q) => (
        <div key={q.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 first-of-type:border-t-0">
          <span className="min-w-0 flex-1">
            <b>{text.tableName(q.tableLabel)}</b> · <span className="tabular-nums">{formatMoney(q.subtotal, cur)}</span>
            <span className="ml-1.5 text-[13px] text-muted">{f.relativeTime(new Date(q.createdAt), new Date(data.loadedAt))}</span>
            <span className="block text-[13px]">
              {q.lines.map((l) => `${l.qty}× ${l.name}${l.options.length ? ` (${l.options.join(", ")})` : ""}`).join(" · ")}
            </span>
          </span>
          <span className="flex gap-2">
            <button className="btn btn-sec min-h-10 px-3 py-1.5 text-sm text-bad" disabled={!online || qrBusy === q.id} onClick={() => decideQr(q.id, false)}>
              {t("qrConfirm.reject")}
            </button>
            <button className="btn min-h-10 px-3 py-1.5 text-sm" disabled={!online || qrBusy === q.id} onClick={() => decideQr(q.id, true)}>
              {t("qrConfirm.accept")}
            </button>
          </span>
        </div>
      ))}
    </div>
  ) : null;

  // Self-pickup orders: ring when a customer uploads a payment screenshot.
  const pickups = useMemo(() => data.pickups ?? [], [data.pickups]);
  const [donePickups, setDonePickups] = useState<string[]>([]);
  const waitingPickups = pickups.filter((p) => !donePickups.includes(p.id));
  const heardPickups = useRef<Set<string> | null>(null);
  useEffect(() => {
    const keys = pickups.filter((p) => p.status === "checking").map((p) => p.id + (p.receiptAt ?? ""));
    if (heardPickups.current === null) {
      heardPickups.current = new Set(keys);
      return;
    }
    const fresh = keys.filter((k) => !heardPickups.current!.has(k));
    fresh.forEach((k) => heardPickups.current!.add(k));
    if (fresh.length) {
      try {
        playSound("chime");
      } catch {}
    }
  }, [pickups]);
  // Unhappy customers (1–2 stars): ring once, show until a staff member taps "Seen".
  const lowFeedback = useMemo(() => data.lowFeedback ?? [], [data.lowFeedback]);
  const [seenFeedback, setSeenFeedback] = useLocalStore<string[]>(`aomi:fb-seen:${outletId}`, []);
  const openFeedback = lowFeedback.filter((x) => !seenFeedback.includes(x.id));
  const heardFeedback = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (heardFeedback.current === null) {
      heardFeedback.current = new Set(lowFeedback.map((x) => x.id));
      return;
    }
    const fresh = lowFeedback.filter((x) => !heardFeedback.current!.has(x.id));
    fresh.forEach((x) => heardFeedback.current!.add(x.id));
    if (fresh.length) {
      try {
        playSound("chime");
      } catch {}
    }
  }, [lowFeedback]);
  const feedbackList = openFeedback.length ? (
    <div role="alert" className="flex flex-col gap-1.5 rounded-xl border-2 border-bad bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] p-3" data-testid="feedback-alerts">
      {openFeedback.map((x) => (
        <div key={x.id} className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold">
            😟 {x.tableLabel ? text.tableName(x.tableLabel) : t("feedback.counter")} · {"★".repeat(x.rating)}
            {x.comment ? <span className="ml-1.5 font-normal">“{x.comment}”</span> : null}
          </span>
          <button className="btn btn-sec min-h-9 px-3 py-1.5 text-sm" onClick={() => setSeenFeedback((s) => [...s, x.id].slice(-50))}>
            {t("feedback.seen")}
          </button>
        </div>
      ))}
    </div>
  ) : null;

  const pickupList = waitingPickups.length ? (
    <div role="alert" className="flex flex-col gap-1.5 rounded-xl border-2 border-brand bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] p-3" data-testid="pickup-alerts">
      {waitingPickups.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold">
            🛍 {p.pickupNo} · {p.customerName} · <span className="tabular-nums">{formatMoney(p.total, cur)}</span>
            <span className={`ml-1.5 text-[13px] ${p.status === "checking" ? "text-ok" : "font-normal text-muted"}`}>
              {t(p.status === "checking" ? "pickup.screenshotIn" : "pickup.waitingPay")}
            </span>
          </span>
          <button className={`btn min-h-9 px-3 py-1.5 text-sm ${p.status === "checking" ? "" : "btn-sec"}`} onClick={() => setSheet({ kind: "pickup", id: p.id })}>
            {t(p.status === "checking" ? "pickup.check" : "pickup.view")}
          </button>
        </div>
      ))}
    </div>
  ) : null;

  const openOrders = useMemo(() => applyOutbox(data.open, outbox.ops), [data.open, outbox.ops]);
  const bills = useMemo(() => billsByTable(openOrders), [openOrders]);
  const grid = useMemo(() => tableGrid(data.tables, bills), [data.tables, bills]);
  const tableLabels = useMemo(() => new Set(data.tables.map((x) => x.label)), [data.tables]);
  // With shifts on, the cashier is locked until someone shifts in (PIN + drawer count).
  const locked = feat.shifts && !data.shift && online;
  const bill: TableBill | null = sel ? (bills.get(sel.label) ?? null) : null;
  const itemsById = useMemo(() => new Map(menu.items.map((i) => [i.id, i])), [menu.items]);
  // Without any item photos, tiles drop the picture box so twice as many fit.
  const withPhotos = useMemo(() => menu.items.some((i) => i.photoPath), [menu.items]);
  const cartTotal = cart.reduce((s, l) => {
    const it = itemsById.get(l.itemId);
    const p = it ? priceSelection(it.price, it.optionGroups, l.selection) : null;
    return s + (p?.ok ? p.unitPrice * l.qty : 0);
  }, 0);

  function open(e: Selected) {
    setSel(e);
    setCart(EMPTY);
    setQ("");
    setCat("all");
    setLeaveWarned(false);
    setMsg(null);
    window.scrollTo(0, 0);
  }

  function leave() {
    if (cart.length && !leaveWarned) {
      setLeaveWarned(true);
      setMsg({ text: t("unsentWarning"), bad: true });
      return;
    }
    setSel(null);
    setCart(EMPTY);
    setMsg(null);
  }

  function tapItem(i: MenuItem) {
    if (i.soldOut) return;
    if (i.optionGroups.length === 0) setCart((c) => mergeCartLine(c, { itemId: i.id, selection: [], qty: 1, note: "" }));
    else setPicking(i);
    setLeaveWarned(false);
  }

  function kitchenTicket(op: OrderOp): Line[] {
    return [
      { kind: "center", text: text.tableName(op.target.label), bold: true, big: true },
      { kind: "center", text: `${t("kitchenTicket")} · ${offlineRef(op.ref)}`, bold: true },
      { kind: "center", text: f.dateTime(new Date(op.at), { timeStyle: "short" }) },
      { kind: "rule" },
      ...op.lines.flatMap((l): Line[] => [
        { kind: "pair", left: `${l.qty} x ${l.name}${l.name_zh ? ` ${l.name_zh}` : ""}`, right: "", bold: true },
        ...(l.options.length ? [{ kind: "note", text: l.options.map((o) => o.choice).join(", ") } as Line] : []),
        ...(l.note ? [{ kind: "note", text: `“${l.note}”` } as Line] : []),
      ]),
      { kind: "rule" },
    ];
  }

  function send() {
    if (!sel || !cart.length) return;
    const priced = priceCart(
      cart,
      menu.items.map((i) => ({ id: i.id, price: i.price, soldOut: i.soldOut, optionGroups: i.optionGroups })),
    );
    if (!priced.ok) return setMsg({ text: t(priced.error === "soldOut" ? "errors.soldOut" : "errors.changed"), bad: true });
    const op: OrderOp = {
      kind: "order",
      ref: crypto.randomUUID(),
      at: new Date().toISOString(),
      target: sel,
      cart,
      lines: priced.lines.map((l) => ({ ...l, name: itemsById.get(l.itemId)?.name ?? "", name_zh: itemsById.get(l.itemId)?.name_zh ?? "" })),
    };
    start(async () => {
      const r = await outbox.submit<{ orderNo: string }>(op);
      if (r.status === "failed") return setMsg({ text: t(`errors.${r.error}` as "errors.failed"), bad: true });
      setCart(EMPTY);
      setLeaveWarned(false);
      if (r.status === "done") return setMsg({ text: t("sent", { no: r.data!.orderNo }) });
      // Offline: the kitchen screen can't get it yet, so print a kitchen ticket if a printer is connected.
      const printed = await printer.printLines(kitchenTicket(op));
      setMsg({ text: printed ? t("savedOfflinePrinted") : t("savedOffline") });
    });
  }

  const submitPay = useCallback((op: PayOp) => outbox.submit<BillRow>(op) as Promise<Outcome<BillRow>>, [outbox]);

  // USB printer lost by Chrome (unplugged, tablet slept): one-tap "Connect printer".
  const printerBanner = printer.link.linked === false ? <PrinterLinkBanner link={printer.link} name={printerName(printer.settings)} /> : null;
  const syncBanner =
    !online || outbox.pending || outbox.failed.length ? (
      <div role="status" className={`flex flex-col gap-1.5 rounded-xl p-3 text-sm ${online ? "bg-soft" : "bg-[color-mix(in_srgb,var(--warn)_16%,transparent)]"}`}>
        {!online ? <b>{t("offlineBanner")}</b> : null}
        {outbox.pending ? (
          <span>
            {t("pendingSync", { count: outbox.pending })}{" "}
            {online ? (
              <button className="font-bold text-brand" onClick={() => void outbox.flush()}>
                {t("syncNow")}
              </button>
            ) : null}
          </span>
        ) : null}
        {outbox.failed.map((o) => (
          <span key={o.ref} className="font-semibold text-bad">
            {o.kind === "order" ? t("failedOrder", { table: text.tableName(o.target.label) }) : o.kind === "pay" ? t("failedPay", { table: text.tableName(o.tableLabel) }) : ""}{" "}
            {t(`errors.${o.error}` as "errors.failed")}{" "}
            <button className="text-muted underline" onClick={() => outbox.dismiss(o.ref)}>
              {t("dismiss")}
            </button>
          </span>
        ))}
      </div>
    ) : null;
  const banner =
    printerBanner || syncBanner ? (
      <div className="flex flex-col gap-2">
        {printerBanner}
        {syncBanner}
      </div>
    ) : null;

  const sheets = (
    <>
      {picking ? (
        <ItemPicker
          item={picking}
          currency={cur}
          onClose={() => setPicking(null)}
          onAdd={(line) => {
            setCart((c) => mergeCartLine(c, line));
            setPicking(null);
          }}
        />
      ) : null}
      {sheet?.kind === "reason" ? (
        <ReasonSheet outletId={outletId} target={sheet.target} currency={cur} needsPin={needsPin} onClose={() => setSheet(null)} onDone={(m) => { setSheet(null); setMsg({ text: m }); }} />
      ) : null}
      {sheet?.kind === "split" && sel && bill ? (
        <SplitSheet
          outletId={outletId}
          data={data}
          bill={bill}
          onClose={() => setSheet(null)}
          onPaid={(b) => setSheet({ kind: "receipt", doc: billToDoc(b, text.tableName(b.tableLabel), text.methodName(b.methodId, b.methodName)), autoPrint: false })}
          onPaidEqual={(bs, print) => {
            const docs = bs.map((b) => billToDoc(b, text.tableName(b.tableLabel), text.methodName(b.methodId, b.methodName)));
            if (bs[0]) clearBillCalls(bs[0].tableLabel);
            setSel(null);
            setCart(EMPTY);
            setMsg({ text: t("paidEqualMsg", { count: bs.length, first: bs[0]?.receiptNo ?? "", last: bs[bs.length - 1]?.receiptNo ?? "" }) });
            setSheet({ kind: "receipt", doc: docs[0], more: docs.slice(1), autoPrint: print });
          }}
        />
      ) : null}
      {sheet?.kind === "move" && sel ? (
        <MoveSheet
          outletId={outletId}
          from={sel.label}
          grid={grid}
          currency={cur}
          onClose={() => setSheet(null)}
          onMoved={(to) => {
            setSheet(null);
            setSel(to);
            setMsg({ text: t("moved", { from: text.tableName(sel.label), to: text.tableName(to.label) }) });
          }}
        />
      ) : null}
      {sheet?.kind === "counter" ? (
        <CounterSheet
          onClose={() => setSheet(null)}
          onOpen={(name) => {
            setSheet(null);
            open({ label: name, tableId: null });
          }}
        />
      ) : null}
      {sheet?.kind === "till" ? (
        <TillSheet
          outletId={outletId}
          currency={cur}
          methods={data.methods}
          shift={data.shift}
          shiftStaff={data.shiftStaff ?? null}
          lastShift={data.lastShift ?? null}
          start={sheet.start}
          onClose={() => setSheet(null)}
          onDone={(m) => {
            setSheet(null);
            setMsg({ text: m });
            router.refresh();
          }}
          onShiftReport={(s) => {
            setSheet({ kind: "shiftReport", shift: s });
            router.refresh();
          }}
          onCloseCounter={() => setSheet({ kind: "closeCounter" })}
        />
      ) : null}
      {sheet?.kind === "pickup" && pickups.some((p) => p.id === sheet.id) ? (
        <PickupSheet
          outletId={outletId}
          pickup={pickups.find((p) => p.id === sheet.id)!}
          methods={data.methods}
          currency={cur}
          online={online}
          onClose={() => setSheet(null)}
          onAccepted={(b) => {
            setDonePickups((d) => [...d, sheet.id]);
            setMsg({ text: t("pickup.accepted") });
            router.refresh();
            if (b) setSheet({ kind: "receipt", doc: billToDoc(b, text.tableName(b.tableLabel), text.methodName(b.methodId, b.methodName)), autoPrint: false });
            else setSheet(null);
          }}
          onRejected={() => {
            setDonePickups((d) => [...d, sheet.id]);
            setSheet(null);
            setMsg({ text: t("pickup.rejected") });
            router.refresh();
          }}
        />
      ) : null}
      {sheet?.kind === "closeCounter" ? (
        <CloseCounterSheet
          outletId={outletId}
          currency={cur}
          methods={data.methods}
          shift={feat.shifts ? data.shift : null}
          unpaid={grid.filter((g) => g.bill).map((g) => ({ label: g.label, subtotal: g.bill!.subtotal }))}
          outletName={data.receipt.outletName}
          logoPath={data.receipt.logoPath}
          taxName={data.receipt.taxName}
          tableName={text.tableName}
          onClose={() => setSheet(null)}
          onFinished={() => router.refresh()}
        />
      ) : null}
      {sheet?.kind === "shiftReport" ? (
        <ShiftReportSheet shift={sheet.shift} outletName={data.receipt.outletName} currency={cur} methods={data.methods} onClose={() => setSheet(null)} />
      ) : null}
      {sheet?.kind === "receipt" ? (
        <ReceiptSheet doc={sheet.doc} more={sheet.more} info={data.receipt} currency={cur} autoPrint={sheet.autoPrint} onClose={() => setSheet(null)} />
      ) : null}
    </>
  );

  const message = msg ? (
    <p role="status" className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
      {msg.text}
    </p>
  ) : null;

  // ---------------------------------------------------------------- grid view
  if (!sel) {
    const paid = data.paidToday;
    const paidCount = paid.filter((b) => !b.voidedAt).length;
    const waiting = outbox.ops.filter((o): o is PayOp & { error?: string } => o.kind === "pay" && !o.error);
    return (
      <div className="flex flex-col gap-3.5">
        {head ? <div className="-mb-3.5">{head}</div> : null}
        {setup ? <SetupChecklist outletId={outletId} facts={setup} compact /> : null}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <p className="m-0 hidden text-sm text-muted md:block">{t("gridHint")}</p>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:gap-2.5">
            <button className="btn btn-sec" disabled={!online} onClick={() => setSheet({ kind: "closeCounter" })} data-testid="close-counter">
              🔒 {t("closeCounter")}
            </button>
            {feat.shifts ? (
              <button className="btn btn-sec" disabled={!online} onClick={() => setSheet({ kind: "till" })} data-testid="counter-button">
                🧾 {t("counterBtn")}
                {data.shift ? <span className="ml-1 hidden font-normal text-muted sm:inline">· 👤 {data.shiftStaff ?? t("shiftSince", { time: f.dateTime(new Date(data.shift.openedAt), { timeStyle: "short" }) })}</span> : null}
              </button>
            ) : null}
            <button className="btn col-span-2" disabled={locked} onClick={() => setSheet({ kind: "counter" })} data-testid="counter-order">
              + {t("counterOrder")}
            </button>
          </div>
        </div>
        {banner}
        {qrList}
        {feedbackList}
        {pickupList}
        {callList(waitingCalls)}
        {locked ? (
          <section className="flex flex-col items-center gap-3 rounded-2xl border-2 border-brand bg-[color-mix(in_srgb,var(--brand)_8%,transparent)] p-6 text-center" data-testid="shift-lock">
            <span className="text-5xl" aria-hidden>
              👋
            </span>
            <h2 className="text-2xl font-extrabold">{t("lockTitle")}</h2>
            <p className="m-0 max-w-md text-muted">{t("lockHint")}</p>
            {data.lastShift ? (
              <p className="m-0 text-sm">
                {data.lastShift.counted != null
                  ? t("lockLast", { name: data.lastShift.staff ?? "—", amount: formatMoney(data.lastShift.counted, cur), time: f.dateTime(new Date(data.lastShift.closedAt), { dateStyle: "medium", timeStyle: "short" }) })
                  : null}
              </p>
            ) : null}
            <button className="btn min-h-14 px-8 text-lg" onClick={() => setSheet({ kind: "till", start: "shiftIn" })} data-testid="lock-shift-in">
              {t("lockButton")}
            </button>
          </section>
        ) : null}
        {message}
        <TableBoard
          grid={grid}
          tableLabels={tableLabels}
          calls={waitingCalls}
          now={Date.parse(data.loadedAt)}
          currency={cur}
          disabled={locked}
          onOpen={(g) => open({ label: g.label, tableId: g.tableId })}
          tableName={text.tableName}
        />

        <details className="card group p-0" data-testid="paid-today">
          <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-3 font-bold [&::-webkit-details-marker]:hidden">
            <span aria-hidden>✅</span>
            <span className="grow">
              {t("paidToday")}
              <span className="ml-1.5 font-semibold text-muted tabular-nums">
                · {t("board.paidSummary", { count: paidCount })}
              </span>
            </span>
            {waiting.length ? <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-bold">{t("waitingSync")}</span> : null}
            <span className="text-sm text-brand group-open:hidden">{t("board.showList")} ▾</span>
            <span className="hidden text-sm text-brand group-open:inline">{t("board.hideList")} ▴</span>
          </summary>
          <div className="border-t border-line px-2 pb-2">
          {paid.length || waiting.length ? (
            <ul className="m-0 list-none p-0">
              {waiting.map((w) => (
                <li key={w.ref} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-2 py-2.5 text-sm text-muted last:border-0">
                  <span className="grow">
                    <b className="whitespace-nowrap">{offlineRef(w.ref)}</b>
                    <span className="ml-1.5 rounded-full bg-soft px-2 py-0.5 text-xs font-bold">{t("waitingSync")}</span>
                    <span className="block text-[13px]">
                      {text.tableName(w.tableLabel)} · {f.dateTime(new Date(w.at), { timeStyle: "short" })} · {text.methodName(w.methodId)}
                    </span>
                  </span>
                  <b className="tabular-nums">{formatMoney(w.totals.total, cur)}</b>
                </li>
              ))}
              {paid.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-2 py-2.5 text-sm last:border-0">
                  <span className={`min-w-0 grow ${b.voidedAt ? "text-muted" : ""}`}>
                    <b className={`whitespace-nowrap ${b.voidedAt ? "line-through" : ""}`}>{b.receiptNo}</b>
                    {b.split ? <span className="ml-1.5 rounded-full bg-soft px-2 py-0.5 text-xs font-bold">{b.shareNo ? `${t("split")} ${b.shareNo}/${b.shareCount}` : t("split")}</span> : null}
                    {b.voidedAt ? <span className="ml-1.5 rounded-full bg-soft px-2 py-0.5 text-xs font-bold text-bad">{t("voided")}</span> : null}
                    <span className="block text-[13px] text-muted">
                      {text.tableName(b.tableLabel)} · {f.dateTime(new Date(b.paidAt), { timeStyle: "short" })} · {text.methodName(b.methodId, b.methodName)}
                    </span>
                  </span>
                  <b className={`tabular-nums ${b.voidedAt ? "text-muted line-through" : ""}`}>{formatMoney(b.total, cur)}</b>
                  <span className="flex items-center gap-1 whitespace-nowrap">
                    <button
                      className="btn btn-sec min-h-9 px-3 py-1 text-[13px]"
                      onClick={() => setSheet({ kind: "receipt", doc: billToDoc(b, text.tableName(b.tableLabel), text.methodName(b.methodId, b.methodName)), autoPrint: true })}
                    >
                      {t("reprint")}
                    </button>
                    {!b.voidedAt ? (
                      <button className="min-h-9 px-2 text-[13px] font-bold text-bad disabled:opacity-40" disabled={!online} title={online ? undefined : t("needsInternet")} onClick={() => setSheet({ kind: "reason", target: { kind: "void", bill: b } })}>
                        {t("void")}
                      </button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 px-2 py-3 text-sm text-muted">{t("noPayments")}</p>
          )}
          </div>
        </details>

        {data.cancelledToday.length || data.removedToday.length ? (
          <section className="card">
            <h2 className="mb-2 text-[17px] font-bold">{t("cancelledToday")}</h2>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <tbody>
                  {data.cancelledToday.map((c) => (
                    <tr key={c.id}>
                      <td className="border-b border-line px-2.5 py-2">{t("cancelledOrder", { no: c.orderNo })}</td>
                      <td className="border-b border-line px-2.5 py-2">{text.tableName(c.tableLabel)}</td>
                      <td className="border-b border-line px-2.5 py-2">
                        {text.reasonText(c.reason)}
                        {c.note ? <span className="text-muted"> – {c.note}</span> : null}
                      </td>
                      <td className="border-b border-line px-2.5 py-2 text-right tabular-nums">{formatMoney(c.subtotal, cur)}</td>
                    </tr>
                  ))}
                  {data.removedToday.map((r) => (
                    <tr key={r.id}>
                      <td className="border-b border-line px-2.5 py-2">{t("removedItem", { qty: r.qty, name: r.name })}</td>
                      <td className="border-b border-line px-2.5 py-2">{f.dateTime(new Date(r.removedAt), { timeStyle: "short" })}</td>
                      <td className="border-b border-line px-2.5 py-2">
                        {text.reasonText(r.reason)}
                        {r.note ? <span className="text-muted"> – {r.note}</span> : null}
                      </td>
                      <td className="border-b border-line px-2.5 py-2 text-right tabular-nums">{formatMoney(r.unitPrice * r.qty, cur)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
        {sheets}
      </div>
    );
  }

  // --------------------------------------------------------------- table view
  // Shared-bill changes need the server; offline orders must sync first.
  const onlineOnlyOk = online && !(bill?.orders.some((o) => o.id.startsWith("local:")) ?? false);
  const cats = menu.categories.filter((c) => menu.items.some((i) => i.categoryId === c.id));
  const shown = menu.items
    .filter((i) => cat === "all" || i.categoryId === cat)
    .filter((i) => !q || `${i.name} ${i.name_ms} ${i.name_zh} ${i.name_th} ${i.name_id} ${i.name_vi}`.toLowerCase().includes(q.toLowerCase()));

  const cartBlock = cart.length ? (
            <div className="flex flex-col gap-1.5 rounded-xl bg-[color-mix(in_srgb,var(--brand)_7%,transparent)] p-3">
              <b>{t("newItems")}</b>
              {cart.map((l, k) => {
                const it = itemsById.get(l.itemId);
                if (!it) return null;
                const p = priceSelection(it.price, it.optionGroups, l.selection);
                const opts = it.optionGroups.flatMap((g, gi) => (l.selection[gi] ?? []).map((ci) => g.choices[ci].name));
                return (
                  <div key={`${l.itemId}-${k}`} className="flex items-start gap-2">
                    <div className="grow text-sm">
                      <b>{it.name}</b>
                      {opts.length ? <div className="text-muted">{opts.join(", ")}</div> : null}
                      {l.note ? <div className="text-warn">“{l.note}”</div> : null}
                      <div className="font-bold tabular-nums">{p.ok ? formatMoney(p.unitPrice * l.qty, cur) : ""}</div>
                    </div>
                    <Qty value={l.qty} onChange={(v) => setCart((c) => (v <= 0 ? c.filter((_, j) => j !== k) : c.map((x, j) => (j === k ? { ...x, qty: v } : x))))} />
                  </div>
                );
              })}
              <button className="btn min-h-14 w-full text-lg" disabled={pending} onClick={send}>
                {t("sendToKitchen")} · {formatMoney(cartTotal, cur)}
              </button>
            </div>
          ) : (
            <p className="m-0 text-sm text-muted">{t("tapToAdd")}</p>
          );

  return (
    <>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button className="btn btn-sec" onClick={leave}>
            ← {t("tables")}
          </button>
          <h2 className="text-2xl font-extrabold">{text.tableName(sel.label)}</h2>
          {help}
        </div>
        <div className="flex flex-wrap gap-2.5">
          {sel.tableId && online ? (
            <button className="btn btn-sec" onClick={() => setQrOpen(true)} data-testid="cashier-print-qr">
              🖨 {t("tableQr")}
            </button>
          ) : null}
          {feat.moveTable ? (
            <button className="btn btn-sec" disabled={!bill || !onlineOnlyOk} title={onlineOnlyOk ? undefined : t("needsInternet")} onClick={() => setSheet({ kind: "move" })}>
              {t("moveTable")}
            </button>
          ) : null}
          {feat.splitByItem || feat.splitEqual ? (
            <button className="btn btn-sec" disabled={!bill || !onlineOnlyOk} title={onlineOnlyOk ? undefined : t("needsInternet")} onClick={() => setSheet({ kind: "split" })}>
              {t("splitBill")}
            </button>
          ) : null}
        </div>
      </div>
      {qrOpen && sel.tableId ? (
        <PrintTableQr
          outletId={outletId}
          table={{ id: sel.tableId, label: sel.label }}
          tableName={text.tableName(sel.label)}
          businessName={data.receipt.businessName}
          logoUrl={mediaUrl(data.receipt.logoPath)}
          onClose={() => setQrOpen(false)}
        />
      ) : null}
      {banner ? <div className="mb-3">{banner}</div> : null}
      {waitingCalls.some((c) => c.tableLabel === sel.label) ? <div className="mb-3">{callList(waitingCalls.filter((c) => c.tableLabel === sel.label))}</div> : null}
      {message ? <div className="mb-3">{message}</div> : null}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <section className="flex flex-col gap-3">
          <input className="inp" value={q} placeholder={t("searchMenu")} aria-label={t("searchMenu")} onChange={(e) => setQ(e.target.value)} />
          <div className="flex gap-2 overflow-x-auto [scrollbar-width:none]">
            {[{ id: "all", name: t("all") }, ...cats.map((c) => ({ id: c.id, name: pickLocalized(c, "name", locale) }))].map((c) => (
              <button
                key={c.id}
                onClick={() => setCat(c.id)}
                aria-pressed={cat === c.id}
                className={`min-h-10 flex-none rounded-full border px-3.5 py-2 text-sm font-bold ${cat === c.id ? "border-brand bg-brand text-brand-ink" : "border-line bg-card"}`}
              >
                {c.name}
              </button>
            ))}
          </div>
          {shown.length ? (
            <div className={`grid gap-2.5 ${withPhotos ? "[grid-template-columns:repeat(auto-fill,minmax(min(100%,150px),1fr))]" : "[grid-template-columns:repeat(auto-fill,minmax(min(100%,130px),1fr))]"}`}>
              {shown.map((i) => {
                const photo = mediaUrl(i.photoPath);
                return (
                  <button
                    key={i.id}
                    disabled={i.soldOut}
                    onClick={() => tapItem(i)}
                    className={`card flex flex-col gap-1.5 p-2.5 text-left disabled:opacity-45 ${i.notNow ? "opacity-60" : ""}`}
                  >
                    {withPhotos ? (
                      <span className="h-[84px] w-full rounded-[10px] bg-soft bg-cover bg-center" style={photo ? { backgroundImage: `url("${photo}")` } : undefined} />
                    ) : null}
                    <b className="text-[15px] leading-tight">{pickLocalized(i, "name", locale)}</b>
                    <span className="flex w-full items-center justify-between">
                      <span className="text-[13px] font-bold tabular-nums">
                        {i.basePrice ? <s className="mr-1 font-normal text-muted">{formatMoney(i.basePrice, cur)}</s> : null}
                        <span className={i.basePrice ? "text-ok" : ""}>{formatMoney(i.price, cur)}</span>
                      </span>
                      {i.soldOut ? (
                        <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-bold text-muted">{t("soldOut")}</span>
                      ) : i.notNow ? (
                        <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-bold text-muted">{t("notNow")}</span>
                      ) : i.optionGroups.length ? (
                        <span className="text-xs text-muted">{t("options")}</span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-muted">{t("noItems")}</p>
          )}
        </section>

        <aside ref={billColumn} className="card flex flex-col gap-3 lg:sticky lg:top-3 lg:gap-2 lg:overflow-y-auto lg:p-3.5">
          {bill ? (
            <BillPanel
              outletId={outletId}
              top={cartBlock}
              unsent={cart.length > 0}
              needsPin={needsPin}
              key={sel.label}
              data={data}
              bill={bill}
              onSheet={setSheet}
              online={online}
              submitPay={submitPay}
              onPaidOffline={(doc, print) => {
                setSel(null);
                setCart(EMPTY);
                setMsg({ text: t("paidOffline") });
                if (print) setSheet({ kind: "receipt", doc, autoPrint: true });
              }}
              onPaid={(b, print) => {
                clearBillCalls(b.tableLabel);
                setSel(null);
                setCart(EMPTY);
                setMsg({ text: t("paidMsg", { no: b.receiptNo }) });
                if (print) setSheet({ kind: "receipt", doc: billToDoc(b, text.tableName(b.tableLabel), text.methodName(b.methodId, b.methodName)), autoPrint: true });
              }}
            />
          ) : (
            <>
              {cartBlock}
              <p className="m-0 text-muted">{t("noOpenBill")}</p>
            </>
          )}
        </aside>
      </div>
      {cart.length ? <PhoneSendBar cart={cart} total={cartTotal} currency={cur} pending={pending} onSend={send} /> : null}
      {sheets}
    </>
  );
}

/** Phones: the new items are far below the menu, so Send stays at the bottom of the screen. */
function PhoneSendBar({ cart, total, currency, pending, onSend }: { cart: CartLine[]; total: number; currency: CurrencyCode; pending: boolean; onSend: () => void }) {
  const t = useTranslations("cashier");
  const count = cart.reduce((n, l) => n + l.qty, 0);
  return (
    <>
      <div className="h-20 lg:hidden" />
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-line bg-card p-3 shadow-[0_-4px_14px_rgba(0,0,0,.08)] lg:hidden">
        <span className="grow text-sm">
          <b>{t("newItemsCount", { count })}</b> · {formatMoney(total, currency)}
        </span>
        <button className="btn min-h-12" disabled={pending} onClick={onSend}>
          {t("sendToKitchen")}
        </button>
      </div>
    </>
  );
}

export function StatusPill({ status, label }: { status: string; label: string }) {
  const cls: Record<string, string> = {
    new: "bg-[color-mix(in_srgb,var(--bad)_15%,transparent)] text-bad",
    preparing: "bg-[color-mix(in_srgb,var(--warn)_18%,transparent)] text-warn",
    ready: "bg-[color-mix(in_srgb,var(--brand)_16%,transparent)] text-brand",
    served: "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-ok",
  };
  return <span className={`w-fit rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${cls[status] ?? "bg-soft text-muted"}`}>{label}</span>;
}
