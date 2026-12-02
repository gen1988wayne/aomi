"use client";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { switchAccount } from "@/app/(auth)/actions";
import { createOwnerLogin, unlockPortal, type UnlockState } from "./actions";

const pinInput = "inp max-w-[220px] text-center text-2xl tracking-[0.4em]";

function Err({ s }: { s: UnlockState }) {
  const t = useTranslations("unlock");
  if (!s.error) return null;
  return (
    <p role="alert" className="m-0 font-semibold text-bad">
      {s.error === "wrong" && s.left ? t("wrongLeft", { left: s.left }) : t(`errors.${s.error}`)}
    </p>
  );
}

/** Everyone after the first time: ID + PIN. */
export function UnlockForm({ next, login, demoHint }: { next: string; login: string; demoHint: string | null }) {
  const t = useTranslations("unlock");
  const [s, action, pending] = useActionState<UnlockState, FormData>(unlockPortal, {});
  return (
    <section className="card flex flex-col gap-3" data-testid="portal-unlock">
      <span className="text-xs font-extrabold tracking-wide text-brand uppercase">🔐 {t("portal")}</span>
      <h1 className="text-2xl font-extrabold">{t("title")}</h1>
      <p className="m-0 text-muted">{t("lead")}</p>
      {demoHint ? <p className="m-0 rounded-xl bg-soft p-3 text-sm font-semibold">{demoHint}</p> : null}
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="next" value={next} />
        <label className="field">
          {t("id")}
          <input className="inp" name="code" autoComplete="username" autoCapitalize="none" required defaultValue={s.code} data-testid="unlock-code" />
        </label>
        <label className="field">
          {t("pin")}
          <input className={pinInput} name="pin" type="password" inputMode="numeric" autoComplete="current-password" maxLength={6} required data-testid="unlock-pin" />
        </label>
        <Err s={s} />
        <button className="btn min-h-14 text-lg" disabled={pending}>
          {t("open")}
        </button>
      </form>
      <p className="m-0 text-xs text-muted">{t("who")}</p>
      <form action={switchAccount} className="border-t border-line pt-3 text-sm text-muted">
        <input type="hidden" name="next" value="/portal" />
        {t("cafeLogin")} <b>{login}</b> ·{" "}
        <button className="font-bold text-brand">{t("otherAccount")}</button>
      </form>
    </section>
  );
}

/** First visit: the owner creates their Owner ID and PIN. */
export function CreateOwnerForm({ businessId, businessName, defaultName, next }: { businessId: string; businessName: string; defaultName: string; next: string }) {
  const t = useTranslations("unlock");
  const [s, action, pending] = useActionState<UnlockState, FormData>(createOwnerLogin, {});
  return (
    <section className="card flex flex-col gap-3" data-testid="create-owner">
      <span className="text-xs font-extrabold tracking-wide text-brand uppercase">🔐 {t("portal")}</span>
      <h1 className="text-2xl font-extrabold">{t("createTitle")}</h1>
      <p className="m-0 text-muted">{t("createLead", { business: businessName })}</p>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="businessId" value={businessId} />
        <label className="field">
          {t("yourName")}
          <input className="inp" name="name" maxLength={60} defaultValue={defaultName} required />
        </label>
        <label className="field">
          {t("ownerId")}
          <input className="inp" name="code" autoCapitalize="none" autoComplete="username" maxLength={20} placeholder={t("ownerIdPh")} required defaultValue={s.code} data-testid="owner-code" />
          <span className="text-xs font-normal">{t("idHint")}</span>
        </label>
        <label className="field">
          {t("newPin")}
          <input className={pinInput} name="pin" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} required data-testid="owner-pin" />
        </label>
        <label className="field">
          {t("pinAgain")}
          <input className={pinInput} name="pin2" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} required data-testid="owner-pin2" />
          <span className="text-xs font-normal">{t("pinHint")}</span>
        </label>
        <Err s={s} />
        <button className="btn min-h-14 text-lg" disabled={pending}>
          {t("create")}
        </button>
      </form>
    </section>
  );
}
