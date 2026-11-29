"use client";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import { Sheet, Switch } from "@/components/Sheet";
import { cleanPrinterAddress, trustUrl } from "@/modules/printing/epson";
import { printerName, type usePrinter } from "@/modules/printing/usePrinter";

const noSubscribe = () => () => {};

/** The kitchen screen's own printer: connect it, switch auto-print on, test. */
export function KitchenPrinter({
  printer,
  autoOn,
  onAuto,
  onTest,
  onClose,
}: {
  printer: ReturnType<typeof usePrinter>;
  autoOn: boolean;
  onAuto: (on: boolean) => void;
  onTest: () => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useTranslations("kitchen.printer");
  const tc = useTranslations("cashier");
  const s = printer.settings;
  const usbOk = useSyncExternalStore(noSubscribe, printer.usbSupported, () => false);
  const [address, setAddress] = useState(s.address ?? "");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const clean = cleanPrinterAddress(address);
  const ready = s.mode !== "dialog";

  async function connectUsb() {
    setMsg(null);
    try {
      await printer.connect(false);
      setMsg({ text: t("connected") });
    } catch (e) {
      if ((e as Error).name !== "NotFoundError") setMsg({ text: t("connectFailed"), bad: true });
    }
  }

  return (
    <Sheet title={t("title")} onClose={onClose}>
      <p className="m-0 text-sm text-muted">{t("hint")}</p>
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 ${ready ? "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)]" : "bg-soft"}`}>
        <span>{ready ? <b>✓ {printerName(s)}</b> : t("none")}</span>
        {ready ? (
          <button className="text-sm font-bold text-bad" onClick={() => printer.forget()}>
            {t("forget")}
          </button>
        ) : null}
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
        <b>{t("usbTitle")}</b>
        <span className="text-sm text-muted">{t("usbHint")}</span>
        {usbOk ? (
          <button className="btn w-fit" onClick={connectUsb}>
            {t("connectUsb")}
          </button>
        ) : (
          <span className="text-sm font-semibold text-warn">{t("noUsb")}</span>
        )}
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
        <b>{t("epsonTitle")}</b>
        <span className="text-sm text-muted">{t("epsonHint")}</span>
        <div className="flex flex-wrap gap-2">
          <input className="inp max-w-[14rem] font-mono" inputMode="decimal" placeholder="192.168.1.60" aria-label={t("ip")} value={address} onChange={(e) => setAddress(e.target.value)} />
          <button
            className="btn"
            disabled={!clean}
            onClick={() => {
              printer.useNetwork("epson", clean);
              setMsg({ text: t("ipSaved", { ip: clean! }) });
            }}
          >
            {t("save")}
          </button>
          {clean ? (
            <a className="btn btn-sec" href={trustUrl(clean)} target="_blank" rel="noreferrer">
              {t("trust")}
            </a>
          ) : null}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
        <span>
          <b className="block">{t("auto")}</b>
          <span className="text-sm text-muted">{t("autoHint")}</span>
        </span>
        <Switch on={autoOn} disabled={!ready} label={t("auto")} onChange={onAuto} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="field flex-row items-center gap-2">
          {t("paper")}
          <select className="inp w-auto" value={s.paper} onChange={(e) => printer.setSettings((x) => ({ ...x, paper: Number(e.target.value) === 58 ? 58 : 80 }))}>
            <option value={80}>80 mm</option>
            <option value={58}>58 mm</option>
          </select>
        </label>
        <button
          className="btn btn-sec"
          disabled={!ready}
          onClick={async () => {
            const ok = await onTest();
            setMsg(ok ? { text: t("testOk") } : { text: tc(`printerProblem.${printer.usbProblem()}`), bad: true });
          }}
        >
          {t("test")}
        </button>
      </div>
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}
    </Sheet>
  );
}
