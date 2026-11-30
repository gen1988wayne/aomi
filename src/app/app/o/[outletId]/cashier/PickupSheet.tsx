"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { Sheet } from "@/components/Sheet";
import type { BillRow, PaymentMethod } from "@/modules/cashier/data";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import type { CashierPickup } from "@/modules/pickup/data";
import { defaultPickupMethod, REJECT_REASONS } from "@/modules/pickup/pickup";
import { formatPhone } from "@/modules/members/phone";
import { acceptPickup, rejectPickup } from "./actions";
import { useCashierText } from "./Cashier";

/** Cashier checks a self-pickup payment screenshot, then accepts (to kitchen + paid) or rejects. */
export function PickupSheet({
  outletId,
  pickup,
  methods,
  currency,
  online,
  onClose,
  onAccepted,
  onRejected,
}: {
  outletId: string;
  pickup: CashierPickup;
  methods: PaymentMethod[];
  currency: CurrencyCode;
  online: boolean;
  onClose: () => void;
  onAccepted: (bill: BillRow | undefined) => void;
  onRejected: () => void;
}) {
  const t = useTranslations("cashier.pickup");
  const tc = useTranslations("cashier");
  const tp = useTranslations("pickup");
  const f = useFormatter();
  const text = useCashierText(methods);
  const usable = methods.filter((m) => m.on && !m.cash);
  const [method, setMethod] = useState(defaultPickupMethod(methods));
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<string>("");
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function accept() {
    if (!method) return;
    setBusy(true);
    setErr(null);
    const r = await acceptPickup(outletId, pickup.id, method);
    setBusy(false);
    if (r.ok) onAccepted(r.data);
    else setErr(tc(`errors.${r.error}` as "errors.failed"));
  }

  async function reject() {
    const why = reason === "other" ? other.trim() : reason;
    if (!why) return;
    setBusy(true);
    setErr(null);
    const r = await rejectPickup(outletId, pickup.id, why);
    setBusy(false);
    if (r.ok) onRejected();
    else setErr(tc(`errors.${r.error}` as "errors.failed"));
  }

  return (
    <Sheet
      title={t("title", { no: pickup.pickupNo })}
      onClose={onClose}
      footer={
        rejecting ? (
          <>
            <button className="btn btn-sec grow" disabled={busy} onClick={() => setRejecting(false)}>
              {t("back")}
            </button>
            <button className="btn grow bg-bad text-white" disabled={busy || !online || !(reason === "other" ? other.trim() : reason)} onClick={reject}>
              {t("rejectConfirm")}
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-sec" disabled={busy} onClick={() => setRejecting(true)}>
              {t("reject")}
            </button>
            <button className="btn grow bg-ok text-white" disabled={busy || !online || !method} onClick={accept} data-testid="pickup-accept">
              {busy ? t("working") : t("accept")}
            </button>
          </>
        )
      }
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <b className="text-lg">{pickup.customerName}</b>{" "}
          <a href={`tel:${pickup.phone}`} className="text-sm font-bold text-brand">
            {formatPhone(pickup.phone)}
          </a>
        </div>
        <span className="text-sm text-muted">
          {tp(`times.${pickup.pickupAt}`)} · {f.dateTime(new Date(pickup.createdAt), { timeStyle: "short" })}
        </span>
      </div>

      <div className="flex flex-col gap-1 rounded-xl border border-line p-3">
        {pickup.lines.map((l, i) => (
          <div key={i} className="flex justify-between gap-2 text-sm">
            <span>
              <b>{l.qty}×</b> {l.name}
              {l.options?.length ? <span className="text-muted"> · {l.options.map((o) => o.choice).join(", ")}</span> : null}
              {l.note ? <span className="text-muted"> · “{l.note}”</span> : null}
            </span>
            <span className="tabular-nums">{formatMoney(l.unitPrice * l.qty, currency)}</span>
          </div>
        ))}
        {pickup.note ? <p className="m-0 mt-1 text-sm font-semibold">📝 {pickup.note}</p> : null}
      </div>

      <div className="flex items-center justify-between rounded-xl bg-soft p-3">
        <span className="font-semibold">{t("shouldPay")}</span>
        <b className="text-2xl tabular-nums">{formatMoney(pickup.total, currency)}</b>
      </div>

      {pickup.receiptUrl ? (
        <div className="flex flex-col gap-1.5">
          <b>{t("screenshot")}</b>
          <a href={pickup.receiptUrl} target="_blank" rel="noopener">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pickup.receiptUrl} alt={t("screenshot")} className="max-h-[55vh] w-full rounded-xl border border-line object-contain" data-testid="pickup-receipt" />
          </a>
          <span className="text-[13px] text-muted">{t("checkHint", { amount: formatMoney(pickup.total, currency) })}</span>
        </div>
      ) : (
        <p className="m-0 rounded-xl border border-dashed border-line p-3 text-sm text-muted">{t("noScreenshot")}</p>
      )}

      {rejecting ? (
        <div className="flex flex-col gap-2">
          <b>{t("whyReject")}</b>
          <div className="flex flex-wrap gap-1.5">
            {[...REJECT_REASONS, "other" as const].map((r) => (
              <button
                key={r}
                aria-pressed={reason === r}
                onClick={() => setReason(r)}
                className={`min-h-10 rounded-full border px-3.5 text-sm font-bold ${reason === r ? "border-bad bg-bad text-white" : "border-line bg-card"}`}
              >
                {r === "other" ? t("otherReason") : tp(`reasons.${r}`)}
              </button>
            ))}
          </div>
          {reason === "other" ? <input className="inp" maxLength={120} value={other} autoFocus onChange={(e) => setOther(e.target.value)} placeholder={t("otherPh")} /> : null}
          <span className="text-[13px] text-muted">{t("rejectHint")}</span>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <b>{t("paidWith")}</b>
          {usable.length ? (
            <div className="flex flex-wrap gap-1.5">
              {usable.map((m) => (
                <button
                  key={m.id}
                  aria-pressed={method === m.id}
                  onClick={() => setMethod(m.id)}
                  className={`min-h-10 rounded-full border px-3.5 text-sm font-bold ${method === m.id ? "border-brand bg-brand text-brand-ink" : "border-line bg-card"}`}
                >
                  {text.methodName(m.id, m.name)}
                </button>
              ))}
            </div>
          ) : (
            <p className="m-0 text-sm font-semibold text-bad">{t("noMethod")}</p>
          )}
          <span className="text-[13px] text-muted">{t("acceptHint")}</span>
        </div>
      )}
      {err ? (
        <p role="alert" className="m-0 rounded-xl bg-soft p-3 text-sm font-semibold text-bad">
          {err}
        </p>
      ) : null}
    </Sheet>
  );
}
