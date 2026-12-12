"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition, type ReactNode } from "react";
import { Sheet as Dialog } from "@/components/Sheet";
import type { BillRow, CashierData } from "@/modules/cashier/data";
import type { TableBill } from "@/modules/cashier/view";
import { calcTotals, cashChange, discountFor, formatAmount, formatMoney, formatMoneyShort, manualDiscountFor, pointsFor, quickCashAmounts, toDecimalString, toMinor } from "@/modules/money";
import { usePrinter } from "@/modules/printing/usePrinter";
import { readFeatures } from "@/modules/features/features";
import { offlineRef, picksFor, type PayOp } from "@/modules/offline/outbox";
import type { Outcome } from "@/modules/offline/useOutbox";
import type { ReceiptDoc } from "./Receipt";
import { StatusPill, useCashierText, type Sheet } from "./Cashier";
import { payWithMember, type MemberHit, type TillDiscount } from "./actions";
import { DiscountSheet } from "./DiscountSheet";
import { MemberBox } from "./MemberBox";

export function BillPanel({
  outletId,
  data,
  bill,
  onSheet,
  onPaid,
  onPaidOffline,
  online,
  submitPay,
  top,
  unsent = false,
  needsPin = false,
}: {
  /** Cashiers and waiters need a manager's PIN for a discount. */
  needsPin?: boolean;
  /** New items not yet sent to the kitchen: they must be sent before paying. */
  unsent?: boolean;
  outletId: string;
  /** Shown above the bill in the scrolling part (the new items being added). */
  top?: ReactNode;
  data: CashierData;
  bill: TableBill;
  onSheet: (s: Sheet) => void;
  onPaid: (b: BillRow, print: boolean) => void;
  onPaidOffline: (doc: ReceiptDoc, print: boolean) => void;
  online: boolean;
  submitPay: (op: PayOp) => Promise<Outcome<BillRow>>;
}) {
  const t = useTranslations("cashier");
  const tk = useTranslations("customer.status");
  const tc = useTranslations("common");
  const f = useFormatter();
  const text = useCashierText(data.methods);
  const cur = data.currency;
  const methods = data.methods.filter((m) => m.on);
  const [methodId, setMethodId] = useState(methods[0]?.id ?? "");
  const [cashIn, setCashIn] = useState("");
  const [confirm, setConfirm] = useState<null | { print: boolean }>(null);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const printer = usePrinter();
  const method = methods.find((m) => m.id === methodId);
  const isCash = !!method?.cash;
  // Member and voucher (payment screen only).
  const [member, setMember] = useState<MemberHit | null>(null);
  const [voucherCode, setVoucherCode] = useState<string | null>(null);
  const voucher = member?.vouchers.find((v) => v.code === voucherCode) ?? null;
  // Manual discount (one per bill: choosing a voucher removes it, and the other way round).
  const [manual, setManual] = useState<TillDiscount | null>(null);
  const [editDiscount, setEditDiscount] = useState<null | { error: string | null }>(null);
  const discount = voucher ? (discountFor(bill.subtotal, voucher) ?? 0) : manual ? manualDiscountFor(bill.subtotal, manual) : 0;
  const tot = calcTotals(bill.subtotal, data.tax, cur, isCash, discount);
  const willEarn = member && member.loyalty.pointsOn ? pointsFor(tot.total, member.loyalty.pointsPerUnit, cur) : 0;
  // Members need the server; orders taken offline must sync first.
  const memberOk = online && !bill.orders.some((o) => o.id.startsWith("local:"));
  const notServed = bill.orders.filter((o) => o.status !== "served").length;

  let cashMinor: number | null = null;
  try {
    cashMinor = isCash && cashIn.trim() ? toMinor(cashIn, cur) : null;
  } catch {
    cashMinor = null;
  }
  const change = cashMinor !== null ? cashChange(tot.total, cashMinor) : null;

  function preBill() {
    onSheet({
      kind: "receipt",
      autoPrint: true,
      doc: {
        kind: "prebill",
        tableName: text.tableName(bill.label),
        at: new Date().toISOString(),
        orderNos: bill.orders.map((o) => o.orderNo),
        lines: mergeForPrint(bill),
        subtotal: tot.subtotal,
        serviceCharge: tot.serviceCharge,
        serviceBp: data.tax.serviceChargeBp,
        sst: tot.sst,
        sstBp: data.tax.sstBp,
        rounding: tot.rounding,
        total: tot.total,
      },
    });
  }

  function askPay(print: boolean) {
    setError(null);
    if (change && !change.ok) return setError(t("errors.short"));
    if (isCash && cashIn.trim() && cashMinor === null) return setError(t("errors.cashInvalid"));
    setConfirm({ print });
  }

  function doPay() {
    if (!confirm) return;
    const lines = bill.orders.flatMap((o) => o.lines);
    if (member || voucherCode || manual) {
      const print = confirm.print;
      start(async () => {
        const r = await payWithMember(
          outletId,
          bill.label,
          lines.map((l) => ({ lineId: l.id, qty: l.qty })),
          methodId,
          cashMinor,
          crypto.randomUUID(),
          member?.id ?? null,
          voucherCode,
          manual,
        );
        setConfirm(null);
        if (!r.ok) {
          const msg = t(`errors.${r.error}` as "errors.failed");
          // PIN problems: reopen the discount so the PIN can be typed again.
          if (manual && (r.error === "pinWrong" || r.error === "pinRequired" || r.error === "pinLocked")) {
            setManual({ ...manual, pin: null });
            return setEditDiscount({ error: msg });
          }
          return setError(msg);
        }
        if (isCash) void printer.openDrawer();
        onPaid(r.data!, print);
      });
      return;
    }
    const op: PayOp = {
      kind: "pay",
      ref: crypto.randomUUID(),
      at: new Date().toISOString(),
      tableLabel: bill.label,
      // Exactly the lines on screen, so an order arriving meanwhile isn't paid by mistake.
      picks: picksFor(lines),
      split: false,
      methodId,
      isCash,
      cashReceived: cashMinor,
      totals: tot,
      receiptLines: mergeForPrint(bill),
      orderNos: bill.orders.map((o) => o.orderNo),
    };
    start(async () => {
      const r = await submitPay(op);
      setConfirm(null);
      if (r.status === "failed") return setError(t(`errors.${r.error}` as "errors.failed"));
      // Cash: open the drawer straight away (it is plugged into the receipt printer).
      if (isCash) void printer.openDrawer();
      if (r.status === "done") return onPaid(r.data!, confirm.print);
      onPaidOffline(
        {
          kind: "receipt",
          offline: true,
          receiptNo: offlineRef(op.ref),
          tableName: text.tableName(bill.label),
          at: op.at,
          orderNos: op.orderNos,
          lines: op.receiptLines,
          subtotal: tot.subtotal,
          serviceCharge: tot.serviceCharge,
          serviceBp: data.tax.serviceChargeBp,
          sst: tot.sst,
          sstBp: data.tax.sstBp,
          rounding: tot.rounding,
          total: tot.total,
          methodName: text.methodName(methodId, method?.name),
          cashReceived: cashMinor,
        },
        confirm.print,
      );
    });
  }

  const feat = readFeatures(data.features);
  const lines = mergeForPrint(bill);
  // Total before any cash rounding (the payment screen shows the exact amount per method).
  const plain = calcTotals(bill.subtotal, data.tax, cur, false);

  function openPay() {
    if (unsent) return setError(t("sendFirst"));
    setError(null);
    setCashIn("");
    setMember(null);
    setVoucherCode(null);
    setManual(null);
    setEditDiscount(null);
    setMethodId(methods.find((m) => m.cash)?.id ?? methods[0]?.id ?? "");
    setPaying(true);
  }

  return (
    <>
      {/* Scrolls inside the column; the totals and buttons below always stay on screen. */}
      <div className="flex min-h-24 flex-col gap-3 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
        {top}
        <h3 className="text-[17px] font-bold">{t("bill")}</h3>
      {bill.orders.map((o) => (
        <div key={o.id} className="border-b border-line pb-2">
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span>
              <b>{o.orderNo}</b>
              {o.id.startsWith("local:") ? <span className="ml-1 rounded-full bg-soft px-1.5 text-[11px] font-bold">{t("notSynced")}</span> : null} · {f.dateTime(new Date(o.createdAt), { timeStyle: "short" })}
            </span>
            <span className="flex items-center gap-1.5">
              <StatusPill status={o.status} label={tk(o.status)} />
              <button
                className="px-1.5 text-[13px] font-bold text-bad disabled:opacity-40"
                disabled={!online || o.id.startsWith("local:")}
                title={online ? undefined : t("needsInternet")}
                onClick={() => onSheet({ kind: "reason", target: { kind: "cancel", order: o } })}
              >
                {t("cancelOrder")}
              </button>
            </span>
          </div>
          {o.lines.map((l) => (
            <div key={l.id} className="flex items-start justify-between gap-2.5 py-1 text-[13px]">
              <span className="flex-1">
                <b>{l.qty}×</b> {l.name}
                {l.options.length ? <span className="block text-muted">{l.options.map((x) => x.choice).join(", ")}</span> : null}
                {l.note ? <span className="block text-warn">“{l.note}”</span> : null}
              </span>
              <span className="tabular-nums">{formatAmount(l.unitPrice * l.qty, cur)}</span>
              <button
                disabled={!online || o.id.startsWith("local:")}
                className="min-h-7 px-1.5 font-bold text-bad disabled:opacity-40"
                title={t("removeItem")}
                aria-label={t("removeNamed", { name: l.name })}
                onClick={() => onSheet({ kind: "reason", target: { kind: "remove", order: o, line: l } })}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      ))}
      </div>
      <div className="flex flex-none flex-col gap-2 border-t border-line pt-2">
        <div className="text-sm">
          <Line a={t("subtotal")} b={formatAmount(plain.subtotal, cur)} />
          {plain.serviceCharge ? <Line a={t("service", { pct: data.tax.serviceChargeBp / 100 })} b={formatAmount(plain.serviceCharge, cur)} /> : null}
          {plain.sst ? <Line a={t("sst", { pct: data.tax.sstBp / 100, tax: data.receipt.taxName || "SST" })} b={formatAmount(plain.sst, cur)} /> : null}
          <div className="flex justify-between pt-1 text-[22px] leading-tight">
            <b>{t("total")}</b>
            <b className="tabular-nums">{formatMoney(plain.total, cur)}</b>
          </div>
        </div>
        {notServed ? <div className="text-[13px] font-bold text-warn">⚠ {t("notServed", { count: notServed })}</div> : null}
        {error && !paying && !(error === t("sendFirst") && !unsent) ? (
          <p role="alert" className="m-0 text-sm font-semibold text-bad">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <button className="btn btn-sec min-h-14 flex-1" onClick={preBill}>
            {t("printBill")}
          </button>
          <button className="btn min-h-14 flex-[1.6] text-lg" disabled={!methods.length} onClick={openPay}>
            {t("payAmount", { amount: formatMoney(plain.total, cur) })}
          </button>
        </div>
        {!methods.length ? <p className="m-0 text-sm font-semibold text-bad">{t("noMethods")}</p> : null}
      </div>

      {paying ? (
        <Dialog
          wide
          title={t("paymentTitle", { table: text.tableName(bill.label) })}
          onClose={() => setPaying(false)}
          footer={
            <>
              {feat.splitByItem || feat.splitEqual ? (
                <button
                  className="btn btn-sec"
                  disabled={!online || bill.orders.some((o) => o.id.startsWith("local:"))}
                  onClick={() => {
                    setPaying(false);
                    onSheet({ kind: "split" });
                  }}
                >
                  {t("splitBill")}
                </button>
              ) : null}
              <div className="grow" />
              <button className="btn btn-sec min-h-14" disabled={!method || pending} onClick={() => askPay(false)}>
                {t("paidNoPrint")}
              </button>
              <button className="btn min-h-14 text-lg" disabled={!method || pending} onClick={() => askPay(true)}>
                {t("paidPrint")}
              </button>
            </>
          }
        >
          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <section className="flex flex-col gap-1" aria-label={t("orderedItems")}>
              <b className="mb-1">{t("orderedItems")}</b>
              <div className="text-[13px] text-muted">{bill.orders.map((o) => o.orderNo).join(", ")}</div>
              {lines.map((l) => (
                <div key={l.key} className="flex justify-between gap-2.5 border-b border-line py-1.5 text-sm">
                  <span>
                    <b>{l.qty}×</b> {l.name}
                    {l.options.length ? <span className="block text-muted">{l.options.map((x) => x.choice).join(", ")}</span> : null}
                  </span>
                  <span className="tabular-nums">{formatAmount(l.unitPrice * l.qty, cur)}</span>
                </div>
              ))}
              <div className="mt-1 text-sm">
                <Line a={t("subtotal")} b={formatAmount(tot.subtotal, cur)} />
                {discount && voucher ? <Line a={t("receipt.voucher", { name: voucher.name })} b={formatAmount(-discount, cur)} /> : null}
                {discount && manual && !voucher ? <Line a={t("receipt.discount", { reason: manual.reason })} b={formatAmount(-discount, cur)} /> : null}
                {tot.serviceCharge ? <Line a={t("service", { pct: data.tax.serviceChargeBp / 100 })} b={formatAmount(tot.serviceCharge, cur)} /> : null}
                {tot.sst ? <Line a={t("sst", { pct: data.tax.sstBp / 100, tax: data.receipt.taxName || "SST" })} b={formatAmount(tot.sst, cur)} /> : null}
                {tot.rounding ? <Line a={t("rounding")} b={formatAmount(tot.rounding, cur)} /> : null}
              </div>
              <div className="flex justify-between pt-1 text-[26px] leading-tight">
                <b>{t("total")}</b>
                <b className="tabular-nums">{formatMoney(tot.total, cur)}</b>
              </div>
              {willEarn ? <div className="text-sm font-semibold text-ok">⭐ {t("member.willEarn", { n: willEarn, name: member!.name })}</div> : null}
            </section>
            <section className="flex flex-col gap-3" aria-label={t("paymentMethod")}>
              {feat.members ? (
                <MemberBox
                  outletId={outletId}
                  currency={cur}
                  subtotal={bill.subtotal}
                  member={member}
                  voucherCode={voucherCode}
                  disabled={!memberOk}
                  phoneScanner={feat.phoneScanner && (data.scannerPhones ?? 0) > 0}
                  onMember={setMember}
                  onVoucher={(code) => {
                    setVoucherCode(code);
                    if (code) setManual(null);
                  }}
                />
              ) : null}
              <button
                className={`btn min-h-12 justify-between ${manual ? "" : "btn-sec"}`}
                disabled={!memberOk}
                title={memberOk ? undefined : t("needsInternet")}
                onClick={() => setEditDiscount({ error: null })}
              >
                <span>🏷️ {manual ? t("discount.applied", { reason: manual.reason }) : t("discount.add")}</span>
                {manual ? <span className="tabular-nums">−{formatAmount(discount, cur)}</span> : null}
              </button>
              <b>{t("paymentMethod")}</b>
              {methods.length ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t("paymentMethod")}>
                  {methods.map((m) => (
                    <button
                      key={m.id}
                      role="radio"
                      aria-checked={m.id === methodId}
                      onClick={() => {
                        setMethodId(m.id);
                        setError(null);
                      }}
                      className={`min-h-14 rounded-xl border-2 px-2 py-2 text-[15px] leading-tight font-bold ${m.id === methodId ? "border-brand bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] text-brand" : "border-line bg-card"}`}
                    >
                      {text.methodName(m.id, m.name)}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="m-0 text-sm font-semibold text-bad">{t("noMethods")}</p>
              )}

              {isCash ? (
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      className="inp min-h-12 w-auto min-w-[8rem] flex-1 basis-full px-3 py-2 text-lg sm:basis-0"
                      inputMode="decimal"
                      placeholder={t("cashGiven")}
                      aria-label={t("cashReceived")}
                      value={cashIn}
                      onChange={(e) => {
                        setCashIn(e.target.value);
                        setError(null);
                      }}
                    />
                    {quickCashAmounts(tot.total, cur).map((v) => (
                      <button key={v} className="btn btn-sec min-h-12 flex-1 px-2.5 py-1 whitespace-nowrap sm:flex-none" onClick={() => setCashIn(toDecimalString(v, cur))}>
                        {formatMoneyShort(v, cur)}
                      </button>
                    ))}
                  </div>
                  {change ? (
                    <div className="text-right text-sm" aria-live="polite">
                      {change.ok ? (
                        <>
                          {t("change")} <b className="text-lg">{formatMoney(change.change, cur)}</b>
                        </>
                      ) : (
                        <span className="font-semibold text-bad">{t("short", { amount: formatMoney(change.short, cur) })}</span>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {error ? (
                <p role="alert" className="m-0 font-semibold text-bad">
                  {error}
                </p>
              ) : null}
            </section>
          </div>
        </Dialog>
      ) : null}

      {editDiscount ? (
        <DiscountSheet
          currency={cur}
          subtotal={bill.subtotal}
          current={manual}
          needsPin={needsPin}
          error={editDiscount.error}
          onClose={() => setEditDiscount(null)}
          onRemove={() => {
            setManual(null);
            setEditDiscount(null);
          }}
          onApply={(d) => {
            setManual(d);
            setVoucherCode(null);
            setEditDiscount(null);
            setError(null);
          }}
        />
      ) : null}

      {confirm ? (
        <Dialog
          title={t("confirmTitle")}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button className="btn btn-sec grow" onClick={() => setConfirm(null)}>
                {tc("cancel")}
              </button>
              <button className="btn grow" disabled={pending} onClick={doPay}>
                {t("confirmPaid")}
              </button>
            </>
          }
        >
          <p className="m-0 text-[17px]">
            {t("confirmBody", { table: text.tableName(bill.label), amount: formatMoney(tot.total, cur), method: text.methodName(methodId, method?.name) })}
          </p>
          {change?.ok && cashMinor !== null ? <p className="m-0 text-muted">{t("confirmChange", { amount: formatMoney(change.change, cur) })}</p> : null}
        </Dialog>
      ) : null}
    </>
  );
}

function Line({ a, b }: { a: string; b: string }) {
  return (
    <div className="flex justify-between gap-2.5 py-0.5">
      <span>{a}</span>
      <span className="tabular-nums">{b}</span>
    </div>
  );
}

/** Same item + options + price across orders → one line on the printed bill. */
export function mergeForPrint(bill: TableBill) {
  const out: { key: string; name: string; options: { choice: string }[]; unitPrice: number; qty: number }[] = [];
  for (const o of bill.orders)
    for (const l of o.lines) {
      const key = `${l.name}|${JSON.stringify(l.options)}|${l.unitPrice}`;
      const ex = out.find((x) => x.key === key);
      if (ex) ex.qty += l.qty;
      else out.push({ key, name: l.name, options: l.options, unitPrice: l.unitPrice, qty: l.qty });
    }
  return out;
}
