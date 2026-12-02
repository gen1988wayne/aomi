"use client";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { PrinterArt, type ArtId } from "@/components/PrinterArt";
import { RECOMMENDED_PRINTERS, shopeeSearchUrl } from "@/config/printers";
import { useLocalStore } from "@/lib/local-store";
import { cleanPrinterAddress, trustUrl } from "@/modules/printing/epson";
import { isAndroid, RAWBT_PLAY_STORE } from "@/modules/printing/rawbt";
import type { usePrinter } from "@/modules/printing/usePrinter";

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
export function detectDevice(): Device | null {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ipad";
  if (isAndroid()) return "android";
  return "computer";
}

type Wiz = { device: Device | null; kind: Kind | null; flow: Flow | null; step: number; /** Chose the browser print dialog on purpose (computer / AirPrint). */ dialog?: boolean };
const START: Wiz = { device: null, kind: null, flow: null, step: 0 };

/**
 * Printer set-up wizard (shared by the cashier's Settings → Printer and the
 * kitchen / bar screen): this device → printer → how to connect → one picture
 * step at a time → test. `forKitchen` leaves out the cash-drawer steps.
 */
export function PrinterWizard({
  printer,
  storageKey,
  forKitchen = false,
  testArea,
  onActive,
  onFinished,
  onDialog,
  onClose,
}: {
  printer: ReturnType<typeof usePrinter>;
  /** Where this device remembers its answers (each screen / printer its own). */
  storageKey: string;
  forKitchen?: boolean;
  /** The test buttons shown on the last step. */
  testArea: ReactNode;
  /** The owner started answering (keep the wizard open until Done). */
  onActive: () => void;
  onFinished: () => void;
  /** Chose the browser print dialog on purpose. */
  onDialog: () => void;
  onClose?: () => void;
}) {
  const t = useTranslations("settings.printer");
  const tw = useTranslations("settings.printer.wiz");
  const s = printer.settings;
  const usbOk = useSyncExternalStore(noSubscribe, printer.usbSupported, () => false);
  const android = useSyncExternalStore(noSubscribe, isAndroid, () => false);
  const detected = useSyncExternalStore(noSubscribe, detectDevice, () => null);
  const [wiz, setWiz] = useLocalStore<Wiz>(storageKey, START);
  const [address, setAddress] = useState(s.address ?? "");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const ready = s.mode !== "dialog";
  const cleanAddress = cleanPrinterAddress(address);
  const steps = (wiz.flow ? FLOWS[wiz.flow] : []).filter((x) => !forKitchen || x.art !== "drawerCable");
  const stage = !wiz.device ? "device" : !wiz.kind ? "printer" : !wiz.flow ? "method" : "steps";

  const go = (w: Partial<Wiz>) => {
    setMsg(null);
    onActive();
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
              onDialog();
              setMsg({ text: tw("dialogSaved") });
            }}
          >
            {tw("useDialog")}
          </button>
        );
      case "test":
        return testArea;
    }
  }

  const card = (on: boolean) =>
    `flex flex-col gap-1.5 rounded-[14px] border-2 p-3 text-left transition-colors ${on ? "border-brand bg-[color-mix(in_srgb,var(--brand)_7%,transparent)]" : "border-line bg-card hover:border-[color-mix(in_srgb,var(--brand)_50%,transparent)]"}`;
  const crumbs = [
    wiz.device ? tw(`device.${wiz.device}.name`) : null,
    wiz.kind && wiz.device !== "ipad" ? tw(`kind.${wiz.kind}.name`) : null,
    wiz.flow && wiz.kind === "usb" ? tw(`method.${wiz.flow}.name`) : null,
  ].filter(Boolean);

  return (
        <section className="card flex flex-col gap-4" data-testid="printer-wizard">
          <div className="flex flex-wrap items-center gap-2">
            {stage !== "device" ? (
              <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" onClick={back} data-testid="wiz-back">
                ← {tw("back")}
              </button>
            ) : null}
            <span className="grow text-sm text-muted">{crumbs.join(" › ")}</span>
            {onClose ? (
              <button className="text-sm font-bold text-muted" onClick={onClose}>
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
                    onDialog();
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
                          setWiz({ ...wiz, step: 0 });
                          onFinished();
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
  );
}
