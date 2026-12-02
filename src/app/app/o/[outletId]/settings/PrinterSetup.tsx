"use client";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import { Switch } from "@/components/Sheet";
import { detectDevice, PrinterWizard } from "@/components/printing/PrinterWizard";
import { RECOMMENDED_PRINTERS, shopeeSearchUrl, type PrinterConnect, type RecommendedPrinter } from "@/config/printers";
import { useLocalStore } from "@/lib/local-store";
import type { ReceiptInfo } from "@/modules/cashier/data";
import { calcTotals, type CurrencyCode } from "@/modules/money";
import { printerName, usePrinter } from "@/modules/printing/usePrinter";
import { useCashierText } from "../cashier/Cashier";
import { ReceiptSheet } from "../cashier/CashierSheets";
import type { ReceiptDoc } from "../cashier/Receipt";

const noSubscribe = () => () => {};

/**
 * Settings → Printer: what this device prints on (test, drawer, paper), the
 * set-up wizard while it isn't set up (or on "Change printer"), and a folded
 * list of printers that work on this device.
 */
export function PrinterSetup({ currency, info }: { currency: CurrencyCode; info: ReceiptInfo }) {
  const t = useTranslations("settings.printer");
  const tw = useTranslations("settings.printer.wiz");
  const tc = useTranslations("cashier");
  const printer = usePrinter();
  const text = useCashierText([]);
  const s = printer.settings;
  const detected = useSyncExternalStore(noSubscribe, detectDevice, () => null);
  const [dialog, setDialog] = useLocalStore<boolean>("aomi:printer-dialog", false);
  const [open, setOpen] = useState(false);
  const [doc, setDoc] = useState<ReceiptDoc | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = s.mode !== "dialog";
  const wiz = { dialog };
  const showWizard = (!ready && !dialog) || open;

  function test() {
    setMsg(null);
    const tot = calcTotals(2630, { sstBp: 600, serviceChargeBp: 1000, cashRounding: true }, currency, true);
    setDoc({
      kind: "receipt",
      receiptNo: "TEST-001",
      tableName: text.tableName("1"),
      at: new Date().toISOString(),
      orderNos: ["Q001"],
      lines: [
        { name: "Latte 拿铁", options: [{ choice: "Large" }], unitPrice: 990, qty: 2 },
        { name: "Roti bakar kaya", options: [], unitPrice: 650, qty: 1 },
      ],
      subtotal: tot.subtotal,
      serviceCharge: tot.serviceCharge,
      serviceBp: 1000,
      sst: tot.sst,
      sstBp: 600,
      rounding: tot.rounding,
      total: tot.total,
      methodName: text.methodName("cash"),
      cashReceived: 5000,
    });
  }

  async function drawer() {
    setBusy(true);
    const ok = await printer.openDrawer(true);
    setBusy(false);
    setMsg(ok ? { text: t("drawerOpened") } : { text: tc(`printerProblem.${printer.usbProblem()}`), bad: true });
  }

  const testButtons = (
    <div className="flex flex-wrap gap-2">
      <button className="btn" disabled={!ready} onClick={test} data-testid="test-print">
        🧾 {t("testPrint")}
      </button>
      <button className="btn btn-sec" disabled={!ready || busy} onClick={drawer}>
        💰 {t("testDrawer")}
      </button>
    </div>
  );

  // Printers worth buying for this device (iPad: Epson on the network only).
  const forDevice = (p: RecommendedPrinter) => (detected === "ipad" ? p.connect.includes("epson") : true);

  return (
    <div className="flex flex-col gap-4" data-testid="printer-setup">
      {/* What this device prints on now */}
      <section className="card flex flex-col gap-3" data-testid="printer-status">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">🖨 {t("title")}</h2>
          {(ready || wiz.dialog) && !open ? (
            <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" onClick={() => setOpen(true)} data-testid="change-printer">
              {tw("change")}
            </button>
          ) : null}
        </div>
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 ${ready ? "bg-[color-mix(in_srgb,var(--ok)_12%,transparent)]" : "bg-soft"}`}>
          <span>
            {ready ? (
              <>
                <b>✓ {printerName(s)}</b> · {t(`mode.${s.mode}`)}
              </>
            ) : wiz.dialog ? (
              <b>✓ {tw("dialogMode")}</b>
            ) : (
              tw("notSet")
            )}
          </span>
          {ready ? (
            <button className="text-sm font-bold text-bad" onClick={() => printer.forget()}>
              {t("forget")}
            </button>
          ) : null}
        </div>
        {ready ? (
          <>
            {testButtons}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field">
                {t("paper")}
                <select className="inp" value={s.paper} onChange={(e) => printer.setSettings((x) => ({ ...x, paper: Number(e.target.value) === 58 ? 58 : 80 }))}>
                  <option value={80}>80 mm</option>
                  <option value={58}>58 mm</option>
                </select>
              </label>
              <div className="flex items-center justify-between gap-3 self-end">
                <span className="text-sm font-semibold">{t("drawerOnCash")}</span>
                <Switch on={s.drawerOnCash} label={t("drawerOnCash")} onChange={(v) => printer.setSettings((x) => ({ ...x, drawerOnCash: v }))} />
              </div>
            </div>
          </>
        ) : null}
        {msg && !showWizard ? (
          <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
            {msg.text}
          </p>
        ) : null}
      </section>

      {showWizard ? (
        <PrinterWizard
          printer={printer}
          storageKey="aomi:printer-wizard"
          testArea={testButtons}
          onActive={() => setOpen(true)}
          onFinished={() => {
            setOpen(false);
            setMsg({ text: tw("allSet") });
          }}
          onDialog={() => {
            setDialog(true);
            setOpen(false);
            setMsg({ text: tw("dialogSaved") });
          }}
          onClose={ready || dialog ? () => setOpen(false) : undefined}
        />
      ) : null}

      {/* Need a printer? (folded away; only models that work on this device) */}
      <details className="card" data-testid="printer-buy">
        <summary className="cursor-pointer text-lg font-bold">🛒 {tw("buyTitle")}</summary>
        <p className="m-0 mt-2 text-sm text-muted">{t("recommendHint")}</p>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {RECOMMENDED_PRINTERS.filter(forDevice).map((p) => (
            <div key={p.id} className="flex flex-col gap-1.5 rounded-[14px] border border-line p-3">
              <div className="flex items-start justify-between gap-2">
                <b className="leading-tight">
                  {p.brand} {p.model}
                </b>
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ${p.status === "tested" ? "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-ok" : p.status === "supported" ? "bg-[color-mix(in_srgb,var(--brand)_14%,transparent)] text-brand" : "bg-soft text-muted"}`}>
                  {t(`status.${p.status}`)}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                <span className="rounded-full border border-line px-2 py-0.5 text-xs">{p.paper} mm</span>
                {p.connect.map((c: PrinterConnect) => (
                  <span key={c} className="rounded-full border border-line px-2 py-0.5 text-xs">
                    {t(`connect.${c}`)}
                  </span>
                ))}
              </div>
              <span className="text-xs text-muted">{p.use.map((u) => t(`use.${u}`)).join(" · ")}</span>
              {p.note ? <span className="text-xs">{t(`notes.${p.note}`)}</span> : null}
              {p.shopee ? (
                <a className="btn btn-sec mt-auto min-h-9 w-fit px-3 py-1 text-sm" href={shopeeSearchUrl(p.shopee)} target="_blank" rel="noreferrer">
                  {t("findShopee")}
                </a>
              ) : null}
            </div>
          ))}
        </div>
        <p className="m-0 mt-3 text-sm text-muted">{t("kitchenNote")}</p>
      </details>

      {doc ? <ReceiptSheet doc={doc} info={info} currency={currency} autoPrint onClose={() => setDoc(null)} /> : null}
    </div>
  );
}
