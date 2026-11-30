"use client";
import { useTranslations } from "next-intl";
import { useRef, useState, useSyncExternalStore } from "react";
import { Switch } from "@/components/Sheet";
import { PrinterArt, type ArtId } from "@/components/PrinterArt";
import { RECOMMENDED_PRINTERS, shopeeSearchUrl, type PrinterConnect, type RecommendedPrinter } from "@/config/printers";
import type { ReceiptInfo } from "@/modules/cashier/data";
import { calcTotals, type CurrencyCode } from "@/modules/money";
import { cleanPrinterAddress, trustUrl } from "@/modules/printing/epson";
import { isAndroid, RAWBT_PLAY_STORE } from "@/modules/printing/rawbt";
import { printerName, usePrinter } from "@/modules/printing/usePrinter";
import { useCashierText } from "../cashier/Cashier";
import { ReceiptSheet } from "../cashier/CashierSheets";
import type { ReceiptDoc } from "../cashier/Receipt";

const noSubscribe = () => () => {};

/** How the printer reaches the tablet; each has its own picture steps. */
type Flow = "usb" | "epson" | "rawbt" | "builtIn";
type Action = "connectUsb" | "address" | "trust" | "playStore" | "useBridge" | "test" | "shopeeHub";
/** `words` picks other words for the same picture (key under settings.printer.art). */
type Step = { art: ArtId; action?: Action; words?: string };

const FLOWS: Record<Flow, Step[]> = {
  usb: [{ art: "power" }, { art: "paper" }, { art: "usbCable" }, { art: "pdHub", action: "shopeeHub" }, { art: "drawerCable" }, { art: "tapConnect", action: "connectUsb" }, { art: "testPrint", action: "test" }],
  epson: [
    { art: "power" },
    { art: "paper" },
    { art: "lanRouter" },
    { art: "drawerCable" },
    { art: "statusSheet" },
    { art: "typeIp", action: "address" },
    { art: "trust", action: "trust" },
    { art: "testPrint", action: "test" },
  ],
  rawbt: [
    { art: "lanRouter", words: "lanCable" },
    { art: "statusSheet", words: "lanSelfTest" },
    { art: "typeIp", words: "lanMatch" },
    { art: "playStore", action: "playStore" },
    { art: "bridgeApp" },
    { art: "drawerCable" },
    { art: "useBridge", action: "useBridge" },
    { art: "testPrint", action: "test" },
  ],
  builtIn: [{ art: "builtIn" }],
};
const FLOW_ART: Record<Flow, ArtId> = { usb: "usbCable", epson: "lanRouter", rawbt: "bridgeApp", builtIn: "builtIn" };

export function PrinterSetup({ currency, info }: { currency: CurrencyCode; info: ReceiptInfo }) {
  const t = useTranslations("settings.printer");
  const tc = useTranslations("cashier");
  const printer = usePrinter();
  const text = useCashierText([]);
  const s = printer.settings;
  // Browser-only checks (false during server render) to avoid a hydration mismatch.
  const usbOk = useSyncExternalStore(noSubscribe, printer.usbSupported, () => false);
  const android = useSyncExternalStore(noSubscribe, isAndroid, () => false);
  const [flow, setFlow] = useState<Flow>(() => (s.mode === "epson" ? "epson" : s.mode === "rawbt" ? "rawbt" : "usb"));
  const [address, setAddress] = useState(s.address ?? "");
  const [doc, setDoc] = useState<ReceiptDoc | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = s.mode !== "dialog";
  const cleanAddress = cleanPrinterAddress(address);
  const wizard = useRef<HTMLElement>(null);

  /** "Set up" on a recommended printer: right paper width, right picture steps. */
  function setUp(p: RecommendedPrinter) {
    printer.setSettings((x) => ({ ...x, paper: p.paper }));
    setFlow(p.setup);
    setMsg(null);
    wizard.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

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

  async function connectUsb(showAll: boolean) {
    setMsg(null);
    try {
      await printer.connect(showAll);
      setMsg({ text: t("connected") });
    } catch (e) {
      if ((e as Error).name !== "NotFoundError") setMsg({ text: t("connectFailed"), bad: true });
    }
  }

  function action(a: Action) {
    switch (a) {
      case "connectUsb":
        return usbOk ? (
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => connectUsb(false)}>
              {s.mode === "usb" && s.device ? t("changeUsb") : t("connectUsb")}
            </button>
            <button className="btn btn-sec" onClick={() => connectUsb(true)}>
              {t("showAll")}
            </button>
          </div>
        ) : (
          <p className="m-0 text-sm font-semibold text-warn">{t("noUsb")}</p>
        );
      case "address":
        return (
          <div className="flex flex-wrap gap-2">
            <input
              className="inp max-w-[14rem] font-mono"
              inputMode="decimal"
              placeholder="192.168.1.50"
              aria-label={t("ipLabel")}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
            <button
              className="btn"
              disabled={!cleanAddress}
              onClick={() => {
                printer.useNetwork("epson", cleanAddress);
                setMsg({ text: t("ipSaved", { ip: cleanAddress! }) });
              }}
            >
              {t("saveIp")}
            </button>
            {address.trim() && !cleanAddress ? <p className="m-0 w-full text-sm font-semibold text-bad">{t("ipInvalid")}</p> : null}
          </div>
        );
      case "trust":
        return cleanAddress ? (
          <a className="btn btn-sec w-fit" href={trustUrl(cleanAddress)} target="_blank" rel="noreferrer">
            {t("openPrinterPage")}
          </a>
        ) : (
          <p className="m-0 text-sm text-muted">{t("ipFirst")}</p>
        );
      case "playStore":
        return (
          <a className="btn btn-sec w-fit" href={RAWBT_PLAY_STORE} target="_blank" rel="noreferrer">
            {t("getRawbt")}
          </a>
        );
      case "useBridge":
        return android ? (
          <button
            className="btn w-fit"
            onClick={() => {
              printer.useNetwork("rawbt");
              setMsg({ text: t("rawbtSaved") });
            }}
          >
            {t("useRawbt")}
          </button>
        ) : (
          <p className="m-0 text-sm font-semibold text-warn">{t("androidOnly")}</p>
        );
      case "shopeeHub":
        return (
          <a className="btn btn-sec w-fit max-w-full whitespace-normal" href={shopeeSearchUrl("USB-C hub PD charging")} target="_blank" rel="noreferrer">
            {t("findHub")}
          </a>
        );
      case "test":
        return (
          <div className="flex flex-wrap gap-2">
            <button className="btn" disabled={!ready} onClick={test}>
              {t("testPrint")}
            </button>
            <button className="btn btn-sec" disabled={!ready || busy} onClick={drawer}>
              {t("testDrawer")}
            </button>
          </div>
        );
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* What this tablet prints to right now */}
      <section className="card flex flex-col gap-3">
        <h2 className="text-lg font-bold">{t("title")}</h2>
        <p className="m-0 text-sm text-muted">{t("deviceHint")}</p>
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 ${ready ? "bg-[color-mix(in_srgb,var(--ok)_12%,transparent)]" : "bg-soft"}`}>
          <span>
            {ready ? (
              <>
                <b>✓ {printerName(s)}</b> · {t(`mode.${s.mode}`)}
              </>
            ) : (
              t("usingDialog")
            )}
          </span>
          {ready ? (
            <button className="text-sm font-bold text-bad" onClick={() => printer.forget()}>
              {t("forget")}
            </button>
          ) : null}
        </div>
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
        {action("test")}
        {msg ? (
          <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
            {msg.text}
          </p>
        ) : null}
      </section>

      {/* Which connection works on which tablet (cashier and kitchen alike) */}
      <section className="card flex flex-col gap-3" data-testid="printer-works">
        <h2 className="text-lg font-bold">{t("works.title")}</h2>
        <p className="m-0 text-sm text-muted">{t("works.intro")}</p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-[13px] text-muted">
                <th className="border-b border-line px-2 py-2">{t("works.colHow")}</th>
                <th className="border-b border-line px-2 py-2">{t("works.colAndroid")}</th>
                <th className="border-b border-line px-2 py-2">{t("works.colIpad")}</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["usb", "yes", "no"],
                  ["epson", "yes", "yes"],
                  ["other", "viaRawbt", "no"],
                  ["bt", "viaRawbt", "no"],
                ] as const
              ).map(([row, android, ipad]) => (
                <tr key={row}>
                  <td className="border-b border-line px-2 py-2 font-semibold">{t(`works.${row}`)}</td>
                  {[android, ipad].map((v, i) => (
                    <td key={i} className={`border-b border-line px-2 py-2 font-semibold ${v === "no" ? "text-bad" : "text-ok"}`}>
                      {t(`works.${v}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-sm">
          <li>{t("works.ipadNote")}</li>
          <li>{t("works.lanNote")}</li>
          <li>{t("works.awakeNote")}</li>
        </ul>
      </section>

      {/* Set-up wizard: pick the connection, then follow the pictures */}
      <section ref={wizard} className="card flex scroll-mt-28 flex-col gap-3">
        <h2 className="text-lg font-bold">{t("setupTitle")}</h2>
        <p className="m-0 text-sm text-muted">{t("howConnect")}</p>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4" role="radiogroup" aria-label={t("howConnect")}>
          {(["usb", "epson", "rawbt", "builtIn"] as const).map((f) => (
            <button
              key={f}
              role="radio"
              aria-checked={flow === f}
              onClick={() => setFlow(f)}
              className={`flex flex-col gap-1 rounded-[14px] border-2 p-2.5 text-left ${flow === f ? "border-brand bg-[color-mix(in_srgb,var(--brand)_7%,transparent)]" : "border-line bg-card"}`}
            >
              <PrinterArt id={FLOW_ART[f]} className="rounded-lg bg-soft" />
              <b className="text-sm leading-tight">{t(`flow.${f}.name`)}</b>
              <span className="text-xs text-muted">{t(`flow.${f}.where`)}</span>
            </button>
          ))}
        </div>
        <p className="m-0 rounded-xl bg-soft p-3 text-sm">{t(`flow.${flow}.intro`)}</p>
        <ol className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {FLOWS[flow].map((step, i) => (
            <li key={`${flow}-${step.words ?? step.art}`} className="flex flex-col gap-2 rounded-[14px] border border-line p-3">
              <div className="flex items-center gap-2">
                <span className="grid size-8 flex-none place-items-center rounded-full bg-ink text-sm font-extrabold text-bg">{i + 1}</span>
                <b className="text-[15px] leading-tight">{t(`art.${step.words ?? step.art}.title`)}</b>
              </div>
              <PrinterArt id={step.art} className="rounded-lg bg-[color-mix(in_srgb,var(--soft)_55%,transparent)]" />
              <p className="m-0 text-sm">{t(`art.${step.words ?? step.art}.text`)}</p>
              {step.action ? action(step.action) : null}
            </li>
          ))}
        </ol>
      </section>

      {/* Recommended printers */}
      <section className="card flex flex-col gap-3">
        <h2 className="text-lg font-bold">{t("recommendTitle")}</h2>
        <p className="m-0 text-sm text-muted">{t("recommendHint")}</p>
        {(["shopee", "pro"] as const).map((g) => (
          <div key={g} className="flex flex-col gap-2">
            <h3 className="mt-1 text-sm font-bold tracking-wide text-muted uppercase">{t(`group.${g}`)}</h3>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {RECOMMENDED_PRINTERS.filter((p) => p.group === g).map((p) => (
                <div key={p.id} className="flex flex-col gap-1.5 rounded-[14px] border border-line p-3">
                  <div className="flex items-start justify-between gap-2">
                    <b className="leading-tight">
                      {p.brand} {p.model}
                    </b>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ${
                        p.status === "tested" ? "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-ok" : p.status === "supported" ? "bg-[color-mix(in_srgb,var(--brand)_14%,transparent)] text-brand" : "bg-soft text-muted"
                      }`}
                    >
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
                  {p.price ? <span className="text-xs text-muted">{p.price}</span> : null}
                  <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                    {p.status !== "soon" ? (
                      <button className="btn min-h-9 px-3 py-1 text-sm" onClick={() => setUp(p)}>
                        {t("setUpThis")}
                      </button>
                    ) : null}
                    {p.shopee ? (
                      <a className="btn btn-sec min-h-9 px-3 py-1 text-sm" href={shopeeSearchUrl(p.shopee)} target="_blank" rel="noreferrer">
                        {t("findShopee")}
                      </a>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
        <p className="m-0 text-sm text-muted">{t("kitchenNote")}</p>
      </section>

      {doc ? <ReceiptSheet doc={doc} info={info} currency={currency} autoPrint onClose={() => setDoc(null)} /> : null}
    </div>
  );
}
