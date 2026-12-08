"use client";
import QRCode from "qrcode";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { endTableQr, tableQrForPrint } from "@/app/app/o/[outletId]/tables/actions";
import { useLocalStore } from "@/lib/local-store";
import type { Line } from "@/modules/printing/layout";
import { renderReceipt } from "@/modules/printing/render";
import { usePrinter } from "@/modules/printing/usePrinter";
import { Sheet } from "./Sheet";

/** How long a printed QR works. hours 0 = the table's permanent QR. */
const DURATIONS = [
  { key: "h1", hours: 1, untilPaid: false },
  { key: "h2", hours: 2, untilPaid: false },
  { key: "h3", hours: 3, untilPaid: false },
  { key: "day", hours: 24, untilPaid: false },
  { key: "paid", hours: 12, untilPaid: true },
  { key: "perm", hours: 0, untilPaid: false },
] as const;
type DurationKey = (typeof DURATIONS)[number]["key"];

type Prefs = { duration: DurationKey; format: "slip" | "card"; wifiName: string; wifiPass: string };
const PREFS: Prefs = { duration: "h2", format: "slip", wifiName: "", wifiPass: "" };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * "Print QR" for one table: choose how long it works (1–3 hours, a day, until
 * the bill is paid, or the permanent QR), then print a slip on the receipt
 * printer or a card from the browser. Optional Wi-Fi details (kept on this device).
 */
export function PrintTableQr({
  outletId,
  table,
  tableName,
  businessName,
  logoUrl,
  activeUntil,
  onClose,
}: {
  outletId: string;
  table: { id: string; label: string };
  tableName: string;
  businessName: string;
  logoUrl: string | null;
  /** The table's current timed QR, if any (ISO time). */
  activeUntil?: string | null;
  onClose: () => void;
}) {
  const t = useTranslations("tableQr");
  const fmt = useFormatter();
  const printer = usePrinter();
  const [prefs, setPrefs] = useLocalStore<Prefs>("aomi:tableqr", PREFS);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const slipReady = printer.settings.mode !== "dialog";
  const format = slipReady ? prefs.format : "card";
  const d = DURATIONS.find((x) => x.key === prefs.duration) ?? DURATIONS[1];
  const time = (iso: string) => fmt.dateTime(new Date(iso), { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" });

  function validity(expiresAt: string | null): string | null {
    if (!expiresAt) return null;
    return d.untilPaid ? t("validPaid", { time: time(expiresAt) }) : t("validUntil", { time: time(expiresAt) });
  }

  async function printCard(link: string, expiresAt: string | null) {
    const svg = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
    const w = window.open("", "_blank", "width=480,height=720");
    if (!w) throw new Error("popup");
    const v = validity(expiresAt);
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(tableName)}</title><style>
      @page { margin: 10mm } body { font-family: system-ui, sans-serif; margin: 0; display: grid; place-items: center; }
      .card { width: 90mm; border: 1.5px solid #222; border-radius: 6mm; padding: 7mm; text-align: center; }
      img.logo { max-height: 18mm; max-width: 40mm; } h1 { font-size: 15pt; margin: 2mm 0 0 } h2 { font-size: 26pt; margin: 1mm 0 3mm }
      .qr svg { width: 62mm; height: auto } .scan { font-weight: 700; font-size: 10.5pt; margin-top: 2mm; white-space: nowrap } .small { font-size: 10pt; color: #333; margin-top: 2mm }
    </style></head><body><div class="card">
      ${logoUrl ? `<img class="logo" src="${esc(logoUrl)}" alt="">` : ""}
      <h1>${esc(businessName)}</h1><h2>${esc(tableName)}</h2>
      <div class="qr">${svg}</div>
      <div class="scan">${esc(t("scan"))}</div>
      ${v ? `<div class="small">${esc(v)}</div>` : ""}
      ${prefs.wifiName ? `<div class="small">Wi-Fi: <b>${esc(prefs.wifiName)}</b>${prefs.wifiPass ? ` · ${esc(t("password"))}: <b>${esc(prefs.wifiPass)}</b>` : ""}</div>` : ""}
    </div><script>window.onload=()=>{setTimeout(()=>{window.print();},300)}</script></body></html>`);
    w.document.close();
  }

  async function printSlip(link: string, expiresAt: string | null) {
    const v = validity(expiresAt);
    const lines: Line[] = [
      { kind: "logo" },
      { kind: "center", text: businessName, bold: true },
      { kind: "center", text: tableName, bold: true, big: true },
      { kind: "qr", text: link },
      { kind: "center", text: t("scan"), bold: true },
      ...(v ? [{ kind: "center", text: v } as Line] : []),
      ...(prefs.wifiName ? [{ kind: "rule" } as Line, { kind: "center", text: `Wi-Fi: ${prefs.wifiName}` } as Line, ...(prefs.wifiPass ? [{ kind: "center", text: `${t("password")}: ${prefs.wifiPass}` } as Line] : [])] : []),
    ];
    await printer.send({ image: await renderReceipt(lines, printer.settings.paper, logoUrl) });
  }

  function go() {
    start(async () => {
      setMsg(null);
      const r = await tableQrForPrint(outletId, table.id, d.hours, d.untilPaid);
      if (!r.ok) return setMsg({ text: t(`errors.${r.error}`), bad: true });
      try {
        if (format === "slip") await printSlip(r.link, r.expiresAt);
        else await printCard(r.link, r.expiresAt);
        setMsg({ text: r.expiresAt ? t("printedTimed", { time: time(r.expiresAt) }) : t("printedPerm") });
      } catch {
        setMsg({ text: t(format === "slip" ? "slipFailed" : "popupBlocked"), bad: true });
      }
    });
  }

  return (
    <Sheet
      title={t("title", { table: tableName })}
      onClose={onClose}
      footer={
        <>
          {activeUntil ? (
            <button
              className="btn btn-sec text-bad"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await endTableQr(outletId, table.id);
                  setMsg(r.ok ? { text: t("ended") } : { text: t("errors.saveFailed"), bad: true });
                })
              }
              data-testid="end-table-qr"
            >
              {t("endNow")}
            </button>
          ) : null}
          <div className="grow" />
          <button className="btn btn-sec" onClick={onClose}>
            {t("close")}
          </button>
          <button className="btn" disabled={pending} onClick={go} data-testid="print-table-qr">
            🖨 {t("print")}
          </button>
        </>
      }
    >
      {activeUntil ? (
        <p className="m-0 rounded-xl bg-soft p-3 text-sm" data-testid="active-qr">
          ⏱ {t("activeNow", { time: time(activeUntil) })}
        </p>
      ) : null}
      <div className="field">
        {t("howLong")}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t("howLong")}>
          {DURATIONS.map((x) => (
            <button
              key={x.key}
              type="button"
              role="radio"
              aria-checked={prefs.duration === x.key}
              onClick={() => setPrefs({ ...prefs, duration: x.key })}
              className={`rounded-xl border-2 p-2.5 text-left text-sm font-bold ${prefs.duration === x.key ? "border-brand bg-[color-mix(in_srgb,var(--brand)_8%,transparent)]" : "border-line"}`}
              data-testid={`qr-${x.key}`}
            >
              {t(`d.${x.key}`)}
              <span className="block text-xs font-normal text-muted">{t(`dh.${x.key}`)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        {t("format")}
        <div className="flex flex-wrap gap-2">
          {(["slip", "card"] as const).map((f) => (
            <button
              key={f}
              type="button"
              disabled={f === "slip" && !slipReady}
              onClick={() => setPrefs({ ...prefs, format: f })}
              aria-pressed={format === f}
              className={`rounded-xl border-2 px-3 py-2 text-sm font-bold disabled:opacity-40 ${format === f ? "border-brand" : "border-line"}`}
              data-testid={`fmt-${f}`}
            >
              {f === "slip" ? "🧾 " : "🪧 "}
              {t(`f.${f}`)}
            </button>
          ))}
        </div>
        {!slipReady ? <span className="text-xs font-normal">{t("noPrinter")}</span> : null}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer font-bold">📶 {t("wifi")}</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input className="inp" placeholder={t("wifiName")} value={prefs.wifiName} maxLength={40} onChange={(e) => setPrefs({ ...prefs, wifiName: e.target.value })} />
          <input className="inp" placeholder={t("wifiPass")} value={prefs.wifiPass} maxLength={40} onChange={(e) => setPrefs({ ...prefs, wifiPass: e.target.value })} />
        </div>
        <span className="text-xs text-muted">{t("wifiHint")}</span>
      </details>
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`} data-testid="qr-msg">
          {msg.text}
        </p>
      ) : null}
    </Sheet>
  );
}
