"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useState, type CSSProperties } from "react";
import { mediaUrl } from "@/modules/media/media";
import { formatMoney } from "@/modules/money";
import { buyerFields, MY_STATES, type BuyerKey, type BuyerType, type FieldError } from "@/modules/einvoice";
import type { InvoiceReceipt } from "@/modules/einvoice/data";
import { requestInvoice } from "./actions";

/** The customer's tax invoice request: buyer type, the country's fields, send. */
export function InvoiceRequestForm({ receipt }: { receipt: InvoiceReceipt }) {
  const t = useTranslations("einvoice");
  const f = useFormatter();
  const c = receipt.outlet.country;
  const [type, setType] = useState<BuyerType>("individual");
  const [values, setValues] = useState<Record<string, string>>({ idType: c === "MY" ? "NRIC" : "", branch: "00000" });
  const [errors, setErrors] = useState<Partial<Record<BuyerKey, FieldError>>>({});
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"form" | "sent" | string>(receipt.voided ? "voided" : receipt.request ? (receipt.request.status === "issued" ? "issued" : "exists") : receipt.open ? "form" : "closed");
  const logo = mediaUrl(receipt.outlet.logoPath);
  const day = (iso: string) => f.dateTime(new Date(`${iso}T12:00:00Z`), { dateStyle: "long" });
  const fields = buyerFields(c, type);

  const label = (k: BuyerKey) => {
    if (k === "name") return t(type === "company" ? "f.nameCompany" : "f.nameIndividual");
    if (k === "tin" || k === "idNo") return t(`f.${k}_${c}` as "f.tin_MY");
    return t(`f.${k}` as "f.email");
  };

  async function send() {
    setBusy(true);
    const r = await requestInvoice(receipt.billId, { ...values, type });
    setBusy(false);
    if (r.ok) setState("sent");
    else if (r.error === "fields") setErrors(r.fields);
    else setState(r.error);
  }

  const message = (key: string) => (
    <section className="card flex flex-col gap-2 text-center" data-testid={`inv-${key}`}>
      <b className="text-xl">{t(`state.${key}` as "state.sent", { business: receipt.outlet.businessName, day: day(receipt.lastDay) })}</b>
      {key === "sent" ? <p className="m-0 text-sm text-muted">{t(`sentBody_${c}` as "sentBody_MY", { business: receipt.outlet.businessName })}</p> : null}
    </section>
  );

  return (
    <div data-theme={receipt.outlet.theme} style={{ "--brand": receipt.outlet.brandColor } as CSSProperties} className="min-h-full grow bg-bg text-ink">
      <main className="mx-auto flex min-h-screen max-w-[520px] flex-col gap-4 p-5">
        <div className="flex items-center gap-3 pt-2">
          <div className="grid size-12 flex-none place-items-center rounded-xl bg-[var(--brand)] bg-cover bg-center text-xl font-extrabold text-white" style={logo ? { backgroundImage: `url("${logo}")` } : undefined}>
            {logo ? "" : receipt.outlet.businessName.slice(0, 1)}
          </div>
          <div className="min-w-0">
            <b className="block truncate">{receipt.outlet.businessName}</b>
            <span className="text-sm text-muted">{receipt.outlet.outletName}</span>
          </div>
        </div>
        <section className="card flex flex-col gap-1">
          <h1 className="text-2xl font-extrabold">{t(`title_${c}` as "title_MY")}</h1>
          <div className="flex justify-between text-sm">
            <span className="text-muted">{t("receiptNo", { no: receipt.receiptNo })}</span>
            <b className="tabular-nums">{formatMoney(receipt.total, receipt.currency)}</b>
          </div>
          <span className="text-sm text-muted">{f.dateTime(new Date(receipt.paidAt), { dateStyle: "medium", timeStyle: "short" })}</span>
        </section>

        {state !== "form" ? (
          message(state)
        ) : (
          <section className="card flex flex-col gap-3" data-testid="inv-form">
            <p className="m-0 text-sm text-muted">{t("lead", { day: day(receipt.lastDay) })}</p>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-soft p-1" role="radiogroup" aria-label={t("typeLabel")}>
              {(["individual", "company"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={type === k}
                  onClick={() => {
                    setType(k);
                    setErrors({});
                    if (c === "MY") setValues((v) => ({ ...v, idType: k === "company" ? "BRN" : "NRIC" }));
                  }}
                  className={`min-h-11 rounded-[10px] font-bold ${type === k ? "bg-card shadow" : "text-muted"}`}
                  data-testid={`inv-type-${k}`}
                >
                  {t(`type.${k}`)}
                </button>
              ))}
            </div>
            {fields.map((fs) => {
              const err = errors[fs.key];
              const common = {
                id: `inv-${fs.key}`,
                className: `inp ${err ? "border-bad" : ""}`,
                value: values[fs.key] ?? "",
                "aria-invalid": !!err,
                "data-testid": `inv-${fs.key}`,
                onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [fs.key]: e.target.value })),
              };
              const hint =
                fs.key === "tin" && c === "MY" && type === "individual" ? t("hint.tinMY") : fs.key === "branch" ? t("hint.branch") : fs.key === "tin" && c === "TH" ? t("hint.tinTH") : null;
              return (
                <label key={fs.key} className="field" htmlFor={`inv-${fs.key}`}>
                  <span>
                    {label(fs.key)} {fs.required ? null : <span className="font-normal text-muted">{t("optional")}</span>}
                  </span>
                  {fs.kind === "select" ? (
                    <select {...common}>
                      {fs.key === "state" ? <option value="">{t("pick")}</option> : null}
                      {(fs.options ?? []).map((o) => (
                        <option key={o} value={o}>
                          {fs.key === "state" ? MY_STATES[o] : t(`idTypes.${o}` as "idTypes.NRIC")}
                        </option>
                      ))}
                    </select>
                  ) : fs.kind === "textarea" ? (
                    <textarea {...common} rows={3} maxLength={300} />
                  ) : (
                    <input
                      {...common}
                      type={fs.kind === "email" ? "email" : fs.kind === "tel" ? "tel" : "text"}
                      inputMode={fs.kind === "tel" || fs.key === "postcode" || fs.key === "branch" ? "numeric" : undefined}
                      autoComplete={fs.key === "email" ? "email" : fs.key === "phone" ? "tel" : fs.key === "postcode" ? "postal-code" : fs.key === "name" ? (type === "company" ? "organization" : "name") : "off"}
                    />
                  )}
                  {hint ? <span className="text-xs font-normal text-muted">{hint}</span> : null}
                  {err ? <span className="text-xs font-bold text-bad" role="alert">{t(`errors.${err}`)}</span> : null}
                </label>
              );
            })}
            <button className="btn min-h-12" disabled={busy} onClick={send} data-testid="inv-send">
              {busy ? t("sending") : t("send")}
            </button>
            <span className="text-center text-xs text-muted">{t("privacy", { business: receipt.outlet.businessName })}</span>
          </section>
        )}
      </main>
    </div>
  );
}
