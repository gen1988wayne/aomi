"use client";
import { useTranslations } from "next-intl";
import { useState, useTransition, type ReactNode } from "react";
import { Sheet, Switch } from "@/components/Sheet";
import { CURRENCIES, formatMoney, formatMoneyShort, percentToBp, toDecimalString, toMinor, type CurrencyCode } from "@/modules/money";
import { saveLoyalty, saveVoucher, setVoucherActive, type SettingsResult } from "./actions";

export type LoyaltyValues = { pointsOn: boolean; pointsPerUnit: number; stampsOn: boolean; stampsNeeded: number };
export type VoucherType = {
  id: string;
  name: string;
  kind: "percent" | "amount";
  value: number;
  minSpend: number;
  source: "points" | "birthday" | "welcome" | "stamps" | "manual";
  pointsCost: number | null;
  validDays: number;
  active: boolean;
};

const SOURCES = ["points", "welcome", "birthday", "stamps", "manual"] as const;

export function LoyaltySection({ outletId, currency, initial, vouchers, lock = null }: { outletId: string; currency: CurrencyCode; initial: LoyaltyValues; vouchers: VoucherType[]; lock?: ReactNode }) {
  const t = useTranslations("settings.loyalty");
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [edit, setEdit] = useState<VoucherType | "new" | null>(null);
  const [pending, start] = useTransition();
  const run = (p: () => Promise<SettingsResult>, ok = t("saved")) =>
    start(async () => {
      const r = await p();
      setMsg(r.ok ? { text: ok } : { text: t("failed"), bad: true });
    });
  const save = (next: LoyaltyValues) => {
    setV(next);
    run(() => saveLoyalty(outletId, next));
  };
  const label = (x: VoucherType) => (x.kind === "percent" ? t("percentOff", { pct: x.value / 100 }) : t("amountOff", { amount: formatMoney(x.value, currency) }));

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3">
        <h2 className="text-lg font-bold">{t("title")}</h2>
        <p className="m-0 text-sm text-muted">{t("hint")}</p>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <span>
            <b className="block">{t("points")}</b>
            <span className="text-[13px] text-muted">{t("pointsHint", { n: v.pointsPerUnit, unit: formatMoneyShort(CURRENCIES[currency].pointsUnit, currency) })}</span>
          </span>
          <span className="flex items-center gap-3">
            {v.pointsOn ? (
              <label className="flex items-center gap-1.5 text-sm">
                {t("perRm", { unit: formatMoneyShort(CURRENCIES[currency].pointsUnit, currency) })}
                <input
                  className="inp w-20 py-1.5 text-center"
                  inputMode="numeric"
                  value={v.pointsPerUnit}
                  aria-label={t("perRm", { unit: formatMoneyShort(CURRENCIES[currency].pointsUnit, currency) })}
                  onChange={(e) => setV({ ...v, pointsPerUnit: Math.max(1, Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 1)) })}
                  onBlur={() => save(v)}
                />
              </label>
            ) : null}
            <Switch on={v.pointsOn} label={t("points")} disabled={pending} onChange={(on) => save({ ...v, pointsOn: on })} />
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>
            <b className="block">{t("stamps")}</b>
            <span className="text-[13px] text-muted">{t("stampsHint", { n: v.stampsNeeded })}</span>
          </span>
          <span className="flex items-center gap-3">
            {v.stampsOn ? (
              <label className="flex items-center gap-1.5 text-sm">
                {t("stampsNeeded")}
                <input
                  className="inp w-20 py-1.5 text-center"
                  inputMode="numeric"
                  value={v.stampsNeeded}
                  aria-label={t("stampsNeeded")}
                  onChange={(e) => setV({ ...v, stampsNeeded: Math.max(2, Math.min(50, Number(e.target.value.replace(/\D/g, "")) || 2)) })}
                  onBlur={() => save(v)}
                />
              </label>
            ) : null}
            <Switch on={v.stampsOn} label={t("stamps")} disabled={pending} onChange={(on) => save({ ...v, stampsOn: on })} />
          </span>
        </div>
        {v.stampsOn && !vouchers.some((x) => x.source === "stamps" && x.active) ? <p className="m-0 text-sm font-semibold text-warn">{t("needStampVoucher")}</p> : null}
        {msg ? (
          <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
            {msg.text}
          </p>
        ) : null}
      </section>

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t("vouchersTitle")}</h2>
          {lock ? null : (
            <button className="btn" onClick={() => setEdit("new")}>
              + {t("addVoucher")}
            </button>
          )}
        </div>
        {lock}
        <p className="m-0 text-sm text-muted">{t("vouchersHint")}</p>
        {vouchers.length === 0 ? <p className="m-0 text-muted">{t("noVouchers")}</p> : null}
        {vouchers.map((x) => (
          <div key={x.id} className={`flex flex-wrap items-center justify-between gap-3 border-b border-line py-2.5 last:border-b-0 ${x.active ? "" : "opacity-55"}`}>
            <button className="text-left" onClick={() => setEdit(x)}>
              <b className="block">{x.name}</b>
              <span className="text-[13px] text-muted">
                {label(x)} · {t(`source.${x.source}`)}
                {x.source === "points" && x.pointsCost ? ` · ${t("costN", { n: x.pointsCost })}` : ""}
                {x.minSpend ? ` · ${t("minN", { amount: formatMoney(x.minSpend, currency) })}` : ""} · {t("validN", { n: x.validDays })}
              </span>
            </button>
            <Switch on={x.active} label={x.name} disabled={pending} onChange={(on) => run(() => setVoucherActive(outletId, x.id, on))} />
          </div>
        ))}
      </section>
      {edit ? <VoucherEditor outletId={outletId} currency={currency} voucher={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

function VoucherEditor({ outletId, currency, voucher, onClose }: { outletId: string; currency: CurrencyCode; voucher: VoucherType | null; onClose: () => void }) {
  const t = useTranslations("settings.loyalty");
  const tc = useTranslations("common");
  const [f, setF] = useState({
    name: voucher?.name ?? "",
    kind: voucher?.kind ?? ("amount" as "percent" | "amount"),
    value: voucher ? (voucher.kind === "percent" ? String(voucher.value / 100) : toDecimalString(voucher.value, currency)) : "",
    minSpend: voucher?.minSpend ? toDecimalString(voucher.minSpend, currency) : "",
    source: voucher?.source ?? ("points" as VoucherType["source"]),
    pointsCost: voucher?.pointsCost ? String(voucher.pointsCost) : "",
    validDays: String(voucher?.validDays ?? 30),
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit() {
    setError(null);
    let value: number;
    let minSpend = 0;
    try {
      value = f.kind === "percent" ? percentToBp(f.value) : toMinor(f.value, currency);
      if (f.minSpend.trim()) minSpend = toMinor(f.minSpend, currency);
    } catch {
      return setError(t("errValue"));
    }
    if (value <= 0) return setError(t("errValue"));
    const pointsCost = f.source === "points" ? Number(f.pointsCost) : null;
    if (f.source === "points" && (!pointsCost || pointsCost < 1)) return setError(t("errCost"));
    start(async () => {
      const r = await saveVoucher(outletId, voucher?.id ?? null, {
        name: f.name,
        kind: f.kind,
        value,
        minSpend,
        source: f.source,
        pointsCost,
        validDays: Math.max(1, Math.min(366, Number(f.validDays) || 30)),
      });
      if (r.ok) onClose();
      else setError(t("failed"));
    });
  }

  return (
    <Sheet
      title={voucher ? t("editVoucher") : t("addVoucher")}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-sec" onClick={onClose}>
            {tc("cancel")}
          </button>
          <div className="grow" />
          <button className="btn" disabled={pending || !f.name.trim() || !f.value.trim()} onClick={submit}>
            {tc("save")}
          </button>
        </>
      }
    >
      <label className="field">
        {t("vName")}
        <input className="inp" maxLength={60} placeholder={t("vNamePh")} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </label>
      <div className="field">
        {t("vType")}
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("vType")}>
          {(["amount", "percent"] as const).map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={f.kind === k}
              onClick={() => setF({ ...f, kind: k })}
              className={`min-h-11 rounded-[10px] border-2 text-sm font-bold ${f.kind === k ? "border-brand text-brand" : "border-line text-ink"}`}
            >
              {k === "amount" ? t("kindAmount", { symbol: CURRENCIES[currency].symbol }) : t("kindPercent")}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field">
          {f.kind === "percent" ? t("vPercent") : t("vAmount", { symbol: CURRENCIES[currency].symbol })}
          <input className="inp" inputMode="decimal" placeholder={f.kind === "percent" ? "10" : "5.00"} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />
        </label>
        <label className="field">
          {t("vMin")}
          <input className="inp" inputMode="decimal" placeholder="0.00" value={f.minSpend} onChange={(e) => setF({ ...f, minSpend: e.target.value })} />
        </label>
      </div>
      <div className="field">
        {t("vSource")}
        <select className="inp" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value as VoucherType["source"] })}>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {t(`source.${s}`)}
            </option>
          ))}
        </select>
        <span className="text-[13px] font-normal">{t(`sourceHint.${f.source}`)}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {f.source === "points" ? (
          <label className="field">
            {t("vCost")}
            <input className="inp" inputMode="numeric" placeholder="100" value={f.pointsCost} onChange={(e) => setF({ ...f, pointsCost: e.target.value.replace(/\D/g, "") })} />
          </label>
        ) : null}
        <label className="field">
          {t("vDays")}
          <input className="inp" inputMode="numeric" value={f.validDays} onChange={(e) => setF({ ...f, validDays: e.target.value.replace(/\D/g, "") })} />
        </label>
      </div>
      {error ? (
        <p role="alert" className="m-0 font-semibold text-bad">
          {error}
        </p>
      ) : null}
    </Sheet>
  );
}
