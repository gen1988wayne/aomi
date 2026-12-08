"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { requestPasswordReset, resendConfirmation, setNewPassword, type AuthState } from "./actions";

function Notice({ s }: { s: AuthState }) {
  const t = useTranslations("auth");
  return (
    <>
      {s.error ? (
        <p role="alert" className="m-0 font-semibold text-bad">
          {t(`errors.${s.error}` as "errors.generic")}
        </p>
      ) : null}
      {s.info ? (
        <p role="status" className="m-0 rounded-xl bg-soft p-3 text-sm" data-testid="auth-info">
          {t(s.info as "checkEmail", { email: s.email ?? "" })}
        </p>
      ) : null}
    </>
  );
}

/** Forgot password: type the business email, get a reset link. */
export function ForgotForm() {
  const t = useTranslations("auth");
  const [s, action, pending] = useActionState<AuthState, FormData>(requestPasswordReset, {});
  return (
    <form action={action} className="card flex flex-col gap-3">
      <h1 className="text-2xl font-extrabold">🔑 {t("forgotTitle")}</h1>
      <p className="m-0 text-muted">{t("forgotLead")}</p>
      <label className="field">
        {t("businessEmail")}
        <input className="inp" name="email" type="email" autoComplete="email" required defaultValue={s.email} />
      </label>
      <Notice s={s} />
      <button className="btn min-h-14 text-lg" disabled={pending}>
        {t("sendLink")}
      </button>
      <Link href="/login" className="text-sm font-bold text-brand">
        ← {t("backToLogin")}
      </Link>
    </form>
  );
}

/** After the email link: choose a new password. */
export function ResetForm({ email }: { email: string }) {
  const t = useTranslations("auth");
  const [s, action, pending] = useActionState<AuthState, FormData>(setNewPassword, {});
  return (
    <form action={action} className="card flex flex-col gap-3" data-testid="reset-form">
      <h1 className="text-2xl font-extrabold">🔑 {t("resetTitle")}</h1>
      <p className="m-0 text-muted">{t("resetLead", { email })}</p>
      <label className="field">
        {t("newPassword")}
        <input className="inp" name="password" type="password" autoComplete="new-password" minLength={8} required />
        <span className="text-xs font-normal">{t("passwordHint")}</span>
      </label>
      <label className="field">
        {t("newPasswordAgain")}
        <input className="inp" name="password2" type="password" autoComplete="new-password" minLength={8} required />
      </label>
      <Notice s={s} />
      <button className="btn min-h-14 text-lg" disabled={pending}>
        {t("savePassword")}
      </button>
    </form>
  );
}

/** "Didn't get the confirmation email?" */
export function ResendConfirm({ email }: { email: string }) {
  const t = useTranslations("auth");
  const [s, action, pending] = useActionState<AuthState, FormData>(resendConfirmation, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="email" value={email} />
      <button className="btn btn-sec" disabled={pending || !email} data-testid="resend-confirm">
        {t("resendConfirm")}
      </button>
      <Notice s={s} />
    </form>
  );
}
