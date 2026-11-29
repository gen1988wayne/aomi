"use client";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore, useTransition, type ReactNode } from "react";

const noSubscribe = () => () => {};
import { Switch } from "@/components/Sheet";
import { createClient } from "@/lib/supabase/client";
import type { PaymentMethod, ReceiptInfo } from "@/modules/cashier/data";
import { MEDIA_BUCKET, mediaUrl, newMediaPath } from "@/modules/media/media";
import { resizeImage } from "@/modules/media/resize";
import { calcTotals, formatMoney, percentToBp, type CurrencyCode } from "@/modules/money";
import { usePrinter } from "@/modules/printing/usePrinter";
import { useCashierText } from "../cashier/Cashier";
import { ReceiptSheet } from "../cashier/CashierSheets";
import type { ReceiptDoc } from "../cashier/Receipt";
import { saveBranding, saveBusiness, saveFeatures, savePaymentMethods, saveTaxes, saveTheme, setMyPin, type SettingsResult } from "./actions";
import { FEATURE_GROUPS, type FeatureId, type Features } from "@/modules/features/features";

function useSaver() {
  const t = useTranslations("settings");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const run = (p: () => Promise<SettingsResult>) =>
    start(async () => {
      const r = await p();
      setMsg(r.ok ? { text: t("saved") } : { text: t(`errors.${r.error}`), bad: true });
    });
  const status = msg ? (
    <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
      {msg.text}
    </p>
  ) : null;
  return { pending, run, status, clear: () => setMsg(null) };
}

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card flex flex-col gap-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {hint ? <p className="m-0 text-sm text-muted">{hint}</p> : null}
      {children}
    </section>
  );
}

// ------------------------------------------------------------------ business
type BusinessInput = { businessName: string; outletName: string; companyRegNo: string; sstRegNo: string; address: string; phone: string; receiptFooter: string };

export function BusinessForm({ outletId, initial }: { outletId: string; initial: BusinessInput }) {
  const t = useTranslations("settings.business");
  const tc = useTranslations("common");
  const [f, setF] = useState(initial);
  const s = useSaver();
  const field = (k: keyof BusinessInput, label: string, max: number, extra?: { textarea?: boolean; hint?: string }) => (
    <label className="field">
      {label}
      {extra?.textarea ? (
        <textarea className="inp min-h-[76px]" value={f[k]} maxLength={max} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      ) : (
        <input className="inp" value={f[k]} maxLength={max} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      )}
      {extra?.hint ? <span className="text-xs font-normal">{extra.hint}</span> : null}
    </label>
  );
  return (
    <Card title={t("title")} hint={t("hint")}>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("businessName", t("businessName"), 80)}
        {field("outletName", t("outletName"), 80)}
        {field("companyRegNo", t("companyRegNo"), 40, { hint: t("companyRegNoHint") })}
        {field("sstRegNo", t("sstRegNo"), 40)}
      </div>
      {field("address", t("address"), 300, { textarea: true })}
      <div className="grid gap-3 sm:grid-cols-2">
        {field("phone", t("phone"), 30)}
        {field("receiptFooter", t("receiptFooter"), 200, { hint: t("receiptFooterHint") })}
      </div>
      {s.status}
      <button className="btn self-start" disabled={s.pending || !f.businessName.trim() || !f.outletName.trim()} onClick={() => s.run(() => saveBusiness(outletId, f))}>
        {tc("save")}
      </button>
    </Card>
  );
}

// --------------------------------------------------------------------- taxes
export function TaxesForm({ outletId, initial, currency }: { outletId: string; initial: { sst: string; service: string; cashRounding: boolean }; currency: string }) {
  const t = useTranslations("settings.taxes");
  const tc = useTranslations("common");
  const [f, setF] = useState(initial);
  const s = useSaver();
  const cur: CurrencyCode = currency === "USD" ? "USD" : "MYR";
  let preview: { card: ReturnType<typeof calcTotals>; cash: ReturnType<typeof calcTotals> } | null = null;
  try {
    const tax = { sstBp: percentToBp(f.sst || "0"), serviceChargeBp: percentToBp(f.service || "0"), cashRounding: f.cashRounding };
    preview = { card: calcTotals(2340, tax, cur, false), cash: calcTotals(2340, tax, cur, true) };
  } catch {
    preview = null;
  }
  const example: ReactNode = preview ? (
    <div className="rounded-xl bg-soft p-3 text-sm">
      <b>{t("example", { amount: formatMoney(2340, cur) })}</b>
      <div>
        {t("exampleLine", {
          service: formatMoney(preview.card.serviceCharge, cur),
          sst: formatMoney(preview.card.sst, cur),
          card: formatMoney(preview.card.total, cur),
          cash: formatMoney(preview.cash.total, cur),
        })}
      </div>
    </div>
  ) : (
    <p className="m-0 text-sm font-semibold text-bad">{t("percentHint")}</p>
  );
  return (
    <Card title={t("title")} hint={t("hint")}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field">
          {t("sst")}
          <input className="inp" inputMode="decimal" value={f.sst} onChange={(e) => setF({ ...f, sst: e.target.value })} />
        </label>
        <label className="field">
          {t("service")}
          <input className="inp" inputMode="decimal" value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })} />
        </label>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
        <div>
          <b>{t("rounding")}</b>
          <div className="text-sm text-muted">{t("roundingHint")}</div>
        </div>
        <Switch on={f.cashRounding} label={t("rounding")} onChange={(v) => setF({ ...f, cashRounding: v })} />
      </div>
      {example}
      {s.status}
      <button className="btn self-start" disabled={s.pending} onClick={() => s.run(() => saveTaxes(outletId, f))}>
        {tc("save")}
      </button>
    </Card>
  );
}

// ------------------------------------------------------------------ payments
export function PaymentsForm({ outletId, initial }: { outletId: string; initial: PaymentMethod[] }) {
  const t = useTranslations("settings.payments");
  const tc = useTranslations("common");
  const [list, setList] = useState(initial);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const s = useSaver();
  const text = useCashierText(list);
  const move = (i: number, d: number) =>
    setList((l) => {
      const n = [...l];
      const j = i + d;
      if (j < 0 || j >= n.length) return l;
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  function add() {
    const v = name.trim().slice(0, 30);
    if (!v) return;
    if (list.some((m) => text.methodName(m.id, m.name).toLowerCase() === v.toLowerCase())) return setErr(t("exists"));
    const id = `c-${v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "method"}-${Math.random().toString(36).slice(2, 6)}`;
    setList((l) => [...l, { id, on: true, custom: true, name: v }]);
    setName("");
    setErr(null);
  }
  return (
    <Card title={t("title")} hint={t("hint")}>
      {list.map((m, i) => (
        <div key={m.id} className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
          <div className="flex items-center gap-2">
            <b>{text.methodName(m.id, m.name)}</b>
            {m.custom ? <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-bold text-muted">{t("added")}</span> : null}
          </div>
          <div className="flex items-center gap-1.5">
            <button className="size-9 rounded-full bg-soft font-bold" aria-label={t("moveUp")} onClick={() => move(i, -1)}>
              ↑
            </button>
            <button className="size-9 rounded-full bg-soft font-bold" aria-label={t("moveDown")} onClick={() => move(i, 1)}>
              ↓
            </button>
            {m.custom ? (
              <button className="px-2 text-sm font-bold text-bad" onClick={() => setList((l) => l.filter((x) => x.id !== m.id))}>
                {t("delete")}
              </button>
            ) : null}
            <Switch on={m.on} label={text.methodName(m.id, m.name)} onChange={(v) => setList((l) => l.map((x) => (x.id === m.id ? { ...x, on: v } : x)))} />
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2.5 border-t border-line pt-3">
        <input
          className="inp min-w-48 flex-1"
          value={name}
          maxLength={30}
          placeholder={t("newPh")}
          aria-label={t("newLabel")}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <button className="btn btn-sec" onClick={add} disabled={!name.trim()}>
          + {t("add")}
        </button>
      </div>
      {err ? <p role="alert" className="m-0 text-sm font-semibold text-bad">{err}</p> : null}
      {s.status}
      <button className="btn self-start" disabled={s.pending} onClick={() => s.run(() => savePaymentMethods(outletId, list))}>
        {tc("save")}
      </button>
    </Card>
  );
}

// ----------------------------------------------------------------- manager PIN
export function PinForm({ outletId, hasPin }: { outletId: string; hasPin: boolean }) {
  const t = useTranslations("settings.pin");
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const valid = /^[0-9]{4,6}$/.test(pin);
  const digits = (v: string) => v.replace(/[^0-9]/g, "").slice(0, 6);
  return (
    <Card title={t("title")} hint={t("hint")}>
      <p className="m-0 rounded-xl bg-soft p-3 text-sm">{hasPin ? t("isSet") : t("notSet")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field">
          {t("newPin")}
          <input className="inp text-center text-xl tracking-[0.4em]" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(digits(e.target.value))} />
        </label>
        <label className="field">
          {t("again")}
          <input className="inp text-center text-xl tracking-[0.4em]" type="password" inputMode="numeric" autoComplete="new-password" value={again} onChange={(e) => setAgain(digits(e.target.value))} />
        </label>
      </div>
      {pin && !valid ? <p className="m-0 text-sm text-muted">{t("format")}</p> : null}
      {again && pin !== again ? <p className="m-0 text-sm font-semibold text-bad">{t("mismatch")}</p> : null}
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}
      <button
        className="btn self-start"
        disabled={pending || !valid || pin !== again}
        onClick={() =>
          start(async () => {
            const r = await setMyPin(outletId, pin);
            setPin("");
            setAgain("");
            setMsg(r.ok ? { text: t("saved") } : { text: t(r.error === "pinFormat" ? "format" : "failed"), bad: true });
          })
        }
      >
        {hasPin ? t("change") : t("set")}
      </button>
    </Card>
  );
}

// ------------------------------------------------------------------ branding
const COLORS = ["#e2582b", "#c2362b", "#1f6feb", "#0f766e", "#7c3aed", "#b45309", "#be185d", "#1f1a17"];
type Branding = { brandColor: string; logoPath: string | null; coverPath: string | null; voucherPaths: string[] };

export function BrandingForm({ outletId, businessId, businessName, initial }: { outletId: string; businessId: string; businessName: string; initial: Branding }) {
  const t = useTranslations("settings.branding");
  const tc = useTranslations("common");
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const s = useSaver();

  async function upload(kind: "logo" | "cover" | "voucher", file: File | undefined) {
    if (!file) return;
    setErr(null);
    setBusy(kind);
    try {
      const img = await resizeImage(file, kind === "logo" ? 400 : 1200, 0.82);
      const path = newMediaPath(businessId, outletId, kind, img.ext);
      const { error } = await createClient().storage.from(MEDIA_BUCKET).upload(path, img.blob, { contentType: img.type });
      if (error) throw new Error("upload");
      setF((x) => (kind === "logo" ? { ...x, logoPath: path } : kind === "cover" ? { ...x, coverPath: path } : { ...x, voucherPaths: [...x.voucherPaths, path].slice(0, 5) }));
    } catch (e) {
      setErr(t((e as Error).message === "upload" ? "uploadFailed" : "readFailed"));
    } finally {
      setBusy(null);
    }
  }

  const logo = mediaUrl(f.logoPath);
  const cover = mediaUrl(f.coverPath);
  const pick = (kind: "logo" | "cover" | "voucher", label: string) => (
    <label className="btn btn-sec cursor-pointer">
      {busy === kind ? t("uploading") : label}
      <input type="file" accept="image/*" hidden disabled={!!busy} onChange={(e) => upload(kind, e.target.files?.[0])} />
    </label>
  );

  return (
    <div className="flex flex-col gap-3.5">
      <Card title={t("logo")} hint={t("logoHint")}>
        <div className="flex flex-wrap items-center gap-3">
          <div
            className="grid size-[72px] place-items-center rounded-[18px] border border-line bg-card bg-contain bg-center bg-no-repeat text-[28px] font-extrabold text-brand"
            style={logo ? { backgroundImage: `url("${logo}")`, color: f.brandColor } : { color: f.brandColor }}
          >
            {logo ? "" : businessName.slice(0, 1)}
          </div>
          {pick("logo", t("uploadLogo"))}
          {f.logoPath ? (
            <button className="text-sm font-bold text-muted" onClick={() => setF({ ...f, logoPath: null })}>
              {t("remove")}
            </button>
          ) : null}
        </div>
      </Card>
      <Card title={t("cover")} hint={t("coverHint")}>
        <div
          className="h-[110px] rounded-xl bg-cover bg-center"
          style={{ backgroundImage: cover ? `url("${cover}")` : `linear-gradient(135deg, ${f.brandColor}, color-mix(in srgb, ${f.brandColor} 55%, #000))` }}
        />
        <div className="flex flex-wrap items-center gap-3">
          {pick("cover", t("uploadCover"))}
          {f.coverPath ? (
            <button className="text-sm font-bold text-muted" onClick={() => setF({ ...f, coverPath: null })}>
              {t("remove")}
            </button>
          ) : null}
        </div>
      </Card>
      <Card title={t("color")}>
        <div className="flex flex-wrap items-center gap-2">
          {COLORS.map((c) => (
            <button
              key={c}
              aria-label={t("colorNamed", { color: c })}
              aria-pressed={f.brandColor.toLowerCase() === c}
              onClick={() => setF({ ...f, brandColor: c })}
              className={`size-10 rounded-full border-[3px] border-card ${f.brandColor.toLowerCase() === c ? "shadow-[0_0_0_3px_var(--ink)]" : "shadow-[0_0_0_1px_var(--line)]"}`}
              style={{ background: c }}
            />
          ))}
          <label className="flex items-center gap-2 text-sm font-bold">
            {t("custom")}
            <input type="color" value={f.brandColor} onChange={(e) => setF({ ...f, brandColor: e.target.value })} className="h-10 w-11 border-0 bg-transparent" />
          </label>
        </div>
      </Card>
      <Card title={t("vouchers")} hint={t("vouchersHint")}>
        <div className="flex flex-wrap items-center gap-3">
          {f.voucherPaths.map((v, i) => (
            <div key={v} className="relative">
              <div className="h-20 w-32 rounded-[10px] bg-soft bg-cover bg-center" role="img" aria-label={t("voucherN", { n: i + 1 })} style={{ backgroundImage: `url("${mediaUrl(v)}")` }} />
              <button
                className="absolute -top-2 -right-2 size-7 rounded-full bg-soft text-base font-bold"
                aria-label={t("removeVoucher", { n: i + 1 })}
                onClick={() => setF({ ...f, voucherPaths: f.voucherPaths.filter((x) => x !== v) })}
              >
                ×
              </button>
            </div>
          ))}
          {f.voucherPaths.length < 5 ? pick("voucher", `+ ${t("addVoucher")}`) : null}
        </div>
      </Card>
      {err ? <p role="alert" className="m-0 font-semibold text-bad">{err}</p> : null}
      {s.status}
      <button className="btn self-start" disabled={s.pending || !!busy} onClick={() => s.run(() => saveBranding(outletId, f))}>
        {tc("save")}
      </button>
    </div>
  );
}

// ------------------------------------------------------------------- display
export function DisplayForm({ outletId, initial }: { outletId: string; initial: "light" | "dark" }) {
  const t = useTranslations("settings.display");
  const [theme, setTheme] = useState(initial);
  const s = useSaver();
  return (
    <Card title={t("title")} hint={t("hint")}>
      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t("title")}>
        {([
          ["light", "#ffffff", "#1f1a17"],
          ["dark", "#141211", "#f3eee9"],
        ] as const).map(([k, bg, ink]) => (
          <button
            key={k}
            role="radio"
            aria-checked={theme === k}
            disabled={s.pending}
            onClick={() => {
              setTheme(k);
              s.run(() => saveTheme(outletId, k));
            }}
            className={`flex flex-col gap-2.5 rounded-[14px] border-2 bg-card p-4 text-left ${theme === k ? "border-brand" : "border-line"}`}
          >
            <span className="block h-[90px] rounded-[10px] border border-line p-2.5" style={{ background: bg }}>
              <span className="block h-2.5 w-3/5 rounded-[5px] opacity-85" style={{ background: ink }} />
              <span className="mt-2 block h-2 w-2/5 rounded opacity-40" style={{ background: ink }} />
              <span className="mt-3.5 block h-[22px] w-1/2 rounded-[7px] bg-brand" />
            </span>
            <span>
              <b className="block">{t(k)}</b>
              <span className="text-[13px] text-muted">{t(`${k}Hint`)}</span>
            </span>
          </button>
        ))}
      </div>
      {s.status}
    </Card>
  );
}

// ------------------------------------------------------------------ features
export function FeaturesForm({ outletId, initial }: { outletId: string; initial: Features }) {
  const t = useTranslations("settings.features");
  const [f, setF] = useState(initial);
  const s = useSaver();
  function toggle(id: FeatureId, on: boolean) {
    const next = { ...f, [id]: on };
    setF(next);
    s.run(() => saveFeatures(outletId, next));
  }
  return (
    <Card title={t("title")} hint={t("hint")}>
      {(["customer", "cashier"] as const).map((g) => (
        <div key={g} className="flex flex-col gap-1">
          <h3 className="mt-1 text-sm font-bold tracking-wide text-muted uppercase">{t(`group.${g}`)}</h3>
          {FEATURE_GROUPS[g].map((id) => (
            <div key={id} className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-b-0">
              <div>
                <b className="block">{t(`${id}.name`)}</b>
                <span className="text-[13px] text-muted">{t(`${id}.hint`)}</span>
              </div>
              <Switch on={f[id]} label={t(`${id}.name`)} disabled={s.pending} onChange={(v) => toggle(id, v)} />
            </div>
          ))}
        </div>
      ))}
      {s.status}
    </Card>
  );
}

// ------------------------------------------------------------------- printer
export function PrinterView({ currency, info }: { currency: CurrencyCode; info: ReceiptInfo }) {
  const t = useTranslations("settings.printer");
  const tp = useTranslations("cashier");
  const printer = usePrinter();
  const [doc, setDoc] = useState<ReceiptDoc | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const text = useCashierText([]);
  // Browser-only check (false during server render) to avoid a hydration mismatch.
  const supported = useSyncExternalStore(noSubscribe, printer.usbSupported, () => false);
  const usb = printer.settings.mode === "usb" && printer.settings.device;

  function test() {
    const tot = calcTotals(2630, { sstBp: 600, serviceChargeBp: 1000, cashRounding: true }, currency, true);
    setDoc({
      kind: "receipt",
      receiptNo: "TEST-001",
      tableName: text.tableName("1"),
      at: new Date().toISOString(),
      orderNos: ["Q001"],
      lines: [
        { name: "Latte 拿铁", options: [{ choice: "Large" }], unitPrice: 990, qty: 2 },
        { name: "Roti bakar kaya", options: [], unitPrice: 650, qty: 1 },
      ],
      subtotal: tot.subtotal,
      serviceCharge: tot.serviceCharge,
      serviceBp: 1000,
      sst: tot.sst,
      sstBp: 600,
      rounding: tot.rounding,
      total: tot.total,
      methodName: text.methodName("cash"),
      cashReceived: 5000,
    });
  }

  async function connect(showAll: boolean) {
    setMsg(null);
    try {
      await printer.connect(showAll);
      setMsg({ text: t("connected") });
    } catch (e) {
      if ((e as Error).name !== "NotFoundError") setMsg({ text: t("connectFailed"), bad: true });
    }
  }

  async function drawer() {
    setBusy(true);
    const ok = await printer.openDrawer(true);
    setBusy(false);
    setMsg(ok ? { text: t("drawerOpened") } : { text: tp(`printerProblem.${printer.usbProblem()}`), bad: true });
  }

  return (
    <div className="flex flex-col gap-3.5">
      <Card title={t("title")} hint={t("deviceHint")}>
        {usb ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-soft p-3">
            <span>
              <b>{printer.settings.device!.name}</b> · {t("usbConnected")}
            </span>
            <button className="text-sm font-bold text-bad" onClick={() => printer.forget()}>
              {t("forget")}
            </button>
          </div>
        ) : (
          <p className="m-0 rounded-xl bg-soft p-3 text-sm">{t("usingDialog")}</p>
        )}
        {supported ? (
          <div className="flex flex-wrap gap-2.5">
            <button className="btn" onClick={() => connect(false)}>
              {usb ? t("changeUsb") : t("connectUsb")}
            </button>
            <button className="btn btn-sec" onClick={() => connect(true)}>
              {t("showAll")}
            </button>
          </div>
        ) : (
          <p className="m-0 text-sm font-semibold text-warn">{t("noUsb")}</p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="field">
            {t("paper")}
            <select className="inp" value={printer.settings.paper} onChange={(e) => printer.setSettings((x) => ({ ...x, paper: Number(e.target.value) === 58 ? 58 : 80 }))}>
              <option value={80}>80 mm</option>
              <option value={58}>58 mm</option>
            </select>
          </label>
          <div className="flex items-center justify-between gap-3 self-end">
            <span className="text-sm font-semibold">{t("drawerOnCash")}</span>
            <Switch on={printer.settings.drawerOnCash} label={t("drawerOnCash")} onChange={(v) => printer.setSettings((x) => ({ ...x, drawerOnCash: v }))} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button className="btn btn-sec" onClick={test}>
            {t("testPrint")}
          </button>
          <button className="btn btn-sec" disabled={!usb || busy} onClick={drawer}>
            {t("testDrawer")}
          </button>
        </div>
        {msg ? (
          <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
            {msg.text}
          </p>
        ) : null}
      </Card>
      <Card title={t("setupTitle")}>
        <ol className="m-0 flex flex-col gap-1 pl-5">
          <li>{t("step1")}</li>
          <li>{t("step2")}</li>
          <li>{t("step3")}</li>
          <li>{t("step4")}</li>
        </ol>
        <p className="m-0 text-sm text-muted">{t("lanNote")}</p>
      </Card>
      {doc ? <ReceiptSheet doc={doc} info={info} currency={currency} autoPrint onClose={() => setDoc(null)} /> : null}
    </div>
  );
}
