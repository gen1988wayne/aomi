"use client";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Qty } from "@/components/ItemPicker";
import { Sheet } from "@/components/Sheet";
import type { BillRow, CashierData, ReceiptInfo } from "@/modules/cashier/data";
import { cleanCounterName, type GridEntry, type OpenLine, type OpenOrder, type TableBill } from "@/modules/cashier/view";
import { calcTotals, CURRENCIES, formatMoney, MAX_EQUAL_SHARES, splitEqually, formatAmount, type CurrencyCode } from "@/modules/money";
import { cancelOrder, moveTable, pay, payEqual, removeLine, voidBill } from "./actions";
import { useCashierText, type Selected } from "./Cashier";
import { printerName, usePrinter } from "@/modules/printing/usePrinter";
import { readFeatures } from "@/modules/features/features";
import { printWithDialog, Receipt, useReceiptDate, useReceiptLabels, type ReceiptDoc } from "./Receipt";

const REASONS = ["changedMind", "outOfStock", "wrongOrder", "duplicate", "other"] as const;
const VOID_REASONS = ["wrongMethod", "wrongOrder", "changedMind", "other"] as const;

export type ReasonTarget =
  | { kind: "remove"; order: OpenOrder; line: OpenLine }
  | { kind: "cancel"; order: OpenOrder }
  | { kind: "void"; bill: BillRow };

export function ReasonSheet({
  outletId,
  target,
  currency,
  needsPin,
  onClose,
  onDone,
}: {
  outletId: string;
  target: ReasonTarget;
  currency: CurrencyCode;
  /** Cashiers and waiters need a manager's PIN. */
  needsPin: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const t = useTranslations("cashier");
  const reasons = target.kind === "void" ? VOID_REASONS : REASONS;
  const [reason, setReason] = useState<string>(reasons[0]);
  const [note, setNote] = useState("");
  const [qty, setQty] = useState(1);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const text = useCashierText([]);

  const title =
    target.kind === "remove"
      ? t("removeTitle", { name: target.line.name })
      : target.kind === "cancel"
        ? t("cancelTitle", { no: target.order.orderNo })
        : t("voidTitle", { no: target.bill.receiptNo });
  const sub =
    target.kind === "cancel"
      ? t("cancelSub", {
          count: target.order.lines.reduce((s, l) => s + l.qty, 0),
          amount: formatMoney(target.order.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0), currency),
          table: text.tableName(target.order.tableLabel),
        })
      : target.kind === "void"
        ? target.bill.shareCount
          ? `${t("voidSub")} ${t("voidShares", { count: target.bill.shareCount })}`
          : t("voidSub")
        : null;

  function confirm() {
    setError(null);
    start(async () => {
      const r =
        target.kind === "remove"
          ? await removeLine(outletId, target.line.id, qty, reason, note, needsPin ? pin : null)
          : target.kind === "cancel"
            ? await cancelOrder(outletId, target.order.id, reason, note, needsPin ? pin : null)
            : await voidBill(outletId, target.bill.id, reason, note, needsPin ? pin : null);
      if (!r.ok && r.error === "pinWrong") setPin("");
      if (r.ok) onDone(target.kind === "remove" ? t("removedMsg") : target.kind === "cancel" ? t("cancelledMsg", { no: target.order.orderNo }) : t("voidedMsg"));
      else setError(t(`errors.${r.error}` as "errors.failed"));
    });
  }

  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-sec grow" onClick={onClose}>
            {t("back")}
          </button>
          <button className="btn grow bg-bad text-white" disabled={pending || (needsPin && !/^[0-9]{4,6}$/.test(pin))} onClick={confirm}>
            {target.kind === "remove" ? t("removeItem") : target.kind === "cancel" ? t("confirmCancel") : t("void")}
          </button>
        </>
      }
    >
      {sub ? <p className="m-0 text-sm text-muted">{sub}</p> : null}
      {target.kind === "remove" && target.line.qty > 1 ? (
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">{t("howMany", { max: target.line.qty })}</span>
          <Qty value={qty} min={1} onChange={(v) => setQty(Math.min(target.line.qty, Math.max(1, v)))} />
        </div>
      ) : null}
      <div className="flex flex-col gap-2" role="radiogroup" aria-label={t("reason")}>
        {reasons.map((r) => (
          <button
            key={r}
            role="radio"
            aria-checked={reason === r}
            onClick={() => setReason(r)}
            className={`flex min-h-12 items-center rounded-xl border px-3 py-2.5 text-left ${reason === r ? "border-brand bg-[color-mix(in_srgb,var(--brand)_8%,transparent)]" : "border-line"}`}
          >
            {text.reasonText(r)}
          </button>
        ))}
      </div>
      <label className="field">
        {t("noteOptional")}
        <input className="inp" value={note} maxLength={200} placeholder={t("notePh")} onChange={(e) => setNote(e.target.value)} />
      </label>
      {needsPin ? (
        <label className="field">
          {t("managerPin")}
          <input
            className="inp max-w-48 text-center text-2xl tracking-[0.5em]"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ""))}
            aria-describedby="pin-hint"
          />
          <span id="pin-hint" className="text-xs font-normal">{t("managerPinHint")}</span>
        </label>
      ) : null}
      {error ? <p role="alert" className="m-0 font-semibold text-bad">{error}</p> : null}
    </Sheet>
  );
}

export function SplitSheet({
  outletId,
  data,
  bill,
  onClose,
  onPaid,
  onPaidEqual,
}: {
  outletId: string;
  data: CashierData;
  bill: TableBill;
  onClose: () => void;
  onPaid: (b: BillRow) => void;
  onPaidEqual: (bills: BillRow[], print: boolean) => void;
}) {
  const feat = readFeatures(data.features);
  // Only one kind switched on in Settings → no tabs, just that one.
  const both = feat.splitByItem && feat.splitEqual;
  const [mode, setMode] = useState<"items" | "equal">(feat.splitByItem ? "items" : "equal");
  const onMode = both ? setMode : null;
  return mode === "equal" ? (
    <EqualSplit outletId={outletId} data={data} bill={bill} onClose={onClose} onMode={onMode} onPaid={onPaidEqual} />
  ) : (
    <ItemSplit outletId={outletId} data={data} bill={bill} onClose={onClose} onMode={onMode} onPaid={onPaid} />
  );
}

function SplitModes({ mode, onMode }: { mode: "items" | "equal"; onMode: ((m: "items" | "equal") => void) | null }) {
  const t = useTranslations("cashier");
  if (!onMode) return null;
  return (
    <div className="grid grid-cols-2 gap-1 rounded-xl bg-soft p-1" role="tablist">
      {(["items", "equal"] as const).map((m) => (
        <button
          key={m}
          role="tab"
          aria-selected={mode === m}
          onClick={() => onMode(m)}
          className={`min-h-10 rounded-[9px] px-2 text-sm font-bold ${mode === m ? "bg-card text-brand shadow-sm" : "text-muted"}`}
        >
          {t(m === "items" ? "splitByItem" : "splitEqually")}
        </button>
      ))}
    </div>
  );
}

function ItemSplit({
  outletId,
  data,
  bill,
  onClose,
  onMode,
  onPaid,
}: {
  outletId: string;
  data: CashierData;
  bill: TableBill;
  onClose: () => void;
  onMode: ((m: "items" | "equal") => void) | null;
  onPaid: (b: BillRow) => void;
}) {
  const t = useTranslations("cashier");
  const tc = useTranslations("common");
  const text = useCashierText(data.methods);
  const methods = data.methods.filter((m) => m.on);
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [methodId, setMethodId] = useState(methods[0]?.id ?? "");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const lines = bill.orders.flatMap((o) => o.lines.map((l) => ({ o, l })));
  const sub = lines.reduce((s, { l }) => s + (picks[l.id] ?? 0) * l.unitPrice, 0);
  const isCash = !!methods.find((m) => m.id === methodId)?.cash;
  const tot = calcTotals(sub, data.tax, data.currency, isCash);
  const picked = Object.entries(picks).filter(([, q]) => q > 0).map(([lineId, qty]) => ({ lineId, qty }));
  const printer = usePrinter();

  function doPay() {
    start(async () => {
      const r = await pay(outletId, bill.label, picked, methodId, null, crypto.randomUUID(), true);
      if (r.ok && r.data!.isCash) void printer.openDrawer();
      if (r.ok) onPaid(r.data!);
      else {
        setConfirming(false);
        setError(t(`errors.${r.error}` as "errors.failed"));
      }
    });
  }

  if (confirming) {
    return (
      <Sheet
        title={t("confirmSplitTitle")}
        onClose={() => setConfirming(false)}
        footer={
          <>
            <button className="btn btn-sec grow" onClick={() => setConfirming(false)}>
              {tc("cancel")}
            </button>
            <button className="btn grow" disabled={pending} onClick={doPay}>
              {t("confirmPaid")}
            </button>
          </>
        }
      >
        <p className="m-0 text-[17px]">{t("confirmSplitBody", { amount: formatMoney(tot.total, data.currency), method: text.methodName(methodId) })}</p>
      </Sheet>
    );
  }

  return (
    <Sheet
      title={t("splitTitle", { table: text.tableName(bill.label) })}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-sec" onClick={onClose}>
            {tc("cancel")}
          </button>
          <div className="grow" />
          <button className="btn min-h-14 text-lg" disabled={!picked.length || !methodId} onClick={() => setConfirming(true)}>
            {t("payAmount", { amount: formatMoney(tot.total, data.currency) })}
          </button>
        </>
      }
    >
      <SplitModes mode="items" onMode={onMode} />
      <p className="m-0 text-sm text-muted">{t("splitHint")}</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-sec min-h-9 px-3 py-1.5 text-sm" onClick={() => setPicks(Object.fromEntries(lines.map(({ l }) => [l.id, l.qty])))}>
          {t("selectAll")}
        </button>
        <button className="btn btn-sec min-h-9 px-3 py-1.5 text-sm" onClick={() => setPicks({})}>
          {t("clear")}
        </button>
      </div>
      {lines.map(({ o, l }) => (
        <div key={l.id} className="flex items-start gap-2.5 border-b border-line pb-2">
          <div className="grow text-sm">
            <b>{l.name}</b> <span className="text-muted">{o.orderNo}</span>
            {l.options.length ? <div className="text-muted">{l.options.map((x) => x.choice).join(", ")}</div> : null}
            <div className="tabular-nums">
              {formatAmount(l.unitPrice, data.currency)} × {l.qty}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              className="size-10 rounded-full bg-soft text-xl font-extrabold"
              aria-label={t("less")}
              onClick={() => setPicks((p) => ({ ...p, [l.id]: Math.max(0, (p[l.id] ?? 0) - 1) }))}
            >
              −
            </button>
            <b className="min-w-[3ch] text-center tabular-nums">
              {picks[l.id] ?? 0}/{l.qty}
            </b>
            <button
              className="size-10 rounded-full bg-soft text-xl font-extrabold"
              aria-label={t("more")}
              onClick={() => setPicks((p) => ({ ...p, [l.id]: Math.min(l.qty, (p[l.id] ?? 0) + 1) }))}
            >
              +
            </button>
          </div>
        </div>
      ))}
      <div>
        <Row a={t("subtotal")} b={formatAmount(tot.subtotal, data.currency)} />
        {tot.serviceCharge ? <Row a={t("service", { pct: data.tax.serviceChargeBp / 100 })} b={formatAmount(tot.serviceCharge, data.currency)} /> : null}
        {tot.sst ? <Row a={t("sst", { pct: data.tax.sstBp / 100, tax: data.receipt.taxName || "SST" })} b={formatAmount(tot.sst, data.currency)} /> : null}
        {tot.rounding ? <Row a={t("rounding")} b={formatAmount(tot.rounding, data.currency)} /> : null}
        <div className="flex justify-between py-1 text-xl">
          <b>{t("customerPays")}</b>
          <b className="tabular-nums">{formatMoney(tot.total, data.currency)}</b>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("paymentMethod")}>
        {methods.map((m) => (
          <button
            key={m.id}
            role="radio"
            aria-checked={m.id === methodId}
            onClick={() => setMethodId(m.id)}
            className={`min-h-[46px] rounded-[10px] border-2 px-2 py-3 text-sm font-bold ${m.id === methodId ? "border-brand bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] text-brand" : "border-line bg-card"}`}
          >
            {text.methodName(m.id, m.name)}
          </button>
        ))}
      </div>
      {error ? <p role="alert" className="m-0 font-semibold text-bad">{error}</p> : null}
    </Sheet>
  );
}

function EqualSplit({
  outletId,
  data,
  bill,
  onClose,
  onMode,
  onPaid,
}: {
  outletId: string;
  data: CashierData;
  bill: TableBill;
  onClose: () => void;
  onMode: ((m: "items" | "equal") => void) | null;
  onPaid: (bills: BillRow[], print: boolean) => void;
}) {
  const t = useTranslations("cashier");
  const tc = useTranslations("common");
  const text = useCashierText(data.methods);
  const methods = data.methods.filter((m) => m.on);
  const [people, setPeople] = useState<string[]>(() => Array(2).fill(methods[0]?.id ?? ""));
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [ref] = useState(() => crypto.randomUUID());
  const printer = usePrinter();
  const cur = data.currency;
  const isCash = (id: string) => !!methods.find((m) => m.id === id)?.cash;
  const shares = splitEqually(bill.subtotal, data.tax, cur, people.map(isCash));
  const whole = calcTotals(bill.subtotal, data.tax, cur, false);

  function setCount(n: number) {
    const k = Math.min(MAX_EQUAL_SHARES, Math.max(2, n));
    setPeople((p) => (k <= p.length ? p.slice(0, k) : [...p, ...Array(k - p.length).fill(p[p.length - 1] ?? methods[0]?.id ?? "")]));
  }

  function doPay(print: boolean) {
    start(async () => {
      const r = await payEqual(outletId, bill.label, people, ref);
      if (r.ok) {
        if (r.data!.some((b) => b.isCash)) void printer.openDrawer();
        onPaid(r.data!, print);
      } else {
        setConfirming(false);
        setError(t(`errors.${r.error}` as "errors.failed"));
      }
    });
  }

  if (confirming) {
    return (
      <Sheet
        title={t("confirmEqualTitle", { count: people.length })}
        onClose={() => setConfirming(false)}
        footer={
          <>
            <button className="btn btn-sec" onClick={() => setConfirming(false)}>
              {tc("cancel")}
            </button>
            <div className="grow" />
            <button className="btn btn-sec" disabled={pending} onClick={() => doPay(false)}>
              {t("paidNoPrint")}
            </button>
            <button className="btn" disabled={pending} onClick={() => doPay(true)}>
              {t("paidPrintAll")}
            </button>
          </>
        }
      >
        <p className="m-0 text-sm text-muted">{t("confirmEqualBody")}</p>
        {shares.map((sh, i) => (
          <Row key={i} a={`${t("personN", { n: i + 1 })} · ${text.methodName(people[i])}`} b={formatMoney(sh.total, cur)} />
        ))}
      </Sheet>
    );
  }

  return (
    <Sheet
      title={t("splitTitle", { table: text.tableName(bill.label) })}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-sec" onClick={onClose}>
            {tc("cancel")}
          </button>
          <div className="grow" />
          <button className="btn min-h-14 text-lg" disabled={!methods.length || pending} onClick={() => setConfirming(true)}>
            {t("payShares", { count: people.length })}
          </button>
        </>
      }
    >
      <SplitModes mode="equal" onMode={onMode} />
      <p className="m-0 text-sm text-muted">{t("equalHint")}</p>
      <div className="flex justify-between text-[17px]">
        <b>{t("billTotal")}</b>
        <b className="tabular-nums">{formatMoney(whole.total, cur)}</b>
      </div>
      <div className="flex items-center justify-between">
        <span className="font-semibold">{t("howManyPeople")}</span>
        <Qty value={people.length} min={2} onChange={setCount} />
      </div>
      {shares.map((sh, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2.5 border-b border-line pb-2">
          <b className="min-w-[9ch]">{t("personN", { n: i + 1 })}</b>
          <select
            className="inp min-h-10 w-auto grow py-1.5"
            aria-label={t("paymentMethodFor", { n: i + 1 })}
            value={people[i]}
            onChange={(e) => setPeople((p) => p.map((x, j) => (j === i ? e.target.value : x)))}
          >
            {methods.map((m) => (
              <option key={m.id} value={m.id}>
                {text.methodName(m.id, m.name)}
              </option>
            ))}
          </select>
          <b className="min-w-[10ch] text-right text-[17px] tabular-nums">{formatMoney(sh.total, cur)}</b>
        </div>
      ))}
      {shares.some((sh) => sh.rounding) ? <p className="m-0 text-[13px] text-muted">{t("equalRoundingNote", { unit: formatMoney(CURRENCIES[data.currency].cashRoundingUnit, data.currency) })}</p> : null}
      {error ? <p role="alert" className="m-0 font-semibold text-bad">{error}</p> : null}
    </Sheet>
  );
}

function Row({ a, b }: { a: string; b: string }) {
  return (
    <div className="flex justify-between gap-2.5 py-1">
      <span>{a}</span>
      <span className="tabular-nums">{b}</span>
    </div>
  );
}

export function MoveSheet({
  outletId,
  from,
  grid,
  currency,
  onClose,
  onMoved,
}: {
  outletId: string;
  from: string;
  grid: GridEntry[];
  currency: CurrencyCode;
  onClose: () => void;
  onMoved: (to: Selected) => void;
}) {
  const t = useTranslations("cashier");
  const tc = useTranslations("common");
  const text = useCashierText([]);
  const [target, setTarget] = useState<GridEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const options = grid.filter((g) => g.label !== from);

  if (target) {
    return (
      <Sheet
        title={t("moveTable")}
        onClose={() => setTarget(null)}
        footer={
          <>
            <button className="btn btn-sec grow" onClick={() => setTarget(null)}>
              {tc("cancel")}
            </button>
            <button
              className="btn grow"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await moveTable(outletId, from, { tableId: target.tableId, label: target.label });
                  if (r.ok) onMoved({ label: target.label, tableId: target.tableId });
                  else setError(t(`errors.${r.error}` as "errors.failed"));
                })
              }
            >
              {t("move")}
            </button>
          </>
        }
      >
        <p className="m-0 text-[17px]">{t("moveConfirm", { from: text.tableName(from), to: text.tableName(target.label) })}</p>
        {target.bill ? <p className="m-0 text-sm text-muted">{t("mergeNote")}</p> : null}
        {error ? <p role="alert" className="m-0 font-semibold text-bad">{error}</p> : null}
      </Sheet>
    );
  }
  return (
    <Sheet title={t("moveTitle", { table: text.tableName(from) })} onClose={onClose}>
      <p className="m-0 text-sm text-muted">{t("moveHint")}</p>
      <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(110px,1fr))]">
        {options.map((g) => (
          <button
            key={g.label}
            onClick={() => setTarget(g)}
            className={`flex min-h-[70px] flex-col gap-1 rounded-[14px] border bg-card p-3 text-left ${g.bill ? "border-brand shadow-[inset_0_0_0_1px_var(--brand)]" : "border-line"}`}
          >
            <b>{text.tableName(g.label)}</b>
            <span className="text-[13px]">{g.bill ? formatMoney(g.bill.subtotal, currency) : t("free")}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export function CounterSheet({ onClose, onOpen }: { onClose: () => void; onOpen: (name: string) => void }) {
  const t = useTranslations("cashier");
  const [name, setName] = useState(() => `${t("takeaway")} ${Math.floor(Math.random() * 90 + 10)}`);
  const clean = cleanCounterName(name);
  return (
    <Sheet
      title={t("counterOrder")}
      onClose={onClose}
      footer={
        <button className="btn min-h-14 w-full text-lg" disabled={!clean} onClick={() => clean && onOpen(clean)}>
          {t("openMenu")}
        </button>
      }
    >
      <label className="field">
        {t("customerName")}
        <input className="inp" value={name} maxLength={30} autoFocus onChange={(e) => setName(e.target.value)} />
      </label>
      <p className="m-0 text-sm text-muted">{t("counterHint")}</p>
    </Sheet>
  );
}

export function ReceiptSheet({
  doc: firstDoc,
  more,
  info,
  currency,
  autoPrint,
  onClose,
}: {
  doc: ReceiptDoc;
  /** Further receipts shown with this one (equal-split shares). */
  more?: ReceiptDoc[];
  info: ReceiptInfo;
  currency: CurrencyCode;
  autoPrint: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("cashier");
  const printer = usePrinter();
  const labels = useReceiptLabels();
  const date = useReceiptDate();
  const [status, setStatus] = useState<string | null>(null);
  const [all] = useState(() => [firstDoc, ...(more ?? [])]);
  const [index, setIndex] = useState(0);
  const doc = all[Math.min(index, all.length - 1)];
  // Printers that print every receipt in a row without help (the RawBT app takes one at a time).
  const usb = printer.settings.mode === "usb" || printer.settings.mode === "epson";
  const printDocs = useCallback(
    async (docs: ReceiptDoc[]) => {
      setStatus(null);
      let r = "dialog";
      for (const d of docs) {
        r = await printer.printReceipt(d, info, currency, labels, date(d.at), printWithDialog);
        if (r !== "usb") break;
      }
      setStatus(r === "usb" ? t("printedUsb") : r === "usbFailed" ? `${t(`printerProblem.${printer.usbProblem()}`)} ${t("dialogInstead")}` : null);
    },
    [printer, info, currency, labels, date, t],
  );
  const print = useCallback(() => printDocs([doc]), [printDocs, doc]);
  const started = useRef(false);
  useEffect(() => {
    if (autoPrint && !started.current) {
      started.current = true;
      // USB prints every share; the print dialog can only do the one on screen.
      void printDocs(usb ? all : [all[0]]);
    }
  }, [autoPrint, printDocs, usb, all]);
  return (
    <Sheet
      title={doc.kind === "prebill" ? t("receipt.prebill") : t("receipt.receipt")}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-sec" onClick={print}>
            {t("print")}
          </button>
          {all.length > 1 && usb ? (
            <button className="btn btn-sec" onClick={() => void printDocs(all)}>
              {t("printAll")}
            </button>
          ) : null}
          <div className="grow" />
          <button className="btn" onClick={onClose}>
            {t("done")}
          </button>
        </>
      }
    >
      {status ? (
        <p role="status" className="m-0 rounded-xl bg-soft p-2.5 text-center text-sm font-semibold">
          {status}
        </p>
      ) : null}
      {all.length > 1 ? (
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t("receiptsLabel")}>
          {all.map((d, i) => (
            <button
              key={d.receiptNo ?? i}
              role="tab"
              aria-selected={i === index}
              onClick={() => setIndex(i)}
              className={`min-h-9 rounded-full border px-3 text-sm font-bold ${i === index ? "border-brand bg-brand text-brand-ink" : "border-line bg-card"}`}
            >
              {t("personN", { n: i + 1 })}
            </button>
          ))}
        </div>
      ) : null}
      <div className="bg-soft p-3">
        <Receipt doc={doc} info={info} currency={currency} />
      </div>
      <p className="m-0 text-center text-[13px] text-muted">{printer.settings.mode === "dialog" ? t("printNote") : t("printNoteUsb", { name: printerName(printer.settings) })}</p>
    </Sheet>
  );
}
