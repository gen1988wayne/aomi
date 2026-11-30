"use client";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { QrScanner, qrScanSupported } from "@/components/QrScanner";
import { formatPhone } from "@/modules/members/phone";
import { discountFor, formatMoney, type CurrencyCode } from "@/modules/money";
import { SCAN_POLL_MS } from "@/modules/scanner/scanner";
import { findMember, takeScan, type MemberHit } from "./actions";

const noSubscribe = () => () => {};

/**
 * Payment screen: attach a member (phone number or scanned member card) and
 * pick one of their vouchers. Scanning a voucher QR finds the member and
 * applies the voucher in one go.
 */
export function MemberBox({
  outletId,
  currency,
  subtotal,
  member,
  voucherCode,
  disabled,
  phoneScanner = false,
  onMember,
  onVoucher,
}: {
  outletId: string;
  currency: CurrencyCode;
  subtotal: number;
  member: MemberHit | null;
  voucherCode: string | null;
  disabled: boolean;
  /** Listen for scans from the cafe's paired phone while this payment screen is open. */
  phoneScanner?: boolean;
  onMember: (m: MemberHit | null) => void;
  onVoucher: (code: string | null) => void;
}) {
  const t = useTranslations("cashier.member");
  const tc = useTranslations("cashier");
  const [q, setQ] = useState("");
  const [scan, setScan] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const canScan = useSyncExternalStore(noSubscribe, qrScanSupported, () => false);

  const lookup = useCallback(
    (text: string) => {
      setError(null);
      start(async () => {
        const r = await findMember(outletId, text);
        if (!r.ok) return setError(tc(`errors.${r.error}` as "errors.failed"));
        onMember(r.data!);
        setQ("");
        // A scanned voucher is applied straight away if it fits this bill.
        const v = r.data!.vouchers.find((x) => x.code === r.data!.scannedCode);
        if (v) {
          if (discountFor(subtotal, v) === null) setError(t("minSpendNotMet", { amount: formatMoney(v.minSpend, currency) }));
          else onVoucher(v.code);
        }
      });
    },
    [outletId, onMember, onVoucher, subtotal, currency, t, tc],
  );
  // Cafe phone scans arrive here (member card or voucher) while the payment screen is open.
  useEffect(() => {
    if (!phoneScanner || disabled) return;
    let busy = false;
    const id = setInterval(async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const code = await takeScan(outletId);
        if (code) lookup(code);
      } catch {
      } finally {
        busy = false;
      }
    }, SCAN_POLL_MS);
    return () => clearInterval(id);
  }, [phoneScanner, disabled, outletId, lookup]);

  const onCode = useCallback(
    (text: string) => {
      setScan(false);
      lookup(text);
    },
    [lookup],
  );

  if (member) {
    return (
      <div className="flex flex-col gap-2 rounded-xl border border-[color-mix(in_srgb,var(--brand)_40%,transparent)] bg-[color-mix(in_srgb,var(--brand)_6%,transparent)] p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <b className="block">⭐ {member.name}</b>
            <span className="text-sm text-muted">
              {formatPhone(member.phone)}
              {member.loyalty.pointsOn ? ` · ${t("points", { n: member.points })}` : ""}
              {member.loyalty.stampsOn ? ` · ${t("stamps", { n: member.stamps, total: member.loyalty.stampsNeeded })}` : ""}
            </span>
          </div>
          <button
            className="text-sm font-bold text-bad"
            onClick={() => {
              onMember(null);
              onVoucher(null);
            }}
          >
            {t("remove")}
          </button>
        </div>
        {member.vouchers.length ? (
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("vouchers")}>
            {member.vouchers.map((v) => {
              const d = discountFor(subtotal, v);
              const on = voucherCode === v.code;
              return (
                <button
                  key={v.code}
                  role="radio"
                  aria-checked={on}
                  disabled={d === null}
                  title={d === null ? t("minSpendNotMet", { amount: formatMoney(v.minSpend, currency) }) : undefined}
                  onClick={() => onVoucher(on ? null : v.code)}
                  className={`rounded-lg border-2 border-dashed px-2.5 py-1.5 text-left text-sm disabled:opacity-40 ${on ? "border-brand bg-card font-bold text-brand" : "border-line bg-card"}`}
                >
                  {on ? "✓ " : ""}
                  {v.name}
                  <span className="block text-xs text-muted">
                    {d === null ? t("minSpendNotMet", { amount: formatMoney(v.minSpend, currency) }) : t("off", { amount: formatMoney(d, currency) })}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <span className="text-sm text-muted">{t("noVouchers")}</span>
        )}
        {error ? <p role="alert" className="m-0 text-sm font-semibold text-bad">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
      <b className="text-sm">⭐ {t("title")}</b>
      {scan ? (
        <QrScanner onCode={onCode} onClose={() => setScan(false)} />
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) lookup(q);
          }}
        >
          <input className="inp min-h-11 min-w-0 grow" inputMode="tel" placeholder={t("placeholder")} aria-label={t("placeholder")} value={q} disabled={disabled} onChange={(e) => setQ(e.target.value)} />
          <button className="btn btn-sec min-h-11 px-3" disabled={disabled || pending || !q.trim()}>
            {t("find")}
          </button>
          {canScan ? (
            <button type="button" className="btn btn-sec min-h-11 px-3" disabled={disabled} onClick={() => setScan(true)}>
              {t("scan")}
            </button>
          ) : null}
        </form>
      )}
      {phoneScanner && !disabled ? (
        <span className="text-xs font-semibold text-muted" data-testid="phone-scanner-hint">
          📱 {t("phoneHint")}
        </span>
      ) : null}
      {disabled ? <span className="text-xs text-muted">{tc("needsInternet")}</span> : null}
      {error ? <p role="alert" className="m-0 text-sm font-semibold text-bad">{error}</p> : null}
    </div>
  );
}
