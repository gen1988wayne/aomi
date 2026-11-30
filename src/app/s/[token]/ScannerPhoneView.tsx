"use client";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { QrScanner } from "@/components/QrScanner";
import type { ScannerPhone } from "@/modules/scanner/data";
import { scanKind, type ScanKind } from "@/modules/scanner/scanner";
import { scanState, submitScan } from "./actions";

type Step =
  | { kind: "idle" }
  | { kind: "scanning" }
  | { kind: "sending" }
  | { kind: "sent"; scanId: string; what: ScanKind; state: "waiting" | "taken" | "expired" }
  | { kind: "error"; key: string };

/** The cafe's phone as a QR scanner for the cashier. */
export function ScannerPhoneView({ token, phone }: { token: string; phone: ScannerPhone }) {
  const t = useTranslations("scannerPhone");
  const [step, setStep] = useState<Step>({ kind: "idle" });

  const onCode = useCallback(
    async (code: string) => {
      const what = scanKind(code);
      if (!what) return setStep({ kind: "error", key: "notMember" });
      setStep({ kind: "sending" });
      try {
        try {
          navigator.vibrate?.(80);
        } catch {}
        const r = await submitScan(token, code);
        setStep(r.ok ? { kind: "sent", scanId: r.scanId, what, state: "waiting" } : { kind: "error", key: r.error });
      } catch {
        setStep({ kind: "error", key: "failed" });
      }
    },
    [token],
  );

  // Watch until the cashier's payment screen picks it up (or it times out).
  const watching = step.kind === "sent" && step.state === "waiting" ? step.scanId : null;
  useEffect(() => {
    if (!watching) return;
    const id = setInterval(async () => {
      const s = await scanState(token, watching).catch(() => "waiting" as const);
      if (s !== "waiting") setStep((cur) => (cur.kind === "sent" && cur.scanId === watching ? { ...cur, state: s } : cur));
    }, 1500);
    return () => clearInterval(id);
  }, [token, watching]);

  const scanButton = (label: string) => (
    <button className="btn min-h-16 w-full rounded-2xl text-xl" onClick={() => setStep({ kind: "scanning" })} data-testid="scan-button">
      📷 {label}
    </button>
  );

  return (
    <div style={{ "--brand": phone.brandColor } as CSSProperties} className="min-h-full grow bg-bg text-ink">
      <div className="mx-auto flex min-h-screen max-w-[480px] flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <b className="block truncate">{phone.businessName}</b>
            <span className="text-sm text-muted">
              {phone.outletName} · {phone.name}
            </span>
          </div>
          <LanguageSwitcher />
        </div>

        {!phone.on ? (
          <p className="card m-0 text-center font-semibold">{t("off")}</p>
        ) : (
          <>
            <p className="m-0 rounded-xl bg-soft p-3 text-sm">{t("hint")}</p>
            {step.kind === "idle" ? scanButton(t("scan")) : null}
            {step.kind === "scanning" ? <QrScanner onCode={onCode} onClose={() => setStep({ kind: "idle" })} /> : null}
            {step.kind === "sending" ? <p className="card m-0 text-center text-lg font-bold">{t("sending")}</p> : null}
            {step.kind === "sent" ? (
              <div className="flex flex-col gap-3">
                <div
                  role="status"
                  data-testid="scan-status"
                  className={`card m-0 flex flex-col items-center gap-1 text-center ${step.state === "taken" ? "border-ok" : step.state === "expired" ? "border-warn" : ""}`}
                >
                  <span className="text-4xl">{step.state === "taken" ? "✅" : step.state === "expired" ? "⏳" : "📨"}</span>
                  <b className="text-lg">{t(`state.${step.state}`, { what: t(`what.${step.what}`) })}</b>
                  <span className="text-sm text-muted">{t(`stateHint.${step.state}`)}</span>
                </div>
                {scanButton(t("scanNext"))}
              </div>
            ) : null}
            {step.kind === "error" ? (
              <div className="flex flex-col gap-3">
                <p role="alert" className="card m-0 text-center font-semibold text-bad">
                  {t(`errors.${step.key}`)}
                </p>
                {scanButton(t("tryAgain"))}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
