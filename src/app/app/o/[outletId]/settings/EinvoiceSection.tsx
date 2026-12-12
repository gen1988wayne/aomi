"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { Switch } from "@/components/Sheet";
import {
  consolidatedDueDay,
  consolidatedRows,
  myBuyerTin,
  requestRows,
  type FieldError,
  type InvoiceCountry,
  type InvoiceRequestRow,
  type Seller,
} from "@/modules/einvoice";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import { toCsv, type ReportBill } from "@/modules/reports/reports";
import { getEinvoiceMonth, markInvoiceIssued, saveEinvoice } from "./einvoice-actions";

function download(name: string, csv: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const SELLER_FIELDS: Record<InvoiceCountry, (keyof Seller)[]> = { MY: ["tin", "msic", "activity"], TH: ["tin", "branch"], VN: ["tin"] };

/**
 * Backend Portal → e-Invoice: switch customer requests on (QR on receipts),
 * the café's own tax details, and each month's requests with downloads.
 */
export function EinvoiceSection({
  outletId,
  country,
  currency,
  timezone,
  initial,
  months,
}: {
  outletId: string;
  country: InvoiceCountry | null;
  currency: CurrencyCode;
  timezone: string;
  initial: { on: boolean; seller: Seller };
  months: string[];
}) {
  const t = useTranslations("settings.einvoice");
  const tc = useTranslations("common");
  const f = useFormatter();
  const [on, setOn] = useState(initial.on);
  const [seller, setSeller] = useState<Seller>(initial.seller);
  const [errors, setErrors] = useState<Partial<Record<keyof Seller, FieldError>>>({});
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const [month, setMonth] = useState(months[0]);
  const [loaded, setLoaded] = useState<{ month: string; data: { requests: InvoiceRequestRow[]; bills: ReportBill[] } | null } | null>(null);
  const loading = loaded?.month !== month;
  const data = loading ? null : (loaded?.data ?? null);
  const setData = (fn: (d: { requests: InvoiceRequestRow[]; bills: ReportBill[] } | null) => { requests: InvoiceRequestRow[]; bills: ReportBill[] } | null) =>
    setLoaded((l) => (l ? { ...l, data: fn(l.data) } : l));
  const [refs, setRefs] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!country) return;
    let live = true;
    getEinvoiceMonth(outletId, month).then((d) => {
      if (live) setLoaded({ month, data: d });
    });
    return () => {
      live = false;
    };
  }, [outletId, month, country]);

  if (!country) {
    return (
      <section className="card flex flex-col gap-2" data-testid="einvoice-none">
        <h2 className="text-lg font-bold">{t("noneTitle")}</h2>
        <p className="m-0 text-sm text-muted">{t(currency === "IDR" ? "noneIDR" : "noneOther")}</p>
      </section>
    );
  }

  const day = (iso: string) => f.dateTime(new Date(`${iso}T12:00:00Z`), { dateStyle: "medium" });
  const monthName = (m: string) => f.dateTime(new Date(`${m}-15T12:00:00Z`), { month: "long", year: "numeric" });
  const money = (v: number) => formatMoney(v, currency);
  const requested = new Set((data?.requests ?? []).map((r) => r.bill.receiptNo));
  const cons = country === "MY" && data ? consolidatedRows(data.bills, requested, timezone, currency) : null;

  function save() {
    setMsg(null);
    start(async () => {
      const r = await saveEinvoice(outletId, { on, seller });
      setErrors(r.ok ? {} : (r.fields ?? {}));
      setMsg(r.ok ? { text: t("saved") } : { text: t(`errors.${r.error}`), bad: true });
    });
  }

  async function setIssued(r: InvoiceRequestRow, issued: boolean) {
    const res = await markInvoiceIssued(outletId, { id: r.id, issued, ref: refs[r.id] ?? "" });
    if (res.ok) setData((d) => d && { ...d, requests: d.requests.map((x) => (x.id === r.id ? { ...x, status: issued ? "issued" : "new", issuedRef: issued ? (refs[r.id] ?? "") : "" } : x)) });
  }

  return (
    <div className="flex flex-col gap-3.5" data-testid="einvoice-section">
      <section className="card flex flex-col gap-3">
        <h2 className="text-lg font-bold">{t(`title_${country}`)}</h2>
        <p className="m-0 text-sm text-muted">{t(`hint_${country}`)}</p>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
          <span className="font-semibold">{t("on")}</span>
          <Switch on={on} label={t("on")} onChange={setOn} />
        </div>
        <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-sm">
          <li>{t("how1")}</li>
          <li>{t("how2")}</li>
          <li>{t(`how3_${country}`)}</li>
        </ol>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="text-lg font-bold">{t("sellerTitle")}</h2>
        <p className="m-0 text-sm text-muted">{t(`sellerHint_${country}`)}</p>
        {SELLER_FIELDS[country].map((k) => (
          <label key={k} className="field">
            {t(`seller.${k}_${country}` as "seller.tin_MY")}
            {k === "activity" ? (
              <textarea className={`inp min-h-16 ${errors[k] ? "border-bad" : ""}`} maxLength={300} value={seller[k]} onChange={(e) => setSeller({ ...seller, [k]: e.target.value })} data-testid={`seller-${k}`} />
            ) : (
              <input className={`inp ${errors[k] ? "border-bad" : ""}`} value={seller[k]} placeholder={t(`sellerPh.${k}_${country}` as "sellerPh.tin_MY")} onChange={(e) => setSeller({ ...seller, [k]: e.target.value })} data-testid={`seller-${k}`} />
            )}
            {errors[k] ? <span className="text-xs font-bold text-bad">{t(`fieldErrors.${errors[k]}`)}</span> : null}
          </label>
        ))}
      </section>
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}
      <button className="btn self-start" disabled={pending} onClick={save} data-testid="einvoice-save">
        {tc("save")}
      </button>

      <section className="card flex flex-col gap-3" data-testid="einvoice-requests">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t("requestsTitle")}</h2>
          <select className="inp w-auto" value={month} onChange={(e) => setMonth(e.target.value)} aria-label={t("month")}>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </select>
        </div>
        {loading || !data ? (
          <p className="m-0 text-sm text-muted">{tc("loading")}</p>
        ) : (
          <>
            {data.requests.length === 0 ? <p className="m-0 text-sm text-muted">{t("noRequests")}</p> : null}
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {data.requests.map((r) => (
                <li key={r.id} className="rounded-xl border border-line p-3" data-testid="einvoice-row">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <b className="block">{r.buyer.name}</b>
                      <span className="text-sm text-muted">
                        {t(`buyerType.${r.buyer.type}`)} · {country === "MY" ? myBuyerTin(r.buyer) : r.buyer.tin || r.buyer.idNo || "—"}
                      </span>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${r.status === "issued" ? "bg-ok/15 text-ok" : "bg-brand/15 text-brand"}`}>{t(`status.${r.status}`)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap justify-between gap-2 text-sm">
                    <span>
                      {t("receiptLine", { no: r.bill.receiptNo })} · {f.dateTime(new Date(r.bill.paidAt), { dateStyle: "medium" })}
                    </span>
                    <b className="tabular-nums">{money(r.bill.total)}</b>
                  </div>
                  <details className="mt-1 text-sm">
                    <summary className="cursor-pointer font-bold text-brand">{t("details")}</summary>
                    <dl className="m-0 mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-muted">
                      {(["idType", "idNo", "sstNo", "branch", "email", "phone", "address", "postcode", "city", "state"] as const)
                        .filter((k) => r.buyer[k])
                        .map((k) => (
                          <div key={k} className="contents">
                            <dt className="font-semibold">{t(`buyer.${k}`)}</dt>
                            <dd className="m-0 break-words whitespace-pre-line text-ink">{r.buyer[k]}</dd>
                          </div>
                        ))}
                    </dl>
                  </details>
                  {r.status === "issued" ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                      {r.issuedRef ? <span className="text-muted">{t("ref", { ref: r.issuedRef })}</span> : null}
                      <button className="text-sm font-bold text-muted underline" onClick={() => setIssued(r, false)}>
                        {t("undo")}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input className="inp min-h-9 w-56 py-1 text-sm" maxLength={100} placeholder={t(`refPh_${country}`)} value={refs[r.id] ?? ""} onChange={(e) => setRefs({ ...refs, [r.id]: e.target.value })} />
                      <button className="btn min-h-9 px-3 py-1 text-sm" onClick={() => setIssued(r, true)} data-testid="einvoice-issued">
                        ✓ {t("markIssued")}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn btn-sec"
                disabled={!data.requests.length}
                onClick={() => download(`einvoice-requests-${month}.csv`, toCsv(requestRows(country, data.requests, timezone, currency)))}
                data-testid="einvoice-dl-requests"
              >
                ⬇ {t("downloadRequests")}
              </button>
              {cons ? (
                <button className="btn btn-sec" disabled={!cons.count} onClick={() => download(`einvoice-consolidated-${month}.csv`, toCsv(cons.rows))} data-testid="einvoice-dl-consolidated">
                  ⬇ {t("downloadConsolidated")}
                </button>
              ) : null}
            </div>
            {cons ? (
              <div className="rounded-xl bg-soft p-3 text-sm" data-testid="einvoice-consolidated">
                <b className="block">{t("consTitle")}</b>
                <span>{t("consSummary", { n: cons.count, total: money(cons.total), tax: money(cons.tax) })}</span>
                <span className="block text-muted">{t("consDue", { day: day(consolidatedDueDay(month)) })}</span>
                {cons.tooLarge.length ? (
                  <span className="mt-1 block font-semibold text-bad">{t("tooLarge", { list: cons.tooLarge.map((b) => b.receiptNo).join(", ") })}</span>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
