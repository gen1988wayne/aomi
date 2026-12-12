"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useFormatter, useTranslations } from "next-intl";
import { mediaUrl } from "@/modules/media/media";
import type { CurrencyCode } from "@/modules/money";
import type { ReceiptInfo } from "@/modules/cashier/data";
import { receiptLines, type Line, type ReceiptDocLike, type ReceiptLabels } from "@/modules/printing/layout";

export type ReceiptLine = { name: string; name_zh?: string; options: { choice: string }[]; unitPrice: number; qty: number };
export type ReceiptDoc = ReceiptDocLike & { lines: ReceiptLine[] };

/** Translated receipt labels for the current language. */
export function useReceiptLabels(): ReceiptLabels {
  const t = useTranslations("cashier.receipt");
  return {
    receipt: t("receipt"),
    receiptSplit: t("receiptSplit"),
    prebill: t("prebill"),
    voided: t("voided"),
    offline: t("offline"),
    offlineNote: t("offlineNote"),
    receiptNo: t("receiptNo"),
    table: t("table"),
    date: t("date"),
    orders: t("orders"),
    subtotal: t("subtotal"),
    service: (pct) => t("service", { pct }),
    sst: (pct, tax) => t("sst", { pct, tax }),
    rounding: t("rounding"),
    total: (symbol) => t("total", { symbol }),
    paidBy: t("paidBy"),
    cashReceived: t("cashReceived"),
    change: t("change"),
    thanks: t("thanks"),
    poweredBy: t("poweredBy"),
    sstNo: (no, tax) => t("sstNo", { no, tax }),
    tel: (phone) => t("tel", { phone }),
    billSubtotal: t("billSubtotal"),
    shareOf: (no, count) => t("shareOf", { no, count }),
    voucher: (name) => t("voucher", { name }),
    pointsEarned: t("pointsEarned"),
    invoiceHint: (country) => t(`invoiceHint.${country}`),
  };
}

export function useReceiptDate() {
  const f = useFormatter();
  return (iso: string) => f.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });
}

/** Browser print fallback: only the receipt prints (see globals.css). */
export function printWithDialog() {
  const html = document.documentElement;
  html.classList.add("print-receipt");
  const done = () => {
    html.classList.remove("print-receipt");
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  setTimeout(() => window.print(), 50);
}

export function Receipt({ doc, info, currency }: { doc: ReceiptDoc; info: ReceiptInfo; currency: CurrencyCode }) {
  const labels = useReceiptLabels();
  const date = useReceiptDate();
  return <Paper lines={receiptLines(doc, info, currency, labels, date(doc.at))} logoUrl={mediaUrl(info.logoPath)} />;
}

/** Any printout (receipt, bill, shift report) drawn as 80 mm paper on screen; prints via the dialog fallback. */
export function Paper({ lines, logoUrl }: { lines: Line[]; logoUrl?: string | null }) {
  return (
    <div className="receipt-print mx-auto w-full max-w-[300px] rounded bg-white p-[18px] font-mono text-[13px] leading-[1.45] text-[#111] shadow">
      {lines.map((l, i) => {
        switch (l.kind) {
          case "logo":
            // eslint-disable-next-line @next/next/no-img-element
            return logoUrl ? <img key={i} src={logoUrl} alt="" className="mx-auto mb-1.5 block max-h-[70px] max-w-[110px]" /> : null;
          case "rule":
            return <hr key={i} className="my-2 border-0 border-t border-dashed border-[#999]" />;
          case "qr":
            return <QrImage key={i} text={l.text} size={l.size} />;
          case "center":
            return (
              <div key={i} className={`text-center whitespace-pre-line ${l.bold ? "font-bold" : ""} ${l.big ? "text-[15px]" : ""} ${l.muted ? "text-[#777]" : ""}`}>
                {l.text}
              </div>
            );
          case "note":
            return (
              <div key={i} className="pl-[2ch] text-[#555]">
                {l.text}
              </div>
            );
          case "pair":
            return (
              <div key={i} className={`flex justify-between gap-2 ${l.bold ? "font-bold" : ""} ${l.big ? "text-[15px]" : ""}`}>
                <span>{l.left}</span>
                <span className="tabular-nums">{l.right}</span>
              </div>
            );
        }
      })}
    </div>
  );
}

/** A QR code on the on-screen paper (same content the printer draws). */
function QrImage({ text, size }: { text: string; size?: number }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let live = true;
    QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).then((s) => live && setSvg(s));
    return () => {
      live = false;
    };
  }, [text]);
  return <div className="mx-auto my-1.5" style={{ width: `${Math.round((size ?? 0.6) * 100)}%` }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
