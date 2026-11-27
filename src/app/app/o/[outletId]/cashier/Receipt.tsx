"use client";
import { useFormatter, useTranslations } from "next-intl";
import { mediaUrl } from "@/modules/media/media";
import { toDecimalString, CURRENCIES, type CurrencyCode } from "@/modules/money";
import type { ReceiptInfo } from "@/modules/cashier/data";

export type ReceiptLine = { name: string; name_zh?: string; options: { choice: string }[]; unitPrice: number; qty: number };

export type ReceiptDoc = {
  kind: "receipt" | "prebill";
  receiptNo?: string;
  tableName: string;
  at: string;
  orderNos: string[];
  lines: ReceiptLine[];
  subtotal: number;
  serviceCharge: number;
  serviceBp: number;
  sst: number;
  sstBp: number;
  rounding: number;
  total: number;
  methodName?: string;
  cashReceived?: number | null;
  split?: boolean;
  voided?: boolean;
};

/** Print only the receipt (see globals.css), then restore the page. */
export function printReceipt() {
  const html = document.documentElement;
  html.classList.add("print-receipt");
  const done = () => {
    html.classList.remove("print-receipt");
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  setTimeout(() => window.print(), 50);
}

const pct = (bp: number) => `${bp / 100}%`;

function Row({ a, b, strong }: { a: React.ReactNode; b: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${strong ? "text-[15px] font-bold" : ""}`}>
      <span>{a}</span>
      <span className="tabular-nums">{b}</span>
    </div>
  );
}

export function Receipt({ doc, info, currency }: { doc: ReceiptDoc; info: ReceiptInfo; currency: CurrencyCode }) {
  const t = useTranslations("cashier.receipt");
  const f = useFormatter();
  const logo = mediaUrl(info.logoPath);
  const m = (n: number) => toDecimalString(n);
  const hr = <hr className="my-2 border-0 border-t border-dashed border-[#999]" />;
  return (
    <div className="receipt-print mx-auto w-full max-w-[300px] rounded bg-white p-[18px] font-mono text-[13px] leading-[1.45] text-[#111] shadow">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {logo ? <img src={logo} alt="" className="mx-auto mb-1.5 block max-h-[70px] max-w-[110px]" /> : null}
      <div className="text-center text-[15px] font-bold">{info.businessName}</div>
      {info.companyRegNo ? <div className="text-center">{info.companyRegNo}</div> : null}
      {info.sstRegNo ? <div className="text-center">{t("sstNo", { no: info.sstRegNo })}</div> : null}
      {info.address ? <div className="text-center whitespace-pre-line">{info.address}</div> : null}
      {info.phone ? <div className="text-center">{t("tel", { phone: info.phone })}</div> : null}
      {hr}
      <div className="text-center font-bold">
        {doc.kind === "prebill" ? t("prebill") : doc.split ? t("receiptSplit") : t("receipt")}
        {doc.voided ? ` · ${t("voided")}` : ""}
      </div>
      {doc.receiptNo ? <Row a={t("receiptNo")} b={doc.receiptNo} /> : null}
      <Row a={t("table")} b={doc.tableName} />
      <Row a={t("date")} b={f.dateTime(new Date(doc.at), { dateStyle: "medium", timeStyle: "short" })} />
      {doc.orderNos.length ? <Row a={t("orders")} b={doc.orderNos.join(", ")} /> : null}
      {hr}
      {doc.lines.map((l, i) => (
        <div key={i}>
          <Row a={`${l.qty} x ${l.name}`} b={m(l.unitPrice * l.qty)} />
          {l.options.length ? <div className="pl-[2ch] text-[#555]">{l.options.map((o) => o.choice).join(", ")}</div> : null}
        </div>
      ))}
      {hr}
      <Row a={t("subtotal")} b={m(doc.subtotal)} />
      {doc.serviceCharge ? <Row a={t("service", { pct: pct(doc.serviceBp) })} b={m(doc.serviceCharge)} /> : null}
      {doc.sst ? <Row a={t("sst", { pct: pct(doc.sstBp) })} b={m(doc.sst)} /> : null}
      {doc.rounding ? <Row a={t("rounding")} b={m(doc.rounding)} /> : null}
      <Row a={t("total", { symbol: CURRENCIES[currency].symbol })} b={m(doc.total)} strong />
      {doc.kind === "receipt" && doc.methodName ? <Row a={t("paidBy")} b={doc.methodName} /> : null}
      {doc.kind === "receipt" && doc.cashReceived ? (
        <>
          <Row a={t("cashReceived")} b={m(doc.cashReceived)} />
          <Row a={t("change")} b={m(doc.cashReceived - doc.total)} />
        </>
      ) : null}
      {hr}
      <div className="text-center">
        {info.footer || t("thanks")}
        {info.showPoweredBy ? <div className="text-[#777]">{t("poweredBy")}</div> : null}
      </div>
    </div>
  );
}
