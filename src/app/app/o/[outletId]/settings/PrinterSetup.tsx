"use client";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import { Switch } from "@/components/Sheet";
import { PrinterArt, type ArtId } from "@/components/PrinterArt";
import { RECOMMENDED_PRINTERS, shopeeSearchUrl, type PrinterConnect, type RecommendedPrinter } from "@/config/printers";
import { useLocalStore } from "@/lib/local-store";
import type { ReceiptInfo } from "@/modules/cashier/data";
import { calcTotals, type CurrencyCode } from "@/modules/money";
import { cleanPrinterAddress, trustUrl } from "@/modules/printing/epson";
import { isAndroid, RAWBT_PLAY_STORE } from "@/modules/printing/rawbt";
import { printerName, usePrinter } from "@/modules/printing/usePrinter";
import { useCashierText } from "../cashier/Cashier";
import { ReceiptSheet } from "../cashier/CashierSheets";
import type { ReceiptDoc } from "../cashier/Receipt";

const noSubscribe = () => () => {};

/** The device this screen is open on. */
export type Device = "ipad" | "android" | "computer";
/** What kind of printer (Android / computer). */
type Kind = "usb" | "epson" | "lanOther" | "bluetooth" | "builtIn" | "pcDriver";
/** The picture steps for one way of connecting. */
type Flow = "usbChrome" | "usbRawbt" | "epson" | "lanRawbt" | "btRawbt" | "builtIn" | "pcDriver";
type Action = "connectUsb" | "address" | "trust" | "playStore" | "useBridge" | "test" | "shopeeHub" | "useDialog";
/** `words` picks other words for the same picture (key under settings.printer.art). */
type Step = { art: ArtId; action?: Action; words?: string };

const FLOWS: Record<Flow, Step[]> = {
  usbChrome: [{ art: "power" }, { art: "paper" }, { art: "usbCable" }, { art: "pdHub", action: "shopeeHub" }, { art: "drawerCable" }, { art: "tapConnect", action: "connectUsb" }, { art: "testPrint", action: "test" }],
  usbRawbt: [
    { art: "power" },
    { art: "paper" },
    { art: "usbCable" },
    { art: "drawerCable" },
    { art: "playStore", action: "playStore" },
    { art: "bridgeApp", words: "rawbtUsb" },
    { art: "useBridge", action: "useBridge" },
    { art: "testPrint", action: "test" },
  ],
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
  lanRawbt: [
    { art: "lanRouter", words: "lanCable" },
    { art: "statusSheet", words: "lanSelfTest" },
    { art: "typeIp", words: "lanMatch" },
    { art: "playStore", action: "playStore" },
    { art: "bridgeApp" },
    { art: "drawerCable" },
    { art: "useBridge", action: "useBridge" },
    { art: "testPrint", action: "test" },
  ],
  btRawbt: [
    { art: "power" },
    { art: "paper" },
    { art: "bridgeApp", words: "btPair" },
    { art: "playStore", action: "playStore" },
    { art: "useBridge", words: "rawbtBt" },
    { art: "useBridge", action: "useBridge" },
    { art: "testPrint", action: "test" },
  ],
  builtIn: [{ art: "builtIn" }],
  pcDriver: [{ art: "usbCable", words: "pcDriver" }, { art: "testPrint", words: "pcDialog", action: "useDialog" }],
};

/** Printer kinds offered per device. */
const KINDS: Record<Device, Kind[]> = {
  ipad: ["epson"],
  android: ["usb", "epson", "lanOther", "bluetooth", "builtIn"],
  computer: ["pcDriver", "epson"],
};
const KIND_ART: Record<Kind, ArtId> = { usb: "usbCable", epson: "lanRouter", lanOther: "bridgeApp", bluetooth: "bridgeApp", builtIn: "builtIn", pcDriver: "testPrint" };
/** Kinds with one way to connect go straight to their steps. */
const KIND_FLOW: Partial<Record<Kind, Flow>> = { epson: "epson", lanOther: "lanRawbt", bluetooth: "btRawbt", builtIn: "builtIn", pcDriver: "pcDriver" };

/** Which device is this? (Browser only; iPadOS reports itself as a Mac with touch.) */
function detectDevice(): Device | null {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ipad";
  if (isAndroid()) return "android";
  return "computer";
}

type Wiz = { device: Device | null; kind: Kind | null; flow: Flow | null; step: number; /** Chose the browser print dialog on purpose (computer / AirPrint). */ dialog?: boolean };
const START: Wiz = { device: null, kind: null, flow: null, step: 0 };

/**
 * Settings → Printer, as a short wizard: pick this device, then the printer,
 * then (if there's a choice) how to connect, then follow one picture step at a
 * time. Once set up, only the "prints on …" card shows.
 */
export function PrinterSetup({ currency, info }: { currency: CurrencyCode; info: ReceiptInfo }) {
  const t = useTranslations("settings.printer");
  const tw = useTranslations("settings.printer.wiz");
  const tc = useTranslations("cashier");
  const printer = usePrinter();
  const text = useCashierText([]);
  const s = printer.settings;
  const usbOk = useSyncExternalStore(noSubscribe, printer.usbSupported, () => false);
  const android = useSyncExternalStore(noSubscribe, isAndroid, () => false);
  const detected = useSyncExternalStore(noSubscribe, detectDevice, () => null);
  const [wiz, setWiz] = useLocalStore<Wiz>("aomi:printer-wizard", START);
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState(s.address ?? "");
  const [doc, setDoc] = useState<ReceiptDoc | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = s.mode !== "dialog";
  const showWizard = (!ready && !wiz.dialog) || open;
  const cleanAddress = cleanPrinterAddress(address);
  const steps = wiz.flow ? FLOWS[wiz.flow] : [];
  const stage = !wiz.device ? "device" : !wiz.kind ? "printer" : !wiz.flow ? "method" : "steps";

  // Once the owner starts answering, the wizard stays open until Done (even after the printer connects mid-way).
  const go = (w: Partial<Wiz>) => {
    setMsg(null);
    setOpen(true);
    setWiz({ ...wiz, ...w });
  };
  const back = () => {
    if (stage === "steps" && wiz.step > 0) return go({ step: wiz.step - 1 });
    if (stage === "steps") return go(wiz.kind === "usb" ? { flow: null, step: 0 } : wiz.device === "ipad" ? { flow: null, kind: null, step: 0, device: null } : { flow: null, kind: null, step: 0 });
    if (stage === "method") return go({ kind: null });
    if (stage === "printer") return go({ device: null });
  };
  const pickKind = (k: Kind) => go({ kind: k, flow: KIND_FLOW[k] ?? null, step: 0 });
  const pickDevice = (d: Device) => (d === "ipad" ? go({ device: d, kind: "epson", flow: null, step: 0 }) : go({ device: d, kind: null, flow: null, step: 0 }));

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
            <input className="inp max-w-[14rem] font-mono" inputMode="decimal" placeholder="192.168.1.50" aria-label={t("ipLabel")} value={address} onChange={(e) => setAddress(e.target.value)} data-testid="printer-ip" />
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
      case "useDialog":
        return (
          <button
            className="btn w-fit"
            onClick={() => {
              void printer.forget();
              setWiz({ ...wiz, dialog: true });
              setMsg({ text: tw("dialogSaved") });
            }}
          >
            {tw("useDialog")}
          </button>
        );
      case "test":
        return testButtons;
    }
  }

  // Printers worth buying for this device (iPad: Epson on the network only).
  const forDevice = (p: RecommendedPrinter) => (wiz.device === "ipad" || detected === "ipad" ? p.connect.includes("epson") : true);
  const card = (on: boolean) =>
    `flex flex-col gap-1.5 rounded-[14px] border-2 p-3 text-left transition-colors ${on ? "border-brand bg-[color-mix(in_srgb,var(--brand)_7%,transparent)]" : "border-line bg-card hover:border-[color-mix(in_srgb,var(--brand)_50%,transparent)]"}`;
  const crumbs = [
    wiz.device ? tw(`device.${wiz.device}.name`) : null,
    wiz.kind && wiz.device !== "ipad" ? tw(`kind.${wiz.kind}.name`) : null,
    wiz.flow && wiz.kind === "usb" ? tw(`method.${wiz.flow}.name`) : null,
  ].filter(Boolean);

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

      {/* The wizard: one question at a time */}
      {showWizard ? (
        <section className="card flex flex-col gap-4" data-testid="printer-wizard">
          <div className="flex flex-wrap items-center gap-2">
            {stage !== "device" ? (
              <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" onClick={back} data-testid="wiz-back">
                ← {tw("back")}
              </button>
            ) : null}
            <span className="grow text-sm text-muted">{crumbs.join(" › ")}</span>
            {ready || wiz.dialog ? (
              <button className="text-sm font-bold text-muted" onClick={() => setOpen(false)}>
                {tw("close")}
              </button>
            ) : null}
          </div>

          {stage === "device" ? (
            <>
              <h2 className="text-xl font-extrabold">{tw("q.device")}</h2>
              <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label={tw("q.device")}>
                {(["ipad", "android", "computer"] as const).map((d) => (
                  <button key={d} role="radio" aria-checked={false} className={card(false)} onClick={() => pickDevice(d)} data-testid={`dev-${d}`}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-4xl" aria-hidden>
                        {d === "ipad" ? "📱" : d === "android" ? "🤖" : "💻"}
                      </span>
                      {detected === d ? <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-white">{tw("thisDevice")}</span> : null}
                    </span>
                    <b className="text-lg">{tw(`device.${d}.name`)}</b>
                    <span className="text-sm text-muted">{tw(`device.${d}.hint`)}</span>
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {stage === "printer" ? (
            <>
              <h2 className="text-xl font-extrabold">{tw("q.printer")}</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label={tw("q.printer")}>
                {KINDS[wiz.device!].map((k) => (
                  <button key={k} role="radio" aria-checked={false} className={card(false)} onClick={() => pickKind(k)} data-testid={`kind-${k}`}>
                    <PrinterArt id={KIND_ART[k]} className="rounded-lg bg-soft" />
                    <b>{tw(`kind.${k}.name`)}</b>
                    <span className="text-sm text-muted">{tw(`kind.${k}.hint`)}</span>
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {stage === "method" && wiz.device === "ipad" ? (
            /* iPad: only Epson on the network works — show which ones, then the steps. */
            <>
              <h2 className="text-xl font-extrabold">{tw("ipad.title")}</h2>
              <p className="m-0 text-sm">{tw("ipad.lead")}</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {RECOMMENDED_PRINTERS.filter((p) => p.connect.includes("epson")).map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-line p-3">
                    <span>
                      <b>
                        {p.brand} {p.model}
                      </b>
                      <span className="block text-xs text-muted">{tw("ipad.models")}</span>
                    </span>
                    {p.shopee ? (
                      <a className="text-sm font-bold text-brand" href={shopeeSearchUrl(p.shopee)} target="_blank" rel="noreferrer">
                        Shopee ↗
                      </a>
                    ) : null}
                  </div>
                ))}
              </div>
              <p className="m-0 text-xs text-muted">{tw("ipad.anyEpson")}</p>
              <div className="flex flex-wrap gap-2">
                <button className="btn" onClick={() => go({ flow: "epson", step: 0 })} data-testid="ipad-setup">
                  {tw("ipad.haveOne")}
                </button>
              </div>
              <details className="rounded-xl bg-soft p-3 text-sm">
                <summary className="cursor-pointer font-bold">{tw("ipad.noEpson")}</summary>
                <p className="m-0 mt-2">{tw("ipad.airprint")}</p>
                <button
                  className="btn btn-sec mt-2"
                  onClick={() => {
                    void printer.forget();
                    setWiz({ ...wiz, dialog: true });
                    setOpen(false);
                    setMsg({ text: tw("dialogSaved") });
                  }}
                >
                  {tw("useDialog")}
                </button>
              </details>
            </>
          ) : null}

          {stage === "method" && wiz.device !== "ipad" ? (
            /* Android USB printer: two ways to connect. */
            <>
              <h2 className="text-xl font-extrabold">{tw("q.method")}</h2>
              <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={tw("q.method")}>
                {(["usbRawbt", "usbChrome"] as const).map((f) => (
                  <button key={f} role="radio" aria-checked={false} className={card(false)} onClick={() => go({ flow: f, step: 0 })} data-testid={`method-${f}`}>
                    <span className="flex items-center justify-between gap-2">
                      <b className="text-lg">{tw(`method.${f}.name`)}</b>
                      {f === "usbRawbt" ? <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-white">⭐ {tw("recommended")}</span> : null}
                    </span>
                    <span className="text-sm text-ok">✓ {tw(`method.${f}.good`)}</span>
                    <span className="text-sm text-muted">• {tw(`method.${f}.note`)}</span>
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {stage === "steps" && steps.length ? (
            (() => {
              const i = Math.min(wiz.step, steps.length - 1);
              const step = steps[i];
              const key = step.words ?? step.art;
              const last = i === steps.length - 1;
              return (
                <div className="flex flex-col gap-3" data-testid="wiz-step">
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-bold text-muted">{tw("stepOf", { n: i + 1, total: steps.length })}</span>
                    <div className="h-2 grow overflow-hidden rounded-full bg-soft">
                      <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${((i + 1) / steps.length) * 100}%` }} />
                    </div>
                  </div>
                  <div className="grid items-center gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <PrinterArt id={step.art} className="mx-auto w-full max-w-[360px] rounded-2xl bg-[color-mix(in_srgb,var(--soft)_55%,transparent)]" />
                    <div className="flex flex-col gap-3">
                      <h2 className="text-2xl font-extrabold">{t(`art.${key}.title`)}</h2>
                      <p className="m-0 text-base">{t(`art.${key}.text`)}</p>
                      {step.action ? action(step.action) : null}
                      {msg ? (
                        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
                          {msg.text}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
                    {!last ? (
                      <button className="btn min-h-12 px-6 text-base" onClick={() => go({ step: i + 1 })} data-testid="wiz-next">
                        {tw("next")} →
                      </button>
                    ) : wiz.flow === "builtIn" ? null : (
                      <button
                        className="btn min-h-12 px-6 text-base"
                        disabled={wiz.flow !== "pcDriver" && !ready}
                        onClick={() => {
                          setOpen(false);
                          setMsg({ text: tw("allSet") });
                          setWiz({ ...wiz, step: 0 });
                        }}
                        data-testid="wiz-done"
                      >
                        🎉 {tw("done")}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()
          ) : null}
        </section>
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
