"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Sheet, Switch } from "@/components/Sheet";
import { PrinterWizard } from "@/components/printing/PrinterWizard";
import { printerName, type usePrinter } from "@/modules/printing/usePrinter";

/**
 * The kitchen / bar screen's own printer: the same step-by-step set-up as the
 * cashier (no cash drawer), then auto-print, paper and a test ticket.
 */
export function KitchenPrinter({
  printer,
  wizKey,
  autoOn,
  onAuto,
  onTest,
  onClose,
}: {
  printer: ReturnType<typeof usePrinter>;
  /** Where this screen remembers its set-up answers. */
  wizKey: string;
  autoOn: boolean;
  onAuto: (on: boolean) => void;
  onTest: () => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useTranslations("kitchen.printer");
  const tw = useTranslations("settings.printer.wiz");
  const tc = useTranslations("cashier");
  const s = printer.settings;
  const ready = s.mode !== "dialog";
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const showWizard = !ready || open;

  const testButton = (
    <button
      className="btn w-fit"
      disabled={!ready}
      onClick={async () => {
        const ok = await onTest();
        setMsg(ok ? { text: t("testOk") } : { text: tc(`printerProblem.${printer.usbProblem()}`), bad: true });
      }}
      data-testid="kitchen-test-print"
    >
      🧾 {t("test")}
    </button>
  );

  return (
    <Sheet title={t("title")} onClose={onClose} wide>
      <p className="m-0 text-sm text-muted">{t("hint")}</p>
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 ${ready ? "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)]" : "bg-soft"}`}>
        <span>{ready ? <b>✓ {printerName(s)}</b> : t("none")}</span>
        {ready && !open ? (
          <span className="flex gap-3">
            <button className="text-sm font-bold" onClick={() => setOpen(true)} data-testid="kitchen-change-printer">
              {tw("change")}
            </button>
            <button className="text-sm font-bold text-bad" onClick={() => printer.forget()}>
              {t("forget")}
            </button>
          </span>
        ) : null}
      </div>

      {showWizard ? (
        <PrinterWizard
          printer={printer}
          storageKey={wizKey}
          forKitchen
          testArea={
            <div className="flex flex-col gap-2">
              {testButton}
              {msg ? <span className={`text-sm font-semibold ${msg.bad ? "text-bad" : "text-ok"}`}>{msg.text}</span> : null}
            </div>
          }
          onActive={() => setOpen(true)}
          onFinished={() => {
            setOpen(false);
            setMsg({ text: tw("allSet") });
          }}
          onDialog={() => setOpen(false)}
          onClose={ready ? () => setOpen(false) : undefined}
        />
      ) : (
        <>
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
            {testButton}
          </div>
          {msg ? (
            <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
              {msg.text}
            </p>
          ) : null}
        </>
      )}
    </Sheet>
  );
}
