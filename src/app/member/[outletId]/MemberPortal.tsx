"use client";
import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition, type CSSProperties } from "react";
import { setLocale } from "@/app/actions";
import { Sheet } from "@/components/Sheet";
import { LOCALE_LABELS, type Locale } from "@/modules/i18n/config";
import { mediaUrl } from "@/modules/media/media";
import type { MemberAccount, MemberOutlet, VoucherInfo } from "@/modules/members/data";
import { formatPhone } from "@/modules/members/phone";
import { formatMoney } from "@/modules/money";
import { joinMember, loginMember, logoutMember, redeemPoints, type MemberResult } from "./actions";

/** "10% off" / "RM 5.00 off" and the minimum spend, in the customer's language. */
export function useVoucherText(currency: MemberOutlet["currency"]) {
  const t = useTranslations("member");
  return {
    label: (v: VoucherInfo) => (v.kind === "percent" ? t("percentOff", { pct: v.value / 100 }) : t("amountOff", { amount: formatMoney(v.value, currency) })),
    min: (v: VoucherInfo) => (v.minSpend ? t("minSpend", { amount: formatMoney(v.minSpend, currency) }) : ""),
  };
}

export function MemberPortal({
  outlet,
  account,
  codes,
  backHref,
  pickupHref = null,
}: {
  outlet: MemberOutlet;
  account: MemberAccount | null;
  codes: { member: string; vouchers: Record<string, string> } | null;
  backHref: string | null;
  pickupHref?: string | null;
}) {
  const t = useTranslations("member");
  const locale = useLocale() as Locale;
  const [, start] = useTransition();
  const logo = mediaUrl(outlet.logoPath);
  return (
    <div data-theme={outlet.theme} style={{ "--brand": outlet.brandColor } as CSSProperties} className="min-h-full grow bg-bg text-ink">
      <div className="mx-auto flex min-h-screen max-w-[520px] flex-col gap-4 p-[18px]">
        <div className="flex items-center gap-3">
          <div
            className="grid size-12 flex-none place-items-center rounded-[14px] border border-line bg-card bg-contain bg-center bg-no-repeat text-xl font-extrabold text-brand"
            style={logo ? { backgroundImage: `url("${logo}")` } : undefined}
          >
            {logo ? "" : outlet.businessName.slice(0, 1)}
          </div>
          <div className="grow">
            <div className="font-bold">{outlet.businessName}</div>
            <div className="text-sm text-muted">{t("title")}</div>
          </div>
          {outlet.languages.locales.length > 1 ? (
            <div className="flex gap-1 rounded-xl bg-soft p-1">
              {outlet.languages.locales.map((l) => (
                <button
                  key={l}
                  aria-pressed={l === locale}
                  className={`min-h-8 rounded-[9px] px-2 text-xs font-bold ${l === locale ? "bg-card shadow" : "text-muted"}`}
                  onClick={() => {
                    const fd = new FormData();
                    fd.set("locale", l);
                    start(() => setLocale(fd));
                  }}
                >
                  {LOCALE_LABELS[l]}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {backHref ? (
          <Link href={backHref} className="text-sm font-bold text-brand">
            ← {t("backToMenu")}
          </Link>
        ) : null}
        {pickupHref && account ? (
          <Link href={pickupHref} className="btn min-h-12 w-full" data-testid="pickup-link">
            🛍 {t("orderPickup")}
          </Link>
        ) : null}
        {account && codes ? <Account outlet={outlet} account={account} codes={codes} /> : <JoinOrLogin outletId={outlet.outletId} />}
      </div>
    </div>
  );
}

function errorText(t: ReturnType<typeof useTranslations>, r: MemberResult) {
  return r.ok ? null : t(`errors.${r.error}`);
}

export function JoinOrLogin({ outletId }: { outletId: string }) {
  const t = useTranslations("member");
  const tl = useTranslations("legal");
  const router = useRouter();
  const [mode, setMode] = useState<"join" | "login">("join");
  const [f, setF] = useState({ name: "", phone: "", birthday: "", pin: "", pin2: "", marketing: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === "join" && f.pin !== f.pin2) return setError(t("errors.pinMismatch"));
    start(async () => {
      const r = mode === "join" ? await joinMember(outletId, f) : await loginMember(outletId, f.phone, f.pin);
      if (r.ok) router.refresh();
      else setError(errorText(t, r));
    });
  }

  return (
    <section className="card flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-soft p-1" role="tablist">
        {(["join", "login"] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m);
              setError(null);
            }}
            className={`min-h-10 rounded-[9px] text-sm font-bold ${mode === m ? "bg-card text-brand shadow-sm" : "text-muted"}`}
          >
            {t(m === "join" ? "join" : "login")}
          </button>
        ))}
      </div>
      <p className="m-0 text-sm text-muted">{t(mode === "join" ? "joinHint" : "loginHint")}</p>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        {mode === "join" ? (
          <label className="field">
            {t("name")}
            <input className="inp" autoComplete="name" maxLength={60} required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </label>
        ) : null}
        <label className="field">
          {t("phone")}
          <input className="inp" type="tel" inputMode="tel" autoComplete="tel" placeholder="012-345 6789" required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </label>
        {mode === "join" ? (
          <label className="field">
            {t("birthday")}
            <input className="inp" type="date" value={f.birthday} onChange={(e) => setF({ ...f, birthday: e.target.value })} />
          </label>
        ) : null}
        <label className="field">
          {t(mode === "join" ? "newPin" : "pin")}
          <input className="inp tracking-[0.3em]" type="password" inputMode="numeric" autoComplete={mode === "join" ? "new-password" : "current-password"} maxLength={6} required value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, "") })} />
        </label>
        {mode === "join" ? (
          <>
            <label className="field">
              {t("pinAgain")}
              <input className="inp tracking-[0.3em]" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} required value={f.pin2} onChange={(e) => setF({ ...f, pin2: e.target.value.replace(/\D/g, "") })} />
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 size-4 accent-[var(--brand)]" checked={f.marketing} onChange={(e) => setF({ ...f, marketing: e.target.checked })} />
              <span>{t("marketing")}</span>
            </label>
            <p className="m-0 text-[13px] text-muted">
              {tl.rich("agreeMember", {
                privacy: (c) => (
                  <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-brand underline underline-offset-2">
                    {c}
                  </a>
                ),
              })}
            </p>
          </>
        ) : (
          <p className="m-0 text-[13px] text-muted">{t("forgotPin")}</p>
        )}
        {error ? (
          <p role="alert" className="m-0 font-semibold text-bad">
            {error}
          </p>
        ) : null}
        <button className="btn min-h-12 text-lg" disabled={pending}>
          {t(mode === "join" ? "joinButton" : "loginButton")}
        </button>
      </form>
    </section>
  );
}

function Account({ outlet, account, codes }: { outlet: MemberOutlet; account: MemberAccount; codes: { member: string; vouchers: Record<string, string> } }) {
  const t = useTranslations("member");
  const f = useFormatter();
  const router = useRouter();
  const vt = useVoucherText(outlet.currency);
  const [big, setBig] = useState<{ title: string; svg: string; code: string } | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const L = account.loyalty;

  return (
    <>
      <section className="card flex flex-col items-center gap-2 text-center">
        <div className="text-sm text-muted">{t("hello", { name: account.name })}</div>
        {L.pointsOn ? (
          <div>
            <div className="text-5xl leading-none font-extrabold text-brand tabular-nums">{account.points}</div>
            <div className="text-sm font-semibold text-muted">{t("points")}</div>
          </div>
        ) : null}
        <button className="mt-1 w-[160px] rounded-xl bg-white p-2 leading-none [&_svg]:h-auto [&_svg]:w-full" aria-label={t("memberCard")} onClick={() => setBig({ title: t("memberCard"), svg: codes.member, code: formatPhone(account.phone) })} dangerouslySetInnerHTML={{ __html: codes.member }} />
        <div className="text-sm">
          <b>{formatPhone(account.phone)}</b>
        </div>
        <p className="m-0 text-[13px] text-muted">{t("showCashier")}</p>
      </section>

      {L.stampsOn ? (
        <section className="card flex flex-col gap-2">
          <h2 className="text-[17px] font-bold">{t("stampCard")}</h2>
          <div className="flex flex-wrap gap-2" aria-label={t("stampsOf", { n: account.stamps, total: L.stampsNeeded })}>
            {Array.from({ length: L.stampsNeeded }, (_, i) => (
              <span key={i} className={`grid size-10 place-items-center rounded-full border-2 text-lg ${i < account.stamps ? "border-brand bg-brand text-brand-ink" : "border-line text-muted"}`}>
                {i < account.stamps ? "★" : ""}
              </span>
            ))}
          </div>
          <p className="m-0 text-sm text-muted">{t("stampsLeft", { n: Math.max(0, L.stampsNeeded - account.stamps) })}</p>
        </section>
      ) : null}

      <section className="card flex flex-col gap-2.5">
        <h2 className="text-[17px] font-bold">{t("myVouchers")}</h2>
        {account.vouchers.length === 0 ? <p className="m-0 text-sm text-muted">{t("noVouchers")}</p> : null}
        {account.vouchers.map((v) => (
          <button
            key={v.id}
            className="flex items-center gap-3 rounded-xl border-2 border-dashed border-brand p-3 text-left"
            onClick={() => setBig({ title: `${v.name} · ${vt.label(v)}`, svg: codes.vouchers[v.code], code: v.code })}
          >
            <span className="grow">
              <b className="block">{v.name}</b>
              <span className="text-sm text-brand">{vt.label(v)}</span>
              {v.minSpend ? <span className="block text-xs text-muted">{vt.min(v)}</span> : null}
              <span className="block text-xs text-muted">{t("validUntil", { date: f.dateTime(new Date(v.expiresAt), { dateStyle: "medium" }) })}</span>
            </span>
            <span className="rounded-lg bg-soft px-2.5 py-1.5 text-sm font-bold">{t("useVoucher")}</span>
          </button>
        ))}
      </section>

      {L.pointsOn && account.redeem.length ? (
        <section className="card flex flex-col gap-2.5">
          <h2 className="text-[17px] font-bold">{t("swapPoints")}</h2>
          {account.redeem.map((r) => (
            <div key={r.id} className="flex items-center gap-3 border-b border-line pb-2.5 last:border-b-0 last:pb-0">
              <span className="grow">
                <b className="block">{r.name}</b>
                <span className="text-sm text-muted">
                  {vt.label(r)} · {t("costPoints", { n: r.pointsCost })}
                </span>
              </span>
              <button
                className="btn min-h-10 px-3"
                disabled={pending || account.points < r.pointsCost}
                onClick={() =>
                  start(async () => {
                    const res = await redeemPoints(outlet.outletId, r.id);
                    if (res.ok) {
                      setMsg({ text: t("swapped", { name: r.name }) });
                      router.refresh();
                    } else setMsg({ text: t(`errors.${res.error}`), bad: true });
                  })
                }
              >
                {t("swap")}
              </button>
            </div>
          ))}
        </section>
      ) : null}
      {msg ? (
        <p role="status" className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}

      <button
        className="self-center text-sm font-bold text-muted underline"
        onClick={() =>
          start(async () => {
            await logoutMember(outlet.outletId);
            router.refresh();
          })
        }
      >
        {t("logout")}
      </button>

      {big ? (
        <Sheet title={big.title} onClose={() => setBig(null)}>
          <div className="mx-auto w-full max-w-[280px] rounded-xl bg-white p-3 leading-none [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: big.svg }} />
          <p className="m-0 text-center font-mono text-2xl font-bold tracking-widest">{big.code}</p>
          <p className="m-0 text-center text-sm text-muted">{t("scanHint")}</p>
        </Sheet>
      ) : null}
    </>
  );
}
