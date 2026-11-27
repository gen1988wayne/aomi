"use client";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { ItemPicker, Qty } from "@/components/ItemPicker";
import type { BillRow, CashierData, PaymentMethod } from "@/modules/cashier/data";
import { billsByTable, tableGrid, type TableBill } from "@/modules/cashier/view";
import { pickLocalized, type Locale } from "@/modules/i18n/config";
import { mediaUrl } from "@/modules/media/media";
import type { Category, MenuItem } from "@/modules/menu/data";
import { priceSelection } from "@/modules/menu/menu";
import { formatMoney } from "@/modules/money";
import { mergeCartLine, type CartLine } from "@/modules/ordering/ordering";
import { sendToKitchen } from "./actions";
import { BillPanel } from "./BillPanel";
import { CounterSheet, MoveSheet, ReasonSheet, ReceiptSheet, SplitSheet, type ReasonTarget } from "./CashierSheets";
import type { ReceiptDoc } from "./Receipt";

export type Selected = { label: string; tableId: string | null };

export type Sheet =
  | { kind: "reason"; target: ReasonTarget }
  | { kind: "split" }
  | { kind: "move" }
  | { kind: "counter" }
  | { kind: "receipt"; doc: ReceiptDoc; autoPrint: boolean };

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
    voided: !!b.voidedAt,
  };
}

const EMPTY: CartLine[] = [];

export function Cashier({
  outletId,
  data,
  menu,
}: {
  outletId: string;
  data: CashierData;
  menu: { categories: Category[]; items: MenuItem[] };
}) {
  const t = useTranslations("cashier");
  const tk = useTranslations("customer.status");
  const f = useFormatter();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const text = useCashierText(data.methods);
  const [sel, setSel] = useState<Selected | null>(null);
  const [cart, setCart] = useState<CartLine[]>(EMPTY);
  const [picking, setPicking] = useState<MenuItem | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [leaveWarned, setLeaveWarned] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const cur = data.currency;

  // Live updates: re-read orders every 5 s while no sheet is open.
  useEffect(() => {
    const id = setInterval(() => {
      if (!sheet && !picking && document.visibilityState === "visible") router.refresh();
    }, 5000);
    return () => clearInterval(id);
  }, [router, sheet, picking]);

  const bills = useMemo(() => billsByTable(data.open), [data.open]);
  const grid = useMemo(() => tableGrid(data.tables, bills), [data.tables, bills]);
  const bill: TableBill | null = sel ? (bills.get(sel.label) ?? null) : null;
  const itemsById = useMemo(() => new Map(menu.items.map((i) => [i.id, i])), [menu.items]);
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

  function send() {
    if (!sel || !cart.length) return;
    start(async () => {
      const r = await sendToKitchen(outletId, sel, cart);
      if (r.ok) {
        setCart(EMPTY);
        setLeaveWarned(false);
        setMsg({ text: t("sent", { no: r.data!.orderNo }) });
      } else setMsg({ text: t(`errors.${r.error}` as "errors.failed"), bad: true });
    });
  }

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
        <ReasonSheet outletId={outletId} target={sheet.target} currency={cur} onClose={() => setSheet(null)} onDone={(m) => { setSheet(null); setMsg({ text: m }); }} />
      ) : null}
      {sheet?.kind === "split" && sel && bill ? (
        <SplitSheet
          outletId={outletId}
          data={data}
          bill={bill}
          onClose={() => setSheet(null)}
          onPaid={(b) => setSheet({ kind: "receipt", doc: billToDoc(b, text.tableName(b.tableLabel), text.methodName(b.methodId, b.methodName)), autoPrint: false })}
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
      {sheet?.kind === "receipt" ? (
        <ReceiptSheet doc={sheet.doc} info={data.receipt} currency={cur} autoPrint={sheet.autoPrint} onClose={() => setSheet(null)} />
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
    return (
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <p className="m-0 text-sm text-muted">{t("gridHint")}</p>
          <button className="btn" onClick={() => setSheet({ kind: "counter" })}>
            + {t("counterOrder")}
          </button>
        </div>
        {message}
        <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,170px),1fr))]">
          {grid.map((g) => (
            <button
              key={g.label}
              onClick={() => open({ label: g.label, tableId: g.tableId })}
              className={`flex min-h-24 flex-col gap-1 rounded-[14px] border bg-card p-3.5 text-left ${g.bill ? "border-brand shadow-[inset_0_0_0_1px_var(--brand)]" : "border-line"}`}
            >
              <b>{text.tableName(g.label)}</b>
              {g.bill ? (
                <>
                  <span className="font-bold tabular-nums">{formatMoney(g.bill.subtotal, cur)}</span>
                  <span className="text-[13px]">
                    {t("orderCount", { count: g.bill.orders.length })} · {f.dateTime(new Date(g.bill.firstAt), { timeStyle: "short" })}
                  </span>
                  <StatusPill status={g.bill.status} label={tk(g.bill.status)} />
                </>
              ) : (
                <span className="text-[13px] opacity-60">{t("freeTable")}</span>
              )}
            </button>
          ))}
        </div>

        <section className="card">
          <h2 className="mb-2 text-[17px] font-bold">{t("paidToday")}</h2>
          {paid.length ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="text-left text-[13px] text-muted">
                    <th className="border-b border-line px-2.5 py-2">{t("col.receipt")}</th>
                    <th className="border-b border-line px-2.5 py-2">{t("col.table")}</th>
                    <th className="border-b border-line px-2.5 py-2">{t("col.time")}</th>
                    <th className="border-b border-line px-2.5 py-2">{t("col.method")}</th>
                    <th className="border-b border-line px-2.5 py-2 text-right">{t("col.total")}</th>
                    <th className="border-b border-line px-2.5 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {paid.map((b) => (
                    <tr key={b.id} className={b.voidedAt ? "text-muted line-through" : ""}>
                      <td className="border-b border-line px-2.5 py-2 whitespace-nowrap">
                        {b.receiptNo}
                        {b.split ? <span className="ml-1.5 rounded-full bg-soft px-2 py-0.5 text-xs font-bold no-underline">{t("split")}</span> : null}
                        {b.voidedAt ? <span className="ml-1.5 rounded-full bg-soft px-2 py-0.5 text-xs font-bold text-bad">{t("voided")}</span> : null}
                      </td>
                      <td className="border-b border-line px-2.5 py-2">{text.tableName(b.tableLabel)}</td>
                      <td className="border-b border-line px-2.5 py-2">{f.dateTime(new Date(b.paidAt), { timeStyle: "short" })}</td>
                      <td className="border-b border-line px-2.5 py-2">{text.methodName(b.methodId, b.methodName)}</td>
                      <td className="border-b border-line px-2.5 py-2 text-right font-bold tabular-nums">{formatMoney(b.total, cur)}</td>
                      <td className="border-b border-line px-2.5 py-2 text-right whitespace-nowrap no-underline">
                        <button
                          className="btn btn-sec min-h-8 px-2.5 py-1 text-[13px]"
                          onClick={() => setSheet({ kind: "receipt", doc: billToDoc(b, text.tableName(b.tableLabel), text.methodName(b.methodId, b.methodName)), autoPrint: true })}
                        >
                          {t("reprint")}
                        </button>{" "}
                        {!b.voidedAt ? (
                          <button className="px-2 text-[13px] font-bold text-bad" onClick={() => setSheet({ kind: "reason", target: { kind: "void", bill: b } })}>
                            {t("void")}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="m-0 text-sm text-muted">{t("noPayments")}</p>
          )}
        </section>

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
  const cats = menu.categories.filter((c) => menu.items.some((i) => i.categoryId === c.id));
  const shown = menu.items
    .filter((i) => cat === "all" || i.categoryId === cat)
    .filter((i) => !q || `${i.name} ${i.name_ms} ${i.name_zh}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button className="btn btn-sec" onClick={leave}>
            ← {t("tables")}
          </button>
          <h2 className="text-2xl font-extrabold">{text.tableName(sel.label)}</h2>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button className="btn btn-sec" disabled={!bill} onClick={() => setSheet({ kind: "move" })}>
            {t("moveTable")}
          </button>
          <button className="btn btn-sec" disabled={!bill} onClick={() => setSheet({ kind: "split" })}>
            {t("splitBill")}
          </button>
        </div>
      </div>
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
            <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,150px),1fr))]">
              {shown.map((i) => {
                const photo = mediaUrl(i.photoPath);
                return (
                  <button
                    key={i.id}
                    disabled={i.soldOut}
                    onClick={() => tapItem(i)}
                    className="card flex flex-col gap-1.5 p-2.5 text-left disabled:opacity-45"
                  >
                    <span className="h-[84px] w-full rounded-[10px] bg-soft bg-cover bg-center" style={photo ? { backgroundImage: `url("${photo}")` } : undefined} />
                    <b className="text-[15px] leading-tight">{pickLocalized(i, "name", locale)}</b>
                    <span className="flex w-full items-center justify-between">
                      <span className="text-[13px] font-bold tabular-nums">{formatMoney(i.price, cur)}</span>
                      {i.soldOut ? (
                        <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-bold text-muted">{t("soldOut")}</span>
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

        <aside className="card flex flex-col gap-3 lg:sticky lg:top-[120px] lg:max-h-[calc(100vh-140px)] lg:overflow-auto">
          {cart.length ? (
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
          )}
          {bill ? (
            <BillPanel
              key={sel.label}
              outletId={outletId}
              data={data}
              bill={bill}
              onSheet={setSheet}
              onPaid={(b, print) => {
                setSel(null);
                setCart(EMPTY);
                setMsg({ text: t("paidMsg", { no: b.receiptNo }) });
                if (print) setSheet({ kind: "receipt", doc: billToDoc(b, text.tableName(b.tableLabel), text.methodName(b.methodId, b.methodName)), autoPrint: true });
              }}
            />
          ) : (
            <p className="m-0 text-muted">{t("noOpenBill")}</p>
          )}
        </aside>
      </div>
      {sheets}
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
